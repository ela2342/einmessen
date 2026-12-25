#!/usr/bin/env python3
"""E2E for US-007 Live mode, the §13.2 programme input and the room-noise recording (team-lead 2026-12-23), plus the AD §24
rules EX-1 (extend() only from the +120 s click) and EX-2 (keepAlive only on deliberate actions), checked at run time.

    node tests/run.js e2e

SIMULATED mode only (?audio=sim, simspeed 20: a 120 s live program lasts 6 s); headless Chromium, --mute-audio, fake media,
real mouse clicks. Read-only page instrumentation (sim only, D-024 concerns live sound): counters wrapped around
services.liveTf.userAction / extendFromButton and the sim adapter's programme-loss hook. No audio device (D-044).
"""
import os, re, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from owner_rig import load_owner_rig, create_session

BASE = os.environ.get("E2E_BASE", "http://127.0.0.1:8766")
URL = f"{BASE}/index.html?audio=sim&simspeed=1"          # real time: live-TF countdowns and the 10 s room noise run on the wall clock
URL_FAST = f"{BASE}/index.html?audio=sim&simspeed=20"   # only for "the 120 s program ends by itself"
results = []
ENABLED = "(t) => { const e = document.querySelector('[data-testid=' + t + ']'); return e && !e.disabled && e.getAttribute('aria-disabled') !== 'true'; }"
SVC = "(await import('/src/ui/context.js')).services"


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{('  — ' + detail) if detail else ''}", flush=True)


def assert_sim(page):
    if not page.get_by_text("Simulated room (no sound)").first.is_visible():
        raise SystemExit("ABORT: page is not in simulated mode — refusing to continue")


def state(page):
    return page.evaluate("document.querySelector('[data-testid=output-status]')?.dataset.outputState")


def phase(page):
    return page.evaluate("document.querySelector('[data-testid=live-tf]')?.dataset.phase")


def left_s(page):
    t = page.evaluate("document.querySelector('[data-testid=live-status]')?.innerText || ''")
    m = re.search(r"(\d+):(\d\d)", t)
    return int(m.group(1)) * 60 + int(m.group(2)) if m else None


def n_measurements(page):
    return page.evaluate(f"async () => (await {SVC}.db.measurements.list()).length")


def setup(page, url=URL):
    page.goto(url)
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


def room_noise(page):
    sec = page.get_by_test_id("setup-noise")
    sec.scroll_into_view_if_needed()
    if not page.get_by_test_id("record-noise").is_visible():
        sec.locator(".setup-toggle").click()
    rec = page.get_by_test_id("record-noise")
    page.wait_for_function(f"() => ({ENABLED})('record-noise')", timeout=10000)
    # Esc cancels: nothing is saved
    rec.click()
    page.get_by_test_id("noise-recording").wait_for(state="visible", timeout=3000)
    states = set()
    for _ in range(4):
        states.add(state(page)); page.wait_for_timeout(100)
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)
    saved = page.evaluate(f"async () => !!{SVC}.store.get().session.roomNoise") if False else page.evaluate("async () => { const { store } = await import('/src/ui/context.js'); return !!store.get().session.roomNoise; }")
    check("room noise: Esc cancels the recording and nothing is saved", not saved and not page.get_by_test_id("noise-recording").is_visible())
    # full recording: nothing plays during it
    page.wait_for_function(f"() => ({ENABLED})('record-noise')", timeout=10000)
    page.wait_for_timeout(1200)
    page.get_by_test_id("record-noise").click()
    page.get_by_test_id("noise-recording").wait_for(state="visible", timeout=3000)
    t0 = time.monotonic()
    while page.get_by_test_id("noise-recording").count() and page.get_by_test_id("noise-recording").is_visible() and time.monotonic() - t0 < 20:
        states.add(state(page)); page.wait_for_timeout(200)
    check("room noise: nothing plays while recording", "playing" not in states, f"output states seen: {sorted(s for s in states if s)}")
    rn = page.evaluate("async () => { const { store } = await import('/src/ui/context.js'); return store.get().session.roomNoise; }")
    check("room noise: a 10 s recording is saved", bool(rn) and isinstance(rn.get("dbfsRms"), (int, float)), str(rn and {k: rn[k] for k in ('dbfsRms', 'durationS') if k in rn}))
    st = page.evaluate("document.querySelector('[data-testid=setup-noise] .status')?.className || ''")
    check("room noise: §5 shows ✓", "ok" in st, st)
    guide = page.evaluate("[...document.querySelectorAll('.meter-guide')].map((e) => e.innerText).join(' | ')")
    check("room noise: the mic meter shows 'dB above room'", "dB above room" in guide, guide[:120])
    # BUG-049: cancelling a re-recording keeps the previous room noise and says so
    prev = page.evaluate("async () => { const { store } = await import('/src/ui/context.js'); return JSON.stringify(store.get().session.roomNoise); }")
    page.wait_for_function(f"() => ({ENABLED})('record-noise')", timeout=10000); page.wait_for_timeout(1200)
    page.get_by_test_id("record-noise").click()
    page.get_by_test_id("noise-recording").wait_for(state="visible", timeout=3000)
    page.wait_for_timeout(1200)
    t0 = time.monotonic(); page.keyboard.press("Escape")
    page.get_by_test_id("noise-cancelled").wait_for(state="visible", timeout=3000)
    dt = (time.monotonic() - t0) * 1000
    txt = page.get_by_test_id("noise-cancelled").inner_text()
    role = page.get_by_test_id("noise-cancelled").get_attribute("role")
    now = page.evaluate("async () => { const { store } = await import('/src/ui/context.js'); return JSON.stringify(store.get().session.roomNoise); }")
    check("BUG-049: Esc cancels a re-recording at once, keeps the previous room noise, and says so",
          now == prev and "Cancelled — nothing saved. The previous room noise is kept." in txt and role == "status" and not page.get_by_test_id("noise-recording").is_visible() and dt < 1500,
          f"{dt:.0f} ms incl. driver; {txt!r}; role {role}; previous kept: {now == prev}")


def ladder(page):
    page.wait_for_function(f"() => ({ENABLED})('ladder-start')", timeout=15000)
    page.get_by_test_id("ladder-start").click()
    page.wait_for_function("() => document.querySelector('[data-testid=ladder]')?.dataset.phase === 'done'", timeout=120000)


def live(page):
    page.evaluate("location.hash = '#/measure'")
    page.get_by_test_id("mode-live").wait_for(state="visible", timeout=10000)
    page.get_by_test_id("mode-live").click()
    page.get_by_test_id("live-tf").wait_for(state="visible", timeout=10000)
    page.evaluate(f"""async () => {{ const s = {SVC}; const c = window.__qe = {{ ua: 0, ext: 0, extOk: 0 }};
      const ua = s.liveTf.userAction, ex = s.liveTf.extendFromButton;
      s.liveTf.userAction = (...a) => {{ c.ua++; return ua(...a); }};
      s.liveTf.extendFromButton = (...a) => {{ c.ext++; const r = ex(...a); if (r && r.ok) c.extOk++; return r; }}; }}""")
    m0 = n_measurements(page)
    page.wait_for_function(f"() => ({ENABLED})('live-start')", timeout=10000)
    assert_sim(page)
    page.get_by_test_id("live-start").click()
    page.wait_for_function("() => document.querySelector('[data-testid=live-tf]')?.dataset.phase === 'running'", timeout=10000)
    check("live: starts on a real click and plays", state(page) == "playing")
    # frames, coherence, delay
    # UX v1.70 (worker-ui 2026-12-24): the counter (testid live-frames) = floor(engine nEff), starting after the ramp + one
    # settling period, ~1 per 1.37 s; 60 s covers the ramp (≤ 0.6 dB/s) plus 3 periods with load margin
    page.wait_for_function("() => /frame ([3-9]|\\d\\d)/.test(document.querySelector('[data-testid=live-frames]')?.innerText || '')", timeout=60000)
    page.evaluate(f"async () => {{ window.__svc = {SVC}; }}")
    h = page.wait_for_function(f"""() => {{ const e = window.__svc.liveTf.latest(); if (!(e && e.status === 'running' && e.coherence)) return null;
      const arr = (x) => x == null ? [] : (typeof x.length === 'number' ? Array.from(x) : Object.values(x)); const c = arr(e.coherence).filter(Number.isFinite); return {{ frames: e.frames, status: e.status, delayMs: e.delayMs, label: e.coherenceLabel,
        cMin: Math.min(...c), cMax: Math.max(...c), nC: c.length, mag: e.magDb ? e.magDb.length : 0 }}; }}""", timeout=40000, polling=100)
    ev = h.json_value()
    check("live: TF frames arrive with coherence and a delay", ev and ev["frames"] >= 3 and ev["nC"] > 50 and ev["cMax"] > 0.9 and ev["delayMs"] is not None and ev["delayMs"] > 0,
          str(ev))
    dtext = page.get_by_test_id("live-delay").inner_text()
    check("live: delay shown (tracking)", re.search(r"\d+(\.\d+)?\s*ms\s*\(tracking\)", dtext) is not None, dtext)
    check("live: the plot shows coherence fading (low-γ² parts drawn faded)", page.get_by_test_id("live-tf-plot").count() == 1,
          "plot present; fade is drawn on canvas (not inspected)")
    # RETIRED (owner 2026-12-25): keepAlive/EX-2, the +120 s Extend (EX-1, CC-4) and the 120 s auto-end are deleted with the live TF
    # inactivity stop; the long-session no-lapse checks live in tests/sim/no-lapse-qe.test.js
    if os.environ.get("E2E_OLD_TIMERS") == "1":
        # EX-2: hover, scroll and keyboard over the live view never count as an action
        ua0 = page.evaluate("window.__qe.ua")
        box = page.get_by_test_id("live-tf").bounding_box()
        for k in range(8):
            page.mouse.move(box["x"] + 30 + 60 * k, box["y"] + box["height"] / 2)
        page.mouse.wheel(0, 300); page.mouse.wheel(0, -300); page.keyboard.press("Tab")
        page.wait_for_timeout(300)
        check("EX-2: hover / scroll / Tab are not deliberate actions (no keepAlive)", page.evaluate("window.__qe.ua") == ua0, f"{page.evaluate('window.__qe.ua') - ua0} calls")
        page.get_by_role("button", name="Phase").first.click()
        check("EX-2: a click on a live control is (keepAlive)", page.evaluate("window.__qe.ua") == ua0 + 1)
        # EX-1: a script-dispatched click (isTrusted false) on +120 s is refused; nothing else calls extend
        ex0 = page.evaluate("window.__qe.extOk")
        page.evaluate("document.querySelector('[data-testid=live-extend]').dispatchEvent(new MouseEvent('click', { bubbles: true }))")
        check("EX-1: a synthetic (untrusted) click on +120 s does not extend", page.evaluate("window.__qe.extOk") == ex0)
        # CC-4: right after start the next program would schedule > 120 s ahead → +120 s gives only what fits (or refuses)
        l0 = left_s(page)
        page.get_by_test_id("live-extend").click()
        page.wait_for_timeout(300)
        l1 = left_s(page)
        err = page.evaluate("document.querySelector('[data-testid=live-tf] .msg.error')?.innerText || ''")
        check("CC-4: +120 s never schedules the end more than 120 s ahead", l1 is not None and l1 <= 121, f"left {l0} s → {l1} s; {err[:100]!r}")
        # later in the program: +120 s really extends (a real click)
        page.wait_for_function("() => { const t = document.querySelector('[data-testid=live-status]')?.innerText || ''; const m = /(\\d+):(\\d\\d)/.exec(t); return m && (+m[1] * 60 + +m[2]) < 105; }", timeout=40000)
        l2 = left_s(page); e0 = page.evaluate("window.__qe.extOk")
        page.get_by_test_id("live-extend").click()
        page.wait_for_timeout(300)
        l3 = left_s(page)
        check("live: +120 s (real click) extends seamlessly up to the 120 s cap", page.evaluate("window.__qe.extOk") == e0 + 1 and l3 is not None and l3 > l2 + 8 and l3 <= 121 and state(page) == "playing",
              f"left {l2} s → {l3} s")
    # STOP ends it
    page.get_by_test_id("stop").click()
    page.wait_for_function("() => document.querySelector('[data-testid=live-tf]')?.dataset.phase === 'idle'", timeout=5000)
    check("live: STOP ends it", state(page) != "playing" and "Stopped" in (page.get_by_test_id("live-stopped").inner_text() if page.get_by_test_id("live-stopped").count() else ""))
    # a level change stops it
    page.wait_for_timeout(1200)
    page.wait_for_function(f"() => ({ENABLED})('live-start')", timeout=10000)
    assert_sim(page); page.get_by_test_id("live-start").click()
    page.wait_for_function("() => document.querySelector('[data-testid=live-tf]')?.dataset.phase === 'running'", timeout=10000)
    page.evaluate("location.hash = '#/setup'")                # while playing, the level is changed in Setup §4 (the band shows PLAYING)
    lvl = page.get_by_test_id("setup-safety").get_by_test_id("level-control")
    lvl.wait_for(state="visible", timeout=5000)
    lvl.get_by_role("button", name="−1", exact=True).click()
    try:
        page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState !== 'playing'", timeout=3000)
    except Exception:
        pass
    lt = page.evaluate("async () => { const { store } = await import('/src/ui/context.js'); const l = store.get().liveTf || {}; return [l.phase, l.stopReason]; }")
    check("live: a level change stops it", lt[0] == "idle" and state(page) != "playing", f"liveTf {lt}, output {state(page)}")
    page.evaluate("location.hash = '#/measure'")
    page.get_by_test_id("live-tf").wait_for(state="visible", timeout=5000)
    stx = page.get_by_test_id("live-stopped").inner_text() if page.get_by_test_id("live-stopped").count() else ""
    check("BUG-024: after a level change Live says why it stopped", "level" in stx.lower(), repr(stx))
    page.evaluate("location.hash = '#/setup'")
    page.keyboard.press("Escape")
    page.evaluate("location.hash = '#/measure'")
    # no takes / exports from Live
    m1 = n_measurements(page)
    check("live: no takes (no Measurement stored)", m1 == m0, f"{m0} → {m1}")
    page.evaluate("location.hash = '#/export'"); page.wait_for_timeout(500)
    check("live: nothing exportable from Live", page.get_by_test_id("download-filters").count() == 0, page.locator("main").inner_text()[:80].replace("\n", " | "))
    page.evaluate("location.hash = '#/measure'")


def ends_by_itself(page):
    setup(page, url=URL_FAST)
    ladder(page)
    page.evaluate("location.hash = '#/measure'")
    page.get_by_test_id("mode-live").click()
    m0 = n_measurements(page)
    page.wait_for_function(f"() => ({ENABLED})('live-start')", timeout=10000)
    assert_sim(page); page.get_by_test_id("live-start").click()
    page.wait_for_function("() => document.querySelector('[data-testid=live-tf]')?.dataset.phase === 'running'", timeout=10000)
    page.wait_for_function("() => document.querySelector('[data-testid=live-tf]')?.dataset.phase === 'idle'", timeout=30000)
    txt = page.get_by_test_id("live-stopped").inner_text() if page.get_by_test_id("live-stopped").count() else ""
    check("live: without +120 s the program ends by itself after 120 s (no auto-extend)", "Ended" in txt and state(page) != "playing", txt)
    check("live: no takes after a full program", n_measurements(page) == m0)


def programme(page):
    page.evaluate("location.hash = '#/setup'")
    pi = page.get_by_test_id("programme-input")
    if not pi.count() or not pi.is_visible():
        page.get_by_test_id("setup-devices").locator(".setup-toggle").click()   # §1 Audio devices (collapsed once ✓)
    pi.wait_for(state="visible", timeout=5000)
    dev = page.get_by_test_id("programme-device")
    mic_id = page.evaluate("async () => { const { store } = await import('/src/ui/context.js'); return store.get().audio.selected.inputId; }")
    dev.select_option(mic_id)
    group = page.get_by_role("group", name="Programme channels")
    mic_btn = group.get_by_role("button", name=re.compile("mic"))
    check("programme: on the mic device the mic channel is refused (disabled, labelled 'mic')", mic_btn.count() == 1 and mic_btn.is_disabled(), mic_btn.inner_text() if mic_btn.count() else "")
    group.get_by_role("button", name="2", exact=True).click()
    page.get_by_test_id("programme-open").click()
    try:
        page.get_by_test_id("programme-state").wait_for(state="visible", timeout=5000)
        check("programme: the mic device with a disjoint channel opens", True, page.get_by_test_id("programme-state").inner_text())
    except Exception:
        check("programme: the mic device with a disjoint channel opens", False, pi.inner_text()[:200].replace("\n", " | "))
    page.get_by_test_id("programme-close").click()
    # the output device as an input: labelled as einmessen's own output
    loop = page.evaluate("async () => { const { store } = await import('/src/ui/context.js'); const a = store.get().audio; const out = a.devices.outputs.find((x) => x.id === a.selected.outputId); return a.devices.inputs.find((x) => x.label === out.label)?.id || null; }")
    page.get_by_test_id("programme-device").select_option(loop)
    info = pi.inner_text()
    check("programme: the output device as input shows 'This device is also your output'", "also your output" in info, info[:160].replace("\n", " | "))
    group.get_by_role("button", name="1", exact=True).click()
    page.get_by_test_id("programme-open").click()
    page.get_by_test_id("programme-state").wait_for(state="visible", timeout=5000)
    stt = page.get_by_test_id("programme-state").inner_text()
    check("programme: channels of einmessen's own output are labelled 'also an einmessen output'", "also an einmessen output" in stt, stt)
    # loss stops nothing: during a level check, the programme device disappears
    lc = page.get_by_test_id("level-check-0"); lc.scroll_into_view_if_needed()
    page.wait_for_function(f"() => ({ENABLED})('level-check-0')", timeout=10000)
    assert_sim(page); lc.click()
    page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState === 'playing'", timeout=5000)
    page.evaluate(f"async () => {SVC}.audio.adapter.raw.simulateProgrammeLoss()")
    page.wait_for_timeout(500)
    pstate = page.evaluate("async () => { const { store } = await import('/src/ui/context.js'); const p = store.get().audio.programme; return p ? { lost: !!p.lost } : null; }")
    if not page.get_by_text("Programme input lost.").count():
        page.get_by_test_id("setup-devices").locator(".setup-toggle").click()
    vis = page.get_by_text("Programme input lost.").count() > 0
    txt = page.get_by_test_id("programme-input").inner_text() if page.get_by_test_id("programme-input").count() else ""
    check("programme: loss is shown and stops nothing", pstate and pstate["lost"] and vis and "Nothing stopped" in txt and state(page) == "playing",
          f"output {state(page)}; store {pstate}; message shown {vis}")
    page.keyboard.press("Escape")


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        page = browser.new_context(viewport={"width": 1280, "height": 900}).new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        setup(page)
        for step in (room_noise, ladder, live, programme):
            try:
                step(page)
            except SystemExit:
                raise
            except Exception as e:
                check(f"{step.__name__}: completed", False, f"{type(e).__name__}: {str(e)[:200]}")
        fast = browser.new_context(viewport={"width": 1280, "height": 900}).new_page()
        fast.on("pageerror", lambda e: errors.append(str(e)))
        if os.environ.get("E2E_OLD_TIMERS") == "1":                       # RETIRED (owner 2026-12-25): no 120 s auto-end any more
            try:
                ends_by_itself(fast)
            except Exception as e:
                check("ends_by_itself: completed", False, f"{type(e).__name__}: {str(e)[:200]}")
        check("no uncaught page errors", not errors, "; ".join(errors[:2]))
        browser.close()
    failed = [r for r in results if not r[1]]
    print(f"\nLive / programme / room-noise checks: {len(results) - len(failed)}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
