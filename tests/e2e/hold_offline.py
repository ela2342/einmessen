#!/usr/bin/env python3
"""T4-W HOLD-1 (AD §52, architecture §3.1): the WebAudio hold — the production chunk automation (webaudio-chunk.js
scheduleChunkAutomation / applyHold) and the gate worklet ('hold' message, probe) — rendered in an OfflineAudioContext.

    node tests/run.js e2e

No device: the page installs guards that throw on AudioContext, getUserMedia, enumerateDevices, selectAudioOutput and
setSinkId; Chromium runs headless with --mute-audio. Checks per case (with and without the envelope stage): instant drop to
the hold gain, constant hold, no rise, fade-out at the ORIGINAL frame, src.stop untouched, the gate's peak limit dropping at
the hold and the watchdog expectation dropping only after D + 350 ms, no trip.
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
        page.goto(f"{BASE}/tests/browser/hold_offline.html")
        page.wait_for_function("() => window.__result", timeout=240000)
        res = page.evaluate("window.__result")
        browser.close()
    fails = 0
    if not res.get("offlineAvailable"):
        print("FAIL  OfflineAudioContext not available"); fails += 1
    if res.get("offlineRenders") != 2:
        print(f"FAIL  expected 2 offline renders, got {res.get('offlineRenders')}"); fails += 1
    for c in res.get("cases", []):
        if c.get("holdErr") or not c.get("hold"):
            print(f"FAIL  {c['name']}: hold not applied ({c.get('holdErr')})"); fails += 1; continue
        for r in c["rows"]:
            ok = r["ok"]; fails += not ok
            extra = f"  ({r.get('got')}" + (f" vs {r['want']}" if r.get("want") else "") + ")" if r.get("got") is not None else ""
            print(f"{'PASS' if ok else 'FAIL'}  {c['name']}: {r['check']}{extra}")
    if len(res.get("cases", [])) != 2:
        print(f"FAIL  expected 2 cases, got {len(res.get('cases', []))}"); fails += 1
    if res.get("error"):
        print("FAIL  page error:", res["error"][:500]); fails += 1
    for e in errors:
        print("FAIL  uncaught:", e[:200]); fails += 1
    print(f"\nT4-W HOLD-1 offline: {'all pass' if not fails else f'{fails} failure(s)'}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
