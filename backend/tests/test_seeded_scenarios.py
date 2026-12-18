"""Scenarios against the seeded demo data: conflicts, eligibility, coverage, reports, CSV."""
H = {"X-Actor": "Test Manager"}
DRAFT_WEEK = "2026-12-14"   # seeded draft week (contains Daniel Okafor's shift during approved unavailability)
PUB_WEEK = "2026-12-07"     # seeded published week (v14)


def ok(r, code=200):
    assert r.status_code == code, r.text
    return r.json()


def by_name(client, name):
    return next(e for e in ok(client.get("/api/v1/employees")) if e["full_name"] == name)


def test_seeded_conflict_blocks_publish_until_resolved(client):
    v = ok(client.post(f"/api/v1/roster/weeks/{DRAFT_WEEK}/validate", headers=H))
    errs = [i for i in v["issues"] if i["severity"] == "error"]
    assert len(errs) == 1 and errs[0]["kind"] == "approved-leave"
    assert v["status"] == "Draft"
    r = client.post(f"/api/v1/roster/weeks/{DRAFT_WEEK}/publish", json={"confirm": True}, headers=H)
    assert r.status_code == 422 and r.json()["detail"]["issues"]
    # resolve: remove Daniel's conflicting shift from the draft, then validate + publish
    daniel = by_name(client, "Daniel Okafor")
    sched = ok(client.get(f"/api/v1/schedule?start={DRAFT_WEEK}&end=2026-12-20"))
    bad = next(s for s in sched["shifts"] if s["employee_id"] == daniel["id"] and any(i["kind"] == "approved-leave" for i in s["issues"]))
    assert bad["date"] == "2026-12-19" and bad["notes"].startswith("Added before")
    ok(client.delete(f"/api/v1/shifts/{bad['id']}", headers=H))
    v = ok(client.post(f"/api/v1/roster/weeks/{DRAFT_WEEK}/validate", headers=H))
    assert v["errors"] == 0 and v["warnings"] > 0 and v["status"] == "Validated"      # warnings do not block
    rev = ok(client.post(f"/api/v1/roster/weeks/{DRAFT_WEEK}/publish", json={"confirm": True}, headers=H))
    assert rev["status"] == "Published" and rev["version_no"] == 15 and rev["changes"] > 0


def test_publishing_supersedes_but_preserves_history(client):
    revs = ok(client.get(f"/api/v1/roster/revisions?week_start={PUB_WEEK}"))
    assert [r["version"] for r in revs] == ["v14"] and revs[0]["status"] == "Published"
    allrevs = ok(client.get("/api/v1/roster/revisions"))
    assert {"v12", "v13", "v14", "v15"} <= {r["version"] for r in allrevs}


def test_editing_seeded_published_week_leaves_published_intact(client):
    sched = ok(client.get(f"/api/v1/schedule?start={PUB_WEEK}&end=2026-12-13"))
    assert all(s["status"] == "Published" for s in sched["shifts"]) and sched["weeks"][0]["status"] == "Published"
    target = sched["shifts"][0]
    ok(client.patch(f"/api/v1/shifts/{target['id']}", json={"notes": "edited in draft"}, headers=H))
    pub = ok(client.get(f"/api/v1/schedule/published?start={PUB_WEEK}&end=2026-12-13"))["shifts"]
    assert next(s for s in pub if s["id"] == target["id"])["notes"] != "edited in draft" and len(pub) == len(sched["shifts"])
    ok(client.post(f"/api/v1/roster/weeks/{PUB_WEEK}/discard-draft", headers=H))


def test_leave_release_creates_open_shifts_and_audit(client):
    marcus = by_name(client, "Marcus Chen")
    pending = next(l for l in ok(client.get("/api/v1/time-off?status=Pending")) if l["employee_id"] == marcus["id"])
    before = by_name(client, "Marcus Chen")
    d = ok(client.post(f"/api/v1/time-off/{pending['id']}/decision", json={"decision": "Approved"}, headers=H))
    assert d["status"] == "Approved" and d["conflicting_shifts"]
    after = by_name(client, "Marcus Chen")           # Sick leave deducts nothing; Annual/Comp-off would
    assert (after["annual_balance"], after["comp_off_balance"]) == (before["annual_balance"], before["comp_off_balance"])
    n = len(d["conflicting_shifts"])
    assert ok(client.post(f"/api/v1/time-off/{pending['id']}/release-shifts", headers=H))["released"] == n
    sched = ok(client.get("/api/v1/schedule?start=2026-12-14&end=2026-12-20"))
    released = [s for s in sched["shifts"] if (s["notes"] or "").startswith("Released from Marcus Chen")]
    assert len(released) == n and all(s["employee_id"] is None for s in released)
    assert any(a["event"] == "Shifts released" for a in ok(client.get("/api/v1/activity?limit=100"))["items"])


def test_eligible_replacements_are_authorised_qualified_and_available(client):
    sched = ok(client.get("/api/v1/schedule?start=2026-12-14&end=2026-12-20"))
    open_shift = next(s for s in sched["shifts"] if s["employee_id"] is None and s["date"] == "2026-12-17")
    cands = ok(client.get(f"/api/v1/shifts/{open_shift['id']}/eligible"))
    assert cands
    emps = {e["id"]: e for e in ok(client.get("/api/v1/employees"))}
    for c in cands:
        e = emps[c["employee_id"]]
        assert open_shift["brand_id"] in e["authorized_brand_ids"] and open_shift["process_id"] in e["qualified_process_ids"] and e["is_active"]
    assert by_name(client, "Marcus Chen")["id"] not in {c["employee_id"] for c in cands}   # not an employee who is on approved leave that day
    # assigning one goes through the draft workflow and is re-validated
    pick = cands[0]["employee_id"]
    r = ok(client.patch(f"/api/v1/shifts/{open_shift['id']}", json={"employee_id": pick}, headers=H))
    assert r["shift"]["employee_id"] == pick


def test_coverage_uses_database_records_and_filters(client):
    c = ok(client.get("/api/v1/coverage?start=2026-12-14&end=2026-12-20"))
    assert len(c["dates"]) == 7 and c["rows"] and c["total_required"] > 0
    row = c["rows"][0]
    assert {"required", "assigned", "open", "pct", "state"} <= set(next(iter(row["cells"].values())))
    brand = c["rows"][0]["process"]["brand_id"]
    f = ok(client.get(f"/api/v1/coverage?start=2026-12-14&end=2026-12-20&brand_id={brand}"))
    assert f["rows"] and all(r["process"]["brand_id"] == brand for r in f["rows"]) and len(f["rows"]) < len(c["rows"])
    one = f["rows"][0]["process"]["id"]
    assert [r["process"]["id"] for r in ok(client.get(f"/api/v1/coverage?start=2026-12-14&end=2026-12-20&process_id={one}"))["rows"]] == [one]
    day = ok(client.get("/api/v1/coverage?start=2026-12-17&end=2026-12-17"))
    assert day["dates"] == ["2026-12-17"] and isinstance(day["open_shifts"], list)
    pod = by_name(client, "Priya Raman")["pod_id"]
    assert ok(client.get(f"/api/v1/coverage?start=2026-12-14&end=2026-12-20&pod_id={pod}"))["org_filtered"] is True
    assert client.get("/api/v1/coverage?start=2026-12-20&end=2026-12-14").status_code == 422


def test_timesheets_label_actual_hours_unavailable(client):
    t = ok(client.get(f"/api/v1/timesheets?week_start={PUB_WEEK}"))
    assert t["actual_available"] is False and t["published_version"] == "v14" and "not available" in t["note"].lower()
    assert all(r["actual_hours"] is None for r in t["rows"]) and sum(r["scheduled_total"] for r in t["rows"]) > 100


def test_reports_summary_is_database_derived(client):
    s = ok(client.get("/api/v1/reports/summary"))
    assert s["coverage_by_process"] and s["utilisation_by_pod"] and s["coverage_trend"]
    assert {u["pod"] for u in s["utilisation_by_pod"]} >= {"Pod Atlas", "Pod Beacon", "Pod Cedar", "Pod Delta"}
    assert s["approved_leave_days_by_month"].get("2026-12")
    assert next(e for e in s["exports"] if e["id"] == "schedule-adherence")["available"] is False


def test_csv_exports_are_real_files(client):
    for report in ["coverage-summary", "leave-liability", "overtime-by-pod", "roster-change-log", "timesheets"]:
        r = client.get(f"/api/v1/reports/export/{report}?start=2026-12-07&end=2026-12-13")
        assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv"), report
        assert "attachment" in r.headers["content-disposition"] and len(r.text.strip().splitlines()) >= 2, report
    assert client.get("/api/v1/reports/export/schedule-adherence").status_code == 409
    assert client.get("/api/v1/reports/export/nope").status_code == 404


def test_org_detail_views(client):
    teams = ok(client.get("/api/v1/teams"))
    cust = next(t for t in teams if t["name"] == "Customer Operations")
    d = ok(client.get(f"/api/v1/teams/{cust['id']}"))
    assert {p["name"] for p in d["pods"]} == {"Pod Atlas", "Pod Delta"} and len(d["employees"]) == 9
    brand = next(b for b in ok(client.get("/api/v1/brands")) if b["code"] == "NWT")
    bd = ok(client.get(f"/api/v1/brands/{brand['id']}"))
    assert {p["name"] for p in bd["processes"]} == {"Customer Support", "Technical Support", "Billing"} and bd["authorized_employees"]
    pod = next(p for p in ok(client.get("/api/v1/pods")) if p["name"] == "Pod Cedar")
    assert len(ok(client.get(f"/api/v1/pods/{pod['id']}"))["employees"]) == 4
    # moving a pod keeps its employees consistent
    other = next(t for t in teams if t["name"] != cust["name"])
    ok(client.patch(f"/api/v1/pods/{pod['id']}", json={"team_id": cust["id"]}, headers=H))
    assert all(e["team_id"] == cust["id"] for e in ok(client.get(f"/api/v1/pods/{pod['id']}"))["employees"])
    ok(client.patch(f"/api/v1/pods/{pod['id']}", json={"team_id": other["id"]}, headers=H))
    # deactivate / reactivate a team and brand without deleting
    t = ok(client.patch(f"/api/v1/teams/{other['id']}", json={"is_active": False}, headers=H))
    assert t["is_active"] is False and client.post("/api/v1/pods", json={"name": "Into Inactive", "team_id": other["id"]}).status_code == 422
    ok(client.patch(f"/api/v1/teams/{other['id']}", json={"is_active": True}, headers=H))


def test_annual_leave_balance_is_deducted_and_persisted(client):
    emp = by_name(client, "Isabella Rossi")
    l = ok(client.post("/api/v1/time-off", json={"employee_id": emp["id"], "start_date": "2027-06-07", "end_date": "2027-06-09", "leave_type": "Annual"}, headers=H), 201)
    ok(client.post(f"/api/v1/time-off/{l['id']}/decision", json={"decision": "Approved"}, headers=H))
    assert by_name(client, "Isabella Rossi")["annual_balance"] == max(0, emp["annual_balance"] - 3)
