"""Schedule, shifts and the draft / validate / publish roster workflow."""
from datetime import date, time, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import actor, client_ip, commit, fail, get_or_404
from app.db.session import get_db
from app.models import Brand, Employee, Process, RosterRevision, Shift, TimeOffRequest
from app.models.phase2 import utcnow
from app.schemas.api import RosterAction, ShiftIn, ShiftProposal, ShiftUpdate
from app.services import audit, roster, settings as settings_svc
from app.services.timeutil import monday_of, paid_hours, week_days
from app.services.validation import Ctx, Issue, ShiftLike, build_ctx, errors, validate

router = APIRouter(prefix="/api/v1", tags=["Schedule"])
ASSIGNMENT_FIELDS = {"employee_id", "shift_date", "start_time", "end_time", "brand_id", "process_id", "team_id", "pod_id"}


def hhmm(t: time) -> str:
    return t.strftime("%H:%M")


# ------------------------------------------------------------------ serialisation
def shift_dict(s: Shift, source: Shift | None = None, issues: list[Issue] | None = None) -> dict:
    status = "Published" if s.revision.status in ("Published", "Superseded") else (
        "Published" if source is not None and not roster.shift_changed(s, source) else "Draft")
    return {
        "id": s.id, "revision_id": s.revision_id, "week_start": s.revision.week_start.isoformat(), "employee_id": s.employee_id,
        "date": s.shift_date.isoformat(), "shift_type": s.shift_type, "start_time": hhmm(s.start_time), "end_time": hhmm(s.end_time),
        "overnight": s.end_time <= s.start_time, "break_minutes": s.break_minutes,
        "paid_hours": round(paid_hours(s.start_time, s.end_time, s.break_minutes), 2),
        "team_id": s.team_id, "pod_id": s.pod_id, "brand_id": s.brand_id, "process_id": s.process_id, "notes": s.notes,
        "status": status, "source_shift_id": s.source_shift_id, "issues": [i.dict() for i in (issues or [])],
    }


def _sources(db: Session, shifts: list[Shift]) -> dict[int, Shift]:
    ids = {s.source_shift_id for s in shifts if s.source_shift_id}
    return {x.id: x for x in db.scalars(select(Shift).where(Shift.id.in_(ids)))} if ids else {}


def _week_start(week: date) -> date:
    if week.weekday() != 0:
        fail(422, "week_start must be a Monday.")
    return week


def _ctx(db: Session, around: date, exclude_ids: set[int] | None = None) -> Ctx:
    wk = monday_of(around)
    pool = [s for s in roster.working_pool(db, around) if not exclude_ids or s.id not in exclude_ids]
    return build_ctx(db, settings_svc.load(db), pool, (wk - timedelta(days=7), wk + timedelta(days=14)))


def _check(db: Session, like: ShiftLike, exclude_ids: set[int] | None = None) -> list[Issue]:
    like.id = None
    return validate(like, _ctx(db, like.date, exclude_ids))


def _reject(issues: list[Issue], message: str = "This assignment is not allowed."):
    errs = errors(issues)
    if errs:
        fail(422, message, issues=[i.dict() for i in issues])


def _label(db: Session, s: Shift) -> str:
    e = db.get(Employee, s.employee_id) if s.employee_id else None
    return f"{e.full_name if e else 'Open shift'} · {s.shift_date.strftime('%b')} {s.shift_date.day}"


def _template_type(templates: dict, start: time, end: time) -> str:
    for name, t in templates.items():
        if t["start"] == hhmm(start) and t["end"] == hhmm(end):
            return name
    return "Custom"


# ------------------------------------------------------------------ reading the schedule
@router.get("/meta")
def meta(db: Session = Depends(get_db)):
    """Bootstrap values for the UI."""
    return {"server_date": date.today().isoformat(), "focus_date": roster.focus_date(db).isoformat(),
            "shift_templates": settings_svc.load(db)["shift_templates"]}


@router.get("/schedule")
def get_schedule(start: date, end: date, db: Session = Depends(get_db)):
    """Working schedule (open draft if present, else latest published) for the weeks covering [start, end]."""
    if end < start or (end - start).days > 70:
        fail(422, "Range must be 0-70 days with end on or after start.")
    first, last = monday_of(start), monday_of(end)
    weeks = [first + timedelta(days=7 * i) for i in range(((last - first).days // 7) + 1)]
    revs = roster.working_revisions(db, weeks)
    rows = list(db.scalars(select(Shift).where(Shift.revision_id.in_([r.id for r in revs.values()] or [0]),
                                               Shift.shift_date >= first, Shift.shift_date <= last + timedelta(days=6))
                           .options(selectinload(Shift.revision)).order_by(Shift.shift_date, Shift.start_time, Shift.id)))
    seen = {r.id for r in rows}
    pool = rows + [s for s in roster.working_pool(db, first - timedelta(days=7)) + roster.working_pool(db, last + timedelta(days=7))
                   if s.id not in seen]
    ctx = build_ctx(db, settings_svc.load(db), pool, (first - timedelta(days=7), last + timedelta(days=14)))
    src = _sources(db, rows)
    out = [shift_dict(s, src.get(s.source_shift_id), validate(ShiftLike.from_row(s), ctx)) for s in rows]
    leave = db.scalars(select(TimeOffRequest).where(TimeOffRequest.status != "Rejected", TimeOffRequest.end_date >= first,
                                                    TimeOffRequest.start_date <= last + timedelta(days=6)))
    status = []
    for w in weeks:
        r = revs.get(w)
        pub = roster.latest_published(db, w)
        status.append({"week_start": w.isoformat(), "revision": roster.revision_dict(r) if r else None,
                       "status": r.status if r else "Draft", "has_open_draft": bool(r and r.status in roster.OPEN),
                       "published_version": f"v{pub.version_no}" if pub else None})
    return {"start": first.isoformat(), "end": (last + timedelta(days=6)).isoformat(), "weeks": status, "shifts": out,
            "leave": [leave_brief(l) for l in leave]}


def leave_brief(l: TimeOffRequest) -> dict:
    return {"id": l.id, "employee_id": l.employee_id, "start_date": l.start_date.isoformat(), "end_date": l.end_date.isoformat(),
            "leave_type": l.leave_type, "status": l.status}


@router.get("/schedule/published")
def get_published(start: date, end: date, employee_id: int | None = None, db: Session = Depends(get_db)):
    """The employee-visible schedule: published revisions only.  Drafts never appear here."""
    first, last = monday_of(start), monday_of(end)
    weeks = [first + timedelta(days=7 * i) for i in range(((last - first).days // 7) + 1)]
    revs = [r for r in (roster.latest_published(db, w) for w in weeks) if r]
    q = select(Shift).where(Shift.revision_id.in_([r.id for r in revs] or [0]), Shift.shift_date >= start, Shift.shift_date <= end)
    if employee_id:
        q = q.where(Shift.employee_id == employee_id)
    rows = db.scalars(q.options(selectinload(Shift.revision)).order_by(Shift.shift_date, Shift.start_time)).all()
    return {"shifts": [shift_dict(s) for s in rows], "revisions": [roster.revision_dict(r) for r in revs]}


# ------------------------------------------------------------------ creating shifts
def _build_like(db: Session, data: ShiftIn) -> ShiftLike:
    team_id, pod_id = data.team_id, data.pod_id
    if data.employee_id:
        emp = get_or_404(db, Employee, data.employee_id, "Employee")
        team_id = team_id if team_id is not None else emp.team_id
        pod_id = pod_id if pod_id is not None else (emp.pod_id if team_id == emp.team_id else None)
    return ShiftLike(None, data.employee_id, data.date, data.start_time, data.end_time, data.break_minutes,
                     data.brand_id, data.process_id, team_id, pod_id, data.shift_type)


@router.post("/shifts/preview")
def preview_shift(data: ShiftIn, db: Session = Depends(get_db)):
    """Dry-run validation for the Add Shift dialog. Nothing is saved."""
    like = _build_like(db, data)
    issues = _check(db, like)
    return {"can_save": not errors(issues), "issues": [i.dict() for i in issues], "team_id": like.team_id, "pod_id": like.pod_id}


@router.post("/shifts", status_code=201)
def create_shift(data: ShiftIn, db: Session = Depends(get_db), who: str = Depends(actor)):
    like = _build_like(db, data)
    issues = _check(db, like)
    _reject(issues, "This shift cannot be saved.")
    rev = roster.ensure_draft(db, monday_of(data.date), who)
    s = Shift(revision_id=rev.id, employee_id=like.employee_id, shift_date=like.date, shift_type=like.shift_type, start_time=like.start,
              end_time=like.end, break_minutes=like.break_minutes, team_id=like.team_id, pod_id=like.pod_id, brand_id=like.brand_id,
              process_id=like.process_id, notes=data.notes)
    db.add(s)
    roster.touch(rev, who)
    db.flush()
    audit.record(db, who, "shift", "Shift created", action="added a shift for", target=_label(db, s),
                 detail=f"{s.shift_type} {hhmm(s.start_time)}–{hhmm(s.end_time)} · draft v{rev.version_no}", entity_type="shift",
                 entity_id=s.id, employee_id=s.employee_id)
    commit(db)
    s = db.scalar(select(Shift).where(Shift.id == s.id).options(selectinload(Shift.revision)))
    return {"shift": shift_dict(s, None, issues), "revision": roster.revision_dict(s.revision), "warnings": [i.dict() for i in issues]}


@router.get("/shifts/{shift_id}")
def get_shift(shift_id: int, db: Session = Depends(get_db)):
    s = db.scalar(select(Shift).where(Shift.id == shift_id).options(selectinload(Shift.revision)))
    if s is None:
        fail(404, "Shift not found")
    like = ShiftLike.from_row(s)
    issues = validate(like, _ctx(db, s.shift_date, {s.id}))
    return shift_dict(s, db.get(Shift, s.source_shift_id) if s.source_shift_id else None, issues)


# ------------------------------------------------------------------ editing / moving
def _exclusions(db: Session, s: Shift) -> set[int]:
    ids = {s.id}
    if s.source_shift_id:
        ids.add(s.source_shift_id)
    ids |= set(db.scalars(select(Shift.id).where(Shift.source_shift_id == s.id)))
    return ids


def _apply(db: Session, s: Shift, d: dict, templates: dict) -> dict:
    """Return the full proposed field set for `s` after applying request `d`."""
    new = {"employee_id": s.employee_id, "shift_date": s.shift_date, "shift_type": s.shift_type, "start_time": s.start_time,
           "end_time": s.end_time, "break_minutes": s.break_minutes, "team_id": s.team_id, "pod_id": s.pod_id,
           "brand_id": s.brand_id, "process_id": s.process_id, "notes": s.notes}
    if d.get("unassign"):
        new["employee_id"] = None
    elif d.get("employee_id") is not None:
        new["employee_id"] = d["employee_id"]
        if d["employee_id"] != s.employee_id:
            emp = get_or_404(db, Employee, d["employee_id"], "Employee")
            if d.get("team_id") is None:
                new["team_id"] = emp.team_id
            if d.get("pod_id") is None and not d.get("clear_pod"):
                new["pod_id"] = emp.pod_id
    for src, dst in (("date", "shift_date"), ("start_time", "start_time"), ("end_time", "end_time"), ("break_minutes", "break_minutes"),
                     ("team_id", "team_id"), ("pod_id", "pod_id"), ("brand_id", "brand_id"), ("process_id", "process_id"), ("notes", "notes")):
        if d.get(src) is not None:
            new[dst] = d[src]
    if d.get("clear_pod"):
        new["pod_id"] = None
    if new["start_time"] == new["end_time"]:
        fail(422, "Start and end time cannot be the same.")
    if d.get("shift_type"):
        new["shift_type"] = d["shift_type"]
        if d["shift_type"] != "Custom" and d.get("start_time") is None and d.get("end_time") is None and d["shift_type"] in templates:
            tpl = templates[d["shift_type"]]
            new["start_time"], new["end_time"] = time.fromisoformat(tpl["start"]), time.fromisoformat(tpl["end"])
    elif d.get("start_time") is not None or d.get("end_time") is not None:
        new["shift_type"] = _template_type(templates, new["start_time"], new["end_time"])
    return new


def _like(s: Shift, new: dict) -> ShiftLike:
    return ShiftLike(None, new["employee_id"], new["shift_date"], new["start_time"], new["end_time"], new["break_minutes"],
                     new["brand_id"], new["process_id"], new["team_id"], new["pod_id"], new["shift_type"])


def _request_dict(data) -> dict:
    return data.model_dump(exclude_unset=True)


@router.post("/shifts/{shift_id}/propose")
def propose_change(shift_id: int, data: ShiftProposal, db: Session = Depends(get_db)):
    """Drag-and-drop proposal: validate and summarise a move without saving anything."""
    s = db.scalar(select(Shift).where(Shift.id == shift_id).options(selectinload(Shift.revision)))
    if s is None:
        fail(404, "Shift not found")
    templates = settings_svc.load(db)["shift_templates"]
    new = _apply(db, s, _request_dict(data), templates)
    issues = _check(db, _like(s, new), _exclusions(db, s))
    names = {e.id: e.full_name for e in db.scalars(select(Employee).where(Employee.id.in_([x for x in (s.employee_id, new["employee_id"]) if x] or [0])))}
    changes = []
    if new["employee_id"] != s.employee_id:
        changes.append({"field": "employee", "from": names.get(s.employee_id, "Open shift"), "to": names.get(new["employee_id"], "Open shift")})
    if new["shift_date"] != s.shift_date:
        changes.append({"field": "date", "from": s.shift_date.isoformat(), "to": new["shift_date"].isoformat()})
    if (new["start_time"], new["end_time"]) != (s.start_time, s.end_time):
        changes.append({"field": "time", "from": f"{hhmm(s.start_time)}–{hhmm(s.end_time)}", "to": f"{hhmm(new['start_time'])}–{hhmm(new['end_time'])}"})
    if (new["team_id"], new["pod_id"]) != (s.team_id, s.pod_id):
        changes.append({"field": "team/pod", "from": f"{s.team_id}/{s.pod_id}", "to": f"{new['team_id']}/{new['pod_id']}"})
    return {"shift_id": s.id, "can_apply": not errors(issues), "changes": changes, "issues": [i.dict() for i in issues],
            "revision_status": s.revision.status, "affects_published": s.revision.status == "Published",
            "note": "Applying this change saves it to the draft roster. The published schedule is not changed until you publish."}


@router.patch("/shifts/{shift_id}")
def update_shift(shift_id: int, data: ShiftUpdate, db: Session = Depends(get_db), who: str = Depends(actor)):
    s = db.scalar(select(Shift).where(Shift.id == shift_id).options(selectinload(Shift.revision)))
    if s is None:
        fail(404, "Shift not found")
    d = _request_dict(data)
    templates = settings_svc.load(db)["shift_templates"]
    new = _apply(db, s, d, templates)
    relevant_change = any(
        (new[f] != getattr(s, f)) for f in ("employee_id", "shift_date", "start_time", "end_time", "brand_id", "process_id", "team_id", "pod_id"))
    issues: list[Issue] = []
    if relevant_change:
        issues = _check(db, _like(s, new), _exclusions(db, s))
        _reject(issues, "This change cannot be saved.")
    target, rev = roster.editable_clone(db, s, who)
    old_label, old_emp, old_date = _label(db, target), target.employee_id, target.shift_date
    new_week = monday_of(new["shift_date"])
    if new_week != rev.week_start:  # moved to another week: leave the old draft, land in the target week's draft
        dest = roster.ensure_draft(db, new_week, who)
        moved = Shift(revision_id=dest.id, **new)
        db.add(moved)
        db.delete(target)
        roster.touch(rev, who)
        roster.touch(dest, who)
        db.flush()
        result, result_rev = moved, dest
    else:
        for k, v in new.items():
            setattr(target, k, v)
        roster.touch(rev, who)
        result, result_rev = target, rev
    if new["employee_id"] != old_emp:
        event, action = "Shift reassigned", "reassigned a shift for"
    elif new["shift_date"] != old_date:
        event, action = "Shift moved", "moved a shift for"
    else:
        event, action = "Shift edited", "edited a shift for"
    audit.record(db, who, "shift", event, action=action, target=old_label,
                 detail=f"now {_label(db, result)} · {hhmm(result.start_time)}–{hhmm(result.end_time)} · draft v{result_rev.version_no}",
                 entity_type="shift", entity_id=result.id, employee_id=result.employee_id or old_emp)
    commit(db)
    result = db.scalar(select(Shift).where(Shift.id == result.id).options(selectinload(Shift.revision)))
    return {"shift": shift_dict(result, None, issues), "revision": roster.revision_dict(result.revision), "warnings": [i.dict() for i in issues]}


@router.delete("/shifts/{shift_id}")
def remove_shift(shift_id: int, db: Session = Depends(get_db), who: str = Depends(actor)):
    """Remove a shift from the draft roster (a published revision is never modified)."""
    s = db.scalar(select(Shift).where(Shift.id == shift_id).options(selectinload(Shift.revision)))
    if s is None:
        fail(404, "Shift not found")
    target, rev = roster.editable_clone(db, s, who)
    label, emp = _label(db, target), target.employee_id
    db.delete(target)
    roster.touch(rev, who)
    audit.record(db, who, "shift", "Shift removed", action="removed a shift for", target=label, detail=f"draft v{rev.version_no}",
                 entity_type="shift", entity_id=shift_id, employee_id=emp)
    commit(db)
    return {"removed": True, "revision": roster.revision_dict(rev)}


@router.get("/shifts/{shift_id}/eligible")
def eligible_replacements(shift_id: int, db: Session = Depends(get_db)):
    """Employees who may take this shift: active, authorised for the brand, qualified for the process,
    available, no approved leave, no overlap.  Employees failing any hard check are not returned."""
    s = db.scalar(select(Shift).where(Shift.id == shift_id).options(selectinload(Shift.revision)))
    if s is None:
        fail(404, "Shift not found")
    ctx = _ctx(db, s.shift_date, _exclusions(db, s))
    out = []
    for e in sorted(ctx.employees.values(), key=lambda x: x.full_name):
        if e.id == s.employee_id or not e.is_active:
            continue
        like = ShiftLike(None, e.id, s.shift_date, s.start_time, s.end_time, s.break_minutes, s.brand_id, s.process_id, e.team_id, e.pod_id, s.shift_type)
        issues = validate(like, ctx)
        if errors(issues):
            continue
        wk = monday_of(s.shift_date)
        hours = sum(o.hours() for o in ctx.pool.get(e.id, []) if monday_of(o.date) == wk)
        out.append({"employee_id": e.id, "name": e.full_name, "designation": e.designation, "pod_id": e.pod_id,
                    "home_brand_id": e.home_brand_id, "same_pod": e.pod_id == s.pod_id, "week_hours": round(hours, 1),
                    "contract_hours": e.contract_hours, "warnings": [i.dict() for i in issues],
                    "reasons": [{"ok": True, "text": "Authorised for this brand"}, {"ok": True, "text": "Qualified for this process"},
                                {"ok": True, "text": f"Availability: {e.availability}"}, {"ok": True, "text": "No approved leave or overlapping shift"},
                                {"ok": hours + paid_hours(s.start_time, s.end_time, s.break_minutes) <= e.contract_hours,
                                 "text": f"{hours:.1f}h of {e.contract_hours}h scheduled this week"}]})
    out.sort(key=lambda r: (len(r["warnings"]), not r["same_pod"], r["week_hours"], r["name"]))
    return out


# ------------------------------------------------------------------ roster workflow
def _week_rev(db: Session, week: date) -> RosterRevision:
    return roster.open_revision(db, week) or fail(409, "There is no draft for this week. Make a change first.")


@router.get("/roster/revisions")
def list_revisions(week_start: date | None = None, status: str | None = None, limit: int = Query(default=100, le=500), db: Session = Depends(get_db)):
    q = select(RosterRevision).order_by(RosterRevision.version_no.desc()).limit(limit)
    if week_start:
        q = q.where(RosterRevision.week_start == week_start)
    if status:
        q = q.where(RosterRevision.status == status)
    return [roster.revision_dict(r) for r in db.scalars(q)]


@router.post("/roster/weeks/{week_start}/validate")
def validate_week(week_start: date, db: Session = Depends(get_db), who: str = Depends(actor)):
    week = _week_start(week_start)
    rev = roster.working_revision(db, week)
    if rev is None:
        return {"status": "Draft", "issues": [], "errors": 0, "warnings": 0, "revision": None}
    issues = roster.validate_revision(db, rev)
    n_err = sum(1 for i in issues if i["severity"] == "error")
    n_warn = len(issues) - n_err
    if rev.status in roster.OPEN:
        if n_err == 0:
            rev.status, rev.validated_by, rev.validated_at = "Validated", who, utcnow()
        else:
            rev.status, rev.validated_by, rev.validated_at = "Draft", None, None
        audit.record(db, who, "shift", "Roster validated" if n_err == 0 else "Conflict detected", action="validated roster",
                     target=f"Week of {week.isoformat()} · v{rev.version_no}", detail=f"{n_err} conflict(s), {n_warn} warning(s)",
                     entity_type="revision", entity_id=rev.id)
        commit(db)
    return {"status": rev.status, "issues": issues, "errors": n_err, "warnings": n_warn, "revision": roster.revision_dict(rev)}


@router.post("/roster/weeks/{week_start}/save-draft")
def save_draft(week_start: date, data: RosterAction, db: Session = Depends(get_db), who: str = Depends(actor)):
    """Edits are written to the draft as they are made; this records an explicit save point. It never publishes."""
    rev = _week_rev(db, _week_start(week_start))
    if data.note:
        rev.note = data.note
    rev.last_edited_by = who
    rev.changes_count = roster.changes_count(db, rev)
    audit.record(db, who, "shift", "Draft saved", action="saved draft", target=f"Week of {rev.week_start.isoformat()} · v{rev.version_no}",
                 detail=f"{rev.changes_count} change(s)" + (f" · {data.note}" if data.note else ""), entity_type="revision", entity_id=rev.id)
    commit(db)
    return roster.revision_dict(rev)


@router.post("/roster/weeks/{week_start}/publish")
def publish_week(week_start: date, data: RosterAction, db: Session = Depends(get_db), who: str = Depends(actor)):
    if not data.confirm:
        fail(422, "Publishing requires explicit confirmation (confirm: true).")
    rev = _week_rev(db, _week_start(week_start))
    roster.publish(db, rev, who, data.note)
    audit.record(db, who, "publish", "Roster published", action="published roster", target=f"v{rev.version_no} · Week of {rev.week_start.isoformat()}",
                 detail=f"{rev.changes_count} changes", entity_type="revision", entity_id=rev.id)
    commit(db)
    return roster.revision_dict(rev)


@router.post("/roster/weeks/{week_start}/discard-draft")
def discard_draft(week_start: date, db: Session = Depends(get_db), who: str = Depends(actor)):
    rev = _week_rev(db, _week_start(week_start))
    if rev.base_revision_id is None:
        fail(409, "This week has never been published, so its draft cannot be discarded. Remove shifts individually instead.")
    v = rev.version_no
    db.delete(rev)
    audit.record(db, who, "shift", "Draft discarded", action="discarded draft", target=f"Week of {week_start.isoformat()} · v{v}",
                 entity_type="revision", entity_id=None)
    commit(db)
    return {"discarded": True}
