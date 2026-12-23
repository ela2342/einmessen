#!/usr/bin/env python3
"""E2E of Measure → Verify in SIMULATED mode (US-012, ux-spec §10.3.5, architecture §13.5, D-046) — team-lead 2026-12-23.

    node tests/run.js e2e

Legacy session → ladder → 3 positions → design → Verify P1 on the sim. Checks (texts from ux-spec §10.3.5, not the current
strings): the checklist line "Filters loaded: {variant} in your playback system"; the feed map "Feed L → out n, R → out m";
the take card "Verified vs predicted ±x dB …"; the implausible path stops after the −50 dBFS first step and clears the
"Filters loaded" tick; verify takes never appear among the design takes; with a live adapter the D-046 text is shown and the
start is disabled (render check: the adapter kind is set in the UI store of a sim page — no real adapter is ever created,
D-044). Headless Chromium, --mute-audio, real clicks. No device.
"""
import os, re, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from owner_rig import load_owner_rig

BASE = os.environ.get("E2E_BASE", "http://127.0.0.1:8766")
URL = f"{BASE}/index.html?audio=sim&simspeed=50"
results = []
ENABLED = "(t) => { const e = document.querySelector('[data-testid=' + t + ']'); return e && !e.disabled && e.getAttribute('aria-disabled') !== 'true'; }"
CTX = "(await import('/src/ui/context.js'))"


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{('  — ' + str(detail)) if detail != '' else ''}", flush=True)


def assert_sim(page):
    if not page.get_by_text("Simulated room (no sound)").first.is_visible():
        raise SystemExit("ABORT: page is not in simulated mode — refusing to continue")


LEGACY_CHANNELS = [{"out": 0, "role": "L", "kind": "main", "name": "L"}, {"out": 1, "role": "R", "kind": "main", "name": "R"}, {"out": 2, "role": "Sub", "kind": "sub", "name": "Sub"}]


def prepare(page, legacy=False):
    """Session (owner rig via the UI, or legacy = an older session with only a channel map, planted as stored data), safety,
    ladder, 3 kept positions, design (uncalibrated) — the main flow, briefly."""
    page.goto(URL)
    page.get_by_test_id("create-session").click(); page.wait_for_url("**#/setup"); assert_sim(page)
    if legacy:
        import json as _json
        page.evaluate(f"""async () => {{ const {{ services }} = {CTX}; await services.session.update((s) => ({{ ...s, setup: {{ ...s.setup, topology: null, channels: {_json.dumps(LEGACY_CHANNELS)} }} }})); }}""")
        page.wait_for_timeout(400)
    else:
        load_owner_rig(page)                                       # BUG-046: new sessions start without routing
    page.wait_for_function(f"() => ({ENABLED})('open-audio')", timeout=15000); page.get_by_test_id("open-audio").click()
    page.wait_for_function(f"() => ({ENABLED})('run-safety-check')", timeout=15000); page.get_by_test_id("run-safety-check").click()
    page.get_by_test_id("safety-dialog").wait_for(state="visible", timeout=5000)
    page.get_by_test_id("safety-gain").check(); page.get_by_test_id("safety-people").check(); page.get_by_test_id("safety-confirm").click()
    page.wait_for_function(f"() => ({ENABLED})('ladder-start')", timeout=15000); page.get_by_test_id("ladder-start").click()
    page.wait_for_function("() => document.querySelector('[data-testid=ladder]')?.dataset.phase === 'done'", timeout=60000)
    page.evaluate("location.hash = '#/measure'")
    page.get_by_role("listbox", name="Positions").get_by_role("option").first.click()
    for _ in range(3):
        page.wait_for_function(f"() => ({ENABLED})('measure-start')", timeout=15000)
        page.wait_for_timeout(1100); assert_sim(page)
        page.get_by_test_id("measure-start").click()
        page.wait_for_function("() => document.querySelector('[data-testid=run-panel]')?.dataset.phase === 'review'", timeout=120000)
        page.get_by_test_id("keep").click()
        page.wait_for_function("() => document.querySelector('[data-testid=run-panel]')?.dataset.phase === 'idle'", timeout=10000)
    page.evaluate("location.hash = '#/design'")
    try:
        page.get_by_test_id("allow-uncalibrated").wait_for(state="visible", timeout=15000); page.get_by_test_id("allow-uncalibrated").click()
    except Exception:
        pass
    page.wait_for_function("() => /Taps/.test(document.body.innerText) && !/computing|Loading the DSP/i.test(document.body.innerText)", timeout=120000)


def design_takes(page):
    return page.evaluate(f"async () => {{ const ms = await {CTX}.services.db.measurements.list(); return ms.map((m) => [m.id, m.kind ?? m.plan?.kind ?? null, m.positionId]); }}")


def open_verify(page):
    page.evaluate("location.hash = '#/measure'")
    try:
        page.get_by_test_id("mode-verify").wait_for(state="visible", timeout=10000)
    except Exception:
        raise SystemExit("ABORT: no Measure|Verify switch: " + page.locator("main").inner_text()[:300].replace("\n", " | "))
    page.get_by_test_id("mode-verify").click()
    page.get_by_test_id("verify-view").wait_for(state="visible", timeout=10000)
    p1 = page.get_by_role("listbox", name="Positions").get_by_role("option").first
    if p1.count():
        p1.click()


def ensure_armed(page, back_to_verify=True):
    """setFeedMap disarms (engine: a changed feed map → disarm): redo the safety check as a user must; True if it was needed."""
    if page.evaluate(f"async () => {CTX}.store.get().audio.governor.armed"):
        return False
    h = page.evaluate("location.hash")
    page.evaluate("location.hash = '#/setup'")
    b = page.get_by_test_id("run-safety-check"); b.scroll_into_view_if_needed()
    page.wait_for_function(f"() => ({ENABLED})('run-safety-check')", timeout=10000); b.click()
    dlg = page.get_by_test_id("safety-dialog"); dlg.wait_for(state="visible", timeout=5000)
    boxes = dlg.locator("input[type=checkbox]").all()
    ensure_armed.labels = [b.evaluate("(e) => e.closest('label')?.innerText || e.getAttribute('aria-label') || e.dataset.testid") for b in boxes]
    for b in boxes: b.check()
    page.get_by_test_id("safety-confirm").click()
    page.wait_for_timeout(300)
    page.evaluate(f"location.hash = '{h}'")
    if back_to_verify:
        page.get_by_test_id("verify-view").wait_for(state="visible", timeout=10000)
    return True


def run_verify(page, timeout=120000):
    rearmed = ensure_armed(page)
    if rearmed:
        print(f"note: the feed-map change disarmed; safety check repeated (boxes: {ensure_armed.labels})", flush=True)
    try:
        page.wait_for_function(f"() => ({ENABLED})('verify-start')", timeout=15000)
    except Exception:
        raise SystemExit("ABORT: verify-start stays disabled: " + (page.get_by_test_id("verify-start").get_attribute("data-tip-reason") or "?"))
    page.wait_for_timeout(1100); assert_sim(page)
    played = page.evaluate(f"""async () => {{ const a = {CTX}.services.audio.adapter.raw; window.__vp = [];
      if (!a.__qeWrapped) {{ const orig = a.play.bind(a); a.play = (p, o) => {{ const pb = orig(p, o); window.__vp.push({{ level: p.provenance?.levelDbfsRms ?? null, hp: p.provenance?.stimulusHpHz ?? null, kind: p.provenance?.kind, vin: p.provenance?.verifyInputId ?? null, plan: p.provenance?.plan?.kind ?? null }}); return pb; }}; a.__qeWrapped = true; }} return true; }}""")
    page.get_by_test_id("verify-start").click()
    page.wait_for_function("() => !document.querySelector('[data-testid=verify-phase]')", timeout=timeout, polling=200)
    page.wait_for_timeout(500)
    return page.evaluate("window.__vp")


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        page = browser.new_context(viewport={"width": 1440, "height": 1000}).new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        prepare(page)
        takes0 = design_takes(page)
        open_verify(page)
        view = page.get_by_test_id("verify-view")
        variant = page.get_by_test_id("verify-variant")
        opts = [o for o in variant.locator("option").all_inner_texts() if o != "choose…"]
        check("verify: the designed variants are offered", len(opts) >= 1, opts)
        variant.select_option(index=1)
        vname = variant.locator("option:checked").inner_text()
        box = page.get_by_test_id("verify-filters-loaded")
        line = view.inner_text()
        check("verify: checklist line 'Filters loaded: {variant} in your playback system' (ux-spec §10.3.5)",
              re.search(rf"Filters loaded: {re.escape(vname)} in your playback system", line) is not None, vname)
        st = page.get_by_test_id("verify-start")
        r0 = st.get_attribute("data-tip-reason") or ""
        check("verify: start disabled until 'Filters loaded' is ticked and the feed is set", st.get_attribute("aria-disabled") == "true", r0)
        box.check()
        # feed map: L → out 1, R → out 2 (ux-spec: "Feed L → out {n}, R → out {m}")
        feeds = page.locator("[data-testid^=verify-feed-]").all()
        names = [f.get_attribute("data-testid")[len("verify-feed-"):] for f in feeds]
        for i, f in enumerate(feeds):
            f.select_option(str(i))
        fm = page.get_by_role("group", name="Feed map").inner_text()
        check("verify: feed map 'Feed L → out n, R → out m'", "Feed" in fm and all(n in fm for n in names) and "→" in fm, fm.replace("\n", " ")[:120])
        # plausible run (the sim room as designed)
        vp = run_verify(page)
        t = page.locator("[data-testid^=verify-take-]")
        txt = t.first.inner_text() if t.count() else page.get_by_test_id("verify-view").inner_text()[:300]
        m = re.search(r"Verified vs (predicted|target) ±(\d+(\.\d+)?) dB", txt)
        err = page.locator("[data-testid=verify-view] .msg").all_inner_texts()
        check("verify: the take card shows 'Verified vs predicted ±x dB' (ux-spec §10.3.5)", t.count() >= 1 and m is not None, (txt.replace("\n", " ")[:200], err[:1]))
        check("verify: the first step is −50 dBFS and every program carries its verify input", vp and vp[0]["level"] == -50 and all(x["vin"] or x["plan"] == "verify" for x in vp),
              [(x["level"], x["vin"], x["plan"]) for x in vp][:6])
        ids = page.evaluate(f"""async () => {{ const s = {CTX}.store.get().session; const ds = Object.values({CTX}.store.get().designs || {{}});
          const ms = await {CTX}.services.db.measurements.list();
          return {{ take: s.measurementIds || [], verify: s.verifyIds || [], kinds: Object.fromEntries(ms.map((m) => [m.id, m.plan?.kind ?? m.kind ?? null])),
                    designInputs: ds.flatMap((d) => d.measurementIds || d.inputs?.measurementIds || []) }}; }}""")
        overlap = set(ids["take"]) & set(ids["verify"])
        check("verify: verify takes are never design takes (separate ids, kind 'verify', not design inputs)",
              ids["verify"] and not overlap and all(ids["kinds"].get(v) == "verify" for v in ids["verify"]) and not (set(ids["designInputs"]) & set(ids["verify"]))
              and len(ids["take"]) == len(takes0), f"{len(ids['take'])} design takes, {len(ids['verify'])} verify takes, kinds {[ids['kinds'].get(v) for v in ids['verify']]}")
        # the position list counts only design takes
        # BUG-041: renaming an input keeps its id, so existing verify takes still match it
        n_rows0 = page.locator("[data-testid^=verify-take-] .status").count()
        page.evaluate("location.hash = '#/setup'")
        if not page.get_by_test_id("routing").count() or not page.get_by_test_id("routing").is_visible():
            page.get_by_test_id("setup-channels").locator(".setup-toggle").click()
        f = page.locator("[data-testid^=input-name-]").first
        old_name = f.input_value()
        f.click(); f.fill("Front"); f.press("Enter"); page.wait_for_timeout(400)
        ids_after = page.evaluate(f"async () => ({CTX}.store.get().session.setup.topology?.inputs || []).map((i) => [i.id, i.name])")
        page.evaluate("location.hash = '#/measure'"); open_verify(page)
        rows = page.locator("[data-testid^=verify-take-]").all_inner_texts()
        check("BUG-041: after renaming an input its id is unchanged and the verify takes still match (comparison shown under the new name)",
              any(n == "Front" for _, n in ids_after) and page.locator("[data-testid^=verify-take-] .status").count() == n_rows0 and any("Front" in r and "Verified vs" in r for r in rows),
              f"{old_name} → Front; inputs {ids_after}; cards {[r.replace(chr(10), ' ')[:70] for r in rows][:2]}")
        # US-012: a design change after the verify marks the take "↻ verified against an older design" (the parameter is
        # changed through the design service, as an inspector edit would; the Design view recomputes the stale variant)
        page.evaluate("location.hash = '#/design'"); page.wait_for_timeout(800)
        page.evaluate(f"""async () => {{ const {{ store, services }} = {CTX}; const id = store.get().design?.selectedId || Object.keys(store.get().designs)[0];
          const t = Object.values(store.get().session.verifyResults || {{}})[0]; const vid = t ? t.designId : id;
          const cur = services.design.currentParams(vid).level?.makeupDb ?? 0; services.design.setParam(vid, 'level.makeupDb', cur - 0.5); }}""")
        try:
            page.wait_for_function("() => /Taps/.test(document.body.innerText) && !/computing|Loading the DSP/i.test(document.body.innerText)", timeout=120000)
        except Exception:
            pass
        page.wait_for_timeout(1500)
        page.evaluate("location.hash = '#/measure'"); open_verify(page)
        older = page.get_by_text("↻ verified against an older design")
        check("US-012: after a design change the take is marked '↻ verified against an older design' and keeps its variant tag",
              older.count() >= 1 and all(re.search(r"\bDJ\b", x) for x in page.locator("[data-testid^=verify-take-]").all_inner_texts()), f"{older.count()} marked")
        dpage = page.evaluate("location.hash = '#/design'"); page.wait_for_timeout(800)
        page.evaluate("location.hash = '#/measure'"); open_verify(page)
        # stop-early paths: the same session reopened in another simulated room. 'unfiltered' (worker-engine): a chain whose
        # filters are not loaded (+8 dB peaks at 3.3/5.4 kHz) → implausible; 'noisy' → inconclusive (room noise)
        for room in os.environ.get("E2E_VERIFY_ROOMS", "unfiltered,noisy").split(","):
            # implausible path: the same session reopened in a different simulated room (the sim has no playback-chain filters,
            # so "a chain without its filters" = a room the prediction doesn't describe)
            page.goto(f"{BASE}/index.html?audio=sim&simspeed=50&room={room}")
            page.get_by_test_id("continue-session").click(); page.wait_for_url("**#/**"); assert_sim(page)
            page.evaluate("location.hash = '#/setup'")
            page.wait_for_function(f"() => ({ENABLED})('open-audio')", timeout=15000); page.get_by_test_id("open-audio").click()
            page.wait_for_timeout(500)
            ensure_armed(page, back_to_verify=False)
            open_verify(page)
            variant = page.get_by_test_id("verify-variant"); variant.select_option(index=1)
            page.get_by_test_id("verify-filters-loaded").check()
            n_verify_before = page.evaluate(f"async () => ({CTX}.store.get().session.verifyIds || []).length")
            vp2 = run_verify(page)
            alerts = page.locator("[data-testid=verify-view] .msg").all_inner_texts()
            implausible = any("match the loaded filters" in a for a in alerts)
            inconclusive = any("too quiet against the room noise" in a for a in alerts)
            if implausible or inconclusive:
                what = "implausible" if implausible else "inconclusive (room noise)"
                check(f"verify ({what}, room {room}): stops after the −50 dBFS first step, nothing louder", len(vp2) == 1 and vp2[0]["level"] == -50, [(x["level"], x["hp"]) for x in vp2])
                nv = page.evaluate(f"async () => ({CTX}.store.get().session.verifyIds || []).length")
                check(f"verify ({what}, room {room}): no verify take is stored", nv == n_verify_before, f"{n_verify_before} → {nv}")
                if implausible:
                    check(f"verify (implausible, room {room}): the 'Filters loaded' tick is cleared", not page.get_by_test_id("verify-filters-loaded").is_checked())
                elif room == "unfiltered":
                    check("verify (implausible): reached in room 'unfiltered'", False, f"got inconclusive instead: {alerts[:1]}")
            else:
                check(f"verify stops early in room {room}", False, f"neither implausible nor inconclusive: {alerts[:2]}")
            if room == "unfiltered":
                check("verify (implausible): the message names the loaded variant and asks to re-tick 'Filters loaded'", implausible and any("Filters loaded" in a for a in alerts), alerts[:1])
        # D-046 render check: a live adapter (adapter kind in the UI store only; no real adapter exists in this page)
        page.evaluate(f"async () => {{ const {{ store }} = {CTX}; store.set((s) => ({{ ...s, audio: {{ ...s.audio, adapterKind: 'webaudio' }} }})); }}")
        page.wait_for_timeout(300)
        st = page.get_by_test_id("verify-start")
        reason = st.get_attribute("data-tip-reason") or ""
        check("verify (live adapter): start disabled with the D-046 text", st.get_attribute("aria-disabled") == "true" and "only with you present" in reason, reason)
        page.evaluate(f"async () => {{ const {{ store }} = {CTX}; store.set((s) => ({{ ...s, audio: {{ ...s.audio, adapterKind: 'sim' }} }})); }}")
        check("no uncaught page errors", not errors, "; ".join(errors[:2]))
        browser.close()
    failed = [r for r in results if not r[1]]
    print(f"\nVerify flow checks: {len(results) - len(failed)}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
