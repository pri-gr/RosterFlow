"""Scheduling rules stored in MySQL and enforced by the validation engine."""
from sqlalchemy.orm import Session

from app.models import AppSetting

DEFAULT_SETTINGS = {
    "rules": {"rest": True, "rest_blocking": False, "leave": True, "cert": True, "claim": True, "swap": False},
    "min_rest_hours": 11,
    "max_daily_hours": 12,
    "max_weekly_hours": 48,
    "coverage_target": 95,
}

DEFAULT_TEMPLATES = {
    "Morning": {"start": "06:00", "end": "14:00"},
    "General": {"start": "09:00", "end": "18:00"},
    "Evening": {"start": "14:00", "end": "22:00"},
    "Night": {"start": "22:00", "end": "06:00"},
}


def load(db: Session) -> dict:
    rows = {r.key: r.value for r in db.query(AppSetting).all()}
    out = {k: (dict(v) if isinstance(v, dict) else v) for k, v in DEFAULT_SETTINGS.items()}
    out["shift_templates"] = DEFAULT_TEMPLATES
    for k, v in rows.items():
        if k == "rules" and isinstance(v, dict):
            out["rules"].update(v)
        else:
            out[k] = v
    return out


def save(db: Session, key: str, value, actor: str):
    row = db.get(AppSetting, key)
    if row is None:
        db.add(AppSetting(key=key, value=value, updated_by=actor))
    else:
        row.value, row.updated_by = value, actor
