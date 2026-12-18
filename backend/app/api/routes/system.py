"""Settings and activity / audit trail."""
from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import actor, commit, fail
from app.db.session import get_db
from app.models import AuditEvent
from app.schemas.api import RulesUpdate
from app.services import audit, settings as settings_svc

router = APIRouter(prefix="/api/v1", tags=["Settings & activity"])
KNOWN_RULES = {"rest", "rest_blocking", "leave", "cert", "claim", "swap"}
NOT_ENFORCED = {"claim": "No employee portal exists yet, so open-shift claiming is not available.",
                "swap": "No employee portal exists yet, so peer swaps are not available."}


@router.get("/settings")
def get_settings(db: Session = Depends(get_db)):
    return {**settings_svc.load(db), "not_enforced": NOT_ENFORCED,
            "always_enforced": {"cert": "Brand authorisation and process qualification are always enforced by the server."}}


@router.put("/settings")
def update_settings(data: RulesUpdate, db: Session = Depends(get_db), who: str = Depends(actor)):
    changes = data.model_dump(exclude_unset=True, exclude_none=True)
    current = settings_svc.load(db)
    detail = []
    if "rules" in changes:
        unknown = set(changes["rules"]) - KNOWN_RULES
        if unknown:
            fail(422, f"Unknown rule(s): {sorted(unknown)}")
        if changes["rules"].get("cert") is False:
            fail(422, "Brand authorisation and process qualification are always enforced and cannot be switched off.")
        merged = {**current["rules"], **changes["rules"]}
        settings_svc.save(db, "rules", merged, who)
        detail += [f"{k}={'on' if v else 'off'}" for k, v in changes["rules"].items() if current["rules"].get(k) != v]
    for key in ("min_rest_hours", "max_daily_hours", "max_weekly_hours", "coverage_target"):
        if key in changes and changes[key] != current.get(key):
            settings_svc.save(db, key, changes[key], who)
            detail.append(f"{key}={changes[key]}")
    if detail:
        audit.record(db, who, "config", "Settings changed", action="changed scheduling rules", target="Scheduling rules", detail=", ".join(detail),
                     entity_type="settings")
    commit(db)
    return get_settings(db)


@router.get("/activity")
def activity(kind: str | None = None, q: str | None = None, limit: int = Query(default=50, ge=1, le=500), offset: int = Query(default=0, ge=0),
             db: Session = Depends(get_db)):
    stmt = select(AuditEvent).order_by(AuditEvent.occurred_at.desc(), AuditEvent.id.desc())
    if kind:
        stmt = stmt.where(AuditEvent.kind == kind)
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(or_(func.lower(AuditEvent.target).like(like), func.lower(AuditEvent.actor).like(like), func.lower(AuditEvent.event).like(like)))
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    rows = db.scalars(stmt.limit(limit).offset(offset)).all()
    return {"total": total, "items": [{"id": a.id, "at": a.occurred_at.isoformat(), "actor": a.actor, "kind": a.kind, "event": a.event,
                                      "action": a.action, "target": a.target, "detail": a.detail, "ip": a.ip,
                                      "entity_type": a.entity_type, "entity_id": a.entity_id} for a in rows]}
