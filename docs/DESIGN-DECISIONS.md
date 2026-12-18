# Design decisions, assumptions and known limitations

## Data model
`teams` -> `pods` -> `employees`; `brands` -> `processes`; `employee_brand_authorizations` and `employee_process_qualifications`;
`roster_revisions` -> `shifts`; `time_off_requests` -> `time_off_events`; `audit_events`; `app_settings`; `admin_users` -> `admin_sessions`. Alembic revisions: 0001 (Phase 1), 0002 (Phase 2), 0003 (roster/time off/audit), 0004 (administrator authentication).
There is no `companies` table: the original model had no such entity, so none was invented.

## Assumptions I had to make (please review)
1. **Teams.** The original dataset has pods (as name strings) but no teams. I grouped pods into two teams by the vertical of the brand their members are homed on: *Customer Operations* (Pod Atlas, Pod Delta) and *Risk & Regulated Services* (Pod Beacon, Pod Cedar). The mapping is one constant (`POD_TEAM` in `backend/app/seed/demo.py`). Change it, or edit the teams in Organisation, if your real structure differs.
2. **Open shifts** (no employee) have no pod in the source. They receive the pod whose members are homed on the shift's brand. The four demo open shifts are therefore assigned deterministically, not guessed.
3. **Service goals.** Three processes use turnaround time ("24h TAT"), which the old "percent / seconds" columns could not hold, so processes now have a goal type.
4. **Rest violations are warnings by default.** The original generated roster contains genuine rest breaches at week boundaries (for example a Sunday night shift followed by a Monday 06:00 shift). They were warnings in the original UI, so they stay warnings; Settings has a rule "make rest violations block publishing". The one blocking conflict in the demo data is Daniel Okafor's shift during approved unavailability (Dec 19), as in the original.
5. **Shifts on inactive brands/processes** (a few demo shifts use the inactive "Returns & Refunds") are warnings, not errors.
6. **"Today".** The UI no longer hardcodes 2026-12-15. It opens on today if the roster has shifts within 3 weeks of today, otherwise on the nearest week that has data (`GET /meta` `focus_date`).

## Roster semantics
A week has at most one open draft (enforced by a unique key) and any number of historical revisions. Editing a published week clones it into a draft; "unpublished changes" are shifts that differ from the published original. Validated status is dropped by any edit. Publishing re-validates on the server and requires `confirm: true`. A drag-and-drop proposal is a stateless dry run (`/propose`), not a stored row; the confirmed change is what is saved, and it is audited.

## Behaviour I changed because it was not backed by anything
- Publish dialog claimed employees are "notified by email and in-app" and that open shifts are "posted to the open-shift board": reworded (neither exists).
- Shift panel "History" had fabricated entries; it now shows the real revision info.
- Notifications menu had hardcoded items; it now derives from real conflicts, open shifts and the latest audit event.
- The workspace switcher listed fake workspaces and a "read-only demo" toast; it now shows the single real workspace.
- Timesheets: "Approve" / "Sent to payroll" had no payroll integration and are removed. Actual hours are labelled "Not available".
- Reports/Overview trend charts used hardcoded arrays; they are now computed from the roster.
- "Move anyway & flag" in drag-and-drop is removed: validation cannot be bypassed.
- Rule "Warn when scheduling uncertified agents" is now "always enforced" (the spec requires rejection), shown as non-toggleable. Open-shift claiming and peer swaps are stored but explicitly labelled **not enforced** (no employee portal).
- Leave approval now persists annual/comp-off balance deductions (previously browser-only).
- Removed `backend/app/models/foundation.py`: dead duplicate table declarations that were not imported.

## Administrator authentication
Admin sign-in protects management APIs using revocable bearer sessions. Admin accounts are created locally with `python -m app.create_admin`; public registration is intentionally unavailable. The administrator profile includes the account name, email address and Administrator role.

## Known limitations (not implemented)
- **No notifications or employee portal.** "Employee-visible schedule" is the `/schedule/published` endpoint only.
- **No attendance data**, so timesheets cannot show worked hours and the "Schedule adherence" export is disabled.
- **No optimistic locking.** Two managers editing the same shift concurrently is last-write-wins, except that draft creation per week is race-safe. The UI refreshes after each action and disables buttons while saving, which prevents duplicate submissions from one browser.
- Coverage "required staff" is per process, so with a team/pod filter "assigned" counts only that team/pod's shifts (the UI states this).
- Roster revisions are per week; there is no multi-week atomic publish.
- Shifts are not re-validated when employee access (authorisations) changes; the next roster validation flags them.
- Frontend bundle is a single ~0.9 MB chunk (unchanged from the original).

## Verification status and caveats
See README. Caveats: tests ran against **MySQL 8.0.46** (the newest available in the build sandbox) rather than 8.4; no features used differ between them, but run the suite on 8.4 via Docker Compose to confirm. The browser test drives native mouse drags first; headless Chromium did not deliver the final `drop`, so the test falls back to dispatching the DOM drag events with a real `DataTransfer` (this runs the app's own drag handlers but is not a native-pointer test). Drag-and-drop with a physical mouse in a regular browser was not tested by me.
