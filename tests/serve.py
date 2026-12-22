#!/usr/bin/env python3
"""Static server for QE browser tests: repo root, 127.0.0.1 only, Cache-Control: no-store.

    python3 -I tests/serve.py [port]        # default 8766

Why: python's http.server sends no Cache-Control, so Chrome serves stale ES modules from its heuristic cache while workers
edit files ("module does not provide an export named …"). E2E in sim mode runs against this server's own origin, which
also keeps test sessions out of the IndexedDB used on :8765. Live tests stay on http://localhost:8765 (preflight, test-plan §5.2).
"""
import functools, http.server, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class NoStore(http.server.SimpleHTTPRequestHandler):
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
