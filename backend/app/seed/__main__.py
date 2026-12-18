"""CLI:  python -m app.seed   — load the demo dataset (idempotent, non-destructive)."""
from app.db.session import SessionLocal
from app.seed.demo import run


def main():
    with SessionLocal() as db:
        report = run(db)
    print("RosterFlow demo seed complete:")
    print("\n".join("  " + line for line in report.lines()))


if __name__ == "__main__":
    main()
