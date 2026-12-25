// Live finding 2026-12-25 (worker-engine, static): the capture worklet kept ONE measurement stream, and a newer registration
// silently closed the older one. runMeasurement registers its recording and then the E-94 position watch registers its
// own stream → live, the watch would have cut the recording. Now: several concurrent measurement streams, ended by id
// (CL-1), bounded (the oldest gets an explicit 'superseded' gap, never silence). The real worklet code, fake audio globals.
import test from 'node:test';
import assert from 'node:assert/strict';

let Proc = null;
globalThis.AudioWorkletProcessor = class { constructor() { this.port = { onmessage: null, postMessage() {} }; } };
globalThis.registerProcessor = (_name, cls) => { Proc = cls; };
globalThis.currentFrame = 0;
const { MAX_MEAS_STREAMS } = await import('../../../src/engine/io/capture-worklet.js');
const { CAPTURE_CHUNK_FRAMES } = await import('../../../src/engine/io/gate-constants.js');

const fakePort = () => { const p = { msgs: [], closed: false, postMessage(m) { if (!p.closed) p.msgs.push(m); }, close() { p.closed = true; } }; return p; };
const chunks = (p) => p.msgs.filter((m) => m.type === 'chunk');
const framesOf = (p) => chunks(p).reduce((n, m) => n + m.data.length, 0);
function run(proc, from, to, input = true) {
  for (let f = from; f < to; f += 128) { globalThis.currentFrame = f; proc.process([input ? [new Float32Array(128).fill(0.01)] : []]); }
}

test('two concurrent measurement streams (a recording + its position watch) both get every frame', () => {
  const w = new Proc(), rec = fakePort(), watch = fakePort();
  w.port.onmessage({ data: { type: 'port', id: 1, port: rec, startFrame: 1280, endFrame: 1280 + 20 * 4096 } });
  w.port.onmessage({ data: { type: 'port', id: 2, port: watch, startFrame: 1280, endFrame: 1280 + 5 * 4096 } });
  run(w, 0, 1280 + 21 * 4096);
  assert.equal(rec.msgs.some((m) => m.type === 'gap'), false);
  assert.equal(framesOf(rec), 20 * 4096, 'the recording was not cut by the watch registration');
  assert.equal(framesOf(watch), 5 * 4096);
  assert.ok(rec.closed && watch.closed, 'each closed at its own end');
  assert.equal(w.meas.size, 0);
});

test("CL-1: an 'end' by id ends exactly that stream; no-input gaps reach every stream", () => {
  const w = new Proc(), a = fakePort(), b = fakePort();
  w.port.onmessage({ data: { type: 'port', id: 7, port: a, startFrame: 0, endFrame: 1e6 } });
  w.port.onmessage({ data: { type: 'port', id: 8, port: b, startFrame: 0, endFrame: 1e6 } });
  run(w, 0, 2 * CAPTURE_CHUNK_FRAMES);
  w.port.onmessage({ data: { type: 'end', id: 7 } });
  assert.ok(a.closed); assert.equal(b.closed, false, 'the other stream runs on');
  run(w, 2 * CAPTURE_CHUNK_FRAMES, 4 * CAPTURE_CHUNK_FRAMES);
  assert.ok(framesOf(b) >= 3 * CAPTURE_CHUNK_FRAMES);
  const c = fakePort();
  w.port.onmessage({ data: { type: 'port', id: 9, port: c, startFrame: 4 * CAPTURE_CHUNK_FRAMES + 256, endFrame: 1e6 } });
  run(w, 4 * CAPTURE_CHUNK_FRAMES, 4 * CAPTURE_CHUNK_FRAMES + 128, false);   // the input disconnects
  for (const p of [b, c]) { assert.equal(p.msgs.at(-1).type, 'gap'); assert.equal(p.msgs.at(-1).reason, 'no input'); assert.ok(p.closed); }
  assert.equal(w.meas.size, 0);
});

test(`bounded: a ${MAX_MEAS_STREAMS + 1}th stream supersedes the oldest with an explicit gap (never a silent cut)`, () => {
  const w = new Proc(), ports = Array.from({ length: MAX_MEAS_STREAMS + 1 }, fakePort);
  ports.forEach((p, i) => w.port.onmessage({ data: { type: 'port', id: i + 1, port: p, startFrame: 0, endFrame: 1e6 } }));
  assert.equal(w.meas.size, MAX_MEAS_STREAMS);
  assert.equal(ports[0].msgs.at(-1)?.type, 'gap'); assert.equal(ports[0].msgs.at(-1).reason, 'superseded'); assert.ok(ports[0].closed);
  run(w, 0, CAPTURE_CHUNK_FRAMES);
  for (const p of ports.slice(1)) assert.ok(framesOf(p) > 0 && !p.closed);
});
