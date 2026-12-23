#!/usr/bin/env python3
"""F-100 (design-spec, blocking for US-008): the browser preview renderer (OfflineAudioContext graph Σ inputs → GainNode →
ConvolverNode, disableNormalization) equals the exact float64 reference previewReference(): RMS error ≤ −90 dB, peak error
≤ −80 dB, lag 0, full length; tap lengths 1 / 257 / 65537; at 44.1, 48 and 96 kHz.

    node tests/run.js e2e

D-044: OfflineAudioContext only (team-lead 2026-12-23). The page installs guards that throw on AudioContext, getUserMedia,
enumerateDevices and selectAudioOutput; Chromium runs headless with --mute-audio. No device is touched.
"""
import os, sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get("E2E_BASE", "http://127.0.0.1:8766")


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio"])
        page = browser.new_context().new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{BASE}/tests/browser/preview_equiv.html")
        page.wait_for_function("() => window.__result", timeout=240000)
        res = page.evaluate("window.__result")
        browser.close()
    fails = 0
    if not res.get("offlineAvailable"):
        print("FAIL  OfflineAudioContext not available in this Chromium"); fails += 1
    n_off = res.get("offlineRenders")
    print(f"{'PASS' if n_off == 3 else 'FAIL'}  the default renderer is the OfflineAudioContext graph ({n_off} offline renders for 3 rates)"); fails += n_off != 3
    for r in res.get("rows", []):
        ok = r["pass"]; fails += not ok
        print(f"{'PASS' if ok else 'FAIL'}  F-100 {r['fs']} Hz out {r['out']} ({r['taps']} taps): RMS err {r['rmsErrDb']:.1f} dB, "
              f"peak err {r['peakErrDb']:.1f} dB, lag {r['lag']}, length {r['length']}/{r['expectedLength']}")
    if res.get("error"):
        print("FAIL  page error:", res["error"][:400]); fails += 1
    if len(res.get("rows", [])) != 9:
        print(f"FAIL  expected 9 rows (3 rates × 3 outputs), got {len(res.get('rows', []))}"); fails += 1
    for e in errors:
        print("FAIL  uncaught:", e[:200]); fails += 1
    print(f"\nF-100 preview equivalence: {'all pass' if not fails else f'{fails} failure(s)'}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
