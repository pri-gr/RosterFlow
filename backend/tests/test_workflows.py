"""End-to-end API workflows against MySQL (spec items 1-19). Tests run in order and share `S`."""
import pytest

H = {"X-Actor": "Test Manager"}
S: dict = {}
WEEK = "2027-03-01"       # a Monday with no seeded roster
WED, THU, FRI = "2027-03-03", "2027-03-04", "2027-03-05"


def ok(r, code=200):
    assert r.status_code == code, r.text
    return r.json()


def issue_kinds(r):
    d = r.json()["detail"]
    return {i["kind"] for i in d["issues"]}


# ---- 1-4 organisation -------------------------------------------------------------------------
def test_01_create_team(client):
    S["team"] = ok(client.post("/api/v1/teams", json={"name": "QA Team"}, headers=H), 201)
    assert client.post("/api/v1/teams", json={"name": "qa team"}, headers=H).status_code == 409  # duplicate, case-insensitive


def test_02_pod_requires_and_links_team(client):
    assert client.post("/api/v1/pods", json={"name": "No Team Pod"}).status_code == 422
    assert client.post("/api/v1/pods", json={"name": "Bad Pod", "team_id": 99999}).status_code == 404
    S["pod"] = ok(client.post("/api/v1/pods", json={"name": "QA Pod", "team_id": S["team"]["id"]}, headers=H), 201)
    S["pod2"] = ok(client.post("/api/v1/pods", json={"name": "QA Pod Two", "team_id": S["team"]["id"]}, headers=H), 201)
    S["other_team"] = ok(client.post("/api/v1/teams", json={"name": "Other QA Team"}, headers=H), 201)
    assert [p["id"] for p in ok(client.get(f"/api/v1/pods?team_id={S['other_team']['id']}")) ] == []
    assert S["pod"]["id"] in [p["id"] for p in ok(client.get(f"/api/v1/pods?team_id={S['team']['id']}"))]
    # edit + deactivate/reactivate
    assert ok(client.patch(f"/api/v1/pods/{S['pod2']['id']}", json={"is_active": False}, headers=H))["is_active"] is False
    assert ok(client.patch(f"/api/v1/pods/{S['pod2']['id']}", json={"is_active": True}, headers=H))["is_active"] is True


def test_03_brand(client):
    S["brand"] = ok(client.post("/api/v1/brands", json={"name": "QA Brand", "code": "qab"}, headers=H), 201)
    assert S["brand"]["code"] == "QAB"
    assert client.post("/api/v1/brands", json={"name": "Another", "code": "QAB"}).status_code == 409
    S["brand2"] = ok(client.post("/api/v1/brands", json={"name": "QA Brand Two", "code": "QB2"}, headers=H), 201)


def test_04_processes_under_brand(client):
    mk = lambda name, bid, **kw: client.post("/api/v1/processes", json={"name": name, "brand_id": bid, **kw}, headers=H)
    S["procA"] = ok(mk("QA Voice", S["brand"]["id"], required_staff=2, service_goal_percent=90, service_goal_seconds=30), 201)
    S["procB"] = ok(mk("QA Email", S["brand"]["id"], service_goal_type="tat", turnaround_hours=24), 201)
    S["procOther"] = ok(mk("QA Other", S["brand2"]["id"]), 201)
    assert S["procB"]["sla"] == "24h TAT" and S["procA"]["sla"] == "90/30"
    assert mk("QA Voice", S["brand"]["id"]).status_code == 409                  # duplicate within brand
    assert mk("QA Voice", S["brand2"]["id"]).status_code == 201                  # same name, other brand is fine
    assert mk("Orphan", 99999).status_code == 404
    assert client.post("/api/v1/processes", json={"name": "Orphan"}).status_code == 422  # brand required
    assert len([p for p in ok(client.get(f"/api/v1/processes?brand_id={S['brand']['id']}"))]) == 2


# ---- 5-8 employees ------------------------------------------------------------------------------
def emp_payload(**kw):
    base = dict(employee_code="QA-001", full_name="Quinn Tester", email="quinn@qa.test", designation="Associate",
                team_id=S["team"]["id"], pod_id=S["pod"]["id"], home_brand_id=S["brand"]["id"],
                authorized_brand_ids=[S["brand"]["id"]], qualified_process_ids=[S["procA"]["id"]])
    return {**base, **kw}


def test_05_employee_validation(client):
    assert client.post("/api/v1/employees", json=emp_payload(team_id=S["other_team"]["id"])).status_code == 422          # pod not in team
    assert client.post("/api/v1/employees", json=emp_payload(home_brand_id=S["brand2"]["id"])).status_code == 422        # home brand not authorised
    assert client.post("/api/v1/employees", json=emp_payload(qualified_process_ids=[S["procOther"]["id"]])).status_code == 422  # process outside authorised brands
    assert client.post("/api/v1/employees", json=emp_payload(email="not-an-email")).status_code == 422


def test_06_07_create_employee_with_multiple_access(client):
    e = ok(client.post("/api/v1/employees", json=emp_payload(
        authorized_brand_ids=[S["brand"]["id"], S["brand2"]["id"]],
        qualified_process_ids=[S["procA"]["id"], S["procB"]["id"], S["procOther"]["id"]]), headers=H), 201)
    S["emp"] = e
    assert set(e["authorized_brand_ids"]) == {S["brand"]["id"], S["brand2"]["id"]} and len(e["qualified_process_ids"]) == 3
    assert e["team_id"] == S["team"]["id"] and e["pod_id"] == S["pod"]["id"]
    assert client.post("/api/v1/employees", json=emp_payload(email="other@qa.test"), headers=H).status_code == 409  # duplicate code
    # a second, narrowly-authorised employee for rejection tests
    S["narrow"] = ok(client.post("/api/v1/employees", json=emp_payload(
        employee_code="QA-002", full_name="Nora Narrow", email="nora@qa.test", authorized_brand_ids=[S["brand"]["id"]],
        qualified_process_ids=[S["procA"]["id"]]), headers=H), 201)


def test_08_employee_persists_and_filters(client):
    got = ok(client.get(f"/api/v1/employees/{S['emp']['id']}"))
    assert got["full_name"] == "Quinn Tester" and got["schedule"] == [] and got["time_off"] == []
    assert [e["employee_code"] for e in ok(client.get("/api/v1/employees?q=quinn"))] == ["QA-001"]
    assert S["emp"]["id"] in [e["id"] for e in ok(client.get(f"/api/v1/employees?pod_id={S['pod']['id']}"))]
    assert [e["id"] for e in ok(client.get("/api/v1/employees?sort=name&desc=true"))][0] != ok(client.get("/api/v1/employees?sort=name"))[0]["id"]
    upd = ok(client.patch(f"/api/v1/employees/{S['emp']['id']}", json={"designation": "Senior Associate"}, headers=H))
    assert upd["designation"] == "Senior Associate"
    # changing team clears an incompatible pod rather than leaving an inconsistent record
    moved = ok(client.patch(f"/api/v1/employees/{S['narrow']['id']}", json={"team_id": S["other_team"]["id"]}, headers=H))
    assert moved["team_id"] == S["other_team"]["id"] and moved["pod_id"] is None
    ok(client.patch(f"/api/v1/employees/{S['narrow']['id']}", json={"team_id": S["team"]["id"], "pod_id": S["pod"]["id"]}, headers=H))


# ---- 9-12 shifts and drafts ----------------------------------------------------------------------
def shift_payload(**kw):
    base = dict(employee_id=S["emp"]["id"], date=WED, shift_type="General", start_time="09:00", end_time="18:00", break_minutes=60,
                team_id=S["team"]["id"], pod_id=S["pod"]["id"], brand_id=S["brand"]["id"], process_id=S["procA"]["id"], notes="first")
    return {**base, **kw}


def test_09_10_add_shift_goes_to_draft_not_published(client):
    pre = ok(client.post("/api/v1/shifts/preview", json=shift_payload()))
    assert pre["can_save"] is True
    r = ok(client.post("/api/v1/shifts", json=shift_payload(), headers=H), 201)
    S["shift"] = r["shift"]
    assert r["shift"]["status"] == "Draft" and r["revision"]["status"] == "Draft" and r["revision"]["created_by"] == "Test Manager"
    assert ok(client.get(f"/api/v1/schedule/published?start={WEEK}&end=2027-03-07"))["shifts"] == []   # employees see nothing yet


def test_11_draft_survives_refresh(client):
    sched = ok(client.get(f"/api/v1/schedule?start={WEEK}&end=2027-03-07"))
    assert [s["id"] for s in sched["shifts"]] == [S["shift"]["id"]] and sched["weeks"][0]["has_open_draft"] is True


def test_12_edit_move_custom_overnight(client):
    r = ok(client.patch(f"/api/v1/shifts/{S['shift']['id']}", json={"date": THU, "start_time": "22:00", "end_time": "06:00"}, headers=H))
    s = r["shift"]
    assert s["date"] == THU and s["overnight"] is True and s["shift_type"] == "Night" and s["paid_hours"] == 7.0
    r = ok(client.patch(f"/api/v1/shifts/{S['shift']['id']}", json={"start_time": "10:15", "end_time": "16:45", "break_minutes": 15}, headers=H))
    assert r["shift"]["shift_type"] == "Custom" and r["shift"]["paid_hours"] == 6.25
    ok(client.patch(f"/api/v1/shifts/{S['shift']['id']}", json={"date": WED, "shift_type": "General"}, headers=H))
    assert ok(client.get(f"/api/v1/shifts/{S['shift']['id']}"))["start_time"] == "09:00"


def test_12b_open_shift_and_reassign(client):
    r = ok(client.post("/api/v1/shifts", json=shift_payload(employee_id=None, date=FRI, notes="open"), headers=H), 201)
    S["open"] = r["shift"]
    assert r["shift"]["employee_id"] is None and r["shift"]["pod_id"] == S["pod"]["id"]
    r = ok(client.patch(f"/api/v1/shifts/{S['open']['id']}", json={"employee_id": S["emp"]["id"]}, headers=H))
    assert r["shift"]["employee_id"] == S["emp"]["id"]
    ok(client.patch(f"/api/v1/shifts/{S['open']['id']}", json={"unassign": True}, headers=H))


# ---- 13 rejections ----------------------------------------------------------------------------------
def test_13_backend_rejects_invalid_assignments(client):
    r = client.post("/api/v1/shifts", json=shift_payload(employee_id=S["narrow"]["id"], brand_id=S["brand2"]["id"], process_id=S["procOther"]["id"],
                                                        date="2027-03-02"), headers=H)
    assert r.status_code == 422 and {"unauthorised", "unqualified"} <= issue_kinds(r)
    r = client.post("/api/v1/shifts", json=shift_payload(employee_id=S["narrow"]["id"], process_id=S["procB"]["id"], date="2027-03-02"), headers=H)
    assert r.status_code == 422 and "unqualified" in issue_kinds(r)
    r = client.post("/api/v1/shifts", json=shift_payload(process_id=S["procOther"]["id"], date="2027-03-02"), headers=H)
    assert r.status_code == 422 and "brand-process" in issue_kinds(r)
    r = client.post("/api/v1/shifts", json=shift_payload(pod_id=S["pod"]["id"], team_id=S["other_team"]["id"], date="2027-03-02"), headers=H)
    assert r.status_code == 422 and "team-pod" in issue_kinds(r)
    r = client.post("/api/v1/shifts", json=shift_payload(start_time="09:00", end_time="09:00", date="2027-03-02"), headers=H)
    assert r.status_code == 422
    r = client.post("/api/v1/shifts", json=shift_payload(start_time="12:00", end_time="20:00"), headers=H)      # overlaps WED 09:00-18:00
    assert r.status_code == 422 and "double-booked" in issue_kinds(r)
    # nothing invalid was saved
    assert len(ok(client.get(f"/api/v1/schedule?start={WEEK}&end=2027-03-07"))["shifts"]) == 2


def test_13b_cross_brand_assignment_allowed_when_authorised_and_qualified(client):
    r = ok(client.post("/api/v1/shifts", json=shift_payload(brand_id=S["brand2"]["id"], process_id=S["procOther"]["id"], date="2027-03-02"), headers=H), 201)
    S["cross"] = r["shift"]
    assert r["shift"]["brand_id"] == S["brand2"]["id"]


# ---- drag & drop proposals ------------------------------------------------------------------------------
def test_drag_drop_proposal_saves_nothing_until_confirmed(client):
    before = ok(client.get(f"/api/v1/shifts/{S['shift']['id']}"))
    p = ok(client.post(f"/api/v1/shifts/{S['shift']['id']}/propose", json={"date": FRI}))
    assert p["can_apply"] and [c["field"] for c in p["changes"]] == ["date"]
    assert ok(client.get(f"/api/v1/shifts/{S['shift']['id']}"))["date"] == before["date"]
    bad = ok(client.post(f"/api/v1/shifts/{S['shift']['id']}/propose", json={"employee_id": S["narrow"]["id"], "date": WED}))
    assert bad["can_apply"] is True        # narrow is authorised+qualified for brand/process A
    bad = ok(client.post(f"/api/v1/shifts/{S['cross']['id']}/propose", json={"employee_id": S["narrow"]["id"]}))
    assert bad["can_apply"] is False and {i["kind"] for i in bad["issues"]} >= {"unauthorised", "unqualified"}
    assert client.patch(f"/api/v1/shifts/{S['cross']['id']}", json={"employee_id": S["narrow"]["id"]}, headers=H).status_code == 422


# ---- 14-16 leave ---------------------------------------------------------------------------------------------
def test_14_create_and_approve_leave(client):
    l = ok(client.post("/api/v1/time-off", json={"employee_id": S["emp"]["id"], "start_date": THU, "end_date": FRI, "leave_type": "Annual", "reason": "trip"}, headers=H), 201)
    S["leave"] = l
    assert l["status"] == "Pending" and l["events"][0]["action"] == "Requested"
    assert client.post("/api/v1/time-off", json={"employee_id": S["emp"]["id"], "start_date": FRI, "end_date": FRI, "leave_type": "Sick"}, headers=H).status_code == 409
    assert client.post("/api/v1/time-off", json={"employee_id": S["emp"]["id"], "start_date": FRI, "end_date": THU, "leave_type": "Sick"}).status_code == 422
    pending = [x["id"] for x in ok(client.get("/api/v1/time-off?status=Pending"))]
    assert l["id"] in pending
    d = ok(client.post(f"/api/v1/time-off/{l['id']}/decision", json={"decision": "Approved", "note": "enjoy"}, headers=H))
    assert d["status"] == "Approved" and d["decided_by"] == "Test Manager" and [e["action"] for e in d["events"]] == ["Requested", "Approved"]
    assert client.post(f"/api/v1/time-off/{l['id']}/decision", json={"decision": "Rejected"}, headers=H).status_code == 409
    listed = next(x for x in ok(client.get("/api/v1/time-off")) if x["id"] == l["id"])
    assert listed["affected_shifts"] == 0 and listed["decision_note"] == "enjoy"


def test_15_approved_leave_visible_on_schedule(client):
    sched = ok(client.get(f"/api/v1/schedule?start={WEEK}&end=2027-03-07"))
    assert [(x["id"], x["status"]) for x in sched["leave"]] == [(S["leave"]["id"], "Approved")]


def test_16_shift_during_approved_leave_is_rejected(client):
    r = client.post("/api/v1/shifts", json=shift_payload(date=THU), headers=H)
    assert r.status_code == 422 and "approved-leave" in issue_kinds(r)
    r = client.patch(f"/api/v1/shifts/{S['shift']['id']}", json={"date": FRI}, headers=H)
    assert r.status_code == 422 and "approved-leave" in issue_kinds(r)


def test_16b_leave_rule_setting_is_enforced_by_backend(client):
    ok(client.put("/api/v1/settings", json={"rules": {"leave": False}}, headers=H))
    r = ok(client.post("/api/v1/shifts", json=shift_payload(date=THU), headers=H), 201)   # now only a warning
    assert any(w["kind"] == "approved-leave" and w["severity"] == "warning" for w in r["warnings"])
    ok(client.delete(f"/api/v1/shifts/{r['shift']['id']}", headers=H))
    ok(client.put("/api/v1/settings", json={"rules": {"leave": True}}, headers=H))
    assert client.put("/api/v1/settings", json={"rules": {"cert": False}}).status_code == 422   # authorisation is not optional


def test_16c_rejected_leave_does_not_block(client):
    l = ok(client.post("/api/v1/time-off", json={"employee_id": S["narrow"]["id"], "start_date": WED, "end_date": WED, "leave_type": "Casual"}, headers=H), 201)
    ok(client.post(f"/api/v1/time-off/{l['id']}/decision", json={"decision": "Rejected", "note": "busy"}, headers=H))
    assert ok(client.post("/api/v1/shifts/preview", json=shift_payload(employee_id=S["narrow"]["id"], date=WED)))["can_save"]


# ---- 17-18 validate & publish -----------------------------------------------------------------------------------
def test_17_validate_then_publish_requires_confirmation(client):
    v = ok(client.post(f"/api/v1/roster/weeks/{WEEK}/validate", headers=H))
    assert v["errors"] == 0 and v["status"] == "Validated"
    assert client.post(f"/api/v1/roster/weeks/{WEEK}/publish", json={}, headers=H).status_code == 422          # no confirm
    saved = ok(client.post(f"/api/v1/roster/weeks/{WEEK}/save-draft", json={"note": "wip"}, headers=H))
    assert saved["status"] == "Validated"                                                                          # saving never publishes
    assert ok(client.get(f"/api/v1/schedule/published?start={WEEK}&end=2027-03-07"))["shifts"] == []
    # editing after validation drops it back to Draft
    ok(client.patch(f"/api/v1/shifts/{S['shift']['id']}", json={"notes": "tweak"}, headers=H))
    assert ok(client.get(f"/api/v1/schedule?start={WEEK}&end=2027-03-07"))["weeks"][0]["status"] == "Draft"
    ok(client.post(f"/api/v1/roster/weeks/{WEEK}/validate", headers=H))
    rev = ok(client.post(f"/api/v1/roster/weeks/{WEEK}/publish", json={"confirm": True, "note": "go"}, headers=H))
    S["pub_rev"] = rev
    assert rev["status"] == "Published" and rev["published_by"] == "Test Manager" and rev["published_at"] and rev["changes"] == 3
    pub = ok(client.get(f"/api/v1/schedule/published?start={WEEK}&end=2027-03-07"))
    assert len(pub["shifts"]) == 3 and all(s["status"] == "Published" for s in pub["shifts"])


def test_17b_editing_published_week_is_copy_on_write(client):
    published_ids = {s["id"] for s in ok(client.get(f"/api/v1/schedule/published?start={WEEK}&end=2027-03-07"))["shifts"]}
    r = ok(client.patch(f"/api/v1/shifts/{S['shift']['id']}", json={"start_time": "10:00", "end_time": "19:00"}, headers=H))
    new = r["shift"]
    assert new["id"] not in published_ids and new["revision_id"] != S["pub_rev"]["id"] and new["status"] == "Draft"
    pub = ok(client.get(f"/api/v1/schedule/published?start={WEEK}&end=2027-03-07"))["shifts"]
    assert {s["id"] for s in pub} == published_ids and all(s["start_time"] != "10:00" for s in pub)      # published untouched
    work = ok(client.get(f"/api/v1/schedule?start={WEEK}&end=2027-03-07"))
    unchanged = [s for s in work["shifts"] if s["status"] == "Published"]
    assert len(work["shifts"]) == 3 and len(unchanged) == 2       # only the edited shift counts as an unpublished change
    S["shift"] = new
    # removing from draft does not touch the published revision either
    revs = ok(client.get(f"/api/v1/roster/revisions?week_start={WEEK}"))
    assert [r["status"] for r in revs] == ["Draft", "Published"]
    ok(client.post(f"/api/v1/roster/weeks/{WEEK}/discard-draft", headers=H))
    assert [r["status"] for r in ok(client.get(f"/api/v1/roster/revisions?week_start={WEEK}"))] == ["Published"]


def test_18_published_roster_survives_restart(client):
    from app.db.session import engine
    from fastapi.testclient import TestClient
    from app.main import app
    engine.dispose()                      # drop every pooled connection, as a process restart would
    with TestClient(app) as fresh:
        pub = ok(fresh.get(f"/api/v1/schedule/published?start={WEEK}&end=2027-03-07"))
        assert len(pub["shifts"]) == 3 and pub["revisions"][0]["published_by"] == "Test Manager"
        assert ok(fresh.get(f"/api/v1/employees/{S['emp']['id']}"))["full_name"] == "Quinn Tester"


# ---- 19 audit ------------------------------------------------------------------------------------------------------
def test_19_activity_and_audit_are_persisted(client):
    items = ok(client.get("/api/v1/activity?limit=500"))["items"]
    events = {(a["event"], a["actor"]) for a in items}
    for expected in ["Team created", "Pod created", "Brand created", "Process created", "Employee created", "Shift created", "Shift moved",
                     "Leave requested", "Leave approved", "Roster validated", "Draft saved", "Roster published", "Settings changed"]:
        assert (expected, "Test Manager") in events, expected
    emp_events = ok(client.get(f"/api/v1/employees/{S['emp']['id']}"))["activity"]
    assert any(a["event"] == "Shift created" for a in emp_events)
    assert ok(client.get("/api/v1/activity?kind=publish"))["total"] >= 2           # seeded history + ours
    d = ok(client.post(f"/api/v1/employees/{S['narrow']['id']}/deactivate", headers=H))
    assert d["is_active"] is False and d["employment_status"] == "Inactive"
    assert client.post(f"/api/v1/employees/{S['narrow']['id']}/deactivate", headers=H).status_code == 409
    assert ok(client.post(f"/api/v1/employees/{S['narrow']['id']}/reactivate", headers=H))["is_active"] is True
    assert any(a["event"] == "Employee deactivated" for a in ok(client.get("/api/v1/activity?limit=500"))["items"])
