#!/usr/bin/env bash
# Starts the API and a production build of the frontend, then runs the browser test.
# Assumes MySQL is up, migrated and seeded, and that it is a THROWAWAY database (the test creates "E2E ..." records).
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
start_api() { cd "$ROOT/backend" && (nohup python -m uvicorn app.main:app --port 8000 >/tmp/api.log 2>&1 & echo $! >/tmp/rosterflow-api.pid); }
start_api
cd "$ROOT/frontend" && (npx vite preview --port 5173 --strictPort >/tmp/web.log 2>&1 &)
for i in $(seq 1 30); do curl -sf localhost:8000/health >/dev/null && curl -sf localhost:5173 >/dev/null && break; sleep 1; done
export E2E_RESTART_CMD="kill \$(cat /tmp/rosterflow-api.pid); sleep 1; cd $ROOT/backend && (nohup python -m uvicorn app.main:app --port 8000 >/tmp/api.log 2>&1 & echo \$! >/tmp/rosterflow-api.pid)"
python "$ROOT/e2e/run_e2e.py"; code=$?
kill "$(cat /tmp/rosterflow-api.pid)" 2>/dev/null; pkill -f "vite preview" 2>/dev/null
exit $code
