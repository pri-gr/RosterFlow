"""Employee management."""
from datetime import date, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import actor, commit, fail, get_or_404
from app.api.serializers import employee_out
from app.db.session import get_db
from app.models import AuditEvent, Brand, Employee, Pod, Process, Shift, Team, TimeOffRequest, employee_brands
from app.schemas.api import AccessIn, EmployeeIn, EmployeeUpdate
from app.services import audit, roster
from app.services.timeutil import monday_of

router = APIRouter(prefix="/api/v1", tags=["People"])
LOAD = (selectinload(Employee.authorized_brands), selectinload(Employee.qualified_processes))
SORTS = {"name": Employee.full_name, "code": Employee.employee_code, "designation": Employee.designation,
         "joined": Employee.joined_on, "hours": Employee.contract_hours}


def _load(db: Session, employee_id: int) -> Employee:
    e = db.scalar(select(Employee).where(Employee.id == employee_id).options(*LOAD))
    if e is None:
        fail(404, "Employee not found")
    return e


def _resolve_org(db: Session, team_id, pod_id, *, check_active: bool):
    """Return a consistent (team_id, pod_id); reject a pod that is not in the given team."""
    pod = team = None
    if pod_id is not None:
        pod = get_or_404(db, Pod, pod_id, "Pod")
        if pod.team_id is None:
            fail(422, f"Pod '{pod.name}' has no team. Assign it to a team in Organisation first.")
        if team_id is not None and team_id != pod.team_id:
            fail(422, f"Pod '{pod.name}' does not belong to the selected team.")
        team_id = pod.team_id
    if team_id is not None:
        team = get_or_404(db, Team, team_id, "Team")
    if check_active:
        if pod is not None and not pod.is_active:
            fail(422, f"Pod '{pod.name}' is inactive.")
        if team is not None and not team.is_active:
            fail(422, f"Team '{team.name}' is inactive.")
    return team_id, pod_id


def _resolve_access(db: Session, brand_ids, process_ids, home_brand_id):
    brand_ids, process_ids = set(brand_ids), set(process_ids)
    brands = {b.id: b for b in db.scalars(select(Brand).where(Brand.id.in_(brand_ids)))} if brand_ids else {}
    if missing := brand_ids - set(brands):
        fail(404, f"Brand not found: {sorted(missing)}")
    procs = {p.id: p for p in db.scalars(select(Process).where(Process.id.in_(process_ids)))} if process_ids else {}
    if missing := process_ids - set(procs):
        fail(404, f"Process not found: {sorted(missing)}")
    for p in procs.values():
        if p.brand_id not in brand_ids:
            fail(422, f"'{p.name}' belongs to a brand the employee is not authorised for. Authorise the brand first.")
    if home_brand_id is not None:
        get_or_404(db, Brand, home_brand_id, "Brand")
        if home_brand_id not in brand_ids:
            fail(422, "The home brand must be one of the employee's authorised brands.")
    return list(brands.values()), list(procs.values())


@router.get("/employees")
def list_employees(
    q: str | None = Query(default=None, description="Search name, code, email, designation"),
    team_id: int | None = None, pod_id: int | None = None, brand_id: int | None = Query(default=None, description="Authorised for brand"),
    process_id: int | None = None, status: str | None = None, active: bool | None = None,
    sort: str = Query(default="name", pattern="^(name|code|designation|joined|hours)$"), desc: bool = False,
    db: Session = Depends(get_db),
):
    stmt = select(Employee).options(*LOAD)
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(or_(func.lower(Employee.full_name).like(like), func.lower(Employee.employee_code).like(like),
                              func.lower(Employee.email).like(like), func.lower(Employee.designation).like(like)))
    if team_id is not None:
        stmt = stmt.where(Employee.team_id == team_id)
    if pod_id is not None:
        stmt = stmt.where(Employee.pod_id == pod_id)
    if brand_id is not None:
        stmt = stmt.where(Employee.authorized_brands.any(Brand.id == brand_id))
    if process_id is not None:
        stmt = stmt.where(Employee.qualified_processes.any(Process.id == process_id))
    if status:
        stmt = stmt.where(Employee.employment_status == status)
    if active is not None:
        stmt = stmt.where(Employee.is_active == active)
    col = SORTS[sort]
    stmt = stmt.order_by(col.desc() if desc else col.asc(), Employee.id)
    return [employee_out(e) for e in db.scalars(stmt)]


@router.get("/employees/{employee_id}")
def employee_profile(employee_id: int, db: Session = Depends(get_db)):
    """Profile with schedule (next 28 days of the working roster), time-off history and activity."""
    e = _load(db, employee_id)
    today = roster.focus_date(db)
    horizon = today + timedelta(days=28)
    revs = roster.working_revisions(db, [monday_of(today) + timedelta(days=7 * i) for i in range(-1, 6)])
    shifts = db.scalars(select(Shift).where(Shift.employee_id == e.id, Shift.revision_id.in_([r.id for r in revs.values()] or [0]),
                                            Shift.shift_date >= today - timedelta(days=7), Shift.shift_date <= horizon)
                        .order_by(Shift.shift_date, Shift.start_time)).all()
    leaves = db.scalars(select(TimeOffRequest).where(TimeOffRequest.employee_id == e.id)
                        .options(selectinload(TimeOffRequest.events)).order_by(TimeOffRequest.start_date.desc())).all()
    events = db.scalars(select(AuditEvent).where(AuditEvent.employee_id == e.id).order_by(AuditEvent.occurred_at.desc()).limit(25)).all()
    return {
        **employee_out(e),
        "schedule": [{"id": s.id, "date": s.shift_date.isoformat(), "shift_type": s.shift_type, "start_time": s.start_time.strftime("%H:%M"),
                      "end_time": s.end_time.strftime("%H:%M"), "brand_id": s.brand_id, "process_id": s.process_id,
                      "status": revs_status(s, revs)} for s in shifts],
        "time_off": [{"id": l.id, "start_date": l.start_date.isoformat(), "end_date": l.end_date.isoformat(), "leave_type": l.leave_type,
                      "status": l.status, "reason": l.reason, "requested_on": l.requested_on.isoformat(),
                      "events": [{"at": ev.occurred_at.isoformat(), "actor": ev.actor, "action": ev.action, "note": ev.note} for ev in l.events]}
                     for l in leaves],
        "activity": [{"id": a.id, "at": a.occurred_at.isoformat(), "actor": a.actor, "event": a.event, "action": a.action, "target": a.target,
                      "detail": a.detail, "kind": a.kind} for a in events],
    }


def revs_status(s: Shift, revs) -> str:
    return "Published" if s.revision.status == "Published" else "Draft"


@router.post("/employees", status_code=201)
def create_employee(data: EmployeeIn, db: Session = Depends(get_db), who: str = Depends(actor)):
    payload = data.model_dump()
    brand_ids, process_ids = payload.pop("authorized_brand_ids"), payload.pop("qualified_process_ids")
    payload["team_id"], payload["pod_id"] = _resolve_org(db, payload["team_id"], payload["pod_id"], check_active=True)
    brands, procs = _resolve_access(db, brand_ids, process_ids, payload["home_brand_id"])
    if db.scalar(select(Employee.id).where(func.lower(Employee.employee_code) == payload["employee_code"].lower())):
        fail(409, "An employee with this ID/code already exists.")
    if db.scalar(select(Employee.id).where(func.lower(Employee.email) == payload["email"].lower())):
        fail(409, "An employee with this email already exists.")
    e = Employee(**payload, is_active=payload["employment_status"] != "Inactive")
    e.authorized_brands, e.qualified_processes = brands, procs
    db.add(e)
    db.flush()
    audit.record(db, who, "people", "Employee created", action="onboarded", target=e.full_name, detail=f"{e.employee_code} · {e.designation}",
                 entity_type="employee", entity_id=e.id, employee_id=e.id)
    commit(db)
    return employee_out(_load(db, e.id))


@router.patch("/employees/{employee_id}")
def update_employee(employee_id: int, data: EmployeeUpdate, db: Session = Depends(get_db), who: str = Depends(actor)):
    e = _load(db, employee_id)
    changes = data.model_dump(exclude_unset=True)
    for required in ("employee_code", "full_name", "email", "designation", "employment_status", "contract_hours", "availability"):
        if required in changes and changes[required] is None:
            fail(422, f"{required} cannot be empty.")
    if "employee_code" in changes and db.scalar(select(Employee.id).where(func.lower(Employee.employee_code) == changes["employee_code"].lower(), Employee.id != e.id)):
        fail(409, "An employee with this ID/code already exists.")
    if "email" in changes and db.scalar(select(Employee.id).where(func.lower(Employee.email) == changes["email"].lower(), Employee.id != e.id)):
        fail(409, "An employee with this email already exists.")
    if {"team_id", "pod_id"} & changes.keys():
        new_team, new_pod = changes.get("team_id", e.team_id), changes.get("pod_id", e.pod_id)
        if "team_id" in changes and "pod_id" not in changes and e.pod_id and changes["team_id"] != e.team_id:
            new_pod = None  # changing team clears an incompatible pod
        changes["team_id"], changes["pod_id"] = _resolve_org(
            db, new_team, new_pod, check_active=(new_pod != e.pod_id or new_team != e.team_id))
    if "home_brand_id" in changes and changes["home_brand_id"] is not None:
        _resolve_access(db, [b.id for b in e.authorized_brands], [], changes["home_brand_id"])
    if "employment_status" in changes:
        changes["is_active"] = changes["employment_status"] != "Inactive"
    for k, v in changes.items():
        setattr(e, k, v)
    audit.record(db, who, "people", "Employee updated", action="updated", target=e.full_name, detail=", ".join(changes),
                 entity_type="employee", entity_id=e.id, employee_id=e.id)
    commit(db)
    return employee_out(_load(db, e.id))


@router.put("/employees/{employee_id}/access")
def replace_access(employee_id: int, data: AccessIn, db: Session = Depends(get_db), who: str = Depends(actor)):
    """Replace brand authorisations and process qualifications (separate checks, both required for scheduling)."""
    e = _load(db, employee_id)
    brands, procs = _resolve_access(db, data.authorized_brand_ids, data.qualified_process_ids, e.home_brand_id)
    e.authorized_brands, e.qualified_processes = brands, procs
    audit.record(db, who, "people", "Access changed", action="changed brand access for", target=e.full_name,
                 detail=f"{len(brands)} brand(s), {len(procs)} process qualification(s)", entity_type="employee", entity_id=e.id, employee_id=e.id)
    commit(db)
    return employee_out(_load(db, e.id))


def _upcoming(db: Session, e: Employee) -> int:
    today = roster.focus_date(db)
    revs = roster.working_revisions(db, [monday_of(today) + timedelta(days=7 * i) for i in range(0, 8)])
    if not revs:
        return 0
    return db.scalar(select(func.count(Shift.id)).where(Shift.employee_id == e.id, Shift.shift_date >= today,
                                                         Shift.revision_id.in_([r.id for r in revs.values()]))) or 0


@router.post("/employees/{employee_id}/deactivate")
def deactivate(employee_id: int, db: Session = Depends(get_db), who: str = Depends(actor)):
    e = _load(db, employee_id)
    if not e.is_active:
        fail(409, "Employee is already inactive.")
    e.is_active, e.employment_status = False, "Inactive"
    n = _upcoming(db, e)
    audit.record(db, who, "people", "Employee deactivated", action="deactivated", target=e.full_name,
                 detail=f"{n} upcoming shift(s) remain and will be flagged on validation", entity_type="employee", entity_id=e.id, employee_id=e.id)
    commit(db)
    return {**employee_out(_load(db, e.id)), "upcoming_shifts_flagged": n}


@router.post("/employees/{employee_id}/reactivate")
def reactivate(employee_id: int, db: Session = Depends(get_db), who: str = Depends(actor)):
    e = _load(db, employee_id)
    if e.is_active:
        fail(409, "Employee is already active.")
    e.is_active, e.employment_status = True, "Active"
    audit.record(db, who, "people", "Employee reactivated", action="reactivated", target=e.full_name,
                 entity_type="employee", entity_id=e.id, employee_id=e.id)
    commit(db)
    return employee_out(_load(db, e.id))
