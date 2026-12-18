> **Historical document (Phase 2).** It describes the earlier version of the project and is superseded by `README.md`, `docs/API.md` and `docs/DESIGN-DECISIONS.md`.

# Phase 2 – Workforce setup and frontend connection

## Included in this delivery

### Backend (FastAPI + MySQL)

All endpoints are under `/api/v1`:

| Method | Endpoint | Purpose |
|---|---|---|
| GET, POST | `/teams` | List and create teams |
| PATCH | `/teams/{id}` | Update or deactivate a team |
| GET, POST | `/pods` | List and create pods |
| PATCH | `/pods/{id}` | Update or deactivate a pod |
| GET, POST | `/brands` | List and create brands |
| PATCH | `/brands/{id}` | Edit or deactivate a brand |
| GET, POST | `/processes` | List and create processes; optional `?brand_id=` filter |
| PATCH | `/processes/{id}` | Edit staffing target, service goal or active status |
| GET, POST | `/employees` | List and create employees |
| PATCH | `/employees/{id}` | Edit employee details and home assignment |
| PUT | `/employees/{id}/access` | Replace brand permissions and process qualifications |

The interactive API reference is at `http://localhost:8000/docs`.

### Organisation and employee rules

- An employee has one home brand and one home pod (either may be unset during initial setup).
- Brand permission is stored separately from process qualification.
- A process qualification does not automatically grant brand permission.
- A cross-brand replacement must eventually pass both checks: the employee must be authorised for the shift's brand and qualified for its process.
- Deactivation is a soft status change. Records are retained rather than deleted.
- Processes are linked to a brand. Process names are unique within a brand.

### Frontend changes

- People and Brands & Processes load their configuration from FastAPI when the API is available.
- Managers can add employees with a home brand, home pod, permitted brands and qualified processes.
- Managers can add brands and processes.
- Brand active status, process active status and minimum staffing changes are sent to the backend.
- The People profile distinguishes brand access from process qualifications.
- Service goals are shown in plain language, e.g. `80% within 20 sec`.

## Database migration

Back up any existing database before running migrations. From `backend`:

```powershell
alembic upgrade head
```

The Phase 2 migration keeps existing Phase 1 records. Existing process records are left without a brand because the system cannot safely guess which client owns them. Assign each legacy process to the correct brand before using it for scheduling.

## Start locally

1. Start MySQL with `docker compose up -d db` from the project root.
2. In `backend`, copy `.env.example` to `.env`, install `requirements.txt`, run `alembic upgrade head`, then start `python -m uvicorn app.main:app --reload --port 8000`.
3. In `frontend`, copy `.env.example` to `.env`, run `npm install`, then `npm run dev`.
4. Open `http://localhost:5173`.
5. If the database is empty, add a brand first, add its processes, then add employees and their access.

## What is not included yet

- Team and pod endpoints exist, but there is not yet a complete team/pod management screen in React.
- Existing schedule shifts, leave requests, roster publishing and audit activity are still prototype/local data. This phase does not persist those modules.
- The employee form currently creates records; full edit screens for existing employee access are the next frontend task.
- No login, manager roles, or permission enforcement has been added yet.
- The server-side replacement eligibility check, confirmation workflow, roster revision history, notifications and audit trail are not part of this delivery.
- Service goals are stored as configuration. The application does not calculate live call performance or forecast staffing from contact volumes.

## Verification performed for this package

- Python source compilation passed.
- Alembic migration `0001_phase1` → `0002_phase2` passed on a temporary SQLite database.
- API smoke tests passed for creating a team, pod, brand, process and employee; listing employees; saving brand permissions and process qualifications; and updating a process staffing target.
- The actual MySQL 8.4 migration has not been run against your database.
- The React production build could not be completed in the packaging environment because npm dependency installation did not finish. Run `npm install` and `npm run build` on your Windows machine before treating the frontend build as verified.
