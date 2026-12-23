#!/usr/bin/env python3
"""Replayable E2E of the main flow in SIMULATED mode (test-plan T4, US-002 AC "Playwright E2E for the main flows").

    node tests/run.js e2e            # starts tests/serve.py on :8766 if needed, runs this file via nix (no npm)

Python Playwright + Chromium from nixpkgs (python3Packages.playwright, playwright-driver.browsers); offline at run time once
the nix store has them. Safety (D-007/D-044): the page is only ever loaded with ?audio=sim; Chromium runs headless with
--mute-audio and fake media devices; every step first asserts the "Simulated room (no sound)" indicator. No real device is touched.
Each check prints PASS/FAIL; exit code 1 on any failure.
"""
import json, os, sys, time, zipfile, io
from playwright.sync_api import sync_playwright

BASE = os.environ.get("E2E_BASE", "http://127.0.0.1:8766")
URL = f"{BASE}/index.html?audio=sim&simspeed=50"
results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{('  — ' + detail) if detail else ''}", flush=True)


def tid(page, t):
    return page.get_by_test_id(t)


def attr(page, t, a):
    loc = page.get_by_test_id(t)
    return loc.first.get_attribute(a, timeout=2000) if loc.count() else None


def assert_sim(page):
    if not page.get_by_text("Simulated room (no sound)").first.is_visible():
        raise SystemExit("ABORT: page is not in simulated mode — refusing to continue")


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        ctx = browser.new_context(accept_downloads=True)          # fresh profile: own IndexedDB, nothing from the shared browser
        page = ctx.new_page()
        console_errors = []
        # BUG-009: exactly one console error is tolerated: the 404 of the optional owner unlock file (SAFETY_UNLOCK_PATH)
        UNLOCK = "/local/safety-unlock.json"
        page.on("console", lambda m: console_errors.append((m.text, (m.location or {}).get("url", ""))) if m.type == "error" else None)
        external = []
        page.on("request", lambda r: external.append(r.url) if not r.url.startswith(BASE) and not r.url.startswith(("data:", "blob:")) else None)

        page.goto(URL)
        tid(page, "create-session").click()
        page.wait_for_url("**#/setup")
        assert_sim(page)
        check("load: no request outside the origin (A14)", not external, ", ".join(external[:3]))

        # Setup: open audio (sim) + before-any-sound checklist
        enabled = "(t) => { const e = document.querySelector('[data-testid=' + t + ']'); return e && !e.disabled && e.getAttribute('aria-disabled') !== 'true'; }"
        page.wait_for_function(f"() => ({enabled})('open-audio')", timeout=15000)
        tid(page, "open-audio").click()
        page.wait_for_function(f"() => ({enabled})('run-safety-check')", timeout=15000)
        tid(page, "run-safety-check").click()                 # a real mouse click, as a user would
        try:
            tid(page, "safety-dialog").wait_for(state="visible", timeout=3000)
            check("safety: dialog opens on a real click", True)
        except Exception:
            check("safety: dialog opens on a real click", False, "pointerup lands elsewhere after a layout shift; continuing with a DOM click")
            page.evaluate("document.querySelector('[data-testid=run-safety-check]').click()")
            tid(page, "safety-dialog").wait_for(state="visible", timeout=5000)
        confirm = tid(page, "safety-confirm")
        check("safety: confirm disabled before the boxes are ticked", confirm.get_attribute("aria-disabled") == "true" or confirm.is_disabled())
        tid(page, "safety-gain").check(); tid(page, "safety-people").check()
        confirm.click()
        assert_sim(page)

        # Level ladder (D-018 A0, E-14b): measuring is refused without it
        page.evaluate("location.hash = '#/measure'")
        opt = page.get_by_role("option").first
        if opt.count():
            opt.click()                                            # select P1, so the only missing precondition is the ladder
        start = tid(page, "measure-start"); start.wait_for(state="visible")
        disabled = start.get_attribute("aria-disabled") == "true" or start.is_disabled()
        check("ladder: Measure start disabled with a reason before the ladder", disabled and "ladder" in (start.get_attribute("data-tip-reason") or "").lower(),
              start.get_attribute("data-tip-reason") or "")
        page.evaluate("location.hash = '#/setup'")
        ls = tid(page, "ladder-start"); ls.wait_for(state="visible")
        # abort: Esc during the ladder → plain-language error, no handle
        ls.click()
        page.wait_for_function("() => document.querySelector('[data-testid=ladder]')?.dataset.phase === 'running'", timeout=10000)
        page.keyboard.press("Escape")
        page.wait_for_function("() => ['failed','idle'].includes(document.querySelector('[data-testid=ladder]')?.dataset.phase)", timeout=10000)
        err = tid(page, "ladder-error")
        msg = err.inner_text() if err.count() else ""
        check("ladder: Esc aborts with a plain-language message", err.count() > 0 and len(msg) > 10 and "Error" not in msg[:6], msg[:120])
        check("ladder: no valid ladder after the abort", attr(page, "ladder-status", "data-state") != "ok")
        # full ladder (give the aborted ladder a moment to settle; DOM click as a fallback if the real click is swallowed)
        assert_sim(page)
        page.wait_for_timeout(1000)
        tid(page, "ladder-start").click()
        page.wait_for_timeout(500)
        if attr(page, "ladder", "data-phase") == "failed":
            check("ladder: restart after an abort responds to a real click", False, "phase stayed 'failed'; retrying with a DOM click")
            page.evaluate("document.querySelector('[data-testid=ladder-start]').click()")
        try:   # the sim ladder can finish within a frame: wait for 'done' (a failure is reported with its message)
            page.wait_for_function("() => document.querySelector('[data-testid=ladder]')?.dataset.phase === 'done'", timeout=60000)
        except Exception:
            pass
        rows = page.evaluate("[...document.querySelectorAll('[data-testid^=ladder-row-]')].map(e => e.dataset.status)")
        lerr = tid(page, "ladder-error")
        check("ladder: completes with every channel ok", attr(page, "ladder", "data-phase") == "done" and rows and all(r == "ok" for r in rows),
              f"{rows} {lerr.inner_text()[:160] if lerr.count() else ''} code={lerr.get_attribute('data-tip-value') if lerr.count() else ''}")
        check("ladder: status ok", attr(page, "ladder-status", "data-state") == "ok")
        # stale after a trim change, ok again after resetting it? (a trim change must invalidate the ladder)
        trim = tid(page, "trim-1")
        trim.fill("-3"); trim.press("Tab")
        page.wait_for_timeout(300)
        check("ladder: stale after a trim change", attr(page, "ladder-status", "data-state") == "stale",
              str(attr(page, "ladder-status", "data-state")))
        page.evaluate("location.hash = '#/measure'")
        st = tid(page, "measure-start"); st.wait_for(state="visible")
        check("ladder: Measure start disabled while the ladder is stale", st.get_attribute("aria-disabled") == "true" or st.is_disabled(), st.get_attribute("data-tip-reason") or "")
        page.evaluate("location.hash = '#/setup'")
        trim = tid(page, "trim-1"); trim.fill("0"); trim.press("Tab"); page.wait_for_timeout(300)
        if attr(page, "ladder-status", "data-state") != "ok":
            tid(page, "ladder-start").click()
            try:   # the sim ladder can finish within a frame: wait for 'done' (a failure is reported with its message)
                page.wait_for_function("() => document.querySelector('[data-testid=ladder]')?.dataset.phase === 'done'", timeout=60000)
            except Exception:
                pass

        # Measure P1–P3
        page.evaluate("location.hash = '#/measure'")
        kept = 0
        for _ in range(3):
            start = tid(page, "measure-start")
            start.wait_for(state="visible")
            if start.get_attribute("aria-disabled") == "true" or start.is_disabled():
                check("measure: start enabled", False, start.get_attribute("data-reason") or "start disabled (ladder?)")
                break
            assert_sim(page)
            start.click()
            page.wait_for_function("() => ['review','idle'].includes(document.querySelector('[data-testid=run-panel]')?.dataset.phase) && document.querySelector('[data-testid=output-status]')?.dataset.outputState !== 'playing'", timeout=120000)
            if tid(page, "keep").count():
                tid(page, "keep").click(); kept += 1
                page.wait_for_function("() => document.querySelector('[data-testid=run-panel]')?.dataset.phase === 'idle'", timeout=10000)
            else:
                alert = page.locator("main [role=alert]")
                check("measure: run result", False, alert.inner_text()[:150] if alert.count() else "no result card")
                break
        check("measure: 3 positions kept", kept == 3, f"{kept}/3")
        if kept < 3:
            check("design/export: not reached (needs 3 measured positions)", False, "skipped")
            browser.close()
            return finish()

        # Esc during a run stops output (U-ESC)
        if kept == 3:
            tid(page, "measure-start").click()
            page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState === 'playing'", timeout=10000)
            t0 = time.monotonic(); page.keyboard.press("Escape")
            page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState !== 'playing'", timeout=3000)
            check("Esc stops output during a run", True, f"{(time.monotonic() - t0) * 1e3:.0f} ms incl. driver round trip")

        # Design: allow uncalibrated, wait for variants
        page.evaluate("location.hash = '#/design'")
        try:
            tid(page, "allow-uncalibrated").wait_for(state="visible", timeout=15000)
            tid(page, "allow-uncalibrated").click()
        except Exception:
            pass                                                   # a calibrated session has no such button
        try:
            page.wait_for_function("() => /Taps/.test(document.body.innerText) && !/computing|Loading the DSP/i.test(document.body.innerText)", timeout=90000)
        except Exception:
            check("design: variants computed", False, page.locator("main").inner_text()[:300].replace("\n", " | "))
            browser.close()
            return finish()
        check("design: variants computed", page.get_by_text("cut only").count() >= 1)

        # Export: sub feed is required and never pre-selected; download and check the zip
        page.evaluate("location.hash = '#/export'")
        dl = tid(page, "download-filters")
        dl.wait_for(state="visible")
        check("export: download disabled until a feed is chosen", dl.get_attribute("aria-disabled") == "true" or dl.is_disabled())
        tid(page, "sub-feed-average").check()
        with page.expect_download(timeout=30000) as info:
            dl.click()
        data = open(info.value.path(), "rb").read()
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            names = z.namelist()
            meta = json.loads(z.read("meta.json"))
            check("export: zip has two WAVs + meta.json + README", sum(n.endswith(".wav") for n in names) == 2 and "meta.json" in names and "README.txt" in names, ", ".join(names))
            check("export: meta has designFingerprint and sha256 per file", bool(meta.get("designFingerprint")) and all(f.get("sha256") for f in meta["files"]))
            check("export: cutOnlyPass", meta.get("checks", {}).get("cutOnlyPass") is True)

        unexpected = [t for t, url in console_errors if not ("404" in t and url.endswith(UNLOCK))]
        # Session round trip via the UI: export the session file, import it again, compare the payload
        sess = tid(page, "download-session")
        with page.expect_download(timeout=30000) as info:
            sess.click()
        orig = open(info.value.path(), "rb").read()
        page.goto(URL)
        with page.expect_file_chooser() as fc:
            tid(page, "import-session").click()
        fc.value.set_files(info.value.path())
        page.wait_for_url("**#/**", timeout=20000)
        page.wait_for_timeout(1500)
        page.evaluate("location.hash = '#/export'")
        sess2 = tid(page, "download-session"); sess2.wait_for(state="visible", timeout=20000)
        with page.expect_download(timeout=30000) as info2:
            sess2.click()
        again = open(info2.value.path(), "rb").read()
        same, detail = compare_sessions(orig, again)
        check("session: export → import → export keeps every measurement/design array bit-identical", same, detail)

        check("console: no errors except the 404 of " + UNLOCK, not unexpected, "; ".join(unexpected[:3]))
        browser.close()
    return finish()


def _arrays(obj, path="", out=None):
    """Collect every encoded typed array ({"$f32"|"$f64"|…: base64}) and scalar leaf, keyed by a path without ids/timestamps."""
    out = {} if out is None else out
    if isinstance(obj, dict):
        tagged = [k for k in obj if k.startswith("$")]
        if tagged and len(obj) == 1:
            out[path] = obj[tagged[0]]
            return out
        for k, v in obj.items():
            if k in ("id", "sessionId", "measurementIds", "createdAt", "updatedAt", "designId", "exportedAt", "savedAt", "importedAt", "name"):
                continue
            _arrays(v, f"{path}/{k}", out)
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            _arrays(v, f"{path}[{i}]", out)
    else:
        out[path] = obj
    return out


def compare_sessions(a, b):
    def load(raw):
        if raw[:2] == b"PK":
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                j = [n for n in z.namelist() if n.endswith(".json")]
                return json.loads(z.read(j[0]))
        return json.loads(raw)
    A, B = _arrays(load(a)), _arrays(load(b))
    arr = [k for k, v in A.items() if isinstance(v, str) and len(v) > 64]
    diff = [k for k in A if A.get(k) != B.get(k)]
    missing = [k for k in A if k not in B]
    return (not diff and not missing and len(arr) > 0), f"{len(arr)} arrays, {len(A)} leaves; differing: {diff[:3]}; missing: {missing[:3]}"


def finish():
    failed = [r for r in results if not r[1]]
    print(f"\nE2E main flow: {len(results) - len(failed)}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
