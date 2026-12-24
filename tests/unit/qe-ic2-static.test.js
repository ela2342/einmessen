// QE IC-2 condition 5 (static): a confirmation binding is created only by the UI's confirm handler on a user action.
// In src/, bindConfirmation( may appear only in src/ui/components/speakers.js (worker-ui 2026-12-24: StimConfirm's
// `confirm` handler, on the Confirm button's onClick; once there) plus its definition in src/contracts/session.js. The engine,
// workers, adapters, contracts and every other UI file never mint one; a second UI call site needs a QE/AD review first. Tests (tests/**) build bindings through it on purpose and are out of scope.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.(js|mjs|html)$/.test(n) ? [p] : []; });
const DEF = 'src/contracts/session.js';
const UI_SITE = 'src/ui/components/speakers.js', UI_CALLS = 1;
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');   // comments may mention it

export function offenders(files) {
  const out = [];
  for (const [rel, src] of files) {
    const n = [...strip(src).matchAll(/\bbindConfirmation\s*\(/g)].length;
    if (rel === UI_SITE) { if (n > UI_CALLS) out.push(`${rel}: ${n} calls (allowed: ${UI_CALLS}, StimConfirm's confirm handler)`); continue; }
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
  assert.deepEqual(offenders([[DEF, def], [UI_SITE, 'onClick(() => bindConfirmation({ identity }))']]), []);
  assert.equal(offenders([[DEF, def], [UI_SITE, 'bindConfirmation({}); bindConfirmation({});']]).length, 1, 'a second call in speakers.js');
  assert.equal(offenders([[DEF, def], ['src/ui/state/topology.js', 'x = bindConfirmation({ identity });']]).length, 1, 'another UI file');
  assert.deepEqual(offenders([[DEF, def], ['src/engine/io/adapter.js', '// we never call bindConfirmation( here\n/* bindConfirmation( */']]), []);
  assert.equal(offenders([[DEF, def], ['src/engine/io/adapter.js', 'd.protectionConfirmed = bindConfirmation({ identity, driver: d });']]).length, 1);
  assert.equal(offenders([[DEF, def + '\nconst x = bindConfirmation({});']]).length, 1, 'a second use in the contracts file');
});
