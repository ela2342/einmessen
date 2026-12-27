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
// RE-3 exception (team-lead 2026-12-27): the headless rig-page check names the port only to ASSERT that nothing reaches it;
// its occurrences are pinned below (AD on 259d8ea)
const RIG_PAGE = join('tests', 'e2e', 'slm_rig_page.py');
const SELF = relative(ROOT, fileURLToPath(import.meta.url));
const FILES = ['tests', 'tools', 'src'].filter((d) => existsSync(join(ROOT, d))).flatMap((d) => walk(join(ROOT, d))).map((p) => relative(ROOT, p));

const REW_PORT = /(\b4735\b|localhost:4735|127\.0\.0\.1:4735)/;
const USES_TOOL = /rew_input_cal/;

test('RE-3 (static): nothing but tests/live/rew_input_cal.py and the rig client mention REW\'s port 4735', () => {
  assert.ok(existsSync(join(ROOT, TOOL)), 'the tool exists');
  const hits = [];
  for (const f of FILES) {
    if (f === TOOL || f === RIG_TOOL || f === RIG_PAGE || f === SELF) continue;
    readFileSync(join(ROOT, f), 'utf8').split('\n').forEach((l, i) => { if (REW_PORT.test(l)) hits.push(`${f}:${i + 1} ${l.trim().slice(0, 100)}`); });
  }
  assert.deepEqual(hits, [], `port 4735 outside the tool:\n  ${hits.join('\n  ')}`);
});

test('RE-3 (static): the rig-page check names REW\'s port only to assert nothing reaches it (pinned occurrences)', () => {
  if (!existsSync(join(ROOT, RIG_PAGE))) return;
  // AD on 259d8ea: a same-line check misses two-line uses (a variable, a URL built from the port). So the occurrences are
  // PINNED: outside comments and docstrings, 4735 only in the definition, and REW_REAL_PORT only in the two allowed forms
  // of the assertion (the URL membership test and the check's name). Any other use fails until it is reviewed.
  const TQ = '"'.repeat(3);
  const code = readFileSync(join(ROOT, RIG_PAGE), 'utf8').replace(new RegExp(`${TQ}[\\s\\S]*?${TQ}`, 'g'), '')
    .split('\n').map((l) => l.replace(/(^|\s)#.*$/, '')).join('\n');
  const DEF = /^REW_REAL_PORT = 4735$/m;
  assert.match(code, DEF, 'the one definition');
  const rest = code.replace(DEF, '').replaceAll('f":{REW_REAL_PORT}" in u', '').replaceAll('f"safety: nothing from the page went to :{REW_REAL_PORT}"', '');
  const left = rest.split('\n').map((l, i) => [i + 1, l.trim()]).filter(([, l]) => /\b4735\b|REW_REAL_PORT/.test(l));
  assert.deepEqual(left, [], `REW's port used outside the pinned assertion forms in ${RIG_PAGE}`);
});

test('RE-3 (static): nothing imports, spawns or references the tool (it is run once by hand)', () => {
  const hits = [];
  for (const f of FILES) {
    if (f === TOOL || f === SELF) continue;
    readFileSync(join(ROOT, f), 'utf8').split('\n').forEach((l, i) => { if (USES_TOOL.test(l)) hits.push(`${f}:${i + 1} ${l.trim().slice(0, 100)}`); });
  }
  assert.deepEqual(hits, [], `references to the tool:\n  ${hits.join('\n  ')}`);
});

const RIG_WHITELIST = ['GET /audio/driver', 'GET /audio/input-cal', 'GET /audio/java/input-channel', 'GET /audio/java/input-device',
  'GET /audio/samplerate', 'GET /spl-meter/1/configuration', 'GET /spl-meter/1/levels', 'GET /spl-meter/commands',
  'GET /spl-meter/filters', 'GET /spl-meter/weightings'];

/**
 * The rig client's source → list of problems (empty = OK). QE conditions (2026-12-25): (1) the WHITELIST literal is compared
 * as a whole: its content is exactly the reviewed ("GET", "<path>") pairs, nothing else, so a new endpoint is always a
 * visible diff; (2) the write-verb exemption is limited to the body of `def selftest`, not the rest of the file;
 * (3) exactly one .request( call.
 */
function rigToolProblems(s) {
  const p = [];
  const wl = s.match(/WHITELIST = frozenset\(\{([\s\S]*?)\}\)/);
  if (!wl) return ['no WHITELIST = frozenset({...}) literal'];
  const pairs = [...wl[1].matchAll(/\("([A-Za-z]+)", "([^"]+)"\)/g)].map((m) => `${m[1]} ${m[2]}`);
  const rest = wl[1].replace(/\("([A-Za-z]+)", "([^"]+)"\)/g, '').replace(/[\s,]/g, '');
  if (rest) p.push(`WHITELIST literal holds more than ("GET", "<path>") pairs: ${rest.slice(0, 60)}`);
  if (JSON.stringify([...pairs].sort()) !== JSON.stringify(RIG_WHITELIST)) p.push(`WHITELIST is not exactly the reviewed list: ${pairs.join(', ')}`);
  if ([...s.matchAll(/\.request\(/g)].length !== 1) p.push('not exactly one .request( call');
  // QE hardening: the one request takes method and path from build() in the same function, so a refactor can't call
  // .request with literals and bypass the runtime whitelist guard
  const fn = s.match(/^def get\([^)]*\):\n([\s\S]*?)(?=^\S)/m);
  const body = fn ? fn[1] : '';
  const b = body.search(/^\s+method, p, headers = build\("GET", path\)$/m), r = body.search(/\.request\(method, p, headers=headers\)/);
  if (b < 0 || r < 0 || b > r) p.push('the request does not take method/path from build() before .request(method, p, …)');
  const code = s.replace(/"""[\s\S]*?"""/g, '').replace(/#.*$/gm, '');
  const st = code.search(/^def selftest\(/m);
  const nl = st < 0 ? -1 : code.indexOf('\n', st);                                  // end of the def line
  const nxt = nl < 0 ? -1 : code.slice(nl).search(/\n\S/);                           // the next top-level line
  const outside = st < 0 ? code : code.slice(0, st) + (nxt < 0 ? '' : code.slice(nl + nxt + 1));
  if (/["'](PUT|POST|DELETE|PATCH)["']/.test(outside)) p.push('a write method outside the selftest');
  return p;
}

test('RE-3 exception (static): the rig client is imported only by the rig server and its offline tests', () => {
  const hits = [];
  for (const f of FILES) {
    if ([RIG_TOOL, RIG_USER, RIG_TESTS, SELF].includes(f)) continue;
    readFileSync(join(ROOT, f), 'utf8').split('\n').forEach((l, i) => { if (/\brew_read\b/.test(l)) hits.push(`${f}:${i + 1} ${l.trim().slice(0, 100)}`); });
  }
  assert.deepEqual(hits, [], `references to the rig client:\n  ${hits.join('\n  ')}`);
  assert.match(readFileSync(join(ROOT, RIG_USER), 'utf8'), /^import rew_read\b/m, 'the rig server is its importer');
});

test('RE-3 exception (static): the rig client has exactly the reviewed GET whitelist, one request call, no write method', () => {
  assert.deepEqual(rigToolProblems(readFileSync(join(ROOT, RIG_TOOL), 'utf8')), []);
});

test('RE-3 exception (static): the checker catches a changed whitelist, an extra request and a write verb outside selftest', () => {
  const s = readFileSync(join(ROOT, RIG_TOOL), 'utf8');
  const inject = (code) => s.replace(/\ndef probe\(/, `\n${code}\n\n\ndef probe(`);
  assert.ok(rigToolProblems(inject('def put(c):\n    c.request("PUT", "/spl-meter/1/configuration")')).some((x) => /write method|request/.test(x)), 'PUT outside selftest');
  assert.ok(rigToolProblems(inject('M = "POST"')).some((x) => /write method/.test(x)), 'a POST constant');
  assert.ok(rigToolProblems(s.replace('("GET", "/audio/samplerate")', '("GET", "/audio/samplerate"), ("GET", "/measurements")')).length, 'an extra GET');
  assert.ok(rigToolProblems(s.replace('("GET", "/audio/samplerate")', '("GET", "/audio/samplerate"), *EXTRA')).length, 'a non-literal entry');
  assert.ok(rigToolProblems(s.replace('("GET", "/audio/samplerate")', '("PUT", "/audio/samplerate")')).length, 'a PUT in the whitelist');
  assert.ok(rigToolProblems(s.replace('c.request(method, p, headers=headers)', 'c.request("GET", "/x", headers=headers)'))
    .some((x) => /build\(\)/.test(x)), 'a request with literals instead of build()');
  assert.deepEqual(rigToolProblems(s), [], 'the real file passes');
});

test('RE-3 (static): the tool itself contains exactly one whitelisted GET and no other method', () => {
  const s = readFileSync(join(ROOT, TOOL), 'utf8');
  assert.match(s, /WHITELIST = frozenset\(\{\("GET", "\/audio\/input-cal"\)\}\)/);
  assert.equal([...s.matchAll(/\.request\(/g)].length, 1, 'one request call');
  assert.doesNotMatch(s.replace(/"""[\s\S]*?"""/g, '').replace(/#.*$/gm, '').replace(/for bad in \[[\s\S]*?\]:/, ''), /["'](PUT|POST|DELETE|PATCH)["']/, 'no other method outside the selftest list');
});
