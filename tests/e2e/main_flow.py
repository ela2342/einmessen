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
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from owner_rig import load_owner_rig, create_session

BASE = os.environ.get("E2E_BASE", "http://127.0.0.1:8766")
URL = f"{BASE}/index.html?audio=sim&simspeed=50"
results = []


def open_highest_level(page):
    """441df92: the trims live in the closed "Highest level" <details> of Setup §4; open it as a user would."""
    hl = page.locator("details.highest-level")
    if hl.count() and hl.first.get_attribute("open") is None:
        hl.first.locator("summary").first.click(); page.wait_for_timeout(300)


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
        create_session(page)
        page.wait_for_url("**#/setup")
        load_owner_rig(page)                                       # BUG-046: new sessions start without routing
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
        opt = page.get_by_role("listbox", name="Positions").get_by_role("option").first
        try:
            opt.wait_for(state="visible", timeout=5000)
            opt.click()                                            # select P1, so the only missing precondition is the ladder
        except Exception:
            pass                                                   # no position list (yet): the ladder reason is checked anyway
        start = tid(page, "measure-start"); start.wait_for(state="visible")
        disabled = start.get_attribute("aria-disabled") == "true" or start.is_disabled()
        check("ladder: Measure start disabled with a reason before the ladder", disabled and "ladder" in (start.get_attribute("data-tip-reason") or "").lower(),
              start.get_attribute("data-tip-reason") or "")
        page.evaluate("location.hash = '#/setup'")
        ls = tid(page, "ladder-start"); ls.wait_for(state="visible")
        # abort: Esc during the ladder → plain-language error, no handle
        page.wait_for_function(f"() => ({enabled})('ladder-start')", timeout=15000)   # the ladder plan is computed asynchronously
        # BUG-022 regression: no wait here, the sim flow clicks ~0.25 s after load and the first click must count
        box = ls.bounding_box()
        hit = page.evaluate("([x, y]) => { const e = document.elementFromPoint(x, y); return e ? (e.closest('[data-testid]')?.dataset.testid || e.tagName) : null; }",
                            [box["x"] + box["width"] / 2, box["y"] + box["height"] / 2])
        ls.click()
        try:
            page.wait_for_function("() => document.querySelector('[data-testid=ladder]')?.dataset.phase === 'running'", timeout=3000)
            check("ladder: starts on a real click", True)
        except Exception:
            check("ladder: starts on a real click", False, f"element at the button centre before the click: {hit}; retrying with a DOM click")
            page.evaluate("document.querySelector('[data-testid=ladder-start]').click()")
        try:
            page.wait_for_function("() => document.querySelector('[data-testid=ladder]')?.dataset.phase === 'running'", timeout=10000)
        except Exception:
            raise SystemExit(f"ABORT: ladder did not start: phase={attr(page, 'ladder', 'data-phase')} reason={ls.get_attribute('data-tip-reason')} "
                             f"console={console_errors[-5:]} main={page.locator('main').inner_text()[:400]!r}")
        page.keyboard.press("Escape")
        page.wait_for_function("() => ['failed','idle'].includes(document.querySelector('[data-testid=ladder]')?.dataset.phase)", timeout=10000)
        err = tid(page, "ladder-error")
        msg = err.inner_text() if err.count() else ""
        check("ladder: Esc aborts with a plain-language message", err.count() > 0 and len(msg) > 10 and "Error" not in msg[:6], msg[:120])
        check("ladder: no valid ladder after the abort", attr(page, "ladder-status", "data-state") != "ok")
        # full ladder (give the aborted ladder a moment to settle; DOM click as a fallback if the real click is swallowed)
        assert_sim(page)
        page.wait_for_function(f"() => ({enabled})('ladder-start')", timeout=15000)
        page.wait_for_timeout(1100)                                # StartButton's 1 s double-click guard (counted from the aborted start)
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
        open_highest_level(page)
        trim = tid(page, "trim-1")
        trim.fill("-3"); trim.press("Tab")
        page.wait_for_timeout(300)
        check("ladder: stale after a trim change", attr(page, "ladder-status", "data-state") == "stale",
              str(attr(page, "ladder-status", "data-state")))
        page.evaluate("location.hash = '#/measure'")
        st = tid(page, "measure-start"); st.wait_for(state="visible")
        try:   # the planned duration loads asynchronously ("engine not ready" first); the stale ladder must be the reason then
            page.wait_for_function("() => /ladder/i.test(document.querySelector('[data-testid=measure-start]')?.dataset.tipReason || '')", timeout=5000)
        except Exception:
            pass
        check("ladder: Measure start disabled while the ladder is stale", (st.get_attribute("aria-disabled") == "true" or st.is_disabled()) and "ladder" in (st.get_attribute("data-tip-reason") or "").lower(),
              st.get_attribute("data-tip-reason") or "")
        page.evaluate("location.hash = '#/setup'")
        open_highest_level(page)
        trim = tid(page, "trim-1"); trim.fill("0"); trim.press("Tab"); page.wait_for_timeout(300)
        if attr(page, "ladder-status", "data-state") != "ok":
            assert_sim(page)
            page.wait_for_function(f"() => ({enabled})('ladder-start')", timeout=15000)
            tid(page, "ladder-start").click()
            page.wait_for_timeout(500)
            if attr(page, "ladder-status", "data-state") != "ok" and attr(page, "ladder", "data-phase") != "running":
                check("ladder: re-run after a trim reset responds to a real click", False,
                      f"phase={attr(page, 'ladder', 'data-phase')} status={attr(page, 'ladder-status', 'data-state')}; retrying with a DOM click")
                page.evaluate("document.querySelector('[data-testid=ladder-start]').click()")
            try:   # the sim ladder can finish within a frame: wait for 'done' (a failure is reported with its message)
                page.wait_for_function("() => document.querySelector('[data-testid=ladder]')?.dataset.phase === 'done'", timeout=60000)
            except Exception:
                pass
        check("ladder: ok again after the trim is reset and the ladder repeated", attr(page, "ladder-status", "data-state") == "ok",
              str(attr(page, "ladder-status", "data-state")))

        # Measure P1–P3
        page.evaluate("location.hash = '#/measure'")
        kept = 0
        for _ in range(3):
            start = tid(page, "measure-start")
            start.wait_for(state="visible")
            try:   # the planned duration is computed asynchronously after the view mounts ("engine not ready" until then)
                page.wait_for_function(f"() => ({enabled})('measure-start')", timeout=10000)
            except Exception:
                pass
            if start.get_attribute("aria-disabled") == "true" or start.is_disabled():
                check("measure: start enabled", False, start.get_attribute("data-tip-reason") or "start disabled")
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
            page.wait_for_function(f"() => ({enabled})('measure-start')", timeout=10000)
            page.wait_for_timeout(1100)                                # StartButton's 1 s guard after the previous start
            # the sim at speed 50 can hold the main thread for most of a run (see monitor_checks A15): record 'playing' with an
            # observer, then send Esc as soon as the page answers
            page.evaluate("""() => { window.__play = null; const os = document.querySelector('[data-testid=output-status]');
              new MutationObserver(() => { if (os.dataset.outputState === 'playing' && window.__play === null) window.__play = performance.now(); }).observe(os, { attributes: true }); }""")
            tid(page, "measure-start").click()
            page.wait_for_function("() => window.__play !== null", timeout=15000, polling=20)
            if page.evaluate("document.querySelector('[data-testid=output-status]')?.dataset.outputState") == "playing":
                t0 = time.monotonic(); page.keyboard.press("Escape")
                page.wait_for_function("() => document.querySelector('[data-testid=output-status]')?.dataset.outputState !== 'playing'", timeout=3000)
                check("Esc stops output during a run", True, f"{(time.monotonic() - t0) * 1e3:.0f} ms incl. driver round trip")
            else:
                check("Esc stops output during a run", False, "the run was over before the page answered (main thread blocked: see monitor_checks A15)")
            page.wait_for_function("() => ['review','idle'].includes(document.querySelector('[data-testid=run-panel]')?.dataset.phase)", timeout=30000)
            if tid(page, "discard").count() and tid(page, "discard").first.is_visible():
                tid(page, "discard").first.click()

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
        n_sel = page.evaluate("document.querySelectorAll('.variant-checks input[type=checkbox]:checked').length")
        downloads = []
        def on_dl(d): downloads.append(d)
        page.on("download", on_dl)
        dl.click()                                                 # one zip per selected variant
        page.wait_for_function("() => document.querySelector('[data-testid=download-filters]')?.getAttribute('aria-disabled') !== 'true'", timeout=60000)
        t_end = time.monotonic() + 10
        while len(downloads) < n_sel and time.monotonic() < t_end:
            page.wait_for_timeout(200)
        page.remove_listener("download", on_dl)
        check("export: one zip per selected variant", len(downloads) == n_sel and n_sel >= 1,
              f"{n_sel} selected: " + ", ".join(d.suggested_filename for d in downloads))
        data = open(downloads[0].path(), "rb").read()
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            names = z.namelist()
            meta = json.loads(z.read("meta.json"))
            check("export: zip has two WAVs + meta.json + README", sum(n.endswith(".wav") for n in names) == 2 and "meta.json" in names and "README.txt" in names, ", ".join(names))
            check("export: meta has designFingerprint and sha256 per file", bool(meta.get("designFingerprint")) and all(f.get("sha256") for f in meta["files"]))
            check("export: cutOnlyPass", meta.get("checks", {}).get("cutOnlyPass") is True)
            readme = z.read("README.txt").decode("utf-8")
            check("BUG-043: export meta states where the routing comes from (routingSource 'topology'), no assumed-legacy note",
                  meta.get("routingSource") == "topology" and "assumed-legacy" not in readme, str(meta.get("routingSource")))
            import re as _re
            check("BUG-043: the README names drivers, never drv-N ids", not _re.search(r"\bdrv-\d+\b", readme), str((_re.findall(r"\bdrv-\d+\b", readme) or ["none"])[:3]))

        unexpected = [t for t, url in console_errors if not ("404" in t and url.endswith(UNLOCK))]
        # Session round trip via the UI: export the session file, import it again, compare the payload
        sess = tid(page, "download-session")
        with page.expect_download(timeout=30000, predicate=lambda d: d.suggested_filename.endswith(".einmessen.zip")) as info:
            sess.click()
        orig = open(info.value.path(), "rb").read()
        page.goto(URL)
        with page.expect_file_chooser() as fc:
            tid(page, "import-session").click()
        fc.value.set_files(info.value.path())
        try:   # import opens the imported session (hash route) or shows an error banner
            page.wait_for_function("() => location.hash.length > 2 || document.querySelector('[role=alert]')", timeout=20000)
        except Exception:
            pass
        if len(page.evaluate("location.hash")) <= 2:
            alert = page.locator("[role=alert]")
            check("session: import opens the imported session", False,
                  (alert.first.inner_text()[:200] if alert.count() else page.locator("body").inner_text()[:200]).replace("\n", " | "))
            browser.close()
            return finish()
        page.wait_for_timeout(1500)
        page.evaluate("location.hash = '#/export'")
        sess2 = tid(page, "download-session"); sess2.wait_for(state="visible", timeout=20000)
        with page.expect_download(timeout=30000, predicate=lambda d: d.suggested_filename.endswith(".einmessen.zip")) as info2:
            sess2.click()
        again = open(info2.value.path(), "rb").read()
        os.makedirs("tests/reports/e2e", exist_ok=True)
        open("tests/reports/e2e/session-1.einmessen.zip", "wb").write(orig); open("tests/reports/e2e/session-2.einmessen.zip", "wb").write(again)
        same, detail = compare_sessions(orig, again)
        check("session: export → import → export keeps every measurement/design array bit-identical", same, detail)

        # BUG-042: a manual-alignment key that matches no driver is shown with a warning and a Remove (never silently ignored).
        # The stale key is planted through the design service (as an older session would carry it); the rest are real clicks.
        page.evaluate("location.hash = '#/design'"); page.wait_for_timeout(800)
        vid = page.evaluate("async () => { const { store, services } = await import('/src/ui/context.js'); const sel = store.get().design?.selectedId; const d = (sel && store.get().designs[sel]) || Object.values(store.get().designs || {})[0];"
                            " services.design.setParam(d.id, 'alignment.manual.ghost', { delaySamples: 24, polarity: 1 }); return d.id; }")
        page.wait_for_timeout(400)
        head = page.get_by_role("button", name="Manual alignment parameters")
        if head.count() and head.get_attribute("aria-expanded") != "true":
            head.first.click()
        row = tid(page, "manual-unmatched-ghost")
        try:
            row.wait_for(state="visible", timeout=5000)
            txt = row.inner_text()
            check("BUG-042: an unmatched manual-alignment key shows a warning", "matches no driver" in txt and "ghost" in txt, txt[:120])
            row.get_by_role("button", name="Remove").click(); page.wait_for_timeout(400)
            left = page.evaluate(f"async () => {{ const {{ services }} = await import('/src/ui/context.js'); return Object.keys(services.design.currentParams('{vid}').alignment?.manual || {{}}); }}")
            check("BUG-042: Remove deletes the key and leaves no empty container (no '1 modified', not stale)", "ghost" not in left and tid(page, "manual-unmatched-ghost").count() == 0
                  and page.evaluate(f"async () => {{ const {{ services }} = await import('/src/ui/context.js'); const p = services.design.currentParams('{vid}'); return !(p.alignment && p.alignment.manual && Object.keys(p.alignment.manual).length === 0); }}"), str(left))
        except Exception as e:
            check("BUG-042: an unmatched manual-alignment key shows a warning", False, f"{type(e).__name__}: {page.locator('main').inner_text()[:160]!r}")

        check("console: no errors except the 404 of " + UNLOCK, not unexpected, "; ".join(unexpected[:3]))
        browser.close()
    return finish()


def _load_session(raw):
    """session.json with every {"$array": "arrays/n.f32", "length": n} replaced by the referenced bytes (hex digest + length)."""
    import hashlib
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        doc = json.loads(z.read("session.json"))
        blobs = {n: z.read(n) for n in z.namelist() if n.startswith("arrays/")}

    def res(v):
        if isinstance(v, dict):
            if "$array" in v:
                b = blobs[v["$array"]]
                return {"$bytes": hashlib.sha256(b).hexdigest(), "type": v["$array"].rsplit(".", 1)[-1], "length": v["length"], "nbytes": len(b)}
            return {k: res(x) for k, x in v.items()}
        if isinstance(v, list):
            return [res(x) for x in v]
        return v
    return res(doc), len(blobs)


TIMESTAMPS = ("createdAt", "updatedAt", "exportedAt", "savedAt", "importedAt", "at")


def _leaves(obj, path="", out=None):
    out = {} if out is None else out
    if isinstance(obj, dict):
        if "$bytes" in obj:
            out[path] = obj
            return out
        for k, v in obj.items():
            if k not in TIMESTAMPS:
                _leaves(v, f"{path}/{k}", out)
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            _leaves(v, f"{path}[{i}]", out)
    else:
        out[path] = obj
    return out


def compare_sessions(a, b):
    """Bit-for-bit round trip: every typed array identical (sha256 of the raw bytes), every other value identical, except that the
    importer re-ids records already in the database (existingIds) — ids are mapped 1:1 (measurements by order, designs by template)
    and the mapping must be a bijection that is applied consistently to every reference."""
    A, na = _load_session(a)
    B, nb = _load_session(b)
    idmap = {A["session"]["id"]: B["session"]["id"]}
    if len(A["measurements"]) != len(B["measurements"]) or len(A["designs"]) != len(B["designs"]):
        return False, f"record counts differ: {len(A['measurements'])}/{len(B['measurements'])} measurements, {len(A['designs'])}/{len(B['designs'])} designs"
    def mkey(m):   # content key: position + the digests of all its arrays (the importer may store records in another order)
        return json.dumps([m.get("positionId"), sorted(v["$bytes"] for v in _leaves(m).values() if isinstance(v, dict))])
    bk = {mkey(m): m for m in B["measurements"]}
    if len(bk) != len(B["measurements"]) or any(mkey(m) not in bk for m in A["measurements"]):
        return False, "measurement contents differ (no 1:1 match by position + array digests)"
    B["measurements"] = [bk[mkey(m)] for m in A["measurements"]]   # compare record by record in A's order
    for x in A["measurements"]:
        idmap[x["id"]] = bk[mkey(x)]["id"]
    bt = {d.get("template"): d["id"] for d in B["designs"]}
    B["designs"] = sorted(B["designs"], key=lambda d: [x.get("template") for x in A["designs"]].index(d.get("template")) if d.get("template") in [x.get("template") for x in A["designs"]] else 99)
    for d in A["designs"]:
        idmap[d["id"]] = bt.get(d.get("template"), "<missing " + str(d.get("template")) + ">")
    for kind in ("micCals", "profiles"):
        for x, y in zip(A.get(kind) or [], B.get(kind) or []):
            idmap[x["id"]] = y["id"]
    if len(set(idmap.values())) != len(idmap):
        return False, "id mapping is not a bijection"
    remapped = json.loads(json.dumps(A))   # deep copy

    def sub(v):
        if isinstance(v, dict):
            return {k: sub(x) for k, x in v.items()}
        if isinstance(v, list):
            return [sub(x) for x in v]
        return idmap.get(v, v) if isinstance(v, str) else v
    LA, LB = _leaves(sub(remapped)), _leaves(B)
    arrays = [k for k, v in LA.items() if isinstance(v, dict)]
    diff = [k for k in LA if k in LB and LA[k] != LB[k]]
    missing = [k for k in LA if k not in LB]
    extra = [k for k in LB if k not in LA]
    ok = not diff and not missing and not extra and arrays and na == nb == len(arrays)
    return ok, (f"{len(arrays)} arrays ({sum(v['nbytes'] for v in LA.values() if isinstance(v, dict)) / 1e6:.1f} MB) and {len(LA) - len(arrays)} other values; "
                f"{len(idmap)} ids remapped; differing: {diff[:3]}; missing: {missing[:3]}; extra: {extra[:3]}")


def finish():
    failed = [r for r in results if not r[1]]
    print(f"\nE2E main flow: {len(results) - len(failed)}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
