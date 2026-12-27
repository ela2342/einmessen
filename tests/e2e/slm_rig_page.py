"""SLM comparison rig page (tests/live/slm_compare/index.html), headless (team lead 2026-12-27; worker-design's check,
QE harness conventions). Chromium's fake mic plays a synthetic pink-noise WAV generated here; a MOCKED REW on its own
free port answers the rig server's whitelisted GETs (EINMESSEN_RIG_REW_PORT); rig_server.py serves the app checkout on
its own free port, writing to a temp dir. Checks: the page reaches 'running', the rows render (Z wide next to REW's Z,
the "(REW's Z = Z wide)" hint, "REW is set to …" elsewhere, the 30 s Leq rows), no page or console errors; safety: only
GETs reach the mock, nothing from the page goes to :4735, the page is opened with ?mic=fake only. Opt-in
(E2E_REHEARSAL=1); screenshots to ui_gate.screens_dir() as rig-<view>-<w>x<h>.png.

    E2E_REHEARSAL=1 E2E_HASH=<app hash> [E2E_APP_DIR=<app checkout>] python3 -I -B tests/e2e/slm_rig_page.py
    (or: tests/e2e/clean_gate.sh <app-hash> <port> rig)
"""
import http.server, json, math, os, random, shutil, socket, struct, subprocess, sys, tempfile, threading, time, wave

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rehearsal_page as R                                         # noqa: E402 (check(), results)
import ui_gate as G                                                # noqa: E402 (screens_dir)

APP = os.path.abspath(os.environ.get("E2E_APP_DIR") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
FS, WAV_S, RUN_S = 48000, 50, 40          # the fake mic loops the WAV; RUN_S > 30 s so the 30 s Leq rows have values
W, H = 1440, 900
REW_REAL_PORT = 4735


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def pink_wav(path, seconds=WAV_S, seed=7):
    """synthetic pink noise (Paul Kellet's filter on white noise), 48 kHz mono 16 bit, about −30 dBFS RMS; stdlib only."""
    rnd, b, out = random.Random(seed), [0.0] * 7, bytearray()
    for _ in range(FS * seconds):
        w = rnd.uniform(-1, 1)
        b[0] = 0.99886 * b[0] + w * 0.0555179; b[1] = 0.99332 * b[1] + w * 0.0750759; b[2] = 0.96900 * b[2] + w * 0.1538520
        b[3] = 0.86650 * b[3] + w * 0.3104856; b[4] = 0.55000 * b[4] + w * 0.5329522; b[5] = -0.7616 * b[5] - w * 0.0168980
        p = (sum(b[:6]) + b[6] + w * 0.5362) * 0.01
        b[6] = w * 0.115926
        out += struct.pack("<h", max(-32767, min(32767, int(p * 32767))))
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1); wf.setsampwidth(2); wf.setframerate(FS); wf.writeframes(bytes(out))


class MockRew(http.server.BaseHTTPRequestHandler):
    """REW's SPL meter on Z Slow with a Z Leq that runs from the server's start; anything but GET is recorded and refused."""
    seen, t0 = [], time.time()

    def do_GET(self):
        MockRew.seen.append(("GET", self.path))
        el = time.time() - MockRew.t0 + 1.0
        body = ({"meterNumber": 1, "splWeighting": "Z", "leqWeighting": "Z", "selWeighting": "Z", "filter": "Slow",
                 "spl": 62.0 + 0.5 * math.sin(el / 3), "leq": 62.0, "elapsedTime": el, "isRollingLeq": False}
                if self.path.endswith("/levels") else {"path": self.path})
        d = json.dumps(body).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(d)))
        self.end_headers(); self.wfile.write(d)

    def refuse(self):
        MockRew.seen.append((self.command, self.path)); self.send_response(405); self.end_headers()
    do_POST = do_PUT = do_DELETE = do_PATCH = refuse

    def log_message(self, *a):
        pass


def wait_for(page, js, what, timeout_s):
    """a bounded wait; on timeout, FAIL with what the page showed."""
    try:
        page.wait_for_function(js, timeout=int(timeout_s * 1000))
        return True
    except Exception:
        seen = page.evaluate("() => ({ state: document.querySelector('#state')?.textContent, log: document.querySelector('#log')?.textContent?.slice(0, 300) })")
        R.check(what, False, f"timeout after {timeout_s:.0f} s; page shows {json.dumps(seen)}")
        return False


def rows(page):
    return page.eval_on_selector_all("#levels tbody tr", "rs => rs.map(r => Array.from(r.children).map(c => c.textContent.trim()))")


def main():
    if os.environ.get("E2E_REHEARSAL") != "1":
        print("SKIP  slm_rig_page: set E2E_REHEARSAL=1 to run this check"); return 0
    from playwright.sync_api import sync_playwright
    # QE: the mock is only reached if the app's rig server honours the port hook; an older rig_server.py would poll the
    # REAL REW on :4735 instead. Refuse to start the rig server at all without the hook.
    with open(os.path.join(APP, "tests", "live", "slm_compare", "rig_server.py"), encoding="utf-8") as f:
        hooked = "EINMESSEN_RIG_REW_PORT" in f.read()
    R.check("safety: the app's rig server takes the mocked REW port (EINMESSEN_RIG_REW_PORT)", hooked, APP)
    if not hooked:
        print("slm_rig_page: not started (no REW port hook in the app's rig_server.py)"); return 1
    tmp = tempfile.mkdtemp(prefix="slm-rig-page-")
    rew = http.server.ThreadingHTTPServer(("127.0.0.1", 0), MockRew)
    threading.Thread(target=rew.serve_forever, daemon=True).start()
    port = free_port()
    env = dict(os.environ, EINMESSEN_RIG_REW_PORT=str(rew.server_address[1]), EINMESSEN_RIG_OUT=os.path.join(tmp, "out"))
    srv = None
    console, errors, requests = [], [], []
    try:
        wav = os.path.join(tmp, "pink.wav"); pink_wav(wav)
        log = open(os.path.join(tmp, "server.log"), "w")
        srv = subprocess.Popen([sys.executable, "-I", "tests/live/slm_compare/rig_server.py", str(port)], cwd=APP, env=env,
                               stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL)
        base = f"http://127.0.0.1:{port}"
        for _ in range(80):                                              # ≤ 20 s for the server
            try:
                socket.create_connection(("127.0.0.1", port), 0.25).close(); break
            except OSError:
                time.sleep(0.25)
        url = f"{base}/tests/live/slm_compare/index.html?mic=fake"
        R.check("safety: the page is opened with ?mic=fake only", url.endswith("?mic=fake"), url)
        with sync_playwright() as pw:
            br = pw.chromium.launch(headless=True, args=["--mute-audio", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
                                                         f"--use-file-for-fake-audio-capture={wav}"])
            ctx = br.new_context(viewport={"width": W, "height": H})
            ctx.grant_permissions(["microphone"], origin=base)
            page = ctx.new_page()
            page.on("console", lambda m: console.append(f"{m.type}: {m.text}"))
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("request", lambda q: requests.append(q.url))
            page.goto(url, timeout=20000)
            R.check("rig page loads (Start button)", page.locator("#start").count() == 1, page.title())
            page.screenshot(path=os.path.join(G.screens_dir(), f"rig-loaded-{W}x{H}.png"), full_page=True)
            page.click("#start")
            if wait_for(page, "document.querySelector('#state').textContent.startsWith('running')", "rig page reaches 'running' after Start", 20):
                R.check("rig page reaches 'running' after Start", True, page.text_content("#state"))
                page.wait_for_timeout(8000)
                page.screenshot(path=os.path.join(G.screens_dir(), f"rig-running-{W}x{H}.png"), full_page=True)
                deadline = time.time() + RUN_S + 20                      # the 30 s Leq rows: ≤ RUN_S + 20 s
                js = "() => [...document.querySelectorAll('#levels tbody tr')].some(r => r.textContent.includes('LZweq') && /\\d/.test(r.children[1]?.textContent || ''))"
                wait_for(page, js, "the 30 s Leq rows get values", max(1, deadline - time.time()))
                page.screenshot(path=os.path.join(G.screens_dir(), f"rig-leq-{W}x{H}.png"), full_page=True)
                by = {r[0]: r for r in rows(page) if r}
                cell = lambda k, i: (by.get(k) or [""] * 4)[i] if len(by.get(k) or []) > i else ""
                align = page.evaluate("() => { const c = document.querySelector('#levels td.leq-caption'); return c ? getComputedStyle(c).textAlign : null; }")
                R.check("rows: the 30 s Leq caption reads left-aligned", align in ("left", "start"), repr(align))
                R.check("rows: LZwS and LZwF (Z wide) are shown", "LZwS (Z wide)" in by and "LZwF (Z wide)" in by, json.dumps(sorted(by)))
                R.check("rows: REW's Z Slow value next to LZwS", cell("LZwS (Z wide)", 3).replace(".", "", 1).isdigit(), cell("LZwS (Z wide)", 3))
                R.check("rows: the hint \"(REW's Z = Z wide)\" next to IEC LZS", "(REW's Z = Z wide)" in cell("LZS", 3), cell("LZS", 3))
                R.check("rows: the other rows say what REW is set to", all("REW is set to Z Slow" in cell(k, 3) for k in ("LAS", "LAF", "LCS", "LCF", "LZF")),
                        json.dumps({k: cell(k, 3) for k in ("LAS", "LAF", "LCS", "LCF", "LZF")}))
                leq = ("LAeq, last 30 s", "LCeq, last 30 s", "LZeq, last 30 s", "LZweq (Z wide), last 30 s")
                R.check("rows: all four 30 s Leq rows have an einmessen value", all(any(ch.isdigit() for ch in cell(k, 1)) for k in leq),
                        json.dumps({k: cell(k, 1) for k in leq}))
                R.check("rows: REW's Leq in the Z rows, its weighting named in A and C",
                        cell("LZweq (Z wide), last 30 s", 3).startswith("62") and "(REW's Z = Z wide)" in cell("LZeq, last 30 s", 3)
                        and all("REW's Leq is Z-weighted" in cell(k, 3) for k in leq[:2]), json.dumps({k: cell(k, 3) for k in leq}))
            br.close()
    finally:
        if srv:
            srv.terminate()
            try:
                srv.wait(5)
            except subprocess.TimeoutExpired:
                srv.kill()
        rew.shutdown(); rew.server_close()
        shutil.rmtree(tmp, ignore_errors=True)
    R.check("no page errors", not errors, "; ".join(errors)[:400])
    R.check("no console errors", not [c for c in console if c.startswith("error")], "; ".join(c for c in console if c.startswith("error"))[:400])
    R.check("safety: only GETs reached the mocked REW", all(m == "GET" for m, _ in MockRew.seen) and MockRew.seen,
            json.dumps(sorted({f"{m} {p}" for m, p in MockRew.seen})))
    R.check("safety: the rig server read the mocked REW (its poll reached the mock)", any(p.endswith("/spl-meter/1/levels") for _, p in MockRew.seen), "")
    R.check(f"safety: nothing from the page went to :{REW_REAL_PORT}", not [u for u in requests if f":{REW_REAL_PORT}" in u],
            json.dumps([u for u in requests if f":{REW_REAL_PORT}" in u][:5]))
    failed = [r for r in R.results if not r[1]]
    print(f"slm_rig_page: {len(R.results) - len(failed)}/{len(R.results)} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
