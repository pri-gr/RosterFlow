# RosterFlow API reference

Interactive docs: `http://localhost:8000/docs` (Swagger UI) and `/redoc`. The full machine-readable schema is in [`openapi.json`](openapi.json) (regenerate with `python -m app.export_openapi`).

All endpoints are under `/api/v1` (health checks are `/health` and `/health/db`). Use `POST /api/v1/auth/login` to sign in; administrator credentials are created locally with `python -m app.create_admin` and there is no public registration endpoint. Management routes require a bearer access token; sign-out revokes the server-side session. The authenticated administrator's name is recorded in the audit trail and roster revisions.

Errors are `{"detail": "message"}`; for rejected scheduling changes they are `{"detail": {"message": "...", "issues": [{"kind", "severity", "message"}]}}` (HTTP 422). Duplicates return 409, unknown ids 404.

## Roster workflow

1. `POST /shifts`, `PATCH /shifts/{id}` and `DELETE /shifts/{id}` always write to the week's **open draft revision**. Editing a published week first clones it into a draft (copy-on-write); a published revision is never modified.
2. `POST /shifts/{id}/propose` is a dry run used by drag-and-drop: it returns `can_apply`, the list of changes and validation issues, and saves nothing.
3. `POST /roster/weeks/{monday}/validate` runs every rule over the week. No errors gives status `Validated`; any later edit returns it to `Draft`.
4. `POST /roster/weeks/{monday}/save-draft` records an explicit save point. It never publishes.
5. `POST /roster/weeks/{monday}/publish` with `{"confirm": true}` re-validates server-side and, only if there are no errors, publishes the revision (recording who and when) and marks the previous published revision `Superseded`.
6. `GET /schedule` returns the working schedule (draft if one exists, otherwise published). `GET /schedule/published` returns only what employees may see.

## Validation rules (server-side)

| kind | severity | rule |
|---|---|---|
| brand-process, team-pod, employee-team, employee-pod | error | organisational relationships must be consistent |
| unauthorised | error | employee must be authorised for the shift's brand |
| unqualified | error | employee must be qualified for the shift's process |
| inactive | error | deactivated employees cannot be scheduled |
| approved-leave | error (warning if the `leave` rule is off) | shift falls inside approved leave or unavailability |
| pending-leave | warning | a pending request covers the day |
| availability | error | e.g. "No nights", "Weekdays only" |
| double-booked | error | overlaps another shift of the same employee (overnight shifts handled) |
| rest | warning (error if `rest_blocking`) | less than `min_rest_hours` between shifts |
| weekly-limit | error | more than `max_weekly_hours` in a week |
| weekly-hours, daily-hours | warning | over contract hours / daily limit |
| brand-inactive, process-inactive | warning | scheduled on an inactive brand or process |

Errors are rejected when a shift is created, edited, moved or reassigned, and they block publishing if they exist in a roster (for example because leave was approved afterwards). Warnings never block.

## Endpoints


### Authentication

| Method | Path | Summary |
|---|---|---|
| POST | `/api/v1/auth/login` | Login |
| POST | `/api/v1/auth/logout` | Logout |
| GET | `/api/v1/auth/me` | Me |

### Coverage

| Method | Path | Summary |
|---|---|---|
| GET | `/api/v1/coverage` | Coverage |

### Health

| Method | Path | Summary |
|---|---|---|
| GET | `/health` | Health |
| GET | `/health/db` | Database Health |

### Organisation

| Method | Path | Summary |
|---|---|---|
| GET | `/api/v1/brands` | List Brands |
| POST | `/api/v1/brands` | Create Brand |
| GET | `/api/v1/brands/{brand_id}` | Brand Detail |
| PATCH | `/api/v1/brands/{brand_id}` | Update Brand |
| GET | `/api/v1/pods` | List Pods |
| POST | `/api/v1/pods` | Create Pod |
| GET | `/api/v1/pods/{pod_id}` | Pod Detail |
| PATCH | `/api/v1/pods/{pod_id}` | Update Pod |
| GET | `/api/v1/processes` | List Processes |
| POST | `/api/v1/processes` | Create Process |
| PATCH | `/api/v1/processes/{process_id}` | Update Process |
| GET | `/api/v1/teams` | List Teams |
| POST | `/api/v1/teams` | Create Team |
| GET | `/api/v1/teams/{team_id}` | Team Detail |
| PATCH | `/api/v1/teams/{team_id}` | Update Team |

### People

| Method | Path | Summary |
|---|---|---|
| GET | `/api/v1/employees` | List Employees |
| POST | `/api/v1/employees` | Create Employee |
| GET | `/api/v1/employees/{employee_id}` | Employee Profile |
| PATCH | `/api/v1/employees/{employee_id}` | Update Employee |
| PUT | `/api/v1/employees/{employee_id}/access` | Replace Access |
| POST | `/api/v1/employees/{employee_id}/deactivate` | Deactivate |
| POST | `/api/v1/employees/{employee_id}/reactivate` | Reactivate |

### Reports

| Method | Path | Summary |
|---|---|---|
| GET | `/api/v1/reports/export/{report}` | Export |
| GET | `/api/v1/reports/summary` | Summary |
| GET | `/api/v1/timesheets` | Timesheets |

### Root

| Method | Path | Summary |
|---|---|---|
| GET | `/` | Root |

### Schedule

| Method | Path | Summary |
|---|---|---|
| GET | `/api/v1/meta` | Meta |
| GET | `/api/v1/roster/revisions` | List Revisions |
| POST | `/api/v1/roster/weeks/{week_start}/discard-draft` | Discard Draft |
| POST | `/api/v1/roster/weeks/{week_start}/publish` | Publish Week |
| POST | `/api/v1/roster/weeks/{week_start}/save-draft` | Save Draft |
| POST | `/api/v1/roster/weeks/{week_start}/validate` | Validate Week |
| GET | `/api/v1/schedule` | Get Schedule |
| GET | `/api/v1/schedule/published` | Get Published |
| POST | `/api/v1/shifts` | Create Shift |
| POST | `/api/v1/shifts/preview` | Preview Shift |
| DELETE | `/api/v1/shifts/{shift_id}` | Remove Shift |
| GET | `/api/v1/shifts/{shift_id}` | Get Shift |
| PATCH | `/api/v1/shifts/{shift_id}` | Update Shift |
| GET | `/api/v1/shifts/{shift_id}/eligible` | Eligible Replacements |
| POST | `/api/v1/shifts/{shift_id}/propose` | Propose Change |

### Settings & activity

| Method | Path | Summary |
|---|---|---|
| GET | `/api/v1/activity` | Activity |
| GET | `/api/v1/settings` | Get Settings |
| PUT | `/api/v1/settings` | Update Settings |

### Time off

| Method | Path | Summary |
|---|---|---|
| GET | `/api/v1/time-off` | List Time Off |
| POST | `/api/v1/time-off` | Create Time Off |
| GET | `/api/v1/time-off/{leave_id}` | Get Time Off |
| POST | `/api/v1/time-off/{leave_id}/decision` | Decide |
| POST | `/api/v1/time-off/{leave_id}/release-shifts` | Release Shifts |
| POST | `/api/v1/time-off/{leave_id}/reschedule` | Reschedule |
