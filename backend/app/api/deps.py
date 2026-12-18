"""Shared request helpers."""
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.db.session import get_db

_bearer = HTTPBearer(auto_error=False)

def get_current_admin(credentials: HTTPAuthorizationCredentials | None = Depends(_bearer), db: Session = Depends(get_db)):
    from fastapi import status
    from app.core.security import decode_access_token
    from app.models.auth import AdminUser, AdminSession
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Please sign in to continue", headers={"WWW-Authenticate": "Bearer"})
    token_data = decode_access_token(credentials.credentials)
    session = db.query(AdminSession).filter(AdminSession.token_id == token_data["token_id"], AdminSession.revoked_at.is_(None)).first() if token_data else None
    admin = db.get(AdminUser, token_data["admin_id"]) if token_data and session and session.admin_id == token_data["admin_id"] else None
    if admin is None or not admin.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Your session is invalid or expired. Please sign in again.", headers={"WWW-Authenticate": "Bearer"})
    return admin

def actor(admin = Depends(get_current_admin)) -> str:
    return admin.full_name



def client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


def get_or_404(db: Session, model, item_id, label: str | None = None):
    obj = db.get(model, item_id)
    if obj is None:
        raise HTTPException(404, f"{label or model.__name__} not found")
    return obj


def fail(status: int, message: str, **extra):
    raise HTTPException(status, {"message": message, **extra} if extra else message)


_FRIENDLY = {
    "employee_code": "An employee with this ID/code already exists.",
    "email": "An employee with this email already exists.",
    "uq_process_brand_name": "This brand already has a process with that name.",
    "code": "A brand with this code already exists.",
    "name": "A record with this name already exists.",
}


def commit(db: Session):
    """Commit, translating unique-constraint failures into a readable 409."""
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        text = str(exc.orig)
        for key, msg in _FRIENDLY.items():
            if key in text:
                raise HTTPException(409, msg) from exc
        raise HTTPException(409, "This change conflicts with an existing record.") from exc
