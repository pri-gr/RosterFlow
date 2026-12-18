from app.db.session import engine
from app.core.security import verify_password
from sqlalchemy import text
from getpass import getpass

with engine.connect() as connection:
    result = connection.execute(
        text("SELECT password_hash FROM admin_users WHERE email = :email"),
        {"email": "admin@rosterflow.demo"}
    ).fetchone()

password = getpass("Enter the password you are using to log in: ")

if result and verify_password(password, result[0]):
    print("PASSWORD MATCHES")
else:
    print("PASSWORD DOES NOT MATCH")