from app.db.session import engine
from sqlalchemy import text

print("DATABASE:", engine.url.database)
print("HOST:", engine.url.host)
print("PORT:", engine.url.port)

with engine.connect() as connection:
    result = connection.execute(
        text("SELECT id, email, full_name, is_active FROM admin_users")
    )
    print("ADMIN ACCOUNTS:")
    for row in result:
        print(row)