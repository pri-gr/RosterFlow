"""Time-off requests, decisions and decision history."""
from datetime import date, datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import actor, commit, fail, get_or_404
from app.db.session import get_db
from app.models import Employee, Shift, TimeOffEvent, TimeOffRequest
from app.models.phase2 import utcnow
from app.schemas.api import LeaveDecision, LeaveIn, LeaveReschedule
from app.services import audit, roster
from app.services.timeutil import monday_of

router = APIRouter(prefix="/api/v1", tags=["Time off"])


def leave_dict(l: TimeOffRequest) -> dict:
    return {"id": l.id, "employee_id": l.employee_id, "start_date": l.start_date.isoformat(), "end_date": l.end_date.isoformat(),
            "leave_type": l.leave_type, "status": l.status, "reason": l.reason, "requested_on": l.requested_on.isoformat(),
            "decided_by": l.decided_by, "decided_at": l.decided_at.isoformat() if l.decided_at else None, "decision_note": l.decision_note,
            "events": [{"at": e.occurred_at.isoformat(), "actor": e.actor, "action": e.action, "note": e.note} for e in l.events]}


def _load(db: Session, leave_id: int) -> TimeOffRequest:
    l = db.scalar(select(TimeOffRequest).where(TimeOffRequest.id == leave_id).options(selectinload(TimeOffRequest.events)))
    if l is None:
        fail(404, "Time-off request not found")
    return l


def conflicting_shifts(db: Session, l: TimeOffRequest) -> list[Shift]:
    """Shifts in the *working* rosters that fall inside the leave dates."""
    weeks, d = set(), l.start_date
    while d <= l.end_date:
        weeks.add(monday_of(d))
        d = date.fromordinal(d.toordinal() + 7)
    weeks.add(monday_of(l.end_date))
    revs = roster.working_revisions(db, sorted(weeks))
    if not revs:
        return []
    return list(db.scalars(select(Shift).where(Shift.employee_id == l.employee_id, Shift.revision_id.in_([r.id for r in revs.values()]),
                                               Shift.shift_date >= l.start_date, Shift.shift_date <= l.end_date).order_by(Shift.shift_date)))


def conflict_dict(s: Shift) -> dict:
    return {"id": s.id, "date": s.shift_date.isoformat(), "shift_type": s.shift_type, "start_time": s.start_time.strftime("%H:%M"),
            "end_time": s.end_time.strftime("%H:%M"), "brand_id": s.brand_id, "process_id": s.process_id}


def _overlap(db: Session, employee_id: int, start: date, end: date, exclude_id: int | None = None):
    q = select(TimeOffRequest).where(TimeOffRequest.employee_id == employee_id, TimeOffRequest.status != "Rejected",
                                     TimeOffRequest.start_date <= end, TimeOffRequest.end_date >= start)
    if exclude_id:
        q = q.where(TimeOffRequest.id != exclude_id)
    return db.scalar(q.limit(1))


@router.get("/time-off")
def list_time_off(status: str | None = None, employee_id: int | None = None, start: date | None = None, end: date | None = None,
                  db: Session = Depends(get_db)):
    q = select(TimeOffRequest).options(selectinload(TimeOffRequest.events)).order_by(TimeOffRequest.start_date.desc(), TimeOffRequest.id.desc())
    if status:
        q = q.where(TimeOffRequest.status == status)
    if employee_id:
        q = q.where(TimeOffRequest.employee_id == employee_id)
    if start:
        q = q.where(TimeOffRequest.end_date >= start)
    if end:
        q = q.where(TimeOffRequest.start_date <= end)
    return [{**leave_dict(l), "affected_shifts": len(conflicting_shifts(db, l)) if l.status != "Rejected" else 0} for l in db.scalars(q)]


@router.get("/time-off/{leave_id}")
def get_time_off(leave_id: int, db: Session = Depends(get_db)):
    l = _load(db, leave_id)
    return {**leave_dict(l), "conflicting_shifts": [conflict_dict(s) for s in conflicting_shifts(db, l)]}


@router.post("/time-off", status_code=201)
def create_time_off(data: LeaveIn, db: Session = Depends(get_db), who: str = Depends(actor)):
    emp = get_or_404(db, Employee, data.employee_id, "Employee")
    if not emp.is_active:
        fail(422, f"{emp.full_name} is deactivated.")
    clash = _overlap(db, emp.id, data.start_date, data.end_date)
    if clash:
        fail(409, f"{emp.full_name} already has a {clash.status.lower()} {clash.leave_type.lower()} request overlapping these dates.")
    l = TimeOffRequest(employee_id=emp.id, start_date=data.start_date, end_date=data.end_date, leave_type=data.leave_type,
                       reason=data.reason, status="Pending", requested_on=date.today())
    l.events.append(TimeOffEvent(actor=who, action="Requested", occurred_at=utcnow()))
    db.add(l)
    db.flush()
    audit.record(db, who, "leave", "Leave requested", action=f"requested {data.leave_type.lower()} leave for", target=emp.full_name,
                 detail=f"{data.start_date} → {data.end_date}", entity_type="time_off", entity_id=l.id, employee_id=emp.id)
    commit(db)
    l = _load(db, l.id)
    return {**leave_dict(l), "conflicting_shifts": [conflict_dict(s) for s in conflicting_shifts(db, l)]}


@router.post("/time-off/{leave_id}/decision")
def decide(leave_id: int, data: LeaveDecision, db: Session = Depends(get_db), who: str = Depends(actor)):
    l = _load(db, leave_id)
    if l.status != "Pending":
        fail(409, f"This request was already {l.status.lower()} by {l.decided_by}.")
    emp = db.get(Employee, l.employee_id)
    l.status, l.decided_by, l.decided_at, l.decision_note = data.decision, who, utcnow(), data.note
    l.events.append(TimeOffEvent(actor=who, action=data.decision, note=data.note, occurred_at=utcnow()))
    deducted = ""
    if data.decision == "Approved":  # balances are persisted, not just shown
        days = (l.end_date - l.start_date).days + 1
        if l.leave_type == "Annual":
            emp.annual_balance = max(0, emp.annual_balance - days)
            deducted = f" · annual balance -{days}d"
        elif l.leave_type == "Comp-off":
            emp.comp_off_balance = max(0, emp.comp_off_balance - days)
            deducted = f" · comp-off balance -{days}d"
    audit.record(db, who, "leave", f"Leave {data.decision.lower()}", action=f"{data.decision.lower()} {l.leave_type.lower()} leave for",
                 target=emp.full_name, detail=f"{l.start_date} → {l.end_date}" + (f" · {data.note}" if data.note else "") + deducted,
                 entity_type="time_off", entity_id=l.id, employee_id=emp.id)
    commit(db)
    l = _load(db, leave_id)
    return {**leave_dict(l), "conflicting_shifts": [conflict_dict(s) for s in conflicting_shifts(db, l)] if l.status == "Approved" else []}


@router.post("/time-off/{leave_id}/reschedule")
def reschedule(leave_id: int, data: LeaveReschedule, db: Session = Depends(get_db), who: str = Depends(actor)):
    """Move the dates of a request (e.g. dragging its bar on the schedule). Recorded in the history."""
    l = _load(db, leave_id)
    if l.status == "Rejected":
        fail(409, "A rejected request cannot be changed.")
    if _overlap(db, l.employee_id, data.start_date, data.end_date, l.id):
        fail(409, "These dates overlap another request for the same employee.")
    old = f"{l.start_date} → {l.end_date}"
    l.start_date, l.end_date = data.start_date, data.end_date
    l.events.append(TimeOffEvent(actor=who, action="Rescheduled", note=data.note or f"{old} to {l.start_date} → {l.end_date}", occurred_at=utcnow()))
    emp = db.get(Employee, l.employee_id)
    audit.record(db, who, "leave", "Leave rescheduled", action="rescheduled leave for", target=emp.full_name, detail=f"{old} → {l.start_date} → {l.end_date}",
                 entity_type="time_off", entity_id=l.id, employee_id=emp.id)
    commit(db)
    l = _load(db, leave_id)
    return {**leave_dict(l), "conflicting_shifts": [conflict_dict(s) for s in conflicting_shifts(db, l)] if l.status == "Approved" else []}


@router.post("/time-off/{leave_id}/release-shifts")
def release_shifts(leave_id: int, db: Session = Depends(get_db), who: str = Depends(actor)):
    """Turn the employee's shifts that fall inside approved leave into open shifts (in the draft roster)."""
    l = _load(db, leave_id)
    if l.status != "Approved":
        fail(409, "Only approved leave can release shifts.")
    emp = db.get(Employee, l.employee_id)
    released = 0
    for s in conflicting_shifts(db, l):
        target, rev = roster.editable_clone(db, s, who)
        target.employee_id = None
        target.notes = f"Released from {emp.full_name} ({l.leave_type.lower()} leave)"
        roster.touch(rev, who)
        released += 1
    if released:
        audit.record(db, who, "shift", "Shifts released", action="released shifts from", target=emp.full_name,
                     detail=f"{released} shift(s) became open · {l.leave_type.lower()} leave {l.start_date} → {l.end_date}",
                     entity_type="time_off", entity_id=l.id, employee_id=emp.id)
    commit(db)
    return {"released": released}
