// QE BUG-079 (team-lead 2026-12-27): no committed JSON under tests/ carries a value of the owner's rig. Checked against the
// private deny-list (tests/fixtures/private/rig-denylist.json, git-ignored, QE-owned) when it is present; SKIPPED otherwise
// (CI, a fresh clone). Per key, like the goldens' check (qe-golden-neutral-static.test.js): a whole string value on the list
// (case-insensitive) anywhere, or a number on the list under the same key. The failure names the file, the path and the
// file's own value, never the list. This file names no owner value on purpose: a committed list would itself be the leak.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, lstatSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TESTS = join(ROOT, 'tests');
const DENY = join(TESTS, 'fixtures', 'private', 'rig-denylist.json');
const SKIP_DIRS = new Set([join(TESTS, 'fixtures', 'private'), join(TESTS, 'reports'), join(TESTS, 'fixtures', 'rew')]);   // private; run output; generated from her seat data, git-ignored

function* jsonFiles(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (SKIP_DIRS.has(p) || name === 'node_modules') continue;
    const st = lstatSync(p);
    // a symlink is never committed data: test_hash.sh and the gates link git-ignored local directories in from the main repo
    // (worker-engine 2026-12-27: tests/live/reference, the deleted GO harness's snapshot, failed this check in a checkout)
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) yield* jsonFiles(p);
    else if (name.endsWith('.json')) yield p;
  }
}
function* walk(o, path = '') {
  if (Array.isArray(o)) { for (let i = 0; i < o.length; i++) { yield [null, o[i], `${path}[${i}]`]; yield* walk(o[i], `${path}[${i}]`); } return; }
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { yield [k, v, `${path}.${k}`]; yield* walk(v, `${path}.${k}`); }
}

test('BUG-079: no committed tests/ JSON carries a value on the private rig deny-list (per key; skipped without the list)', { skip: !existsSync(DENY) && 'no private deny-list here (CI / fresh clone)' }, () => {
  const deny = JSON.parse(readFileSync(DENY, 'utf8'));
  const strings = new Set((deny.strings ?? []).map((s) => String(s).toLowerCase()));
  const numbers = new Map(Object.entries(deny.numbers ?? {}).map(([k, v]) => [k, new Set(v)]));
  const bad = [];
  for (const f of jsonFiles(TESTS)) {
    let j;
    try { j = JSON.parse(readFileSync(f, 'utf8')); } catch { continue; }   // not JSON data (none today); syntax is the static tier's job
    for (const [k, v, p] of walk(j)) {
      if (typeof v === 'string' && strings.has(v.toLowerCase())) bad.push(`${relative(ROOT, f)}${p} = ${JSON.stringify(v)}`);
      if (k && typeof v === 'number' && numbers.get(k)?.has(v)) bad.push(`${relative(ROOT, f)}${p} = ${v} (${k})`);
    }
  }
  assert.deepEqual(bad, [], `rig values in committed test JSON: ${bad.slice(0, 12).join('; ')}`);
});
