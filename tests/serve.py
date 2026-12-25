#!/usr/bin/env python3
"""Static server for QE browser tests: repo root, 127.0.0.1 only, Cache-Control: no-store.

    python3 -I tests/serve.py [port]        # default 8766

Why: python's http.server sends no Cache-Control, so Chrome serves stale ES modules from its heuristic cache while workers
edit files ("module does not provide an export named …"). E2E in sim mode runs against this server's own origin, which
also keeps test sessions out of the IndexedDB used on :8765. Live tests stay on http://localhost:8765 (preflight, test-plan §5.2).

GET /version.json → {"commit": <git rev-parse HEAD or null>, "dirty": <git status --porcelain non-empty, or null>}, generated
per request (no file is written), no-store. Exports record it as generator.gitCommit (architecture §6).

POST /telemetry (D-059): the page's live telemetry, appended as JSONL to tests/live/out/telemetry-<session>.jsonl (git-ignored),
one line per record {rx, page, sentAt, rec}. Same-origin / localhost only, Content-Type application/json, body ≤ 256 KiB,
{v: 1, page: {appVersion, sessionId}, sentAt, records: [≤ 2000 objects]}; per file ≤ 32 MiB (then 507, nothing appended).
204 on success (an empty records list is the probe). Telemetry never reaches anything but this file.
"""
import datetime, functools, glob, http.server, json, os, re, subprocess, sys, threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _git(*args):
    try:
        r = subprocess.run(["git", "-C", ROOT, *args], capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.SubprocessError):
        return None
    return r.stdout if r.returncode == 0 else None


def version_info():
    head = _git("rev-parse", "HEAD")
    status = _git("status", "--porcelain")
    return {"commit": head.strip() if head else None, "dirty": None if status is None else bool(status.strip())}


TELEMETRY_DIR = os.path.join(ROOT, "tests", "live", "out")
TELEMETRY_MAX_BODY = 256 * 1024
TELEMETRY_MAX_RECORDS = 2000
TELEMETRY_MAX_FILE = 32 * 1024 * 1024
TELEMETRY_MAX_TOTAL = 128 * 1024 * 1024                    # AD TM-2: across all telemetry-*.jsonl (each new session id gets a file)
_SESSION_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_telemetry_lock = threading.Lock()


def telemetry_path(session_id):
    sid = session_id if isinstance(session_id, str) and _SESSION_RE.fullmatch(session_id) else "nosession"   # AD TM-1: fullmatch ('abc\n')
    return os.path.join(TELEMETRY_DIR, f"telemetry-{sid}.jsonl")


def rotate_telemetry(path):
    """BUG-080: move a full telemetry file aside to the next free .part<N>.jsonl (caller holds _telemetry_lock). → True/False."""
    base = path[:-len(".jsonl")]
    for n in range(1, 10000):
        part = f"{base}.part{n}.jsonl"
        if os.path.lexists(part):
            continue
        try:
            os.rename(path, part)
            return True
        except OSError:
            return False
    return False


class NoStore(http.server.SimpleHTTPRequestHandler):
    def _reply(self, code, body=b""):
        self.send_response(code)
        self.send_header("Content-Length", str(len(body)))
        if body:
            self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.end_headers()
        if body:
            self.wfile.write(body)

    def do_POST(self):
        if self.path.split("?", 1)[0] != "/telemetry":
            return self._reply(404, b"not found")
        origin = self.headers.get("Origin")
        port = self.server.server_address[1]
        if origin is not None and origin not in (f"http://localhost:{port}", f"http://127.0.0.1:{port}"):
            return self._reply(403, b"origin not allowed")
        if (self.headers.get("Content-Type") or "").split(";")[0].strip().lower() != "application/json":
            return self._reply(415, b"application/json only")
        try:
            n = int(self.headers.get("Content-Length") or "-1")
        except ValueError:
            n = -1
        if n < 0:
            return self._reply(411, b"Content-Length required")
        if n > TELEMETRY_MAX_BODY:
            return self._reply(413, b"body too large")
        try:
            data = json.loads(self.rfile.read(n).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError, RecursionError):   # AD TM-4: deeply nested JSON
            return self._reply(400, b"not JSON")
        recs = data.get("records") if isinstance(data, dict) else None
        if not isinstance(data, dict) or data.get("v") != 1 or not isinstance(recs, list) or len(recs) > TELEMETRY_MAX_RECORDS \
                or not all(isinstance(r, dict) for r in recs):
            return self._reply(400, b"expected {v: 1, page, sentAt, records: [objects]}")
        page = data.get("page") if isinstance(data.get("page"), dict) else {}
        path = telemetry_path(page.get("sessionId"))
        rx = datetime.datetime.now().astimezone().isoformat(timespec="milliseconds")
        lines = "".join(json.dumps({"rx": rx, "page": page, "sentAt": data.get("sentAt"), "rec": r}, separators=(",", ":")) + "\n" for r in recs)
        data_b = lines.encode("utf-8")
        with _telemetry_lock:
            if os.path.islink(path):                                       # AD TM-3: never follow a symlink
                return self._reply(403, b"telemetry file is a symlink")
            size = os.path.getsize(path) if os.path.exists(path) else 0
            total = sum(os.path.getsize(f) for f in glob.glob(os.path.join(TELEMETRY_DIR, "telemetry-*.jsonl")) if not os.path.islink(f))
            if total + len(data_b) > TELEMETRY_MAX_TOTAL:                  # AD TM-2: the disk bound stays absolute (parts count)
                return self._reply(507, b"telemetry cap reached")
            if size and size + len(data_b) > TELEMETRY_MAX_FILE:
                # BUG-080: rotate instead of refusing: the full file becomes telemetry-<sid>.part<N>.jsonl (N = next free; '.' is
                # not a session-id character, so a part never collides with another session's file) and appending goes on
                if not rotate_telemetry(path):
                    return self._reply(507, b"telemetry rotation failed")
            if data_b:
                os.makedirs(TELEMETRY_DIR, exist_ok=True)
                fd = os.open(path, os.O_WRONLY | os.O_APPEND | os.O_CREAT | getattr(os, "O_NOFOLLOW", 0), 0o644)
                try:
                    os.write(fd, data_b)
                finally:
                    os.close(fd)
        return self._reply(204)

    def do_OPTIONS(self):   # no CORS: same-origin only
        return self._reply(405, b"method not allowed")

    def do_GET(self):
        if self.path.split("?", 1)[0] == "/version.json":
            body = json.dumps(version_info()).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8766
    handler = functools.partial(NoStore, directory=ROOT)
    with http.server.ThreadingHTTPServer(("127.0.0.1", port), handler) as srv:
        print(f"serving {ROOT} on http://127.0.0.1:{port}/ (no-store)", flush=True)
        srv.serve_forever()
