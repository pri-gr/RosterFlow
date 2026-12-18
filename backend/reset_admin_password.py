from app.db.session import engine
from app.core.security import hash_password
from sqlalchemy import text
from getpass import getpass

password = getpass("Enter your new admin password: ")
confirm = getpass("Confirm your new admin password: ")

if password != confirm:
    print("Passwords do not match.")
    raise SystemExit

if len(password) < 10:
    print("Password must be at least 10 characters.")
    raise SystemExit

new_hash = hash_password(password)

with engine.begin() as connection:
    connection.execute(
        text("""
            UPDATE admin_users
            SET password_hash = :password_hash
            WHERE email = :email
        """),
        {
            "password_hash": new_hash,
            "email": "admin@rosterflow.demo"
        }
    )

print("Admin password updated successfully.")