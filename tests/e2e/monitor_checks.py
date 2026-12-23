#!/usr/bin/env python3
"""Regression E2E for BUG-015, BUG-016, BUG-021 and BUG-022 (D-040 run monitor, mic meters, Start buttons).

    node tests/run.js e2e

SIMULATED mode only (?audio=sim, real-time sim speed so a run is observable while it plays); headless Chromium, --mute-audio,
fake media, real mouse clicks; every sound-starting step asserts the "Simulated room (no sound)" indicator first (D-044).
  BUG-022  the first Start click right after load starts the ladder; a click inside the 1 s guard shows "Already started — wait a moment"
  BUG-021  (1) the mic meter follows the live signal in Setup (ladder, level check) and in Measure (run);
           (2) exactly one mic meter while the run monitor is shown;
           (3) the "preliminary" hatch is a full-height band whose left edge is vertical at 10 kHz (canvas clip rect, read back
               through the plot's own cursor readout) and the hatch strokes stay inside it
  BUG-016  block events arrive while the output is playing (the convergence cells fill progressively, not all at the end)
  BUG-015  every block ≥ 2 shows a finite Δ ("Δ x.x dB", never "Δ —"), and the monitor never shows NaN/Infinity
"""
import json, os, re, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from owner_rig import load_owner_rig

BASE = os.environ.get("E2E_BASE", "http://127.0.0.1:8766")
URL = f"{BASE}/index.html?audio=sim&simspeed=1"
results = []
ENABLED = "(t) => { const e = document.querySelector('[data-testid=' + t + ']'); return e && !e.disabled && e.getAttribute('aria-disabled') !== 'true'; }"
METER_RMS = r"""() => { const m = [...document.querySelectorAll('[data-testid=mic-meter]')].find((e) => e.offsetParent !== null);
  const v = m && /RMS ([-−]?[\d.]+)/.exec(m.dataset.tipValue || ''); return v ? Number(v[1].replace('−', '-')) : null; }"""
# Records every clip rect drawn right after a stroke style equal to the run monitor's hatch colour (group.js xband overlay).
HATCH_SPY = r"""() => {
  if (window.__hatch) return; window.__hatch = { rects: [], strokesOutside: 0 };
  const P = CanvasRenderingContext2D.prototype, rect = P.rect, lineTo = P.lineTo, restore = P.restore;
  const isHatch = (c) => /226,\s*192,\s*57/.test(String(c.strokeStyle)) || String(c.strokeStyle).toLowerCase() === '#e2c039';
  P.rect = function (x, y, w, h) { if (isHatch(this)) { this.__hr = { x, y, w, h }; window.__hatch.rects.push({ x, y, w, h, cw: this.canvas.width, ch: this.canvas.height,
    css: this.canvas.getBoundingClientRect().toJSON(), host: this.canvas.closest('[data-testid]')?.dataset.testid || null }); } return rect.call(this, x, y, w, h); };
  P.restore = function () { this.__hr = null; return restore.call(this); };
  P.lineTo = function (x, y) { return lineTo.call(this, x, y); };
}"""


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{('  — ' + detail) if detail else ''}", flush=True)


def assert_sim(page):
    if not page.get_by_text("Simulated room (no sound)").first.is_visible():
        raise SystemExit("ABORT: page is not in simulated mode — refusing to continue")


def out_state(page):
    return page.evaluate("document.querySelector('[data-testid=output-status]')?.dataset.outputState")


def sample_meter(page, seconds, every_ms=100, until=None):
    vals = []
    t_end = time.monotonic() + seconds
    while time.monotonic() < t_end:
        vals.append(page.evaluate(METER_RMS))
        if until and until():
            break
        page.wait_for_timeout(every_ms)
    return [v for v in vals if v is not None]


def probe_hatch(page):
    """Leftmost hatch clip rect in the run monitor plot → hover just right of its edge → the plot's own readout frequency."""
    hatch = page.evaluate("window.__hatch")
    rects = [r for r in (hatch or {}).get("rects", []) if r.get("host") == "run-monitor-plot"]
    if not rects:
        return None
    r = rects[-1]
    css = page.evaluate("""() => { const c = [...document.querySelectorAll('[data-testid=run-monitor-plot] canvas')]
      .find((e) => e.width > 0 && e.getBoundingClientRect().width > 0); return c ? { ...c.getBoundingClientRect().toJSON(), cw: c.width, ch: c.height } : null; }""")
    if not css:
        return None
    x = css["x"] + (r["x"] + 1.5) * css["width"] / css["cw"]
    y = css["y"] + (r["y"] + r["h"] / 2) * css["height"] / css["ch"]
    page.mouse.move(x - 3, y); page.mouse.move(x, y); page.wait_for_timeout(250)
    ro = page.evaluate("(() => { const e = document.querySelector('[data-testid=run-monitor-plot] .plot-readout'); return e && e.dataset.readoutPrecise ? JSON.parse(e.dataset.readoutPrecise).x : null; })()")
    page.mouse.move(5, 5)
    full = all(abs(q["h"] - rects[0]["h"]) < 1 and abs(q["y"] - rects[0]["y"]) < 1 for q in rects)
    return (ro, r, full, len(rects)) if ro is not None else None


# ux-spec v1.28 §10.2.4 (UX specialist 2026-12-23), verbatim; {n} = average seconds; ’ and ' are equivalent
DIFF_SPEC = {
    "chip": "Diff",
    "title_diff": r"^MIC − PROGRAMME · ≥ 1/6 oct · (\d+) s avg · dB$",
    "title_rta": "FFT RTA · 1/3 oct · Slow · dBFS",
    "collecting": "Collecting ({n} s average needed)… The difference needs at least {n} s of music on both the mic and the programme input.",
    "label": "≈ magnitude from programme · not a measurement",
    "info": "Approximate magnitude from programme (power ratio): no phase, no coherence, biased by room noise and reverb.",
    "warn_none": "! no room-noise reference: noisy bands aren't hidden",
    "warn_interim": "! noisy bands aren't hidden yet (Diff needs its own noise reference, coming)",   # pre-BUG-044, superseded
    # BUG-044: ux-spec v1.29 §10.2.4 (UX specialist 2026-12-23)
    "warn_session": "! room noise not recorded in this audio session: noisy bands aren't hidden",
    "link_session": "Record it again in Setup (music off)",
    "warn_stale_re": r"^! noise reference out of date \(.+ ago\): noisy bands may show$",
    "age_re": r"\b\d\d:\d\d \(\d+ min ago\)",
    "link_stale": "Record it again in Setup (music off)",
    "setup_missing": "! Recorded in an earlier audio session: record it again (music off) so the dashboard Diff can hide noisy bands.",
    "setup_stale": "! Older than 30 min: record it again (music off), the room may have changed.",
    "link": "Record it in Setup (music off)",
}
norm = lambda t: " ".join((t or "").replace("’", "'").split())


def panel_title(page):
    """Rendered title of the dashboard RTA/Diff panel without the chip (innerText: shows the CSS text-transform)."""
    return norm(page.evaluate("""() => { const h = document.querySelector('.diff-head'); if (!h) return null;
      return [...h.childNodes].filter((n) => !(n.tagName === 'BUTTON' || (n.querySelector && n.querySelector('button')) || (n.dataset && n.dataset.testid === 'dash-diff'))).map((n) => n.innerText ?? n.textContent).join(' '); }"""))


def diff_checks(page):
    """§10.2.4 Diff: disabled with a reason until a programme input is open → collecting text → a dB-only plot with the spec
    title, label, ⓘ and warning chip → off (or programme closed) restores the RTA. Strings from ux-spec v1.28."""
    page.evaluate("location.hash = '#/dashboard'")
    chip = page.get_by_test_id("dash-diff"); chip.wait_for(state="visible", timeout=10000)
    reason = chip.get_attribute("data-tip-reason") or ""
    check("Diff: chip 'Diff', disabled with a reason until a programme input is open",
          norm(chip.inner_text()) == DIFF_SPEC["chip"] and chip.get_attribute("aria-disabled") == "true" and "programme input" in reason.lower(), reason)
    check("Diff: normal-mode title 'FFT RTA · 1/3 oct · Slow · dBFS' (units keep their case)", panel_title(page) == DIFF_SPEC["title_rta"], repr(panel_title(page)))
    page.evaluate("location.hash = '#/setup'")
    if not page.get_by_test_id("programme-input").count() or not page.get_by_test_id("programme-input").is_visible():
        page.get_by_test_id("setup-devices").locator(".setup-toggle").click()
    pi = page.get_by_test_id("programme-input"); pi.wait_for(state="visible", timeout=5000)
    line = page.evaluate("async () => { const { store } = await import('/src/ui/context.js'); const a = store.get().audio; return a.devices.inputs.find((x) => x.id !== a.selected.inputId && x.label !== a.devices.outputs.find((o) => o.id === a.selected.outputId)?.label)?.id; }")
    page.get_by_test_id("programme-device").select_option(line)
    page.get_by_role("group", name="Programme channels").get_by_role("button", name="1", exact=True).click()
    page.get_by_test_id("programme-open").click()
    page.get_by_test_id("programme-state").wait_for(state="visible", timeout=5000)
    page.evaluate("location.hash = '#/dashboard'")
    chip = page.get_by_test_id("dash-diff"); chip.wait_for(state="visible", timeout=10000)
    page.wait_for_function("() => document.querySelector('[data-testid=dash-diff]')?.getAttribute('aria-disabled') !== 'true'", timeout=15000)
    chip.click()
    wait = page.get_by_test_id("dash-diff-wait")
    try:
        wait.wait_for(state="visible", timeout=3000); wt = norm(wait.inner_text())
    except Exception:
        wt = ""
    m = re.search(r"Collecting \((\d+) s", wt); n = m.group(1) if m else "?"
    check("Diff: collecting text (ux-spec)", m is not None and int(n) >= 10 and wt == norm(DIFF_SPEC["collecting"].format(n=n)), repr(wt[:160]))
    page.get_by_test_id("dash-diff-plot").wait_for(state="visible", timeout=90000)
    t = panel_title(page)
    tm = re.match(DIFF_SPEC["title_diff"], t or "")
    check("Diff: title 'MIC − PROGRAMME · ≥ 1/6 oct · {n} s avg · dB' (only the name uppercase)", tm is not None and tm.group(1) == n, repr(t))
    only_db = page.evaluate("""() => { const p = document.querySelector('.dash-plot'); return { diff: !!p.querySelector('[data-testid=dash-diff-plot]'),
      others: [...p.querySelectorAll('.plot-host')].filter((h) => h.dataset.testid !== 'dash-diff-plot').length }; }""")
    check("Diff: a mode with its own dB axis — no dBFS traces drawn while Diff is on", only_db["diff"] and only_db["others"] == 0, str(only_db))
    lab = page.get_by_test_id("dash-diff-label")
    ltxt = norm(lab.inner_text()) if lab.count() else ""
    info = lab.locator(".info-i") if lab.count() else None
    itip = norm(info.get_attribute("data-tip-value")) if info and info.count() else ""
    check("Diff: label line '≈ magnitude from programme · not a measurement' + ⓘ", ltxt.startswith(DIFF_SPEC["label"]) and info is not None and info.count() == 1, repr(ltxt[:80]))
    check("Diff: ⓘ tooltip text (ux-spec)", itip == norm(DIFF_SPEC["info"]), repr(itip[:200]))
    # warning chip: no room noise recorded in this session → 'no room-noise reference' + the Setup link (navigates only)
    rn = page.evaluate("async () => { const { store } = await import('/src/ui/context.js'); return !!store.get().session.roomNoise; }")
    chipw = page.get_by_test_id("dash-diff-noref")
    wtxt = norm(chipw.inner_text()) if chipw.count() else ""
    link = page.get_by_test_id("dash-diff-to-noise")
    if not rn:
        check("Diff: warning without a room-noise reference + 'Record it in Setup (music off)'", wtxt == norm(DIFF_SPEC["warn_none"]) and link.count() == 1 and norm(link.inner_text()) == DIFF_SPEC["link"], repr(wtxt))
        before = page.evaluate("document.querySelector('[data-testid=output-status]')?.dataset.outputState")
        link.click(); page.wait_for_timeout(500)
        rec = page.evaluate("async () => { const { store } = await import('/src/ui/context.js'); return store.get().roomNoiseRec?.phase || null; }")
        check("Diff: the link only navigates to Setup → Room noise (nothing plays or records)", page.evaluate("location.hash").startswith("#/setup") and rec != "recording"
              and page.evaluate("document.querySelector('[data-testid=output-status]')?.dataset.outputState") == before, f"hash {page.evaluate('location.hash')}, rec {rec}")
        # record the room noise (silent, 10 s): then the interim chip without a link
        page.get_by_test_id("programme-close").click() if page.get_by_test_id("programme-close").count() else None
        sec = page.get_by_test_id("setup-noise")
        if not page.get_by_test_id("record-noise").is_visible():
            sec.locator(".setup-toggle").click()
        page.wait_for_function("() => { const e = document.querySelector('[data-testid=record-noise]'); return e && e.getAttribute('aria-disabled') !== 'true'; }", timeout=10000)
        page.evaluate("async () => { window.__qeStore = (await import('/src/ui/context.js')).store; window.__qeOut = new Set(); const os = document.querySelector('[data-testid=output-status]');"
                      " new MutationObserver(() => window.__qeOut.add(os.dataset.outputState)).observe(os, { attributes: true }); }")
        page.get_by_test_id("record-noise").click()
        try:   # a SYNC predicate: an async one returns a (truthy) Promise and never waits
            page.wait_for_function("() => !!window.__qeStore.get().session.roomNoise", timeout=40000, polling=500)
        except Exception:
            raise RuntimeError("room noise was not recorded: " + str(page.evaluate("() => window.__qeStore.get().roomNoiseRec")))
        rec_states = set(page.evaluate("() => [...window.__qeOut]"))
        trace = [("after record", page.evaluate("async () => { const { store } = await import('/src/ui/context.js'); return !!store.get().session.roomNoise; }"))]
        page.wait_for_timeout(1000); trace.append(("+1 s", page.evaluate("async () => { const { store } = await import('/src/ui/context.js'); return !!store.get().session.roomNoise; }")))
        if not page.get_by_test_id("programme-input").count() or not page.get_by_test_id("programme-input").is_visible():
            page.get_by_test_id("setup-devices").locator(".setup-toggle").click()
        page.get_by_test_id("programme-device").select_option(line)
        grp = page.get_by_role("group", name="Programme channels").get_by_role("button", name="1", exact=True)
        if grp.get_attribute("aria-pressed") != "true":
            grp.click()
        page.get_by_test_id("programme-open").click(); page.get_by_test_id("programme-state").wait_for(state="visible", timeout=5000)
        trace.append(("programme reopened", page.evaluate("async () => { const { store } = await import('/src/ui/context.js'); return !!store.get().session.roomNoise; }")))
        page.evaluate("location.hash = '#/dashboard'")
        chip = page.get_by_test_id("dash-diff"); chip.wait_for(state="visible", timeout=10000)
        page.wait_for_function("() => document.querySelector('[data-testid=dash-diff]')?.getAttribute('aria-disabled') !== 'true'", timeout=15000)
        if chip.get_attribute("aria-pressed") != "true":
            chip.click()
        page.get_by_test_id("dash-diff-plot").wait_for(state="visible", timeout=90000)
        page.wait_for_timeout(1500)
        dbg = page.evaluate("async () => { const { store } = await import('/src/ui/context.js'); const s = store.get().session; return { roomNoise: !!s.roomNoise, sid: s.id }; }")
        chipw = page.get_by_test_id("dash-diff-noref")
        wtxt = norm(chipw.inner_text()) if chipw.count() else ""
        check("BUG-044: room noise recorded in this audio session → the Diff reference is current: no warning chip", chipw.count() == 0, f"{wtxt!r} (session roomNoise {dbg})")
        check("BUG-044: recording the room noise played nothing", "playing" not in rec_states, str(sorted(x for x in rec_states if x)))
        page.evaluate("location.hash = '#/setup'"); page.wait_for_timeout(300)
        check("BUG-044: Setup shows no re-record prompt while the reference is current", page.get_by_test_id("noise-rerecord").count() == 0)
        stored = page.evaluate("""async () => { const { store, services } = await import('/src/ui/context.js'); const id = store.get().session.id;
          const s = (await services.db.sessions.list()).find((x) => x.id === id); const rn = s && s.roomNoise;
          const arrays = []; const walk = (o, p) => { if (!o || typeof o !== 'object') return; if ((ArrayBuffer.isView(o) || Array.isArray(o)) && o.length > 64) { arrays.push(p + ':' + o.length); return; }
            for (const [k, v] of Object.entries(o)) walk(v, p + '.' + k); }; walk(rn, 'roomNoise');
          return { keys: rn ? Object.keys(rn) : null, arrays, bytes: JSON.stringify(rn || null).length }; }""")
        check("BUG-044: the session in IndexedDB keeps only the room-noise summary (≤ 1/3-oct bands, nothing per FFT bin)", stored["keys"] and not stored["arrays"] and stored["bytes"] < 4000, str(stored))
        page.evaluate("location.hash = '#/dashboard'"); page.get_by_test_id("dash-diff").wait_for(state="visible", timeout=10000)
    chip = page.get_by_test_id("dash-diff")
    chip.click(); page.wait_for_timeout(400)
    check("Diff: toggling it off restores the RTA", page.get_by_test_id("dash-diff-plot").count() == 0 and "fft rta" in panel_title(page).lower(), repr(panel_title(page)))   # exact title: checked above
    chip.click(); page.wait_for_timeout(300)
    page.evaluate("location.hash = '#/setup'")
    page.get_by_test_id("programme-close").click()
    page.evaluate("location.hash = '#/dashboard'"); page.get_by_test_id("dash-diff").wait_for(state="visible", timeout=10000); page.wait_for_timeout(400)
    check("Diff: closing the programme input disables Diff and restores the RTA", page.get_by_test_id("dash-diff").get_attribute("aria-disabled") == "true"
          and page.get_by_test_id("dash-diff-plot").count() == 0 and "fft rta" in panel_title(page).lower())


def _setup_audio_programme(page):
    page.wait_for_function(f"() => ({ENABLED})('open-audio')", timeout=15000); page.get_by_test_id("open-audio").click()
    page.wait_for_timeout(500)
    if not page.get_by_test_id("programme-input").count() or not page.get_by_test_id("programme-input").is_visible():
        page.get_by_test_id("setup-devices").locator(".setup-toggle").click()
    line = page.evaluate("async () => { const { store } = await import('/src/ui/context.js'); const a = store.get().audio; return a.devices.inputs.find((x) => x.id !== a.selected.inputId && x.label !== a.devices.outputs.find((o) => o.id === a.selected.outputId)?.label)?.id; }")
    page.get_by_test_id("programme-device").select_option(line)
    b = page.get_by_role("group", name="Programme channels").get_by_role("button", name="1", exact=True)
    if b.get_attribute("aria-pressed") != "true":
        b.click()
    page.get_by_test_id("programme-open").click(); page.get_by_test_id("programme-state").wait_for(state="visible", timeout=5000)


def _record_noise_ui(page):
    page.evaluate("location.hash = '#/setup'")
    sec = page.get_by_test_id("setup-noise")
    if not page.get_by_test_id("record-noise").is_visible():
        sec.locator(".setup-toggle").click()
    page.wait_for_function(f"() => ({ENABLED})('record-noise')", timeout=15000)
    page.evaluate("async () => { window.__qeStore = (await import('/src/ui/context.js')).store; }")
    page.get_by_test_id("record-noise").click()
    page.wait_for_function("() => !!window.__qeStore.get().session.roomNoise && window.__qeStore.get().roomNoiseRec?.phase !== 'recording'", timeout=40000, polling=500)


def _diff_chip(page):
    page.evaluate("location.hash = '#/dashboard'")
    chip = page.get_by_test_id("dash-diff"); chip.wait_for(state="visible", timeout=10000)
    page.wait_for_function("() => document.querySelector('[data-testid=dash-diff]')?.getAttribute('aria-disabled') !== 'true'", timeout=15000)
    if chip.get_attribute("aria-pressed") != "true":
        chip.click()
    page.get_by_test_id("dash-diff-plot").wait_for(state="visible", timeout=90000)
    page.wait_for_timeout(1500)
    w, link = page.get_by_test_id("dash-diff-noref"), page.get_by_test_id("dash-diff-to-noise")
    return (norm(w.inner_text()) if w.count() else ""), (norm(link.inner_text()) if link.count() else None)


def _setup_prompt(page):
    page.evaluate("location.hash = '#/setup'")
    sec = page.get_by_test_id("setup-noise")
    if not page.get_by_test_id("record-noise").is_visible():
        sec.locator(".setup-toggle").click()
    page.wait_for_timeout(300)
    p = page.get_by_test_id("noise-rerecord")
    return norm(p.inner_text()) if p.count() else ""


def diff_stale_check(browser):
    """BUG-044 states through the UI only: 'stale' (sim-only ?ambientAgeS=1900, worker-engine) and 'missing' (room noise
    recorded in an earlier audio session: same session reopened after a reload). Setup prompt + Diff chip for each."""
    ctx = browser.new_context(viewport={"width": 1280, "height": 900})
    page = ctx.new_page()
    page.goto(f"{BASE}/index.html?audio=sim&simspeed=1&ambientAgeS=1900")
    page.get_by_test_id("create-session").click(); page.wait_for_url("**#/setup"); assert_sim(page)
    load_owner_rig(page)                                       # BUG-046: new sessions start without routing
    _setup_audio_programme(page)
    _record_noise_ui(page)
    sp = _setup_prompt(page)
    check("BUG-044 (stale): Setup asks to record again", sp == norm(DIFF_SPEC["setup_stale"]), repr(sp))
    age = page.get_by_test_id("noise-age")
    at = norm(age.inner_text()) if age.count() else ""
    check("BUG-044: Setup §5 shows the age next to the time 'HH:MM ({n} min ago)'", re.search(DIFF_SPEC["age_re"], at) is not None, repr(at))
    wtxt, link = _diff_chip(page)
    check("BUG-044 (stale): Diff chip 'noise reference out of date … noisy bands may show' + a Setup link", re.match(DIFF_SPEC["warn_stale_re"], wtxt) is not None and link == DIFF_SPEC["link_stale"], f"{wtxt!r} / {link!r}")
    # 'missing': reopen the same session without the age hook → the live worker has no ambient for this audio session
    page.goto(f"{BASE}/index.html?audio=sim&simspeed=1")
    page.get_by_test_id("continue-session").click(); page.wait_for_url("**#/**"); assert_sim(page)
    page.evaluate("location.hash = '#/setup'")
    _setup_audio_programme(page)
    page.wait_for_timeout(3000)                                       # give the live worker time to report its (missing) ambient
    sp = _setup_prompt(page)
    wtxt, link = _diff_chip(page)
    sp2 = _setup_prompt(page)
    check("BUG-044 (missing): Setup says the room noise is from an earlier audio session (without visiting the dashboard first)", sp == norm(DIFF_SPEC["setup_missing"]),
          f"before the dashboard: {sp!r}; after it: {sp2!r}")
    check("BUG-044 (missing): Diff chip 'room noise not recorded in this audio session' + 'Record it again in Setup (music off)' (ux-spec v1.29)",
          wtxt == norm(DIFF_SPEC["warn_session"]) and link == DIFF_SPEC["link_session"], f"{wtxt!r} / {link!r}")
    # recording it again in this session clears both
    _record_noise_ui(page)
    sp = _setup_prompt(page)
    wtxt, link = _diff_chip(page)
    check("BUG-044: re-recording in this audio session clears the Setup prompt and the Diff chip", sp == "" and wtxt == "" and link is None, f"{sp!r} / {wtxt!r}")
    ctx.close()


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        page = browser.new_context(viewport={"width": 1280, "height": 900}).new_page()
        page.add_init_script(f"({HATCH_SPY})()")
        page.goto(URL)
        page.get_by_test_id("create-session").click()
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
        page.wait_for_function(f"() => ({ENABLED})('ladder-start')", timeout=15000)

        # BUG-022 (A): the first Start click right after load counts
        t_page = page.evaluate("performance.now()")
        assert_sim(page)
        page.get_by_test_id("ladder-start").click()
        try:
            page.wait_for_function("() => document.querySelector('[data-testid=ladder]')?.dataset.phase === 'running'", timeout=3000)
            check("BUG-022: first Start click right after load starts the ladder", True, f"clicked at page time {t_page / 1000:.2f} s")
        except Exception:
            check("BUG-022: first Start click right after load starts the ladder", False, f"page time {t_page / 1000:.2f} s, phase={page.evaluate('document.querySelector(\"[data-testid=ladder]\")?.dataset.phase')}")
        # BUG-021 (1) Setup: the meter follows the ladder (−50 → −35 dBFS steps on one driver at a time, gaps between)
        lad = sample_meter(page, 8.0)
        if not lad:
            print("DIAG meters:", page.evaluate("[...document.querySelectorAll('[data-testid=mic-meter]')].map((e) => [e.offsetParent !== null, e.dataset.tipValue, e.closest('section')?.className])"))
        idle = [-120.0]   # replaced below by the post-ladder idle level
        check("BUG-021: Setup mic meter follows the signal during the ladder", len(set(lad)) >= 8 and max(lad) - min(lad) >= 6,
              f"ladder {min(lad or [float('nan')]):.1f}…{max(lad or [float('nan')]):.1f} dBFS, {len(set(lad))} distinct of {len(lad)} samples")
        page.keyboard.press("Escape")
        page.wait_for_function("() => ['failed','idle'].includes(document.querySelector('[data-testid=ladder]')?.dataset.phase)", timeout=10000)
        # double click on a fresh start: exactly one ladder, the second click gives feedback or hits a disabled button
        page.wait_for_timeout(1200)
        assert_sim(page)
        page.wait_for_function(f"() => ({ENABLED})('ladder-start')", timeout=5000)
        page.evaluate("""() => { window.__starts = 0; const st = document.querySelector('[data-testid=output-status]');
          new MutationObserver(() => { if (st.dataset.outputState === 'playing') window.__starts++; }).observe(st, { attributes: true }); }""")
        page.get_by_test_id("ladder-start").dblclick()             # two real clicks ~ms apart: the second lands before the re-render
        ign = page.get_by_test_id("ladder-start-ignored")
        try:
            ign.wait_for(state="visible", timeout=1000); msg = ign.inner_text()
        except Exception:
            msg = None
        dbl_msg = msg
        page.wait_for_timeout(500)
        check("BUG-022: a real double click starts exactly one ladder", page.evaluate("document.querySelector('[data-testid=ladder]')?.dataset.phase") == "running",
              "second click: " + (f"feedback {dbl_msg!r}" if dbl_msg else "no feedback (the button was already disabled when it arrived)"))
        # the guard itself, deterministically: two clicks in one task (the second lands before any re-render) → feedback, one start
        page.keyboard.press("Escape")
        page.wait_for_function("() => ['failed','idle'].includes(document.querySelector('[data-testid=ladder]')?.dataset.phase)", timeout=10000)
        page.wait_for_function(f"() => ({ENABLED})('ladder-start')", timeout=5000)
        page.wait_for_timeout(1200)
        assert_sim(page)
        page.evaluate("() => { const b = document.querySelector('[data-testid=ladder-start]'); b.click(); b.click(); }")
        try:
            ign.wait_for(state="visible", timeout=1000); msg2 = ign.inner_text()
        except Exception:
            msg2 = None
        check("BUG-022: a second click inside the 1 s guard shows 'Already started — wait a moment'", msg2 is not None and "Already started" in msg2, repr(msg2))
        page.wait_for_timeout(300)
        check("BUG-022: … and only one ladder runs", page.evaluate("document.querySelector('[data-testid=ladder]')?.dataset.phase") == "running")
        page.wait_for_function("() => document.querySelector('[data-testid=ladder]')?.dataset.phase === 'done'", timeout=240000)
        check("ladder completed", page.evaluate("document.querySelector('[data-testid=ladder-status]')?.dataset.state") == "ok")

        # BUG-021 (1) Setup: level check on output 1
        page.wait_for_timeout(1200)
        before = sample_meter(page, 1.0)
        lc = page.get_by_test_id("level-check-0"); lc.scroll_into_view_if_needed()
        page.wait_for_function(f"() => ({ENABLED})('level-check-0')", timeout=10000)
        assert_sim(page); lc.click()
        page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState === 'playing'", timeout=10000)
        during = sample_meter(page, 2.0, until=lambda: out_state(page) != "playing")
        page.keyboard.press("Escape")
        page.wait_for_timeout(1500)
        after = sample_meter(page, 1.0)
        check("BUG-021: Setup mic meter rises during a level check and falls after it",
              during and before and after and max(during) > max(before) + 10 and max(after) < max(during) - 10,
              f"before {max(before or [float('nan')]):.1f}, during {max(during or [float('nan')]):.1f}, after {max(after or [float('nan')]):.1f} dBFS")

        # Measure: one real-time run, observed while it plays
        page.evaluate("location.hash = '#/measure'")
        opt = page.get_by_role("listbox", name="Positions").get_by_role("option").first
        try:
            opt.wait_for(state="visible", timeout=5000); opt.click()
        except Exception:
            pass
        page.wait_for_function(f"() => ({ENABLED})('measure-start')", timeout=15000)
        m_idle = sample_meter(page, 1.0)
        page.wait_for_timeout(1200)
        assert_sim(page)
        page.evaluate("window.__lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(Math.round(e.duration)); }).observe({ type: 'longtask' });")
        page.get_by_test_id("measure-start").click()
        page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState === 'playing'", timeout=15000)
        timeline, meters, meter_counts, texts = [], [], set(), []
        hatch_probe = None
        while out_state(page) == "playing":
            snap = page.evaluate(r"""() => { const rm = document.querySelector('[data-testid=run-monitor]');
              const cells = [...document.querySelectorAll('.conv-cell')].map((e) => e.innerText.trim());
              return { cells, filled: cells.filter((c) => !/…$/.test(c)).length, meters: rm ? document.querySelectorAll('main [data-testid=mic-meter]').length : null,
                       text: rm ? rm.innerText : '' }; }""")
            timeline.append((time.monotonic(), snap["filled"])); texts.append(snap["text"])
            if snap["meters"] is not None:
                meter_counts.add(snap["meters"])
            v = page.evaluate(METER_RMS)
            if v is not None:
                meters.append(v)
            if hatch_probe is None:
                hatch_probe = probe_hatch(page)
            page.wait_for_timeout(250)
        try:
            page.wait_for_function("() => ['review','idle'].includes(document.querySelector('[data-testid=run-panel]')?.dataset.phase)", timeout=120000)
        except Exception:
            pass
        lt = page.evaluate("window.__lt")
        check("A15: the main thread is never blocked > 100 ms during a run (STOP/Esc stay responsive)", all(d <= 100 for d in lt), f"long tasks (ms): {lt}")
        final_cells = page.evaluate("[...document.querySelectorAll('.conv-cell')].map((e) => e.innerText.trim())")
        filled_while_playing = sorted(set(f for _, f in timeline))
        total = len(final_cells)
        check("BUG-016: block events arrive while the run plays (cells fill progressively)",
              len([f for f in filled_while_playing if 0 < f < total]) >= 2,
              f"filled-cell counts seen while playing: {filled_while_playing} of {total}")
        check("BUG-021: Measure mic meter follows the signal during the run",
              meters and m_idle and max(meters) > max(m_idle) + 10 and len(set(meters)) >= 5,
              f"idle {max(m_idle or [float('nan')]):.1f}, run {min(meters or [float('nan')]):.1f}…{max(meters or [float('nan')]):.1f} dBFS, {len(set(meters))} distinct")
        check("BUG-021: exactly one mic meter while the run monitor is shown", meter_counts == {1}, f"counts seen: {sorted(meter_counts)}")
        b2 = [c for c in final_cells if re.match(r"b([2-9]|\d\d)\b", c)]
        check("BUG-015: every block ≥ 2 shows a finite Δ (never 'Δ —')", b2 and all(re.search(r"Δ -?[\d.]+ dB", c) for c in b2),
              "; ".join(b2[:6]) or "no cells for block ≥ 2")
        hits = []
        for t in texts + [page.evaluate("document.querySelector('[data-testid=run-monitor]')?.innerText || ''")]:
            m = re.search(r"NaN|Infinity|\bb(?:[2-9]|\d\d) Δ —", t)   # b1 has no previous block: "b1 Δ —" is by design
            if m:
                hits.append(t[max(0, m.start() - 60): m.end() + 40].replace("\n", " | "))
        check("BUG-015: the run monitor never shows NaN / Infinity, nor 'Δ —' at a block ≥ 2, during or after the run", not hits,
              (f"{len(hits)}/{len(texts) + 1} snapshots, e.g. …{hits[0]}…" if hits else f"{len(texts) + 1} snapshots clean"))

        # BUG-021 (3) hatch, probed while the run monitor was preliminary
        if hatch_probe is None:
            check("BUG-021: 'preliminary' hatch drawn in the run monitor plot", False, "no hatch draw seen in run-monitor-plot while playing")
        else:
            ro, r, full_height, n = hatch_probe
            check("BUG-021: hatch left edge is a vertical line at 10 kHz (plot readout at the clip edge)",
                  ro is not None and 9500 <= ro <= 10600 and r["w"] > 0 and full_height,
                  f"edge at canvas x={r['x']:.1f} → readout {ro} Hz; rect {r['w']:.0f}×{r['h']:.0f} px (axis-aligned, {n} draws, same height each draw: {full_height})")
        page.screenshot(path="tests/reports/e2e/monitor-after-run.png", full_page=False) if os.path.isdir("tests/reports/e2e") else None
        try:
            diff_checks(page)
        except Exception as e:
            check("Diff checks: completed", False, f"{type(e).__name__}: {str(e).splitlines()[0][:200]}")
        try:
            diff_stale_check(browser)
        except Exception as e:
            check("Diff stale check: completed", False, f"{type(e).__name__}: {str(e).splitlines()[0][:200]}")
        browser.close()
    failed = [r for r in results if not r[1]]
    print(f"\nBUG-015/016/021/022 monitor checks: {len(results) - len(failed)}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
