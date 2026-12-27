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
{v: 1, page: {appVersion, sessionId}, sentAt, records: [≤ 2000 objects]}; a file reaching 32 MiB is rotated to
telemetry-<session>.part<N>.jsonl (BUG-080). All telemetry-*.jsonl together stay ≤ 128 MiB (AD TM-2): when a batch would cross
that, the OLDEST rotated parts (any session) are moved into tests/live/out/archive/ (outside the cap, never deleted: they are
the owner's diagnostics) until it fits; a live session file is never touched (BUG-132). Only if the live files alone fill the
cap is a batch refused (507). Every move and every refusal is written to stderr.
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
TELEMETRY_ARCHIVE = "archive"                              # BUG-132: subfolder of TELEMETRY_DIR; the glob never looks into it
_PART_RE = re.compile(r"^telemetry-[A-Za-z0-9_-]{1,64}\.part\d+\.jsonl$")   # a rotated part (BUG-080); '.' is not a session-id char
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


def telemetry_log(msg):
    """BUG-132: the telemetry endpoint never drops data or refuses silently: one line on stderr (the server's console)."""
    try:
        sys.stderr.write(f"serve.py telemetry: {msg}\n"); sys.stderr.flush()
    except Exception:   # a closed console must never break a POST
        pass


def telemetry_files():
    """→ [(path, size, mtime, is_part)] of every telemetry-*.jsonl in TELEMETRY_DIR that is a regular file (symlinks skipped)."""
    out = []
    for f in glob.glob(os.path.join(TELEMETRY_DIR, "telemetry-*.jsonl")):
        try:
            st = os.lstat(f)
        except OSError:
            continue
        if not os.path.isfile(f) or os.path.islink(f):
            continue
        out.append((f, st.st_size, st.st_mtime, bool(_PART_RE.fullmatch(os.path.basename(f)))))
    return out


def archive_part(path):
    """BUG-132: move a rotated part into TELEMETRY_DIR/archive/ under a free name (never overwriting, never through a
    symlinked archive folder). → the new path, or None."""
    adir = os.path.join(TELEMETRY_DIR, TELEMETRY_ARCHIVE)
    if os.path.islink(adir):                                           # TM-3 spirit: never move telemetry through a symlink
        telemetry_log(f"{TELEMETRY_ARCHIVE}/ is a symlink: {os.path.basename(path)} not moved")
        return None
    try:
        os.makedirs(adir, exist_ok=True)
    except OSError as e:
        telemetry_log(f"cannot create {TELEMETRY_ARCHIVE}/ ({e})")
        return None
    name = os.path.basename(path)
    for n in range(0, 10000):
        dest = os.path.join(adir, name if n == 0 else f"{name[:-len('.jsonl')]}.dup{n}.jsonl")
        if os.path.lexists(dest):
            continue
        # AD: claim the name atomically. os.rename would silently REPLACE a dest that another serve.py process (they share
        # tests/live/out/) created after the lexists check; os.link fails with FileExistsError instead, then the source goes.
        try:
            os.link(path, dest, follow_symlinks=False)
        except FileExistsError:
            continue
        except OSError as e:
            telemetry_log(f"could not move {name} into {TELEMETRY_ARCHIVE}/ ({e})")
            return None
        try:
            os.unlink(path)
        except OSError as e:                                           # the archived copy exists; the part stays counted
            telemetry_log(f"archived {name} as {os.path.basename(dest)} but could not remove the original ({e})")
            return None
        return dest
    return None


def make_room(need):
    """BUG-132 (caller holds _telemetry_lock): move the oldest rotated parts into archive/ until `need` more bytes fit
    under TELEMETRY_MAX_TOTAL. Nothing is deleted; live session files are never touched. → True if it fits now."""
    files = telemetry_files()
    total = sum(f[1] for f in files)
    if total + need <= TELEMETRY_MAX_TOTAL:
        return True
    for path, size, _mtime, _ in sorted((f for f in files if f[3]), key=lambda f: (f[2], f[0])):
        dest = archive_part(path)
        if dest is None:
            continue
        total -= size
        telemetry_log(f"moved the oldest part {os.path.basename(path)} ({size} bytes) to {TELEMETRY_ARCHIVE}/"
                      f"{os.path.basename(dest)} to stay under the {TELEMETRY_MAX_TOTAL // (1024 * 1024)} MiB cap")
        if total + need <= TELEMETRY_MAX_TOTAL:
            return True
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
            if size and size + len(data_b) > TELEMETRY_MAX_FILE:
                # BUG-080: rotate instead of refusing: the full file becomes telemetry-<sid>.part<N>.jsonl (N = next free; '.' is
                # not a session-id character, so a part never collides with another session's file) and appending goes on
                if not rotate_telemetry(path):
                    telemetry_log(f"rotation of {os.path.basename(path)} failed: batch of {len(recs)} records refused (507)")
                    return self._reply(507, b"telemetry rotation failed")
            # AD TM-2: the disk bound stays absolute across all files. BUG-132: rotated parts used to count forever, so a long
            # session silently hit the cap and all telemetry stopped; now the oldest parts make room, the live files never go.
            if data_b and not make_room(len(data_b)):
                telemetry_log(f"the live telemetry files alone fill the {TELEMETRY_MAX_TOTAL // (1024 * 1024)} MiB cap: "
                              f"batch of {len(recs)} records for {os.path.basename(path)} refused (507)")
                return self._reply(507, b"telemetry cap reached")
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
