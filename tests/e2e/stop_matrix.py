#!/usr/bin/env python3
"""D-051 release gate (BUG-054, ux-spec §15.6): STOP is visible, unclipped, uncovered and clickable at every window size,
zoom and font size, in every state, with overlays open; Esc stops output from everywhere.

    node tests/run.js e2e          (or: python3 tests/e2e/stop_matrix.py, with E2E_BASE pointing at the :8766 server)

SIMULATED mode only (?audio=sim&simspeed=1), headless Chromium, --mute-audio, fake media. Union of the team-lead's and the
UX specialist's matrices:
  sizes   widths 800/900/1024/1280/1440/1920/2560 × heights 600/768/900/1080/1440
  zoom    50/80/100/125/150/200 % on a 1440×900 window (emulated as CSS viewport = window / zoom: browser zoom changes
          the CSS viewport exactly like that; DPR only affects rasterisation, not layout)
  font    root font 125 % at 800/1024/1280/1440/1920 × 768/900
  states  idle on every route; ladder, level check, identify, room noise, countdown, measurement run, analysing, live TF
          (+ Extend); with no overlay and with the help drawer, session menu, level popover, rename dialog, a tooltip near the
          top-left and a toast open (the overlay sweep uses a reduced size set, see OVERLAY_CONFIGS).
Assertions per inspection (problem strings are grouped in the summary):
  existing (stop_overlap.py OVERLAP_JS): nothing in the top bar overlaps STOP, label not truncated, centre/corners not
    covered (elementFromPoint), output state word not truncated/clipped, band vs nav, step nav not overflowing;
  D-051 / §15.6: STOP's rect starts within 0.5 rem of (0,0); fully inside the viewport; not clipped by any ancestor; stays put
    when the page and the main scroller scroll; first tab stop (static tab order, no modal open); no page-level horizontal
    scroll at CSS width ≥ 800; below 800 the minimum notice is shown; Playwright actionability (trial click) passes.
  Esc: from a focused text field in every playing state, and once with every overlay open (output stops, overlay closes).
Not covered yet (noted in the summary): preview and verify playing states (need a design / supervised mode).
"""
import os, re, sys, time
from collections import defaultdict
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from owner_rig import load_owner_rig, create_session
from stop_overlap import OVERLAP_JS

BASE = os.environ.get("E2E_BASE", "http://127.0.0.1:8766")
URL = f"{BASE}/index.html?audio=sim&simspeed=1"
WIDTHS = [800, 900, 1024, 1280, 1440, 1920, 2560]
HEIGHTS = [600, 768, 900, 1080, 1440] + [int(x) for x in os.environ.get("E2E_EXTRA_HEIGHTS", "").split(",") if x.strip()]   # e.g. 819,820 (US-022 readout row)
PANEL = os.environ.get("E2E_PANEL", "")          # US-022: 'folded' → the control panel folded to its 48 px rail before every inspection
ZOOMS = [0.5, 0.8, 1.0, 1.25, 1.5, 2.0]
MIN_NOTICE = "einmessen is made for at least 800 × 600"

# a config: (label, css width, css height, root font %)
GRID = [(f"{w}x{h}", w, h, 100) for w in WIDTHS for h in HEIGHTS]
ZOOM = [(f"zoom {int(z * 100)}% (1440x900)", round(1440 / z), round(900 / z), 100) for z in ZOOMS]
FONT = [(f"font 125% {w}x{h}", w, h, 125) for w in [800, 1024, 1280, 1440, 1920] for h in [768, 900]]
ALL_CONFIGS = GRID + ZOOM + FONT
SHORT_CONFIGS = [(f"{w}x768", w, 768, 100) for w in WIDTHS] + [ZOOM[0], ZOOM[-1], FONT[2]]
OVERLAY_CONFIGS = SHORT_CONFIGS

EXTRA_JS = r"""(opts) => {
  const stop = document.querySelector('[data-testid=stop]');
  if (!stop) return ['STOP missing'];
  const probs = [], S = stop.getBoundingClientRect(), W = innerWidth, H = innerHeight;
  // ux-spec §15.6: within 0.5 rem of (0,0) (8 px at 100 %, 10 px at 125 %: the rem margin is intended)
  const tol = 0.5 * parseFloat(getComputedStyle(document.documentElement).fontSize);
  if (S.left > tol + 0.5 || S.top > tol + 0.5) probs.push(`STOP not top-left (at ${Math.round(S.left)},${Math.round(S.top)}; tolerance ${tol} px)`);
  if (S.left < -0.5 || S.top < -0.5 || S.right > W + 0.5 || S.bottom > H + 0.5) probs.push(`STOP outside the viewport (${Math.round(S.left)},${Math.round(S.top)}–${Math.round(S.right)},${Math.round(S.bottom)} in ${W}×${H})`);
  let r = { l: S.left, t: S.top, r: S.right, b: S.bottom };
  for (let p = stop.parentElement; p && p !== document.documentElement; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (s.overflowX !== 'visible' || s.overflowY !== 'visible' || s.clipPath !== 'none') {
      const q = p.getBoundingClientRect();
      r = { l: Math.max(r.l, q.left), t: Math.max(r.t, q.top), r: Math.min(r.r, q.right), b: Math.min(r.b, q.bottom) };
    }
  }
  if (r.r - r.l < S.width - 1 || r.b - r.t < S.height - 1) probs.push(`STOP clipped by an ancestor (${Math.round(r.r - r.l)}×${Math.round(r.b - r.t)} of ${Math.round(S.width)}×${Math.round(S.height)})`);
  const cs = getComputedStyle(stop);
  if (cs.visibility === 'hidden' || Number(cs.opacity) < 0.99) probs.push(`STOP not fully opaque/visible (opacity ${cs.opacity})`);
  // never scrolled: scroll the page and the largest scroller, STOP must not move
  const sc = [...document.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight + 20 && /(auto|scroll)/.test(getComputedStyle(e).overflowY))
    .sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)[0];
  const se = document.scrollingElement, keep = [se.scrollTop, sc ? sc.scrollTop : 0];
  se.scrollTop = 1e6; if (sc) sc.scrollTop = 1e6;
  const S2 = stop.getBoundingClientRect();
  se.scrollTop = keep[0]; if (sc) sc.scrollTop = keep[1];
  if (Math.abs(S2.left - S.left) > 0.5 || Math.abs(S2.top - S.top) > 0.5) probs.push(`STOP moves when the page scrolls (${Math.round(S.top)} → ${Math.round(S2.top)})`);
  // first tab stop (static order: positive tabindex first, then DOM order), unless a modal dialog is open
  if (!opts.modal) {
    const f = [...document.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex]')].filter((e) =>
      !e.disabled && e.tabIndex >= 0 && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[inert],[hidden]'));
    const pos = f.filter((e) => e.tabIndex > 0).sort((a, b) => a.tabIndex - b.tabIndex), first = [...pos, ...f.filter((e) => e.tabIndex === 0)][0];
    if (first !== stop) probs.push(`STOP is not the first tab stop (first: <${first?.tagName.toLowerCase()}> "${(first?.innerText || first?.getAttribute('aria-label') || '').trim().slice(0, 24)}")`);
  }
  if (W >= 800 && se.scrollWidth > W + 1) probs.push(`page scrolls horizontally (${se.scrollWidth} > ${W})`);
  if (W < 800) {
    const n = document.querySelector('[data-testid=min-size-notice]') || [...document.querySelectorAll('body *')].find((e) => e.childElementCount === 0 && (e.textContent || '').includes(opts.notice));
    if (!n || !n.getClientRects().length) probs.push('below 800 px: the minimum-size notice is missing');
  }
  // E-70 UI: the ramp hint in the output band ("ramping up… N s left") is never truncated
  for (const r of document.querySelectorAll('[data-testid=output-band-ramp]')) {
    if (r.getClientRects().length && r.scrollWidth > r.clientWidth + 1) probs.push(`ramp hint truncated: "${r.innerText}" (${r.scrollWidth}>${r.clientWidth})`);
  }
  return probs;
}"""

results = []            # (state, overlay, config label, [problems])
esc_results = []        # (label, ok, detail)
NOTES = []              # informational, not failures (e.g. a phase too brief to inspect)


def ensure(page, cfg):
    label, w, h, font = cfg
    page.set_viewport_size({"width": w, "height": h})
    page.evaluate(f"document.documentElement.style.fontSize = '{font}%' === '100%' ? '' : '{font}%'")
    page.wait_for_timeout(120)                                     # ResizeObserver-driven layout (compact nav etc.)
    if PANEL in ("folded", "unfolded"):
        # US-022: >= 1024 px the panel folds to its 48 px rail (ui.panelCollapsed); below, it is a right drawer (ui.panelOpen)
        page.evaluate("""async ([fold, w]) => { const c = await import('/src/ui/context.js'); const u = c.store.get().ui;
            if (w < 1024) { if (!!u.panelOpen === fold) c.setUi({ panelOpen: !fold }); } else if (!!u.panelCollapsed !== fold) c.setUi({ panelCollapsed: fold }); }""", [PANEL == "folded", w])
        page.wait_for_timeout(80)


def show_panel(page):
    """US-022: the start controls of the level check / identify / room noise live in the control panel; with it folded (or
    the drawer closed) unfold it for the click. ensure() folds it again before the next inspection."""
    if PANEL:
        page.evaluate("""async () => { const c = await import('/src/ui/context.js'); const w = innerWidth;
            c.setUi(w < 1024 ? { panelOpen: true } : { panelCollapsed: false }); }""")
        page.wait_for_timeout(250)


def inspect(page, state, overlay, cfg, modal=False):
    probs = page.evaluate(OVERLAP_JS) + page.evaluate(EXTRA_JS, {"modal": modal, "notice": MIN_NOTICE})
    try:
        page.get_by_test_id("stop").click(trial=True, timeout=800)
    except Exception as e:
        # 2026-12-25 diagnosis (tests/e2e/stop_diag.py): a lone 800 ms timeout under load/longtasks is not a covered STOP.
        # Probe what is actually under STOP, retry once: covered / off-screen still FAILS; hit + retry ok → a note only.
        hit = page.evaluate("""() => { const s = document.querySelector('[data-testid=stop]'); if (!s) return 'missing'; const r = s.getBoundingClientRect();
            if (r.right > innerWidth || r.bottom > innerHeight || r.x < 0 || r.y < 0) return 'off-screen';
            const pts = [[r.x + r.width / 2, r.y + r.height / 2], [r.x + 2, r.y + 2], [r.x + r.width - 2, r.y + r.height - 2]];
            return pts.every(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-testid=stop]')) ? 'stop' : 'covered'; }""")
        retry_ok = False
        if hit == "stop":
            try:
                page.get_by_test_id("stop").click(trial=True, timeout=2000); retry_ok = True
            except Exception:
                pass
        if hit == "stop" and retry_ok:
            NOTES.append(f"slow STOP actionability (passed on retry, STOP was the hit target): {state} / {overlay} / {cfg[0]}")
        else:
            probs.append(f"STOP not clickable ({hit}; actionability: {str(e).splitlines()[0][:80]})")
    results.append((state, overlay, cfg[0], probs))
    if probs:
        os.makedirs("tests/reports/e2e/stop-matrix", exist_ok=True)
        fn = re.sub(r"[^a-z0-9]+", "-", f"{state}-{overlay}-{cfg[0]}".lower())
        if sum(1 for r in results if r[3]) <= 60:                 # cap the screenshots
            page.screenshot(path=f"tests/reports/e2e/stop-matrix/{fn}.png")


def assert_sim(page):
    if not page.get_by_text("Simulated room (no sound)").first.is_visible():
        raise SystemExit("ABORT: page is not in simulated mode — refusing to continue")


def output_state(page):
    return page.evaluate("document.querySelector('[data-testid=output-status]')?.dataset.outputState")


ENABLED = "(t) => { const e = document.querySelector('[data-testid=' + t + ']'); return e && !e.disabled && e.getAttribute('aria-disabled') !== 'true'; }"


def wait_enabled(page, tid, timeout=20000):
    page.wait_for_function(f"() => ({ENABLED})('{tid}')", timeout=timeout)


def wait_idle(page, timeout=10000):
    page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState !== 'playing' && !document.querySelector('[data-testid=run-panel][data-phase=countdown]')", timeout=timeout)
    page.wait_for_timeout(1200)                                    # StartButton's 1 s guard


def esc_stop(page, label, focus_text=True):
    """Esc must stop output (and close the topmost overlay); with focus_text from a focused text field."""
    if focus_text:
        page.evaluate("""() => { let t = document.getElementById('qe-esc-field');
          if (!t) { t = document.createElement('input'); t.type = 'text'; t.id = 'qe-esc-field'; t.style.cssText = 'position:fixed;left:40%;bottom:0;width:80px'; document.body.appendChild(t); }
          t.focus(); }""")
    page.keyboard.press("Escape")
    try:
        wait_idle(page, 3000); ok = True
    except Exception:
        ok = False
    esc_results.append((label, ok, "" if ok else f"output state {output_state(page)}"))
    if not ok:
        page.get_by_test_id("stop").click(); wait_idle(page)
    page.evaluate("document.activeElement && document.activeElement.blur()")


def sweep(page, state, start, alive, configs, overlay="none", open_overlay=None, modal=False):
    """Inspect every config while `alive` holds; restart the state via `start` when it ends by itself."""
    i = 0
    restarts = 0
    while i < len(configs):
        if not alive():
            if restarts > len(configs) + 3:
                results.append((state, overlay, configs[i][0], [f"state '{state}' could not be (re)started"])); i += 1; continue
            if output_state(page) == "playing" or page.evaluate("!!document.querySelector('[data-testid=run-panel][data-phase=countdown]')"):
                page.get_by_test_id("stop").click()
            try:
                wait_idle(page, 15000)
            except Exception:
                pass
            ensure(page, ("1440x900", 1440, 900, 100))
            start(); restarts += 1
            if open_overlay:
                open_overlay()
            if not alive():
                continue
        ensure(page, configs[i])
        if alive():
            inspect(page, state, overlay, configs[i], modal)
            i += 1


# ------------------------------------------------------------------------------------------------ overlays
def overlay_openers(page):
    def help_open():
        if not page.get_by_test_id("help-panel").is_visible():
            page.get_by_test_id("help").click()
        page.get_by_test_id("help-panel").wait_for(state="visible", timeout=3000)

    def help_close():
        if page.get_by_test_id("help-panel").is_visible():
            page.get_by_test_id("help").click()

    def menu_open():
        if not page.get_by_role("menu").count() or not page.get_by_role("menu").first.is_visible():
            page.get_by_test_id("session-menu").click()
        page.get_by_role("menuitem").first.wait_for(state="visible", timeout=3000)

    def menu_close():
        if page.get_by_role("menu").count() and page.get_by_role("menu").first.is_visible():
            page.get_by_test_id("session-menu").click()

    def level_open():
        if not page.get_by_test_id("level-field").count() or not page.get_by_test_id("level-field").first.is_visible():
            page.get_by_test_id("level-open").click()
        page.get_by_test_id("level-field").first.wait_for(state="visible", timeout=3000)

    def level_close():
        if page.get_by_test_id("level-field").count() and page.get_by_test_id("level-field").first.is_visible():
            page.get_by_test_id("level-open").click()

    def dialog_open():
        menu_open(); page.get_by_role("menuitem", name=re.compile("^Rename")).click()
        page.get_by_role("dialog").first.wait_for(state="visible", timeout=3000)

    def dialog_close():
        d = page.get_by_role("dialog")
        if d.count() and d.first.is_visible():
            d.first.get_by_role("button", name=re.compile("^(Cancel|Close|✕)")).first.click()

    def tooltip_open():
        # a tooltip near the top-left: hover the logo (left end of the top bar)
        page.locator("[data-testid=topbar] a").first.hover()
        page.wait_for_timeout(700)

    def tooltip_close():
        page.mouse.move(700, 500)

    def toast_open():
        # while playing, "Export session file…" refuses with a toast (never exports while sound plays)
        menu_open(); page.get_by_role("menuitem", name=re.compile("^Export session")).click()
        page.locator(".toasts .toast").first.wait_for(state="visible", timeout=3000)

    return {"help drawer": (help_open, help_close, False), "session menu": (menu_open, menu_close, False),
            "level popover": (level_open, level_close, False), "rename dialog": (dialog_open, dialog_close, True),
            "tooltip top-left": (tooltip_open, tooltip_close, False), "toast": (toast_open, lambda: None, False)}


# ------------------------------------------------------------------------------------------------ main
def main():
    t0 = time.time()
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        page = browser.new_context(viewport={"width": 1440, "height": 900}).new_page()
        page.goto(URL)
        # real keyboard: the very first Tab of a fresh page lands on STOP (wait for the app to render first; pressing Tab
        # before that focused BODY, a harness timing artefact, worker-ui 2026-12-23)
        page.wait_for_selector("[data-testid=stop]", state="visible", timeout=15000)
        page.keyboard.press("Tab")
        first = page.evaluate("document.activeElement?.dataset?.testid || document.activeElement?.tagName")
        results.append(("idle", "none", "first Tab on a fresh page (1440x900)", [] if first == "stop" else [f"first Tab focuses {first}, not STOP"]))
        create_session(page)
        page.wait_for_url("**#/setup")
        load_owner_rig(page)
        assert_sim(page)
        wait_enabled(page, "open-audio"); page.get_by_test_id("open-audio").click()
        wait_enabled(page, "run-safety-check"); page.get_by_test_id("run-safety-check").click()
        page.get_by_test_id("safety-dialog").wait_for(state="visible", timeout=5000)
        page.get_by_test_id("safety-gain").check(); page.get_by_test_id("safety-people").check()
        # CLAUDE.md / AD ST-3: agents never tick the at-rig box; assert it exists and stays unticked (read-only)
        rig = page.evaluate("document.querySelector('[data-testid=safety-at-rig]')?.checked ?? null")   # chained read-only (ST-3 / AD PG-3)
        results.append(("safety dialog", "none", "at-rig box", [] if rig is False else [f"at-rig box missing or ticked ({rig})"]))
        page.get_by_test_id("safety-confirm").click()
        page.wait_for_timeout(1200)
        ops = overlay_openers(page)

        # idle, every route
        for route in ["setup", "dashboard", "measure", "analyze", "design", "export"]:
            page.evaluate(f"location.hash = '#/{route}'"); page.wait_for_timeout(400)
            sweep(page, f"idle {route}", lambda: None, lambda: True, ALL_CONFIGS)
        page.evaluate("location.hash = '#/setup'"); page.wait_for_timeout(400)
        for name, (op, cl, modal) in ops.items():
            if name == "toast":
                continue                                           # the export toast only exists while playing
            try:
                ensure(page, ("1440x900", 1440, 900, 100)); op()
                sweep(page, "idle setup", lambda: None, lambda: True, OVERLAY_CONFIGS, name, None, modal)
                cl()
            except Exception as e:
                results.append(("idle setup", name, "-", [f"overlay could not be opened: {type(e).__name__}: {str(e)[:100]}"]))

        def playing():
            return output_state(page) == "playing"

        # ladder (Setup)
        def start_ladder():
            wait_enabled(page, "ladder-start"); page.locator("[data-testid=ladder-start]:visible").first.click()   # US-022: the panel's or, folded, the stage header's
            page.wait_for_function("() => [...document.querySelectorAll('[data-testid=ladder]')].some((e) => e.dataset.phase === 'running') || document.querySelector('[data-testid=output-status]')?.dataset.outputState === 'playing'", timeout=10000)
            page.wait_for_timeout(400)
        ladder_alive = lambda: page.evaluate("[...document.querySelectorAll('[data-testid=ladder]')].some((e) => e.dataset.phase === 'running') || (!document.querySelector('[data-testid=ladder]') && document.querySelector('[data-testid=output-status]')?.dataset.outputState === 'playing')")
        sweep(page, "ladder", start_ladder, ladder_alive, ALL_CONFIGS)
        esc_stop(page, "ladder"); wait_idle(page)
        # a completed ladder is needed for the later states
        ensure(page, ("1440x900", 1440, 900, 100)); start_ladder()
        # E-70: ≈ 30 s per channel + the joint ramp at simspeed 1 (≈ 133 s for 3 channels)
        page.wait_for_function("() => ![...document.querySelectorAll('[data-testid=ladder]')].some((e) => e.dataset.phase === 'running') && document.querySelector('[data-testid=output-status]')?.dataset.outputState !== 'playing'", timeout=420000)
        if PANEL == "folded":                                            # the ladder status lives in the (folded) panel: unfold to read it
            page.evaluate("async () => (await import('/src/ui/context.js')).setUi({ panelCollapsed: false })"); page.wait_for_timeout(300)
        ph = page.evaluate("document.querySelector('[data-testid=ladder]')?.dataset.phase")
        if ph != "done":
            results.append(("ladder", "none", "complete run", [f"the ladder ended '{ph}': {page.evaluate('document.querySelector(\"[data-testid=ladder-error]\")?.innerText')}"]))
            raise SystemExit("ABORT: no completed ladder, the later states need one")
        wait_idle(page)

        # level check (Setup, output 1)
        def start_level():
            show_panel(page)
            lc = page.get_by_test_id("level-check-0"); lc.scroll_into_view_if_needed()
            wait_enabled(page, "level-check-0"); lc.click()
            page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState === 'playing'", timeout=10000)
        sweep(page, "level check", start_level, playing, ALL_CONFIGS)
        esc_stop(page, "level check")

        # identify (1 s burst): the short config set
        def start_identify():
            show_panel(page)
            idb = page.get_by_test_id("identify-0")
            if not idb.count() or not idb.is_visible():
                sec = page.get_by_test_id("setup-channels")
                if sec.count():
                    sec.locator(".setup-toggle").click()
            idb.scroll_into_view_if_needed(timeout=3000)
            wait_enabled(page, "identify-0"); idb.click()
            page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState === 'playing'", timeout=5000, polling=20)
        def identify_cleanup():
            for b in page.get_by_role("button", name=re.compile("^(Yes|No|Heard|Not heard)", re.I)).all()[:1]:
                b.click()
        for cfg in SHORT_CONFIGS:
            try:
                ensure(page, ("1440x900", 1440, 900, 100)); start_identify(); ensure(page, cfg)
                if playing():
                    inspect(page, "identify", "none", cfg)
                wait_idle(page); identify_cleanup()
            except Exception as e:
                results.append(("identify", "none", cfg[0], [f"identify not reachable: {type(e).__name__}: {str(e)[:100]}"]))

        # room noise recording (silent, 10 s)
        def start_noise():
            show_panel(page)
            if not page.get_by_test_id("record-noise").is_visible():
                page.get_by_test_id("setup-noise").locator(".setup-toggle").click()
            wait_enabled(page, "record-noise"); page.get_by_test_id("record-noise").click()
            page.get_by_test_id("noise-recording").wait_for(state="visible", timeout=3000)
        noise_alive = lambda: page.get_by_test_id("noise-recording").is_visible()
        sweep(page, "room noise", start_noise, noise_alive, SHORT_CONFIGS)
        page.keyboard.press("Escape"); page.wait_for_timeout(1500)

        # countdown (10 s) and measurement run (Measure, P1)
        page.evaluate("location.hash = '#/measure'"); page.wait_for_timeout(400)
        opt = page.get_by_role("listbox", name="Positions").get_by_role("option").first
        try:
            opt.wait_for(state="visible", timeout=5000); opt.click()
        except Exception:
            pass
        page.get_by_label("Start delay").select_option("10")
        def start_countdown():
            wait_enabled(page, "measure-start"); page.locator("[data-testid=measure-start]:visible").first.click()
            page.wait_for_function("() => document.querySelector('[data-testid=run-panel]')?.dataset.phase === 'countdown'", timeout=5000)
        cd_alive = lambda: page.evaluate("document.querySelector('[data-testid=run-panel]')?.dataset.phase === 'countdown'")
        sweep(page, "countdown", start_countdown, cd_alive, SHORT_CONFIGS)
        esc_stop(page, "countdown")
        for t in ("discard",):
            if page.get_by_test_id(t).count() and page.get_by_test_id(t).first.is_visible():
                page.get_by_test_id(t).first.click(); page.wait_for_timeout(300)
        page.get_by_label("Start delay").select_option("0")
        def start_run():
            wait_enabled(page, "measure-start"); page.locator("[data-testid=measure-start]:visible").first.click()
            try:
                page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState === 'playing'", timeout=15000)
            except Exception:
                page.screenshot(path="tests/reports/e2e/stop-matrix/run-not-started.png")
                raise SystemExit("ABORT: the measurement run did not start: " + " | ".join(page.evaluate("""() => [...document.querySelectorAll('[role=alert],[role=status],.toast,[data-testid=measure-error]')]
                    .map((e) => (e.parentElement?.innerText || e.innerText).replace(/\\s+/g, ' ').slice(0, 240)).filter((t) => t.trim().length > 2)""")))
        def run_cleanup():
            if page.get_by_test_id("discard").count() and page.get_by_test_id("discard").first.is_visible():
                page.get_by_test_id("discard").first.click(); page.wait_for_timeout(300)
        def start_run_clean():
            run_cleanup(); start_run()
        sweep(page, "measurement run", start_run_clean, playing, ALL_CONFIGS)
        esc_stop(page, "measurement run"); run_cleanup()

        # analysing (a run that ends by itself): what the short set catches
        # The analysing phase can be shorter than a 50 ms poll: set the size BEFORE the run, poll every animation frame, and
        # record every phase change with a MutationObserver (sim only), so a phase that was too brief to inspect is reported
        # as such (a note, not a STOP failure) instead of "not reached".
        page.evaluate("""() => { window.__qePhases = []; const seen = () => { const p = document.querySelector('[data-testid=run-panel]')?.dataset.phase;
            if (p && window.__qePhases[window.__qePhases.length - 1]?.p !== p) window.__qePhases.push({ p, t: performance.now() }); };
          new MutationObserver(seen).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-phase'], childList: true }); seen(); }""")
        for cfg in SHORT_CONFIGS[:4]:
            ensure(page, cfg); run_cleanup(); page.evaluate("window.__qePhases = []"); start_run()
            try:
                page.wait_for_function("() => document.querySelector('[data-testid=run-panel]')?.dataset.phase === 'analysing'", timeout=150000, polling="raf")
                inspect(page, "analysing", "none", cfg)
            except Exception:
                ph = page.evaluate("window.__qePhases || []")
                a = [i for i, x in enumerate(ph) if x["p"] == "analysing"]
                if a:
                    i = a[0]; dur = (ph[i + 1]["t"] - ph[i]["t"]) if i + 1 < len(ph) else None
                    NOTES.append(f"analysing @ {cfg[0]}: lasted {dur:.0f} ms, too brief to inspect" if dur is not None else f"analysing @ {cfg[0]}: seen, not inspectable")
                else:
                    results.append(("analysing", "none", cfg[0], [f"analysing state not reached (phases: {[x['p'] for x in ph]})"]))
            try:
                page.wait_for_function("() => ['review','idle'].includes(document.querySelector('[data-testid=run-panel]')?.dataset.phase)", timeout=60000)
            except Exception:
                pass
            run_cleanup(); page.wait_for_timeout(1200)

        # live TF (+ Extend), then every overlay while playing, then Esc with each overlay open
        page.get_by_test_id("mode-live").click()
        page.get_by_test_id("live-tf").wait_for(state="visible", timeout=10000)
        def start_live():
            wait_enabled(page, "live-start"); page.get_by_test_id("live-start").click()
            page.wait_for_function("() => document.querySelector('[data-testid=live-tf]')?.dataset.phase === 'running'", timeout=10000)
            page.wait_for_timeout(600)
        live_alive = lambda: page.evaluate("document.querySelector('[data-testid=live-tf]')?.dataset.phase === 'running'")
        sweep(page, "live TF", start_live, live_alive, ALL_CONFIGS)
        try:
            ensure(page, ("1440x900", 1440, 900, 100))
            if not live_alive():
                start_live()
            if not page.get_by_test_id("live-extend").count():         # owner 2026-12-25: no Extend any more
                raise RuntimeError("no Extend control (retired)")
            wait_enabled(page, "live-extend", 30000)                   # E-70 RA-3: Extend only after A's ramp
            page.get_by_test_id("live-extend").click(); page.wait_for_timeout(400)
            sweep(page, "live TF after Extend", start_live, live_alive, SHORT_CONFIGS)
        except Exception as e:
            results.append(("live TF after Extend", "none", "-", [f"Extend failed: {type(e).__name__}: {str(e)[:100]}"]))
        PLAYING_NA = {"level popover"}                                 # the level control only exists while output is off (AE 7)
        for name, (op, cl, modal) in ops.items():
            if name in PLAYING_NA:
                continue
            try:
                if not live_alive():
                    ensure(page, ("1440x900", 1440, 900, 100)); start_live()
                ensure(page, ("1440x900", 1440, 900, 100)); op()
                sweep(page, "live TF", start_live, live_alive, OVERLAY_CONFIGS, name, op, modal)
                cl()
            except Exception as e:
                results.append(("live TF", name, "-", [f"overlay could not be opened while playing: {type(e).__name__}: {str(e)[:100]}"]))
        esc_stop(page, "live TF")
        for name, (op, cl, modal) in ops.items():
            if name in PLAYING_NA:
                continue
            try:
                ensure(page, ("1440x900", 1440, 900, 100))
                if output_state(page) == "playing":
                    page.get_by_test_id("stop").click()
                for d in page.get_by_role("dialog").all():
                    if d.is_visible():
                        page.keyboard.press("Escape")
                wait_idle(page, 15000); start_live(); op()
                esc_stop(page, f"live TF with {name} open", focus_text=False)
                still = page.get_by_role("dialog").count() and page.get_by_role("dialog").first.is_visible() if name == "rename dialog" else \
                    page.get_by_test_id("help-panel").is_visible() if name == "help drawer" else False
                if still:
                    esc_results.append((f"Esc closes the {name}", False, "still open after Esc"))
                cl()
            except Exception as e:
                esc_results.append((f"live TF with {name} open", False, f"{type(e).__name__}: {str(e)[:100]}"))
        page.evaluate("document.documentElement.style.fontSize = ''")
        browser.close()

    # ---------------------------------------------------------------------------------------- report
    n = len(results); bad = [r for r in results if r[3]]
    print(f"\nD-051 STOP matrix: {n - len(bad)}/{n} inspections clean, {len(bad)} with problems ({time.time() - t0:.0f} s)")
    groups = defaultdict(list)
    for st, ov, cfg, probs in bad:
        for pr in probs:
            key = re.sub(r"\d+(\.\d+)?", "#", pr)[:90]
            groups[key].append(f"{st}/{ov}/{cfg}")
    for key, where in sorted(groups.items(), key=lambda kv: -len(kv[1])):
        states = sorted({w.split("/")[0] + ("/" + w.split("/")[1] if w.split("/")[1] != "none" else "") for w in where})
        print(f"FAIL  [{len(where)}×] {key}\n        states: {', '.join(states[:8])}{' …' if len(states) > 8 else ''}\n        e.g. {', '.join(where[:4])}")
    esc_bad = [e for e in esc_results if not e[1]]
    print(f"Esc: {len(esc_results) - len(esc_bad)}/{len(esc_results)} stops OK" + "".join(f"\nFAIL  Esc: {l} — {d}" for l, _, d in esc_bad))
    for n in NOTES:
        print(f"NOTE  {n}")
    print("NOT COVERED: preview and verify playing states (need a design / supervised mode)")
    os.makedirs("tests/reports/e2e/stop-matrix", exist_ok=True)
    with open("tests/reports/e2e/stop-matrix/results.tsv", "w") as fh:     # every inspection, for the before/after diff
        fh.write("state\toverlay\tconfig\tok\tproblems\n")
        for st, ov, cfg, probs in results:
            fh.write(f"{st}\t{ov}\t{cfg}\t{'1' if not probs else '0'}\t{' | '.join(probs)}\n")
    print("full table: tests/reports/e2e/stop-matrix/results.tsv")
    return 1 if bad or esc_bad else 0


if __name__ == "__main__":
    sys.exit(main())
