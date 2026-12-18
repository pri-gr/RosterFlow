"""Reports, timesheets (scheduled hours only) and CSV exports derived from MySQL records."""
import csv
import io
from collections import defaultdict
from datetime import date, timedelta

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import fail
from app.api.routes.coverage import compute_coverage
from app.db.session import get_db
from app.models import AuditEvent, Brand, Employee, Pod, Process, RosterRevision, Shift, TimeOffRequest
from app.services import roster, settings as settings_svc
from app.services.timeutil import monday_of, paid_hours, week_days

router = APIRouter(prefix="/api/v1", tags=["Reports"])
ATTENDANCE_NOTE = "Actual worked hours are not available: attendance/clock data is not implemented. Figures are scheduled hours from the published roster."


def _week_shifts(db: Session, week: date, published_only: bool) -> list[Shift]:
    rev = roster.latest_published(db, week) if published_only else roster.working_revision(db, week)
    if rev is None:
        return []
    return list(db.scalars(select(Shift).where(Shift.revision_id == rev.id).options(selectinload(Shift.revision))))


def utilisation(db: Session, week: date) -> list[dict]:
    shifts = _week_shifts(db, week, published_only=False)
    out = []
    for pod in db.scalars(select(Pod).where(Pod.is_active.is_(True)).order_by(Pod.name)):
        people = list(db.scalars(select(Employee).where(Employee.pod_id == pod.id, Employee.is_active.is_(True))))
        ids = {e.id for e in people}
        sched = sum(paid_hours(s.start_time, s.end_time, s.break_minutes) for s in shifts if s.employee_id in ids)
        contract = sum(e.contract_hours for e in people)
        out.append({"pod_id": pod.id, "pod": pod.name, "scheduled_hours": round(sched, 1), "contract_hours": contract,
                    "utilisation": round(sched / contract * 100) if contract else 0,
                    "overtime_hours": round(sum(max(0.0, sum(paid_hours(s.start_time, s.end_time, s.break_minutes) for s in shifts if s.employee_id == e.id) - e.contract_hours) for e in people), 1)})
    return out


@router.get("/reports/summary")
def summary(week_start: date | None = None, weeks: int = Query(default=8, ge=1, le=26), db: Session = Depends(get_db)):
    week = monday_of(week_start or roster.focus_date(db))
    cov = compute_coverage(db, week, week + timedelta(days=6))
    target = settings_svc.load(db).get("coverage_target", 95)
    trend = []
    for i in range(weeks - 1, -1, -1):
        w = week - timedelta(days=7 * i)
        if roster.working_revision(db, w) is None:
            continue
        c = compute_coverage(db, w, w + timedelta(days=6))
        trend.append({"week": w.isoformat(), "coverage": c["pct"], "target": target})
    leave_rows = db.scalars(select(TimeOffRequest).where(TimeOffRequest.status == "Approved")).all()
    by_month: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for l in leave_rows:
        d = l.start_date
        while d <= l.end_date:
            by_month[d.strftime("%Y-%m")][l.leave_type] += 1
            d += timedelta(days=1)
    return {"week_start": week.isoformat(), "coverage_by_process": [{"name": r["process"]["name"], "coverage": r["pct"]} for r in cov["rows"]],
            "utilisation_by_pod": utilisation(db, week), "coverage_trend": trend, "coverage_target": target,
            "approved_leave_days_by_month": {m: dict(v) for m, v in sorted(by_month.items())}, "attendance_note": ATTENDANCE_NOTE,
            "exports": [{"id": "coverage-summary", "label": "Weekly coverage summary", "available": True},
                        {"id": "leave-liability", "label": "Absence & leave liability", "available": True},
                        {"id": "overtime-by-pod", "label": "Overtime by pod", "available": True},
                        {"id": "schedule-adherence", "label": "Schedule adherence", "available": False, "reason": "Requires actual attendance data, which is not implemented."},
                        {"id": "roster-change-log", "label": "Roster change log", "available": True}]}


@router.get("/timesheets")
def timesheets(week_start: date, db: Session = Depends(get_db)):
    """Scheduled hours per employee per day from the *published* roster. Actual hours are not available."""
    week = monday_of(week_start)
    days = week_days(week)
    shifts = _week_shifts(db, week, published_only=True)
    rows = []
    for e in db.scalars(select(Employee).where(Employee.is_active.is_(True)).order_by(Employee.full_name)):
        per_day = [round(sum(paid_hours(s.start_time, s.end_time, s.break_minutes) for s in shifts if s.employee_id == e.id and s.shift_date == d), 2) for d in days]
        total = round(sum(per_day), 2)
        rows.append({"employee_id": e.id, "name": e.full_name, "contract_hours": e.contract_hours, "scheduled_by_day": per_day,
                     "scheduled_total": total, "scheduled_over_contract": round(max(0.0, total - e.contract_hours), 2),
                     "actual_hours": None, "actual_available": False})
    rev = roster.latest_published(db, week)
    return {"week_start": week.isoformat(), "days": [d.isoformat() for d in days], "published_version": f"v{rev.version_no}" if rev else None,
            "rows": rows, "actual_available": False, "note": ATTENDANCE_NOTE}


def _csv(name: str, header: list[str], rows: list[list]) -> Response:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(header)
    w.writerows(rows)
    return Response("\ufeff" + buf.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{name}"', "Access-Control-Expose-Headers": "Content-Disposition"})


@router.get("/reports/export/{report}")
def export(report: str, start: date | None = None, end: date | None = None, db: Session = Depends(get_db)):
    """Download a CSV built from database records."""
    base = roster.focus_date(db)
    start = start or monday_of(base)
    end = end or start + timedelta(days=6)
    names = {e.id: e.full_name for e in db.scalars(select(Employee))}
    if report == "coverage-summary":
        c = compute_coverage(db, start, end)
        rows = [[r["process"]["name"], r["process"]["brand_id"], d, cell["required"], cell["assigned"], cell["open"], cell["pct"]]
                for r in c["rows"] for d, cell in r["cells"].items()]
        return _csv(f"coverage-summary_{start}_{end}.csv", ["process", "brand_id", "date", "required", "assigned", "open", "coverage_pct"], rows)
    if report == "leave-liability":
        q = select(TimeOffRequest).where(TimeOffRequest.end_date >= start, TimeOffRequest.start_date <= end).order_by(TimeOffRequest.start_date)
        rows = [[names.get(l.employee_id), l.leave_type, l.status, l.start_date, l.end_date, (l.end_date - l.start_date).days + 1, l.reason or ""] for l in db.scalars(q)]
        return _csv(f"leave-liability_{start}_{end}.csv", ["employee", "type", "status", "start", "end", "days", "reason"], rows)
    if report == "overtime-by-pod":
        rows = [[u["pod"], u["scheduled_hours"], u["contract_hours"], u["utilisation"], u["overtime_hours"]] for u in utilisation(db, monday_of(start))]
        return _csv(f"overtime-by-pod_{monday_of(start)}.csv", ["pod", "scheduled_hours", "contract_hours", "utilisation_pct", "scheduled_overtime_hours"], rows)
    if report == "roster-change-log":
        q = select(AuditEvent).where(AuditEvent.kind.in_(["shift", "publish"])).order_by(AuditEvent.occurred_at.desc()).limit(5000)
        rows = [[a.occurred_at, a.actor, a.event, a.target, a.detail or ""] for a in db.scalars(q)]
        return _csv("roster-change-log.csv", ["time", "actor", "event", "target", "detail"], rows)
    if report == "timesheets":
        t = timesheets(monday_of(start), db)
        rows = [[r["name"], *r["scheduled_by_day"], r["scheduled_total"], r["contract_hours"], r["scheduled_over_contract"], "not available"] for r in t["rows"]]
        return _csv(f"timesheets_{t['week_start']}.csv", ["employee", *t["days"], "scheduled_total", "contract_hours", "scheduled_over_contract", "actual_hours"], rows)
    if report == "schedule-adherence":
        fail(409, "Schedule adherence needs actual attendance data, which is not implemented.")
    fail(404, f"Unknown report '{report}'.")
