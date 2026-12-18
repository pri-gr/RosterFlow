> **Historical document (Phase 2).** It describes the earlier version of the project and is superseded by `README.md`, `docs/API.md` and `docs/DESIGN-DECISIONS.md`.

# UI integration notes

The frontend in `frontend/src/components/rf` and `frontend/src/lib` was adapted from the user-supplied `roster-flow-enterprise-workforce-design.zip` into the existing React + Vite application.

Next.js-specific app routing, metadata, font loader, and Vercel Analytics wrapper were not carried over. The React component tree is mounted from the existing Vite entry point. The `@/` import alias is configured in Vite and TypeScript.

The UI's sample records and local state are demonstration data. No claim is made that roster, employee, leave, timesheet, report, or settings changes are persisted to MySQL.
