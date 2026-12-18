from app.models.auth import AdminUser
from app.core.security import hash_password


def test_admin_login_returns_bearer_token(client, db):
    admin = db.query(AdminUser).filter(AdminUser.email == "login-check@rosterflow.local").first()
    if admin is None:
        admin = AdminUser(email="login-check@rosterflow.local", full_name="Login Check", password_hash=hash_password("SecureTestPassword123!"), is_active=True)
        db.add(admin)
        db.commit()
    response = client.post("/api/v1/auth/login", json={"email": "LOGIN-CHECK@ROSTERFLOW.LOCAL", "password": "SecureTestPassword123!"})
    assert response.status_code == 200
    payload = response.json()
    assert payload["token_type"] == "bearer"
    assert payload["admin"]["email"] == "login-check@rosterflow.local"
    assert payload["admin"]["role"] == "Administrator"
    assert payload["access_token"]
    token_headers = {"Authorization": f"Bearer {payload['access_token']}"}
    assert client.post("/api/v1/auth/logout", headers=token_headers).status_code == 200
    assert client.get("/api/v1/auth/me", headers=token_headers).status_code == 401


def test_wrong_admin_password_is_rejected(client):
    response = client.post("/api/v1/auth/login", json={"email": "test-admin@rosterflow.local", "password": "wrong-password"})
    assert response.status_code == 401


def test_management_api_rejects_requests_without_token(client):
    response = client.get("/api/v1/employees", headers={"Authorization": ""})
    assert response.status_code == 401
