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
import { registerServiceWorker, SW_URL, isLoopbackHost } from '../../../src/ui/sw-register.js';
import vm from 'node:vm';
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

test('AD SW-1 (a): never registers on a loopback origin, even on a built site', async () => {
  for (const h of ['localhost', 'LOCALHOST', 'app.localhost', '127.0.0.1', '127.1.2.3', '::1', '[::1]', '0.0.0.0', 'localhost.']) assert.equal(isLoopbackHost(h), true, h);
  for (const h of ['ela2342.github.io', 'einmessen.test', '192.168.1.2', '10.0.0.1', 'localhost.example.com', '127.0.0.1.nip.io', '']) assert.equal(isLoopbackHost(h), false, h);
  const calls = [], nav = { serviceWorker: { register: async (...a) => { calls.push(a); } } };
  for (const hostname of ['localhost', '127.0.0.1', '[::1]'])
    assert.equal(await registerServiceWorker({ navigator: nav, location: { hostname }, builtWithServiceWorker: async () => true }), 'loopback', hostname);
  assert.deepEqual(calls, []);
  assert.equal(await registerServiceWorker({ navigator: nav, location: { hostname: 'ela2342.github.io' }, builtWithServiceWorker: async () => true }), 'registered');
});

/** Run the generated sw.js in a VM with a fake ServiceWorkerGlobalScope; → { fire(type, extra), log }. */
function loadSw(swSource, hostname) {
  const log = { unregister: 0, opened: [], deleted: [], put: [], fetched: [], responded: 0 };
  const listeners = {};
  const store = new Map([['einmessen-old', true]]);
  const self = {
    location: { hostname, origin: `https://${hostname}` },
    registration: { scope: `https://${hostname}/einmessen/`, unregister: async () => { log.unregister++; return true; } },
    addEventListener: (t, f) => { listeners[t] = f; },
  };
  const caches = {
    keys: async () => [...store.keys()],
    delete: async (k) => { log.deleted.push(k); return store.delete(k); },
    open: async (k) => { log.opened.push(k); store.set(k, true); return { put: async (u) => { log.put.push(u); }, match: async () => undefined }; },
  };
  const body = (u) => `content of ${u}`;
  const ctx = vm.createContext({ self, caches, URL, Request: class { constructor(u) { this.url = u; } },
    fetch: async (r) => { const u = r.url ?? r; log.fetched.push(u); return { ok: true, status: 200, clone() { return this; }, arrayBuffer: async () => new TextEncoder().encode(body(u)).buffer }; },
    crypto: globalThis.crypto, TextEncoder, console });
  vm.runInContext(swSource, ctx);
  const fire = async (type, extra = {}) => {
    let p = null;
    const ev = { waitUntil: (x) => { p = x; }, respondWith: (x) => { log.responded++; p = x; }, ...extra };
    listeners[type](ev);
    if (p) await p;
  };
  return { fire, log, body };
}

test('AD SW-1 (b): on a loopback origin the worker unregisters, deletes its caches and answers nothing; elsewhere it precaches', async () => {
  const site = mkdtempSync(join(tmpdir(), 'em-sw1-'));
  writeFileSync(join(site, 'index.html'), 'x'); writeFileSync(join(site, 'version.json'), JSON.stringify({ commit: SHA, dirty: false }));
  makeSw(site, SHA);
  const src = readFileSync(join(site, 'sw.js'), 'utf8');
  for (const host of ['127.0.0.1', 'localhost']) {
    const { fire, log } = loadSw(src, host);
    await fire('install'); await fire('activate');
    await fire('fetch', { request: { method: 'GET', url: `https://${host}/einmessen/index.html`, mode: 'navigate' } });
    assert.ok(log.unregister >= 1, `${host}: unregistered`);
    assert.deepEqual(log.opened, [], `${host}: no cache opened`); assert.deepEqual(log.fetched, [], `${host}: nothing precached`);
    assert.equal(log.responded, 0, `${host}: fetch passes through`);
    assert.ok(log.deleted.includes('einmessen-old'), `${host}: old einmessen caches deleted`);
  }
  // a public origin: the manifest's hashes are those of the real files, so the VM's fake bodies fail the integrity check
  const pub = loadSw(src, 'ela2342.github.io');
  await assert.rejects(pub.fire('install'), /content does not match the build/);
  assert.deepEqual(pub.log.opened, [`einmessen-${SHA}`]); assert.equal(pub.log.unregister, 0);
  assert.ok(pub.log.deleted.includes(`einmessen-${SHA}`), 'the half-filled cache is deleted on failure');
});
