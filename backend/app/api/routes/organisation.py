"""Teams, pods, brands and processes."""
from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import actor, commit, fail, get_or_404
from app.api.serializers import brand_out, employee_out, pod_out, process_out, team_out
from app.db.session import get_db
from app.models import Brand, Employee, Pod, Process, RosterRevision, Shift, Team, employee_brands, employee_processes
from app.schemas.api import BrandIn, BrandUpdate, PodIn, PodUpdate, ProcessIn, ProcessUpdate, TeamIn, TeamUpdate
from app.services import audit

router = APIRouter(prefix="/api/v1", tags=["Organisation"])


def _emp_counts(db: Session, column) -> dict[int, int]:
    return dict(db.execute(select(column, func.count(Employee.id)).where(Employee.is_active.is_(True), column.is_not(None)).group_by(column)).all())


def _by_name(db, model, name, exclude_id=None):
    q = select(model.id).where(func.lower(model.name) == name.lower())
    if exclude_id:
        q = q.where(model.id != exclude_id)
    return db.scalar(q) is not None


# ------------------------------------------------------------------ teams
@router.get("/teams")
def list_teams(active: bool | None = Query(default=None), db: Session = Depends(get_db)):
    q = select(Team).options(selectinload(Team.pods)).order_by(Team.name)
    if active is not None:
        q = q.where(Team.is_active == active)
    counts = _emp_counts(db, Employee.team_id)
    return [team_out(t, counts.get(t.id, 0)) for t in db.scalars(q)]


@router.get("/teams/{team_id}")
def team_detail(team_id: int, db: Session = Depends(get_db)):
    t = get_or_404(db, Team, team_id, "Team")
    counts = _emp_counts(db, Employee.pod_id)
    emps = db.scalars(select(Employee).where(Employee.team_id == t.id).options(
        selectinload(Employee.authorized_brands), selectinload(Employee.qualified_processes)).order_by(Employee.full_name))
    return {**team_out(t, 0), "pods": [pod_out(p, counts.get(p.id, 0)) for p in sorted(t.pods, key=lambda x: x.name)],
            "employees": [employee_out(e) for e in emps]}


@router.post("/teams", status_code=201)
def create_team(data: TeamIn, db: Session = Depends(get_db), who: str = Depends(actor)):
    if _by_name(db, Team, data.name):
        fail(409, "A team with this name already exists.")
    t = Team(**data.model_dump())
    db.add(t)
    db.flush()
    audit.record(db, who, "config", "Team created", action="created team", target=t.name, entity_type="team", entity_id=t.id)
    commit(db)
    return team_out(t)


@router.patch("/teams/{team_id}")
def update_team(team_id: int, data: TeamUpdate, db: Session = Depends(get_db), who: str = Depends(actor)):
    t = get_or_404(db, Team, team_id, "Team")
    changes = data.model_dump(exclude_unset=True)
    if "name" in changes and _by_name(db, Team, changes["name"], t.id):
        fail(409, "A team with this name already exists.")
    if changes.get("name") is None:
        changes.pop("name", None)
    before_active = t.is_active
    for k, v in changes.items():
        setattr(t, k, v)
    event = "Team updated"
    if "is_active" in changes and changes["is_active"] != before_active:
        event = "Team reactivated" if t.is_active else "Team deactivated"
    audit.record(db, who, "config", event, action=event.lower().replace("team ", "") + " team", target=t.name,
                 detail=", ".join(changes), entity_type="team", entity_id=t.id)
    commit(db)
    return team_out(t)


# ------------------------------------------------------------------ pods
@router.get("/pods")
def list_pods(team_id: int | None = Query(default=None), active: bool | None = Query(default=None), db: Session = Depends(get_db)):
    q = select(Pod).options(selectinload(Pod.team)).order_by(Pod.name)
    if team_id is not None:
        q = q.where(Pod.team_id == team_id)
    if active is not None:
        q = q.where(Pod.is_active == active)
    counts = _emp_counts(db, Employee.pod_id)
    return [pod_out(p, counts.get(p.id, 0)) for p in db.scalars(q)]


@router.get("/pods/{pod_id}")
def pod_detail(pod_id: int, db: Session = Depends(get_db)):
    p = get_or_404(db, Pod, pod_id, "Pod")
    emps = db.scalars(select(Employee).where(Employee.pod_id == p.id).options(
        selectinload(Employee.authorized_brands), selectinload(Employee.qualified_processes)).order_by(Employee.full_name))
    out = [employee_out(e) for e in emps]
    return {**pod_out(p, sum(1 for e in out if e["is_active"])), "employees": out}


@router.post("/pods", status_code=201)
def create_pod(data: PodIn, db: Session = Depends(get_db), who: str = Depends(actor)):
    team = get_or_404(db, Team, data.team_id, "Team")
    if not team.is_active:
        fail(422, "Cannot add a pod to an inactive team.")
    if _by_name(db, Pod, data.name):
        fail(409, "A pod with this name already exists.")
    p = Pod(name=data.name, team_id=team.id)
    db.add(p)
    db.flush()
    audit.record(db, who, "config", "Pod created", action="created pod", target=f"{p.name} → {team.name}", entity_type="pod", entity_id=p.id)
    commit(db)
    return pod_out(p)


@router.patch("/pods/{pod_id}")
def update_pod(pod_id: int, data: PodUpdate, db: Session = Depends(get_db), who: str = Depends(actor)):
    p = get_or_404(db, Pod, pod_id, "Pod")
    changes = data.model_dump(exclude_unset=True)
    if changes.get("name") and _by_name(db, Pod, changes["name"], p.id):
        fail(409, "A pod with this name already exists.")
    detail = []
    if "team_id" in changes and changes["team_id"] is not None and changes["team_id"] != p.team_id:
        team = get_or_404(db, Team, changes["team_id"], "Team")
        if not team.is_active:
            fail(422, "Cannot move a pod into an inactive team.")
        # Keep every relationship consistent: members and not-yet-published shifts follow the pod.
        moved = db.query(Employee).filter(Employee.pod_id == p.id).update({Employee.team_id: team.id})
        open_revisions = select(RosterRevision.id).where(RosterRevision.open_flag == 1)
        db.query(Shift).filter(Shift.pod_id == p.id, Shift.revision_id.in_(open_revisions)).update(
            {Shift.team_id: team.id}, synchronize_session=False)
        detail.append(f"moved to team '{team.name}' ({moved} employee(s) followed)")
        p.team_id = team.id
    for k in ("name", "is_active"):
        if k in changes and changes[k] is not None:
            if k == "is_active" and changes[k] != p.is_active:
                detail.append("reactivated" if changes[k] else "deactivated")
            setattr(p, k, changes[k])
    audit.record(db, who, "config", "Pod updated", action="updated pod", target=p.name, detail="; ".join(detail) or ", ".join(changes),
                 entity_type="pod", entity_id=p.id)
    commit(db)
    return pod_out(p)


# ------------------------------------------------------------------ brands
@router.get("/brands")
def list_brands(active: bool | None = Query(default=None), db: Session = Depends(get_db)):
    q = select(Brand).options(selectinload(Brand.processes)).order_by(Brand.name)
    if active is not None:
        q = q.where(Brand.is_active == active)
    counts = dict(db.execute(select(employee_brands.c.brand_id, func.count()).group_by(employee_brands.c.brand_id)).all())
    return [brand_out(b, counts.get(b.id, 0)) for b in db.scalars(q)]


@router.get("/brands/{brand_id}")
def brand_detail(brand_id: int, db: Session = Depends(get_db)):
    b = get_or_404(db, Brand, brand_id, "Brand")
    emps = db.scalars(select(Employee).join(employee_brands, employee_brands.c.employee_id == Employee.id)
                      .where(employee_brands.c.brand_id == b.id).options(
        selectinload(Employee.authorized_brands), selectinload(Employee.qualified_processes)).order_by(Employee.full_name))
    qual = dict(db.execute(select(employee_processes.c.process_id, func.count()).group_by(employee_processes.c.process_id)).all())
    return {**brand_out(b, 0), "processes": [process_out(p, qual.get(p.id, 0)) for p in sorted(b.processes, key=lambda x: x.name)],
            "authorized_employees": [employee_out(e) for e in emps]}


@router.post("/brands", status_code=201)
def create_brand(data: BrandIn, db: Session = Depends(get_db), who: str = Depends(actor)):
    if _by_name(db, Brand, data.name):
        fail(409, "A brand with this name already exists.")
    if db.scalar(select(Brand.id).where(func.upper(Brand.code) == data.code)):
        fail(409, "A brand with this code already exists.")
    b = Brand(**data.model_dump())
    db.add(b)
    db.flush()
    audit.record(db, who, "config", "Brand created", action="created brand", target=b.name, entity_type="brand", entity_id=b.id)
    commit(db)
    return brand_out(b)


@router.patch("/brands/{brand_id}")
def update_brand(brand_id: int, data: BrandUpdate, db: Session = Depends(get_db), who: str = Depends(actor)):
    b = get_or_404(db, Brand, brand_id, "Brand")
    changes = {k: v for k, v in data.model_dump(exclude_unset=True).items() if v is not None}
    if "name" in changes and _by_name(db, Brand, changes["name"], b.id):
        fail(409, "A brand with this name already exists.")
    if "code" in changes and db.scalar(select(Brand.id).where(func.upper(Brand.code) == changes["code"], Brand.id != b.id)):
        fail(409, "A brand with this code already exists.")
    event = "Brand updated"
    if "is_active" in changes and changes["is_active"] != b.is_active:
        event = "Brand reactivated" if changes["is_active"] else "Brand deactivated"
    for k, v in changes.items():
        setattr(b, k, v)
    audit.record(db, who, "config", event, action=event.split(" ", 1)[1] + " brand", target=b.name, detail=", ".join(changes),
                 entity_type="brand", entity_id=b.id)
    commit(db)
    return brand_out(b)


# ------------------------------------------------------------------ processes
@router.get("/processes")
def list_processes(brand_id: int | None = Query(default=None), active: bool | None = Query(default=None), db: Session = Depends(get_db)):
    q = select(Process).order_by(Process.name)
    if brand_id is not None:
        q = q.where(Process.brand_id == brand_id)
    if active is not None:
        q = q.where(Process.is_active == active)
    qual = dict(db.execute(select(employee_processes.c.process_id, func.count()).group_by(employee_processes.c.process_id)).all())
    return [process_out(p, qual.get(p.id, 0)) for p in db.scalars(q)]


def _process_dup(db, brand_id, name, exclude_id=None) -> bool:
    q = select(Process.id).where(Process.brand_id == brand_id, func.lower(Process.name) == name.lower())
    if exclude_id:
        q = q.where(Process.id != exclude_id)
    return db.scalar(q) is not None


@router.post("/processes", status_code=201)
def create_process(data: ProcessIn, db: Session = Depends(get_db), who: str = Depends(actor)):
    brand = get_or_404(db, Brand, data.brand_id, "Brand")
    if not brand.is_active:
        fail(422, "Cannot add a process to an inactive brand.")
    if _process_dup(db, brand.id, data.name):
        fail(409, "This brand already has a process with that name.")
    p = Process(**data.model_dump())
    db.add(p)
    db.flush()
    audit.record(db, who, "config", "Process created", action="added process", target=f"{p.name} → {brand.name}",
                 detail=f"required staff {p.required_staff}, goal {process_out(p)['sla_text']}", entity_type="process", entity_id=p.id)
    commit(db)
    return process_out(p)


@router.patch("/processes/{process_id}")
def update_process(process_id: int, data: ProcessUpdate, db: Session = Depends(get_db), who: str = Depends(actor)):
    p = get_or_404(db, Process, process_id, "Process")
    changes = {k: v for k, v in data.model_dump(exclude_unset=True).items() if v is not None or k in ("description",)}
    if "brand_id" in changes:
        brand = get_or_404(db, Brand, changes["brand_id"], "Brand")
        if changes["brand_id"] != p.brand_id:
            if db.query(Shift).filter(Shift.process_id == p.id).count() or db.query(employee_processes).filter(employee_processes.c.process_id == p.id).count():
                fail(409, "This process already has qualified employees or shifts, so it cannot move to another brand. Create a new process under the other brand instead.")
            if not brand.is_active:
                fail(422, "Cannot move a process into an inactive brand.")
    target_brand = changes.get("brand_id", p.brand_id)
    if "name" in changes and _process_dup(db, target_brand, changes["name"], p.id):
        fail(409, "This brand already has a process with that name.")
    goal_type = changes.get("service_goal_type", p.service_goal_type)
    if goal_type == "tat":
        hours = changes.get("turnaround_hours", p.turnaround_hours)
        if not hours:
            fail(422, "turnaround_hours is required for a turnaround-time goal.")
        changes.update(service_goal_type="tat", turnaround_hours=hours, service_goal_percent=None, service_goal_seconds=None)
    elif "service_goal_type" in changes or "service_goal_percent" in changes or "service_goal_seconds" in changes:
        changes.update(service_goal_type="answer", turnaround_hours=None,
                       service_goal_percent=changes.get("service_goal_percent") or p.service_goal_percent or 80,
                       service_goal_seconds=changes.get("service_goal_seconds") or p.service_goal_seconds or 20)
    event = "Process updated"
    if "is_active" in changes and changes["is_active"] != p.is_active:
        event = "Process reactivated" if changes["is_active"] else "Process deactivated"
    for k, v in changes.items():
        setattr(p, k, v)
    audit.record(db, who, "config", event, action=event.split(" ", 1)[1] + " process", target=p.name, detail=", ".join(changes),
                 entity_type="process", entity_id=p.id)
    commit(db)
    return process_out(p)
