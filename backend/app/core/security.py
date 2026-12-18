"""Password hashing and short-lived signed admin access tokens."""
import hashlib
import hmac
import secrets
from uuid import uuid4
from datetime import datetime, timedelta, timezone
import jwt
from app.core.config import settings

_ALGORITHM = "HS256"
_ITERATIONS = 600_000


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, _ITERATIONS)
    return f"pbkdf2_sha256${_ITERATIONS}${salt.hex()}${digest.hex()}"


def verify_password(password: str, encoded: str) -> bool:
    try:
        scheme, iterations, salt_hex, digest_hex = encoded.split("$", 3)
        if scheme != "pbkdf2_sha256":
            return False
        candidate = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), int(iterations)).hex()
        return hmac.compare_digest(candidate, digest_hex)
    except (ValueError, TypeError):
        return False


def create_access_token(admin_id: int) -> tuple[str, datetime, str]:
    expires = datetime.now(timezone.utc) + timedelta(minutes=settings.access_token_minutes)
    token_id = str(uuid4())
    payload = {"sub": str(admin_id), "jti": token_id, "iat": datetime.now(timezone.utc), "exp": expires, "type": "admin_access"}
    return jwt.encode(payload, settings.secret_key, algorithm=_ALGORITHM), expires, token_id


def decode_access_token(token: str) -> dict | None:
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[_ALGORITHM], options={"require": ["sub", "jti", "exp", "iat"]})
        if payload.get("type") != "admin_access":
            return None
        return {"admin_id": int(payload["sub"]), "token_id": str(payload["jti"])}
    except (jwt.InvalidTokenError, ValueError, TypeError):
        return None
