"""Draft / validate / publish workflow.

Model
- A week has at most one *open* revision (Draft or Validated) and any number of historical
  Published / Superseded revisions.  Published revisions are immutable.
- Editing a week that only has a published revision first clones it into a new Draft
  (copy-on-write, `source_shift_id` points at the published original).  The published
  schedule is therefore untouched until the draft is explicitly published.
- The "working" revision of a week is its open draft if any, else its latest published one.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import RosterRevision, Shift
from app.models.phase2 import utcnow
from app.services import settings as settings_svc
from app.services.timeutil import monday_of, week_days
from app.services.validation import Ctx, Issue, ShiftLike, build_ctx, errors, validate

OPEN = ("Draft", "Validated")


def latest_published(db: Session, week: date) -> RosterRevision | None:
    return db.scalar(select(RosterRevision).where(RosterRevision.week_start == week, RosterRevision.status == "Published")
                     .order_by(RosterRevision.version_no.desc()).limit(1))


def open_revision(db: Session, week: date) -> RosterRevision | None:
    return db.scalar(select(RosterRevision).where(RosterRevision.week_start == week, RosterRevision.open_flag == 1))


def working_revision(db: Session, week: date) -> RosterRevision | None:
    return open_revision(db, week) or latest_published(db, week)


def working_revisions(db: Session, weeks: list[date]) -> dict[date, RosterRevision]:
    out = {}
    for w in weeks:
        r = working_revision(db, w)
        if r:
            out[w] = r
    return out


def ensure_draft(db: Session, week: date, actor: str) -> RosterRevision:
    """Return the open draft for `week`, creating it (cloned from the published revision) if needed."""
    existing = open_revision(db, week)
    if existing:
        return existing
    base = latest_published(db, week)
    next_no = (db.scalar(select(func.max(RosterRevision.version_no))) or 0) + 1
    rev = RosterRevision(week_start=week, version_no=next_no, status="Draft", open_flag=1,
                         base_revision_id=base.id if base else None, created_by=actor, last_edited_by=actor,
                         note=f"Draft based on v{base.version_no}" if base else None)
    try:
        with db.begin_nested():
            db.add(rev)
            db.flush()
    except IntegrityError:  # a concurrent request created the draft first
        existing = open_revision(db, week)
        if existing:
            return existing
        raise
    if base:
        for s in db.scalars(select(Shift).where(Shift.revision_id == base.id)):
            db.add(Shift(revision_id=rev.id, employee_id=s.employee_id, shift_date=s.shift_date, shift_type=s.shift_type,
                         start_time=s.start_time, end_time=s.end_time, break_minutes=s.break_minutes, team_id=s.team_id,
                         pod_id=s.pod_id, brand_id=s.brand_id, process_id=s.process_id, notes=s.notes, source_shift_id=s.id))
    db.flush()
    return rev


def touch(rev: RosterRevision, actor: str):
    """Any edit invalidates a previous validation."""
    rev.last_edited_by = actor
    rev.updated_at = utcnow()
    if rev.status == "Validated":
        rev.status, rev.validated_at, rev.validated_by = "Draft", None, None


def editable_clone(db: Session, shift: Shift, actor: str) -> tuple[Shift, RosterRevision]:
    """Map any shift id onto the shift in the week's open draft that should be edited."""
    rev = shift.revision
    if rev.status in OPEN:
        return shift, rev
    draft = ensure_draft(db, rev.week_start, actor)
    clone = db.scalar(select(Shift).where(Shift.revision_id == draft.id, Shift.source_shift_id == shift.id))
    if clone is None:
        raise HTTPException(409, "This shift was already removed from the draft roster.")
    return clone, draft


_FIELDS = ("employee_id", "shift_date", "start_time", "end_time", "break_minutes", "brand_id", "process_id", "team_id", "pod_id", "notes")


def shift_changed(s: Shift, source: Shift | None) -> bool:
    return source is None or any(getattr(s, f) != getattr(source, f) for f in _FIELDS)


def changes_count(db: Session, rev: RosterRevision) -> int:
    drafts = list(db.scalars(select(Shift).where(Shift.revision_id == rev.id)))
    if not rev.base_revision_id:
        return len(drafts)
    sources = {s.id: s for s in db.scalars(select(Shift).where(Shift.revision_id == rev.base_revision_id))}
    kept = {s.source_shift_id for s in drafts if s.source_shift_id}
    n = sum(1 for s in drafts if shift_changed(s, sources.get(s.source_shift_id)))
    return n + sum(1 for sid in sources if sid not in kept)


def working_pool(db: Session, around: date, actor_week: date | None = None) -> list[Shift]:
    """Shifts of the working revisions of the week containing `around` and its neighbours (for rest checks)."""
    wk = monday_of(around)
    revs = working_revisions(db, [wk - timedelta(days=7), wk, wk + timedelta(days=7)])
    if not revs:
        return []
    return list(db.scalars(select(Shift).where(Shift.revision_id.in_([r.id for r in revs.values()]))))


def context_for_date(db: Session, around: date) -> Ctx:
    wk = monday_of(around)
    return build_ctx(db, settings_svc.load(db), working_pool(db, around), (wk - timedelta(days=7), wk + timedelta(days=14)))


def validate_revision(db: Session, rev: RosterRevision) -> list[dict]:
    """Validate every shift of a revision against its own contents plus neighbouring weeks' working shifts."""
    wk = rev.week_start
    pool = list(db.scalars(select(Shift).where(Shift.revision_id == rev.id)))
    neighbours = working_revisions(db, [wk - timedelta(days=7), wk + timedelta(days=7)])
    if neighbours:
        pool += list(db.scalars(select(Shift).where(Shift.revision_id.in_([r.id for r in neighbours.values()]))))
    ctx = build_ctx(db, settings_svc.load(db), pool, (wk - timedelta(days=7), wk + timedelta(days=14)))
    out = []
    for s in pool:
        if s.revision_id != rev.id:
            continue
        for i in validate(ShiftLike.from_row(s), ctx):
            out.append({"shift_id": s.id, **i.dict()})
    return out


def publish(db: Session, rev: RosterRevision, actor: str, note: str | None) -> RosterRevision:
    if rev.status not in OPEN:
        raise HTTPException(409, "Only a draft revision can be published.")
    issues = validate_revision(db, rev)
    blocking = [i for i in issues if i["severity"] == "error"]
    if blocking:
        raise HTTPException(422, {"message": f"{len(blocking)} conflict(s) must be resolved before publishing.", "issues": issues})
    now = utcnow()
    rev.changes_count = changes_count(db, rev)
    previous = latest_published(db, rev.week_start)
    if previous:
        previous.status = "Superseded"
    rev.status, rev.open_flag = "Published", None
    rev.validated_by, rev.validated_at = rev.validated_by or actor, rev.validated_at or now
    rev.published_by, rev.published_at = actor, now
    if note:
        rev.note = note
    db.flush()
    return rev


def revision_dict(r: RosterRevision, shift_count: int | None = None) -> dict:
    return {
        "id": r.id, "week_start": r.week_start.isoformat(), "version_no": r.version_no, "version": f"v{r.version_no}",
        "status": r.status, "base_revision_id": r.base_revision_id, "note": r.note, "changes": r.changes_count,
        "created_by": r.created_by, "created_at": r.created_at.isoformat(), "last_edited_by": r.last_edited_by,
        "validated_by": r.validated_by, "validated_at": r.validated_at.isoformat() if r.validated_at else None,
        "published_by": r.published_by, "published_at": r.published_at.isoformat() if r.published_at else None,
        "shift_count": shift_count,
    }


def focus_date(db: Session) -> date:
    """Date the UI should open on: today if the roster has shifts within 3 weeks, else the nearest shift date."""
    today = date.today()
    near = db.scalar(select(func.count(Shift.id)).where(Shift.shift_date >= today - timedelta(days=21),
                                                        Shift.shift_date <= today + timedelta(days=21)))
    if near:
        return today
    row = db.execute(select(Shift.shift_date).order_by(func.abs(func.datediff(Shift.shift_date, today))).limit(1)).first()
    return row[0] if row else today
