// QE, AD §38 RE-3 / D-053 (T0, static): the only code in tests/ that may talk to REW (port 4735) is
// tests/live/rew_input_cal.py (one whitelisted GET /audio/input-cal, run once by hand), and nothing imports or runs that tool.
// RE-3 exception (team-lead 2026-12-25, AD review): tests/live/slm_compare/rew_read.py, the SLM comparison rig's read-only
// client (a fixed whitelist of GETs, no write method); only tests/live/slm_compare/rig_server.py and its offline tests use it.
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
const RIG_TOOL = join('tests', 'live', 'slm_compare', 'rew_read.py');
const RIG_USER = join('tests', 'live', 'slm_compare', 'rig_server.py');
const RIG_TESTS = join('tests', 'py', 'test_slm_rig.py');                          // offline tests against a mocked REW
const SELF = relative(ROOT, fileURLToPath(import.meta.url));
const FILES = ['tests', 'tools', 'src'].filter((d) => existsSync(join(ROOT, d))).flatMap((d) => walk(join(ROOT, d))).map((p) => relative(ROOT, p));

const REW_PORT = /(\b4735\b|localhost:4735|127\.0\.0\.1:4735)/;
const USES_TOOL = /rew_input_cal/;

test('RE-3 (static): nothing but tests/live/rew_input_cal.py and the rig client mention REW\'s port 4735', () => {
  assert.ok(existsSync(join(ROOT, TOOL)), 'the tool exists');
  const hits = [];
  for (const f of FILES) {
    if (f === TOOL || f === RIG_TOOL || f === SELF) continue;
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

test('RE-3 exception (static): the rig client is imported only by the rig server and its offline tests', () => {
  const hits = [];
  for (const f of FILES) {
    if ([RIG_TOOL, RIG_USER, RIG_TESTS, SELF].includes(f)) continue;
    readFileSync(join(ROOT, f), 'utf8').split('\n').forEach((l, i) => { if (/\brew_read\b/.test(l)) hits.push(`${f}:${i + 1} ${l.trim().slice(0, 100)}`); });
  }
  assert.deepEqual(hits, [], `references to the rig client:\n  ${hits.join('\n  ')}`);
});

test('RE-3 exception (static): the rig client has a fixed whitelist of GETs, one request call and no other method', () => {
  const s = readFileSync(join(ROOT, RIG_TOOL), 'utf8');
  const wl = s.match(/WHITELIST = frozenset\(\{([\s\S]*?)\}\)/);
  assert.ok(wl, 'a WHITELIST literal');
  const pairs = [...wl[1].matchAll(/\("([A-Z]+)", "([^"]+)"\)/g)].map((m) => `${m[1]} ${m[2]}`);
  assert.deepEqual(pairs.sort(), ['GET /audio/driver', 'GET /audio/input-cal', 'GET /audio/java/input-channel', 'GET /audio/java/input-device',
    'GET /audio/samplerate', 'GET /spl-meter/1/configuration', 'GET /spl-meter/1/levels', 'GET /spl-meter/commands',
    'GET /spl-meter/filters', 'GET /spl-meter/weightings'], 'exactly the reviewed GETs');
  assert.equal([...s.matchAll(/\.request\(/g)].length, 1, 'one request call');
  const code = s.replace(/"""[\s\S]*?"""/g, '').replace(/#.*$/gm, '').split('def selftest')[0];
  assert.doesNotMatch(code, /["'](PUT|POST|DELETE|PATCH)["']/, 'no other method outside the selftest');
});

test('RE-3 (static): the tool itself contains exactly one whitelisted GET and no other method', () => {
  const s = readFileSync(join(ROOT, TOOL), 'utf8');
  assert.match(s, /WHITELIST = frozenset\(\{\("GET", "\/audio\/input-cal"\)\}\)/);
  assert.equal([...s.matchAll(/\.request\(/g)].length, 1, 'one request call');
  assert.doesNotMatch(s.replace(/"""[\s\S]*?"""/g, '').replace(/#.*$/gm, '').replace(/for bad in \[[\s\S]*?\]:/, ''), /["'](PUT|POST|DELETE|PATCH)["']/, 'no other method outside the selftest list');
});
