# RosterFlow / Veloce: workforce management

React + TypeScript + Vite + Tailwind frontend, FastAPI + SQLAlchemy + Pydantic backend, **MySQL 8.4** with Alembic migrations.
MySQL is the single source of truth: the former in-browser demo data now lives in the database and is loaded by an idempotent seeder.

| Area | What works (all persisted in MySQL) |
|---|---|
| Organisation | Teams, pods (parent team), brands, processes (parent brand, minimum staffing, service goal): add, edit, deactivate, reactivate, detail views |
| People | Add/edit/deactivate/reactivate employees, search/filter/sort, dependent team to pod and brand to process selection, multi-brand authorisation, multi-process qualification, profile with schedule, leave and activity |
| Schedule | Employee-wise week and month calendar, employee name search with row navigation/highlighting, Add Shift (employee, team, pod, brand, process, date, template or custom/overnight times, break, notes, open shifts), shift detail panel (edit, reassign, release, remove), drag-and-drop with server-side validation and confirmation |
| Roster workflow | Draft, Validate, Publish with revisions; published schedule is never changed by edits (copy-on-write drafts) |
| Time off | Create, approve, reject with notes, history, reschedule, release conflicting shifts, balances deducted, approved leave enforced in scheduling |
| Coverage | Required/assigned/open per process per day from real records; filters (team, pod, brand, process, date); eligible replacements |
| Reports, timesheets | Database-derived; real CSV downloads; timesheets show scheduled hours and label actual attendance as unavailable |
| Settings, activity | Scheduling rules and limits stored in MySQL and enforced by the server; audit trail persisted |
| Admin access | Password-hashed administrator accounts, sign-in, profile identity/role, revocable sessions, sign-out, protected management APIs |

## Quick start (new installation)

Prerequisites: Docker (for MySQL), Python 3.11+, Node 18+.

```bash
# 1. MySQL 8.4 (data lives in a named Docker volume; never delete it casually)
cp .env.example .env
docker compose up -d db

# 2. Backend
cd backend
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                                    # DATABASE_URL, CORS_ORIGINS
# Set SECRET_KEY in backend/.env to a unique random value (e.g. python -c "import secrets; print(secrets.token_urlsafe(48))")
alembic upgrade head                                    # create/upgrade tables (non-destructive)
python -m app.seed                                      # load the original demo dataset (idempotent)
python -m app.create_admin                               # create the first admin; password is entered securely
uvicorn app.main:app --reload --port 8000               # API docs: http://localhost:8000/docs

# 3. Frontend (new terminal)
cd frontend
npm install
cp .env.example .env                                    # VITE_API_BASE_URL=http://localhost:8000
npm run dev                                             # http://localhost:5173
```

The seeder prints how many records it inserted or skipped, for example `employees inserted=18 skipped=0`; on a second run everything is skipped.

### Administrator sign-in
- After applying migrations and creating an administrator with `python -m app.create_admin`, sign in on the frontend using that email and password. There is no public sign-up route.
- Management API routes require an active administrator bearer token. Sign-out revokes the server-side session; the token is kept only for the current browser tab session and expires after 8 hours by default.
- Set a unique `SECRET_KEY` (at least 32 characters) before deployment; production configuration rejects the development fallback secret.

### Existing database
`alembic upgrade head` and `python -m app.seed` only add what is missing. The seeder **never updates, deletes or resets** existing rows, and user-created records are untouched. Do not run `docker compose down -v` (it deletes the database volume).

If the API is unreachable the UI shows a connection error with a Retry button. It never falls back to sample data.

## Demo dataset
`backend/app/seed/demo_data.json` is a verbatim snapshot of the former `frontend/src/lib/data.ts` (5 brands, 11 processes, 4 pods, 18 employees, 10 leave requests with history, 514 shifts, 4 roster versions, activity and audit entries). The source file had **no teams**; see `docs/DESIGN-DECISIONS.md` for how teams were established.

## Tests
```bash
# Backend: needs the dedicated test database (created automatically by docker compose on first start;
# for an older volume run docker/mysql-init/01-test-database.sql once)
cd backend && pip install -r requirements-dev.txt && pytest -q

# Frontend
cd frontend && npx tsc -b && npm run build

# Browser end-to-end (Playwright). Uses a THROWAWAY database: it creates "E2E ..." records.
pip install playwright && python -m playwright install chromium
./e2e/run.sh
```
The backend tests rebuild only the tables of `rosterflow_test` (the database name must end in `_test`) via the real Alembic migrations and the real seeder; the application database is never touched.

## Documentation
- `docs/API.md` and `docs/openapi.json`: endpoint reference, roster workflow and validation rules (regenerate with `python -m app.export_openapi`)
- `docs/DESIGN-DECISIONS.md`: assumptions, behaviour changes, **known limitations**
- Interactive: http://localhost:8000/docs
