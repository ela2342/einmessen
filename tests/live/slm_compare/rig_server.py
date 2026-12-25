#!/usr/bin/env python3
"""Server for the SLM comparison rig (team-lead task 2026-12-25). Plays nothing, controls nothing.

    python3 -I tests/live/slm_compare/rig_server.py [port] [--no-rew]      # default 8794; then open
    http://localhost:8794/tests/live/slm_compare/index.html

  GET  <path>           static files from the repo root (Cache-Control: no-store), 127.0.0.1 only; never local/,
                        tests/fixtures/private/, tests/live/out/ or .git (404, AD: the owner's private files stay unserved)
  GET  /rig/rew         ONE read-only GET /spl-meter/1/levels through rew_read.py's whitelist → {ok, body, error, tMidMs,
                        rttMs}; at most one REW request per 200 ms across all clients (a faster call gets the last answer
                        again, marked cached), so REW never sees more than 5 Hz (--no-rew: {ok: false, error: 'rew-disabled'},
                        nothing is sent to REW)
  GET  /rig/rew-session REW's settings and input, read once per server start (rew_read.SESSION_READS, cached afterwards)
  GET  /rig/version     the checkout's commit {commit, dirty} (git rev-parse HEAD / status --porcelain), for the log
  POST /rig/log?session=ID     {records: [...]} → appended as JSONL to tests/live/out/<ID>.jsonl (git-ignored)
  POST /rig/audio?session=ID&seq=N&frame=F   raw float32 LE mono → appended to tests/live/out/<ID>.f32, index line in
                        tests/live/out/<ID>.f32.jsonl {seq, frame, offsetSamples, n}
Limits: log ≤ 512 MiB, audio ≤ 4 GiB per session (then 507, nothing appended); bodies ≤ 8 MiB; session ids [A-Za-z0-9-]{1,64}.
Test hooks (offline tests with a mocked REW only): EINMESSEN_RIG_REW_PORT (localhost still enforced by rew_read),
EINMESSEN_RIG_OUT (output directory).
"""
import functools, http.server, json, os, posixpath, re, subprocess, sys, threading, time
from urllib.parse import parse_qs, unquote, urlsplit

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
sys.path.insert(0, HERE)
import rew_read  # noqa: E402

OUT = os.environ.get("EINMESSEN_RIG_OUT") or os.path.join(ROOT, "tests", "live", "out")
SID = re.compile(r"^[A-Za-z0-9-]{1,64}$")
PRIVATE_DIRS = ("local", "tests/fixtures/private", "tests/live/out", ".git")
PRIVATE_PREFIXES = tuple(f"/{d}/" for d in PRIVATE_DIRS)


def is_private(url_path):
    """True for a request path inside a never-served directory: decoded and normalised (no ../ or %-tricks), compared
    case-insensitively (macOS file systems are, AD PR-1), and also resolved on disk (realpath) against the real private
    directories, which covers symlinks and case variants the file system maps there."""
    p = posixpath.normpath("/" + unquote(url_path).lstrip("/"))
    q = (p if p.endswith("/") else p + "/").lower()
    if any(q.startswith(x) for x in PRIVATE_PREFIXES) or "/.git/" in q:
        return True
    real = os.path.realpath(os.path.join(ROOT, p.lstrip("/"))).lower()
    for d in PRIVATE_DIRS:
        rd = os.path.realpath(os.path.join(ROOT, d)).lower()
        if real == rd or real.startswith(rd + os.sep):
            return True
    return False
MAX_BODY, MAX_LOG, MAX_AUDIO = 8 << 20, 512 << 20, 4 << 30
REW_MIN_INTERVAL_S = 0.2                                    # ≤ 5 Hz towards REW, whatever the clients do
_lock, _rew_lock = threading.Lock(), threading.Lock()
_rew_last = {"t": 0.0, "resp": None}
_rew_session = {}


def version_info():
    def git(*a):
        try:
            r = subprocess.run(["git", "-C", ROOT, *a], capture_output=True, text=True, timeout=10)
            return r.stdout if r.returncode == 0 else None
        except (OSError, subprocess.SubprocessError):
            return None
    head, st = git("rev-parse", "HEAD"), git("status", "--porcelain")
    return {"commit": head.strip() if head else None, "dirty": None if st is None else bool(st.strip())}


class Handler(http.server.SimpleHTTPRequestHandler):
    rew_enabled = True
    rew_port = None

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        if "/rig/" not in (self.path or ""):
            super().log_message(fmt, *args)

    def _json(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def _local(self):
        return self.client_address[0] in ("127.0.0.1", "::1")

    def do_GET(self):
        if not self._local():
            return self._json(403, {"error": "localhost only"})
        u = urlsplit(self.path)
        if u.path == "/rig/version":
            return self._json(200, version_info())
        if u.path in ("/rig/rew", "/rig/rew-session") and not self.rew_enabled:
            return self._json(200, {"ok": False, "error": "rew-disabled", "body": None, "tMidMs": time.time() * 1e3})
        kw = {"port": self.rew_port} if self.rew_port else {}
        if u.path == "/rig/rew-session":
            with _rew_lock:
                if not _rew_session:
                    for p in rew_read.SESSION_READS:
                        _rew_session[p] = rew_read.get(p, **kw)
                        time.sleep(REW_MIN_INTERVAL_S)
                return self._json(200, {"ok": any(v["ok"] for v in _rew_session.values()), "reads": _rew_session})
        if u.path == "/rig/rew":
            with _rew_lock:
                now = time.time()
                if _rew_last["resp"] is not None and now - _rew_last["t"] < REW_MIN_INTERVAL_S:
                    return self._json(200, {**_rew_last["resp"], "cached": True})
                r = rew_read.get(rew_read.POLLED, **kw)
                _rew_last["t"] = time.time()
                _rew_last["resp"] = {"ok": r["ok"], "error": r["error"], "body": r["body"], "tMidMs": (r["tSentMs"] + r["tRecvMs"]) / 2,
                                     "rttMs": r["tRecvMs"] - r["tSentMs"], "cached": False}
                return self._json(200, _rew_last["resp"])
        if u.path.startswith("/rig/"):
            return self._json(404, {"error": "unknown"})
        if is_private(u.path):
            return self._json(404, {"error": "not served"})
        return super().do_GET()

    def do_POST(self):
        if not self._local():
            return self._json(403, {"error": "localhost only"})
        u = urlsplit(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        sid = q.get("session", "")
        if not SID.match(sid):
            return self._json(400, {"error": "bad session id"})
        n = int(self.headers.get("Content-Length") or 0)
        if n > MAX_BODY:
            return self._json(413, {"error": "body too large"})
        body = self.rfile.read(n)
        os.makedirs(OUT, exist_ok=True)
        if u.path == "/rig/log":
            try:
                recs = json.loads(body)["records"]
                assert isinstance(recs, list)
            except (ValueError, KeyError, AssertionError):
                return self._json(400, {"error": "expected {records: [...]}"})
            path = os.path.join(OUT, f"{sid}.jsonl")
            with _lock:
                if os.path.exists(path) and os.path.getsize(path) + len(body) > MAX_LOG:
                    return self._json(507, {"error": "log cap reached"})
                rx = time.time() * 1e3
                with open(path, "a", encoding="utf-8") as fh:
                    for r in recs:
                        fh.write(json.dumps({"rx": rx, **r}) + "\n")
            return self._json(200, {"appended": len(recs)})
        if u.path == "/rig/audio":
            if n % 4:
                return self._json(400, {"error": "float32 body expected"})
            try:
                seq, frame = int(q["seq"]), int(q["frame"])
            except (KeyError, ValueError):
                return self._json(400, {"error": "seq and frame required"})
            path = os.path.join(OUT, f"{sid}.f32")
            with _lock:
                size = os.path.getsize(path) if os.path.exists(path) else 0
                if size + n > MAX_AUDIO:
                    return self._json(507, {"error": "audio cap reached"})
                with open(path, "ab") as fh:
                    fh.write(body)
                with open(path + ".jsonl", "a", encoding="utf-8") as fh:
                    fh.write(json.dumps({"seq": seq, "frame": frame, "offsetSamples": size // 4, "n": n // 4}) + "\n")
            return self._json(200, {"stored": n // 4})
        return self._json(404, {"error": "unknown"})


def make_server(port, rew=True, rew_port=None):
    h = type("H", (Handler,), {"rew_enabled": rew, "rew_port": rew_port})
    return http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(h, directory=ROOT))


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    port = int(args[0]) if args else 8794
    rp = os.environ.get("EINMESSEN_RIG_REW_PORT")
    rew = "--no-rew" not in sys.argv
    srv = make_server(port, rew=rew, rew_port=int(rp) if rp else None)
    print(f"SLM rig: http://localhost:{port}/tests/live/slm_compare/index.html  (out: {OUT}; REW {'on' if rew else 'off'})", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
