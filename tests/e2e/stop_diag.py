#!/usr/bin/env python3
"""QE diagnostic for the STOP matrix's "STOP not clickable" cells (US-022 gate, 2026-12-25): for each failing cell, while a
ladder / measurement plays, record WHY Playwright's trial click on STOP fails (the call log: not stable / intercepted /
outside the viewport), STOP's rect, what elementFromPoint hits at its centre and corners, and the rAF interval over 1 s.
Sim only (?audio=sim), headless. Usage: E2E_BASE=http://127.0.0.1:PORT python3 -I -B tests/e2e/stop_diag.py
"""
import json, os, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from owner_rig import load_owner_rig, create_session

BASE = os.environ.get("E2E_BASE", "http://127.0.0.1:8766")
URL = f"{BASE}/index.html?audio=sim&simspeed=1"
EN = "(t) => { const e = document.querySelector('[data-testid=' + t + ']'); return e && !e.disabled && e.getAttribute('aria-disabled') !== 'true'; }"
# (label, css width, css height, root font %): browser zoom z on a 1440×900 window = a CSS viewport of 1440/z × 900/z
CELLS = {"ladder": [("zoom 150% (1440x900)", 960, 600, 100), ("zoom 200% (1440x900)", 720, 450, 100), ("font 125% 800x900", 800, 900, 125), ("font 125% 1024x900", 1024, 900, 125)],
         "measurement": [("800x820", 800, 820, 100), ("zoom 150% (1440x900)", 960, 600, 100), ("font 125% 1920x768", 1920, 768, 125), ("font 125% 1920x900", 1920, 900, 125)]}
PROBE = """() => { const s = document.querySelector('[data-testid=stop]'); if (!s) return null; const r = s.getBoundingClientRect();
  const at = (x, y) => { const e = document.elementFromPoint(x, y); return e ? (e.closest('[data-testid]')?.dataset.testid || e.tagName) : null; };
  return { rect: [r.x, r.y, r.width, r.height].map((v) => Math.round(v)), vw: innerWidth, vh: innerHeight,
    centre: at(r.x + r.width / 2, r.y + r.height / 2), tl: at(r.x + 2, r.y + 2), br: at(r.x + r.width - 2, r.y + r.height - 2),
    anim: getComputedStyle(s).animationName, transition: getComputedStyle(s).transitionProperty }; }"""
RAF = """() => new Promise((res) => { const t = []; let n = 0; const f = (ts) => { t.push(ts); if (++n < 40) requestAnimationFrame(f); else res(t); }; requestAnimationFrame(f); })"""


def cell(page, label, w, h, font):
    page.set_viewport_size({"width": w, "height": h})
    page.evaluate(f"document.documentElement.style.fontSize = '{font}%' === '100%' ? '' : '{font}%'")
    page.wait_for_timeout(300)
    probe = page.evaluate(PROBE)
    t0 = time.time(); why = None
    try:
        page.get_by_test_id("stop").click(trial=True, timeout=800)
    except Exception as e:
        why = " | ".join(l.strip() for l in str(e).splitlines() if l.strip())[:900]
    t800 = round((time.time() - t0) * 1000)
    ok3000 = True
    try:
        page.get_by_test_id("stop").click(trial=True, timeout=3000)
    except Exception:
        ok3000 = False
    raf = page.evaluate(RAF); gaps = [round(b - a, 1) for a, b in zip(raf, raf[1:])]
    return {"cell": label, "probe": probe, "trial800": "ok" if why is None else "FAIL", "why": why, "ms": t800, "trial3000": ok3000,
            "rafMaxGapMs": max(gaps) if gaps else None, "rafP50": sorted(gaps)[len(gaps) // 2] if gaps else None}


def main():
    out = []
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True, args=["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        page = b.new_page(viewport={"width": 1440, "height": 900})
        page.goto(URL); create_session(page); page.wait_for_url("**#/setup"); load_owner_rig(page)
        page.wait_for_function(f"() => ({EN})('open-audio')", timeout=15000); page.get_by_test_id("open-audio").click()
        page.wait_for_function(f"() => ({EN})('run-safety-check')", timeout=15000); page.get_by_test_id("run-safety-check").click()
        page.get_by_test_id("safety-dialog").wait_for(state="visible"); page.get_by_test_id("safety-gain").check(); page.get_by_test_id("safety-people").check()
        page.get_by_test_id("safety-confirm").click()
        page.wait_for_function(f"() => ({EN})('ladder-start')", timeout=15000); page.wait_for_timeout(1100)
        page.locator("[data-testid=ladder-start]:visible").first.click()
        page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState === 'playing'", timeout=15000)
        for c in CELLS["ladder"]:
            out.append({"state": "ladder", **cell(page, *c)})
        page.set_viewport_size({"width": 1440, "height": 900}); page.evaluate("document.documentElement.style.fontSize = ''")
        page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState !== 'playing'", timeout=420000)
        page.evaluate("location.hash = '#/measure'"); page.wait_for_timeout(800)
        try:
            page.get_by_role("listbox", name="Positions").get_by_role("option").first.click()
        except Exception:
            pass
        page.wait_for_function(f"() => ({EN})('measure-start')", timeout=30000)
        page.locator("[data-testid=measure-start]:visible").first.click()
        page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState === 'playing'", timeout=30000)
        for c in CELLS["measurement"]:
            out.append({"state": "measurement", **cell(page, *c)})
            if page.evaluate("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState") != "playing":
                out[-1]["note"] = "the run ended during this cell"
        b.close()
    for r in out:
        print("DIAG", json.dumps(r))
    return 0


if __name__ == "__main__":
    sys.exit(main())
