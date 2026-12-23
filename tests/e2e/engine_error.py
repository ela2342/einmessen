#!/usr/bin/env python3
"""No silent mock fallback (team-lead 2026-12-23, worker-ui fix): if the engine module fails to load, the app shows an
'engine-error' state with a banner and the fix, nothing can open audio or play, and the UI mock is NOT used; the mock
appears only with an explicit ?audio=mock.

    node tests/run.js e2e

The failure is injected by answering the request for /src/engine/index.js with HTTP 500 (page.route on that one app URL;
nothing under local/ is touched, AD A-19 concerns only the unlock file). Headless Chromium, --mute-audio. No device.
"""
import os, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from owner_rig import create_session

BASE = os.environ.get("E2E_BASE", "http://127.0.0.1:8766")
results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{('  — ' + str(detail)) if detail != '' else ''}", flush=True)


def page_with(browser, query, broken):
    ctx = browser.new_context(viewport={"width": 1280, "height": 900})
    page = ctx.new_page()
    if broken:
        page.route("**/src/engine/index.js", lambda r: r.fulfill(status=500, body="injected failure", content_type="text/plain"))
    page.goto(f"{BASE}/index.html{query}")
    create_session(page)
    page.wait_for_url("**#/setup")
    page.wait_for_timeout(1500)
    return ctx, page


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        for query in ("?audio=sim",):        # never ?audio=live here (D-044: a missed injection would load the real adapter)
            ctx, page = page_with(browser, query, broken=True)
            txt = page.locator("body").inner_text()
            err = page.get_by_test_id("engine-error")
            check(f"{query}: an engine load failure shows the engine-error state", err.count() == 1 and err.is_visible(), err.inner_text() if err.count() else "")
            check(f"{query}: the banner names the failure and the fix", "engine failed to load" in txt and "Reload with the cache cleared" in txt)
            check(f"{query}: no silent mock and no simulated room", "UI mock" not in txt and "Simulated room" not in txt)
            oa = page.get_by_test_id("open-audio")
            dis = oa.count() == 0 or oa.get_attribute("aria-disabled") == "true" or oa.is_disabled()
            check(f"{query}: Open audio is disabled with the reason", dis and "engine failed to load" in (oa.get_attribute("data-tip-reason") or "").lower() if oa.count() else dis,
                  oa.get_attribute("data-tip-reason") if oa.count() else "(no button)")
            if oa.count():
                oa.click(force=True); page.wait_for_timeout(500)
            st = page.evaluate("document.querySelector('[data-testid=output-status]')?.dataset.outputState")
            ad = page.evaluate("async () => { const { store } = await import('/src/ui/context.js'); const a = store.get().audio; return [a.adapterKind, a.status]; }")
            check(f"{query}: nothing opens or plays (adapter {ad[0]}, status {ad[1]})", ad[0] == "engine-error" and ad[1] != "open" and st != "playing", f"output state {st}")
            ctx.close()
        # the mock exists only on request
        ctx, page = page_with(browser, "?audio=mock", broken=False)
        txt = page.locator("body").inner_text()
        check("?audio=mock: the UI mock is shown as such", "UI mock (no sound)" in txt)
        ctx.close()
        ctx, page = page_with(browser, "?audio=sim", broken=False)
        txt = page.locator("body").inner_text()
        check("?audio=sim with a healthy engine: simulated room, no error state", "Simulated room" in txt and page.get_by_test_id("engine-error").count() == 0)
        ctx.close()
        browser.close()
    failed = [r for r in results if not r[1]]
    print(f"\nEngine-error checks: {len(results) - len(failed)}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
