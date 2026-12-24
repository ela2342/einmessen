#!/usr/bin/env python3
"""Static server for QE browser tests: repo root, 127.0.0.1 only, Cache-Control: no-store.

    python3 -I tests/serve.py [port]        # default 8766

Why: python's http.server sends no Cache-Control, so Chrome serves stale ES modules from its heuristic cache while workers
edit files ("module does not provide an export named …"). E2E in sim mode runs against this server's own origin, which
also keeps test sessions out of the IndexedDB used on :8765. Live tests stay on http://localhost:8765 (preflight, test-plan §5.2).

GET /version.json → {"commit": <git rev-parse HEAD or null>, "dirty": <git status --porcelain non-empty, or null>}, generated
per request (no file is written), no-store. Exports record it as generator.gitCommit (architecture §6).
"""
import functools, http.server, json, os, subprocess, sys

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


class NoStore(http.server.SimpleHTTPRequestHandler):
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
