"""Server-side scheduling validation.

One engine backs every entry point: Add Shift, edit, drag-and-drop proposals, whole-roster
validation, publish, and coverage replacement suggestions.  Severity 'error' means the
assignment is not allowed (it is rejected when saving, and blocks publishing if it appears
in a roster); 'warning' is informational.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import Brand, Employee, Pod, Process, Shift, Team, TimeOffRequest
from app.services.timeutil import is_night, monday_of, paid_hours, shift_bounds


@dataclass
class Issue:
    kind: str
    severity: str  # 'error' | 'warning'
    message: str

    def dict(self):
        return {"kind": self.kind, "severity": self.severity, "message": self.message}


@dataclass
class ShiftLike:
    """The assignment-relevant fields of a shift (saved or proposed)."""
    id: int | None
    employee_id: int | None
    date: date
    start: time
    end: time
    break_minutes: int
    brand_id: int
    process_id: int
    team_id: int | None = None
    pod_id: int | None = None
    shift_type: str = "Custom"

    @classmethod
    def from_row(cls, s: Shift) -> "ShiftLike":
        return cls(s.id, s.employee_id, s.shift_date, s.start_time, s.end_time, s.break_minutes, s.brand_id,
                   s.process_id, s.team_id, s.pod_id, s.shift_type)

    def bounds(self):
        return shift_bounds(self.date, self.start, self.end)

    def hours(self):
        return paid_hours(self.start, self.end, self.break_minutes)


@dataclass
class Ctx:
    settings: dict
    employees: dict[int, Employee]
    brands: dict[int, Brand]
    processes: dict[int, Process]
    pods: dict[int, Pod]
    teams: dict[int, Team]
    leaves: list[TimeOffRequest]
    pool: dict[int, list[ShiftLike]] = field(default_factory=dict)  # employee_id -> shifts

    def add(self, s: ShiftLike):
        if s.employee_id:
            self.pool.setdefault(s.employee_id, []).append(s)


def build_ctx(db: Session, settings: dict, working_shifts: list[Shift], window: tuple[date, date]) -> Ctx:
    """Load reference data once.  `working_shifts` is the pool of shifts treated as 'the schedule'."""
    lo, hi = window
    ctx = Ctx(
        settings=settings,
        employees={e.id: e for e in db.scalars(select(Employee).options(
            selectinload(Employee.authorized_brands), selectinload(Employee.qualified_processes)))},
        brands={b.id: b for b in db.scalars(select(Brand))},
        processes={p.id: p for p in db.scalars(select(Process))},
        pods={p.id: p for p in db.scalars(select(Pod))},
        teams={t.id: t for t in db.scalars(select(Team))},
        leaves=list(db.scalars(select(TimeOffRequest).where(
            TimeOffRequest.status != "Rejected", TimeOffRequest.end_date >= lo - timedelta(days=1),
            TimeOffRequest.start_date <= hi + timedelta(days=1)))),
    )
    for s in working_shifts:
        ctx.add(ShiftLike.from_row(s))
    return ctx


def _leave_label(l: TimeOffRequest) -> str:
    return "unavailability" if l.leave_type == "Unavailable" else f"{l.leave_type.lower()} leave"


def validate(s: ShiftLike, ctx: Ctx) -> list[Issue]:
    """All checks for one shift.  The shift itself is excluded from the pool by id."""
    out: list[Issue] = []
    rules = ctx.settings["rules"]
    brand, proc = ctx.brands.get(s.brand_id), ctx.processes.get(s.process_id)
    if brand is None:
        out.append(Issue("brand-missing", "error", "Brand does not exist"))
    if proc is None:
        out.append(Issue("process-missing", "error", "Process does not exist"))
    if brand is None or proc is None:
        return out
    if proc.brand_id != brand.id:
        out.append(Issue("brand-process", "error", f"Process '{proc.name}' does not belong to brand '{brand.name}'"))
    if s.pod_id is not None:
        pod = ctx.pods.get(s.pod_id)
        if pod is None:
            out.append(Issue("pod-missing", "error", "Pod does not exist"))
        elif s.team_id is not None and pod.team_id != s.team_id:
            out.append(Issue("team-pod", "error", f"Pod '{pod.name}' does not belong to the selected team"))
    if s.team_id is not None and s.team_id not in ctx.teams:
        out.append(Issue("team-missing", "error", "Team does not exist"))
    if not brand.is_active:
        out.append(Issue("brand-inactive", "warning", f"Brand '{brand.name}' is inactive"))
    if not proc.is_active:
        out.append(Issue("process-inactive", "warning", f"Process '{proc.name}' is inactive"))

    emp = ctx.employees.get(s.employee_id) if s.employee_id else None
    if s.employee_id and emp is None:
        out.append(Issue("employee-missing", "error", "Employee does not exist"))
        return out
    if emp is None:
        return out  # open shift: nothing employee-specific to check

    if not emp.is_active:
        out.append(Issue("inactive", "error", f"{emp.full_name} is deactivated"))
    if s.team_id is not None and emp.team_id != s.team_id:
        out.append(Issue("employee-team", "error", f"{emp.full_name} does not belong to the selected team"))
    if s.pod_id is not None and emp.pod_id != s.pod_id:
        out.append(Issue("employee-pod", "error", f"{emp.full_name} does not belong to the selected pod"))
    if s.brand_id not in {b.id for b in emp.authorized_brands}:
        out.append(Issue("unauthorised", "error", f"{emp.full_name} is not authorised to work for {brand.name}"))
    if s.process_id not in {p.id for p in emp.qualified_processes}:
        out.append(Issue("unqualified", "error", f"{emp.full_name} is not qualified for {proc.name}"))

    # --- leave
    for l in ctx.leaves:
        if l.employee_id == emp.id and l.start_date <= s.date <= l.end_date:
            if l.status == "Approved":
                out.append(Issue("approved-leave", "error" if rules.get("leave", True) else "warning",
                                 f"Scheduled during approved {_leave_label(l)}"))
            elif l.status == "Pending":
                out.append(Issue("pending-leave", "warning",
                                 f"Pending {l.leave_type.lower()} request on this day — awaiting manager decision"))

    # --- availability
    if emp.availability == "No nights" and is_night(s.start, s.end):
        out.append(Issue("availability", "error", "Employee availability excludes night shifts"))
    if emp.availability == "Weekdays only" and s.date.weekday() >= 5:
        out.append(Issue("availability", "error", "Employee availability is weekdays only"))

    # --- overlap, rest, hours (against the employee's other shifts)
    others = [o for o in ctx.pool.get(emp.id, []) if o.id is None or o.id != s.id]
    s0, s1 = s.bounds()
    min_rest = float(ctx.settings.get("min_rest_hours", 11))
    seen_overlap = seen_rest = False
    for o in others:
        o0, o1 = o.bounds()
        if s0 < o1 and o0 < s1:
            if not seen_overlap:
                out.append(Issue("double-booked", "error", "Double-booked — overlaps another shift for this employee"))
                seen_overlap = True
            continue
        gap = (s0 - o1).total_seconds() / 3600 if o1 <= s0 else (o0 - s1).total_seconds() / 3600
        if 0 <= gap < min_rest and rules.get("rest", True) and not seen_rest:
            out.append(Issue("rest", "error" if rules.get("rest_blocking") else "warning",
                             f"Less than {min_rest:g}h rest between shifts ({gap:.1f}h)"))
            seen_rest = True

    day_hours = s.hours() + sum(o.hours() for o in others if o.date == s.date)
    if day_hours > float(ctx.settings.get("max_daily_hours", 12)):
        out.append(Issue("daily-hours", "warning", f"{day_hours:.1f}h scheduled on this day exceeds the daily limit"))
    wk = monday_of(s.date)
    wk_hours = s.hours() + sum(o.hours() for o in others if monday_of(o.date) == wk)
    if wk_hours > float(ctx.settings.get("max_weekly_hours", 48)):
        out.append(Issue("weekly-limit", "error", f"{wk_hours:.1f}h this week exceeds the {ctx.settings.get('max_weekly_hours', 48)}h weekly limit"))
    elif wk_hours > emp.contract_hours:
        out.append(Issue("weekly-hours", "warning", f"{wk_hours:.1f}h this week exceeds contract hours ({emp.contract_hours}h)"))
    return out


def errors(issues: list[Issue]) -> list[Issue]:
    return [i for i in issues if i.severity == "error"]
