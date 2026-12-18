"""Test fixtures: a dedicated MySQL database built with the real Alembic migrations and demo seeder.

Create the database once (docker compose does this on first start):
  CREATE DATABASE rosterflow_test; GRANT ALL ON rosterflow_test.* TO 'rosterflow_user'@'%';
Set TEST_DATABASE_URL to override; its database name must end in `_test`. The app database is never touched.
"""
import os
import subprocess
import sys
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

BACKEND = Path(__file__).resolve().parents[1]
URL = os.environ.get("TEST_DATABASE_URL", "mysql+pymysql://rosterflow_user:change_me_local@127.0.0.1:3306/rosterflow_test")
os.environ["DATABASE_URL"] = URL  # must be set before the app is imported


@pytest.fixture(scope="session", autouse=True)
def database():
    url = make_url(URL)
    assert url.database and url.database.endswith("_test"), "Refusing to run: test database name must end with '_test'"
    eng = create_engine(URL)
    from sqlalchemy import MetaData
    with eng.begin() as c:  # reset only the tables inside the dedicated *_test database
        c.execute(text("SET FOREIGN_KEY_CHECKS=0"))
        meta = MetaData()
        meta.reflect(bind=c)
        meta.drop_all(bind=c)
        c.execute(text("SET FOREIGN_KEY_CHECKS=1"))
    eng.dispose()
    env = {**os.environ, "DATABASE_URL": URL}
    subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], cwd=BACKEND, env=env, check=True, capture_output=True)
    subprocess.run([sys.executable, "-m", "app.seed"], cwd=BACKEND, env=env, check=True, capture_output=True)
    yield


@pytest.fixture(scope="session")
def client(database):
    from fastapi.testclient import TestClient
    from app.main import app
    from app.db.session import SessionLocal
    from app.models.auth import AdminUser, AdminSession
    from app.core.security import hash_password, create_access_token

    with SessionLocal() as db:
        admin = db.query(AdminUser).filter(AdminUser.email == "test-admin@rosterflow.local").first()
        if admin is None:
            admin = AdminUser(email="test-admin@rosterflow.local", full_name="Test Manager", password_hash=hash_password("TestAdminPassword123!"), is_active=True)
            db.add(admin)
            db.commit()
            db.refresh(admin)
        token, expires, token_id = create_access_token(admin.id)
        db.add(AdminSession(admin_id=admin.id, token_id=token_id, expires_at=expires.replace(tzinfo=None)))
        db.commit()

    with TestClient(app) as c:
        c.headers.update({"Authorization": f"Bearer {token}"})
        yield c


@pytest.fixture(scope="session")
def db(database):
    from app.db.session import SessionLocal
    with SessionLocal() as s:
        yield s
