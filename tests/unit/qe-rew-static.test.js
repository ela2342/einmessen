// QE, AD §38 RE-3 / D-053 (T0, static): the only code in tests/ that may talk to REW (port 4735) is
// tests/live/rew_input_cal.py (one whitelisted GET /audio/input-cal, run once by hand), and nothing imports or runs that tool.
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
  return statSync(p).isDirectory() ? walk(p) : /\.(js|mjs|py|html|sh|json)$/.test(n) ? [p] : [];
});
const TOOL = join('tests', 'live', 'rew_input_cal.py');
const SELF = relative(ROOT, fileURLToPath(import.meta.url));
const FILES = ['tests', 'tools', 'src'].filter((d) => existsSync(join(ROOT, d))).flatMap((d) => walk(join(ROOT, d))).map((p) => relative(ROOT, p));

const REW_PORT = /(\b4735\b|localhost:4735|127\.0\.0\.1:4735)/;
const USES_TOOL = /rew_input_cal/;

test('RE-3 (static): nothing but tests/live/rew_input_cal.py mentions REW\'s port 4735', () => {
  assert.ok(existsSync(join(ROOT, TOOL)), 'the tool exists');
  const hits = [];
  for (const f of FILES) {
    if (f === TOOL || f === SELF) continue;
    readFileSync(join(ROOT, f), 'utf8').split('\n').forEach((l, i) => { if (REW_PORT.test(l)) hits.push(`${f}:${i + 1} ${l.trim().slice(0, 100)}`); });
  }
  assert.deepEqual(hits, [], `port 4735 outside the tool:\n  ${hits.join('\n  ')}`);
});

test('RE-3 (static): nothing imports, spawns or references the tool (it is run once by hand)', () => {
  const hits = [];
  for (const f of FILES) {
    if (f === TOOL || f === SELF) continue;
    readFileSync(join(ROOT, f), 'utf8').split('\n').forEach((l, i) => { if (USES_TOOL.test(l)) hits.push(`${f}:${i + 1} ${l.trim().slice(0, 100)}`); });
  }
  assert.deepEqual(hits, [], `references to the tool:\n  ${hits.join('\n  ')}`);
});

test('RE-3 (static): the tool itself contains exactly one whitelisted GET and no other method', () => {
  const s = readFileSync(join(ROOT, TOOL), 'utf8');
  assert.match(s, /WHITELIST = frozenset\(\{\("GET", "\/audio\/input-cal"\)\}\)/);
  assert.equal([...s.matchAll(/\.request\(/g)].length, 1, 'one request call');
  assert.doesNotMatch(s.replace(/"""[\s\S]*?"""/g, '').replace(/#.*$/gm, '').replace(/for bad in \[[\s\S]*?\]:/, ''), /["'](PUT|POST|DELETE|PATCH)["']/, 'no other method outside the selftest list');
});
