"""Create an administrator account from the backend terminal.

Run after `alembic upgrade head` with: python -m app.create_admin
There is intentionally no public admin-registration endpoint.
"""
import getpass
from sqlalchemy.exc import IntegrityError
from app.db.session import SessionLocal
from app.models.auth import AdminUser
from app.core.security import hash_password

def main():
    name = input("Admin full name: ").strip()
    email = input("Admin email: ").strip().lower()
    password = getpass.getpass("Password (minimum 12 characters): ")
    confirm = getpass.getpass("Confirm password: ")
    if not name or not email or "@" not in email:
        raise SystemExit("Enter a name and valid email address.")
    if len(password) < 12:
        raise SystemExit("Password must be at least 12 characters.")
    if password != confirm:
        raise SystemExit("Passwords do not match.")
    db = SessionLocal()
    try:
        if db.query(AdminUser).filter(AdminUser.email == email).first():
            raise SystemExit("An admin with that email already exists.")
        db.add(AdminUser(email=email, full_name=name, password_hash=hash_password(password), is_active=True))
        db.commit()
        print(f"Admin account created for {email}. You can now sign in to RosterFlow.")
    except IntegrityError:
        db.rollback()
        raise SystemExit("Could not create the admin account; check whether that email is already registered.")
    finally:
        db.close()

if __name__ == "__main__":
    main()
