"""Explicit owner-rig fixture for the E2E suites (BUG-046: a new session starts WITHOUT routing).

The owner's test rig (README; einmessen-universal: only the test profile, never a product default): L/R full-range mains on
outputs 1/2, one shared sub on output 3, crossover 200 Hz, sub protection high-pass 22 Hz. Built with real clicks in Setup §2
(Speakers & routing): template "2.1", then the edge editor. `load_owner_rig(page)` is idempotent and returns the topology.
"""
import json

OWNER_RIG = {"outs": {"full": [0, 1], "sub": [2]}, "xoHz": 200, "subHpHz": 22}
CTX = "(await import('/src/ui/context.js'))"


def _topo(page):
    return page.evaluate(f"async () => {CTX}.store.get().session.setup.topology || null")


def _open_routing(page):
    page.evaluate("location.hash = '#/setup'")
    page.wait_for_timeout(150)
    r = page.get_by_test_id("routing")
    if not r.count() or not r.is_visible():
        page.get_by_test_id("setup-channels").locator(".setup-toggle").click()
    page.get_by_test_id("routing").wait_for(state="visible", timeout=10000)


def is_owner_rig(t):
    if not t:
        return False
    full = sorted(d["out"] for d in t["drivers"] if d["way"] == "full")
    sub = [d for d in t["drivers"] if d["way"] == "sub"]
    if full != OWNER_RIG["outs"]["full"] or [d["out"] for d in sub] != OWNER_RIG["outs"]["sub"]:
        return False
    e = {x["id"]: x for x in t["edges"]}
    s = sub[0]
    return e.get(s["band"]["high"], {}).get("fcHz") == OWNER_RIG["xoHz"] and e.get(s["band"]["low"], {}).get("fcHz") == OWNER_RIG["subHpHz"]


def _set_edge(page, chip_testid, hz):
    _open_routing(page)                                                  # §2 may collapse once the routing is valid
    page.get_by_test_id(chip_testid).click()
    fc = page.get_by_test_id("edge-fc"); fc.wait_for(state="visible", timeout=5000)
    fc.fill(str(hz)); fc.press("Tab"); page.wait_for_timeout(250)
    close = page.locator(".edge-editor").get_by_role("button", name="Close")
    if close.count():
        close.first.click()


def load_owner_rig(page):
    """Set up the owner rig in the open session through the UI (template 2.1 + XO 200 Hz + sub HP 22 Hz)."""
    _open_routing(page)
    t = _topo(page)
    if is_owner_rig(t):
        return t
    page.get_by_test_id("routing-template").select_option("2.1")
    if page.get_by_test_id("routing-template-replace").count() and page.get_by_test_id("routing-template-replace").is_visible():
        page.get_by_test_id("routing-template-replace").click()
    page.wait_for_timeout(400)
    t = _topo(page)
    if not t:
        raise RuntimeError("owner rig: template 2.1 produced no topology")
    sub = next(d for d in t["drivers"] if d["way"] == "sub")
    # outputs: mains on 1/2, sub on 3 (the template's default; assigned explicitly if not)
    for d in t["drivers"]:
        want = {"sub": 2}.get(d["way"]) if d["way"] == "sub" else None
        if d["way"] == "full":
            want = 0 if ("L" in d["name"].split()[-1] or d["name"].endswith("L")) else 1
        if want is not None and d["out"] != want:
            _open_routing(page)
            page.get_by_test_id(f"out-{d['name']}").select_option(str(want)); page.wait_for_timeout(200)
    _set_edge(page, f"edge-{sub['name']}-high", OWNER_RIG["xoHz"])
    _set_edge(page, f"edge-{sub['name']}-low", OWNER_RIG["subHpHz"])
    t = _topo(page)
    if not is_owner_rig(t):
        raise RuntimeError("owner rig not reached: " + json.dumps({"drivers": [(d["name"], d["way"], d["out"]) for d in t["drivers"]], "edges": [(e["kind"], e["fcHz"]) for e in t["edges"]]}))
    return t


def create_session(page, name=None):
    """Create a new session with a DISTINCT name (team-lead 2026-12-23: worker-ui's sim session collided with a QE one by
    the default "Venue <date>" name). Default: "QE e2e <script> <HH:MM:SS>"."""
    import datetime, os, sys
    if name is None:
        script = os.path.splitext(os.path.basename(sys.argv[0] or "e2e"))[0]
        name = f"QE e2e {script} {datetime.datetime.now():%H:%M:%S}"
    field = page.get_by_test_id("new-session-name")
    field.wait_for(state="visible", timeout=15000)
    field.fill(name)
    page.get_by_test_id("create-session").click()
    return name
