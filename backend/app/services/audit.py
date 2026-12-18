"""Persistent audit trail. Every mutating endpoint records an event in the same transaction."""
from sqlalchemy.orm import Session

from app.models import AuditEvent


def record(db: Session, actor: str, kind: str, event: str, *, action: str = "", target: str = "",
           detail: str | None = None, entity_type: str | None = None, entity_id: int | None = None,
           employee_id: int | None = None, ip: str | None = None) -> AuditEvent:
    row = AuditEvent(actor=actor, kind=kind, event=event, action=action or event.lower(), target=target,
                     detail=detail, entity_type=entity_type, entity_id=entity_id, employee_id=employee_id, ip=ip)
    db.add(row)
    return row
