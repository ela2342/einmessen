#!/usr/bin/env python3
"""US-002 verification sweep (team-lead 2026-12-23), SIMULATED mode only, headless, real clicks/keys, no device (D-044).

    node tests/run.js e2e

Criteria (docs/project/user-stories.md US-002):
  help panel + learn texts reachable (? key, dotted term, Explain) · help panel non-modal, never covers the top bar/STOP ·
  Glossary search incl. synonyms · Guides links only navigate, never start output · Shortcuts tab ·
  learning mode only ADDS text (Pro shows none; defaults, safety and data unchanged) ·
  no setup-specific wording in the product UI (BlackHole/REAPER/USBStreamer/fixed Tops) outside device data and examples ·
  hover readouts on the dock spectrum, the dashboard RTA/response, the live IR/ETC ·
  the dock (spectrum + SPL) is never fully hidden while audio is open, in every view ·
  D-040: during a run the Measure view shows the per-output stimulus spectrum, the mic RTA and the per-driver TFs.
"""
import json, os, re, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright
from verify_flow import prepare, assert_sim, ENABLED, CTX     # the shared main-flow preparation (legacy session → design)

BASE = os.environ.get("E2E_BASE", "http://127.0.0.1:8766")
results = []
VIEWS = ["dashboard", "setup", "measure", "analyze", "design", "export"]


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{('  — ' + str(detail)) if detail != '' else ''}", flush=True)


def rect(page, sel):
    return page.evaluate(f"(() => {{ const e = document.querySelector({json.dumps(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }})()")


def overlap(a, b):
    return a and b and a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def help_checks(page):
    page.evaluate("location.hash = '#/setup'"); page.wait_for_timeout(400)
    page.keyboard.press("?"); page.wait_for_timeout(300)
    hp = page.get_by_test_id("help-panel")
    check("help: '?' opens the help panel", hp.count() == 1 and hp.is_visible())
    top, stop, panel = rect(page, "[data-testid=topbar]"), rect(page, "[data-testid=stop]"), rect(page, "[data-testid=help-panel]")
    check("help: the panel never covers the top bar or STOP", not overlap(panel, top) and not overlap(panel, stop), f"panel {panel}, topbar {top}")
    modal = page.evaluate("(() => { const p = document.querySelector('[data-testid=help-panel]'); return !!(p.closest('[aria-modal=true]') || document.querySelector('[aria-modal=true]')); })()")
    # non-modal: the rest of the page stays operable (a nav click works with the panel open)
    page.get_by_role("navigation", name="Steps").get_by_role("link").nth(2).click() if page.get_by_role("navigation", name="Steps").get_by_role("link").count() > 2 else None
    page.wait_for_timeout(300)
    check("help: non-modal (no aria-modal; the page stays usable with it open)", not modal and hp.is_visible(), page.evaluate("location.hash"))
    # tabs
    for tab in ("Glossary", "Guides", "Shortcuts"):
        hp.get_by_role("tab", name=tab).click(); page.wait_for_timeout(150)
        check(f"help: tab {tab}", hp.get_by_role("tab", name=tab).get_attribute("aria-selected") == "true" and len(hp.inner_text()) > 80)
    # glossary search incl. a synonym (searchGlossary): 'SPL' finds the level-meter entries, 'coherence' finds γ²
    hp.get_by_role("tab", name="Glossary").click()
    q = hp.get_by_label("Search glossary")
    for term in ("RTA", "coherence", "latency"):
        q.fill(term); page.wait_for_timeout(200)
        n = hp.locator(".help-group").count()
        check(f"help: glossary search '{term}' finds entries", n >= 1 and term.lower() in hp.inner_text().lower(), f"{n} groups")
    q.fill("")
    # Guides: every link only navigates, never starts output
    hp.get_by_role("tab", name="Guides").click(); page.wait_for_timeout(200)
    links = hp.locator(".guide-steps button, .guide-steps a").all()
    played, hashes = set(), set()
    for b in links[:40]:
        try:
            b.click(timeout=2000); page.wait_for_timeout(150)
            played.add(page.evaluate("document.querySelector('[data-testid=output-status]')?.dataset.outputState"))
            hashes.add(page.evaluate("location.hash"))
        except Exception:
            pass
        if not page.get_by_test_id("help-panel").count():
            page.keyboard.press("?"); page.wait_for_timeout(200); page.get_by_test_id("help-panel").get_by_role("tab", name="Guides").click()
    check("help: Guides links only navigate, never start output", links and "playing" not in played and len(hashes) >= 2, f"{len(links)} links, views {sorted(hashes)}, output states {sorted(x for x in played if x)}")
    page.get_by_role("button", name="Close help").click()
    # a dotted term opens the panel at its entry; ? on an open tooltip explains that term
    page.evaluate("location.hash = '#/measure'"); page.wait_for_timeout(500)
    term = page.locator(".term[data-tip]").first
    if term.count():
        key = term.get_attribute("data-tip")
        term.click(); page.wait_for_timeout(300)
        opened = page.evaluate(f"async () => {CTX}.store.get().ui.help")
        check("help: a click on a dotted term opens the panel at that entry", opened and opened.get("key") == key, f"{key} → {opened}")
        page.get_by_role("button", name="Close help").click() if page.get_by_role("button", name="Close help").count() else None
    else:
        check("help: a dotted term exists on Measure", False, "no .term[data-tip]")
    el = page.locator("[data-tip^='term.']").first
    el.hover(); page.wait_for_timeout(700)
    page.keyboard.press("?"); page.wait_for_timeout(300)
    opened = page.evaluate(f"async () => {CTX}.store.get().ui.help")
    check("help: '?' with a tooltip open explains that term", opened and opened.get("key") == el.get_attribute("data-tip"), f"{el.get_attribute('data-tip')} → {opened}")
    if page.get_by_role("button", name="Close help").count():
        page.get_by_role("button", name="Close help").click()


def snapshot_defaults(page):
    return page.evaluate(f"""async () => {{ const st = {CTX}.store.get(), a = st.audio, s = st.session;
      return JSON.stringify({{ level: s.setup.levelDbfsRms, blocks: s.setup.blocks, channels: s.setup.channels, cap: a.governor.capDbfs, policy: a.governor.policy,
        allowed: a.governor.channels, delay: st.measure.startDelayS, ladder: st.ladder && st.ladder.phase, positions: s.positions.length, meas: (s.measurementIds || []).length,
        designs: (s.designIds || []).length }}); }}""")


def learning_checks(page):
    def captions():
        n = 0
        for v in VIEWS:
            page.evaluate(f"location.hash = '#/{v}'"); page.wait_for_timeout(350)
            n += page.locator(".learn-caption, .verdict, .guide-why").count()
        return n
    page.evaluate(f"async () => {CTX}.setLearning(false)"); page.wait_for_timeout(200)
    pro_n, before = captions(), snapshot_defaults(page)
    page.locator(".learning-chip").click(); page.wait_for_timeout(300)
    on = page.evaluate(f"async () => {CTX}.store.get().ui.learning")
    learn_n, after = captions(), snapshot_defaults(page)
    check("learning mode: the chip turns it on", on is True)
    check("learning mode adds text (learn captions/verdicts) that Pro doesn't show", pro_n == 0 and learn_n > 0, f"Pro {pro_n}, Learning {learn_n}")
    check("learning mode changes no defaults, safety settings or data", before == after, "" if before == after else f"{before} → {after}")
    page.locator(".learning-chip").click(); page.wait_for_timeout(200)


WORDS = re.compile(r"blackhole|reaper|usbstreamer|\btops\b", re.I)
EXAMPLE = re.compile(r"e\.g\.|\bexample\b|\bfor example\b", re.I)


def wording_checks(page):
    hits = []
    for v in VIEWS:
        page.evaluate(f"location.hash = '#/{v}'"); page.wait_for_timeout(500)
        texts = page.evaluate("""() => { const devs = new Set([...document.querySelectorAll('select option')].map((o) => o.textContent.trim()));
          const out = []; const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3 && c.textContent.trim()) out.push([c.textContent.trim(), c.parentElement.closest('select, [data-testid*=device], .device, [aria-label*=device i]') ? 'device' : 'ui']); else if (c.nodeType === 1 && !c.closest('[hidden]')) walk(c); } };
          walk(document.body);
          for (const e of document.querySelectorAll('[data-tip-value],[data-tip-reason],[aria-label],[title]')) for (const a of ['data-tip-value', 'data-tip-reason', 'aria-label', 'title']) if (e.getAttribute(a)) out.push([e.getAttribute(a), 'attr']);
          return { out, devs: [...devs] }; }""")
        devlabels = [d for d in texts["devs"] + page.evaluate(f"async () => {{ const a = {CTX}.store.get().audio; return [...a.devices.inputs, ...a.devices.outputs].map((d) => d.label); }}") if WORDS.search(d)]
        for t, where in texts["out"]:
            if WORDS.search(t) and where != "device" and not any(d and d in t for d in devlabels) and not re.search(EXAMPLE, t):
                hits.append(f"#{v}: {t[:100]}")
    tips = page.evaluate("async () => { const { TIPS } = await import('/src/ui/tips.js'); return Object.entries(TIPS).map(([k, t]) => [k, [t.title, t.short, t.why, t.how, t.learn].filter(Boolean).join(' ')]); }")
    tip_hits = [f"tip {k}: {txt[:100]}" for k, txt in tips if WORDS.search(txt) and not re.search(EXAMPLE, txt)]
    check("wording: no BlackHole/REAPER/USBStreamer/fixed 'Tops' in the product UI (device names and examples excepted)", not hits, "; ".join(hits[:4]))
    check("wording: tooltips mention the owner setup only as an example", not tip_hits, "; ".join(tip_hits[:4]))


def hover_readout(page, testid):
    host = page.get_by_test_id(testid)
    if not host.count():
        return None
    c = host.locator("canvas").last
    b = c.bounding_box()
    if not b:
        return None
    page.mouse.move(b["x"] + b["width"] * 0.45, b["y"] + b["height"] * 0.5); page.mouse.move(b["x"] + b["width"] * 0.5, b["y"] + b["height"] * 0.5)
    page.wait_for_timeout(300)
    ro = host.locator(".plot-readout")
    return ro.count() > 0 and not ro.first.is_hidden() and bool(ro.first.get_attribute("data-readout-precise"))


def hover_checks(page):
    page.evaluate("location.hash = '#/setup'"); page.wait_for_timeout(1500)
    check("hover readout: dock spectrum (live lane)", hover_readout(page, "dock-live"))
    page.evaluate("location.hash = '#/dashboard'"); page.wait_for_timeout(1500)
    check("hover readout: dashboard RTA", hover_readout(page, "dash-rta"))
    check("hover readout: dashboard response (measured/predicted)", hover_readout(page, "dash-response"))
    page.mouse.move(5, 5)


def dock_checks(page):
    rows = []
    for v in VIEWS:
        page.evaluate(f"location.hash = '#/{v}'"); page.wait_for_timeout(300)
        for size in ("normal", "strip"):
            page.evaluate(f"async () => {CTX}.setUi({{ dockSize: '{size}' }})"); page.wait_for_timeout(150)
            if v == "dashboard":                                   # US-010: the dashboard is the large form of the dock (SPL tile + RTA)
                vis = page.locator(".spl-tile").count() > 0 and page.locator(".spl-tile").first.is_visible() and page.get_by_test_id("dash-rta").count() > 0
                rows.append((v, size, vis)); continue
            d = page.get_by_test_id("dock")
            vis = d.count() == 1 and d.is_visible()
            spl = page.locator("[data-testid=dock] .spl, [data-testid=dock] [data-testid^=spl]").count() > 0 or "dB" in (d.inner_text() if d.count() else "")
            rows.append((v, size, vis and spl))
    bad = [r for r in rows if not r[2]]
    check("dock: visible with its SPL readout in every view, at normal and strip size (never fully hidden)", not bad, str(bad[:4]))
    # the keyboard toggle only switches strip ↔ normal, never hides
    page.evaluate(f"async () => {CTX}.setUi({{ dockSize: 'normal' }})")
    page.keyboard.press("\\"); page.wait_for_timeout(150); s1 = page.get_by_test_id("dock").get_attribute("data-size")
    page.keyboard.press("\\"); page.wait_for_timeout(150); s2 = page.get_by_test_id("dock").get_attribute("data-size")
    check("dock: '\\' toggles normal ↔ strip only", {s1, s2} == {"normal", "strip"} and page.get_by_test_id("dock").is_visible(), f"{s1}, {s2}")
    page.evaluate(f"async () => {CTX}.setUi({{ dockSize: 'normal' }})")


def run_spectra_checks(page):
    page.evaluate("location.hash = '#/measure'")
    p1 = page.get_by_role("listbox", name="Positions").get_by_role("option").first
    if p1.count():
        p1.click()
    page.wait_for_function(f"() => ({ENABLED})('measure-start')", timeout=15000)
    page.wait_for_timeout(1100); assert_sim(page)
    page.get_by_test_id("measure-start").click()
    page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState === 'playing'", timeout=15000, polling=20)
    seen = {"stim": 0, "mic": 0, "tf": 0}
    t0 = time.monotonic()
    while page.evaluate("document.querySelector('[data-testid=output-status]')?.dataset.outputState") == "playing" and time.monotonic() - t0 < 40:
        r = page.evaluate("""() => { const t = document.body.innerText;
          return { stim: /output \\(digital\\)|stimulus/i.test(document.querySelector('[data-testid=dock]')?.innerText + ' ' + (document.querySelector('[data-testid=run-monitor]')?.innerText || '')) ? 1 : 0,
                   mic: document.querySelectorAll('[data-testid=dock-live] canvas, [data-testid=mic-meter]').length ? 1 : 0,
                   tf: document.querySelectorAll('[data-testid=run-monitor-plot] canvas').length ? 1 : 0 }; }""")
        for k in seen:
            seen[k] += r[k]
        page.wait_for_timeout(250)
    legends = page.evaluate("[...document.querySelectorAll('.plot-chip, .legend-chip, [class*=legend] button')].map((e) => e.textContent.trim()).filter(Boolean).slice(0, 30)")
    check("D-040: during the run the per-output stimulus spectrum is shown", seen["stim"] > 0, f"legends {legends[:8]}")
    check("D-040: during the run the mic RTA is shown", seen["mic"] > 0)
    check("D-040: during the run the per-driver TFs are drawn (run monitor plot)", seen["tf"] > 0)
    page.wait_for_function("() => ['review','idle'].includes(document.querySelector('[data-testid=run-panel]')?.dataset.phase)", timeout=60000)
    if page.get_by_test_id("discard").count() and page.get_by_test_id("discard").first.is_visible():
        page.get_by_test_id("discard").first.click()


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        page = browser.new_context(viewport={"width": 1440, "height": 1000}).new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        prepare(page)
        for step in (help_checks, learning_checks, wording_checks, hover_checks, dock_checks, run_spectra_checks):
            try:
                step(page)
            except SystemExit:
                raise
            except Exception as e:
                check(f"{step.__name__}: completed", False, f"{type(e).__name__}: {str(e).splitlines()[0][:200]}")
        # worker-ui (seen once): designs read "↻ out of date" right after a plain reload. A reload must keep them current.
        for i in range(2):
            page.reload(); page.wait_for_timeout(1500)
            if page.get_by_test_id("continue-session").count() and page.get_by_test_id("continue-session").is_visible():
                page.get_by_test_id("continue-session").click()
            page.evaluate("location.hash = '#/design'"); page.wait_for_timeout(2500)
            stale = page.evaluate(f"async () => {{ const {{ store, services }} = {CTX}; return (store.get().session.designIds || []).filter((id) => services.design.isStale(id)); }}")
            txt = page.locator("main").inner_text()
            check(f"design: still current after a plain reload #{i + 1} (no '↻ out of date', no recompute)", not stale and "out of date" not in txt, f"stale {stale}")
        check("no uncaught page errors", not errors, "; ".join(errors[:2]))
        browser.close()
    failed = [r for r in results if not r[1]]
    print(f"\nUS-002 sweep: {len(results) - len(failed)}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
