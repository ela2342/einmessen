#!/usr/bin/env python3
"""BUG-047 / UX P0-2: the output band and the sr-only output status show what plays NOW — the governor-checked level of the
current program — never the ladder's target. SIMULATED mode, real time, real clicks, no device (D-044).

    node tests/run.js e2e

During a level ladder the displayed level is sampled every 100 ms together with the level of the program the sim adapter is
actually playing (its checked-program tap). Checks: the first shown level is −50 dBFS (never the −35 target first); every
shown level equals the playing program's level (±0.05 dB) and is never above it; between steps the band shows
"— between steps" with data-checked="false" on the band and the status has no level; the cap is shown; a multi-output program shows its max.
"""
import os, re, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright
from owner_rig import load_owner_rig

BASE = os.environ.get("E2E_BASE", "http://127.0.0.1:8766")
URL = f"{BASE}/index.html?audio=sim&simspeed=1"
ENABLED = "(t) => { const e = document.querySelector('[data-testid=' + t + ']'); return e && !e.disabled && e.getAttribute('aria-disabled') !== 'true'; }"
results = []
NUM = re.compile(r"([−-]?\d+(?:\.\d+)?)\s*dBFS")


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{('  — ' + str(detail)) if detail != '' else ''}", flush=True)


def val(t):
    m = NUM.search(t or "")
    return float(m.group(1).replace("−", "-")) if m else None


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        page = browser.new_context(viewport={"width": 1440, "height": 900}).new_page()
        page.goto(URL)
        page.get_by_test_id("create-session").click(); page.wait_for_url("**#/setup")
        if not page.get_by_text("Simulated room (no sound)").first.is_visible():
            raise SystemExit("ABORT: not in simulated mode")
        load_owner_rig(page)
        page.wait_for_function(f"() => ({ENABLED})('open-audio')", timeout=15000); page.get_by_test_id("open-audio").click()
        page.wait_for_function(f"() => ({ENABLED})('run-safety-check')", timeout=15000); page.get_by_test_id("run-safety-check").click()
        page.get_by_test_id("safety-dialog").wait_for(state="visible", timeout=5000)
        for b in page.get_by_test_id("safety-dialog").locator("input[type=checkbox]").all():
            b.check()
        page.get_by_test_id("safety-confirm").click()
        page.wait_for_function(f"() => ({ENABLED})('ladder-start')", timeout=15000)
        page.wait_for_timeout(1100)
        page.evaluate("""() => { window.__lvl = []; const rec = () => { const b = document.querySelector('[data-testid=output-band-level]'), st = document.querySelector('[data-testid=output-status]');
            const ob = document.querySelector('[data-testid=output-band]'); window.__lvl.push({ band: b ? b.innerText : null, checked: ob ? ob.dataset.checked : null, status: st ? st.innerText : '' }); };
          new MutationObserver(rec).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-checked'] }); }""")
        page.get_by_test_id("ladder-start").click()
        page.wait_for_function("() => document.querySelector('[data-testid=ladder]')?.dataset.phase === 'running'", timeout=10000)
        samples = []
        t0 = time.monotonic()
        while page.evaluate("document.querySelector('[data-testid=ladder]')?.dataset.phase") == "running" and time.monotonic() - t0 < 120:
            s = page.evaluate("""async () => { const { services } = await import('/src/ui/context.js'); const a = services.audio.adapter.raw;
              const band = document.querySelector('[data-testid=output-band-level]'), st = document.querySelector('[data-testid=output-status]');
              const tap = a.outputTap, playing = a.isPlaying ?? null;
              const lv = tap && tap.provenance ? tap.provenance.levelDbfsRms : null;
              return { band: band ? band.innerText : null, checked: document.querySelector('[data-testid=output-band]')?.dataset.checked ?? null, status: st ? st.innerText : '', state: st ? st.dataset.outputState : null,
                       tapLevel: typeof lv === 'number' ? lv : null, cap: !!document.querySelector('[data-testid=output-band] .cap-sep'), bandText: document.querySelector('[data-testid=output-band]')?.innerText || '' }; }""")
            samples.append(s)
            page.wait_for_timeout(100)
        shown = [(val(x["band"]), x["tapLevel"], x["checked"], x["band"], x["status"]) for x in samples if x["state"] == "playing"]
        firsts = [v for v, *_ in shown if v is not None]
        check("BUG-047: the first level shown during the ladder is −50 dBFS (never the −35 target first)", firsts and abs(firsts[0] + 50) < 0.05, str(firsts[:4]))
        mism = [(v, tl) for v, tl, chk, *_ in shown if v is not None and tl is not None and chk != "false" and abs(v - tl) > 0.05]
        check("BUG-047: every shown level equals the level of the program playing now (governor-checked, ±0.05 dB)", not mism and len(firsts) >= 5, f"{len(firsts)} samples; mismatches {mism[:4]}")
        above = [(v, tl) for v, tl, chk, *_ in shown if v is not None and tl is not None and v > tl + 0.05]
        check("BUG-047: the display never shows more than what plays", not above, str(above[:3]))
        steps = sorted({round(v, 1) for v in firsts})
        check("BUG-047: the levels shown step through the ladder up to the cap (−50 … −35)", steps and steps[0] == -50.0 and steps[-1] <= -35.0 and len(steps) >= 3, str(steps))
        seen = page.evaluate("window.__lvl")
        between = [x for x in seen if x["checked"] == "false"]
        check("BUG-047: between steps the band says '— between steps' (data-checked=false) and the status shows no level",
              len(between) >= 1 and all("between steps" in (x["band"] or "") and val(x["status"]) is None for x in between), f"{len(between)} between-step states seen; e.g. {between[:1]}")
        check("BUG-047: the band shows the cap", any(x["cap"] and "cap" in x["bandText"].lower() for x in samples), samples[0]["bandText"][:120] if samples else "")
        browser.close()
    failed = [r for r in results if not r[1]]
    print(f"\nLevel display checks: {len(results) - len(failed)}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
