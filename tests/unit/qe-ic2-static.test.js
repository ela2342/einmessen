// QE IC-2 condition 5 (static): a confirmation binding is created only by the UI's confirm handler on a user action.
// In src/, bindConfirmation( may appear only in src/ui/components/speakers.js plus its definition in src/contracts/session.js.
// There: at most ONE call per kind, each with a LITERAL kind (QE ruling for BUG-069, 2026-12-24): kind: 'protection'
// (StimConfirm's Confirm onClick, required) and kind: 'power' (the SAFE-2 power-data Confirm onClick, optional until it
// lands). No variable kind, no other kind, no second call of a kind. The engine, workers, adapters, contracts and every other
// UI file never mint one; any further call site needs a QE/AD review first. Tests (tests/**) build bindings through it on purpose and are out of scope.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.(js|mjs|html)$/.test(n) ? [p] : []; });
const DEF = 'src/contracts/session.js';
const UI_SITE = 'src/ui/components/speakers.js', KINDS = ['protection', 'power'];
/** The argument text of every bindConfirmation( call (balanced parentheses). */
function callArgs(s) {
  const out = [];
  for (const m of s.matchAll(/\bbindConfirmation\s*\(/g)) {
    let i = m.index + m[0].length, depth = 1; const start = i;
    while (i < s.length && depth) { if (s[i] === '(') depth++; else if (s[i] === ')') depth--; i++; }
    out.push(s.slice(start, i - 1));
  }
  return out;
}
function uiSiteIssues(rel, s) {
  const calls = callArgs(s), seen = {};
  const issues = [];
  for (const a of calls) {
    const lits = [...a.matchAll(/\bkind\s*:\s*(['"])([^'"]*)\1/g)].map((x) => x[2]);
    if (lits.length !== 1 || !KINDS.includes(lits[0])) { issues.push(`${rel}: a call without exactly one literal kind 'protection'|'power': (${a.trim().slice(0, 80)})`); continue; }
    seen[lits[0]] = (seen[lits[0]] ?? 0) + 1;
  }
  for (const k of KINDS) if ((seen[k] ?? 0) > 1) issues.push(`${rel}: ${seen[k]} calls with kind '${k}' (allowed: one)`);
  if (calls.length && !seen.protection) issues.push(`${rel}: no kind 'protection' call (StimConfirm's confirm handler is the reference site)`);
  return issues;
}
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');   // comments may mention it

export function offenders(files) {
  const out = [];
  for (const [rel, src] of files) {
    const n = [...strip(src).matchAll(/\bbindConfirmation\s*\(/g)].length;
    if (rel === UI_SITE) { out.push(...uiSiteIssues(rel, strip(src))); continue; }
    if (rel === DEF) { if (n !== 1) out.push(`${rel}: ${n} occurrences (only the definition is allowed)`); continue; }
    if (n) out.push(`${rel}: ${n} call(s)`);
  }
  return out;
}

test('IC-2 (QE 5): bindConfirmation is called in src/ only by StimConfirm in speakers.js (the engine never mints a confirmation)', () => {
  const files = walk(join(ROOT, 'src')).map((p) => [relative(ROOT, p).split('\\').join('/'), readFileSync(p, 'utf8')]);
  assert.ok(files.some(([r]) => r === DEF), 'the definition file exists');
  assert.deepEqual(offenders(files), []);
});

test('IC-2 (QE 5) self-test: an engine call is red, a UI call and a comment are not', () => {
  const def = 'export function bindConfirmation({ identity }) { return 1; }';
  const P = "bindConfirmation({ identity, driver: { ...d, protectionHpHz: v }, kind: 'protection' })";
  const W = "bindConfirmation({ identity, driver: { ...d, peMaxW: p, zMinOhm: z }, kind: 'power' })";
  assert.deepEqual(offenders([[DEF, def], [UI_SITE, `onClick(() => ${P})`]]), [], 'protection only (today)');
  assert.deepEqual(offenders([[DEF, def], [UI_SITE, `${P};\n${W};`]]), [], 'protection + power (BUG-069)');
  assert.equal(offenders([[DEF, def], [UI_SITE, `${P}; ${P};`]]).length, 1, 'a second protection call');
  assert.equal(offenders([[DEF, def], [UI_SITE, `${P}; ${W}; ${W};`]]).length, 1, 'a second power call');
  assert.equal(offenders([[DEF, def], [UI_SITE, `${P}; bindConfirmation({ identity, driver: d, kind })`]]).length, 1, 'a variable kind');
  assert.equal(offenders([[DEF, def], [UI_SITE, `${P}; bindConfirmation({ identity, driver: d, kind: 'tweeter' })`]]).length, 1, 'an unknown kind');
  assert.equal(offenders([[DEF, def], [UI_SITE, W]]).length, 1, 'power without the protection site');
  assert.equal(offenders([[DEF, def], ['src/ui/state/topology.js', 'x = bindConfirmation({ identity });']]).length, 1, 'another UI file');
  assert.deepEqual(offenders([[DEF, def], ['src/engine/io/adapter.js', '// we never call bindConfirmation( here\n/* bindConfirmation( */']]), []);
  assert.equal(offenders([[DEF, def], ['src/engine/io/adapter.js', 'd.protectionConfirmed = bindConfirmation({ identity, driver: d });']]).length, 1);
  assert.equal(offenders([[DEF, def + '\nconst x = bindConfirmation({});']]).length, 1, 'a second use in the contracts file');
});
