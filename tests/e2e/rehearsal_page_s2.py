#!/usr/bin/env python3
"""QE S2 page rehearsal (roadmap M2–M4; docs/test-plan.md §9.2): the owner's S2 flow through the PAGE in SIMULATED mode —
her session (L/R/Sub, protection HP 100/100/22 confirmed, the cal, −30), ONE ladder for all speakers (BUG-088 flow) with ONE
pause-panel attestation, then a multi-position sequence P1 → P2 → P3 (the sim mic moved between positions via the sim hook H-1,
adapter.simSetPosition; no re-ladder, E-94) with no further attestation, then the design (Design page, its variants computed
by the page's own Pyodide worker) with the design result checks (cut-only, latency within the live budget, a prediction).
Then the D-065 black-box variant (a new session with only a channel list: black-box outputs, capped at −35) through ladder,
P1 and the design.

    E2E_BASE=http://127.0.0.1:8774 python3 -I -B tests/e2e/rehearsal_page_s2.py    (the e2e tier's nix python + chromium)

Shares setup/ladder/measure with tests/e2e/rehearsal_page.py. Sim only; skipped cleanly without the private fixture.
"""
import json, os, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rehearsal_page as R
from owner_rig import create_session

URL = R.URL
# per position: the sim room's channels moved (delay ms, gain factor) — a 1–2 m spread around the MLP; the noisy room base
MOVES = {1: {"0": [1.2, 0.8], "1": [-0.8, 1.15], "2": [0.6, 0.9]}, 2: {"0": [-1.0, 1.2], "1": [1.1, 0.85], "2": [-0.5, 1.1]}}   # string keys: JSON objects


def move_mic(page, pos_index):
    """Move the sim mic for position `pos_index` (≥ 1) inside the same audio session (H-1). → the new channels (or an error)."""
    return page.evaluate("""async (mv) => {
        const c = await import('/src/ui/context.js'); const { SIM_ROOMS } = await import('/src/engine/index.js');
        const raw = c.services.audio?.adapter?.raw; if (!raw || typeof raw.simSetPosition !== 'function') return { error: 'no simSetPosition' };
        const base = SIM_ROOMS[new URLSearchParams(location.search).get('room') || 'default'].channels;
        const ch = Object.fromEntries(Object.entries(base).map(([o, d]) => { const m = mv[o] || [0, 1];
            return [o, { ...d, delayMs: (d.delayMs ?? 10) + m[0], gain: (d.gain ?? 1) * m[1] }]; }));
        try { raw.simSetPosition(ch); return { ok: true }; } catch (e) { return { error: e.code || e.message }; } }""", MOVES[pos_index])


def long_report(page, label="S2 her session"):
    """Classify every longtask: during a programme (must be ≤ 150 ms), in the 2 s after a take ends (none > 150 ms), else (report)."""
    lt = page.evaluate("() => window.__qeLong || []"); pl = page.evaluate("() => window.__qePlay || []")
    err = page.evaluate("() => window.__qeLongErr || null")
    spans, takes_end, start, kind = [], [], None, None
    for t, k in pl + [[float("inf"), None]]:
        if start is not None:
            spans.append((start, t, kind))
            if kind == "measure": takes_end.append(t)
        start, kind = (t, k) if k else (None, None)
    during = [(a, d) for a, d in lt if any(s0 <= a <= s1 or s0 <= a + d <= s1 for s0, s1, _ in spans)]
    after = [(a, d) for a, d in lt if any(e <= a <= e + 2000 for e in takes_end)]
    rest = [(a, d) for a, d in lt if (a, d) not in during and (a, d) not in after]
    mx = lambda xs: round(max((d for _, d in xs), default=0.0), 1)
    print(f"INFO  longtasks {label}: total {len(lt)}, programmes {len(spans)} (takes {len(takes_end)}); max during programmes {mx(during)} ms, "
          f"max ≤ 2 s after a take {mx(after)} ms, max elsewhere (incl. the final analysis, inline in sim) {mx(rest)} ms{' · observer error ' + err if err else ''}")
    R.check(f"longtask ({label}): none > 150 ms while a programme plays", not err and all(d <= 150 for _, d in during), f"max {mx(during)} ms over {len(during)}")
    R.check(f"longtask ({label}): none > 150 ms in the 2 s after a take ends (post-take chain check)", not err and all(d <= 150 for _, d in after), f"max {mx(after)} ms over {len(after)}")
    return {"during": mx(during), "afterTake": mx(after), "elsewhere": mx(rest)}


def design(page):
    """Open the Design page; wait for the default variants to compute. → { template: { ok, checks, latency, predicted } }."""
    page.evaluate("location.hash = '#/design'")
    t0 = time.time(); out = {}
    while time.time() - t0 < 600:
        R.assert_sim(page)
        out = page.evaluate(f"""async () => {{ const s = {R.CTX}.store.get(); const ids = s.session?.designIds || [];
            return Object.fromEntries(ids.map((id) => {{ const d = s.designs?.[id]; const v = s.design?.variants?.[id]; const r = d?.result;
              return [d?.template || d?.params?.preset || id, {{ status: v?.status ?? null, error: v?.error ?? r?.error ?? null,
                cutOnly: r?.checks?.cutOnlyPass ?? null, maxGainDb: r?.checks?.maxGainDbFloat32 ?? null,
                latencyMs: r?.latencyMs ?? null, predicted: !!(r?.curves?.predicted && Object.keys(r.curves.predicted).length),
                warnings: (r?.warnings || []).map((w) => String(w.code ?? w)).slice(0, 8) }}]; }})); }}""")
        if out and all(v["status"] not in ("running", "queued", None) for v in out.values()):
            break
        page.wait_for_timeout(2000)
    return out


BB_CHANNELS = [{"out": 0, "role": "Out 1", "name": "Out 1", "kind": "main"}, {"out": 1, "role": "Out 2", "name": "Out 2", "kind": "main"},
               {"out": 2, "role": "Out 3", "name": "Out 3", "kind": "sub"}]


def blackbox_flow(page):
    """D-065 black box: a NEW session with only a channel list (no stored topology) → black-box outputs, capped at −35 (BB-1).
    The ladder at −35 (no attestation needed), P1, then the design. → (ladder rows, take, design results)."""
    page.evaluate("location.hash = '#/'"); page.wait_for_timeout(500)
    create_session(page, name=f"QE e2e black box {time.strftime('%H:%M:%S')}")
    page.wait_for_url("**#/setup")
    page.evaluate("""async (ch) => { const c = await import('/src/ui/context.js');
        c.services.session.update((s) => { const { topology, ...rest } = s.setup; return { ...s, setup: { ...rest, channels: ch } }; }); }""", BB_CHANNELS)
    page.wait_for_function(f"() => ({R.ENABLED})('open-audio')", timeout=15000)
    R.tid(page, "open-audio").click()
    page.wait_for_function(f"() => ({R.ENABLED})('run-safety-check')", timeout=15000)
    st = page.evaluate(f"async () => {R.CTX}.store.get().session.setup")
    R.check("black box: no stored topology, three channels", not st.get("topology") and len(st.get("channels", [])) == 3, json.dumps({k: st.get(k) for k in ("topology",)})[:120])
    R.tid(page, "run-safety-check").click()
    R.tid(page, "safety-dialog").wait_for(state="visible", timeout=5000)
    R.tid(page, "safety-gain").check(); R.tid(page, "safety-people").check()
    R.tid(page, "safety-confirm").click()
    page.wait_for_function(f"() => ({R.ENABLED})('ladder-start')", timeout=15000)
    page.wait_for_timeout(1100)
    page.locator("[data-testid=ladder-start]:visible").first.click()
    t0 = time.time()
    while time.time() - t0 < 600:
        ph = page.evaluate("() => [...document.querySelectorAll('[data-testid=ladder]')].map((e) => e.dataset.phase)")
        if ph and all(x not in ("running",) for x in ph) and time.time() - t0 > 5:
            break
        page.wait_for_timeout(500)
    rows = page.evaluate("() => [...document.querySelectorAll('[data-testid^=ladder-verdict-]')].map((e) => [e.dataset.testid, e.innerText])")
    R.check("black box: the ladder confirmed every output (≤ −35)", len(rows) >= 3 and all("confirmed" in t for _, t in rows), json.dumps(rows))
    card, m = R.measure(page, 0, 0)
    R.check("black box: P1 take ok + verified", (m or {}).get("status") == "ok" and (m or {}).get("verification") == "verified", json.dumps(m))
    return rows, m, design(page)


def main():
    if os.environ.get("E2E_REHEARSAL") != "1":                          # opt-in gate run, never in the default e2e tier (team-lead)
        print("SKIP  rehearsal_page_s2: set E2E_REHEARSAL=1 to run this dress rehearsal"); return 0
    if not os.path.exists(R.FIX):
        print(f"SKIP  rehearsal_page_s2: private fixture missing ({R.FIX})"); return 0
    topo = json.load(open(R.FIX))["topology"]
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        # team-lead (AD §105 task split): main-thread longtasks as the sim's proxy for the live gate heartbeat
        ctx.add_init_script("""window.__qeLong = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__qeLong.push([e.startTime, e.duration]); })
            .observe({ type: 'longtask', buffered: true }); } catch (e) { window.__qeLongErr = String(e); }""")
        page = ctx.new_page()
        errors = []
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.goto(URL)
        create_session(page)
        page.wait_for_url("**#/setup")
        R.assert_sim(page)
        R.setup(page, topo)
        page.evaluate("""async () => { const c = await import('/src/ui/context.js'); window.__qePlay = []; let cur = null;
            c.store.subscribe((st) => { const on = st.audio?.outputState === 'playing'; const k = on ? (st.audio?.playing?.kind ?? 'other') : null;
              if (k !== cur) { window.__qePlay.push([performance.now(), k]); cur = k; } }); }""")   # programme = the output really plays (outputState), not the analysis
        attest, rows = R.run_ladder(page)
        takes = []
        for i in range(3):
            if i:
                mv = move_mic(page, i)
                R.check(f"P{i + 1}: the sim mic moved inside the same audio session (H-1)", mv.get("ok") is True, json.dumps(mv))
            card, m = R.measure(page, i, attest)
            takes.append(m)
            R.check(f"P{i + 1}: take ok + verified", (m or {}).get("status") == "ok" and (m or {}).get("verification") == "verified", json.dumps(m))
        glog = page.evaluate(f"""async () => {{ const g = {R.CTX}.services.audio?.adapter?.raw?.governor; return g ? g.log.filter((e) => /attest|refused/.test(e.type)).map((e) => JSON.stringify(e).slice(0, 200)) : []; }}""")
        n_att = sum(1 for e in glog if '"chain-attestation"' in e)
        R.check("sequence: ONE attestation for the ladder plan + all three positions", n_att == 1 and not any("cleared" in e or "refused" in e for e in glog), json.dumps(glog)[:600])
        trips = page.evaluate(f"""async () => {{ const g = {R.CTX}.services.audio?.adapter?.raw?.governor; return g ? g.log.filter((e) => /trip|heartbeat/.test(JSON.stringify(e))).map((e) => JSON.stringify(e).slice(0, 200)) : []; }}""")
        R.check("no gate trip / 'heartbeat-missed' around the takes (sim: no worklet gate; live-only risk, AD §105)", not trips, json.dumps(trips)[:300])
        n = page.evaluate(f"async () => Object.values({R.CTX}.store.get().measurements || {{}}).filter((m) => m.status === 'ok').length")
        R.check("takes: three positions stored", n >= 3, str(n))
        long_report(page)
        res = design(page)
        print("INFO  design:", json.dumps(res)[:1500])
        R.check("design: the default variants computed without error", bool(res) and all(v["status"] == "done" or (v["status"] not in ("error",) and not v["error"]) for v in res.values()), json.dumps(res)[:400])
        for name, v in res.items():
            R.check(f"design {name}: cut-only (max gain ≤ 0 dB on the float32 taps)", v["cutOnly"] is True and (v["maxGainDb"] is None or v["maxGainDb"] <= 0), json.dumps(v)[:200])
            R.check(f"design {name}: a prediction per input", v["predicted"], json.dumps(v)[:200])
            if name == "live":
                lat = v["latencyMs"]
                worst = max(lat.values()) if isinstance(lat, dict) and lat else lat
                R.check("design live: latency within the 10 ms live budget", isinstance(worst, (int, float)) and worst <= 10, json.dumps(lat))
        # the D-065 black-box variant in its own session (her session must NOT be black box: no 'black-box-cap' above)
        bb_rows, bb_take, bb_res = blackbox_flow(page)
        print("INFO  black-box design:", json.dumps(bb_res)[:1200])
        long_report(page, "whole run incl. the black-box session")
        R.check("black box: the design computed without error", bool(bb_res) and all(not v["error"] and v["status"] != "error" for v in bb_res.values()), json.dumps(bb_res)[:400])
        for name, v in bb_res.items():
            R.check(f"black box design {name}: cut-only", v["cutOnly"] is True and (v["maxGainDb"] is None or v["maxGainDb"] <= 0), json.dumps(v)[:200])
        glog2 = page.evaluate(f"""async () => {{ const g = {R.CTX}.services.audio?.adapter?.raw?.governor; return g ? g.log.filter((e) => /refused/.test(e.type)).map((e) => JSON.stringify(e).slice(0, 200)) : []; }}""")
        R.check("black box: no refusal at −35 (the BB-1 cap is respected, not hit)", not glog2, json.dumps(glog2)[:300])
        bad = [e for e in errors if "safety-unlock.json" not in e and "404" not in e]
        R.check("console: no errors besides the known 404s", not bad, " | ".join(bad[:3]))
        browser.close()
    failed = [r for r in R.results if not r[1]]
    print(f"rehearsal_page_s2: {len(R.results) - len(failed)}/{len(R.results)} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
