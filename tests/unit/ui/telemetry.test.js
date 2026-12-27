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

test('TL-1/TL-5: a refused or failing probe → off for good, no retries', async () => {
  for (const opt of [{ status: 404 }, { status: 405 }, { reject: true }]) {
    const f = fakes(opt);
    const p = createTelemetryPoster({ location: LOC, fetch: f.fetch, setTimeout: f.setTimeout });
    await tick();
    p.push({ v: 1 }); await f.run();
    assert.equal(f.calls.length, 1, JSON.stringify(opt)); assert.equal(p.state(), 'off');
  }
});

test('BUG-133: after the probe, a failed POST keeps its batch and retries it after 2 s, doubling to 60 s; the status follows', async () => {
  for (const fail of [() => Promise.resolve({ ok: false, status: 507 }), () => Promise.reject(new Error('net'))]) {
    const bodies = [], delays = [], timers = [], status = [];
    let failing = true;
    const fetch = (u, i) => { bodies.push(JSON.parse(i.body).records); return bodies.length === 1 || !failing ? Promise.resolve({ ok: true, status: 204 }) : fail(); };
    const setTimeout = (fn, ms) => { timers.push(fn); delays.push(ms); return timers.length; };
    const step = async () => { timers.shift()(); await tick(); };
    const p = createTelemetryPoster({ location: LOC, fetch, setTimeout, clearTimeout: () => {}, onStatus: (x) => status.push(x) });
    await tick();
    const r1 = { v: 1, seq: 1 }, r2 = { v: 1, seq: 2 }, r3 = { v: 1, seq: 3 };
    p.push(r1); p.push(r2);
    await step();                                     // the first batch fails
    assert.equal(p.state(), 'on'); assert.equal(p.failing(), true); assert.deepEqual(status, [true]);
    p.push(r3);                                       // queued behind the kept batch, no extra timer
    assert.equal(timers.length, 1);
    for (let k = 0; k < 7; k++) await step();         // keeps failing
    assert.deepEqual(delays, [1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000]);
    assert.deepEqual(bodies[1], [r1, r2]);
    for (const b of bodies.slice(2)) assert.deepEqual(b, [r1, r2, r3], 'the kept batch first, in order');
    failing = false;
    await step();                                     // the retry succeeds: everything sent once, the item goes away
    assert.deepEqual(bodies.at(-1), [r1, r2, r3]);
    assert.equal(p.failing(), false); assert.deepEqual(status, [true, false]);
    p.push({ v: 1, seq: 4 });
    assert.equal(delays.at(-1), 1000, 'back to the normal batch timer');
  }
});

test('BUG-133: the queue cap still applies while retrying (oldest dropped); close() clears the status', async () => {
  const timers = [], status = [], bodies = [];
  const fetch = (u, i) => { bodies.push(JSON.parse(i.body).records); return Promise.resolve(bodies.length === 1 ? { ok: true } : { ok: false, status: 507 }); };
  const p = createTelemetryPoster({ location: LOC, fetch, setTimeout: (fn) => { timers.push(fn); return 1; }, clearTimeout: () => {}, onStatus: (x) => status.push(x) });
  await tick();
  p.push({ v: 1, seq: 0 }); timers.shift()(); await tick();
  assert.equal(p.failing(), true);
  for (let i = 1; i <= 2100; i++) p.push({ v: 1, seq: i });
  timers.shift()(); await tick();
  const sent = bodies.at(-1).map((r) => r.seq);
  assert.equal(sent.length, 2000); assert.equal(sent[0], 101); assert.equal(sent.at(-1), 2100);
  p.close();
  assert.equal(p.state(), 'off'); assert.deepEqual(status, [true, false]);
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

test('BUG-099: the input settings and SPL state are posted at the start and again on every change (flat, stable fields)', async () => {
  const { createTelemetryService, inputRecord } = await import('../../../src/ui/services/telemetry.js');
  const { createStore } = await import('../../../src/ui/state/store.js');
  const pushed = [];
  const poster = { push: (r) => pushed.push(r), state: () => 'on', close() {} };
  const audio = { adapter: null, onStop: () => {} };
  // neutral fixture, no real device values
  const info = { inputLabel: 'Test mic', micChannel: 1, rawInputOk: true, inputSettings: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2, sampleRate: 48000 } };
  const store = createStore({ audio: { openInfo: null }, ui: {} });
  let slmCb = null;
  createTelemetryService({ audio, poster, store, onSlm: (fn) => { slmCb = fn; return () => {}; } });
  const inputs = () => pushed.filter((r) => r.ui && r.ui.input).map((r) => r.ui.input);
  assert.deepEqual(inputs(), [inputRecord(null, null)], 'at the start: closed, every field present');
  assert.deepEqual(Object.keys(inputs()[0]), ['open', 'label', 'micChannel', 'rawInputOk', 'echoCancellation', 'noiseSuppression', 'autoGainControl', 'channelCount', 'inputSampleRate', 'splStatus', 'splWarnings']);
  store.set((s) => ({ ...s, audio: { ...s.audio, openInfo: info } }));
  assert.deepEqual(inputs()[1], { open: true, label: 'Test mic', micChannel: 1, rawInputOk: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2, inputSampleRate: 48000, splStatus: null, splWarnings: [] });
  slmCb({ splStatus: 'uncalibrated', splWarnings: ['mic-gain-unknown'], levelDbfs: -60 });
  slmCb({ splStatus: 'uncalibrated', splWarnings: ['mic-gain-unknown'], levelDbfs: -59 });   // same state: not repeated
  assert.equal(inputs().length, 3);
  assert.deepEqual([inputs()[2].splStatus, inputs()[2].splWarnings], ['uncalibrated', ['mic-gain-unknown']]);
  store.set((s) => ({ ...s, ui: { x: 1 } }));   // unrelated change: nothing
  assert.equal(inputs().length, 3);
  store.set((s) => ({ ...s, audio: { ...s.audio, openInfo: { ...info, inputSettings: { ...info.inputSettings, autoGainControl: true }, rawInputOk: false } } }));
  assert.deepEqual([inputs().length, inputs()[3].autoGainControl, inputs()[3].rawInputOk], [4, true, false]);
  store.set((s) => ({ ...s, audio: { ...s.audio, openInfo: null } }));
  assert.equal(inputs()[4].open, false);
  // an endpoint that is off gets nothing; a throwing poster never reaches the caller
  const off = []; createTelemetryService({ audio, poster: { push: (r) => off.push(r), state: () => 'off', close() {} }, store });
  assert.deepEqual(off, []);
  assert.doesNotThrow(() => createTelemetryService({ audio, poster: { push() { throw new Error('x'); }, state: () => 'on', close() {} }, store }));
});

test('AD (set3): a batch refused for its content (400, 413, other 4xx) is dropped and counted, never retried in front of later records; 429 retries', async () => {
  for (const status of [400, 413, 404]) {
    const bodies = [], timers = [];
    const fetch = (u, i) => { bodies.push(JSON.parse(i.body).records); return Promise.resolve(bodies.length === 1 ? { ok: true, status: 204 } : bodies.length === 2 ? { ok: false, status } : { ok: true, status: 204 }); };
    const p = createTelemetryPoster({ location: LOC, fetch, setTimeout: (fn, ms) => { timers.push([fn, ms]); return timers.length; }, clearTimeout: () => {} });
    await tick();
    p.push({ v: 1, seq: 1 }); timers.shift()[0](); await tick();
    assert.equal(p.failing(), false, `${status}: not a retry state`); assert.equal(p.dropped(), 1);
    p.push({ v: 1, seq: 2 });
    const [fn, ms] = timers.shift(); assert.equal(ms, 1000, 'the next batch on the normal timer'); fn(); await tick();
    assert.deepEqual(bodies.at(-1), [{ v: 1, seq: 2 }], `${status}: the refused batch is not sent again`);
  }
  const timers = [];
  let n = 0;
  const p = createTelemetryPoster({ location: LOC, fetch: () => Promise.resolve(++n === 1 ? { ok: true } : { ok: false, status: 429 }), setTimeout: (fn, ms) => { timers.push([fn, ms]); return 1; }, clearTimeout: () => {} });
  await tick();
  p.push({ v: 1 }); timers.shift()[0](); await tick();
  assert.equal(p.failing(), true); assert.equal(timers[0][1], 2000, '429: retried after 2 s'); assert.equal(p.dropped(), 0);
});

test('worker-live (telemetry_summary): the page info passes agent (boolean only) and audioMode (live | sim | loopback only)', async () => {
  const { pageAudioMode } = await import('../../../src/ui/services/telemetry.js');
  const sent = async (pageObj) => {
    const f = fakes();
    createTelemetryPoster({ location: LOC, fetch: f.fetch, setTimeout: f.setTimeout, page: () => pageObj });
    await tick();
    return f.calls[0].body.page;
  };
  assert.deepEqual(await sent({ appVersion: '1', sessionId: 's', agent: true, audioMode: 'loopback' }), { appVersion: '1', sessionId: 's', agent: true, audioMode: 'loopback' });
  assert.deepEqual(await sent({ appVersion: '1', sessionId: 's', agent: false, audioMode: 'live' }), { appVersion: '1', sessionId: 's', agent: false, audioMode: 'live' }, 'false is sent, never dropped');
  assert.deepEqual(await sent({ appVersion: '1', sessionId: 's', audioMode: 'sim' }), { appVersion: '1', sessionId: 's', audioMode: 'sim' }, 'a missing agent stays absent');
  for (const bad of [{ agent: 'true', audioMode: 'webaudio' }, { agent: 1, audioMode: null }, { agent: null, audioMode: 'LIVE' }, { extra: 'x', device: 'y' }])
    assert.deepEqual(await sent({ appVersion: '1', sessionId: 's', ...bad }), { appVersion: '1', sessionId: 's' }, JSON.stringify(bad));
  assert.equal(pageAudioMode({ adapterKind: 'webaudio', loopback: { room: 'r' } }), 'loopback');
  assert.equal(pageAudioMode({ adapterKind: 'webaudio', loopback: null }), 'live');
  assert.equal(pageAudioMode({ adapterKind: 'sim' }), 'sim');
  for (const k of ['mock', 'off', 'engine-error', undefined]) assert.equal(pageAudioMode({ adapterKind: k }), null, String(k));
  // app.js always sends agent as a boolean, from the same ?agent=1 flag as the engine
  const { readFileSync } = await import('node:fs');
  const app = readFileSync(new URL('../../../src/ui/app.js', import.meta.url), 'utf8');
  assert.match(app, /agent: store\.get\(\)\.ui\.agentSession === true/);
  assert.match(app, /if \(q\.get\('agent'\) === '1'\) setUi\(\{ agentSession: true \}\);/);
});
