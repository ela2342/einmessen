#!/usr/bin/env python3
"""GitHub Pages service-worker acceptance (Python Playwright, headless Chromium; sim only, no audio is opened).
  (0) AD SW-1: on a loopback origin the built site never registers a worker;
  (1) a new build replaces the cache only after every tab has closed;
  (2) a failed precache (a corrupted file) leaves the old version working, online and offline.
The site is served by tests/serve.py from <site-root> (<site-root>/einmessen = the built site). Because SW-1 forbids
loopback origins, the browser maps the test hostname einmessen.test to 127.0.0.1 and treats it as a secure origin
(the full 'chromium' channel: the headless shell ignores --unsafely-treat-insecure-origin-as-secure).
Usage: python3 -I pages_sw_check.py <port> <site-root> <src-tree>   (needs node on PATH for build-site.sh)"""
import json, os, shutil, subprocess, sys, time
from playwright.sync_api import sync_playwright
PORT, ROOT, SRC = sys.argv[1], sys.argv[2], sys.argv[3]
HOST = "einmessen.test"
BASE = f"http://{HOST}:{PORT}/einmessen"
URL = f"{BASE}/index.html?audio=sim"
LOOP_URL = f"http://127.0.0.1:{PORT}/einmessen/index.html?audio=sim"
results = []
def check(n, ok, d=""):
    results.append(ok); print(f"{'PASS' if ok else 'FAIL'}  {n}{('  — ' + d) if d else ''}", flush=True)

def build(sha, corrupt=None):
    tmp = os.path.join(ROOT, "einmessen.next")
    subprocess.run(["bash", os.path.join(SRC, ".github/scripts/build-site.sh"), tmp, sha], check=True, cwd=SRC, stdout=subprocess.DEVNULL,
                   env={**os.environ, "SW": "1"})                       # the Pages build: with the offline service worker
    if corrupt:
        with open(os.path.join(tmp, corrupt), "a") as f: f.write("\n// corrupted after the build\n")
    live = os.path.join(ROOT, "einmessen")
    old = live + ".old"; shutil.rmtree(old, ignore_errors=True)
    os.rename(live, old); os.rename(tmp, live); shutil.rmtree(old)

STATE = """async () => { const r = await navigator.serviceWorker.getRegistration();
  const v = await (await fetch('version.json', { cache: 'no-store' })).json();
  return { controller: navigator.serviceWorker.controller ? navigator.serviceWorker.controller.scriptURL : null,
           active: r && r.active ? r.active.state : null, waiting: r && r.waiting ? r.waiting.state : null,
           installing: r && r.installing ? r.installing.state : null, keys: (await caches.keys()).sort(), commit: v.commit }; }"""
def state(p): return p.evaluate(STATE)
def wait_ready(p, t=60):
    end = time.time() + t
    while time.time() < end:
        s = state(p)
        if s["active"] == "activated" and not s["installing"]: return s
        p.wait_for_timeout(500)
    return state(p)
def settle(p, t=60):
    p.wait_for_timeout(6000)
    end = time.time() + t
    while time.time() < end:
        s = state(p)
        if not s["installing"]: return s
        p.wait_for_timeout(500)
    return state(p)

A, B, C = "a" * 40, "b" * 40, "c" * 40
build(A)
with sync_playwright() as pw:
    br = pw.chromium.launch(headless=True, channel="chromium", args=["--mute-audio", f"--host-resolver-rules=MAP {HOST} 127.0.0.1",
                                                 f"--unsafely-treat-insecure-origin-as-secure=http://{HOST}:{PORT}"])
    lc = br.new_context(); lp = lc.new_page(); lp.goto(LOOP_URL); lp.wait_for_selector('button[aria-label="STOP all output"]'); lp.wait_for_timeout(3000)
    regs = lp.evaluate("async () => (await navigator.serviceWorker.getRegistrations()).length")
    keys = lp.evaluate("async () => (await caches.keys()).filter(k => k.startsWith('einmessen-')).length")
    check("SW-1: the built site on a loopback origin (127.0.0.1) registers no worker and fills no cache", regs == 0 and keys == 0, f"registrations {regs}, caches {keys}")
    lc.close()
    ctx = br.new_context()
    REQ = []
    ctx.on("request", lambda r: REQ.append(r.url))
    p1 = ctx.new_page(); p1.goto(URL); s = wait_ready(p1)
    p1.reload(); p1.wait_for_selector("button[aria-label=\"STOP all output\"]"); s = state(p1)
    check("A: controlled, one cache, version A", s["controller"] and s["keys"] == [f"einmessen-{A}"] and s["commit"] == A, json.dumps(s))
    build(B)
    p1.reload(); p1.wait_for_selector("button[aria-label=\"STOP all output\"]"); p1.wait_for_timeout(1500); s = settle(p1)
    check("B deployed, tab still open: B waits, the page still runs A", s["waiting"] == "installed" and s["commit"] == A and f"einmessen-{A}" in s["keys"], json.dumps(s))
    p2 = ctx.new_page(); p2.goto(URL); p2.wait_for_selector("button[aria-label=\"STOP all output\"]"); s2 = state(p2)
    check("a second tab also gets A while A's tab is open", s2["commit"] == A, json.dumps(s2))
    p1.close(); p2.close()
    p3 = ctx.new_page(); p3.goto(URL); p3.wait_for_selector("button[aria-label=\"STOP all output\"]"); p3.wait_for_timeout(1000); s = wait_ready(p3)
    s = state(p3)
    check("all tabs closed → B takes over, A's cache deleted", s["commit"] == B and s["keys"] == [f"einmessen-{B}"], json.dumps(s))
    build(C, corrupt="src/ui/app.js")
    REQ.clear()
    p3.reload(); p3.wait_for_selector("button[aria-label=\"STOP all output\"]"); p3.wait_for_timeout(1500); s = settle(p3)
    n_app = sum(1 for u in REQ if u.endswith("/einmessen/src/ui/app.js")); n_sw = sum(1 for u in REQ if u.endswith("/einmessen/sw.js"))
    check("C's install was attempted (sw.js fetched, its precache reached the corrupted file)", n_sw >= 1 and n_app >= 1, f"sw.js x{n_sw}, app.js x{n_app}")
    check("C with a corrupted file: install fails, nothing waits, B's cache only", s["waiting"] is None and s["keys"] == [f"einmessen-{B}"] and s["commit"] == B, json.dumps(s))
    p3.close()
    p4 = ctx.new_page(); p4.goto(URL); p4.wait_for_selector("button[aria-label=\"STOP all output\"]"); p4.wait_for_timeout(1500); s = settle(p4)
    check("after closing all tabs B still runs (C never activated)", s["commit"] == B and s["keys"] == [f"einmessen-{B}"], json.dumps(s))
    ctx.set_offline(True)
    p4.reload(); p4.wait_for_selector("button[aria-label=\"STOP all output\"]", timeout=20000)
    s = state(p4)
    check("offline after the failed update: B loads from its cache", s["commit"] == B and s["controller"] is not None, json.dumps(s))
    br.close()
print(f"\nswap: {sum(results)}/{len(results)} checks passed")
sys.exit(0 if all(results) else 1)
