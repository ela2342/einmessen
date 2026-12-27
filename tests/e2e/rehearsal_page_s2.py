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
import ui_gate as G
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


def _vals(x):
    """A per-driver dict → its values; a number → [number]; None → []."""
    return list(x.values()) if isinstance(x, dict) else ([] if x is None else [x])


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
    R.assert_sim(page)
    page.evaluate("""async (ch) => { const c = await import('/src/ui/context.js');
        c.services.session.update((s) => { const { topology, ...rest } = s.setup; return { ...s, setup: { ...rest, channels: ch } }; }); }""", BB_CHANNELS)
    # the audio of the previous session may still be open (a session switch need not close it): open only if offered
    page.wait_for_function(f"() => ({R.ENABLED})('open-audio') || ({R.ENABLED})('run-safety-check')", timeout=int(30000 * R.TSCALE))
    if page.evaluate(f"() => ({R.ENABLED})('open-audio')"):
        R.tid(page, "open-audio").click()
    page.wait_for_function(f"() => ({R.ENABLED})('run-safety-check')", timeout=int(30000 * R.TSCALE))
    # her mic cal in this session too (without a cal and without the "design uncalibrated" consent the design waits: needs-confirm)
    cal = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "fixtures", "mic", "7161942.txt")
    page.locator("input[type=file][accept*='.txt']").first.set_input_files(cal); page.wait_for_timeout(800)
    R.check("black box: the mic cal loaded", bool(page.evaluate(f"async () => {R.CTX}.store.get().session.setup.micCalId || null")), "")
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
    topo = R.load_topology()
    if topo is None:
        print(f"SKIP  rehearsal_page_s2: topology fixture missing ({R.TOPO_PATH})"); return 0
    R.SETUP_TOPO.clear(); R.SETUP_TOPO.update(topo)
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        ctx.add_init_script(R.LONGTASK_INIT)          # team-lead (AD §105 task split): main-thread longtasks, the sim's heartbeat proxy
        if R.AUDIO == "loopback":
            ctx.add_init_script(R.HEARTBEAT_INIT)     # the gate heartbeat sends themselves (AD: gaps, not only long tasks)
        page = ctx.new_page()
        page.set_default_timeout(int(30000 * R.TSCALE))
        errors = []
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        warns = []
        page.on("console", lambda m: warns.append(m.text))   # every type: heartbeat traces + engine stop reasons
        page.goto(URL)
        if os.environ.get("E2E_S2_ONLY_BLACKBOX") == "1":                # item (3): the black-box session alone
            page.get_by_test_id("new-session-name").wait_for(state="visible", timeout=15000)   # the page must have rendered first
            R.watch_programmes(page)                                     # (the sim indicator appears with a session: blackbox_flow asserts it)
            bb_rows, bb_take, bb_res = blackbox_flow(page)
            print("INFO  black-box design:", json.dumps(bb_res)[:1200])
            R.check("black box: the design computed without error", bool(bb_res) and all(not v["error"] and v["status"] != "error" for v in bb_res.values()), json.dumps(bb_res)[:400])
            for name, v in bb_res.items():
                R.check(f"black box design {name}: cut-only", v["cutOnly"] is True and all(g <= 0 for g in _vals(v["maxGainDb"])), json.dumps(v["maxGainDb"])[:200])
            gl = page.evaluate(f"""async () => {{ const g = {R.CTX}.services.audio?.adapter?.raw?.governor; return g ? g.log.filter((e) => /refused/.test(e.type)).map((e) => JSON.stringify(e).slice(0, 200)) : []; }}""")
            R.check("black box: no refusal at −35", not gl, json.dumps(gl)[:300])
            R.long_report(page, "black-box session", dump=os.environ.get("E2E_LONGTASK_DUMP"), gate=False)
            browser.close(); failed = [r for r in R.results if not r[1]]
            print(f"rehearsal_page_s2: {len(R.results) - len(failed)}/{len(R.results)} passed (black box only)"); return 1 if failed else 0
        create_session(page, os.environ.get("E2E_SESSION_NAME"))
        page.wait_for_url("**#/setup")
        R.assert_sim(page)
        R.setup(page, topo)
        R.watch_programmes(page)
        attest, rows = R.run_ladder(page)
        takes = []
        for i in range(3):
            if i and R.AUDIO == "loopback":
                print(f"INFO  P{i + 1}: loopback has one fixed mic path (no positions); the owner moves her mic")
            elif i:
                mv = move_mic(page, i)
                R.check(f"P{i + 1}: the sim mic moved inside the same audio session (H-1)", mv.get("ok") is True, json.dumps(mv))
            try:
                card, m = R.measure(page, i, attest)
            except Exception as e:                                   # e.g. measure-start never enabled (a refused plan)
                R.check(f"P{i + 1}: measurement ran", False, f"{type(e).__name__}: {str(e).splitlines()[0][:120]}")
                break
            takes.append(m)
            R.check(f"P{i + 1}: take ok + verified", (m or {}).get("status") == "ok" and (m or {}).get("verification") == "verified", json.dumps(m))
        glog = page.evaluate(f"""async () => {{ const g = {R.CTX}.services.audio?.adapter?.raw?.governor; return g ? g.log.filter((e) => /attest|refused/.test(e.type)).map((e) => JSON.stringify(e).slice(0, 200)) : []; }}""")
        n_att = sum(1 for e in glog if '"chain-attestation"' in e)
        R.check("sequence: ONE attestation for the ladder plan + all three positions" if R.OWNER_FIXTURE else "sequence: at most ONE attestation (black-box fixture: none needed)",
                (n_att == 1 if R.OWNER_FIXTURE else n_att <= 1) and not any("cleared" in e or "refused" in e for e in glog), json.dumps(glog)[:600])
        trips = page.evaluate(f"""async () => {{ const g = {R.CTX}.services.audio?.adapter?.raw?.governor; return g ? g.log.filter((e) => /trip|heartbeat/.test(JSON.stringify(e))).map((e) => JSON.stringify(e).slice(0, 200)) : []; }}""")
        R.check("no gate trip / 'heartbeat-missed' around the takes (sim: no worklet gate; live-only risk, AD §105)", not trips, json.dumps(trips)[:300])
        n = page.evaluate(f"async () => Object.values({R.CTX}.store.get().measurements || {{}}).filter((m) => m.status === 'ok').length")
        R.check("takes: three positions stored", n >= 3, str(n))
        R.long_report(page, "S2 her session", dump=os.environ.get("E2E_LONGTASK_DUMP"))
        R.heartbeat_report(page, "S2 her session")
        if os.environ.get("E2E_S2_STOP_AFTER_TAKES") == "1":            # playback longtask numbers only (team-lead), skip design + black box
            browser.close(); failed = [r for r in R.results if not r[1]]
            print(f"rehearsal_page_s2: {len(R.results) - len(failed)}/{len(R.results)} passed (stopped after the takes)"); return 1 if failed else 0
        res = design(page)
        print("INFO  design:", json.dumps(res)[:1500])
        if os.environ.get("E2E_UI_GATE", "1") == "1":
            G.check_controls(page, "design", G.DESIGN, R.check); G.shoot(page, "S2", "design"); G.hero(page, "einmessen-design")
            page.evaluate("location.hash = '#/dashboard'"); page.wait_for_timeout(800)
            G.hero(page, "einmessen-dashboard-design")                  # the Dashboard once a design exists (Response filled)
            page.evaluate("location.hash = '#/design'"); page.wait_for_timeout(800)
            page.evaluate("location.hash = '#/export'"); page.wait_for_timeout(800)
            G.check_controls(page, "export", G.EXPORT, R.check); G.shoot(page, "S2", "export")
            page.evaluate("location.hash = '#/measure'"); page.wait_for_timeout(500)
            G.shoot(page, "S2", "measure")
            print(f"INFO  screenshots: {G.screens_dir()}")
        R.check("design: the default variants computed without error", bool(res) and all(v["status"] == "done" or (v["status"] not in ("error",) and not v["error"]) for v in res.values()), json.dumps(res)[:400])
        for name, v in res.items():
            R.check(f"design {name}: cut-only (max gain ≤ 0 dB on the float32 taps, every driver)", v["cutOnly"] is True and all(g <= 0 for g in _vals(v["maxGainDb"])), json.dumps(v["maxGainDb"])[:200])
            R.check(f"design {name}: a prediction per input", v["predicted"], json.dumps(v)[:200])
            if name == "live":
                lat = v["latencyMs"]
                worst = max(_vals(lat), default=None)
                R.check("design live: latency within the 10 ms live budget (worst driver)", isinstance(worst, (int, float)) and worst <= 10, json.dumps(lat))
        # the D-065 black-box variant in its own session (her session must NOT be black box: no 'black-box-cap' above).
        # Loopback: skipped (it opens sim devices by label); her session (P1–P3, design, export) is the loopback rehearsal.
        if R.AUDIO != "loopback":
            bb_rows, bb_take, bb_res = blackbox_flow(page)
            print("INFO  black-box design:", json.dumps(bb_res)[:1200])
            R.long_report(page, "whole run incl. the black-box session", gate=False)
            R.check("black box: the design computed without error", bool(bb_res) and all(not v["error"] and v["status"] != "error" for v in bb_res.values()), json.dumps(bb_res)[:400])
            for name, v in bb_res.items():
                R.check(f"black box design {name}: cut-only", v["cutOnly"] is True and all(g <= 0 for g in _vals(v["maxGainDb"])), json.dumps(v["maxGainDb"])[:200])
            glog2 = page.evaluate(f"""async () => {{ const g = {R.CTX}.services.audio?.adapter?.raw?.governor; return g ? g.log.filter((e) => /refused/.test(e.type)).map((e) => JSON.stringify(e).slice(0, 200)) : []; }}""")
            R.check("black box: no refusal at −35 (the BB-1 cap is respected, not hit)", not glog2, json.dumps(glog2)[:300])
        R.print_traces(warns)
        bad = [e for e in errors if "safety-unlock.json" not in e and "404" not in e]
        R.check("console: no errors besides the known 404s", not bad, " | ".join(bad[:3]))
        browser.close()
    failed = [r for r in R.results if not r[1]]
    print(f"rehearsal_page_s2: {len(R.results) - len(failed)}/{len(R.results)} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
