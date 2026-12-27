"""Profile a page rehearsal's main thread (BUG-095): run a harness file (e.g. tests/e2e/rehearsal_page.py) unchanged, with
Chromium's CPU throttled and a performance trace recorded, then name the long tasks and line the heartbeat sends up with them.

    E2E_CPU_THROTTLE=4 E2E_PROFILE_DIR=out/ python3 -I -B tests/e2e/profile_wrap.py tests/e2e/rehearsal_page.py

- E2E_CPU_THROTTLE: CDP Emulation.setCPUThrottlingRate on every page (4 ≈ a slow CI runner; 1 = none). Default 4.
- E2E_PROFILE_DIR: where trace.json.gz, profile-summary.txt and profile-summary.json go. Default tests/reports/e2e/profile.
- E2E_PROFILE_MIN_MS: the long-task threshold for the report. Default 100.

The harness file isn't touched: this script patches Playwright's sync API (new_context: an init script that marks every
gate heartbeat the page sends with performance.mark('einmessen-hb'); new_page: the throttle and the trace; Browser.close:
stop the trace first), then runs the file as __main__. Its exit code is passed through. Test tool only, never product code.
"""
import gzip, json, os, runpy, sys

from playwright.sync_api._generated import Browser, BrowserContext

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from profile_summary import summarise                                  # noqa: E402

RATE = float(os.environ.get("E2E_CPU_THROTTLE") or 4)
os.environ["E2E_CPU_THROTTLE"] = str(RATE)        # the wrapped rehearsal scales its fixed waits by the same rate (TSCALE)
OUT = os.environ.get("E2E_PROFILE_DIR") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "reports", "e2e", "profile")
MIN_MS = float(os.environ.get("E2E_PROFILE_MIN_MS") or 100)
CATEGORIES = ["toplevel", "devtools.timeline", "disabled-by-default-devtools.timeline", "v8.execute", "blink.user_timing",
              "disabled-by-default-v8.cpu_profiler"]

# every heartbeat the main thread posts to the gate worklet gets a user-timing mark (it lands in the trace on the same clock
# as the tasks); the page's own message is passed on unchanged
HB_INIT = """(() => {
  const post = MessagePort.prototype.postMessage;
  MessagePort.prototype.postMessage = function (msg, ...rest) {
    if (msg && msg.type === 'heartbeat') { try { performance.mark('einmessen-hb'); } catch {} }
    return post.call(this, msg, ...rest);
  };
})();"""

state = {"tracing": None}
_ctx_new_page = BrowserContext.new_page
_browser_new_context = Browser.new_context
_browser_close = Browser.close


def new_context(self, *a, **kw):
    ctx = _browser_new_context(self, *a, **kw)
    ctx.add_init_script(HB_INIT)
    return ctx


def new_page(self, *a, **kw):
    page = _ctx_new_page(self, *a, **kw)
    cdp = self.new_cdp_session(page)
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": RATE})
    if state["tracing"] is None and self.browser is not None:
        self.browser.start_tracing(page=page, categories=CATEGORIES, screenshots=False)
        state["tracing"] = self.browser
    print(f"INFO  profile: CPU throttle ×{RATE:g}, trace on (categories {','.join(CATEGORIES)})", flush=True)
    return page


def close(self, *a, **kw):
    if state["tracing"] is self:
        state["tracing"] = None
        try:
            raw = self.stop_tracing()
            os.makedirs(OUT, exist_ok=True)
            with gzip.open(os.path.join(OUT, "trace.json.gz"), "wb") as f:
                f.write(raw)
            report = summarise(json.loads(raw), MIN_MS, RATE)
            with open(os.path.join(OUT, "profile-summary.json"), "w") as f:
                json.dump(report["json"], f, indent=1)
            with open(os.path.join(OUT, "profile-summary.txt"), "w") as f:
                f.write(report["text"])
            print(report["text"], flush=True)
            print(f"INFO  profile: {os.path.abspath(OUT)}", flush=True)
        except Exception as e:                                         # the profile is a diagnostic: never mask the run's own result
            print(f"INFO  profile: failed ({type(e).__name__}: {e})", flush=True)
    return _browser_close(self, *a, **kw)


BrowserContext.new_page = new_page
Browser.new_context = new_context
Browser.close = close

if __name__ == "__main__":
    if len(sys.argv) < 2:                                              # the e2e tier runs every tests/e2e/*.py bare: a tool, not a test
        print("INFO  profile_wrap: a profiling tool; usage: profile_wrap.py <harness.py> [args…]"); sys.exit(0)
    target = sys.argv[1]
    sys.argv = sys.argv[1:]
    try:
        runpy.run_path(target, run_name="__main__")
    except SystemExit as e:
        sys.exit(e.code)
