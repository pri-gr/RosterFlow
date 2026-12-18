"""Browser end-to-end test (Playwright) against a RUNNING stack.

Usage:  python e2e/run_e2e.py            (backend on :8000, frontend on :5173)
Env:    E2E_API, E2E_WEB, E2E_RESTART_CMD (optional shell command that restarts the API, for the restart check)

It creates records prefixed "E2E" in the target database. Use a throwaway/dev database.
"""
import json, os, re, subprocess, sys, time, urllib.request
from datetime import date, timedelta
from playwright.sync_api import sync_playwright, expect

API = os.environ.get("E2E_API", "http://localhost:8000")
WEB = os.environ.get("E2E_WEB", "http://localhost:5173")
SHOTS = os.environ.get("E2E_SHOTS", "/tmp/e2e-shots")
os.makedirs(SHOTS, exist_ok=True)
results, problems = [], []


def api(path, method="GET", body=None):
    req = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json", "X-Actor": "E2E Check"})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"null")


def step(name):
    def deco(fn):
        t = time.time()
        try:
            fn()
            results.append((name, True, ""))
            print(f"PASS  {name}  ({time.time()-t:.1f}s)", flush=True)
        except Exception as e:  # noqa: BLE001
            results.append((name, False, str(e)[:400]))
            print(f"FAIL  {name}: {str(e)[:400]}", flush=True)
            try:
                page.screenshot(path=f"{SHOTS}/FAIL-{re.sub(r'[^a-z0-9]+','-',name.lower())}.png")
            except Exception:
                pass
            raise SystemExit(1)
        return fn
    return deco


def d(s):  # ISO -> date
    return date.fromisoformat(s)


focus = api("/api/v1/meta")[1]["focus_date"]
monday = d(focus) - timedelta(days=d(focus).weekday())
# use Tue/Wed of the focus week so +/-1 day stays inside the week
SHIFT_DAY = monday + timedelta(days=2)
MOVE_DAY = monday + timedelta(days=3)
LEAVE_DAY = monday + timedelta(days=4)

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1600, "height": 950}, accept_downloads=True)
    page = ctx.new_page()
    page.set_default_timeout(15000)
    page.on("console", lambda m: problems.append(f"console.{m.type}: {m.text}") if m.type in ("error",) else None)
    page.on("pageerror", lambda e: problems.append(f"pageerror: {e}"))
    page.on("response", lambda r: problems.append(f"HTTP {r.status} {r.request.method} {r.url.replace(API,'')}") if r.status >= 500 else None)

    def dnd(src, dst):
        """Drag a card onto a cell.  Tries a native mouse drag first; headless Chromium often never delivers the final
        `drop`, so if no confirmation appears we dispatch the DOM drag sequence with a real DataTransfer, which runs the
        app's own React drag handlers."""
        src.scroll_into_view_if_needed()
        dst = dst.locator("xpath=..")          # the grid cell (the small add button inside it is unmounted during a drag)
        src_h, dst_h = src.element_handle(), dst.element_handle()
        a, b = src.bounding_box(), dst.bounding_box()
        page.mouse.move(a["x"] + a["width"] / 2, a["y"] + a["height"] / 2)
        page.mouse.down()
        page.mouse.move(a["x"] + a["width"] / 2 + 8, a["y"] + a["height"] / 2 + 8, steps=4)
        page.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2, steps=15)
        page.wait_for_timeout(150)
        page.mouse.up()
        page.wait_for_timeout(500)
        if page.get_by_text(re.compile("Confirm shift change|This move is not allowed")).count() == 0:
            print("      (native drop not delivered by headless Chromium; using dispatched DOM drag events)", flush=True)
            dt = page.evaluate_handle("() => new DataTransfer()")
            src_h.dispatch_event("dragstart", {"dataTransfer": dt})
            dst_h.dispatch_event("dragenter", {"dataTransfer": dt})
            dst_h.dispatch_event("dragover", {"dataTransfer": dt})
            dst_h.dispatch_event("drop", {"dataTransfer": dt})
            src_h.dispatch_event("dragend", {"dataTransfer": dt})

    def dlg():
        return page.get_by_role("dialog").last

    def nav(label):
        page.get_by_role("button", name=re.compile(f"^{label}")).first.click()

    def toast(text):
        expect(page.get_by_text(text).first).to_be_visible()

    def open_app():
        page.goto(WEB)
        expect(page.get_by_text("Loading from the database")).to_have_count(0)

    @step("01 app loads from the API and shows all 18 demo employees")
    def _():
        open_app()
        nav("People")
        expect(page.locator("tbody tr").first).to_be_visible()
        assert page.locator("tbody tr").count() >= 18, page.locator("tbody tr").count()
        for name in ["Priya Raman", "Mateo García", "Daniel Okafor"]:
            expect(page.get_by_text(name).first).to_be_visible()

    @step("02 create team, pod (team dropdown), brand and two processes in the UI")
    def _():
        nav("Organisation")
        page.get_by_role("tab", name=re.compile("^Teams")).click()
        page.get_by_role("button", name="Add team").click()
        page.get_by_label("Team name").fill("E2E Team")
        page.get_by_role("button", name="Save team").click()
        expect(page.get_by_role("cell", name=re.compile("E2E Team")).first).to_be_visible()
        page.get_by_role("tab", name=re.compile("^Pods")).click()
        page.get_by_role("button", name="Add pod").click()
        page.get_by_label("Pod name").fill("E2E Pod")
        team_opts = page.get_by_label("Parent team").locator("option").all_inner_texts()
        assert "E2E Team" in team_opts and "Customer Operations" in team_opts, team_opts   # options come from MySQL
        page.get_by_label("Parent team").select_option(label="E2E Team")
        page.get_by_role("button", name="Save pod").click()
        expect(page.get_by_role("cell", name="E2E Pod")).to_be_visible()
        page.get_by_role("tab", name=re.compile("^Brands")).click()
        page.get_by_role("button", name="Add brand").first.click()
        page.get_by_label("Brand name").fill("E2E Brand")
        page.get_by_label("Short code").fill("e2e")
        page.get_by_role("button", name="Save brand").click()
        card = page.locator("div", has=page.get_by_role("heading", name="E2E Brand")).last
        expect(page.get_by_role("heading", name="E2E Brand")).to_be_visible()
        for pname, req in [("E2E Voice", "2"), ("E2E Email", "1")]:
            page.locator("div.rounded-xl, div.rounded-lg", has=page.get_by_role("heading", name="E2E Brand")).get_by_role("button", name="Add process").first.click()
            page.get_by_label("Process name").fill(pname)
            page.get_by_label("Minimum employees required per day").fill(req)
            assert page.get_by_label("Parent brand").input_value() != ""
            page.get_by_role("button", name="Save process").click()
            expect(page.get_by_text(pname).first).to_be_visible()

    @step("03 add employee with dependent dropdowns, multiple brands and processes")
    def _():
        nav("People")
        page.get_by_role("button", name="Add employee").click()
        page.get_by_label("Employee ID / code").fill("E2E-001")
        page.get_by_label("Full name").fill("Eve Tester")
        page.get_by_label("Work email").fill("eve.tester@e2e.test")
        page.get_by_label("Home team").select_option(label="E2E Team")
        pods = page.get_by_label("Home pod").locator("option").all_inner_texts()
        assert pods == ["No pod", "E2E Pod"], pods                       # pod list is limited to the chosen team
        page.get_by_label("Home pod").select_option(label="E2E Pod")
        page.get_by_label("Home team").select_option(label="Customer Operations")
        assert page.get_by_label("Home pod").input_value() == "", "incompatible pod must be cleared on team change"
        page.get_by_label("Home team").select_option(label="E2E Team")
        page.get_by_label("Home pod").select_option(label="E2E Pod")
        page.get_by_label("Home brand").select_option(label="E2E Brand")
        assert page.get_by_label(re.compile("E2E Brand")).first.is_checked()          # home brand auto-authorised
        page.get_by_label(re.compile("^Northwind Telecom")).check()                  # second brand, nothing removed
        assert page.get_by_label(re.compile("E2E Brand")).first.is_checked()
        page.get_by_label("E2E Voice").check()
        page.get_by_label("E2E Email").check()
        page.get_by_label("Customer Support").first.check()
        page.get_by_role("button", name="Save employee").click()
        toast("Employee added")

    @step("04 employee persists after a full browser refresh")
    def _():
        open_app()
        nav("People")
        page.get_by_placeholder("Search name, ID, email or role").fill("Eve")
        expect(page.get_by_text("Eve Tester").first).to_be_visible()
        page.get_by_text("Eve Tester").first.click()
        expect(page.get_by_text("E2E Voice").first).to_be_visible()
        expect(page.get_by_text("Customer Support").first).to_be_visible()
        s, emp = api("/api/v1/employees?q=E2E-001")
        assert s == 200 and len(emp[0]["authorized_brand_ids"]) == 2 and len(emp[0]["qualified_process_ids"]) == 3, emp
        page.keyboard.press("Escape")

    @step("05 Add Shift: dependent selections, server validation and save to draft")
    def _():
        nav("Schedule")
        # make sure we are on the focus week
        expect(page.get_by_role("button", name="Add shift").first).to_be_visible()
        page.get_by_role("button", name="Add shift").first.click()
        dlg().get_by_label("Date").fill(SHIFT_DAY.isoformat())
        dlg().get_by_label("Employee").select_option(label="Eve Tester — E2E Pod")
        assert dlg().get_by_label("Team").input_value() != "" and dlg().get_by_label("Pod").input_value() != ""   # prefilled from employee
        brands = dlg().get_by_label("Brand").locator("option").all_inner_texts()
        assert sorted(brands) == ["E2E Brand", "Northwind Telecom", "Select brand"], brands                    # only authorised brands
        # an inconsistent organisational choice is rejected by the server and blocks saving
        dlg().get_by_label("Team").select_option(label="Customer Operations")
        expect(page.get_by_text("does not belong to the selected").first).to_be_visible()
        expect(dlg().get_by_role("button", name="Add to draft")).to_be_disabled()
        dlg().get_by_label("Team").select_option(label="E2E Team")
        dlg().get_by_label("Brand").select_option(label="E2E Brand")
        dlg().get_by_label("Process").select_option(label="E2E Voice")
        dlg().get_by_label("Notes").fill("e2e shift")
        expect(dlg().get_by_role("button", name="Add to draft")).to_be_enabled()
        dlg().get_by_role("button", name="Add to draft").click()
        toast("Shift saved to draft roster")
        expect(page.get_by_label(re.compile("General shift 09:00 to 18:00, E2E Voice"))).to_be_visible()

    @step("06 draft survives refresh and is NOT in the employee-visible (published) schedule")
    def _():
        open_app()
        nav("Schedule")
        expect(page.get_by_label(re.compile("General shift 09:00 to 18:00, E2E Voice"))).to_be_visible()
        s, pub = api(f"/api/v1/schedule/published?start={monday}&end={monday+timedelta(days=6)}")
        assert not any(x["notes"] == "e2e shift" for x in pub["shifts"]), "draft leaked into published schedule"

    @step("07 custom + overnight shift, then edit it from the detail panel")
    def _():
        page.get_by_role("button", name="Add shift").first.click()
        dlg().get_by_label("Date").fill((monday + timedelta(days=5)).isoformat())
        dlg().get_by_label("Employee").select_option(label="Eve Tester — E2E Pod")
        dlg().get_by_label("Process").select_option(label="E2E Voice")
        dlg().get_by_label("Start").fill("21:30")
        dlg().get_by_label("End").fill("05:30")
        expect(page.get_by_text("Ends next day")).to_be_visible()
        dlg().get_by_role("button", name="Add to draft").click()
        toast("Shift saved to draft roster")
        card = page.get_by_label(re.compile("Custom shift 21:30 to 05:30"))
        expect(card).to_be_visible()
        card.click()
        dlg().get_by_label("Notes").fill("edited note")
        page.get_by_role("button", name="Save changes").click()
        toast("Shift updated")
        page.get_by_role("button", name="Remove from draft").click()
        page.get_by_role("button", name="Remove shift").click()
        toast("Shift removed from draft")

    @step("08 drag & drop proposes, validates, then saves only after confirmation")
    def _():
        card = page.get_by_label(re.compile("General shift 09:00 to 18:00, E2E Voice"))
        row = card.locator("xpath=ancestor::div[.//*[contains(text(),'Eve Tester')]][1]")
        target = row.get_by_label(re.compile(f"Add shift on .*{MOVE_DAY.strftime('%b')} {MOVE_DAY.day}$"))
        dnd(card, target)
        page.screenshot(path=f"{SHOTS}/after-drag.png")
        expect(page.get_by_text("Confirm shift change")).to_be_visible()
        s, all_ = api(f"/api/v1/schedule?start={monday}&end={monday}")
        assert any(x["date"] == SHIFT_DAY.isoformat() and x["notes"] == "e2e shift" for x in all_["shifts"]), "nothing may change before confirmation"
        page.get_by_role("button", name="Save to draft").click()
        toast("Change saved to draft roster")
        s, all_ = api(f"/api/v1/schedule?start={monday}&end={monday}")
        mine = [x for x in all_["shifts"] if x["notes"] == "e2e shift"]
        assert len(mine) == 1 and mine[0]["date"] == MOVE_DAY.isoformat(), mine

    @step("09 drag to an unqualified employee is blocked in the UI (cannot bypass validation)")
    def _():
        card = page.get_by_label(re.compile("General shift 09:00 to 18:00, E2E Voice"))
        row = page.get_by_text("Priya Raman", exact=True).first.locator("xpath=ancestor::div[.//button[starts-with(@aria-label,'Add shift on')]][1]")
        target = row.get_by_label(re.compile(f"Add shift on .*{MOVE_DAY.strftime('%b')} {MOVE_DAY.day}$")).first
        dnd(card, target)
        expect(page.get_by_text("This move is not allowed")).to_be_visible()
        expect(page.get_by_role("button", name="Save to draft")).to_be_disabled()
        page.get_by_role("button", name="Cancel").click()

    @step("10 create and approve leave in the UI; it appears on the schedule")
    def _():
        nav("Time Off")
        page.get_by_role("button", name="Log time off").click()
        dlg().get_by_label("Employee").select_option(label="Eve Tester")
        dlg().get_by_label("Start").fill(LEAVE_DAY.isoformat())
        dlg().get_by_label("End").fill(LEAVE_DAY.isoformat())
        dlg().get_by_label("Reason").fill("e2e leave")
        page.get_by_role("button", name="Create request").click()
        toast("Request created as Pending")
        page.get_by_role("row", name=re.compile("Eve Tester")).get_by_role("button", name="Review").click()
        page.get_by_role("button", name=re.compile("Review & approve")).click()
        dlg().get_by_label(re.compile("Decision note")).fill("approved by e2e")
        page.get_by_role("button", name="Confirm approval").click()
        toast("Leave approved for Eve Tester")
        s, l = api("/api/v1/time-off?status=Approved")
        mine = [x for x in l if x["reason"] == "e2e leave"][0]
        assert mine["decision_note"] == "approved by e2e" and [e["action"] for e in mine["events"]] == ["Requested", "Approved"]
        nav("Schedule")
        expect(page.get_by_label(re.compile("Approved$")).first).to_be_visible()

    @step("11 scheduling during approved leave is rejected (live conflict, save disabled)")
    def _():
        page.get_by_role("button", name="Add shift").first.click()
        dlg().get_by_label("Date").fill(LEAVE_DAY.isoformat())
        dlg().get_by_label("Employee").select_option(label="Eve Tester — E2E Pod")
        dlg().get_by_label("Process").select_option(label="E2E Voice")
        expect(page.get_by_text(re.compile("Scheduled during approved")).first).to_be_visible()
        expect(dlg().get_by_role("button", name="Add to draft")).to_be_disabled()
        page.get_by_role("button", name="Cancel").click()

    @step("12 validate finds the seeded conflict; publish is blocked; resolve; publish succeeds")
    def _():
        page.get_by_role("button", name="Validate").click()
        expect(page.get_by_text(re.compile("conflict.? must be resolved"))).to_be_visible()
        page.get_by_role("button", name="Resolve").first.click()
        page.get_by_role("button", name="Remove from draft").click()
        page.get_by_role("button", name="Remove shift").click()
        toast("Shift removed from draft")
        page.get_by_role("button", name="Validate").click()
        expect(page.get_by_text("Roster passes validation")).to_be_visible()
        page.get_by_role("button", name=re.compile("Continue to publish")).click()
        page.get_by_role("button", name="Publish roster").click()
        expect(page.get_by_text(re.compile(r"Roster v\d+ published")).first).to_be_visible()
        s, pub = api(f"/api/v1/schedule/published?start={monday}&end={monday+timedelta(days=6)}")
        assert any(x["notes"] == "e2e shift" for x in pub["shifts"]), "published schedule must contain the shift now"

    @step("13 published roster survives an API restart")
    def _():
        cmd = os.environ.get("E2E_RESTART_CMD")
        if cmd:
            subprocess.run(cmd, shell=True, check=True)
            for _ in range(30):
                try:
                    if api("/health")[0] == 200: break
                except Exception:
                    time.sleep(1)
        s, pub = api(f"/api/v1/schedule/published?start={monday}&end={monday+timedelta(days=6)}")
        assert s == 200 and any(x["notes"] == "e2e shift" for x in pub["shifts"])
        open_app()
        nav("Schedule")
        expect(page.get_by_text("Eve Tester").first).to_be_visible()

    @step("14 coverage filters work against real data")
    def _():
        nav("Coverage")
        expect(page.get_by_text("Coverage heatmap")).to_be_visible()
        n_all = page.locator("tbody tr").count()
        page.get_by_label("Brand").select_option(label="E2E Brand")
        expect(page.get_by_role("cell", name=re.compile("E2E Voice")).first).to_be_visible()
        page.wait_for_timeout(600)
        assert page.locator("table").first.locator("tbody tr").count() == 2, "only the 2 E2E processes expected"
        page.get_by_label("Brand").select_option(label="All brands")

    @step("15 CSV export downloads a real file")
    def _():
        nav("Reports")
        with page.expect_download() as dl:
            page.get_by_role("listitem").filter(has_text="Weekly coverage summary").get_by_role("button", name="Export").click()
        path = dl.value.path()
        text = open(path, encoding="utf-8-sig").read()
        assert text.startswith("process,brand_id,date,required,assigned,open,coverage_pct") and len(text.splitlines()) > 5, text[:200]
        toast("Weekly coverage summary downloaded")
        expect(page.get_by_role("listitem").filter(has_text="Schedule adherence").get_by_role("button", name="Export")).to_be_disabled()

    @step("16 settings persist and audit log shows our actions")
    def _():
        nav("Settings")
        sw = page.get_by_role("switch", name="Make rest violations block publishing")
        sw.click()
        toast("Rule updated")
        assert api("/api/v1/settings")[1]["rules"]["rest_blocking"] is True
        sw.click()
        page.get_by_role("tab", name=re.compile("Audit log")).click()
        expect(page.get_by_text("Roster published").first).to_be_visible()
        expect(page.get_by_role("cell", name="Jordan Ellis").first).to_be_visible()

    @step("17 timesheets label actual hours as unavailable")
    def _():
        nav("Timesheets")
        expect(page.get_by_text("Actual worked hours are not available").first).to_be_visible()
        expect(page.get_by_text("Not available").first).to_be_visible()

    @step("18 clear connection error (no fake data) when the API is down")
    def _():
        global API
        page.route("**/api/v1/**", lambda r: r.abort())
        page.route("**/health/**", lambda r: r.abort())
        page.goto(WEB)
        expect(page.get_by_text("Can’t load RosterFlow data")).to_be_visible()
        expect(page.get_by_text("Cannot reach the RosterFlow API")).to_be_visible()
        assert page.get_by_text("Priya Raman").count() == 0, "sample data must not be shown"

    browser.close()

fatal = [p for p in problems if not re.search(r"Failed to load resource|net::ERR_FAILED", p)]
print("\nUNEXPECTED BROWSER/SERVER PROBLEMS:", fatal if fatal else "none")
print(f"\n{sum(1 for r in results if r[1])}/{len(results)} browser steps passed")
sys.exit(0 if all(r[1] for r in results) and not fatal else 1)
