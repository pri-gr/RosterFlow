"""Coverage calculated from the working roster."""
from datetime import date, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import fail
from app.api.routes.schedule import shift_dict
from app.api.serializers import process_out
from app.db.session import get_db
from app.models import Brand, Process, Shift
from app.services import roster
from app.services.timeutil import monday_of

router = APIRouter(prefix="/api/v1", tags=["Coverage"])


def compute_coverage(db: Session, start: date, end: date, *, team_id=None, pod_id=None, brand_id=None, process_id=None) -> dict:
    if end < start or (end - start).days > 70:
        fail(422, "Range must be 0-70 days with end on or after start.")
    dates = [start + timedelta(days=i) for i in range((end - start).days + 1)]
    weeks = sorted({monday_of(d) for d in dates})
    revs = roster.working_revisions(db, weeks)
    q = select(Shift).where(Shift.revision_id.in_([r.id for r in revs.values()] or [0]), Shift.shift_date >= start, Shift.shift_date <= end)
    if team_id:
        q = q.where(Shift.team_id == team_id)
    if pod_id:
        q = q.where(Shift.pod_id == pod_id)
    shifts = list(db.scalars(q.options(selectinload(Shift.revision)).order_by(Shift.shift_date, Shift.start_time)))
    pq = select(Process).where(Process.is_active.is_(True), Process.brand_id.in_(select(Brand.id).where(Brand.is_active.is_(True))))
    if brand_id:
        pq = pq.where(Process.brand_id == brand_id)
    if process_id:
        pq = pq.where(Process.id == process_id)
    procs = list(db.scalars(pq.order_by(Process.brand_id, Process.name)))
    by_key: dict[tuple[int, date], list[Shift]] = {}
    for s in shifts:
        by_key.setdefault((s.process_id, s.shift_date), []).append(s)
    rows, under, over = [], [], []
    for p in procs:
        cells = {}
        for d in dates:
            ss = by_key.get((p.id, d), [])
            assigned = sum(1 for s in ss if s.employee_id)
            open_n = len(ss) - assigned
            pct = min(100, round(assigned / p.required_staff * 100)) if p.required_staff else 100
            state = "under" if assigned < p.required_staff else ("over" if assigned > p.required_staff else "ok")
            cells[d.isoformat()] = {"required": p.required_staff, "assigned": assigned, "open": open_n, "pct": pct, "state": state}
            if state == "under":
                under.append({"process_id": p.id, "date": d.isoformat(), "required": p.required_staff, "assigned": assigned})
            elif state == "over":
                over.append({"process_id": p.id, "date": d.isoformat(), "required": p.required_staff, "assigned": assigned})
        req = sum(c["required"] for c in cells.values())
        asg = sum(c["assigned"] for c in cells.values())
        rows.append({"process": process_out(p), "cells": cells, "required": req, "assigned": asg,
                     "pct": min(100, round(asg / req * 100)) if req else 100})
    total_req, total_asg = sum(r["required"] for r in rows), sum(min(r["assigned"], r["required"]) for r in rows)
    open_shifts = [s for s in shifts if not s.employee_id and (not procs or s.process_id in {p.id for p in procs} or process_id or brand_id)]
    if brand_id:
        open_shifts = [s for s in open_shifts if s.brand_id == brand_id]
    if process_id:
        open_shifts = [s for s in open_shifts if s.process_id == process_id]
    return {
        "start": start.isoformat(), "end": end.isoformat(), "dates": [d.isoformat() for d in dates], "rows": rows,
        "total_required": total_req, "total_assigned": total_asg, "pct": min(100, round(total_asg / total_req * 100)) if total_req else 100,
        "understaffed": under, "overstaffed": over, "open_shifts": [shift_dict(s) for s in open_shifts],
        "org_filtered": bool(team_id or pod_id),
        "note": "Required staff is configured per process, so with a team/pod filter 'assigned' counts only that team/pod's shifts." if (team_id or pod_id) else None,
    }


@router.get("/coverage")
def coverage(start: date, end: date, team_id: int | None = None, pod_id: int | None = None, brand_id: int | None = None,
             process_id: int | None = None, db: Session = Depends(get_db)):
    """Required vs assigned seats per process per day, understaffed / overstaffed processes and open shifts."""
    return compute_coverage(db, start, end, team_id=team_id, pod_id=pod_id, brand_id=brand_id, process_id=process_id)
