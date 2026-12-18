import json
from app.main import app

"""Regenerates docs/openapi.json and docs/API.md from the live FastAPI schema."""
spec = app.openapi()
json.dump(spec, open("../docs/openapi.json", "w"), indent=1)
rows = []
for path, ops in spec["paths"].items():
    for m, op in ops.items():
        rows.append((op.get("tags", [""])[0], m.upper(), path, (op.get("summary") or "").replace("|", "/")))
rows.sort(key=lambda r: (r[0], r[2], r[1]))

head = """# RosterFlow API reference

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
"""
out = [head]
cur = None
for tag, m, path, summ in rows:
    if tag != cur:
        out.append(f"\n### {tag}\n\n| Method | Path | Summary |\n|---|---|---|")
        cur = tag
    out.append(f"| {m} | `{path}` | {summ} |")
open("../docs/API.md", "w").write("\n".join(out) + "\n")
print(len(rows), "operations documented")
