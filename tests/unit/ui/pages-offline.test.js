// GitHub Pages build (owner-approved): the offline service worker registers ONLY on the built site, never under
// tests/serve.py (:8765 live, test servers); the worker never swaps mid-session; the precache manifest covers every
// built file with its SHA-256; the published app loads nothing from another origin (Pyodide vendored, no CDN).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gitInfo, builtWithServiceWorker, resetGitInfo } from '../../../src/ui/version.js';
import { registerServiceWorker, SW_URL } from '../../../src/ui/sw-register.js';
import { makeSw, siteManifest } from '../../../.github/scripts/make-sw.mjs';

const ROOT = new URL('../../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8');
const code = (p) => read(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const SHA = 'a'.repeat(40);
const vj = (v) => async () => ({ ok: true, json: async () => v });

test('builtWithServiceWorker: only a built version.json ("sw": true + a full commit); gitInfo keeps exactly { gitCommit, gitDirty }', async () => {
  for (const [v, want] of [[{ commit: SHA, dirty: false, sw: true }, true], [{ commit: SHA, dirty: false }, false], [{ commit: 'abc1234', dirty: false, sw: true }, false],
                           [{ commit: SHA, sw: 'true' }, false], [null, false]]) {
    resetGitInfo(); assert.equal(await builtWithServiceWorker(vj(v)), want, JSON.stringify(v));
  }
  resetGitInfo();
  assert.deepEqual(await gitInfo(vj({ commit: SHA, dirty: false, sw: true })), { gitCommit: SHA, gitDirty: false }, 'exports never carry the sw flag');
  resetGitInfo(); assert.equal(await builtWithServiceWorker(async () => { throw new Error('offline'); }), false);
  resetGitInfo();
});

test('registerServiceWorker: registers sw.js next to index.html only on the built site; never throws', async () => {
  const calls = [], nav = { serviceWorker: { register: async (...a) => { calls.push(a); } } };
  assert.equal(await registerServiceWorker({ navigator: nav, builtWithServiceWorker: async () => false }), 'skipped');
  assert.deepEqual(calls, []);
  assert.equal(await registerServiceWorker({ navigator: nav, builtWithServiceWorker: async () => true }), 'registered');
  assert.deepEqual(calls, [[SW_URL, { updateViaCache: 'none' }]]);
  assert.equal(SW_URL, new URL('sw.js', ROOT).href);
  assert.equal(await registerServiceWorker({ navigator: {}, builtWithServiceWorker: async () => true }), 'unsupported');
  assert.equal(await registerServiceWorker({ navigator: { serviceWorker: { register: async () => { throw new Error('x'); } } }, builtWithServiceWorker: async () => true }), 'failed');
});

test('tests/serve.py never says "sw": its version.json is exactly { commit, dirty } (no SW on :8765 or any test server)', () => {
  const py = read('tests/serve.py');
  assert.match(py, /return \{"commit": [^\n]*, "dirty": [^\n]*\}\n/);
  assert.doesNotMatch(py, /["']sw["']/);
  assert.doesNotMatch(py, /sw\.js/);
  assert.equal([...read('src/ui/app.js').matchAll(/registerServiceWorker\(/g)].length, 1, 'one call site');
  assert.doesNotMatch(code('src/ui/app.js'), /serviceWorker\.register/, 'only sw-register.js registers');
});

test('the worker: no mid-session swap, same-origin only, one cache per commit', () => {
  const c = code('.github/scripts/sw-template.js');
  assert.doesNotMatch(c, /skipWaiting|clients\.claim|clients\.matchAll|postMessage/);
  assert.match(c, /const CACHE = `einmessen-\$\{SHA\}`;/);
  assert.match(c, /url\.origin !== self\.location\.origin/);
  assert.match(c, /cache: 'reload'/);
  assert.match(c, /crypto\.subtle\.digest\('SHA-256'/);
  assert.match(c, /await caches\.delete\(CACHE\);\s*throw e;/, 'a failed precache leaves nothing half-filled and fails the install');
  assert.match(c, /k\.startsWith\('einmessen-'\) && k !== CACHE/);
  assert.match(c, /if \(req\.method !== 'GET'\) return;/);
});

test('make-sw: manifest of every built file with its SHA-256, version.json marked, refuses a short sha', () => {
  const site = mkdtempSync(join(tmpdir(), 'em-site-'));
  mkdirSync(join(site, 'src', 'ui'), { recursive: true });
  writeFileSync(join(site, 'index.html'), '<!doctype html>'); writeFileSync(join(site, 'src', 'ui', 'app.js'), 'x');
  writeFileSync(join(site, 'version.json'), JSON.stringify({ commit: SHA, dirty: false }));
  assert.throws(() => makeSw(site, 'abc'));
  const r = makeSw(site, SHA);
  assert.equal(r.files, 3);
  assert.deepEqual(JSON.parse(readFileSync(join(site, 'version.json'), 'utf8')), { commit: SHA, dirty: false, sw: true });
  const sw = readFileSync(join(site, 'sw.js'), 'utf8');
  assert.match(sw, new RegExp(`const SHA = "${SHA}";`));
  const m = JSON.parse(sw.match(/const MANIFEST = (\[.*?\]);/)[1]);
  assert.deepEqual(m.map(([p]) => p), ['index.html', 'src/ui/app.js', 'version.json']);
  for (const [p, h] of m) assert.equal(h, createHash('sha256').update(readFileSync(join(site, p))).digest('hex'), p);
  assert.deepEqual(siteManifest(site).map(([p]) => p), m.map(([p]) => p), 'sw.js itself is not precached');
});

test('the published app loads nothing from another origin: no URL to another host in src/ or index.html code', () => {
  const files = [];
  const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(js|mjs|html|css|json)$/.test(n)) files.push(p); } };
  walk(new URL('src', ROOT).pathname); files.push(new URL('index.html', ROOT).pathname);
  const allowed = new Set(['https://github.com/ela2342/einmessen/issues']);   // a link the user clicks, never loaded
  const hits = [];
  for (const f of files) {
    if (f.includes('/contracts/golden/')) continue;                         // base64 data, no URLs loaded
    const c = f.endsWith('.js') || f.endsWith('.mjs') ? readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1') : readFileSync(f, 'utf8');
    for (const m of c.matchAll(/https?:\/\/[^\s'"`)<>]+/g)) if (!allowed.has(m[0]) && !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(m[0]) && !/w3\.org\/2000\/svg/.test(m[0])) hits.push(`${f.slice(f.indexOf('/src/') >= 0 ? f.indexOf('/src/') : 0)}: ${m[0]}`);
  }
  assert.deepEqual(hits, []);
  assert.doesNotMatch(code('src/design/worker.js') + code('src/design/client.js') + code('src/design/config.js'), /cdn|jsdelivr/i);
});
