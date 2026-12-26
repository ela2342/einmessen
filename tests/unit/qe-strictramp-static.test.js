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
  // AD §40 AG-1: the "I changed the amplifier gain" control and its engine option (deleted 2026-12-25; kept as a guard)
  // (?<!chain-): 'chain-gain-changed' is the ladder's stop code (AE v1.48), not the button
  { id: 'amp-gain-button', re: /(amp|amplifier)[-_ ]?gain[-_ ]?changed|(?<!chain-)gain[-_]changed|I changed the amplifier gain/i },
  { id: 'gain-changed-option', re: /\bgainChangedOuts\b/ },
  // AD §49 OA (CLAUDE.md: agents never use the operator chain attestation): the "I have just checked the amplifier chain"
  // control and the engine call that pushes an operator GO
  { id: 'operator-attest-control', re: /chain[-_]checked|I have just checked the (amplifier )?chain/i },
  { id: 'operator-attest-call', re: /\battestChain\s*\(/ },
];
// the one allowed mention of the box in agent code: a CHAINED read-only read in the same expression (AD PG-3) —
// querySelector('[data-testid=safety-at-rig]')?.checked, get_by_test_id('safety-at-rig').is_checked(), or
// getByTestId('safety-at-rig').isChecked() — with no element binding (const/let/var/assignment of the element), no
// interaction call and no assignment to .checked on the line. A bound element (box = …; later box.click()) is red.
const GUARDED = String.raw`(safety-at-?rig|[\w-]*chain[-_]checked[\w-]*|[\w-]*(amp|amplifier)[-_]?gain[-_]?changed[\w-]*|[\w-]*(?<!chain-)gain[-_]changed[\w-]*)`;
const CHAINED_READ = new RegExp(String.raw`(querySelector\(\s*['"${'`'}]\[data-testid=["']?` + GUARDED + String.raw`["']?\]['"${'`'}]\s*\)\s*\??\.(checked|disabled|hidden|textContent|innerText)\b(?!\s*=[^=]))|((get_by_test_id|getByTestId)\(\s*['"]` + GUARDED + String.raw`['"]\s*\)\s*\.(is_checked|isChecked|is_visible|isVisible|is_disabled|isDisabled|count|text_content|textContent)\(\))`, 'i');
const BINDS_ELEMENT = /\b(const|let|var)\s+\w+\s*=\s*[^;]*(safety-at-?rig|gain[-_]?changed)|\b\w+\s*=\s*(page\.)?(get_by_test_id|getByTestId|locator|querySelector|document\.querySelector)\(\s*['"`][^'"`]*(safety-at-?rig|gain[-_]?changed)/i;
// the one allowed mention of a guarded control in agent code (AD PG-3, AG-1): a CHAINED read-only read in the same
// expression, no element binding, no interaction call, no assignment
const readOnlyControlRead = (line) => CHAINED_READ.test(line) && !BINDS_ELEMENT.test(line)
  && !/\b(check|click|set_checked|setChecked|dispatchEvent|press|tap|fill|focus|select_option|type)\s*\(/.test(line) && !/\.(checked|disabled|hidden)\s*=[^=]/.test(line);
const readOnlyBoxRead = readOnlyControlRead;
const pragmaFor = (id) => (id.startsWith('amp-gain') || id === 'gain-changed-option' ? /qe-allow-gainchange:\s*\S/
  : id.startsWith('operator-attest') ? /qe-allow-operator-attest:\s*\S/ : /qe-allow-atrig:\s*\S/);
const CONTROL_RULES = new Set(['at-rig-box', 'amp-gain-button', 'operator-attest-control']);
// Temporary per-file exemptions for attestChain( without the pragma. Empty since 2026-12-24 (worker-engine added the pragmas
// to tests/unit/engine/attestation.test.js); the self-test below fails if an entry stays after its file is fixed.
const TEMP_ALLOW_OPERATOR_ATTEST = new Set();
const NEVER_ALLOWED_DIRS = [join('tests', 'e2e'), join('tests', 'live'), join('tests', 'browser'), join('tests', 'lib')];   // AD PG-1: helpers are imported by e2e/live

function scan(files) {
  const hits = [];
  for (const p of files) {
    const rel = relative(ROOT, p), lines = readFileSync(p, 'utf8').split('\n');
    lines.forEach((line, i) => {
      for (const r of RULES) {
        if (!r.re.test(line)) continue;
        const pragma = pragmaFor(r.id);
        const allowed = (pragma.test(line) && !NEVER_ALLOWED_DIRS.some((d) => rel.startsWith(d)))
          || (CONTROL_RULES.has(r.id) && readOnlyControlRead(line))
          || (r.id === 'operator-attest-call' && TEMP_ALLOW_OPERATOR_ATTEST.has(rel) && !NEVER_ALLOWED_DIRS.some((d) => rel.startsWith(d)));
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
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/(^|[^:'"`])\/\/(?!.*qe-allow-(atrig|gainchange|operator-attest)).*$/, '$1'));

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

// AD §40 AG-1, retired: the "I changed the amplifier gain" control and the engine's gainChangedOuts are DELETED (team lead,
// 2026-12-25; worker-ui removed the button, engine-095 the option). Pin the deletion; the agent-side RULES above stay as a
// guard in case the control ever comes back.
test('AG-1 retired (static): no gainChangedOuts and no "I changed the amplifier gain" control anywhere in src', () => {
  const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
  const all = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? all(p) : /\.(js|mjs|html)$/.test(n) ? [p] : []; });
  const hits = [];
  for (const p of all(SRC)) strip(readFileSync(p, 'utf8')).forEach((l, i) => {
    if (/\bgainChangedOuts\b|I changed the amplifier gain|amp-gain-changed/.test(l)) hits.push(`${relative(SRC, p)}:${i + 1}`); });
  assert.deepEqual(hits, [], `the deleted amp-gain control is back: ${hits.join(', ')}`);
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

// AD §49 OA-1…OA-4 (UI half + the GO-file writer). Todo while the operator control isn't built.
test('OA (static): src/ui calls attestChain in exactly one place — the operator control\'s handler, with the pragma, never pre-ticked (OA-1/OA-2)', (t) => {
  const hits = [];
  for (const p of uiFiles) strip(readFileSync(p, 'utf8')).forEach((l, i) => { if (/\battestChain\s*\(/.test(l)) hits.push({ f: relative(UI, p), i: i + 1, l }); });
  if (!hits.length) { t.todo('the operator chain-attestation control is not built yet'); return; }
  assert.equal(hits.length, 1, `attestChain in src/ui: ${hits.map((h) => `${h.f}:${h.i}`).join(', ')}`);
  assert.match(hits[0].l, /on(Click|Change)\s*=/, 'called from the control\'s own handler');
  assert.match(hits[0].l, /qe-allow-operator-attest:\s*\S/, 'marked with the pragma');
  const src = strip(readFileSync(join(UI, hits[0].f), 'utf8')).join('\n');
  // a named handler (`const onClick = () => …attestChain…`) is fine if it is bound exactly once, as onClick of the control
  const named = /const\s+(\w+)\s*=\s*\(\)\s*=>[^\n]*attestChain/.exec(hits[0].l);
  if (named) {
    const binds = [...src.matchAll(new RegExp(`on(Click|Change)=\\$\\{${named[1]}\\}`, 'g'))].length;
    // identifier references (not the declaration `const x =`, not an attribute name `x=${`): exactly the one binding
    const uses = [...src.matchAll(new RegExp(`(?<![\\w.])${named[1]}\\b(?!\\s*=)`, 'g'))].length;
    assert.equal(binds, 1, `the handler ${named[1]} is bound once as onClick/onChange (${binds})`);
    assert.equal(uses, 1, `the handler ${named[1]} is referenced nowhere but that binding (found ${uses})`);
    assert.match(src, new RegExp(`data-testid=\\$\\{testid\\}[^>]*on(Click|Change)=\\$\\{${named[1]}\\}|on(Click|Change)=\\$\\{${named[1]}\\}[^>]*data-testid=\\$\\{testid\\}`), 'bound on the control element itself');
  }
  assert.doesNotMatch(src, /chain[-_]?[Cc]hecked[\w]*\]?\s*=\s*useState\(\s*true\s*\)/, 'OA-1: never pre-ticked');
  assert.doesNotMatch(src, /useState\(\s*[^)]*(session|store|settings)[^)]*chain/i, 'OA-1: no initial value from store/session');
  // OA-2: no key handler or bulk "tick all" helper reaches the control or attestChain (glossary/help TEXT tables are not code paths)
  for (const p of uiFiles) {
    const s2 = strip(readFileSync(p, 'utf8')).join('\n');
    if (/onGlobalKey|addEventListener\(\s*['"]key(down|up|press)['"]|onKey(Down|Up|Press)\s*=|tickAll|checkAll|selectAll/.test(s2))
      assert.doesNotMatch(s2, /attestChain|chain[-_]checked['"`]?\s*\)?\s*\.(click|check)|\[data-testid=["']?chain-checked/, `OA-2: ${relative(UI, p)} must not reach the control`);
  }
});

test('OA-4 (static): chain-go.json is written only by tests/live/chain_snapshot.py; no other code writes it', () => {
  const WRITER = join('tests', 'live', 'chain_snapshot.py');
  const files = ['tests', 'tools', 'src'].filter((d) => existsSync(join(ROOT, d))).flatMap((d) => walk(join(ROOT, d))).map((p) => relative(ROOT, p));
  const write = /(writeFile|writeFileSync|createWriteStream|appendFile|json\.dump|os\.replace|\.write\(|open\([^)]*['"][wa]['"]|>\s*\S*chain-go)/;
  const hits = [];
  for (const f of files) {
    if (f === WRITER || f === relative(ROOT, SELF)) continue;
    readFileSync(join(ROOT, f), 'utf8').split('\n').forEach((l, i) => { if (/chain-go\.json/.test(l) && write.test(l)) hits.push(`${f}:${i + 1} ${l.trim().slice(0, 90)}`); });
  }
  assert.deepEqual(hits, [], `chain-go.json written outside the harness:\n  ${hits.join('\n  ')}`);
  assert.match(readFileSync(join(ROOT, WRITER), 'utf8'), /def write_go\(/, 'the one writer exists');
});

// AD §36 AT-S1…S3 (challenges.md §60 WS-5: where are they?). AT-S1 = the OA-1/OA-2 test above (src/ui: one attestChain, in the
// control's onClick, pragma) + the 'operator-attest-control' rule (agent code: only a chained read, PG-3). AT-S2 = the
// 'operator-attest-call' rule, whose pragma is never honoured in tests/e2e|live|browser|lib (NEVER_ALLOWED_DIRS). AT-S3 = OA-4
// (one writer) + the two checks below. (AT-S3's "no attestChain( at all in agent code" is relaxed for engine unit/sim tests
// with the reviewed qe-allow-operator-attest pragma, AD §49 OA-3.)
test('AT-S3 (static): the one writer writes chain-go.json only in write_go (after a parsed full GO, from _check) and write_nogo', () => {
  const src = readFileSync(join(ROOT, 'tests', 'live', 'chain_snapshot.py'), 'utf8');
  const code = src.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  assert.equal([...code.matchAll(/os\.replace\(tmp, GO_FILE\)/g)].length, 2, 'exactly two atomic writes of GO_FILE');
  const fnOf = (idx) => { const before = code.slice(0, idx); const m = [...before.matchAll(/^def (\w+)\(/gm)].pop(); return m && m[1]; };
  for (const m of code.matchAll(/os\.replace\(tmp, GO_FILE\)/g)) assert.ok(['write_go', 'write_nogo'].includes(fnOf(m.index)), `GO_FILE written in ${fnOf(m.index)}`);
  const goCalls = [...code.matchAll(/(?<!def )\bwrite_go\(/g)];
  assert.equal(goCalls.length, 1, 'write_go has one call site');
  assert.equal(fnOf(goCalls[0].index), '_check', 'write_go is called from _check');
  const before = code.slice(code.indexOf('def _check('), goCalls[0].index);
  for (const gate of ['diff(', 'routing_issue(', 'approved_reference_sha()', 'approved != have']) assert.ok(before.includes(gate), `write_go comes after ${gate}`);
  for (const m of code.matchAll(/(?<!def )\bwrite_nogo\(/g)) assert.ok(['run_check', 'watch'].includes(fnOf(m.index)), `write_nogo called from ${fnOf(m.index)}`);
});

const HEX_SHA = /\bsnapshotSha['"]?\s*[:=]\s*['"][0-9a-f]{40}(?:[0-9a-f]{24})?['"]/;
test('AT-S3 (static): no hex sha literal (40/64 chars) as snapshotSha in tests/** outside fixtures', () => {
  const FIXTURE_DIRS = [join('tests', 'fixtures'), join('tests', 'live', 'reference')];
  const hits = [];
  for (const p of walk(join(ROOT, 'tests'))) {
    const rel = relative(ROOT, p);
    if (p === SELF || FIXTURE_DIRS.some((d) => rel.startsWith(d))) continue;
    readFileSync(p, 'utf8').split('\n').forEach((l, i) => { if (HEX_SHA.test(l)) hits.push(`${rel}:${i + 1}`); });
  }
  assert.deepEqual(hits, [], 'a copied real snapshotSha would let a test replay a real GO');
  assert.ok(HEX_SHA.test(`snapshotSha: '${'ab'.repeat(32)}'`) && HEX_SHA.test(`"snapshotSha": "${'0'.repeat(40)}"`), 'self-test: 64 and 40 hex are red');
  assert.ok(!HEX_SHA.test("snapshotSha: 'q'.repeat(64)") && !HEX_SHA.test(`snapshotSha: '${'a'.repeat(39)}'`), 'self-test: generated / short values are fine');
});

test('OA (static) self-test: the operator control/call are red in agent code; pragma and chained read work; the TEMP allowance is still needed', () => {
  const red = (line, dir) => { const rel = join(dir, 'x.js');
    return RULES.filter((r) => r.re.test(line)).some((r) => !((pragmaFor(r.id).test(line) && !NEVER_ALLOWED_DIRS.some((d) => rel.startsWith(d))) || (CONTROL_RULES.has(r.id) && readOnlyControlRead(line)))); };
  assert.equal(red("page.get_by_test_id('chain-checked').check()", join('tests', 'e2e')), true);
  assert.equal(red("page.get_by_label('I have just checked the amplifier chain').click()", join('tests', 'e2e')), true);
  assert.equal(red("g.attestChain({ source: 'operator', verdict: 'GO' })", join('tests', 'sim')), true);
  assert.equal(red("g.attestChain({ source: 'operator', verdict: 'GO' })   // qe-allow-operator-attest: engine test", join('tests', 'sim')), false);
  assert.equal(red("g.attestChain({ source: 'operator' })   # qe-allow-operator-attest: no", join('tests', 'live')), true, 'never in live');
  assert.equal(red("page.evaluate(\"document.querySelector('[data-testid=chain-checked]')?.checked ?? null\")", join('tests', 'e2e')), false, 'chained read ok');
  for (const f of TEMP_ALLOW_OPERATOR_ATTEST) {
    const lines = readFileSync(join(ROOT, f), 'utf8').split('\n').filter((l) => /\battestChain\s*\(/.test(l));
    assert.ok(lines.some((l) => !/qe-allow-operator-attest:\s*\S/.test(l)), `${f} has all its pragmas now: remove it from TEMP_ALLOW_OPERATOR_ATTEST`);
  }
});
