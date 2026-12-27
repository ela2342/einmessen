"""QE UI gate (owner 2026-12-25: "taking a screenshot to validate all UI elements are actually there and usable. Like the
buttons in the LAS."): for every main view, (1) control presence — each user control is visible, inside the viewport,
enabled where expected, and a trial click lands on it (elementFromPoint at its centre is the control itself); (2) a
screenshot per view at 1440×900 and 1024×768, saved to tests/reports/e2e/screens/<hash>/<label>-<view>-<w>x<h>.png
(the team-lead reviews them before any build goes to her). Used by tests/e2e/rehearsal_page*.py; sim / loopback only.

A control spec: (name, locator-fn, expect) with expect 'enabled' (must be clickable now) or 'present' (visible, may be
disabled by state). `reveal` (optional) runs first to open a menu/section the control lives in, e.g. the SLM unit menu.
"""
import json, os, time

SIZES = [(1440, 780), (1366, 768), (1440, 900)]   # screenshots: her real viewport first (L-P20)


def set_vp(page, step, w, h):
    """Every viewport change of the gate rehearsals goes through here and logs its wall-clock time (worker-live, BUG-141:
    the page's Date.now() and the profiler's teardown.json share this clock, so a heavy frame can be pinned to its resize)."""
    print(f"INFO  shoot {step} {w}x{h} at {time.time() * 1000:.0f}", flush=True)
    page.set_viewport_size({"width": w, "height": h})


def row_name_issues(names_by_out, played, first_lines):
    """BUG-143 (AD): the continuous live view's per-row name check, pure. names_by_out {out: name} (the session's names),
    played: the outs the take plays (a list), or None when unknown (then every session output is expected),
    first_lines {out: the row's first line, '' for no row}. → (expected {out: name}, wrong {out: what the row shows}).
    Only played outputs need a row; a played output without its own name in its row is wrong."""
    keep = None if played is None else {int(o) for o in played}
    expected = {int(o): n for o, n in names_by_out.items() if keep is None or int(o) in keep}
    wrong = {o: (first_lines.get(o) or "(no row)") for o, n in sorted(expected.items()) if first_lines.get(o, "") != n}
    return expected, wrong


def screens_dir():
    h = os.environ.get("E2E_HASH") or "unknown"
    # a Blocks run's shots always get their own folder, however it was started (E2E_PART or by hand), so one gate's set is never mixed
    if os.environ.get("E2E_METHOD") == "blocks" and not h.endswith("-blocks"):
        h += "-blocks"
    d = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "reports", "e2e", "screens", h)
    os.makedirs(d, exist_ok=True)
    return os.path.abspath(d)


HIT_JS = """(el) => { const r = el.getBoundingClientRect(); const x = r.x + r.width / 2, y = r.y + r.height / 2;
  const inView = r.width > 0 && r.height > 0 && r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
  const hit = document.elementFromPoint(x, y); return { inView, rect: [r.x, r.y, r.width, r.height].map(Math.round),
  hitsSelf: !!hit && (hit === el || el.contains(hit) || hit.contains(el)), hit: hit ? (hit.closest('[data-testid]')?.dataset.testid || hit.tagName) : null }; }"""


# Raw engine codes in visible text (team lead, after worker-ui saw "low-margin" on the live page). The list comes from the
# build under test: every exported *CODES / *REASONS / *ERRORS / *WARNINGS / *VERDICT* table of these modules (array values
# or object keys). Only code-shaped strings (lowercase, with '-' or ':') count, so plain words ('loop', 'collecting') don't.
CODE_MODULES = ["src/contracts/measurement.js", "src/contracts/safety.js", "src/contracts/session.js", "src/contracts/design.js",
                "src/contracts/live.js", "src/engine/ladder.js", "src/engine/io/adapter.js", "src/engine/io/gate-constants.js",
                "src/engine/live/quality.js", "src/ui/services/ladder.js"]
RAW_CODES_JS = r"""async (mods) => {
  const codes = new Set(), missing = [];
  for (const m of mods) {
    let mod; try { mod = await import(new URL('/' + m, location.origin).href); } catch (e) { missing.push(m); continue; }
    for (const [name, v] of Object.entries(mod)) {
      if (!/CODES|REASONS|ERRORS|WARNINGS|VERDICT/.test(name) || !v || typeof v !== 'object') continue;
      for (const c of (Array.isArray(v) || v instanceof Set) ? [...v] : Object.keys(v))
        if (typeof c === 'string' && /^[a-z0-9]+([-:][A-Za-z0-9]+)+$/.test(c)) codes.add(c);
    }
  }
  // ladder notes raised inline (warn('low-margin', …) / addInfo(…)) are not in an exported table in every build: read them
  // from the engine source the page serves
  for (const m of ['src/engine/ladder.js']) {
    try {
      const src = await (await fetch(new URL('/' + m, location.origin).href, { cache: 'no-store' })).text();
      for (const x of src.matchAll(/\b(?:warn|addInfo|addWarning|info)\(\s*'([a-z0-9]+(?:[-:][A-Za-z0-9]+)+)'/g)) codes.add(x[1]);
    } catch (e) { missing.push(m + ' (source)'); }
  }
  // visible text only, minus dev panels and code/pre blocks
  const skip = 'code, pre, [data-dev], [data-testid^="dev-"], script, style, template';
  const parts = [];
  const walk = (el) => {
    if (el.matches && el.matches(skip)) return;
    const cs = el.nodeType === 1 ? getComputedStyle(el) : null;
    if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return;
    for (const n of el.childNodes) {
      if (n.nodeType === 3) { if (n.textContent.trim()) parts.push(n.textContent); }
      else if (n.nodeType === 1) walk(n);
    }
  };
  walk(document.body);
  const text = parts.join(' ').replace(/\s+/g, ' ');
  const word = (ch) => ch !== undefined && /[A-Za-z0-9:_-]/.test(ch);
  const hits = [];
  for (const c of codes) {
    for (let i = text.indexOf(c); i >= 0; i = text.indexOf(c, i + 1)) {
      if (word(text[i - 1]) || word(text[i + c.length])) continue;
      hits.push({ code: c, ctx: text.slice(Math.max(0, i - 40), i + c.length + 40) }); break;
    }
  }
  return { n: codes.size, missing, hits };
}"""


def check_raw_codes(page, view, check):
    """FAIL if any engine code appears verbatim in the page's visible text. → list of problems."""
    try:
        r = page.evaluate(RAW_CODES_JS, CODE_MODULES)
    except Exception as e:
        check(f"UI gate {view}: no raw engine codes in visible text", False, f"{type(e).__name__}: {str(e)[:120]}")
        return [f"{view}: raw-code scan error"]
    ok = bool(r["n"]) and not r["hits"]
    detail = (f"{r['n']} codes scanned" + (f"; modules missing: {r['missing']}" if r["missing"] else "") +
              ("" if not r["hits"] else "; seen: " + " | ".join(f"{h['code']} «{h['ctx']}»" for h in r["hits"][:5])))
    check(f"UI gate {view}: no raw engine codes in visible text", ok, detail[:400])
    return [] if ok else [f"{view}: raw codes {[h['code'] for h in r['hits']]}"]


# the control checks run at every one of these viewports (team lead, 2026-12-25: the A/C/Z switch was missing below ~900 px
# height, the compact dock; a 1440×900 MacBook with Chrome's toolbars is ≈ 1440×780)
GATE_SIZES = [(1440, 900), (1440, 780), (1366, 768)]   # 1440×780: the owner's real viewport (team lead)


NO_REW_JS = r"""() => { const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const hits = [];
  for (const e of document.querySelectorAll('button, a, [role=button], [role=menuitem], label, summary'))
    if (vis(e) && /\bREW\b/.test(e.innerText || e.getAttribute('aria-label') || '')) hits.push((e.innerText || e.getAttribute('aria-label')).trim().slice(0, 60));
  const text = document.body.innerText;
  if (/Verify against REW/i.test(text)) hits.push('text: Verify against REW');
  return hits; }"""


def check_no_rew(page, view, check):
    """BUG-113 (owner): REW is gone from the UI — no REW button/link/menu entry and no "Verify against REW" text anywhere."""
    try:
        hits = page.evaluate(NO_REW_JS)
    except Exception as e:
        check(f"UI gate {view}: no REW control or text (BUG-113)", False, f"{type(e).__name__}: {str(e)[:120]}"); return [f"{view}: REW scan error"]
    check(f"UI gate {view}: no REW control or text (BUG-113)", not hits, " | ".join(hits[:5]))
    return [] if not hits else [f"{view}: REW {hits[:3]}"]


TIMED_VALIDITY_JS = r"""() => { const t = document.body.innerText.replace(/\s+/g, ' ');
  const re = /\b(valid|expires?|stale)\b[^.·|]{0,24}?\b\d+\s*(s|sec|seconds?|min|minutes?|h|hours?)\b/gi;
  return [...t.matchAll(re)].map((m) => t.slice(Math.max(0, m.index - 30), m.index + m[0].length + 10)).slice(0, 5); }"""


def check_no_timed_ladder(page, view, check):
    """Owner 2026-12-25: no time limits (the ladder's 30-min staleness, the 10-min lapses are deleted) — so no visible text may
    give a ladder or an attestation a time-based validity ("valid 30 min", "expires in 10 min", "stale after …")."""
    try:
        hits = page.evaluate(TIMED_VALIDITY_JS)
    except Exception as e:
        check(f"UI gate {view}: no time-based validity text", False, f"{type(e).__name__}: {str(e)[:120]}"); return [f"{view}: validity scan error"]
    check(f"UI gate {view}: no time-based validity text (no timers, owner)", not hits, " | ".join(hits))
    return [] if not hits else [f"{view}: timed validity {hits[:2]}"]


def check_controls(page, view, specs, check, sizes=None):
    """Run `specs` at each viewport in `sizes` (default GATE_SIZES), then restore 1440×900. → problems (also via `check`)."""
    probs = []
    for w, h in (sizes or GATE_SIZES):
        set_vp(page, f"check_controls {view}", w, h); page.wait_for_timeout(400)
        probs += _check_controls_once(page, f"{view} @{w}x{h}", specs, check)
    set_vp(page, f"check_controls {view} restore", 1440, 900); page.wait_for_timeout(200)
    return probs


def _check_controls_once(page, view, specs, check):
    probs = []
    for name, loc_fn, expect, *rest in specs:
        reveal = rest[0] if rest else None
        if expect == "func":
            try:
                probs += loc_fn(page, view, check)
            except Exception as e:
                probs.append(f"{view}: {name} error {type(e).__name__}"); check(f"UI gate {view}: {name}", False, f"{type(e).__name__}: {str(e)[:120]}")
            continue
        try:
            if reveal:
                reveal(page)
            loc = loc_fn(page)
            n = loc.count()
            if not n:
                probs.append(f"{view}: {name} missing"); check(f"UI gate {view}: {name} present", False, "missing"); continue
            el = loc.first
            el.scroll_into_view_if_needed(timeout=2000)
            vis = el.is_visible()
            info = el.evaluate(HIT_JS)
            enabled = el.is_enabled()
            ok = vis and info["inView"] and info["hitsSelf"]
            if expect == "enabled":
                ok = ok and enabled
                if ok:
                    try:
                        el.click(trial=True, timeout=2000)
                    except Exception as e:
                        ok = False; info["trial"] = str(e).splitlines()[0][:80]
            detail = json.dumps({"visible": vis, "enabled": enabled, **info})
            check(f"UI gate {view}: {name} visible, in view, {'enabled + clickable' if expect == 'enabled' else 'present'}", ok, detail[:240])
            if not ok:
                probs.append(f"{view}: {name} {detail[:160]}")
        except Exception as e:
            probs.append(f"{view}: {name} error {type(e).__name__}"); check(f"UI gate {view}: {name}", False, f"{type(e).__name__}: {str(e)[:120]}")
    return probs + check_raw_codes(page, view, check) + check_no_rew(page, view, check) + check_no_timed_ladder(page, view, check)


TIP_OPEN_JS = "() => { const t = document.getElementById('tooltip'); return !!t && !t.hidden && getComputedStyle(t).display !== 'none'; }"


def park_mouse(page, w, h):
    """Move the mouse where no tooltip opens (the #tooltip stays hidden); never Esc (Esc is STOP). → True if parked clean."""
    # off the nav bar and the tool bars (their buttons carry tooltips); wait past the tooltip's open delay before judging
    for x, y in ((1, h - 1), (w - 2, h - 1), (w // 2, h - 1), (1, h // 2), (w - 2, h // 2)):
        page.mouse.move(x, y); page.wait_for_timeout(900)
        if not page.evaluate(TIP_OPEN_JS):
            return True
    return False


def shoot(page, label, view, restore=(1440, 900)):
    """Screenshot `view` at every size in SIZES (full viewport), then restore the viewport. → the file paths."""
    d, out = screens_dir(), []
    for w, h in SIZES:
        set_vp(page, f"{label}-{view}", w, h)
        if not park_mouse(page, w, h):                                   # no hover tooltip left over from the control checks
            print(f"WARN  screenshot {label}-{view} {w}x{h}: a tooltip is still open")
        p = os.path.join(d, f"{label}-{view}-{w}x{h}.png"); page.screenshot(path=p); out.append(p)
    set_vp(page, f"{label}-{view} restore", restore[0], restore[1]); page.wait_for_timeout(200)
    return out


def shoot_current(page, label, view):
    """Screenshot `view` at the CURRENT viewport only, no resize (team-lead 2026-12-27: four relayouts during a playing take
    tripped S1 at ×4, BUG-141). For views that only exist while a programme plays. → the file path."""
    vp = page.viewport_size or {"width": 1440, "height": 900}
    w, h = vp["width"], vp["height"]
    if not park_mouse(page, w, h):
        print(f"WARN  screenshot {label}-{view} {w}x{h}: a tooltip is still open")
    p = os.path.join(screens_dir(), f"{label}-{view}-{w}x{h}.png"); page.screenshot(path=p)
    return p


def hero(page, name):
    """README hero shot (team lead): with E2E_HERO_DIR set, a clean 1440×900 shot of the current view to <dir>/<name>.png
    — no hover tooltip, no focus ring. Returns the path or None. The caller picks a neutral session name (E2E_SESSION_NAME)."""
    d = os.environ.get("E2E_HERO_DIR")
    if not d:
        return None
    os.makedirs(d, exist_ok=True)
    set_vp(page, f"hero {name}", 1440, 900)
    # the one-time "session from before speaker descriptions became optional" notice contradicts a described session in
    # builds before worker-ui's banner fix: dismiss it with its own OK, as the user would (team lead: show nothing misleading)
    b = page.locator("[data-testid=banner]", has_text="before speaker descriptions became optional")
    if b.count() and b.first.is_visible():
        b.first.get_by_role("button", name="OK", exact=True).click(); page.wait_for_timeout(300)
    page.evaluate("() => document.activeElement && document.activeElement.blur && document.activeElement.blur()")
    # park the mouse where no tooltip opens (#tooltip stays hidden), then let the live spectrum fill in
    tip_open = "() => { const t = document.getElementById('tooltip'); return !!t && !t.hidden && getComputedStyle(t).display !== 'none'; }"
    for x, y in ((720, 4), (1438, 4), (1438, 899 - int(os.environ.get('E2E_HERO_CROP_BOTTOM', '0') or 0)), (1, 899), (1438, 450)):
        page.mouse.move(x, y); page.wait_for_timeout(900)
        if not page.evaluate(tip_open):
            break
    page.wait_for_timeout(1600)
    if page.evaluate(tip_open):
        print("WARN  hero shot: a tooltip is still open")
    crop = int(os.environ.get("E2E_HERO_CROP_BOTTOM", "0"))           # e.g. 24: hide the status bar's device label
    p = os.path.join(d, f"{name}.png")
    page.screenshot(path=p, clip={"x": 0, "y": 0, "width": 1440, "height": 900 - crop} if crop else None)
    print(f"INFO  hero shot: {p}")
    return p


# ---- per-view control lists (ux-spec views; test ids from src/ui) --------------------------------------------------------
def _tid(t):
    return lambda page: page.locator(f"[data-testid={t}]:visible")


def _group_btn(group, label):
    return lambda page: page.get_by_role("group", name=group).get_by_role("button", name=label, exact=True)


STOP = [("STOP", _tid("stop"), "enabled")]
# owner 2026-12-25 / UX v1.139 / BUG-100: the weighting (A/C/Z) and time (Fast/Slow) switches are visible directly under the SPL
# number, WITHOUT opening any menu. Until BUG-100 lands these checks FAIL — the expected failure (named so in the check text).
def _unit(page):
    u = page.locator("[data-testid=spl-unit]:visible")
    return u.first.inner_text().strip() if u.count() else ""


def set_weighting(page, w):
    """Set the dock SLM to weighting `w` the way a user can at this size: the A·C·Z switch (full dock), or the unit line
    that cycles A → C → Z (the compact strip, BUG-100 ux-spec v1.139). → (ok, how, unit text)."""
    sw = page.locator(f"[data-testid=spl-weighting-{w}]:visible")
    if sw.count():
        sw.first.click(); page.wait_for_timeout(300)
        return f"({w})" in _unit(page), "switch", _unit(page)
    u = page.locator("[data-testid=spl-unit]:visible")
    if not u.count():
        return False, "no control", ""
    for _ in range(3):
        if f"({w})" in _unit(page):
            break
        u.first.click(); page.wait_for_timeout(300)
    return f"({w})" in _unit(page), "unit-line cycle", _unit(page)


def _slm_weighting_check(page, view, check):
    """The owner's ask: she can set Z. Click to Z, see dB(Z) (or dBFS(Z)), then back to A."""
    ok, how, unit = set_weighting(page, "Z")
    back, _, unit_a = set_weighting(page, "A")
    check(f"UI gate {view}: SLM can be set to Z ({how}), the unit then reads (Z), and back to A", ok and back,
          f"after Z: {unit!r} · after A: {unit_a!r}")
    return [] if ok and back else [f"{view}: SLM weighting Z not settable ({how}: {unit!r})"]


# The weighting switch is checked by FUNCTION (click → the unit changes), not by the presence of one particular widget: the
# compact strip cycles A → C → Z on the unit line by design. Slow/Fast: the switch where the dock has one (full size).
def _slm_time_check(page, view, check):
    """Slow/Fast: a visible switch at every size, and it works (unit line then says Fast, then Slow again). Team lead,
    BUG-111: the owner's complaint is "the button is not visible"; a missing control in the compact strip is a FAIL."""
    f = page.locator("[data-testid=spl-time-F]:visible")
    if not f.count():
        check(f"UI gate {view}: SLM Slow/Fast switch visible and works (BUG-111)", False, f"no Slow/Fast control at this size — unit {_unit(page)!r}")
        return [f"{view}: no Slow/Fast switch"]
    f.first.click(); page.wait_for_timeout(300); fast = "Fast" in _unit(page)
    page.locator("[data-testid=spl-time-S]:visible").first.click(); page.wait_for_timeout(300); slow = "Slow" in _unit(page)
    check(f"UI gate {view}: SLM Slow/Fast switch works (unit shows Fast, then Slow)", fast and slow, _unit(page))
    return [] if fast and slow else [f"{view}: Slow/Fast switch"]


# BUG-111 (team lead): VISIBLE, labelled A·C·Z and Slow·Fast switches at every size (presence + hit test + trial click), and
# the functional checks: Z can be set (switch, or the strip's cycle) and the unit reads (Z); Slow/Fast switches the unit.
SLM = [(f"SLM weighting {w} switch visible (BUG-111)", _tid(f"spl-weighting-{w}"), "enabled") for w in ("A", "C", "Z")] + \
      [(f"SLM time {l} switch visible (BUG-111)", _tid(f"spl-time-{t}"), "enabled") for t, l in (("F", "Fast"), ("S", "Slow"))] + \
      [("SLM weighting → Z", _slm_weighting_check, "func"), ("SLM Slow/Fast", _slm_time_check, "func")]

def open_setup_section(page, sid):
    """Unfold Setup section `sid` (devices, channels, mic, safety, noise) the way a user does: one click on its header."""
    t = page.locator(f"[data-testid=setup-{sid}] .setup-toggle")
    if t.count() and t.first.get_attribute("aria-expanded") != "true":
        t.first.click(); page.wait_for_timeout(300)


# §1 folds once audio is open (a ✓ section collapses), so the device selects are checked after unfolding it, as a user would.
SETUP_DEVICES = STOP + [("output device (§1 unfolded)", _tid("output-device"), "present", lambda p: open_setup_section(p, "devices")),
                        ("input device (§1 unfolded)", _tid("input-device"), "present")]
SETUP = STOP + [("safety check / close audio", lambda p: p.locator("[data-testid=run-safety-check]:visible, [data-testid=close-audio-safety]:visible"), "present"),
                ("ladder chips", lambda p: p.get_by_test_id("ladder-for").locator("button"), "present"),
                ("ladder start", _tid("ladder-start"), "present"),
                ("Highest level (details)", _tid("highest-level"), "present")] + SLM
MEASURE = STOP + [("measure start", _tid("measure-start"), "present"), ("positions list", lambda p: p.get_by_role("listbox", name="Positions"), "present"),
                  ("blocks (Blocks) or the Method switch (Continuous: no block count)", lambda p: p.locator("[data-testid=blocks]:visible, [data-testid=measure-method]:visible"), "present")] + SLM
RESULT = STOP + [("Keep", _tid("keep"), "enabled"), ("Discard", _tid("discard"), "enabled")]
DESIGN = STOP + [("design variant chips", lambda p: p.locator("[data-testid^=variant-]:visible"), "present"),
                 ("design plot", _tid("design-plot"), "present"), ("design prediction", _tid("design-prediction"), "present")]
EXPORT = STOP + [("download filters", _tid("download-filters"), "present"), ("download session", _tid("download-session"), "present")]
DASHBOARD = STOP + [("dashboard", _tid("dashboard"), "present")] + SLM
