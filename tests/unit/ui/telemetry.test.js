// D-059 / AD §64 TL-1…TL-5: the telemetry poster (UI side). No network: fetch and timers are fakes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTelemetryPoster, telemetryOriginOk, TELEMETRY_PATH, TELEMETRY_MAX_BYTES } from '../../../src/ui/services/telemetry.js';

const LOC = { protocol: 'http:', hostname: 'localhost', origin: 'http://localhost:8765' };
function fakes({ status = 204, reject = false } = {}) {
  const calls = [], timers = [];
  const fetch = (url, init) => { calls.push({ url, init, body: JSON.parse(init.body) }); return reject ? Promise.reject(new Error('net')) : Promise.resolve({ ok: status >= 200 && status < 300, status }); };
  const setTimeout = (fn) => { timers.push(fn); return timers.length; };
  const run = async () => { while (timers.length) { timers.shift()(); await new Promise((r) => setImmediate(r)); } };
  return { calls, fetch, setTimeout, clearTimeout: () => {}, run };
}
const tick = () => new Promise((r) => setImmediate(r));

test('TL-2: only http on localhost / 127.0.0.1; one fixed relative target, no credentials, no redirects', async () => {
  assert.equal(telemetryOriginOk(LOC), true);
  assert.equal(telemetryOriginOk({ protocol: 'http:', hostname: '127.0.0.1' }), true);
  for (const l of [{ protocol: 'https:', hostname: 'localhost' }, { protocol: 'http:', hostname: 'example.com' }, { protocol: 'http:', hostname: '192.168.1.2' }, { protocol: 'file:', hostname: '' }, null])
    assert.equal(telemetryOriginOk(l), false, JSON.stringify(l));
  const f = fakes();
  const p = createTelemetryPoster({ location: { protocol: 'http:', hostname: 'evil.example' }, fetch: f.fetch, setTimeout: f.setTimeout });
  p.push({ v: 1 }); await f.run();
  assert.equal(f.calls.length, 0); assert.equal(p.state(), 'off');
  const q = createTelemetryPoster({ location: LOC, fetch: f.fetch, setTimeout: f.setTimeout, page: () => ({ appVersion: '0.9', sessionId: 's1' }), now: () => 5 });
  await tick();
  assert.equal(f.calls.length, 1);
  const c = f.calls[0];
  assert.equal(c.url, TELEMETRY_PATH); assert.equal(c.url, '/telemetry');
  assert.deepEqual([c.init.method, c.init.credentials, c.init.redirect, c.init.mode, c.init.headers['Content-Type']], ['POST', 'omit', 'error', 'same-origin', 'application/json']);
  assert.deepEqual(c.body, { v: 1, page: { appVersion: '0.9', sessionId: 's1' }, sentAt: 5, records: [] }, 'the probe is an empty batch');
  assert.equal(q.state(), 'on');
});

test('batches of about 1 s; records sent untouched in the agreed envelope', async () => {
  const f = fakes();
  const p = createTelemetryPoster({ location: LOC, fetch: f.fetch, setTimeout: f.setTimeout });
  await tick();
  const r1 = { v: 1, seq: 1, mic: { rmsDbfs: -60 } }, r2 = { v: 1, seq: 2, mic: { rmsDbfs: null } };
  p.push(r1); p.push(r2);
  assert.equal(f.calls.length, 1, 'nothing sent before the batch timer');
  await f.run();
  assert.equal(f.calls.length, 2);
  assert.deepEqual(f.calls[1].body.records, [r1, r2]);
});

test('TL-1/TL-5: probe refused or failing → off for good, no retries; a later failure stops it too', async () => {
  for (const opt of [{ status: 404 }, { status: 405 }, { reject: true }]) {
    const f = fakes(opt);
    const p = createTelemetryPoster({ location: LOC, fetch: f.fetch, setTimeout: f.setTimeout });
    await tick();
    p.push({ v: 1 }); await f.run();
    assert.equal(f.calls.length, 1, JSON.stringify(opt)); assert.equal(p.state(), 'off');
  }
  let n = 0;
  const f = fakes();
  const fetch = (u, i) => { n++; return n === 1 ? f.fetch(u, i) : Promise.resolve({ ok: false, status: 507 }); };
  const p = createTelemetryPoster({ location: LOC, fetch, setTimeout: f.setTimeout });
  await tick();
  p.push({ v: 1 }); await f.run();
  assert.equal(p.state(), 'off');
  p.push({ v: 1 }); await f.run();
  assert.equal(n, 2, 'no retry after 507');
});

test('TL-1: a throwing fetch, page() or unserialisable record never reaches the caller', async () => {
  const p = createTelemetryPoster({ location: LOC, fetch: () => { throw new Error('boom'); }, page: () => { throw new Error('x'); } });
  await tick();
  assert.equal(p.state(), 'off');
  const f = fakes();
  const q = createTelemetryPoster({ location: LOC, fetch: f.fetch, setTimeout: f.setTimeout });
  await tick();
  const cyc = {}; cyc.self = cyc;
  assert.doesNotThrow(() => { q.push(cyc); q.push(null); q.push('x'); q.push({ ok: 1 }); });
  await f.run();
  assert.deepEqual(f.calls[1].body.records, [{ ok: 1 }]);
});

test('size limits: chunks stay under the POST limit; an oversized record is dropped', async () => {
  const f = fakes();
  const p = createTelemetryPoster({ location: LOC, fetch: f.fetch, setTimeout: f.setTimeout });
  await tick();
  const big = { pad: 'x'.repeat(50 * 1024) };
  for (let i = 0; i < 10; i++) p.push({ ...big, i });
  p.push({ pad: 'y'.repeat(TELEMETRY_MAX_BYTES + 10) });
  await f.run();
  const posts = f.calls.slice(1);
  assert.ok(posts.length >= 3);
  for (const c of posts) assert.ok(c.init.body.length <= 256 * 1024, String(c.init.body.length));
  assert.equal(posts.reduce((n, c) => n + c.body.records.length, 0), 10);
});

test('close() stops it; nothing is sent afterwards', async () => {
  const f = fakes();
  const p = createTelemetryPoster({ location: LOC, fetch: f.fetch, setTimeout: f.setTimeout });
  await tick();
  p.push({ v: 1 }); p.close(); await f.run();
  assert.equal(f.calls.length, 1); assert.equal(p.state(), 'off');
});

test('AD TL-2 (static): the poster has one fetch call, to TELEMETRY_PATH, and no absolute URL; the engine never imports it', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const src = readFileSync(new URL('../../../src/ui/services/telemetry.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.equal((src.match(/fetchFn\(/g) || []).length, 1);
  assert.match(src, /fetchFn\(TELEMETRY_PATH,/);
  assert.doesNotMatch(src, /https?:\/\/|wss?:\/\//);
  assert.doesNotMatch(src, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/);
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
  const engDir = new URL('../../../src/engine', import.meta.url).pathname;
  assert.deepEqual(walk(engDir).filter((f) => f.endsWith('.js') && /ui\/services\/telemetry/.test(readFileSync(f, 'utf8'))), []);
});

test('service: engine records go to the poster untouched; UI stops are added; endpoint off → the engine source closes', async () => {
  const { createTelemetryService } = await import('../../../src/ui/services/telemetry.js');
  const pushed = [], stops = new Set();
  let state = 'on', sub = null, closed = 0, created = [];
  const poster = { push: (r) => pushed.push(r), state: () => state, close: () => { state = 'off'; } };
  const raw = {};
  const engine = { createTelemetry: (o) => { created.push(o); return { subscribe: (cb) => { sub = cb; return () => { sub = null; }; }, close: () => { closed++; } }; } };
  const audio = { adapter: { raw, engine }, onStop: (fn) => { stops.add(fn); return () => stops.delete(fn); } };
  const svc = createTelemetryService({ audio, poster });
  svc.attach(null);
  assert.equal(created.length, 1); assert.equal(created[0].adapter, raw); assert.equal(created[0].live, null);
  svc.attach(null); assert.equal(created.length, 1, 'same adapter + live: no second source');
  const live = {}; svc.attach(live); assert.equal(created.length, 2); assert.equal(created[1].live, live); assert.equal(closed, 1);
  const rec = { v: 1, seq: 1 }; sub(rec);
  assert.equal(pushed[0], rec, 'the same object, untouched');
  for (const fn of stops) fn('button', true);
  assert.deepEqual({ ...pushed[1], t: 0 }, { v: 1, t: 0, ui: { stop: 'button', had: true } });
  state = 'off'; sub({ v: 1, seq: 2 });
  assert.equal(pushed.length, 2); assert.equal(closed, 2, 'source closed once the endpoint is gone');
  // a throwing engine never reaches the caller
  const bad = createTelemetryService({ audio: { adapter: { raw, engine: { createTelemetry: () => { throw new Error('x'); } } }, onStop: () => {} }, poster: { push() {}, state: () => 'on', close() {} } });
  assert.doesNotThrow(() => bad.attach(null));
});
