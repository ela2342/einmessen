#!/usr/bin/env python3
"""BUG-038 (compareVerify on LEGACY designs: explicit inputMap, no name fallback) — SIMULATED mode, real clicks, no device.

    node tests/run.js e2e

An older session (only a channel map, no stored topology) → design (its params carry no topology) → Verify P1 → the take
card shows a comparison per input ("Verified vs predicted ±x dB"), never the empty/interim message.
"""
import os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright
from verify_flow import prepare, open_verify, run_verify, CTX

results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{('  — ' + str(detail)) if detail != '' else ''}", flush=True)


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        page = browser.new_context(viewport={"width": 1440, "height": 1000}).new_page()
        prepare(page, legacy=True)
        info = page.evaluate(f"""async () => {{ const {{ store, services }} = {CTX}; const s = store.get().session;
          return {{ topo: !!s.setup.topology, designs: (s.designIds || []).map((id) => !!services.design.currentParams(id)?.topology) }}; }}""")
        # since B' a design made in a legacy session carries the bridged topology in its params; designs from BEFORE B' don't
        # (that path — verifyCompareOpts' explicit inputMap — is checked in tests/sim/bug041-043-qe.test.js)
        check("BUG-038 setup: a legacy session (no stored topology)", not info["topo"] and info["designs"], f"{info} (designs carry the bridged topology since B')")
        open_verify(page)
        page.get_by_test_id("verify-variant").select_option(index=1)
        page.get_by_test_id("verify-filters-loaded").check()
        for i, f in enumerate(page.locator("[data-testid^=verify-feed-]").all()):
            f.select_option(str(i))
        run_verify(page)
        cards = page.locator("[data-testid^=verify-take-]").all_inner_texts()
        ok = cards and all(re.search(r"Verified vs (predicted|target) ±\d", c) for c in cards) and not any(re.search(r"Comparison (pending|failed)|no prediction", c, re.I) for c in cards)
        check("BUG-038: on a legacy design every verify take shows its comparison per input (explicit inputMap)", ok, " / ".join(c.replace("\n", " ")[:80] for c in cards))
        browser.close()
    failed = [r for r in results if not r[1]]
    print(f"\nVerify (legacy) checks: {len(results) - len(failed)}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
