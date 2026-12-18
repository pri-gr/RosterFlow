from datetime import datetime
from pydantic import BaseModel, Field, field_validator
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session
from app.db.session import get_db
from app.core.security import create_access_token, verify_password
from app.models.auth import AdminUser, AdminSession
from app.api.deps import get_current_admin

router = APIRouter(prefix="/api/v1/auth", tags=["Authentication"])
_bearer = HTTPBearer(auto_error=False)

class LoginIn(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=1, max_length=200)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str):
        value = value.strip().lower()
        if "@" not in value or value.startswith("@") or value.endswith("@"):
            raise ValueError("Enter a valid email address")
        return value

@router.post("/login")
def login(data: LoginIn, db: Session = Depends(get_db)):
    admin = db.query(AdminUser).filter(AdminUser.email == data.email.lower()).first()
    # Run a password verification even for unknown accounts to reduce account enumeration timing differences.
    valid = verify_password(data.password, admin.password_hash) if admin else verify_password(data.password, _DUMMY_HASH)
    if not admin or not admin.is_active or not valid:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    token, expires, token_id = create_access_token(admin.id)
    admin.last_login_at = datetime.utcnow()
    db.add(AdminSession(admin_id=admin.id, token_id=token_id, expires_at=expires.replace(tzinfo=None)))
    db.commit()
    return {"access_token": token, "token_type": "bearer", "expires_at": expires.isoformat(), "admin": serialize_admin(admin)}

@router.post("/logout")
def logout(admin: AdminUser = Depends(get_current_admin), credentials: HTTPAuthorizationCredentials | None = Depends(_bearer), db: Session = Depends(get_db)):
    from app.core.security import decode_access_token
    token_data = decode_access_token(credentials.credentials) if credentials else None
    if token_data:
        session = db.query(AdminSession).filter(AdminSession.token_id == token_data["token_id"], AdminSession.admin_id == admin.id, AdminSession.revoked_at.is_(None)).first()
        if session:
            session.revoked_at = datetime.utcnow()
            db.commit()
    return {"logged_out": True}

@router.get("/me")
def me(admin: AdminUser = Depends(get_current_admin)):
    return serialize_admin(admin)

def serialize_admin(admin: AdminUser):
    # All accounts in this table are workspace administrators; keep the role
    # explicit in the profile response so the authenticated UI can display it.
    return {"id": admin.id, "email": admin.email, "full_name": admin.full_name, "role": "Administrator"}

# A precomputed-format dummy hash is generated once; this is not an account credential.
_DUMMY_HASH = "pbkdf2_sha256$600000$00112233445566778899aabbccddeeff$" + "0" * 64
