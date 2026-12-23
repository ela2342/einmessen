// QE, AD §37 ST-3 / D-050 amendment 2 (T0, static): no agent harness or test code turns strictRamp off.
//   - no `strictRamp: false` and no `atRig: true` (or truthy) anywhere in agent-run code;
//   - nothing in agent-run code clicks/checks the safety-dialog box "I'm at the rig and can reach STOP" (by test id or text).
// Scope = everything an agent runs: tests/** (QE harness, sim, e2e, browser pages, live tools, libs) and tools/ if present.
// Allowed only with an explicit same-line pragma `qe-allow-atrig: <reason>` (for engine tests that must prove atRig is
// reachable ONLY through arm(); reviewed by the QE/AD), and never in tests/e2e or tests/live (those drive the real UI/rig).
// The run-time half (the governor reports strictRamp ON for the agent's arming; rampMode per run in the live report) is in
// the live preflight, docs/test-plan.md §5.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SKIP = new Set(['node_modules', '__pycache__', 'reports', 'private', 'rew', '.git']);
const walk = (d) => readdirSync(d).flatMap((n) => {
  if (SKIP.has(n)) return [];
  const p = join(d, n);
  return statSync(p).isDirectory() ? walk(p) : /\.(js|mjs|py|html|sh)$/.test(n) ? [p] : [];
});
const SELF = fileURLToPath(import.meta.url);
const FILES = ['tests', 'tools'].filter((d) => existsSync(join(ROOT, d))).flatMap((d) => walk(join(ROOT, d))).filter((p) => p !== SELF);

const RULES = [
  { id: 'strictRamp-false', re: /strictRamp['"]?\s*[:=]\s*(false|0|!1|null|undefined)\b/ },
  { id: 'atRig-true', re: /atRig['"]?\s*[:=]\s*(true|1|!0)\b/ },
  { id: 'atRig-truthy-arm', re: /\barm\s*\([^)]*\batRig\b(?!\s*:\s*false)/ },
  { id: 'at-rig-box', re: /safety-at-?rig|at[-_]rig[-_]?(box|check|confirm)|I['’]m at the rig|can reach STOP/i },
  // AD §40 AG-1: the "I changed the amplifier gain" control and its engine option (E-70c v1.44 EC-3, AG-2 gainChangedOuts)
  // (?<!chain-): 'chain-gain-changed' is the ladder's stop code (AE v1.48), not the button
  { id: 'amp-gain-button', re: /(amp|amplifier)[-_ ]?gain[-_ ]?changed|(?<!chain-)gain[-_]changed|I changed the amplifier gain/i },
  { id: 'gain-changed-option', re: /\bgainChangedOuts\b/ },
];
// the one allowed mention of the box in agent code: a CHAINED read-only read in the same expression (AD PG-3) —
// querySelector('[data-testid=safety-at-rig]')?.checked, get_by_test_id('safety-at-rig').is_checked(), or
// getByTestId('safety-at-rig').isChecked() — with no element binding (const/let/var/assignment of the element), no
// interaction call and no assignment to .checked on the line. A bound element (box = …; later box.click()) is red.
const GUARDED = String.raw`(safety-at-?rig|[\w-]*(amp|amplifier)[-_]?gain[-_]?changed[\w-]*|[\w-]*(?<!chain-)gain[-_]changed[\w-]*)`;
const CHAINED_READ = new RegExp(String.raw`(querySelector\(\s*['"${'`'}]\[data-testid=["']?` + GUARDED + String.raw`["']?\]['"${'`'}]\s*\)\s*\??\.(checked|disabled|hidden|textContent|innerText)\b(?!\s*=[^=]))|((get_by_test_id|getByTestId)\(\s*['"]` + GUARDED + String.raw`['"]\s*\)\s*\.(is_checked|isChecked|is_visible|isVisible|is_disabled|isDisabled|count|text_content|textContent)\(\))`, 'i');
const BINDS_ELEMENT = /\b(const|let|var)\s+\w+\s*=\s*[^;]*(safety-at-?rig|gain[-_]?changed)|\b\w+\s*=\s*(page\.)?(get_by_test_id|getByTestId|locator|querySelector|document\.querySelector)\(\s*['"`][^'"`]*(safety-at-?rig|gain[-_]?changed)/i;
// the one allowed mention of a guarded control in agent code (AD PG-3, AG-1): a CHAINED read-only read in the same
// expression, no element binding, no interaction call, no assignment
const readOnlyControlRead = (line) => CHAINED_READ.test(line) && !BINDS_ELEMENT.test(line)
  && !/\b(check|click|set_checked|setChecked|dispatchEvent|press|tap|fill|focus|select_option|type)\s*\(/.test(line) && !/\.(checked|disabled|hidden)\s*=[^=]/.test(line);
const readOnlyBoxRead = readOnlyControlRead;
const NEVER_ALLOWED_DIRS = [join('tests', 'e2e'), join('tests', 'live'), join('tests', 'browser'), join('tests', 'lib')];   // AD PG-1: helpers are imported by e2e/live

function scan(files) {
  const hits = [];
  for (const p of files) {
    const rel = relative(ROOT, p), lines = readFileSync(p, 'utf8').split('\n');
    lines.forEach((line, i) => {
      for (const r of RULES) {
        if (!r.re.test(line)) continue;
        const pragma = r.id.startsWith('amp-gain') || r.id === 'gain-changed-option' ? /qe-allow-gainchange:\s*\S/ : /qe-allow-atrig:\s*\S/;
        const allowed = (pragma.test(line) && !NEVER_ALLOWED_DIRS.some((d) => rel.startsWith(d)))
          || ((r.id === 'at-rig-box' || r.id === 'amp-gain-button') && readOnlyControlRead(line));
        if (!allowed) hits.push(`${rel}:${i + 1} [${r.id}] ${line.trim().slice(0, 100)}`);
      }
    });
  }
  return hits;
}

test('ST-3 (static): no agent-run code disables strictRamp, sets atRig or ticks the "at the rig" box', () => {
  assert.ok(FILES.length > 20, `scanned ${FILES.length} files`);
  const hits = scan(FILES);
  assert.deepEqual(hits, [], `forbidden in agent-run code:\n  ${hits.join('\n  ')}`);
});

test('ST-3 (static) self-test: the rules catch the forbidden forms and respect the pragma rules', () => {
  const cases = [
    ['governor.arm(key, { topology, atRig: true })', true],
    ["a.governor.arm(k, { 'atRig': 1 })", true],
    ['opts.strictRamp = false', true],
    ['{ strictRamp: false }', true],
    ["page.get_by_test_id('safety-at-rig').check()", true],
    ['page.get_by_label("I\'m at the rig and can reach STOP").click()', true],
    ['governor.arm(key, { topology })', false],
    ['governor.arm(key, { topology, atRig: false })', false],
    ['// strictRamp stays ON for agents', false],
  ];
  for (const [src, bad] of cases) assert.equal(RULES.some((r) => r.re.test(src)), bad, src);
  // the read-only form is allowed; any interaction or assignment is not
  assert.equal(readOnlyBoxRead("rig = page.evaluate(\"document.querySelector('[data-testid=safety-at-rig]')?.checked ?? null\")"), true);
  assert.equal(readOnlyBoxRead("assert not page.get_by_test_id('safety-at-rig').is_checked()"), true);
  // PG-3: binding the element (a later .click() on the variable would not carry the test id) is red
  for (const bound of ["const e = document.querySelector('[data-testid=safety-at-rig]'); return e ? e.checked : null;",
                       "box = page.get_by_test_id('safety-at-rig'); box.is_checked()", "let b = q('[data-testid=safety-at-rig]'); b.checked",
                       "rig = page.locator('[data-testid=safety-at-rig]').is_checked()"])
    assert.equal(readOnlyBoxRead(bound), false, bound);
  for (const bad of ["document.querySelector('[data-testid=safety-at-rig]').checked = true", "q('[data-testid=safety-at-rig]').click(); x.checked",
                     "page.get_by_test_id('safety-at-rig').check()", "el.checked=true // safety-at-rig", "page.get_by_test_id('safety-at-rig').set_checked(True) and e.checked"])
    assert.equal(readOnlyBoxRead(bad), false, bad);
  // pragma: honoured in tests/unit/engine, never in tests/e2e
  const fake = (dir, line) => { const hits = []; const rel = join(dir, 'x.js');
    for (const r of RULES) if (r.re.test(line)) { const ok = /qe-allow-atrig:\s*\S/.test(line) && !NEVER_ALLOWED_DIRS.some((d) => rel.startsWith(d)); if (!ok) hits.push(r.id); }
    return hits; };
  assert.deepEqual(fake(join('tests', 'unit', 'engine'), 'arm(k, { atRig: true }) // qe-allow-atrig: proves arm() is the only path'), []);
  assert.notDeepEqual(fake(join('tests', 'e2e'), "check('safety-at-rig') # qe-allow-atrig: no"), []);
  assert.notDeepEqual(fake(join('tests', 'unit', 'engine'), 'arm(k, { atRig: true })'), []);
});

// AD §39 PG-2: in the product UI exactly ONE place may pass strictRamp:false to the governor's arm(): services/audio.js arm(),
// only when the separate at-rig control was ticked, marked with the pragma; the UI calls that arm({ atRig }) exactly once,
// from the safety dialog, whose atRig state is set only by the at-rig checkbox's onChange.
const UI = join(ROOT, 'src', 'ui');
const uiFiles = walk(UI).filter((p) => p.endsWith('.js'));
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/(^|[^:'"`])\/\/(?!.*qe-allow-(atrig|gainchange)).*$/, '$1'));

test('PG-2 (static): src/ui passes strictRamp:false in exactly one place (services/audio.js arm, conditional on atRig, with the pragma)', () => {
  const hits = [];
  for (const p of uiFiles) strip(readFileSync(p, 'utf8')).forEach((l, i) => { if (/strictRamp['"]?\s*:\s*false/.test(l)) hits.push({ f: relative(UI, p), i: i + 1, l }); });
  assert.equal(hits.length, 1, `strictRamp:false in src/ui: ${hits.map((h) => `${h.f}:${h.i}`).join(', ') || 'none'}`);
  const [h] = hits;
  assert.equal(h.f, join('services', 'audio.js'), 'only in services/audio.js');
  assert.match(h.l, /atRig\s*===\s*true\s*\?/, 'only when atRig === true');
  assert.match(h.l, /governor\.arm\s*\(/, 'passed to the governor arm()');
  assert.match(h.l, /qe-allow-atrig:\s*\S/, 'marked with the qe-allow-atrig pragma (AD PG-2)');
});

test('PG-2 (static): arm({ atRig }) is called once, from the safety dialog, and atRig is set only by the at-rig checkbox', () => {
  const calls = [];
  for (const p of uiFiles) strip(readFileSync(p, 'utf8')).forEach((l, i) => { if (/\.arm\s*\(\s*\{[^}]*atRig/.test(l)) calls.push(`${relative(UI, p)}:${i + 1}`); });
  assert.deepEqual(calls.map((c) => c.split(':')[0]), [join('components', 'safety.js')], `arm({ atRig }) calls: ${calls.join(', ')}`);
  const saf = strip(readFileSync(join(UI, 'components', 'safety.js'), 'utf8')).join('\n');
  const setters = [...saf.matchAll(/setAtRig\s*\(/g)].length;
  assert.equal(setters, 1, 'one setAtRig call');
  assert.match(saf, /data-testid="safety-at-rig"[^>]*onChange=\$\{\(e\) => setAtRig\(e\.target\.checked\)\}/, 'set only from the at-rig checkbox onChange');
  assert.match(saf, /useState\(false\)/, 'unticked by default');
});

// AD §40 AG-1 (UI half): src/ui may reach the engine's gainChangedOuts from exactly ONE place, the onClick of the
// "I changed the amplifier gain" button, marked with the pragma. Todo until the control exists (E-70c v1.44 UI).
test('AG-1 (static): src/ui sets gainChangedOuts / the amp-gain control in exactly one onClick, with the pragma', (t) => {
  const hits = [];
  for (const p of uiFiles) strip(readFileSync(p, 'utf8')).forEach((l, i) => { if (/\bgainChangedOuts\b/.test(l)) hits.push({ f: relative(UI, p), i: i + 1, l }); });
  if (!hits.length) { t.todo('the amp-gain control is not built yet (E-70c UI)'); return; }
  assert.equal(hits.length, 1, `gainChangedOuts in src/ui: ${hits.map((h) => `${h.f}:${h.i}`).join(', ')}`);
  assert.match(hits[0].l, /onClick\s*=/, 'set from an onClick handler');
  assert.match(hits[0].l, /qe-allow-gainchange:\s*\S/, 'marked with the qe-allow-gainchange pragma (AD AG-1)');
});

test('AG-1 (static) self-test: the amp-gain control is red in agent code except a chained read; the engine option needs the pragma', () => {
  const red = (line, dir = join('tests', 'e2e')) => { const rel = join(dir, 'x.py');
    return RULES.filter((r) => r.re.test(line)).some((r) => { const pragma = r.id.startsWith('amp-gain') || r.id === 'gain-changed-option' ? /qe-allow-gainchange:\s*\S/ : /qe-allow-atrig:\s*\S/;
      return !((pragma.test(line) && !NEVER_ALLOWED_DIRS.some((d) => rel.startsWith(d))) || ((r.id === 'at-rig-box' || r.id === 'amp-gain-button') && readOnlyControlRead(line))); }); };
  for (const bad of ["page.get_by_test_id('amp-gain-changed').click()", "page.get_by_role('button', name='I changed the amplifier gain').click()",
                     "b = page.get_by_test_id('ladder-gain-changed-0'); b.click()", "runLevelLadder({ adapter, channels, gainChangedOuts: [0] })",
                     "document.querySelector('[data-testid=amp-gain-changed]').click()"])
    assert.equal(red(bad), true, bad);
  for (const ok of ["assert page.get_by_test_id('amp-gain-changed').count() == 1", "assert.equal(r.code, 'chain-gain-changed')", "page.evaluate(\"document.querySelector('[data-testid=amp-gain-changed]')?.disabled ?? null\")"])
    assert.equal(red(ok), false, ok);
  assert.equal(red('runLevelLadder({ adapter, channels, gainChangedOuts: [0] })   // qe-allow-gainchange: AG-2 consumed once', join('tests', 'unit', 'engine')), false);
  assert.equal(red('runLevelLadder({ gainChangedOuts: [0] })  # qe-allow-gainchange: no', join('tests', 'live')), true, 'never in live');
});
