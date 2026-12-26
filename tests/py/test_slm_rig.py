"""SLM comparison rig (tests/live/slm_compare/), offline: the REW whitelist, the rig server against a MOCKED REW, the
independent reference, and the analysis end to end on a synthetic session (einmessen side through replay.mjs = the
shipped LiveCore + cal, G on and off, as the page). No REW, no audio device, nothing played.

    nix develop ~/hacks/rew-api --command python3 -I tests/py/test_slm_rig.py -v
"""
import http.server, json, os, shutil, subprocess, sys, tempfile, threading, time, unittest, urllib.error, urllib.parse, urllib.request

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
RIG = os.path.join(REPO, "tests", "live", "slm_compare")
sys.path.insert(0, RIG)
import rew_read  # noqa: E402
import reference as R  # noqa: E402
import analyze as A  # noqa: E402

CAL = os.path.join(REPO, "tests", "fixtures", "mic", "7161942.txt")
FS = 48000


def _read(path, encoding="utf-8"):
    with open(path, encoding=encoding) as fh:
        return fh.read()


def node():
    n = shutil.which("node")
    return [n] if n else ["nix", "shell", "nixpkgs#nodejs", "--command", "node"]


class MockRew(http.server.BaseHTTPRequestHandler):
    seen = []
    level = {"meterNumber": 1, "splWeighting": "Z", "filter": "Slow", "spl": 55.5, "leq": 56.0, "elapsedTime": 1000.0}

    def do_GET(self):
        MockRew.seen.append(("GET", self.path))
        b = json.dumps(MockRew.level if self.path.endswith("/levels") else {"path": self.path}).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b)))
        self.end_headers(); self.wfile.write(b)

    def do_POST(self):
        MockRew.seen.append(("POST", self.path)); self.send_response(500); self.end_headers()
    do_PUT = do_DELETE = do_POST

    def log_message(self, *a):
        pass


def serve(handler):
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


class RewWhitelist(unittest.TestCase):
    def test_selftest(self):
        self.assertEqual(rew_read.selftest(), 0)

    def test_get_through_the_whitelist_only(self):
        MockRew.seen = []
        s = serve(MockRew)
        try:
            r = rew_read.get(rew_read.POLLED, port=s.server_address[1])
            self.assertTrue(r["ok"]); self.assertEqual(r["body"]["spl"], 55.5)
            for bad in ("/spl-meter/1/command", "/spl-meter/1/subscribe", "/generator/command"):
                with self.assertRaises(PermissionError):
                    rew_read.get(bad, port=s.server_address[1])
            self.assertEqual(MockRew.seen, [("GET", "/spl-meter/1/levels")])          # nothing else reached "REW"
        finally:
            s.shutdown(); s.server_close()

    def test_unreachable_is_reported_not_raised(self):
        s = serve(MockRew); port = s.server_address[1]; s.shutdown(); s.server_close()
        r = rew_read.get(rew_read.POLLED, port=port, timeout=0.5)
        self.assertFalse(r["ok"]); self.assertIn("unreachable", r["error"])

    def test_no_write_method_in_the_code(self):
        src = _read(os.path.join(RIG, "rew_read.py"))
        body = src.split("def selftest")[0]
        for m in ('"POST"', '"PUT"', '"DELETE"', '"PATCH"'):
            self.assertNotIn(m, body, m)
        self.assertEqual(src.count(".request("), 1)


class RigServer(unittest.TestCase):
    def setUp(self):
        import rig_server
        self.out = tempfile.mkdtemp(prefix="slm-rig-")
        rig_server.OUT = self.out
        rig_server._rew_last.update({"t": 0.0, "resp": None}); rig_server._rew_session.clear()
        MockRew.seen = []
        self.rew = serve(MockRew)
        self.rs = rig_server
        self.srv = rig_server.make_server(0, rew=True, rew_port=self.rew.server_address[1])
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.base = f"http://127.0.0.1:{self.srv.server_address[1]}"

    def tearDown(self):
        self.srv.shutdown(); self.srv.server_close(); self.rew.shutdown(); self.rew.server_close()
        shutil.rmtree(self.out, ignore_errors=True)

    def req(self, path, data=None, ctype="application/json", base=None):
        r = urllib.request.Request((base or self.base) + path, data=data, headers={"Content-Type": ctype} if data is not None else {})
        try:
            with urllib.request.urlopen(r, timeout=10) as resp:
                return resp.status, resp.read()
        except urllib.error.HTTPError as e:
            with e:                                                     # close it (the py tier fails on unraisables)
                return e.code, e.read()

    def test_rew_proxy_reads_levels_and_rate_limits(self):
        code, b = self.req("/rig/rew")
        j = json.loads(b)
        self.assertEqual(code, 200); self.assertTrue(j["ok"]); self.assertFalse(j["cached"]); self.assertEqual(j["body"]["splWeighting"], "Z")
        j2 = json.loads(self.req("/rig/rew")[1])                      # immediately again: answered from the cache
        self.assertTrue(j2["cached"])
        self.assertEqual(MockRew.seen, [("GET", "/spl-meter/1/levels")])
        time.sleep(self.rs.REW_MIN_INTERVAL_S + 0.05)
        self.assertFalse(json.loads(self.req("/rig/rew")[1])["cached"])
        self.assertEqual(len(MockRew.seen), 2)

    def test_session_reads_once(self):
        j = json.loads(self.req("/rig/rew-session")[1])
        self.assertTrue(j["ok"])
        self.assertEqual(MockRew.seen, [("GET", p) for p in rew_read.SESSION_READS])
        self.req("/rig/rew-session")                                  # cached: no second round
        self.assertEqual(len(MockRew.seen), len(rew_read.SESSION_READS))

    def test_no_rew_sends_nothing(self):
        srv = self.rs.make_server(0, rew=False, rew_port=self.rew.server_address[1])
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        try:
            base = f"http://127.0.0.1:{srv.server_address[1]}"
            for p in ("/rig/rew", "/rig/rew-session"):
                j = json.loads(self.req(p, base=base)[1])
                self.assertEqual((j["ok"], j["error"]), (False, "rew-disabled"), p)
            self.assertEqual(MockRew.seen, [])
        finally:
            srv.shutdown(); srv.server_close()

    def test_version(self):
        j = json.loads(self.req("/rig/version")[1])
        self.assertIn("commit", j); self.assertIn("dirty", j)

    def test_log_and_audio_sinks(self):
        code, _ = self.req("/rig/log?session=s-1", json.dumps({"records": [{"kind": "meta", "fs": FS}, {"kind": "em", "s": "AS"}]}).encode())
        self.assertEqual(code, 200)
        lines = [json.loads(l) for l in _read(os.path.join(self.out, "s-1.jsonl")).splitlines()]
        self.assertEqual([l["kind"] for l in lines], ["meta", "em"]); self.assertIn("rx", lines[0])
        x = np.arange(10, dtype="<f4")
        for seq in (0, 1):
            code, _ = self.req(f"/rig/audio?session=s-1&seq={seq}&frame={100 + 10 * seq}", x.tobytes(), "application/octet-stream")
            self.assertEqual(code, 200)
        self.assertEqual(np.fromfile(os.path.join(self.out, "s-1.f32"), "<f4").tolist(), x.tolist() * 2)
        idx = [json.loads(l) for l in _read(os.path.join(self.out, "s-1.f32.jsonl")).splitlines()]
        self.assertEqual([(e["frame"], e["offsetSamples"], e["n"]) for e in idx], [(100, 0, 10), (110, 10, 10)])
        self.assertEqual(A.segments(idx), [(100, 0, 20)])
        self.assertEqual(A.segments(idx + [{"seq": 2, "frame": 500, "offsetSamples": 20, "n": 10}]), [(100, 0, 20), (500, 20, 10)])

    def test_private_paths_are_never_served(self):
        """AD (low): local/, tests/fixtures/private/, tests/live/out/ and .git are 404, also via ../ or %-encoding."""
        for p in ("/local/safety-unlock.json", "/tests/fixtures/private/x.txt", "/tests/live/out/slm-1.jsonl", "/.git/config",
                  "/tests/../local/x", "/%6cocal/x", "/tests/fixtures/%70rivate/x", "/tests/live/slm_compare/../out/x",
                  "/local", "/sub/.git/HEAD",
                  "/LOCAL/x", "/Local/safety-unlock.json", "/tests/Fixtures/Private/x", "/.GIT/HEAD", "/Tests/Live/Out/x",
                  "/%4cOCAL/x", "/sub/.Git/config"):                         # AD PR-1: case-insensitive file systems
            self.assertTrue(self.rs.is_private(urllib.parse.urlsplit(p).path), p)
            self.assertEqual(self.req(p)[0], 404, p)
        for p in ("/tests/live/slm_compare/index.html", "/tests/fixtures/mic/7161942.txt", "/src/engine/cal.js", "/localish.txt"):
            self.assertFalse(self.rs.is_private(p), p)
        self.assertEqual(self.req("/tests/live/slm_compare/index.html")[0], 200)
        # realpath: a symlink pointing into a private directory is private too (resolved on disk)
        d = tempfile.mkdtemp(prefix="slm-priv-")
        try:
            os.makedirs(os.path.join(d, "local")); os.makedirs(os.path.join(d, "pub"))
            os.symlink(os.path.join(d, "local"), os.path.join(d, "pub", "link"))
            old = self.rs.ROOT
            self.rs.ROOT = d
            try:
                self.assertTrue(self.rs.is_private("/pub/link/secret.txt"))
                self.assertFalse(self.rs.is_private("/pub/other.txt"))
            finally:
                self.rs.ROOT = old
        finally:
            shutil.rmtree(d, ignore_errors=True)

    def test_refusals(self):
        self.assertEqual(self.req("/rig/log?session=../x", b"{}")[0], 400)
        self.assertEqual(self.req("/rig/log?session=s-2", b"not json")[0], 400)
        self.assertEqual(self.req("/rig/audio?session=s-2&seq=0&frame=0", b"abc", "application/octet-stream")[0], 400)
        self.assertEqual(self.req("/rig/nope?session=s-2", b"{}")[0], 404)


class ServerProcess(unittest.TestCase):
    def test_main_starts_and_serves_the_page(self):
        """The command the owner's run uses: `rig_server.py <port> --no-rew` starts, serves the page, sends nothing to REW."""
        import socket
        with socket.socket() as so:
            so.bind(("127.0.0.1", 0)); port = so.getsockname()[1]
        out = tempfile.mkdtemp(prefix="slm-proc-")
        env = dict(os.environ, EINMESSEN_RIG_OUT=out)
        p = subprocess.Popen([sys.executable, "-I", os.path.join(RIG, "rig_server.py"), str(port), "--no-rew"], env=env,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        try:
            line = p.stdout.readline()
            self.assertIn(f"http://localhost:{port}/tests/live/slm_compare/index.html", line)
            self.assertIn("REW off", line)
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/tests/live/slm_compare/index.html", timeout=5) as r:
                self.assertIn(b"Start", r.read())
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/rig/rew", timeout=5) as r:
                self.assertEqual(json.loads(r.read())["error"], "rew-disabled")
        finally:
            p.terminate(); p.wait(5); p.stdout.close(); shutil.rmtree(out, ignore_errors=True)


class NoRewBeforeStart(unittest.TestCase):
    """AD RW-1: REW is read only while a comparison the owner started is open: nothing at import, at server start, or when
    the page and its modules load; the page reads REW only from inside start() (after the Start click)."""

    def test_server_sends_nothing_until_the_page_asks(self):
        import socket
        MockRew.seen = []
        rew = serve(MockRew)
        with socket.socket() as so:
            so.bind(("127.0.0.1", 0)); port = so.getsockname()[1]
        out = tempfile.mkdtemp(prefix="slm-rw1-")
        env = dict(os.environ, EINMESSEN_RIG_OUT=out, EINMESSEN_RIG_REW_PORT=str(rew.server_address[1]))
        p = subprocess.Popen([sys.executable, "-I", os.path.join(RIG, "rig_server.py"), str(port)], env=env,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        try:
            self.assertIn("REW on", p.stdout.readline())
            time.sleep(1.0)
            for path in ("/tests/live/slm_compare/index.html", "/tests/live/slm_compare/rig.js",
                         "/tests/live/slm_compare/rigcore.js", "/rig/version"):
                with urllib.request.urlopen(f"http://127.0.0.1:{port}{path}", timeout=5) as r:
                    r.read()
            self.assertEqual(MockRew.seen, [], "REW was contacted before the page asked")
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/rig/rew", timeout=5) as r:
                self.assertTrue(json.loads(r.read())["ok"])
            self.assertEqual(MockRew.seen, [("GET", "/spl-meter/1/levels")])
        finally:
            p.terminate(); p.wait(5); p.stdout.close(); rew.shutdown(); rew.server_close()
            shutil.rmtree(out, ignore_errors=True)

    def test_page_reads_rew_only_inside_start(self):
        js = _read(os.path.join(RIG, "rig.js"))
        a = js.index("async function start()")
        b = js.index("\n}\n", a)
        for m in ("/rig/rew", "/rig/rew-session"):
            pos = [i for i in range(len(js)) if js.startswith(f"'{m}'", i)]
            self.assertTrue(pos, m)
            self.assertTrue(all(a < i < b for i in pos), f"{m} used outside start()")
        self.assertIn("$('start').addEventListener('click'", js[b:])                  # start() runs only on the click
        self.assertEqual(js[b:].count("start()"), 1)


class Reference(unittest.TestCase):
    def test_weighting_table(self):
        """IEC 61672-1 Table 3 values, at the exact base-10 frequencies 1000·10^(n/10) the table refers to."""
        ex = lambda n: 1000 * 10 ** (n / 10)
        for kind, f, db in (("A", ex(0), 0.0), ("A", ex(-10), -19.1), ("A", ex(-15), -39.4), ("A", ex(10), -2.5),
                            ("C", ex(0), 0.0), ("C", ex(-15), -3.0), ("C", ex(10), -4.4), ("Z", 50, 0.0)):
            self.assertAlmostEqual(float(R.weighting_db(kind, np.array([f]))[0]), db, delta=0.05, msg=(kind, f))

    def test_fir_realises_the_prototype(self):
        """The zero-phase FIR's magnitude vs the target at the 1/3-oct centres: within 0.1 dB from 20 Hz to 20 kHz and
        0.5 dB at 10–20 Hz (where A is −70…−50 dB; class 1 allows +2.5/−∞ there)."""
        fc = R.thirds_hz(10, 20000)
        for kind in "ACZ":
            h = R.fir(kind, FS, None, "nocal")
            err = np.abs(R.realised_db(h, FS, fc) - R.response_db(kind, fc, None, "nocal"))
            hi, lo = fc >= 19.9, fc < 19.9
            self.assertLess(float(np.max(err[hi])), 0.1, (kind, fc[hi][np.argmax(err[hi])]))
            self.assertLess(float(np.max(err[lo])), 0.5, (kind, fc[lo][np.argmax(err[lo])]))

    def test_variants(self):
        cal = R.parse_cal(_read(CAL, "latin-1"))
        f = np.array([5.0, 10.0, 20.0, 1000.0])
        g = R.g_db(cal, f, "iii")
        self.assertAlmostEqual(float(R.g_db(cal, np.array([1000.0]), "iii")[0]), 0.0, places=9)
        np.testing.assert_allclose(R.g_db(cal, f, "i"), np.clip(g, -12, 12))
        self.assertAlmostEqual(float(R.g_db(cal, np.array([1.0]), "iii")[0]), float(R.g_db(cal, np.array([cal[0][0]]), "iii")[0]))   # held
        d_ii = R.response_db("Z", f, cal, "ii") - R.response_db("Z", f, cal, "iii")
        self.assertLess(d_ii[0], -10); self.assertAlmostEqual(d_ii[3], 0.0, delta=0.01)      # the 10 Hz HP acts below 10 Hz only
        np.testing.assert_allclose(R.response_db("Z", f, cal, "nocal"), R._dc_block_db(f))

    def test_sine_level_time_constants_and_short_level(self):
        t = np.arange(int(11 * FS)) / FS
        x = 0.1 * np.sin(2 * np.pi * 1000 * t) * (t < 8)                    # 1 kHz at −20 dBFS peak for 8 s, then silence
        ref = R.Reference("A", FS, None, "nocal")
        k, ms = ref.feed(x)
        k2, ms2 = ref.flush(len(x))
        k = np.concatenate([k, k2]); ms = {key: np.concatenate([ms[key], ms2[key]]) for key in ms}
        self.assertEqual(int(k[-1]), len(x) - len(x) % ref.hop)              # flush delivers up to the last sample
        tt = k / FS
        for tw, rate in (("F", 34.74), ("S", 4.343)):
            lv = 10 * np.log10(np.maximum(ms[tw], 1e-30))
            self.assertAlmostEqual(float(np.median(lv[(tt > 7.0) & (tt < 7.9)])), 20 * np.log10(0.1 / np.sqrt(2)), delta=0.05)   # settled
            dec = (tt > 8.05) & (tt < 8.05 + (1.0 if tw == "S" else 0.15))
            self.assertAlmostEqual(-np.polyfit(tt[dec], lv[dec], 1)[0], rate, delta=0.02 * rate, msg=tw)
        sh = 10 * np.log10(np.maximum(ms["short"], 1e-30))
        self.assertAlmostEqual(float(np.median(sh[(tt > 1) & (tt < 7.9)])), 20 * np.log10(0.1 / np.sqrt(2)), delta=0.05)
        self.assertLess(float(np.max(sh[tt > 8.1])), -100)                    # no latency: silent right after the stop

    def test_spectrum_total(self):
        x = np.random.default_rng(3).standard_normal(FS * 30) * 0.01
        sp = R.third_octave_spectrum([x], FS, None, 0.0, nfft=1 << 17)
        self.assertAlmostEqual(sp["totalZFrom1HzDb"], 10 * np.log10(np.mean(x ** 2)), delta=0.1)
        bands = 10 * np.log10(sum(10 ** (v / 10) for v in sp["db"] if v is not None))
        covered = (20000 * 2 ** (1 / 6) - 2 ** (-1 / 6)) / (FS / 2 - 0.9)     # white noise: the bands end at 22.4 kHz
        self.assertAlmostEqual(bands, sp["totalZFrom1HzDb"] + 10 * np.log10(covered), delta=0.1)


def synth_session(d, seconds=80, seed=1):
    """Pink-ish noise: 35 s at −30 dBFS RMS, a sudden drop by 30 dB at 35 s, back at 47 s; float32, 1 s chunk index.
    Long steady stretches so the 10 s windows of the analysis find steady passages."""
    rng = np.random.default_rng(seed)
    n = int(seconds * FS)
    W = np.fft.rfft(rng.standard_normal(n)); f = np.fft.rfftfreq(n, 1 / FS)
    W[1:] /= np.sqrt(f[1:]); W[(f < 20) | (f > 20000)] = 0                # pink, 20 Hz–20 kHz (no infrasound swings)
    x = np.fft.irfft(W, n)
    x *= 10 ** (-30 / 20) / np.sqrt(np.mean(x ** 2))
    t = np.arange(n) / FS
    x = np.where((t >= 35) & (t < 47), x * 10 ** (-30 / 20), x).astype("<f4")
    x.tofile(os.path.join(d, "syn.f32"))
    frame0 = 12345
    with open(os.path.join(d, "syn.f32.jsonl"), "w") as fh:
        for o in range(0, n, FS):
            fh.write(json.dumps({"seq": o // FS, "frame": frame0 + o, "offsetSamples": o, "n": min(FS, n - o)}) + "\n")
    return x, frame0


class EndToEnd(unittest.TestCase):
    """Synthetic session → replay.mjs (einmessen, G on/off) + a synthetic 'REW' (ref_iii ZS + 0.5 dB, 0.3 s late, 5 Hz) → analyze."""

    @classmethod
    def setUpClass(cls):
        cls.d = tempfile.mkdtemp(prefix="slm-e2e-")
        cls.x, cls.frame0 = synth_session(cls.d)
        out = os.path.join(cls.d, "syn.jsonl")
        r = subprocess.run(node() + [os.path.join(RIG, "replay.mjs"), os.path.join(cls.d, "syn.f32"), os.path.join(cls.d, "syn.f32.jsonl"),
                                     CAL, str(FS), out, "Umik-1  Gain: 18dB"], capture_output=True, text=True, stdin=subprocess.DEVNULL)
        if r.returncode:
            raise AssertionError(r.stderr[-2000:])
        meta = json.loads(_read(out).split("\n", 1)[0])
        cal = R.parse_cal(_read(CAL, "latin-1"))
        refs, _ = A.reference_series(meta, cls.x, [(cls.frame0, 0, len(cls.x))], cal, kinds="Z", variants=("iii",))
        tr, vr = refs["ref_iii_ZS"]
        ts, sh = refs["short_iii_Z"]
        e_cum = np.cumsum(10 ** (sh / 10)) * 10 ** (0.5 / 10)                  # REW's running energy: + 0.5 dB, 0.3 s late
        t_rew0 = tr[0] + 0.3
        with open(out, "a") as fh:
            for tq in np.arange(tr[0] + 0.5, tr[-1], 0.2):
                k = int(np.searchsorted(ts, tq - 0.3, side="right"))
                leq = 10 * np.log10(e_cum[k - 1] / k)
                fh.write(json.dumps({"kind": "rew", "wall": tq * 1000, "ok": True,
                                     "body": {"splWeighting": "Z", "leqWeighting": "Z", "filter": "Slow",
                                              "spl": float(np.interp(tq - 0.3, tr, vr)) + 0.5, "leq": float(leq),
                                              "elapsedTime": float((tq - t_rew0) * 1000)}}) + "\n")
        cls.rep, cls.md = A.analyze(out, cal_text=_read(CAL, "latin-1"))

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.d, ignore_errors=True)

    def test_files_and_report_shape(self):
        for ext in (".aligned.csv", ".report.json", ".report.md"):
            self.assertTrue(os.path.exists(os.path.join(self.d, "syn" + ext)), ext)
        self.assertEqual(self.rep["rewSettingsSeen"], ["ZS"])
        self.assertEqual(self.rep["gapsInAudio"], 0)
        for h in ("(d) Sanity", "(c) Leq over identical 10 s windows", "(c, secondary)", "(a) Readout", "(b) BUG-103", "Lag behind"):
            self.assertIn(h, self.md)

    def test_the_mocked_rew_is_measured_correctly(self):
        """The analysis recovers what was put into the synthetic REW: −0.5 dB vs ref_iii, 0.3 s late, 5 updates/s."""
        self.assertAlmostEqual(self.rep["vsRew"]["ZS"]["ref_iii_ZS"]["median"], -0.5, delta=0.05)     # secondary (steady)
        self.assertAlmostEqual(self.rep["lagS"]["ZS"]["rew_ZS"], 0.3, delta=0.05)
        self.assertAlmostEqual(self.rep["readout"]["rew_ZS"]["changesPerS"], 5.0, delta=0.3)
        self.assertAlmostEqual(self.rep["readout"]["rew_ZS"]["medianS"], 0.2, delta=0.01)

    def test_leq_windows(self):
        """AE (c) primary: Leq over identical 10 s windows. The synthetic REW (+0.5 dB, 0.3 s late) comes out at +0.5;
        every source has windows; variant i vs iii shows only the clamp/band difference."""
        lw = self.rep["leqWindows"]
        self.assertGreaterEqual(lw["count"], 7)
        self.assertAlmostEqual(lw["vsRew"]["Z"]["ref_iii_Z"]["median"], -0.5, delta=0.05)
        for k in "ACZ":
            for n in ("em_on", "em_off", "ref_i", "ref_ii", "ref_nocal"):
                self.assertIsNotNone(lw["vsRef"][k][f"{n}_{k}"], (n, k))
        self.assertIn("(c) Leq over identical 10 s windows", self.md)

    def test_decay_event_and_the_reference_rates(self):
        """The 30 dB drop at 35 s (audio time = + frame0/fs) is found; the reference itself decays at the IEC rates, with
        zero onset delay. (The zero-phase reference spreads a sudden step by tens of ms, so the event time is ±0.15 s.)"""
        ev = self.rep["decay"]["events"]
        self.assertTrue(ev)
        t_drop = 35 + self.frame0 / FS
        e = min(ev, key=lambda e: abs(e["t"] - t_drop))
        self.assertAlmostEqual(e["t"], t_drop, delta=0.15)
        for s, rate in (("AS", 4.343), ("AF", 34.74), ("ZS", 4.343)):
            m = e["series"][s][f"ref_iii_{s}"]
            self.assertAlmostEqual(m["slopeDbPerS"], rate, delta=0.05 * rate, msg=s)
            self.assertAlmostEqual(m["onsetDelayS"], 0.0, delta=1 / A.GRID_HZ + 1e-9)
            self.assertAlmostEqual(m["diffAt0p5sDb"], 0.0, places=6)
        rew = e["series"]["ZS"]["rew_ZS"]
        self.assertTrue(0.3 - 0.06 <= rew["onsetDelayS"] <= 0.5 + 0.06, rew)    # its 0.3 s + up to one 0.2 s update step
        self.assertAlmostEqual(rew["diffAt1sDb"], 0.5 + 0.3 * 4.343, delta=0.6)  # depends on the noise's own decay in that second

    def test_einmessen_sources_present(self):
        """Not a verdict on einmessen (that's the live run's job): G on and off exist for all six and were compared."""
        for s in A.SERIES:
            for g in ("on", "off"):
                self.assertIsNotNone(self.rep["levelVsRefDb"][s][f"em_{g}_{s}"], (g, s))
                self.assertIsNotNone(self.rep["readout"][f"em_{g}_{s}"]["medianS"], (g, s))
                self.assertIsNotNone(self.rep["lagS"][s][f"em_{g}_{s}"], (g, s))
        self.assertIsNotNone(self.rep["spectrum"])


if __name__ == "__main__":
    unittest.main()
