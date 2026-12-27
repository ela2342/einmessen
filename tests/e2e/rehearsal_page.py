#!/usr/bin/env python3
"""QE page rehearsal (team-lead 2026-12-24, before the owner's all-channel S1 rerun): the owner's EXACT flow through the PAGE in
SIMULATED mode — her session topology (L, R, Sub; protection HP 100/100/22, XO 200), level −30, the safety check, ONE pause-
panel attestation, the ladder over all channels + the joint step, then the measurement, take.verification 'verified' and the
result card.

    E2E_BASE=http://127.0.0.1:8768 python3 -I -B tests/e2e/rehearsal_page.py   (via the e2e tier's nix python + chromium)

Sim only (?audio=sim, headless, --mute-audio, fake devices); the "Simulated room (no sound)" indicator is asserted at every
step. The topology comes from a PRIVATE git-ignored fixture (tests/fixtures/private/owner-session-topology.json, a read-only
copy of her session without the confirmation bindings): skipped cleanly when it is missing. Agent clicks on the safety statements,
the protection confirms and the pause-panel attestation happen in the SIMULATOR only (never live, CLAUDE.md).
Each check prints PASS/FAIL; exit 1 on any failure.
"""
import json, os, re, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from owner_rig import create_session, _open_routing
import ui_gate as G

BASE = os.environ.get("E2E_BASE", "http://127.0.0.1:8766")
ROOM = os.environ.get("E2E_ROOM", "default")
AUDIO = os.environ.get("E2E_AUDIO", "sim")                      # 'sim' (SimAdapter) | 'loopback' (the real WebAudio adapter into an in-browser room)
# E2E_SIMSPEED=1 runs the sim in real time, so the UI's wall-clock timers (backstops) see real durations: BUG-108 hid at 20×
# a Continuous take needs simspeed 1 in the sim: at 20× the live worker starves (BUG-134) and the loop count never moves.
# So without an explicit E2E_SIMSPEED, Continuous runs at 1× and Blocks at 20× (the CI gate needs no setting of its own).
SIMSPEED = os.environ.get("E2E_SIMSPEED") or ("1" if os.environ.get("E2E_METHOD", "cont") == "cont" else "20")
# ux-spec v1.206 (ui-cont): "Method: Continuous · Blocks". E2E_METHOD=cont|blocks picks it when the page offers the choice
# (default cont, what she'll use); a continuous take runs until "Finish take", pressed after E2E_CONT_LOOPS loops (default 3).
METHOD = os.environ.get("E2E_METHOD", "cont")
CONT_LOOPS = int(os.environ.get("E2E_CONT_LOOPS", "3"))
URL = (f"{BASE}/index.html?audio=loopback&room={ROOM}&agent=1" if AUDIO == "loopback" else f"{BASE}/index.html?audio=sim&simspeed={SIMSPEED}&room={ROOM}")
FIX = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "fixtures", "private", "owner-session-topology.json")
# CI / public runs (worker-live's CI gate): E2E_TOPOLOGY=<path> to a neutral fixture, e.g. tests/fixtures/rew-reference-topology.json
# (a bare topology or {"topology": …}). Without it, the owner's git-ignored session topology.
TOPO_PATH = os.environ.get("E2E_TOPOLOGY") or FIX
OWNER_FIXTURE = not os.environ.get("E2E_TOPOLOGY")


SETUP_TOPO = {}                                                    # the topology this run uses (for the ladder-label check)


def load_topology():
    """→ the topology to rehearse with, or None if its file is missing (the caller SKIPs)."""
    if not os.path.exists(TOPO_PATH):
        return None
    with open(TOPO_PATH) as f:
        d = json.load(f)
    return d.get("topology", d) if isinstance(d, dict) else None


def driver_names(topo):
    return [d["name"] for d in topo.get("drivers", []) if d.get("name")]
LEVEL = -30
results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{('  — ' + detail) if detail else ''}", flush=True)


def tid(page, t):
    return page.get_by_test_id(t)


def assert_sim(page):
    marker = "Loopback test (no sound)" if AUDIO == "loopback" else "Simulated room (no sound)"
    if not page.get_by_text(marker).first.is_visible():
        raise SystemExit(f"ABORT: page is not in {AUDIO} mode (no '{marker}' banner) — refusing to continue")


ENABLED = "(t) => { const e = document.querySelector('[data-testid=' + t + ']'); return e && !e.disabled && e.getAttribute('aria-disabled') !== 'true'; }"
CTX = "(await import('/src/ui/context.js'))"

# AD (2026-12-25): "long-task max < 200 ms" doesn't prove "no heartbeat gap ≥ 200 ms" (back-to-back tasks, GC, rendering).
# Record the gate heartbeat SENDS themselves (the WebAudio adapter posts { type: 'heartbeat' } to the gate worklet every
# 50 ms): every postMessage of that type gets a performance.now() stamp. Real WebAudio path only (loopback / live).
HEARTBEAT_INIT = """(() => { window.__qeBeat = []; const P = MessagePort.prototype, orig = P.postMessage;
  P.postMessage = function (msg, ...rest) { if (msg && msg.type === 'heartbeat') window.__qeBeat.push(performance.now()); return orig.call(this, msg, ...rest); }; })();"""
HB_FAIL_MS, HB_WARN_P99_MS = 200, 120


def heartbeat_report(page, label):
    """Heartbeat send gaps while a programme plays → FAIL any gap ≥ 200 ms, WARN p99 ≥ 120 ms; INFO for the whole session."""
    beats = page.evaluate("() => window.__qeBeat || []"); pl = page.evaluate("() => window.__qePlay || []")
    if len(beats) < 3:
        print(f"INFO  heartbeat ({label}): {len(beats)} sends recorded (no WebAudio gate on this path)"); return None
    spans, start = [], None
    for t, k in pl + [[beats[-1] + 1, None]]:
        if k and start is None:
            start = t
        elif not k and start is not None:
            spans.append((start, t)); start = None
    gaps_all = [b - a for a, b in zip(beats, beats[1:])]
    gaps_play = [b - a for a, b in zip(beats, beats[1:]) if any(s0 <= a and b <= s1 for s0, s1 in spans)]
    def q(xs, p):
        xs = sorted(xs); return round(xs[min(len(xs) - 1, int(p * len(xs)))], 1) if xs else 0.0
    rep = {"sends": len(beats), "playGaps": len(gaps_play), "playMax": round(max(gaps_play), 1) if gaps_play else 0.0,
           "playP99": q(gaps_play, 0.99), "allMax": round(max(gaps_all), 1), "allP99": q(gaps_all, 0.99)}
    print(f"INFO  heartbeat send gaps ({label}): {json.dumps(rep)}")
    check(f"heartbeat ({label}): no send gap ≥ {HB_FAIL_MS} ms while a programme plays (the gate's 200 ms dead-man)",
          rep["playMax"] < HB_FAIL_MS, json.dumps(rep))
    if rep["playP99"] >= HB_WARN_P99_MS:
        print(f"WARN  heartbeat ({label}): p99 send gap {rep['playP99']} ms ≥ {HB_WARN_P99_MS} ms while playing — little margin to the 200 ms trip")
    return rep


# loopback diagnostics: record every AudioContext and sample its clock against wall time once a second (does the render
# clock under sinkId 'none' run slow? then a wall-clock backstop fires before an audio-time end)
CLOCK_INIT = """(() => { const AC = window.AudioContext; if (!AC) return; window.__qeCtx = []; window.__qeClock = [];
  window.AudioContext = class extends AC { constructor(...a) { super(...a); window.__qeCtx.push(this); } };
  setInterval(() => { for (const [i, c] of window.__qeCtx.entries()) if (c.state === 'running')
    window.__qeClock.push([i, performance.now(), c.currentTime]); }, 1000); })();"""


def clock_report(page):
    """→ per context: wall s, audio s, ratio audio/wall over the sampled span (1.000 = real time)."""
    return page.evaluate("""() => { const by = {}; for (const [i, w, a] of (window.__qeClock || [])) (by[i] = by[i] || []).push([w, a]);
      return Object.fromEntries(Object.entries(by).map(([i, v]) => { const [w0, a0] = v[0], [w1, a1] = v[v.length - 1];
        let worst = 1; for (let k = 1; k < v.length; k++) { const r = (v[k][1] - v[k - 1][1]) / ((v[k][0] - v[k - 1][0]) / 1000); if (Math.abs(r - 1) > Math.abs(worst - 1)) worst = r; }
        return [i, { wallS: +((w1 - w0) / 1000).toFixed(1), audioS: +(a1 - a0).toFixed(1), ratio: w1 > w0 ? +((a1 - a0) / ((w1 - w0) / 1000)).toFixed(4) : null, worst1s: +worst.toFixed(3), n: v.length }]; })); }""")


LONGTASK_INIT = """window.__qeLong = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__qeLong.push([e.startTime, e.duration]); })
    .observe({ type: 'longtask', buffered: true }); } catch (e) { window.__qeLongErr = String(e); }
  window.__qeLoaf = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { if (e.duration < 150) continue;
      window.__qeLoaf.push({ t: e.startTime, dur: e.duration, blocking: e.blockingDuration ?? null, renderStart: e.renderStart ?? null,
        styleAndLayoutStart: e.styleAndLayoutStart ?? null,
        scripts: (e.scripts || []).map((x) => ({ src: String(x.sourceURL || '').replace(location.origin, ''), fn: x.sourceFunctionName || '',
          invoker: x.invoker || '', type: x.invokerType || '', dur: x.duration, forcedStyleAndLayout: x.forcedStyleAndLayoutDuration ?? null })) }); } })
    .observe({ type: 'long-animation-frame', buffered: true }); } catch (e) { window.__qeLoafErr = String(e); }"""
# team-lead 2026-12-27 (worker-live's ladder-end analysis): the trip is intermittent and never reproduces under the profiler, so
# Chrome's long-animation-frame entries (LoAF, no profiler needed) name the scripts of every frame ≥ 150 ms in every run;
# "unattributed" = the frame's duration minus its scripts' time (GC-like / rendering). Information only, never a gate.


def watch_programmes(page):
    """Record [performance.now(), kind | null] whenever the output really starts/stops playing (outputState), by programme kind."""
    page.evaluate("""async () => { const c = await import('/src/ui/context.js'); window.__qePlay = []; let cur = null;
        c.store.subscribe((st) => { const on = st.audio?.outputState === 'playing'; const k = on ? (st.audio?.playing?.kind ?? 'other') : null;
          if (k !== cur) { window.__qePlay.push([performance.now(), k]); cur = k; } }); }""")


def _p95(xs):
    xs = sorted(xs)
    return round(xs[min(len(xs) - 1, int(0.95 * len(xs)))], 1) if xs else 0.0


def long_report(page, label, dump=None, gate=True):
    """Longtasks per phase: during each programme kind (ladder / measure), in the 2 s after a take, elsewhere (incl. the final
    analysis). Asserts (if gate) ≤ 150 ms during programmes and after a take. Writes `dump` (JSON) for attribution. → summary."""
    lt = page.evaluate("() => window.__qeLong || []"); pl = page.evaluate("() => window.__qePlay || []")
    err = page.evaluate("() => window.__qeLongErr || null")
    t_origin = page.evaluate("() => performance.timeOrigin")
    spans, start, kind = [], None, None
    for t, k in pl + [[float("inf"), None]]:
        if start is not None:
            spans.append((start, t, kind))
        start, kind = (t, k) if k else (None, None)
    takes_end = [b for a, b, k in spans if k == "measure" and b != float("inf")]
    def phase(a, d):
        for s0, s1, k in spans:
            if s0 <= a <= s1 or s0 <= a + d <= s1:
                return k
        if any(e <= a <= e + 2000 for e in takes_end):
            return "after-take"
        return "elsewhere"
    by = {}
    for a, d in lt:
        by.setdefault(phase(a, d), []).append(d)
    summ = {k: {"n": len(v), "max": round(max(v), 1), "p95": _p95(v)} for k, v in sorted(by.items())}
    playing = [d for k, v in by.items() if k not in ("after-take", "elsewhere") for d in v]
    print(f"INFO  longtasks {label}: " + json.dumps(summ) + (f" · observer error {err}" if err else ""))
    loaf = page.evaluate("() => window.__qeLoaf || []"); loaf_err = page.evaluate("() => window.__qeLoafErr || null")
    if loaf_err:
        print(f"INFO  long-animation-frames {label}: observer error {loaf_err}")
    for f in loaf[:12]:                                             # the longest are what matters; the dump has them all
        sc = sum((x.get("dur") or 0) for x in f["scripts"])
        top = sorted(f["scripts"], key=lambda x: -(x.get("dur") or 0))[:4]
        print(f"INFO  LoAF {label} {phase(f['t'], f['dur'])} at {t_origin + f['t']:.0f} (epoch ms): {f['dur']:.0f} ms, blocking "
              f"{(f['blocking'] or 0):.0f}, scripts {sc:.0f}, unattributed {f['dur'] - sc:.0f} · "
              + "; ".join(f"{x['fn'] or '(anon)'} {x['src'].rsplit('/', 1)[-1]} [{x['type']}: {x['invoker'][:40]}] {x['dur']:.0f} ms"
                          + (f" (forced style/layout {x['forcedStyleAndLayout']:.0f})" if x.get("forcedStyleAndLayout") else "") for x in top))
    if len(loaf) > 12:
        print(f"INFO  LoAF {label}: {len(loaf) - 12} more frames ≥ 150 ms (see the dump)")
    if dump:
        glog = page.evaluate(f"""async () => {{ const g = {CTX}.services.audio?.adapter?.raw?.governor; return g ? g.log : []; }}""")
        with open(dump, "w") as fh:
            json.dump({"label": label, "timeOrigin": t_origin, "longtasks": [{"t": a, "epochMs": t_origin + a, "durMs": d, "phase": phase(a, d)} for a, d in lt],
                       "longAnimationFrames": [{**f, "epochMs": t_origin + f["t"], "phase": phase(f["t"], f["dur"])} for f in loaf],
                       "programmes": [{"from": a, "to": (None if b == float("inf") else b), "kind": k} for a, b, k in spans], "governor": glog}, fh, indent=1)
        print(f"INFO  longtask dump: {dump}")
    if gate:
        # team-lead 2026-12-25: during playback WARN at ≥ 150 ms (BUG-095, pre-existing ~180 ms ladder tasks), FAIL at ≥ 200 ms (the gate heartbeat)
        pl = json.dumps({k: v for k, v in summ.items() if k not in ('after-take', 'elsewhere')})
        if any(d >= 150 for d in playing) and all(d < 200 for d in playing):
            print(f"WARN  longtask ({label}): a task ≥ 150 ms while a programme plays (BUG-095) — {pl}")
        check(f"longtask ({label}): none ≥ 200 ms while a programme plays (the gate heartbeat; ≥ 150 ms is a BUG-095 warning)", not err and all(d < 200 for d in playing), pl)
        check(f"longtask ({label}): none ≥ 150 ms in the 2 s after a take ends (post-take chain check)", not err and all(d < 150 for d in by.get("after-take", [])), json.dumps(summ.get("after-take")))
    return summ


def setup(page, topo):
    """The owner's session in sim: topology + protection confirms, the cal, level −30, the safety check. → the ladder label."""
    # the owner's session topology through the UI's own projection (routing.js setupPatchFor), then the protection confirms
    page.evaluate("""async (t) => { const c = await import('/src/ui/context.js'); const r = await import('/src/ui/services/routing.js');
        c.services.session.update((s) => ({ ...s, setup: { ...s.setup, ...r.setupPatchFor(t, s.setup) } })); }""", topo)
    if AUDIO == "loopback":                                          # the real WebAudio adapter: choose the two loopback devices
        tid(page, "output-device").select_option(label="einmessen loopback (no sound)")
        tid(page, "input-device").select_option(label="einmessen loopback mic")
    page.wait_for_function(f"() => ({ENABLED})('open-audio')", timeout=15000)
    tid(page, "open-audio").click()
    page.wait_for_function(f"() => ({ENABLED})('run-safety-check')", timeout=15000)
    for name in driver_names(topo):
        _open_routing(page)                                          # the protection controls live in Speakers & routing
        add = tid(page, f"protection-add-{name}")
        if add.count():
            add.first.click(); page.wait_for_timeout(150)
        conf = tid(page, f"stim-confirm-{name}")
        if conf.count():
            conf.first.click(); page.wait_for_timeout(300)
    prot = page.evaluate(f"async () => {CTX}.store.get().session.setup.topology.drivers.map((d) => [d.name, !!d.protectionConfirmed])")
    st = page.evaluate(f"async () => {CTX}.store.get().session.setup")
    hp = {c["out"]: c.get("stimulusHpHz") for c in st["channels"]}
    if OWNER_FIXTURE:
        check("setup: protection HP confirmed on every driver (sim)", all(c for _, c in prot), json.dumps(prot))
        check("setup: the owner's topology (L/R/Sub, HP 100/100/22) projected", hp == {0: 100, 1: 100, 2: 22}, json.dumps(hp))
    else:
        check("setup: the fixture topology projected (one channel per driver output)",
              sorted(hp) == sorted({d["out"] for d in topo["drivers"]}), json.dumps({"hp": hp, "protection": prot}))
    # the mic cal, as the owner loaded it (tests/fixtures/mic/7161942.txt, versioned D-030) — set on the hidden file input
    cal = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "fixtures", "mic", "7161942.txt")
    page.evaluate("location.hash = '#/setup'"); page.wait_for_timeout(200)
    page.locator("input[type=file][accept*='.txt']").first.set_input_files(cal)
    page.wait_for_timeout(800)
    cal_id = page.evaluate(f"async () => {CTX}.store.get().session.setup.micCalId || null")
    check("setup: the mic cal loaded (7161942)", bool(cal_id), str(cal_id))
    # level −30
    page.evaluate("location.hash = '#/setup'"); page.wait_for_timeout(300)
    sec = page.get_by_role("button", name="4 Safety & level")
    if sec.count() and sec.first.get_attribute("aria-expanded") != "true":
        sec.first.click(); page.wait_for_timeout(400)               # the accordion collapses §4 while §2 Speakers & routing is open
    hl = page.locator("details.highest-level")                       # 441df92: the level lives in a closed "Highest level" <details>
    if hl.count() and not hl.first.evaluate("(d) => d.open"):
        hl.first.locator("summary").first.click(); page.wait_for_timeout(300)
    lf = page.locator("[data-testid=level-field]:visible")
    if not lf.count():
        page.screenshot(path="/tmp/qe-page-nolevel.png", full_page=True)
        print("INFO  no visible level field; dialogs:", json.dumps(page.evaluate("() => [...document.querySelectorAll('[role=dialog],dialog[open]')].map((d) => d.innerText.slice(0, 300))")),
              "hash", page.evaluate("() => location.hash"))
    lf.first.fill(str(LEVEL)); lf.first.press("Enter")
    # the safety check (sim: an agent may tick the statements in the SIMULATOR)
    tid(page, "run-safety-check").click()
    tid(page, "safety-dialog").wait_for(state="visible", timeout=5000)
    tid(page, "safety-gain").check(); tid(page, "safety-people").check()
    tid(page, "safety-confirm").click()
    assert_sim(page)
    try:
        page.wait_for_function(f"() => ({ENABLED})('ladder-start')", timeout=15000)
    except Exception:
        why = tid(page, "ladder-start").get_attribute("data-tip-reason") if tid(page, "ladder-start").count() else "no ladder-start"
        prot = page.evaluate(f"async () => {CTX}.store.get().session.setup.topology.drivers.map((d) => [d.name, d.protectionHpHz, !!d.protectionConfirmed])")
        raise SystemExit(f"ABORT: ladder-start stays disabled: {why} · protection {prot} · alerts {page.evaluate('() => [...document.querySelectorAll(\'[role=alert]\')].map((e) => e.innerText)')}")
    label = tid(page, "ladder-start").text_content() or ""
    # D-063: with a plausible cal the button names the SPL target ("to ≈ 75 dB SPL (or the safe limit)"), else "up to −30"
    check("ladder: all channels planned, up to −30 or the SPL target", all(n in label for n in driver_names(SETUP_TOPO)) and ("−30" in label or "dB SPL" in label), label)
    # QE diagnostics (worker-ui, 2026-12-24): record every change of session.setup.topology with its time
    page.evaluate("""async () => { const c = await import('/src/ui/context.js'); window.__qeTopo = [];
        let last = JSON.stringify(c.store.get().session?.setup?.topology ?? null);
        window.__qeTopo.push({ t: Date.now(), json: last, route: location.hash });
        c.store.subscribe((st) => { const j = JSON.stringify(st.session?.setup?.topology ?? null); if (j !== last) { last = j; window.__qeTopo.push({ t: Date.now(), json: j, route: location.hash, playing: !!st.audio?.playing }); } }); }""")
    return label


def topo_diffs(page):
    """→ [(t, route, playing, [changed paths])] for every recorded topology change."""
    snaps = page.evaluate("() => window.__qeTopo || []")
    out = []
    def walk(a, b, path, acc):
        if type(a) != type(b): acc.append(f"{path}: {json.dumps(a)[:80]} → {json.dumps(b)[:80]}"); return
        if isinstance(a, dict):
            for k in sorted(set(a) | set(b)): walk(a.get(k), b.get(k), f"{path}.{k}", acc)
        elif isinstance(a, list):
            if len(a) != len(b): acc.append(f"{path}: len {len(a)} → {len(b)}")
            for i, (x, y) in enumerate(zip(a, b)): walk(x, y, f"{path}[{i}]", acc)
        elif a != b: acc.append(f"{path}: {json.dumps(a)[:80]} → {json.dumps(b)[:80]}")
    for prev, cur in zip(snaps, snaps[1:]):
        acc = []; walk(json.loads(prev["json"]), json.loads(cur["json"]), "topology", acc)
        out.append((cur["t"], cur.get("route"), cur.get("playing"), acc[:12]))
    return out


def run_ladder(page):
    """Start the ONE all-speaker ladder, answer the pause panel(s) (sim), wait for its end. → (attestations, verdict rows)."""
    page.wait_for_timeout(1100)
    tid(page, "ladder-start").click()
    # the pause panel(s): count the owner's attestations (US-020: one for the whole plan)
    attest, t0, phase = 0, time.time(), None
    while time.time() - t0 < 600:
        assert_sim(page)
        phase = page.evaluate("() => document.querySelector('[data-testid=ladder]')?.dataset.phase || null")
        if phase not in ("running", None) and time.time() - t0 > 5:
            break                                                    # done: no Playwright queries in the frame that ends it
        pause = tid(page, "chain-pause")
        if pause.count() and pause.first.is_visible():
            chk = tid(page, "chain-pause-check")
            if chk.count() and chk.first.is_visible():
                chk.first.click()              # sim only: the operator attestation
                attest += 1
            page.wait_for_timeout(200)
            cont = tid(page, "chain-pause-continue")
            if cont.count() and cont.first.is_visible() and cont.first.is_enabled():
                cont.first.click()
        page.wait_for_timeout(500)
    # team-lead / worker-live (profiled ladder-end trip): the harness's own queries right at phase 'done' (Playwright's
    # computeBox / text matching plus a MinorGC) extended the page's no-yield chain past 200 ms in 1 of 2 traces. Let the
    # page yield first: one animation frame, then an idle callback (≤ 300 ms), then 100 ms. Test-side only: the heartbeat
    # still counts the app's own chain. The reads below use data-testid / CSS selectors, no text matching.
    page.evaluate("""() => new Promise((r) => requestAnimationFrame(() => (window.requestIdleCallback
        ? requestIdleCallback(() => r(), { timeout: 300 }) : setTimeout(r, 100))))""")
    page.wait_for_timeout(100)
    rows = page.evaluate("() => [...document.querySelectorAll('[data-testid^=ladder-verdict-]')].map((e) => [e.dataset.testid, e.innerText])")
    err = tid(page, "ladder-error")
    err_t = err.first.inner_text() if err.count() else ""
    res = page.evaluate("() => [...document.querySelectorAll('[role=alert]')].map((e) => e.innerText)")
    check("ladder: ended (not running)", phase not in ("running", None), f"phase {phase}")
    check("ladder: every driver confirmed (L, R, Sub)", len(rows) >= 3 and all("confirmed" in t for _, t in rows), json.dumps(rows))
    if os.environ.get("E2E_ABOVE_ATTEST") == "1":
        # the above-attestation pass (team-lead 2026-12-27): the 78e68bb loopback found the continuous take refused above
        # −35 dBFS after the one sequence attestation, a path no sim room had reached (they confirm at −50). This pass must
        # really start above the attestation level, or it covers nothing.
        lv = [float(m.group(1).replace("\u2212", "-")) for _, t in rows for m in [re.search(r"confirmed at ([\u2212-]?\d+(?:\.\d+)?) dBFS", t)] if m]
        check("ladder: this pass confirms above the −35 dBFS attestation level (covers the attested start)",
              bool(lv) and max(lv) > -35, f"confirmed levels {lv}")
    joint = tid(page, "ladder-row-joint")
    check("ladder: the joint step ran", joint.count() > 0 and (joint.first.get_attribute("data-status") or "") not in ("", "pending", "aborted"),
          joint.first.get_attribute("data-status") if joint.count() else "no joint row")
    check("ladder: no stop / error text", not err_t, err_t[:200] + " " + " | ".join(res)[:200])
    # US-020: one attestation for the whole plan. A topology without protection data (the neutral CI fixture) is a black box
    # capped at −35, which needs none: then at most one (D-065 / BB-1).
    check("attestation: exactly ONE for the whole plan (US-020)" if OWNER_FIXTURE else "attestation: at most ONE for the whole plan (black-box fixture: none needed)",
          attest == 1 if OWNER_FIXTURE else attest <= 1, f"{attest}")
    return attest, rows


ENGINE_STOP_LINES = ("check stream failed", "capture gap", "position watch", "checks stalled", "heartbeat", "watchdog")


def print_traces(console_lines):
    """The gate's heartbeat-missed traces (worker-live 95c3628: console.warn on a trip) and the engine's stop lines (e.g. the
    ladder's 'capture gap (<reason>)': registered-late / superseded / no input / frame mismatch) → INFO lines."""
    hb = [e for e in console_lines if "heartbeat-missed trace" in e]
    print(f"INFO  gate heartbeat traces: {len(hb)}" + "".join(f"\nINFO  trace: {t[:3000]}" for t in hb[:3]))
    eng = [e for e in console_lines if "heartbeat-missed trace" not in e and any(k in e for k in ENGINE_STOP_LINES)]
    for e in eng[:8]:
        print(f"INFO  engine: {e[:600]}")


def ended_by_alert(al):
    """An alert that means no result will come: refused, failed, or stopped (e.g. the UI backstop's "Nothing was saved")."""
    return any(k in al for k in ("failed", "Not started", "Nothing was saved", "Stopped by", "stopped by", "stopped to be safe",
                                 "stopped keeping up", "Output stopped", "Stopped at", "heartbeat missed", "lost audio"))


CONT_SHOT = []                                                         # the live-view shot is taken once per run
# the continuous take's own end, from the store (cont.stopReason / stopMessage): a rejected start or finish shows only there
CONT_STOP_JS = f"async () => {{ const c = {CTX}.store.get().cont || {{}}; return {{ phase: c.phase ?? null, stopReason: c.stopReason ?? null, stopMessage: c.stopMessage ?? null }}; }}"
CONT_TAKE = {}                    # this take: the stopReason before the click, whether it left 'idle', the click time
CONT_LIVE_SIZE = (1440, 780)      # her viewport (L-P20): the live view is shot at this size, set BEFORE the take plays


def script_label():
    return "S2" if "rehearsal_page_s2" in os.path.basename(sys.argv[0]) else "S1"


def cont_ended(page):
    """→ None while the continuous take is alive (or ended normally), else why it ended without a result. AD on 8c2670c:
    only a CHANGE to 'error' counts (a start refused before cont.js resets stopReason keeps the previous take's), and a
    start refused during preparation goes back to 'idle' with stopReason null, which must end the wait too."""
    st = page.evaluate(CONT_STOP_JS)
    if st.get("phase") in ("preparing", "running", "analysing"):
        CONT_TAKE["seen"] = True
        return None
    if st.get("stopReason") == "error" and (CONT_TAKE.get("seen") or CONT_TAKE.get("prev") != "error"):
        return f"stopReason 'error': {st.get('stopMessage')!r}"
    if CONT_TAKE.get("seen") and st.get("stopReason") is None:
        return "back to idle with no stopReason (the start was refused while it was prepared)"
    if CONT_TAKE.get("seen") and st.get("stopReason") not in ("finished", "error"):
        # AD note (a) on bfb29d2: an engine stop with another reason (cont.js: reason ?? 'stopped') ends idle with that
        # reason; without an alert the wait used to run the full 900 s. 'finished' is the normal end (a result follows).
        return f"stopped: stopReason {st.get('stopReason')!r}, {st.get('stopMessage')!r}"
    if not CONT_TAKE.get("seen") and time.time() - CONT_TAKE.get("t", time.time()) > 30:
        return "the take never left idle within 30 s of the click (the start was refused before it was prepared)"
    return None


def finish_continuous(page, pos_index):
    """A continuous take runs until Finish take: wait until the status shows CONT_LOOPS loops, then press Finish take."""
    t0 = time.time(); loops = 0; limit = 600.0                             # outer cap; tightened once the loop length is known
    # the take must start counting from 0: the status may still show the previous take for a moment (seen on 2e1ecee: P2
    # read "3 loops" at 0 s and finished an empty take). Wait until this take's own count is below N first.
    first_txt, fresh = None, False
    while time.time() - t0 < 30:
        st = page.locator("[data-testid=cont-status]")
        txt = st.first.inner_text() if st.count() else ""
        first_txt = first_txt or txt
        m = re.search(r"(\d+)\s+loops?", txt)
        if m and int(m.group(1)) < CONT_LOOPS:
            fresh = True; break
        page.wait_for_timeout(200)
    # AD: judge the FIRST status (she sees it at 0 s and may press Finish then); the wait above only lets the run go on
    m0 = re.search(r"(\d+)\s+loops?", first_txt or "")
    first_count = int(m0.group(1)) if m0 else 0                          # no count shown yet counts as fine
    check(f"P{pos_index + 1} continuous: the take's FIRST status shows a count below {CONT_LOOPS} (no stale count from the previous take)",
          first_count < CONT_LOOPS, f"first status seen: {first_txt!r}; fresh count reached: {fresh}")
    while time.time() - t0 < limit:
        st = page.locator("[data-testid=cont-status]")
        txt = st.first.inner_text() if st.count() else ""
        m = re.search(r"(\d+)\s+loops?", txt)
        loops = int(m.group(1)) if m else 0
        ls = re.search(r"changes show within\s+([\d.]+)\s*s", txt)          # the loop length (AD: bound the wait by the take)
        if ls:
            limit = min(600.0, CONT_LOOPS * float(ls.group(1)) * 3 + 60)
        if loops >= CONT_LOOPS:
            break
        al = " ".join(page.evaluate("() => [...document.querySelectorAll('[role=alert]')].map((e) => e.innerText)"))
        if ended_by_alert(al) or cont_ended(page):
            break                                                        # ended without a result: the measure step reports it
        page.wait_for_timeout(500)
    check(f"P{pos_index + 1} continuous: {CONT_LOOPS} loops reached before Finish take", loops >= CONT_LOOPS, f"{loops} loops after {time.time() - t0:.0f} s")
    # the live view names the session's drivers (74f8206 showed "Out 1/2/3" and white curves after the worker-built start)
    # each output's row names THAT output (AD: a whole-view containment check misses swapped names and one-letter roles).
    # Names by out from the CURRENT session: its topology's drivers, or (a black-box session) its channels.
    by_out = page.evaluate(f"""async () => {{ const st = {CTX}.store.get().session?.setup || {{}};
        const m = {{}};
        for (const d of (st.topology?.drivers || [])) if (d.name && Number.isInteger(d.out)) m[d.out] = d.name;
        if (!Object.keys(m).length) for (const c of (st.channels || [])) if (Number.isInteger(c.out)) m[c.out] = c.name || c.role;
        return m; }}""")
    # BUG-143 (AD): only the outputs THIS take plays have a row. They come from the governor's latest 'checked' event (the
    # take's program, checked at its start), never from the rows shown, so a missing row for a played output still FAILs.
    played = page.evaluate(f"""async () => {{ const a = {CTX}.services.audio; const g = a && a.adapter && a.adapter.raw && a.adapter.raw.governor;
        const L = g ? (g.log || (typeof g.events === 'function' ? g.events() : null)) : null;
        const c = L ? L.filter((e) => e.type === 'checked' && Array.isArray(e.outs)).pop() : null;
        return c ? c.outs : null; }}""")
    if not (isinstance(played, list) and played):
        played = None
        print(f"INFO  P{pos_index + 1} continuous: the take's outputs are unknown (no governor 'checked' event): every session output is expected")
    first_lines = {}
    for out in sorted(int(o) for o in by_out):
        row = page.locator(f"[data-testid=cont-row-{out}]")
        txt = row.first.inner_text() if row.count() else ""
        first_lines[out] = txt.strip().splitlines()[0].strip() if txt.strip() else ""
    expected, wrong = G.row_name_issues(by_out, played, first_lines)
    skipped = sorted(int(o) for o in by_out if int(o) not in expected)
    if skipped:
        print(f"INFO  P{pos_index + 1} continuous: the take plays outs {sorted(played)}; no row expected for {skipped}")
    check(f"P{pos_index + 1} continuous: each output's row names that output", bool(expected) and not wrong,
          f"expected {expected}, rows show {wrong}" if wrong else ", ".join(f"{o}: {n}" for o, n in sorted(expected.items())))
    if pos_index == 0 and os.environ.get("E2E_UI_GATE", "1") == "1" and not CONT_SHOT:   # the live view DURING the run's first continuous take
        # named by the script (S1 / S2), once per run: S2's later black-box session (generic Out 1-3) must not overwrite it
        # at the current size only (set to CONT_LIVE_SIZE before the take): no viewport change while a programme plays
        G.shoot_current(page, script_label(), "cont-live"); CONT_SHOT.append(True)
    fin = page.locator("[data-testid=cont-finish]:visible")
    check(f"P{pos_index + 1} continuous: Finish take visible", fin.count() > 0)
    if fin.count():
        fin.first.click()


def measure(page, pos_index=0, attest_before=0):
    """Measure one position from the Measure page. → (card text, take summary | None)."""
    attest = attest_before
    # the measurement (P1)
    page.evaluate("location.hash = '#/measure'")
    opt = page.get_by_role("listbox", name="Positions").get_by_role("option").nth(pos_index)
    try:
        opt.wait_for(state="visible", timeout=5000); opt.click()
    except Exception:
        pass
    meth = page.locator(f"[data-testid=measure-method-{METHOD}]")
    has_method = meth.count() > 0
    if has_method and meth.first.get_attribute("aria-pressed") != "true":
        meth.first.click(); page.wait_for_timeout(300)
    page.wait_for_function(f"() => ({ENABLED})('measure-start')", timeout=30000)
    n0 = page.evaluate(f"async () => Object.keys({CTX}.store.get().measurements || {{}}).length")
    cont_take = has_method and METHOD == "cont"
    live_shot = cont_take and pos_index == 0 and os.environ.get("E2E_UI_GATE", "1") == "1" and not CONT_SHOT
    if live_shot:                     # resize now, while nothing plays (team-lead: mid-take resizes tripped S1 at ×4)
        G.set_vp(page, "before the take (cont-live size)", CONT_LIVE_SIZE[0], CONT_LIVE_SIZE[1]); page.wait_for_timeout(300)
    if cont_take:
        CONT_TAKE.clear(); CONT_TAKE.update(prev=page.evaluate(CONT_STOP_JS).get("stopReason"), seen=False, t=time.time())
    tid(page, "measure-start").click()
    if cont_take:
        finish_continuous(page, pos_index)
    t1, card_t, unv, al, cont_err = time.time(), "", False, "", None
    while time.time() - t1 < 900:
        assert_sim(page)
        pause = tid(page, "chain-pause")
        if pause.count() and pause.first.is_visible():
            attest += 1
            check("measurement: no extra attestation needed after the ladder", False, "a pause panel appeared before the measurement")
            break
        al = " ".join(page.evaluate("() => [...document.querySelectorAll('[role=alert]')].map((e) => e.innerText)"))
        if ended_by_alert(al):
            break                                                    # refused, failed or stopped: no result will come
        if cont_take:
            # gate sim 52101407276: finish() rejected silently and the reason stayed only in the store, so the step waited
            # out 900 s. A continuous take that ended without a result has none coming: stop waiting at once.
            cont_err = cont_ended(page)
            if cont_err:
                break
        rc = tid(page, "result-card")
        if rc.count():
            card_t = rc.first.inner_text()                   # capture now: auto-keep (3 s) replaces it with the last-run line
            unv = tid(page, "result-unverified").count() > 0
            if os.environ.get("E2E_UI_GATE", "1") == "1" and pos_index == 0:
                G.check_controls(page, "result card", G.RESULT, check, sizes=[(1440, 900)])   # Keep / Discard while the card is up (one size: auto-keep after 3 s)
            break
        page.wait_for_timeout(250)
    diag = page.evaluate("""() => ({ alerts: [...document.querySelectorAll('[role=alert]')].map((e) => e.innerText.slice(0, 200)),
        status: [...document.querySelectorAll('[role=status]')].map((e) => e.innerText.slice(0, 160)).filter(Boolean).slice(0, 6),
        start: document.querySelector('[data-testid=measure-start]')?.getAttribute('data-tip-reason') || null,
        progress: document.querySelector('[data-testid=measure-progress]')?.innerText?.slice(0, 160) || null,
        lastRun: document.querySelector('[data-testid=last-run]')?.innerText?.slice(0, 200) || null })""")
    if cont_take:
        diag["cont"] = page.evaluate(CONT_STOP_JS)                  # stopReason / stopMessage: the take's own end, from the store
    if live_shot:                     # the take has ended (result or failure): back to the gate size, the other sizes now
        G.set_vp(page, "after the take", 1440, 900); page.wait_for_timeout(200)
        G.shoot(page, script_label(), "cont-after")
    print("INFO  after the measurement:", json.dumps(diag)[:1200])
    if cont_err is not None:
        check("measurement: the continuous take ended normally (no error, stop or refused start)", False, f"{cont_err} after {time.time() - t1:.0f} s")
    # a hang (e.g. the capture worklet's single measurement stream taken over by the position watch, live adapter only)
    # shows as no card, no failure alert, until the time limit
    check("measurement: ended (a result card or a failure) before the time limit", bool(card_t) or ended_by_alert(al) or cont_err is not None,
          f"{time.time() - t1:.0f} s · {AUDIO}")
    glog = page.evaluate(f"""async () => {{ const a = {CTX}.services.audio; const g = a && a.adapter && a.adapter.raw && a.adapter.raw.governor;
        const L = g ? (g.log || (typeof g.events === 'function' ? g.events() : null)) : null;
        return L ? L.filter((e) => /attest|refused|disarm|arm/.test(e.type)).slice(-14).map((e) => JSON.stringify(e).slice(0, 220)) : 'no governor log'; }}""")
    print("INFO  governor events:", json.dumps(glog)[:3000])
    check("governor: no 'black-box-cap' refusal (her setup counts as described via the confirmed protection data, BB-3)",
          not any("black-box-cap" in e for e in (glog if isinstance(glog, list) else [])), "")
    # scope: the CURRENT session only — a later session that re-arms with another topology correctly ends the earlier sequence
    cur = glog if isinstance(glog, list) else []
    last_arm = max((i for i, e in enumerate(cur) if '"type":"armed"' in e), default=0)
    seg = cur[last_arm:]
    first_att = next((i for i, e in enumerate(seg) if '"type":"chain-attestation"' in e), None)
    check("governor: the sequence attestation was never cleared before the measurement (this session; n/a without one)",
          first_att is None or not any("chain-attestation-cleared" in e for e in seg[first_att:]), "")
    for t, route, playing, acc in topo_diffs(page):
        print(f"INFO  topology change at {t} route {route} playing {playing}: " + " ; ".join(acc))
    kept_by_click = False
    for i in range(60):                                              # the take is stored after Keep / auto-keep (3 s, all-good only)
        if page.evaluate(f"async () => Object.keys({CTX}.store.get().measurements || {{}}).length") > n0:
            break
        if i == 12 and tid(page, "keep").count() and tid(page, "keep").first.is_visible():
            tid(page, "keep").first.click(); kept_by_click = True    # not all 'good' → no auto-keep: the owner clicks Keep
        page.wait_for_timeout(500)
    stored = page.evaluate(f"async () => Object.keys({CTX}.store.get().measurements || {{}}).length") > n0
    print(f"INFO  take stored: {stored}{' (by the Keep click: not all good → no auto-keep)' if kept_by_click else ''}")
    m = page.evaluate(f"""async () => {{ const s = {CTX}.store.get(); const ms = Object.values(s.measurements || {{}});
        const last = ms.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).pop() || null;
        return last ? {{ status: last.status, verification: last.verification ?? last.analysis?.verification ?? null, grades: (last.channels || []).map((c) => c.grade ?? c.quality?.grade), positionCheckMissing: last.analysis?.positionCheckMissing ?? null, warnings: [...(last.warnings || []), ...(last.analysis?.warnings || [])].map((w) => String(w.code ?? w)).filter((w) => /position/.test(w)) }} : null; }}""")
    check("measurement: a result card", bool(card_t), card_t[:300].replace("\n", " | "))
    check("measurement: status ok", (m or {}).get("status") == "ok", json.dumps(m))
    check("measurement: take.verification 'verified' (no 'unverified' on the card)", (m or {}).get("verification") == "verified" and not unv, json.dumps(m))
    check("measurement: the card is not 'Poor'", card_t and "Poor" not in card_t, card_t[:120])
    # BUG-096 (5eeccc8): a normal run gets no position-watch warning and no 'position-check-missing'
    check("measurement: no position-watch warning / position-check-missing (BUG-096)", m is not None and not m.get("positionCheckMissing") and not m.get("warnings"), json.dumps({k: (m or {}).get(k) for k in ("positionCheckMissing", "warnings")}))
    return card_t, m

def main():
    if os.environ.get("E2E_REHEARSAL") != "1":                          # opt-in gate run, never in the default e2e tier (team-lead)
        print("SKIP  rehearsal_page: set E2E_REHEARSAL=1 to run this dress rehearsal"); return 0
    topo = load_topology()
    if topo is None:
        print(f"SKIP  rehearsal_page: topology fixture missing ({TOPO_PATH})"); return 0
    SETUP_TOPO.clear(); SETUP_TOPO.update(topo)
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]
                                    + os.environ.get("E2E_CHROME_ARGS", "").split())     # e.g. --enable-logging=stderr --v=1
        ctx = browser.new_context()
        ctx.add_init_script(LONGTASK_INIT)
        if AUDIO == "loopback":
            ctx.add_init_script(CLOCK_INIT)
            ctx.add_init_script(HEARTBEAT_INIT)
        page = ctx.new_page()
        errors = []
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        errors_all = []
        page.on("console", lambda m: errors_all.append(m.text))   # every type: the engine logs its stop reasons too
        clog = os.environ.get("E2E_CONSOLE_LOG")                       # optional: every console line (warn/info too) to a file
        if clog:
            cf = open(clog, "w", buffering=1)
            page.on("console", lambda m: cf.write(f"{time.time():.3f} {m.type} {m.text}\n"))
        page.goto(URL)
        create_session(page, os.environ.get("E2E_SESSION_NAME"))   # e.g. a neutral "Living room" for the README shot
        page.wait_for_url("**#/setup")
        assert_sim(page)
        setup(page, topo)
        gate = os.environ.get("E2E_UI_GATE", "1") == "1"
        if gate:
            G.check_controls(page, "setup", G.SETUP, check); G.shoot(page, "S1", "setup")
            G.check_controls(page, "setup devices", G.SETUP_DEVICES, check); G.shoot(page, "S1", "setup-devices")
            G.open_setup_section(page, "safety")                         # back to §4 for the ladder
        watch_programmes(page)
        attest, rows = run_ladder(page)
        if gate:
            G.check_raw_codes(page, "ladder result", check)               # e.g. a driver note shown as the raw "low-margin"
        try:
            measure(page, 0, attest)
        except Exception as e:                                           # e.g. a failed ladder never enables measure-start
            check("measure: P1 ran", False, f"{type(e).__name__}: {str(e).splitlines()[0][:120]}")
        if gate:
            G.check_controls(page, "measure", G.MEASURE, check); G.shoot(page, "S1", "measure")
            page.evaluate("location.hash = '#/dashboard'"); page.wait_for_timeout(800)
            G.check_controls(page, "dashboard", G.DASHBOARD, check)
            # the dashboard's live spectrum doesn't draw at simspeed 20 (the live-analysis worker saturates; worker-ui), so its
            # screenshot comes from the loopback run (or simspeed 1), which shows what she'd see (team lead 2026-12-26)
            if AUDIO == "loopback" or SIMSPEED == "1":
                G.shoot(page, "S1", "dashboard")
            else:
                print("INFO  dashboard screenshot skipped at simspeed " + SIMSPEED + ": take it from the loopback run")
            G.hero(page, "einmessen-dashboard")
            print(f"INFO  screenshots: {G.screens_dir()}")
        long_report(page, "S1", dump=os.environ.get("E2E_LONGTASK_DUMP"))
        heartbeat_report(page, "S1")
        print("INFO  ladder rows:", json.dumps(rows))
        if AUDIO == "loopback":
            print("INFO  AudioContext clock vs wall time (ratio 1.0 = real time):", json.dumps(clock_report(page)))
        print_traces(errors_all)
        bad = [e for e in errors if "safety-unlock.json" not in e and "404" not in e]
        check("console: no errors besides the known 404s", not bad, " | ".join(bad[:3]))
        browser.close()
    failed = [r for r in results if not r[1]]
    print(f"rehearsal_page: {len(results) - len(failed)}/{len(results)} passed")
    return 1 if failed else 0




if __name__ == "__main__":
    sys.exit(main())
