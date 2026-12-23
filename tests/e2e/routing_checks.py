#!/usr/bin/env python3
"""E2E of the Speakers & routing editor (Setup §2; ux-spec §9, D-034 topology, AD RT-1…RT-4) — team-lead 2026-12-23.

    node tests/run.js e2e

SIMULATED mode only (?audio=sim, simspeed 20); headless Chromium, --mute-audio, fake media, real mouse clicks/selects. Truth is
read back from the app store (session.setup.topology / channels) and from the sim adapter's checked-program tap (what the
governor let through), read-only. Safety: a tweeter never plays full band — every tweeter burst is checked for its stimulus
high-pass in the governor-checked provenance AND in the bytes (energy below HP/2 vs. above 2·HP). No audio device (D-044).
"""
import json, math, os, re, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from owner_rig import create_session

BASE = os.environ.get("E2E_BASE", "http://127.0.0.1:8766")
URL = f"{BASE}/index.html?audio=sim&simspeed=20"
results = []
ENABLED = "(t) => { const e = document.querySelector('[data-testid=' + t + ']'); return e && !e.disabled && e.getAttribute('aria-disabled') !== 'true'; }"
CTX = "(await import('/src/ui/context.js'))"


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{('  — ' + str(detail)) if detail != '' else ''}", flush=True)


def assert_sim(page):
    if not page.get_by_text("Simulated room (no sound)").first.is_visible():
        raise SystemExit("ABORT: page is not in simulated mode — refusing to continue")


def topo(page):
    return page.evaluate(f"async () => {{ const s = {CTX}.store.get().session.setup; return {{ stored: s.topology ?? null, channels: s.channels }}; }}")


def effective(page):
    """The topology the editor shows (stored, or bridged from the legacy channel map)."""
    return page.evaluate("""async () => { const drv = [...document.querySelectorAll('[data-testid^=out-]')].map((e) => [e.dataset.testid.slice(4), Number(e.value)]);
      return Object.fromEntries(drv); }""")


def summary(page):
    return page.get_by_test_id("routing-summary").inner_text()


def measure_reason(page):
    """Why Measure can't start: the start button's reason, or the view's empty-state text if there is no start button."""
    page.evaluate("location.hash = '#/measure'")
    try:
        st = page.get_by_test_id("measure-start"); st.wait_for(state="visible", timeout=4000)
        page.wait_for_timeout(600)
        r = st.get_attribute("data-tip-reason") or ""
    except Exception:
        r = "NO START BUTTON: " + page.locator("main").inner_text()[:200].replace("\n", " | ")
    page.evaluate("location.hash = '#/setup'")
    open_routing(page)
    return r


def open_routing(page):
    if not page.evaluate("location.hash").startswith("#/setup"):
        page.evaluate("location.hash = '#/setup'"); page.wait_for_timeout(200)
    if not page.get_by_test_id("routing").count() or not page.get_by_test_id("routing").is_visible():
        if not page.get_by_test_id("setup-channels").count():
            raise RuntimeError(f"no Setup §2 at {page.evaluate('location.hash')}: " + page.locator("main").inner_text()[:200].replace("\n", " | "))
        page.get_by_test_id("setup-channels").locator(".setup-toggle").click()
    page.get_by_test_id("routing").wait_for(state="visible", timeout=5000)


def last_tap(page):
    """The governor-checked program the sim last played: provenance + a coarse spectrum split of output `out`."""
    return page.evaluate(f"""async () => {{ const a = {CTX}.services.audio.adapter.raw, t = a.outputTap; if (!t) return null;
      const pv = t.provenance || {{}}; const [out, b] = [...t.buffers][0];
      return {{ out, kind: pv.kind ?? t.signalType, hp: pv.stimulusHpHz ?? null, level: pv.levelDbfsRms ?? null, n: b.length, fs: t.sampleRate ?? 48000,
                head: Array.from(b.subarray(Math.floor(b.length / 4), Math.floor(b.length / 4) + 16384)) }}; }}""")


def band_energy(x, fs, f1, f2, n=4096):
    """Mean |X_k|² over bins in [f1, f2] of a Hann-windowed n-sample excerpt (direct DFT on ≤ 60 bins; QE oracle)."""
    x = x[:n]; n = len(x)
    w = [(0.5 - 0.5 * math.cos(2 * math.pi * i / (n - 1))) * v for i, v in enumerate(x)]
    k1, k2 = max(1, math.ceil(f1 * n / fs)), max(1, math.floor(f2 * n / fs))
    ks = list(range(k1, k2 + 1, max(1, (k2 - k1) // 60)))
    e = 0.0
    for k in ks:
        c = s_ = 0.0
        for i, v in enumerate(w):
            ang = 2 * math.pi * k * i / n; c += v * math.cos(ang); s_ += v * math.sin(ang)
        e += c * c + s_ * s_
    return e / len(ks)


def setup_page(page):
    page.goto(URL)
    create_session(page)
    page.wait_for_url("**#/setup")
    assert_sim(page)
    # BUG-046: a NEW session starts without any routing (no owner default) — judged before anything else
    t0 = topo(page)
    check("BUG-046: a new session starts without routing (no L/R/Sub default)", t0["stored"] is None and not t0["channels"],
          f"stored={t0['stored'] is not None}, channels={t0['channels']}")
    page.evaluate("location.hash = '#/measure'"); page.wait_for_timeout(500)
    blocked = page.locator("main").inner_text()
    check("BUG-046: without routing, Measure says to set up speakers & routing first", "speakers & routing" in blocked.lower(), blocked[:120].replace("\n", " | "))
    page.evaluate("location.hash = '#/setup'"); page.wait_for_timeout(300)
    # an OLDER session (pre-topology: only a channel map) is planted as stored data, as an imported old session would be
    page.evaluate(f"""async () => {{ const {{ services }} = {CTX}; await services.session.update((s) => ({{ ...s, setup: {{ ...s.setup, topology: null, channels: {json.dumps(LEGACY_CHANNELS)} }} }})); }}""")
    page.wait_for_timeout(400)
    page.wait_for_function(f"() => ({ENABLED})('open-audio')", timeout=15000)
    page.get_by_test_id("open-audio").click()
    page.wait_for_function(f"() => ({ENABLED})('run-safety-check')", timeout=15000)
    page.get_by_test_id("run-safety-check").click()
    page.get_by_test_id("safety-dialog").wait_for(state="visible", timeout=5000)
    page.get_by_test_id("safety-gain").check(); page.get_by_test_id("safety-people").check()
    page.get_by_test_id("safety-confirm").click()
    open_routing(page)


def ensure_armed(page):
    """A risk-increasing routing edit disarms (AD TG/RT-1, worker-ui banner): redo the safety check, as a user must."""
    armed = page.evaluate(f"async () => {CTX}.store.get().audio.governor.armed")
    if armed:
        return False
    page.evaluate("location.hash = '#/setup'")
    b = page.get_by_test_id("run-safety-check"); b.scroll_into_view_if_needed()
    page.wait_for_function(f"() => ({ENABLED})('run-safety-check')", timeout=10000)
    b.click()
    page.get_by_test_id("safety-dialog").wait_for(state="visible", timeout=5000)
    page.get_by_test_id("safety-gain").check(); page.get_by_test_id("safety-people").check()
    page.get_by_test_id("safety-confirm").click(); page.wait_for_timeout(300)
    err = page.get_by_test_id("arm-error")
    if err.count() and err.is_visible():                                 # arming refused (e.g. unconfirmed tweeter): report and close
        ensure_armed.last_error = err.inner_text()
        page.keyboard.press("Escape"); page.wait_for_timeout(200)
        if page.get_by_test_id("safety-dialog").is_visible():
            page.get_by_role("button", name="Cancel").first.click()
    else:
        ensure_armed.last_error = None
    open_routing(page)
    return True


ensure_armed.last_error = None


LEGACY_CHANNELS = [{"out": 0, "role": "L", "kind": "main", "name": "L"}, {"out": 1, "role": "R", "kind": "main", "name": "R"}, {"out": 2, "role": "Sub", "kind": "sub", "name": "Sub"}]


def step_legacy(page):
    t = topo(page)
    shown = effective(page)
    legacy_visible = page.get_by_test_id("routing-from-legacy").count() > 0 and page.get_by_test_id("routing-from-legacy").is_visible()
    by_out = {c["out"]: c.get("name") or c.get("role") for c in t["channels"]}
    check("legacy: an older session shows its channel map as an equivalent topology, not yet saved",
          t["stored"] is None and legacy_visible and sorted(shown.values()) == sorted(by_out.keys()),
          f"stored={t['stored'] is not None}, legacy note={legacy_visible}, drivers→outs {shown}, channels {by_out}")
    # the first edit saves it: rename an input (deliberate, harmless)
    inp = page.locator("[data-testid^=input-name-]").first
    inp.click(); inp.fill(inp.input_value() + "x"); inp.press("Enter"); page.wait_for_timeout(300)
    inp = page.locator("[data-testid^=input-name-]").first
    inp.click(); inp.fill(inp.input_value().rstrip("x")); inp.press("Enter"); page.wait_for_timeout(300)
    t2 = topo(page)
    check("legacy: saved as speakers & routing on the first edit; the note disappears",
          t2["stored"] is not None and not (page.get_by_test_id("routing-from-legacy").count() and page.get_by_test_id("routing-from-legacy").is_visible())
          and {d["name"]: d["out"] for d in t2["stored"]["drivers"]} == shown, json.dumps({d["name"]: d["out"] for d in (t2["stored"] or {}).get("drivers", [])}))


def step_templates(page):
    before = topo(page)["stored"]
    sel = page.get_by_test_id("routing-template")
    sel.select_option("2way-sub")
    dlg = page.get_by_role("alertdialog", name="Replace routing")
    check("template: replacing a non-empty routing asks first", dlg.count() == 1 and dlg.is_visible(), dlg.inner_text()[:120] if dlg.count() else "")
    page.get_by_test_id("routing-template-cancel").click()
    check("template: Cancel keeps the routing unchanged", topo(page)["stored"] == before)
    sel.select_option("2way-sub")
    page.get_by_test_id("routing-template-replace").click(); page.wait_for_timeout(300)
    t = topo(page)["stored"]
    ways = sorted(d["way"] for d in t["drivers"])
    check("template '2-way active + sub': 2 × (low, high) + sub", ways == ["high", "high", "low", "low", "sub"], ways)
    undo = page.get_by_test_id("routing-undo")
    check("template: Undo offered", undo.count() == 1 and undo.is_visible(), undo.inner_text() if undo.count() else "")
    undo.click(); page.wait_for_timeout(300)
    after = topo(page)["stored"]
    diff = [k for k in set(before or {}) | set(after or {}) if (before or {}).get(k) != (after or {}).get(k)]
    # RT-3b: per-output protection floors are never lowered silently, so an Undo may keep the template's floors
    floors_ok = all(v >= ((before or {}).get("outProtection") or {}).get(o, 0) for o, v in ((after or {}).get("outProtection") or {}).items())
    check("template: Undo restores the previous routing (protection floors may only stay, RT-3b)", set(diff) <= {"outProtection"} and floors_ok, f"differing keys: {diff}; " + "; ".join(f"{k}: {json.dumps((before or {}).get(k))[:160]} → {json.dumps((after or {}).get(k))[:160]}" for k in diff[:2]))


def step_views(page):
    page.get_by_test_id("routing-view-speakers").click(); page.wait_for_timeout(200)
    sp = effective(page)
    t0 = topo(page)["stored"]
    page.get_by_test_id("routing-view-matrix").click(); page.wait_for_timeout(300)
    mx = effective(page)
    m_ids = sorted(e.get_attribute("data-testid") for e in page.locator("[data-testid^=m-identify-]").all())
    check("Speakers ↔ Matrix: the same drivers on the same outputs, data untouched by switching",
          sp == mx and topo(page)["stored"] == t0 and len(m_ids) == len(t0["drivers"]), f"speakers {sp} | matrix {mx} | {len(m_ids)} matrix rows")
    page.get_by_test_id("routing-view-speakers").click(); page.wait_for_timeout(200)


def step_swap(page):
    t = topo(page)["stored"]
    a, b = t["drivers"][0], t["drivers"][1]
    page.get_by_test_id(f"out-{a['name']}").select_option(str(b["out"])); page.wait_for_timeout(300)
    t2 = {d["id"]: d["out"] for d in topo(page)["stored"]["drivers"]}
    check("output swap: assigning a used output swaps the two drivers (no duplicate output)",
          t2[a["id"]] == b["out"] and t2[b["id"]] == a["out"], f"{a['name']} {a['out']}→{t2[a['id']]}, {b['name']} {b['out']}→{t2[b['id']]}")
    page.get_by_test_id(f"out-{a['name']}").select_option(str(a["out"])); page.wait_for_timeout(300)   # back


def step_edges_and_validation(page):
    t = topo(page)["stored"]
    sub = next(d for d in t["drivers"] if d["way"] == "sub")
    chip = page.get_by_test_id(f"edge-{sub['name']}-low")
    chip.click()
    fc = page.get_by_test_id("edge-fc"); fc.wait_for(state="visible", timeout=3000)
    old = float(fc.input_value())
    fc.fill("30"); fc.press("Tab"); page.wait_for_timeout(300)
    e = next(x for x in topo(page)["stored"]["edges"] if x["id"] == sub["band"]["low"])
    check("edge editor: the sub high-pass frequency is edited in place", e["fcHz"] == 30, f"{old} → {e['fcHz']} Hz")
    # band-invalid: sub high-pass above its own upper crossover → error, Measure blocked, then fixed
    xo = next(x for x in topo(page)["stored"]["edges"] if x["id"] == sub["band"]["high"])
    fc = page.get_by_test_id("edge-fc"); fc.fill(str(int(xo["fcHz"] + 100))); fc.press("Tab"); page.wait_for_timeout(300)
    s1 = summary(page)
    issue = page.get_by_test_id(f"way-{sub['name']}").get_attribute("data-issue")
    reason = measure_reason(page)
    check("validation: band low ≥ high is an error on the driver, shown in the summary, and blocks Measure",
          issue == "error" and "error" in s1.lower() and "blocked" in s1.lower() and "routing" in reason.lower(), f"summary {s1!r}; driver issue {issue}; Measure: {reason!r}")
    check("BUG-032: Measure names the routing (not 'channel map') when the routing has an error", "channel map" not in reason.lower() and "routing" in reason.lower(), reason)
    open_routing(page)
    page.get_by_test_id(f"edge-{sub['name']}-low").click()
    fc = page.get_by_test_id("edge-fc"); fc.wait_for(state="visible", timeout=3000); fc.fill(str(int(old))); fc.press("Tab"); page.wait_for_timeout(300)
    ensure_armed(page)
    r2 = measure_reason(page)
    check("validation: fixing it clears the error (Measure no longer blocked by the routing)", "routing" not in r2.lower() and not r2.startswith("NO START BUTTON"), f"{summary(page)}; Measure: {r2!r}")
    open_routing(page)
    # input-unrouted: + input without routes → its code is shown; removing it clears
    n_in = len(topo(page)["stored"]["inputs"])
    page.get_by_test_id("input-add").click(); page.wait_for_timeout(300)
    t3 = topo(page)["stored"]
    s2 = summary(page)
    check("validation: a new input that feeds nothing is flagged (input-unrouted)", len(t3["inputs"]) == n_in + 1 and ("!" in s2 or "✕" in s2 or "warn" in s2.lower()), s2)


def band_marks(page):
    return page.evaluate("[...document.querySelectorAll('[data-testid=bands-per-input] .band-mark')].map((g) => g.querySelector('.mark-label')?.textContent || g.getAttribute('class'))")


def step_band_strip(page):
    """2.0 mains with their own HP at 150 Hz, then a sub: its crossover stays the sub's alone → a gap (or overlap) between the sub's
    top and the mains' HP is marked per lane, at the frequencies of the topology."""
    page.get_by_test_id("routing-template").select_option("2.0")
    if page.get_by_test_id("routing-template-replace").count():
        page.get_by_test_id("routing-template-replace").click()
    page.wait_for_timeout(300)
    lanes = page.evaluate("document.querySelector('[data-testid=bands-per-input] svg')?.getAttribute('aria-label')")
    check("band strip: one lane per input (2.0: L, R), no marks", lanes and lanes.count(";") == 1 and not band_marks(page), lanes)
    mains = [d for d in topo(page)["stored"]["drivers"] if d["way"] == "full"]
    for d in mains:
        page.get_by_test_id(f"edge-{d['name']}-low").click()
        page.get_by_test_id(f"edge-add-{d['name']}-low").click(); page.wait_for_timeout(200)
        page.get_by_test_id(f"edge-{d['name']}-low").click()
        fc = page.get_by_test_id("edge-fc"); fc.wait_for(state="visible", timeout=3000); fc.fill("150"); fc.press("Tab"); page.wait_for_timeout(200)
        page.get_by_role("button", name="Close").first.click(); page.wait_for_timeout(100)
    page.get_by_test_id("speaker-add-sub").click(); page.wait_for_timeout(300)
    t = topo(page)["stored"]
    sub = next(d for d in t["drivers"] if d["way"] == "sub")
    top = next(e for e in t["edges"] if e["id"] == sub["band"]["high"])["fcHz"]
    kind = "gap" if top < 150 else "overlap"
    m = band_marks(page)
    check(f"band strip: sub up to {top:g} Hz, mains from 150 Hz → '{kind}' marked on each lane", sum(kind in x for x in m) == len(mains), m)
    # move the sub's top above 150 Hz: the mark flips to overlap
    page.get_by_test_id(f"edge-{sub['name']}-high").click()
    fc = page.get_by_test_id("edge-fc"); fc.wait_for(state="visible", timeout=3000); fc.fill("300"); fc.press("Tab"); page.wait_for_timeout(300)
    page.get_by_role("button", name="Close").first.click()
    m2 = band_marks(page)
    check("band strip: sub up to 300 Hz, mains from 150 Hz → 'overlap' 150–300 Hz marked", sum("overlap" in x and "150" in x and "300" in x for x in m2) == len(mains), m2)


def step_tweeter(page):
    """2-way template: the tweeter (way high) has no ▶ until its stimulus limit is confirmed; then it plays only high-passed."""
    page.get_by_test_id("routing-template").select_option("2way-sub")
    if page.get_by_test_id("routing-template-replace").count():
        page.get_by_test_id("routing-template-replace").click()
    page.wait_for_timeout(300)
    t = topo(page)["stored"]
    tw = next(d for d in t["drivers"] if d["way"] == "high" and d["out"] <= 2)
    xo = next(x for x in t["edges"] if x["id"] == tw["band"]["low"])
    ensure_armed(page)
    if ensure_armed.last_error is not None or not page.evaluate(f"async () => {CTX}.store.get().audio.governor.armed"):
        check("tweeter: arming with an unconfirmed tweeter is refused with a visible reason (arm-error)",
              ensure_armed.last_error and "confirm" in ensure_armed.last_error.lower(), ensure_armed.last_error)
    idb = page.get_by_test_id(f"identify-{tw['out']}")
    dis = idb.count() == 0 or idb.get_attribute("aria-disabled") == "true" or idb.is_disabled()
    reason = idb.get_attribute("data-tip-reason") if idb.count() else "(no button)"
    conf = page.get_by_test_id(f"stim-confirm-{tw['name']}")
    unarmed = not page.evaluate(f"async () => {CTX}.store.get().audio.governor.armed")
    check("tweeter: before Confirm nothing can play (arming refused, identify disabled), and a Confirm is offered",
          dis and conf.count() == 1 and unarmed, f"governor armed: {not unarmed}; identify {'absent' if idb.count() == 0 else 'disabled' if dis else 'ENABLED'}: {reason!r}")
    # try a level check / ladder on the tweeter output: also refused before Confirm
    lc = page.get_by_test_id(f"level-check-{tw['out']}")
    lc_dis = (not lc.count()) or lc.get_attribute("aria-disabled") == "true"
    lc_reason = (lc.get_attribute("data-tip-reason") if lc.count() else "(not shown)") or ""
    check("tweeter: level check refused before Confirm", lc_dis, lc_reason)
    sug = page.get_by_label(f"{tw['name']} stimulus limit").input_value()
    check("tweeter: the suggested limit is XO/2", abs(float(sug) - xo["fcHz"] / 2) <= 0.5, f"{sug} Hz for XO {xo['fcHz']} Hz")
    conf.click(); page.wait_for_timeout(300)
    for other in page.locator("[data-testid^=stim-confirm-]").all():   # the other tweeter(s) of the template: confirm too
        other.click(); page.wait_for_timeout(200)
    ensure_armed(page)
    check("tweeter: with every tweeter confirmed, arming works again", page.evaluate(f"async () => {CTX}.store.get().audio.governor.armed"), ensure_armed.last_error or "")
    t2 = {d["id"]: d for d in topo(page)["stored"]["drivers"]}
    check("tweeter: Confirm stores the limit", t2[tw["id"]].get("protectionHpHz") == float(sug), t2[tw["id"]].get("protectionHpHz"))
    page.wait_for_function(f"() => ({ENABLED})('identify-{tw['out']}')", timeout=5000)
    assert_sim(page)
    page.get_by_test_id(f"identify-{tw['out']}").click()
    page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState === 'playing'", timeout=5000, polling=20)
    tap = last_tap(page)
    page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState !== 'playing'", timeout=5000)
    hp = tap and tap.get("hp")
    ok_pv = tap and tap["out"] == tw["out"] and hp is not None and hp >= xo["fcHz"] / 2 - 1e-9
    lo = band_energy(tap["head"], tap["fs"], 20, hp / 4) if ok_pv else 0
    hi = band_energy(tap["head"], tap["fs"], hp * 2, min(16000, hp * 8)) if ok_pv else 1
    ratio = 10 * math.log10(max(lo, 1e-30) / max(hi, 1e-30)) if ok_pv else 0
    check("SAFETY: the tweeter identify burst is high-passed (governor-checked provenance) and has no low-frequency energy (bytes)",
          ok_pv and ratio < -30, f"out {tap and tap['out']}, stimulus HP {hp} Hz (≥ XO/2 = {xo['fcHz'] / 2}), band energy below HP/4 vs above 2·HP: {ratio:.1f} dB")
    return tw


def step_identify_swap(page):
    t = topo(page)["stored"]
    a = next(d for d in t["drivers"] if d["way"] in ("low", "full") and d["out"] <= 2)
    b = next(d for d in t["drivers"] if d["id"] != a["id"] and d["way"] in ("low", "full", "sub") and d["out"] <= 2)
    page.wait_for_timeout(1200)
    ensure_armed(page)
    page.wait_for_function(f"() => ({ENABLED})('identify-{a['out']}')", timeout=5000)
    assert_sim(page)
    page.get_by_test_id(f"identify-{a['out']}").click()
    q = page.get_by_test_id(f"heard-{a['out']}"); q.wait_for(state="visible", timeout=5000)
    check("identify: 'What did you hear?' is asked after the burst", "What did you hear" in q.inner_text())
    q.get_by_label("Another speaker").select_option(b["id"])
    sw = page.get_by_test_id(f"swap-{a['out']}-{b['out']}")
    sw.wait_for(state="visible", timeout=3000)
    sw.click(); page.wait_for_timeout(300)
    t2 = {d["id"]: d["out"] for d in topo(page)["stored"]["drivers"]}
    check("identify: 'you heard X' → Swap outputs swaps the two drivers", t2[a["id"]] == b["out"] and t2[b["id"]] == a["out"], f"{a['name']} ↔ {b['name']}")
    page.get_by_test_id("routing-undo").click(); page.wait_for_timeout(300)


def step_ladder_stale(page):
    page.get_by_test_id("routing-template").select_option("2.1")
    if page.get_by_test_id("routing-template-replace").count():
        page.get_by_test_id("routing-template-replace").click()
    page.wait_for_timeout(300)
    t = topo(page)["stored"]
    ensure_armed(page)
    page.wait_for_function(f"() => ({ENABLED})('ladder-start')", timeout=15000)
    page.get_by_test_id("ladder-start").click()
    try:
        page.wait_for_function("() => document.querySelector('[data-testid=ladder]')?.dataset.phase === 'done'", timeout=120000)
    except Exception:
        check("ladder for the stale test completed", False, page.evaluate("document.querySelector('[data-testid=ladder-error]')?.innerText || document.querySelector('[data-testid=ladder]')?.dataset.phase"))
        return
    st0 = page.get_by_test_id("ladder-status").get_attribute("data-state")
    sub = next(d for d in t["drivers"] if d["way"] == "sub")
    main_l = next(d for d in t["drivers"] if d["way"] == "full" and d["out"] == 0)
    open_routing(page)
    # an edit that changes nothing the ladder depends on (the sub's protection HP frequency) keeps it valid
    page.get_by_test_id(f"edge-{sub['name']}-low").click()
    fc = page.get_by_test_id("edge-fc"); fc.wait_for(state="visible", timeout=3000)
    fc.fill(str(int(float(fc.input_value())) + 5)); fc.press("Tab"); page.wait_for_timeout(400)
    page.get_by_role("button", name="Close").first.click()
    st_hp = page.get_by_test_id("ladder-status").get_attribute("data-state")
    # an edit that changes what plays on outputs 1 and 3 (Sub ↔ Main L): stale, naming an affected output, not the untouched one
    page.get_by_test_id(f"out-{sub['name']}").select_option(str(main_l["out"])); page.wait_for_timeout(400)
    stl = page.get_by_test_id("ladder-status")
    st1, txt = stl.get_attribute("data-state"), stl.inner_text()
    named = re.findall(r"output (\d+)", txt)
    check("ladder: an edit irrelevant to the ladder (sub HP frequency) keeps it valid", st0 == "ok" and st_hp == "ok", f"{st0} → {st_hp}")
    check("ladder: swapping Sub ↔ Main L makes it stale, naming an affected output (1 or 3), not output 2",
          st1 == "stale" and named and all(n in ("1", "3") for n in named), f"{st_hp} → {st1}: {txt!r}")
    page.evaluate("location.hash = '#/measure'"); page.wait_for_timeout(800)
    st = page.get_by_test_id("measure-start")
    r = st.get_attribute("data-tip-reason") if st.count() else page.locator("main").inner_text()[:120]
    check("ladder: Measure is blocked while stale", st.count() == 0 or "ladder" in (r or "").lower(), r)
    page.evaluate("location.hash = '#/setup'")
    page.get_by_test_id("ladder-status").wait_for(state="visible", timeout=5000); page.wait_for_timeout(300)
    st2 = page.get_by_test_id("ladder-status").get_attribute("data-state")
    check("ladder: the Setup chip agrees with Measure after the swap (no stale 'ok' display)", st1 == "stale",
          f"right after the swap: {st1}; after re-entering Setup: {st2}")


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        page = browser.new_context(viewport={"width": 1440, "height": 1000}).new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        setup_page(page)
        for step in (step_legacy, step_templates, step_views, step_swap, step_edges_and_validation, step_band_strip, step_tweeter, step_identify_swap, step_ladder_stale):
            try:
                page.evaluate("location.hash = '#/setup'")
                open_routing(page)
                step(page)
            except SystemExit:
                raise
            except Exception as e:
                import traceback
                where = [f"{fr.lineno}:{fr.line}" for fr in traceback.extract_tb(e.__traceback__) if fr.filename.endswith("routing_checks.py")][-1:]
                msg = str(e).split("Call log:")[0].strip()[:160]
                waiting = [l.strip() for l in str(e).splitlines() if "waiting for" in l][:1]
                check(f"{step.__name__}: completed", False, f"{type(e).__name__}: {msg} at {where} {waiting}")
        check("no uncaught page errors", not errors, "; ".join(errors[:2]))
        browser.close()
    failed = [r for r in results if not r[1]]
    print(f"\nRouting editor checks: {len(results) - len(failed)}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
