"""tests/serve.py /version.json (architect, architecture §6): per-request git info, no-store, never a file on disk."""
import functools, http.server, importlib.util, json, os, threading, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
spec = importlib.util.spec_from_file_location("serve", os.path.join(ROOT, "tests", "serve.py"))
serve = importlib.util.module_from_spec(spec)
spec.loader.exec_module(serve)


def _with_server(fn):
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(serve.NoStore, directory=ROOT))
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    try:
        return fn(f"http://127.0.0.1:{srv.server_address[1]}")
    finally:
        srv.shutdown()
        srv.server_close()


def test_version_json_reports_head_and_dirty_without_a_file():
    def check(base):
        with urllib.request.urlopen(base + "/version.json?x=1") as r:
            assert r.headers["Cache-Control"] == "no-store"
            assert r.headers["Content-Type"] == "application/json"
            v = json.loads(r.read())
        assert set(v) == {"commit", "dirty"}
        expect = serve.version_info()
        assert v == expect
        if v["commit"] is not None:
            assert len(v["commit"]) == 40 and all(c in "0123456789abcdef" for c in v["commit"])
            assert isinstance(v["dirty"], bool)
        assert not os.path.exists(os.path.join(ROOT, "version.json")), "served from memory, never written"
        with urllib.request.urlopen(base + "/tests/serve.py") as r:
            assert r.status == 200 and r.headers["Cache-Control"] == "no-store"
    _with_server(check)


def test_version_info_without_git_is_null_not_an_error(monkeypatch):
    monkeypatch.setattr(serve, "_git", lambda *a: None)
    assert serve.version_info() == {"commit": None, "dirty": None}
