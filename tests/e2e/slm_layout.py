"""SLM layout sweep (BUG-100 / BUG-111; logic from worker-ui's check2.py, team lead 2026-12-25): in the sim, after the
harness setup, every main view at every laptop size must show VISIBLE, clickable A·C·Z and Slow·Fast switches; clicking Z
presses it and the unit reads (Z); the Level-check rows don't overflow their card. Opt-in (E2E_REHEARSAL=1), sim only,
own headless Chromium; screenshots per view and size go to tests/reports/e2e/screens/<E2E_HASH>/layout-*.

    E2E_REHEARSAL=1 E2E_BASE=http://127.0.0.1:<port> E2E_HASH=<app hash> python3 -I -B tests/e2e/slm_layout.py
    (or: tests/e2e/clean_gate.sh <app-hash> <port> layout)
"""
import json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rehearsal_page as R                                         # noqa: E402 (harness setup, check(), assert_sim)
import ui_gate as G                                                # noqa: E402
from owner_rig import create_session                               # noqa: E402
from playwright.sync_api import sync_playwright                    # noqa: E402

SIZES = [(1440, 780), (1366, 768), (1280, 720), (1440, 900)]
VIEWS = ["setup", "measure", "analyze", "design", "export", "dashboard"]
SWITCHES = ["spl-weighting-A", "spl-weighting-C", "spl-weighting-Z", "spl-time-S", "spl-time-F"]
LC_OVERFLOW = """() => [...document.querySelectorAll('.lc-row')].map((row) => { const box = row.parentElement.parentElement.getBoundingClientRect();
  const items = [...row.querySelectorAll('.chip, [data-start], .chain-check button, button')].map((e) => e.getBoundingClientRect());
  return items.length ? Math.round(Math.max(...items.map((r) => r.right)) - box.right) : 0; })"""


def sweep(page):
    for w, h in SIZES:
        page.set_viewport_size({"width": w, "height": h})
        for view in VIEWS:
            page.evaluate(f"location.hash = '#/{view}'"); page.wait_for_timeout(900)
            R.assert_sim(page)
            dock = page.evaluate("() => document.querySelector('[data-testid=dock]')?.dataset.size || 'dashboard card'")
            tag = f"{w}x{h} {view} (dock {dock})"
            res = {}
            for t in SWITCHES:
                loc = page.locator(f"[data-testid={t}]:visible")
                res[t] = loc.first.evaluate(G.HIT_JS) if loc.count() else None
            ok = all(r and r["inView"] and r["hitsSelf"] for r in res.values())
            R.check(f"layout {tag}: A·C·Z + Slow·Fast visible and clickable", ok,
                    "" if ok else json.dumps({k: (v and {"inView": v["inView"], "hitsSelf": v["hitsSelf"]}) for k, v in res.items()}))
            if ok:
                page.locator("[data-testid=spl-weighting-Z]:visible").first.click(); page.wait_for_timeout(250)
                pressed = page.locator("[data-testid=spl-weighting-Z]:visible").first.get_attribute("aria-pressed")
                unit = G._unit(page)
                R.check(f"layout {tag}: click Z → pressed, unit reads (Z)", pressed == "true" and "(Z)" in unit, f"pressed={pressed} unit={unit!r}")
                page.locator("[data-testid=spl-weighting-A]:visible").first.click(); page.wait_for_timeout(150)
            if view == "setup":
                over = page.evaluate(LC_OVERFLOW)
                R.check(f"layout {tag}: Level-check rows inside their card", all(o <= 0 for o in over), json.dumps(over))
            d = G.screens_dir()
            page.screenshot(path=os.path.join(d, f"layout-{view}-{w}x{h}.png"))


ZBAND_SIZES = [(1440, 780), (1366, 768), (1440, 900)]   # the gate sizes, her viewport first (L-P20)
ZBAND_VIEWS = ["measure", "dashboard"]                  # the dock in a work view, and the dashboard's meter card
# the SLM's text: the meter's container (labels, unit) plus every data-tip-value in it (the value tooltip's band line)
SLM_TEXT_JS = """(big) => { const box = big.closest('[data-testid=dock]') || big.parentElement.parentElement;
  return box.innerText + ' | ' + [...box.querySelectorAll('[data-tip-value]')].map((e) => e.getAttribute('data-tip-value')).join(' | '); }"""


def zband_sweep(page):
    """US-031 acceptance (team-lead 2026-12-27): with Z chosen, the IEC/wide switch (spl-zband) is visible and clickable,
    IEC is the default, wide reads "Z wide" with LZw labels and the wide band line, IEC reads (Z) with the IEC band line,
    the switch's tooltip opens; a screenshot of each state per size. The UX reviews the texts against the spec."""
    first = True
    for w, h in ZBAND_SIZES:
        page.set_viewport_size({"width": w, "height": h})
        for view in ZBAND_VIEWS:
            page.evaluate(f"location.hash = '#/{view}'"); page.wait_for_timeout(900)
            R.assert_sim(page)
            tag = f"{w}x{h} {view}"
            ok_w, how, _ = G.set_weighting(page, "Z")
            page.wait_for_timeout(300)
            band = page.locator("[data-testid=spl-zband]:visible")
            R.check(f"US-031 {tag}: with Z chosen, the IEC/wide switch is visible", ok_w and band.count() > 0, f"weighting Z via {how}")
            if not band.count():
                continue
            res = {b: (lambda loc: loc.first.evaluate(G.HIT_JS) if loc.count() else None)(page.locator(f"[data-testid=spl-zband-{b}]:visible")) for b in ("iec", "wide")}
            ok = all(r and r["inView"] and r["hitsSelf"] for r in res.values())
            R.check(f"US-031 {tag}: IEC and wide in view and clickable", ok,
                    json.dumps({k: (v and {"inView": v["inView"], "hitsSelf": v["hitsSelf"]}) for k, v in res.items()}))
            if first:
                R.check("US-031: IEC Z is the default", page.locator("[data-testid=spl-zband-iec]:visible").first.get_attribute("aria-pressed") == "true", "")
                first = False
            if not ok:
                continue
            big = page.locator("[data-testid=spl-big]:visible").first
            for b in ("wide", "iec"):
                btn = page.locator(f"[data-testid=spl-zband-{b}]:visible").first
                btn.click(); page.wait_for_timeout(600)
                pressed = btn.get_attribute("aria-pressed") == "true"
                unit = G._unit(page)
                txt = big.evaluate(SLM_TEXT_JS) if big.count() else ""
                if b == "wide":
                    good = pressed and "Z wide" in unit and "LZw" in txt and "Z wide: ≈ 2 Hz–20 kHz" in txt
                else:
                    good = pressed and "(Z)" in unit and "Z wide" not in unit and "LZw" not in txt and "Z (IEC 61672): 10 Hz–20 kHz" in txt
                R.check(f"US-031 {tag}: {b} pressed, unit, labels and band line", good,
                        f"pressed={pressed} unit={unit!r} LZw={'LZw' in txt} band={[t for t in ('Z wide: ≈ 2 Hz–20 kHz', 'Z (IEC 61672): 10 Hz–20 kHz') if t in txt]}")
                # the click put the mouse on the button and closed its tooltip: leave first, so the hover is a fresh enter
                G.park_mouse(page, w, h); btn.hover(); page.wait_for_timeout(900)
                tip = page.evaluate("() => { const t = document.getElementById('tooltip'); return t && !t.hidden ? t.innerText : ''; }")
                R.check(f"US-031 {tag}: the {b} button's tooltip opens (Z variant)", "Z variant" in tip or "Z wide" in tip, repr(tip[:160]))
                G.park_mouse(page, w, h)
                page.screenshot(path=os.path.join(G.screens_dir(), f"zband-{b}-{view}-{w}x{h}.png"))
            G.set_weighting(page, "A"); page.wait_for_timeout(150)


def main():
    if os.environ.get("E2E_REHEARSAL") != "1":
        print("SKIP  slm_layout: set E2E_REHEARSAL=1 to run this sweep"); return 0
    topo = R.load_topology()
    if topo is None:
        print(f"SKIP  slm_layout: topology fixture missing ({R.TOPO_PATH})"); return 0
    R.SETUP_TOPO.clear(); R.SETUP_TOPO.update(topo)
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        page = browser.new_context(viewport={"width": 1440, "height": 900}).new_page()
        page.goto(R.URL)
        create_session(page, os.environ.get("E2E_SESSION_NAME"))
        page.wait_for_url("**#/setup")
        R.assert_sim(page)
        R.setup(page, topo)
        sweep(page)
        zband_sweep(page)
        browser.close()
    failed = [r for r in R.results if not r[1]]
    print(f"slm_layout: {len(R.results) - len(failed)}/{len(R.results)} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
