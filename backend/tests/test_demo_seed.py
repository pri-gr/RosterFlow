"""Workflow 20: every original demo record is in MySQL; the seeder is idempotent and non-destructive."""
import json
from pathlib import Path

from sqlalchemy import func, select

from app.models import AuditEvent, Brand, Employee, Pod, Process, RosterRevision, Shift, Team, TimeOffEvent, TimeOffRequest
from app.seed.demo import run

DATA = json.loads((Path(__file__).parents[1] / "app/seed/demo_data.json").read_text(encoding="utf-8"))


def test_record_counts_match_original_dataset(db):
    n = lambda m: db.scalar(select(func.count()).select_from(m))
    assert n(Brand) == 5 and n(Process) == 11 and n(Pod) == 4 and n(Employee) == 18 and n(TimeOffRequest) == 10
    assert n(Shift) == 514 == len(DATA["shifts"])
    assert n(Team) == 2 and n(TimeOffEvent) == 15


def test_every_employee_field_preserved(db):
    brands = {b["id"]: b for b in DATA["brands"]}
    procs = {p["id"]: p for p in DATA["processes"]}
    for e in DATA["employees"]:
        row = db.scalar(select(Employee).where(Employee.employee_code == e["empId"]))
        assert row is not None, e["name"]
        assert (row.full_name, row.designation, row.email, row.availability, row.contract_hours, row.phone) == \
               (e["name"], e["designation"], e["email"], e["availability"], e["contractHours"], e["phone"])
        assert row.pod.name == e["pod"] and row.team_id == row.pod.team_id
        assert row.home_brand.code == brands[e["homeBrandId"]]["code"]
        assert {b.code for b in row.authorized_brands} == {brands[i]["code"] for i in e["authorizedBrandIds"]}
        assert {p.name for p in row.qualified_processes} == {procs[i]["name"] for i in e["qualifiedProcessIds"]}


def test_processes_belong_to_original_brands_with_goals(db):
    brands = {b["id"]: b for b in DATA["brands"]}
    for p in DATA["processes"]:
        row = db.scalar(select(Process).where(Process.name == p["name"]))
        assert row.brand.code == brands[p["brandId"]]["code"] and row.required_staff == p["required"] and row.is_active == p["active"]
    tat = db.scalar(select(Process).where(Process.name == "KYC Onboarding"))
    assert tat.service_goal_type == "tat" and tat.turnaround_hours == 24 and tat.service_goal_percent is None


def test_leave_records_and_history(db):
    for l in DATA["timeOff"]:
        row = db.scalar(select(TimeOffRequest).where(TimeOffRequest.seed_key == f"demo-{l['id']}"))
        assert (row.start_date.isoformat(), row.end_date.isoformat(), row.leave_type, row.status) == (l["start"], l["end"], l["type"], l["status"])
        assert [e.actor for e in row.events] == [h["by"] for h in l["history"]]


def test_shift_dates_times_and_status_preserved(db):
    for s in DATA["shifts"][:60] + DATA["shifts"][-6:]:
        row = db.scalar(select(Shift).where(Shift.seed_key == f"demo-{s['id']}"))
        assert row.shift_date.isoformat() == s["date"] and row.start_time.strftime("%H:%M") == s["start"] and row.end_time.strftime("%H:%M") == s["end"]
        assert (row.revision.status == "Published") == (s["status"] == "Published")
        assert row.pod_id is not None and row.team_id == db.get(Pod, row.pod_id).team_id  # open shifts get an explicit pod too


def test_pods_have_teams_and_every_relationship_is_consistent(db):
    assert all(p.team_id is not None for p in db.scalars(select(Pod)))
    assert all(e.pod.team_id == e.team_id for e in db.scalars(select(Employee)))


def test_seeder_is_idempotent_and_never_deletes_user_records(db, client):
    client.post("/api/v1/teams", json={"name": "Seed Safety Team"})
    before = db.scalar(select(func.count()).select_from(Shift))
    report = run(db)
    assert sum(report.inserted.values()) == 0 and report.skipped["employees"] == 18 and report.skipped["shifts"] == 514
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(Shift)) == before
    assert db.scalar(select(Team).where(Team.name == "Seed Safety Team")) is not None
