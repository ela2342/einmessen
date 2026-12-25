"""tests/serve.py POST /telemetry (D-059): JSONL append under tests/live/out, same-origin, typed, size-capped. No real files touched."""
import functools, http.client, http.server, importlib.util, json, os, tempfile, threading, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
spec = importlib.util.spec_from_file_location("serve_t", os.path.join(ROOT, "tests", "serve.py"))
serve = importlib.util.module_from_spec(spec); spec.loader.exec_module(serve)


class Telemetry(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.old = (serve.TELEMETRY_DIR, serve.TELEMETRY_MAX_FILE)
        serve.TELEMETRY_DIR = os.path.join(self.dir, "out")
        self.srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(serve.NoStore, directory=ROOT))
        self.port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    def tearDown(self):
        self.srv.shutdown(); self.srv.server_close()
        serve.TELEMETRY_DIR, serve.TELEMETRY_MAX_FILE = self.old

    def post(self, body, ctype="application/json", origin="same", path="/telemetry", raw=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        data = raw if raw is not None else json.dumps(body).encode()
        h = {"Content-Type": ctype, "Content-Length": str(len(data))} if ctype else {"Content-Length": str(len(data))}
        if origin == "same": h["Origin"] = f"http://localhost:{self.port}"
        elif origin: h["Origin"] = origin
        try:
            c.request("POST", path, body=data, headers=h)
            r = c.getresponse(); r.read()
            return r.status
        except (ConnectionResetError, BrokenPipeError):
            # the server answers 413 without reading an oversized body; the client may then see a reset while still sending
            return "reset"
        finally:
            c.close()

    def lines(self, sid):
        p = os.path.join(serve.TELEMETRY_DIR, f"telemetry-{sid}.jsonl")
        if not os.path.exists(p): return None
        with open(p, encoding="utf-8") as fh:
            return [json.loads(l) for l in fh]

    def batch(self, recs, sid="s1"):
        return {"v": 1, "page": {"appVersion": "x", "sessionId": sid}, "sentAt": "2026-12-24T12:00:00Z", "records": recs}

    def test_probe_and_append(self):
        self.assertEqual(self.post(self.batch([])), 204, "the empty-batch probe")
        self.assertIsNone(self.lines("s1"), "the probe writes nothing")
        self.assertEqual(self.post(self.batch([{"type": "sample", "a": 1}, {"type": "stop", "code": "x"}])), 204)
        self.assertEqual(self.post(self.batch([{"type": "sample", "a": 2}])), 204)
        L = self.lines("s1")
        self.assertEqual([l["rec"] for l in L], [{"type": "sample", "a": 1}, {"type": "stop", "code": "x"}, {"type": "sample", "a": 2}])
        self.assertTrue(all(set(l) == {"rx", "page", "sentAt", "rec"} for l in L))
        self.assertEqual(L[0]["page"]["sessionId"], "s1")
        self.assertEqual(self.post(self.batch([{"a": 1}]), origin=None), 204, "no Origin header (same-origin fetch may omit it)")
        self.assertEqual(self.post(self.batch([{"a": 1}]), origin=f"http://127.0.0.1:{self.port}"), 204)

    def test_session_id_is_sanitised(self):
        for sid in ("../../local/x", "a/b", "", None, 5, "x" * 65, "ä"):
            self.assertEqual(self.post(self.batch([{"sid": str(sid)}], sid=sid)), 204, repr(sid))
        self.assertEqual(len(self.lines("nosession")), 7)
        self.assertEqual(sorted(os.listdir(serve.TELEMETRY_DIR)), ["telemetry-nosession.jsonl"], "nothing outside, nothing else")

    def test_refusals(self):
        cases = {
            "foreign origin": (403, dict(body=self.batch([{}]), origin="http://evil.example")),
            "other port": (403, dict(body=self.batch([{}]), origin="http://localhost:1")),
            "text/plain": (415, dict(body=self.batch([{}]), ctype="text/plain")),
            "form": (415, dict(body=self.batch([{}]), ctype="application/x-www-form-urlencoded")),
            "not JSON": (400, dict(body=None, raw=b"{nope")),
            "v 2": (400, dict(body={**self.batch([{}]), "v": 2})),
            "records not a list": (400, dict(body={**self.batch([]), "records": {"a": 1}})),
            "record not an object": (400, dict(body=self.batch([1]))),
            "too many records": (400, dict(body=self.batch([{}] * 2001))),
            "array body": (400, dict(body=[1, 2])),
            "too large": (413, dict(body=None, raw=json.dumps(self.batch([{"x": "y" * (300 * 1024)}])).encode())),
            "other path": (404, dict(body=self.batch([{}]), path="/telemetryx")),
        }
        for name, (code, kw) in cases.items():
            got = self.post(**kw)
            self.assertIn(got, (code, "reset") if code == 413 else (code,), name)
        self.assertIsNone(self.lines("s1"), "no refused batch wrote anything")
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5); c.request("OPTIONS", "/telemetry")
        r = c.getresponse(); r.read(); c.close(); self.assertEqual(r.status, 405, "no CORS preflight")

    def test_file_cap_rotates(self):
        # BUG-080 (live 2026-12-24, twice): at the per-file cap the file is rotated to .part<N>.jsonl and appending goes on (no 507)
        serve.TELEMETRY_MAX_FILE = 600
        self.assertEqual(self.post(self.batch([{"x": "a" * 100}])), 204)
        self.assertEqual(self.post(self.batch([{"x": "a" * 400}])), 204, "over the per-file cap → rotated, still accepted")
        self.assertEqual(len(self.lines("s1")), 1, "the new file holds only the new batch")
        part1 = os.path.join(serve.TELEMETRY_DIR, "telemetry-s1.part1.jsonl")
        self.assertTrue(os.path.exists(part1), "the full file was kept as part1")
        with open(part1, encoding="utf-8") as fh:
            self.assertEqual([json.loads(l)["rec"]["x"][:1] for l in fh], ["a"], "part1 holds the earlier record, unchanged")
        self.assertEqual(self.post(self.batch([{"x": "b" * 400}])), 204)
        self.assertEqual(self.post(self.batch([{"x": "c" * 400}])), 204)
        parts = sorted(f for f in os.listdir(serve.TELEMETRY_DIR) if f.startswith("telemetry-s1.part"))
        self.assertEqual(parts, ["telemetry-s1.part1.jsonl", "telemetry-s1.part2.jsonl", "telemetry-s1.part3.jsonl"], parts)
        self.assertEqual(len(self.lines("s1")), 1)
        # another session's files are untouched, and the total cap (AD TM-2) still refuses once reached, parts included
        old = serve.TELEMETRY_MAX_TOTAL
        try:
            used = sum(os.path.getsize(os.path.join(serve.TELEMETRY_DIR, f)) for f in os.listdir(serve.TELEMETRY_DIR))
            serve.TELEMETRY_MAX_TOTAL = used + 50
            self.assertEqual(self.post(self.batch([{"x": "d" * 400}])), 507, "rotation never bypasses the total cap")
        finally:
            serve.TELEMETRY_MAX_TOTAL = old

    def test_rotation_skips_existing_parts_and_symlinks(self):
        serve.TELEMETRY_MAX_FILE = 600
        os.makedirs(serve.TELEMETRY_DIR, exist_ok=True)
        with open(os.path.join(serve.TELEMETRY_DIR, "telemetry-s1.part1.jsonl"), "w", encoding="utf-8") as fh:
            fh.write("keep\n")
        os.symlink(os.path.join(self.dir, "elsewhere"), os.path.join(serve.TELEMETRY_DIR, "telemetry-s1.part2.jsonl"))
        self.assertEqual(self.post(self.batch([{"x": "a" * 100}])), 204)
        self.assertEqual(self.post(self.batch([{"x": "a" * 400}])), 204)
        with open(os.path.join(serve.TELEMETRY_DIR, "telemetry-s1.part1.jsonl"), encoding="utf-8") as fh:
            self.assertEqual(fh.read(), "keep\n", "an existing part is never overwritten")
        self.assertTrue(os.path.islink(os.path.join(serve.TELEMETRY_DIR, "telemetry-s1.part2.jsonl")), "a symlinked name is skipped, not followed")
        self.assertFalse(os.path.exists(os.path.join(self.dir, "elsewhere")), "nothing written through the symlink")
        self.assertTrue(os.path.exists(os.path.join(serve.TELEMETRY_DIR, "telemetry-s1.part3.jsonl")), "the next free part")

    def test_ad_tm_items(self):
        # TM-1: a trailing newline in the session id never names a file
        self.assertEqual(self.post(self.batch([{"a": 1}], sid="abc\n")), 204)
        self.assertIsNotNone(self.lines("nosession")); self.assertIsNone(self.lines("abc"))
        # TM-4: deeply nested JSON → 400, not a server error
        deep = b'{"v":1,"records":[{"a":' + b"[" * 100000 + b"]" * 100000 + b"}]}"
        self.assertLess(len(deep), serve.TELEMETRY_MAX_BODY)
        self.assertIn(self.post(None, raw=deep), (204, 400), "deep nesting never a 5xx (Python 3.14 parses it; RecursionError → 400)")
        # TM-3: a symlinked telemetry file is refused (never followed)
        target = os.path.join(self.dir, "elsewhere.txt"); open(target, "w").close()
        os.makedirs(serve.TELEMETRY_DIR, exist_ok=True)
        os.symlink(target, os.path.join(serve.TELEMETRY_DIR, "telemetry-sym.jsonl"))
        self.assertEqual(self.post(self.batch([{"a": 1}], sid="sym")), 403)
        self.assertEqual(os.path.getsize(target), 0, "nothing written through the symlink")
        # TM-2: the total cap across all session files
        old = serve.TELEMETRY_MAX_TOTAL
        try:
            serve.TELEMETRY_MAX_TOTAL = os.path.getsize(os.path.join(serve.TELEMETRY_DIR, "telemetry-nosession.jsonl")) + 50
            self.assertEqual(self.post(self.batch([{"x": "y" * 200}], sid="fresh")), 507, "a new session id gets no fresh budget past the total cap")
        finally:
            serve.TELEMETRY_MAX_TOTAL = old

    def test_concurrent_posts_do_not_interleave(self):
        ts = [threading.Thread(target=self.post, args=(self.batch([{"n": i, "pad": "p" * 2000} for _ in range(20)]),)) for i in range(8)]
        for t in ts: t.start()
        for t in ts: t.join()
        L = self.lines("s1")
        self.assertEqual(len(L), 160, "every line is whole JSON")


if __name__ == "__main__":
    unittest.main()
