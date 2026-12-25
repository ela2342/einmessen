#!/usr/bin/env python3
"""BUG-020 close condition (UX/D-007): STOP is free and fully legible in every playing state, at 768/970/1024/1280 px.

    node tests/run.js e2e

SIMULATED mode only (?audio=sim, real-time sim speed so the states last long enough to inspect); headless Chromium,
--mute-audio, fake media. For each width × state (ladder, level check, countdown, measurement run):
  - no visible element in [data-testid=topbar] (other than STOP, its ancestors and descendants, and elements clipped away by an
    overflow ancestor) intersects the STOP rect;
  - STOP's own text is not truncated (scrollWidth ≤ clientWidth, scrollHeight ≤ clientHeight) and reads "STOP";
  - the output state label (.state in the top bar) is not truncated.
"""
import os, re, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from owner_rig import load_owner_rig, create_session

BASE = os.environ.get("E2E_BASE", "http://127.0.0.1:8766")
URL = f"{BASE}/index.html?audio=sim&simspeed=1"
WIDTHS = [768, 970, 1024, 1280, 1440, 1600, 1700, 1920]   # BUG-020 widths + UX L1 widths
UX_WIDTHS = [768, 1024, 1280, 1440]                       # UX release gate (ux-spec §5.1)
results = []

ENABLED = "(t) => { const e = document.querySelector('[data-testid=' + t + ']'); return e && !e.disabled && e.getAttribute('aria-disabled') !== 'true'; }"
# Returns a list of problems (empty = STOP free and legible).
OVERLAP_JS = r"""() => {
  const bar = document.querySelector('[data-testid=topbar]'), stop = document.querySelector('[data-testid=stop]');
  if (!bar || !stop) return ['topbar or stop missing'];
  const probs = [], S = stop.getBoundingClientRect();
  if (S.width < 1 || S.height < 1) probs.push('STOP has no size');
  const hit = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  const visibleRect = (el) => {           // the element's rect intersected with every clipping ancestor (overflow ≠ visible)
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return null;
    let r = el.getBoundingClientRect(); r = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible' || s.clipPath !== 'none') {
        const q = p.getBoundingClientRect();
        r = { left: Math.max(r.left, q.left), top: Math.max(r.top, q.top), right: Math.min(r.right, q.right), bottom: Math.min(r.bottom, q.bottom) };
      }
    }
    return r.right - r.left >= 1 && r.bottom - r.top >= 1 ? r : null;
  };
  for (const el of bar.querySelectorAll('*')) {
    if (el === stop || el.contains(stop) || stop.contains(el)) continue;
    // only boxes that paint content: text-bearing leaves, controls, and elements with a background/border
    const cs = getComputedStyle(el);
    const paints = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || /^(BUTTON|INPUT|SELECT|SVG|IMG|CANVAS)$/i.test(el.tagName)
      || (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') || parseFloat(cs.borderLeftWidth) > 0;
    if (!paints) continue;
    const r = visibleRect(el);
    if (r && hit(r, S)) probs.push(`overlaps STOP: <${el.tagName.toLowerCase()} class="${el.className}"> "${(el.textContent || '').trim().slice(0, 30)}"`);
  }
  if (stop.scrollWidth > stop.clientWidth + 1 || stop.scrollHeight > stop.clientHeight + 1) probs.push(`STOP text truncated (${stop.scrollWidth}>${stop.clientWidth} or ${stop.scrollHeight}>${stop.clientHeight})`);
  if (!/STOP/.test(stop.innerText)) probs.push(`STOP label reads "${stop.innerText}"`);
  // STOP must not be covered by anything at its centre and corners (elementFromPoint, incl. elements outside the top bar)
  for (const [x, y] of [[(S.left + S.right) / 2, (S.top + S.bottom) / 2], [S.left + 3, S.top + 3], [S.right - 3, S.bottom - 3]]) {
    const e = document.elementFromPoint(x, y);
    if (!e || !(e === stop || stop.contains(e))) probs.push(`point ${Math.round(x)},${Math.round(y)} of STOP is covered by ${e ? e.tagName + '.' + e.className : 'nothing (off-screen)'}`);
  }
  for (const st of bar.querySelectorAll('.state')) {
    if (!st.getClientRects().length) continue;
    if (st.scrollWidth > st.clientWidth + 1) probs.push(`output state truncated: "${st.innerText}" (${st.scrollWidth}>${st.clientWidth})`);
    const r = visibleRect(st), full = st.getBoundingClientRect();
    if (!r || r.right - r.left < full.width - 1) probs.push(`output state clipped: "${st.innerText}"`);
  }
  // UX L1: the output band never overlaps the left part (logo, step nav); the step nav never overflows
  const band = bar.querySelector('[data-testid=output-band]'), left = bar.querySelector('.topbar-left'), nav = bar.querySelector('.stepnav');
  if (band && left) { const B = visibleRect(band), Lr = visibleRect(left); if (B && Lr && hit(B, Lr)) probs.push(`output band overlaps .topbar-left by ${Math.round(Math.min(B.right, Lr.right) - Math.max(B.left, Lr.left))} px`); }
  if (band && nav) { const B = visibleRect(band); for (const st of nav.querySelectorAll('*')) { const r = visibleRect(st); if (B && r && hit(B, r)) { probs.push(`output band overlaps the step nav (${(st.innerText || st.className).trim().slice(0, 20)})`); break; } } }
  if (nav && nav.scrollWidth > nav.clientWidth + 1) probs.push(`.stepnav overflows (${nav.scrollWidth} > ${nav.clientWidth})`);
  return probs;
}"""


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{('  — ' + detail) if detail else ''}", flush=True)


def assert_sim(page):
    if not page.get_by_text("Simulated room (no sound)").first.is_visible():
        raise SystemExit("ABORT: page is not in simulated mode — refusing to continue")


def state(page):
    return page.evaluate("document.querySelector('[data-testid=output-status]')?.dataset.outputState")


def inspect(page, label, w):
    probs = page.evaluate(OVERLAP_JS)
    check(f"STOP free and legible: {label} @ {w}px", not probs, "; ".join(probs[:4]) + (f" (+{len(probs) - 4})" if len(probs) > 4 else ""))
    if probs:
        os.makedirs("tests/reports/e2e", exist_ok=True)
        page.screenshot(path=f"tests/reports/e2e/bug020-{label.replace(' ', '-')}-{w}.png", clip={"x": 0, "y": 0, "width": w, "height": 120})


ESC_RESULTS = []


def stop_output(page, label="", w=0):
    """UX gate (3): Esc stops output from a FOCUSED TEXT FIELD. Uses a visible product text field if the view has one, else a
    test-only input appended to <body> (the global Esc handler must not care where focus is)."""
    where = page.evaluate("""() => {
      const f = [...document.querySelectorAll('input[type=text], input:not([type]), input[type=number], textarea')]
        .find((e) => e.offsetParent !== null && !e.disabled && !e.readOnly && e.getBoundingClientRect().top >= 0 && e.getBoundingClientRect().bottom <= innerHeight);
      if (f) { f.focus(); return 'field ' + (f.dataset.testid || f.getAttribute('aria-label') || f.name || f.tagName); }
      let t = document.getElementById('qe-esc-field');
      if (!t) { t = document.createElement('input'); t.type = 'text'; t.id = 'qe-esc-field'; t.style.cssText = 'position:fixed;left:0;bottom:0;width:80px'; document.body.appendChild(t); }
      t.focus(); return 'test input';
    }""")
    focused = page.evaluate("document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)")
    page.keyboard.press("Escape")
    try:
        page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState !== 'playing'", timeout=3000)
        ok = True
    except Exception:
        ok = False
    ESC_RESULTS.append((label, w, ok and focused, where))
    if not ok:
        check(f"Esc from a focused text field stops output: {label} @ {w}px", False, f"focus in {where} (text focus: {focused})")
        page.get_by_test_id("stop").click()
        page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState !== 'playing'", timeout=5000)
    page.evaluate("document.activeElement && document.activeElement.blur()")
    page.wait_for_timeout(1200)                                   # StartButton's 1 s guard before the next start


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        page = browser.new_context(viewport={"width": 1280, "height": 800}).new_page()
        page.goto(URL)
        create_session(page)
        page.wait_for_url("**#/setup")
        load_owner_rig(page)                                       # BUG-046: new sessions start without routing
        assert_sim(page)
        page.wait_for_function(f"() => ({ENABLED})('open-audio')", timeout=15000)
        page.get_by_test_id("open-audio").click()
        page.wait_for_function(f"() => ({ENABLED})('run-safety-check')", timeout=15000)
        page.get_by_test_id("run-safety-check").click()
        page.get_by_test_id("safety-dialog").wait_for(state="visible", timeout=5000)
        page.get_by_test_id("safety-gain").check(); page.get_by_test_id("safety-people").check()
        page.get_by_test_id("safety-confirm").click()
        page.wait_for_function("() => performance.now() > 1100")

        # 1) ladder (inspected while running at every width; the last run is completed, measuring needs it)
        for i, w in enumerate(WIDTHS):
            page.set_viewport_size({"width": w, "height": 800}); assert_sim(page)
            page.wait_for_function(f"() => ({ENABLED})('ladder-start')", timeout=15000)
            page.get_by_test_id("ladder-start").click()
            page.wait_for_function("() => document.querySelector('[data-testid=ladder]')?.dataset.phase === 'running'", timeout=10000)
            page.wait_for_timeout(600)
            inspect(page, "ladder", w)
            if i < len(WIDTHS) - 1:
                stop_output(page, "ladder", w)
        page.wait_for_function("() => document.querySelector('[data-testid=ladder]')?.dataset.phase === 'done'", timeout=180000)
        check("ladder completed (needed for measuring)", page.evaluate("document.querySelector('[data-testid=ladder-status]')?.dataset.state") == "ok")
        page.wait_for_timeout(1200)

        # 2) level check (Setup, output 1)
        for w in WIDTHS:
            page.set_viewport_size({"width": w, "height": 800}); assert_sim(page)
            lc = page.get_by_test_id("level-check-0")
            lc.scroll_into_view_if_needed()
            page.wait_for_function(f"() => ({ENABLED})('level-check-0')", timeout=15000)
            lc.click()
            page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState === 'playing'", timeout=10000)
            page.wait_for_timeout(400)
            inspect(page, "level check", w)
            stop_output(page, "level check", w)

        # 2b) identify (Setup §2 speakers table, 1 s pink on output 1)
        for w in WIDTHS:
            page.set_viewport_size({"width": w, "height": 800}); assert_sim(page)
            idb = page.get_by_test_id("identify-0")
            if not idb.count() or not idb.is_visible():
                page.get_by_test_id("setup-channels").locator(".setup-toggle").click() if page.get_by_test_id("setup-channels").count() else None
            try:
                idb.scroll_into_view_if_needed(timeout=3000)
                page.wait_for_function(f"() => ({ENABLED})('identify-0')", timeout=10000)
                idb.click()
                page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState === 'playing'", timeout=5000, polling=20)
                inspect(page, "identify", w)
                page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState !== 'playing'", timeout=5000)
                page.wait_for_timeout(1200)
                for b in page.get_by_role("button", name=re.compile("^(Yes|No|Heard|Not heard)", re.I)).all()[:1]:
                    b.click()                                     # answer the "did you hear it" prompt, if any
            except Exception as e:
                check(f"identify reachable @ {w}px", False, f"{type(e).__name__}: {str(e)[:120]}")

        # 2c) room noise (silent): the recording state must not break the bar either
        for w in WIDTHS[::3]:
            page.set_viewport_size({"width": w, "height": 800}); assert_sim(page)
            sec = page.get_by_test_id("setup-noise")
            if not page.get_by_test_id("record-noise").is_visible():
                sec.locator(".setup-toggle").click()
            page.wait_for_function(f"() => ({ENABLED})('record-noise')", timeout=10000)
            page.get_by_test_id("record-noise").click()
            page.get_by_test_id("noise-recording").wait_for(state="visible", timeout=3000)
            inspect(page, "room noise", w)
            page.keyboard.press("Escape"); page.wait_for_timeout(1200)

        # 3) countdown and 4) measurement run (Measure, P1)
        page.evaluate("location.hash = '#/measure'")
        opt = page.get_by_role("listbox", name="Positions").get_by_role("option").first
        try:
            opt.wait_for(state="visible", timeout=5000); opt.click()
        except Exception:
            pass
        page.get_by_label("Start delay").select_option("3")      # a 3 s countdown before each run
        for w in WIDTHS:
            page.set_viewport_size({"width": w, "height": 800}); assert_sim(page)
            page.wait_for_function(f"() => ({ENABLED})('measure-start')", timeout=15000)
            page.get_by_test_id("measure-start").click()
            try:
                page.wait_for_function("() => document.querySelector('[data-testid=run-panel]')?.dataset.phase === 'countdown'", timeout=5000)
                page.wait_for_timeout(300)
                inspect(page, "countdown", w)
            except Exception:
                check(f"countdown state reached @ {w}px", False, f"phase={page.evaluate('document.querySelector(\"[data-testid=run-panel]\")?.dataset.phase')}")
            page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState === 'playing'", timeout=15000)
            page.wait_for_timeout(1500)                           # elapsed/total clock is showing
            inspect(page, "measurement run", w)
            stop_output(page, "measurement run", w)
            for t in ("discard",):                                # a stopped run may leave a result card; clear it
                if page.get_by_test_id(t).count() and page.get_by_test_id(t).first.is_visible():
                    page.get_by_test_id(t).first.click(); page.wait_for_timeout(300)
        # 5) Live TF (Measure → Live)
        page.get_by_test_id("mode-live").click()
        page.get_by_test_id("live-tf").wait_for(state="visible", timeout=10000)
        for w in WIDTHS:
            page.set_viewport_size({"width": w, "height": 800}); assert_sim(page)
            page.wait_for_function(f"() => ({ENABLED})('live-start')", timeout=15000)
            page.get_by_test_id("live-start").click()
            page.wait_for_function("() => document.querySelector('[data-testid=live-tf]')?.dataset.phase === 'running'", timeout=10000)
            page.wait_for_timeout(1200)
            inspect(page, "live TF", w)
            page.wait_for_timeout(1500)
            if page.get_by_test_id("live-extend").count():           # owner 2026-12-25: Extend retired; only while it still exists
                page.get_by_test_id("live-extend").click()           # live TF incl. extend (UX gate)
            page.wait_for_timeout(400)
            inspect(page, "live TF after +120 s", w)
            stop_output(page, "live TF", w)

        # 6) large font (UX L1): 130 % on the top bar at 1700 px flips the nav to compact while playing, and back after the reset
        page.set_viewport_size({"width": 1700, "height": 800})
        page.wait_for_function(f"() => ({ENABLED})('live-start')", timeout=15000)
        page.get_by_test_id("live-start").click()
        page.wait_for_function("() => document.querySelector('[data-testid=live-tf]')?.dataset.phase === 'running'", timeout=10000)
        before = page.evaluate("document.querySelector('header[data-testid=topbar]').dataset.navCompact")
        page.evaluate("document.querySelector('[data-testid=topbar]').style.fontSize = '130%'"); page.wait_for_timeout(500)
        big = page.evaluate("document.querySelector('header[data-testid=topbar]').dataset.navCompact")
        inspect(page, "live TF, font 130 %", 1700)
        page.evaluate("document.querySelector('[data-testid=topbar]').style.fontSize = ''"); page.wait_for_timeout(500)
        after = page.evaluate("document.querySelector('header[data-testid=topbar]').dataset.navCompact")
        # the intent (UX L1) is "the step nav never overflows at a large font": compacting is one way, fitting is another
        # (after D-051 the nav fits at 1700 px / 130 % uncompacted, worker-ui 2026-12-23); overflow is checked by OVERLAP_JS above
        check("large font: after the reset the nav is not left compact (130 % → 100 %, 1700 px)", after == "false" or after is None, f"{before} → {big} → {after}")
        stop_output(page, "live TF, topbar font 130 %", 1700)

        # 7) analysing (a run that ends by itself) at the UX gate widths
        page.get_by_test_id("mode-measure").click()
        page.get_by_label("Start delay").select_option("0")
        for w in UX_WIDTHS:
            page.set_viewport_size({"width": w, "height": 800}); assert_sim(page)
            page.wait_for_function(f"() => ({ENABLED})('measure-start')", timeout=15000)
            page.get_by_test_id("measure-start").click()
            try:
                page.wait_for_function("() => document.querySelector('[data-testid=run-panel]')?.dataset.phase === 'analysing'", timeout=90000, polling=50)
                inspect(page, "analysing", w)
            except Exception:
                check(f"analysing state reached @ {w}px", False, str(page.evaluate("document.querySelector('[data-testid=run-panel]')?.dataset.phase")))
            page.wait_for_function("() => ['review','idle'].includes(document.querySelector('[data-testid=run-panel]')?.dataset.phase)", timeout=30000)
            if page.get_by_test_id("discard").count() and page.get_by_test_id("discard").first.is_visible():
                page.get_by_test_id("discard").first.click(); page.wait_for_timeout(1200)

        # 8) 125 % browser font size (root font size), every quick playing state at the UX gate widths
        page.evaluate("document.documentElement.style.fontSize = '125%'"); page.wait_for_timeout(300)
        for w in UX_WIDTHS:
            page.set_viewport_size({"width": w, "height": 800}); assert_sim(page)
            page.get_by_test_id("mode-live").click()
            page.wait_for_function(f"() => ({ENABLED})('live-start')", timeout=15000)
            page.get_by_test_id("live-start").click()
            page.wait_for_function("() => document.querySelector('[data-testid=live-tf]')?.dataset.phase === 'running'", timeout=10000)
            page.wait_for_timeout(800); inspect(page, "live TF, font 125 %", w)
            stop_output(page, "live TF, font 125 %", w)
            page.get_by_test_id("mode-measure").click()
            page.wait_for_function(f"() => ({ENABLED})('measure-start')", timeout=15000)
            page.get_by_test_id("measure-start").click()
            page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState === 'playing'", timeout=15000)
            page.wait_for_timeout(800); inspect(page, "measurement run, font 125 %", w)
            stop_output(page, "measurement run, font 125 %", w)
            if page.get_by_test_id("discard").count() and page.get_by_test_id("discard").first.is_visible():
                page.get_by_test_id("discard").first.click(); page.wait_for_timeout(300)
        page.evaluate("location.hash = '#/setup'")
        for w in UX_WIDTHS:
            page.set_viewport_size({"width": w, "height": 800}); assert_sim(page)
            lc = page.get_by_test_id("level-check-0"); lc.scroll_into_view_if_needed()
            page.wait_for_function(f"() => ({ENABLED})('level-check-0')", timeout=15000); lc.click()
            page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState === 'playing'", timeout=10000)
            page.wait_for_timeout(400); inspect(page, "level check, font 125 %", w)
            stop_output(page, "level check, font 125 %", w)
        page.evaluate("document.documentElement.style.fontSize = ''")
        bad = [r for r in ESC_RESULTS if not r[2]]
        check(f"Esc from a focused text field stops output in every state ({len(ESC_RESULTS)} stops)", not bad,
              "; ".join(f"{l} @ {w}: {where}" for l, w, _, where in bad[:4]) or "fields used: " + ", ".join(sorted({x[3] for x in ESC_RESULTS})))
        browser.close()
    failed = [r for r in results if not r[1]]
    print(f"\nBUG-020 STOP overlap: {len(results) - len(failed)}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
