"""Idempotent demo-data seeder.

Loads the original Phase 2 demonstration dataset (a verbatim snapshot of the former
frontend/src/lib/data.ts, stored in demo_data.json) into MySQL.

Guarantees
- Safe to run repeatedly: every record is looked up by a natural or seed key first and
  skipped when present.  Existing rows are never updated, deleted or reset.
- User-created records are untouched.
- Returns a per-entity report of inserted / skipped counts.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import date, datetime, time
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    AppSetting, AuditEvent, Brand, Employee, Pod, Process, RosterRevision, Shift, Team, TimeOffEvent, TimeOffRequest,
)
from app.services.settings import DEFAULT_SETTINGS
from app.services.timeutil import monday_of

DATA_FILE = Path(__file__).with_name("demo_data.json")

# ----------------------------------------------------------------------------------
# ASSUMPTION (documented in docs/): the original dataset has pods but no teams.
# Pods are grouped into two teams by the evident vertical of the brand each pod's
# employees are homed on.  Edit this mapping to change the seeded team structure.
# ----------------------------------------------------------------------------------
TEAMS = {
    "Customer Operations": "Customer-facing telecom and retail support teams.",
    "Risk & Regulated Services": "Banking and healthcare operations with compliance-sensitive processes.",
}
POD_TEAM = {
    "Pod Atlas": "Customer Operations",
    "Pod Delta": "Customer Operations",
    "Pod Beacon": "Risk & Regulated Services",
    "Pod Cedar": "Risk & Regulated Services",
}
DEFAULT_ACTOR = "Jordan Ellis"

@dataclass
class Report:
    inserted: dict[str, int] = field(default_factory=dict)
    skipped: dict[str, int] = field(default_factory=dict)
    notes: list[str] = field(default_factory=list)

    def add(self, entity: str, created: bool):
        bucket = self.inserted if created else self.skipped
        bucket[entity] = bucket.get(entity, 0) + 1

    def lines(self) -> list[str]:
        names = sorted(set(self.inserted) | set(self.skipped))
        out = [f"{n:<28} inserted={self.inserted.get(n, 0):<5} skipped={self.skipped.get(n, 0)}" for n in names]
        return out + [f"note: {n}" for n in self.notes]


def _t(s: str) -> time:
    h, m = s.split(":")
    return time(int(h), int(m))


def _d(s: str) -> date:
    return date.fromisoformat(s)


def _dt(s: str) -> datetime:
    return datetime.fromisoformat(s)


def seed_settings(db: Session, report: Report, shift_times: dict):
    defaults = dict(DEFAULT_SETTINGS)
    defaults["shift_templates"] = shift_times
    for key, value in defaults.items():
        if db.get(AppSetting, key) is None:
            db.add(AppSetting(key=key, value=value, updated_by="seed"))
            report.add("settings", True)
        else:
            report.add("settings", False)


def run(db: Session) -> Report:
    data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    report = Report()
    try:
        _run(db, data, report)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return report


def _run(db: Session, data: dict, report: Report):
    # ---------------- teams & pods
    teams: dict[str, Team] = {}
    for name, desc in TEAMS.items():
        t = db.scalar(select(Team).where(Team.name == name))
        report.add("teams", t is None)
        if t is None:
            t = Team(name=name, description=desc)
            db.add(t)
            db.flush()
        teams[name] = t

    pods: dict[str, Pod] = {}
    for name in data["pods"]:
        p = db.scalar(select(Pod).where(Pod.name == name))
        report.add("pods", p is None)
        if p is None:
            p = Pod(name=name, team_id=teams[POD_TEAM[name]].id)
            db.add(p)
            db.flush()
        elif p.team_id is None:
            report.notes.append(f"Existing pod '{name}' has no team; left unchanged (assign one in Organisation).")
        pods[name] = p

    # ---------------- brands & processes
    brands: dict[str, Brand] = {}
    for b in data["brands"]:
        obj = db.scalar(select(Brand).where(Brand.code == b["code"])) or db.scalar(select(Brand).where(Brand.name == b["name"]))
        report.add("brands", obj is None)
        if obj is None:
            obj = Brand(name=b["name"], code=b["code"], description=b["description"], region=b["region"],
                        color=b["color"], is_active=b["active"])
            db.add(obj)
            db.flush()
        brands[b["id"]] = obj

    processes: dict[str, Process] = {}
    for p in data["processes"]:
        brand = brands[p["brandId"]]
        obj = db.scalar(select(Process).where(Process.brand_id == brand.id, Process.name == p["name"]))
        report.add("processes", obj is None)
        if obj is None:
            sla = p["sla"]
            if "TAT" in sla:  # e.g. "24h TAT"
                goal = dict(service_goal_type="tat", turnaround_hours=int(sla.split("h")[0]),
                            service_goal_percent=None, service_goal_seconds=None)
            else:  # e.g. "80/20"
                pct, sec = sla.split("/")
                goal = dict(service_goal_type="answer", service_goal_percent=int(pct), service_goal_seconds=int(sec))
            obj = Process(name=p["name"], brand_id=brand.id, required_staff=p["required"], is_active=p["active"], **goal)
            db.add(obj)
            db.flush()
        processes[p["id"]] = obj

    # ---------------- employees (+ brand authorisations, process qualifications)
    employees: dict[str, Employee] = {}
    for e in data["employees"]:
        obj = db.scalar(select(Employee).where(Employee.employee_code == e["empId"]))
        report.add("employees", obj is None)
        if obj is None:
            pod = pods[e["pod"]]
            obj = Employee(
                employee_code=e["empId"], full_name=e["name"], email=e["email"], phone=e["phone"],
                designation=e["designation"], employment_status=e["status"], contract_hours=e["contractHours"],
                availability=e["availability"], location=e["location"], joined_on=_d(e["joined"]), skills=e["skills"],
                comp_off_balance=e["compOff"], annual_balance=e["annualBalance"],
                pod_id=pod.id, team_id=pod.team_id, home_brand_id=brands[e["homeBrandId"]].id,
                is_active=e["status"] != "Inactive",
            )
            obj.authorized_brands = [brands[i] for i in e["authorizedBrandIds"]]
            obj.qualified_processes = [processes[i] for i in e["qualifiedProcessIds"]]
            db.add(obj)
            db.flush()
            report.inserted["brand_authorizations"] = report.inserted.get("brand_authorizations", 0) + len(e["authorizedBrandIds"])
            report.inserted["process_qualifications"] = report.inserted.get("process_qualifications", 0) + len(e["qualifiedProcessIds"])
        employees[e["id"]] = obj

    # ---------------- time off + decision history
    for l in data["timeOff"]:
        key = f"demo-{l['id']}"
        existing = db.scalar(select(TimeOffRequest).where(TimeOffRequest.seed_key == key))
        report.add("time_off_requests", existing is None)
        if existing:
            continue
        req = TimeOffRequest(
            seed_key=key, employee_id=employees[l["employeeId"]].id, start_date=_d(l["start"]), end_date=_d(l["end"]),
            leave_type=l["type"], status=l["status"], reason=l["reason"], requested_on=_d(l["requestedOn"]),
        )
        for ev in l["history"]:
            action, _, note = ev["action"].partition(" — ")
            req.events.append(TimeOffEvent(occurred_at=_dt(ev["at"] + "T00:00:00"), actor=ev["by"], action=action, note=note or None))
            report.add("time_off_events", True)
            if l["status"] != "Pending" and ev is l["history"][-1]:
                req.decided_by, req.decided_at, req.decision_note = ev["by"], _dt(ev["at"] + "T00:00:00"), note or None
        db.add(req)
    db.flush()

    # ---------------- roster revisions (history from `versions`, plus one draft per draft week)
    shifts_by_week: dict[date, list[dict]] = {}
    for s in data["shifts"]:
        shifts_by_week.setdefault(monday_of(_d(s["date"])), []).append(s)

    revs: dict[date, RosterRevision] = {}
    max_version = db.scalar(select(func.max(RosterRevision.version_no))) or 0
    next_version = max(max_version, 0)

    def revision(week: date, seed_key: str, version_no: int, status: str, by: str, at: datetime, changes: int, note: str):
        existing = db.scalar(select(RosterRevision).where(RosterRevision.seed_key == seed_key))
        report.add("roster_revisions", existing is None)
        if existing:
            return existing
        r = RosterRevision(
            seed_key=seed_key, week_start=week, version_no=version_no, status=status,
            open_flag=1 if status in ("Draft", "Validated") else None, note=note, changes_count=changes,
            created_by=by, last_edited_by=by, created_at=at,
        )
        if status == "Published":
            r.published_by, r.published_at = by, at
        db.add(r)
        db.flush()
        return r

    months = {"Nov": 11, "Dec": 12}

    def parse_at(s: str) -> datetime:  # "Dec 15, 09:42"
        mon, rest = s.split(" ", 1)
        day, hhmm = rest.split(", ")
        return datetime(2026, months[mon], int(day), int(hhmm[:2]), int(hhmm[3:]))

    for v in data["versions"]:
        num = int(v["id"][1:])
        status = "Draft" if "draft" in v["version"] else "Published"
        week = _d(v["week"])
        r = revision(week, f"demo-{v['id']}", num, status, v["by"], parse_at(v["at"]), v["changes"], v["note"])
        revs[week] = r
        next_version = max(next_version, num)
    for week in sorted(shifts_by_week):
        if week not in revs:
            next_version += 1
            existing = db.scalar(select(RosterRevision).where(RosterRevision.seed_key == f"demo-draft-{week}"))
            revs[week] = revision(week, f"demo-draft-{week}", next_version, "Draft", DEFAULT_ACTOR,
                                  datetime(2026, 12, 15, 9, 42), 0, "Seeded demo draft week")

    # ---------------- shifts
    home_pod_by_brand: dict[int, Pod] = {}
    for e in employees.values():
        if e.home_brand_id and e.pod_id and e.home_brand_id not in home_pod_by_brand:
            home_pod_by_brand[e.home_brand_id] = pods_by_id(pods, e.pod_id)
    existing_keys = set(db.scalars(select(Shift.seed_key).where(Shift.seed_key.like("demo-s%"))).all())
    for s in data["shifts"]:
        key = f"demo-{s['id']}"
        if key in existing_keys:
            report.add("shifts", False)
            continue
        emp = employees.get(s["employeeId"]) if s["employeeId"] else None
        brand, proc = brands[s["brandId"]], processes[s["processId"]]
        if emp:
            pod_id, team_id = emp.pod_id, emp.team_id
        else:  # open shift: use the pod homed on the shift's brand (explicit rule, see module docs)
            pod = home_pod_by_brand.get(brand.id)
            pod_id, team_id = (pod.id, pod.team_id) if pod else (None, None)
        start, end = _t(s["start"]), _t(s["end"])
        minutes = (end.hour * 60 + end.minute) - (start.hour * 60 + start.minute)
        minutes = minutes + 1440 if minutes <= 0 else minutes
        rev = revs[monday_of(_d(s["date"]))]
        db.add(Shift(
            revision_id=rev.id, employee_id=emp.id if emp else None, shift_date=_d(s["date"]), shift_type=s["type"],
            start_time=start, end_time=end, break_minutes=60 if minutes >= 540 else 30,
            team_id=team_id, pod_id=pod_id, brand_id=brand.id, process_id=proc.id, notes=s.get("note"), seed_key=key,
        ))
        report.add("shifts", True)
    db.flush()

    # ---------------- activity / audit (three events appear in both source arrays and are merged)
    merged = {"a1": 0, "a4": 2, "a5": 4}  # activity id -> index of the same event in auditLog
    anchor = {"12 min ago": datetime(2026, 12, 15, 9, 42), "1 h ago": datetime(2026, 12, 15, 8, 54),
              "3 h ago": datetime(2026, 12, 15, 6, 54), "Yesterday": datetime(2026, 12, 14, 12, 0),
              "2 days ago": datetime(2026, 12, 13, 12, 0)}
    audit_rows = data["auditLog"]
    used_audit = set(merged.values())
    for a in data["activity"]:
        key = f"demo-{a['id']}"
        exists = db.scalar(select(AuditEvent.id).where(AuditEvent.seed_key == key)) is not None
        report.add("audit_events", not exists)
        if exists:
            continue
        row = audit_rows[merged[a["id"]]] if a["id"] in merged else None
        db.add(AuditEvent(
            seed_key=key, actor=a["actor"], kind=a["kind"], action=a["action"], target=a["target"],
            event=row["event"] if row else a["action"], detail=row["detail"] if row else None,
            ip=row["ip"] if row and row["ip"] != "—" else None,
            occurred_at=parse_at(row["at"]) if row else anchor[a["at"]],
        ))
    kind_by_event = {"Shift moved": "shift", "Conflict detected": "shift", "Roster published": "publish",
                     "Leave rejected": "leave", "Process created": "config", "Role changed": "people", "Timesheets locked": "config"}
    for i, row in enumerate(audit_rows):
        if i in used_audit:
            continue
        key = f"demo-audit-{i + 1}"
        exists = db.scalar(select(AuditEvent.id).where(AuditEvent.seed_key == key)) is not None
        report.add("audit_events", not exists)
        if exists:
            continue
        db.add(AuditEvent(
            seed_key=key, actor=row["actor"], kind=kind_by_event.get(row["event"], "config"), event=row["event"],
            action=row["event"].lower(), target=row["detail"], detail=row["detail"],
            ip=None if row["ip"] == "—" else row["ip"], occurred_at=parse_at(row["at"]),
        ))

    seed_settings(db, report, data["shiftTimes"])


def pods_by_id(pods: dict[str, Pod], pod_id: int) -> Pod:
    return next(p for p in pods.values() if p.id == pod_id)
