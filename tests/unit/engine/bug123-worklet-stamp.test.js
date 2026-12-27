// BUG-123 (worker-live's chunk probe, loopback, f261833 and 8fef744): under load currentFrame lagged for a render batch —
// 1 or 3 quanta in a row carried the stamp of the quantum before them (N−128), then it was right again (N + 3·128). The
// capture worklet stamped its chunks from that, so consumers saw an overlap followed by a forward gap. On the REAL
// CaptureProcessor: the worklet stamps from its own frame clock, so every chunk carries its true frames and the
// assembler's restamp safeguard never fires; a real skip still reaches the consumers as a gap; a currentFrame that stays
// behind longer than a stale batch fails closed ('clock-mismatch').
import test from 'node:test';
import assert from 'node:assert/strict';
import { CaptureAssembler } from '../../../src/engine/io/capture-assembler.js';

let Proc = null;
globalThis.AudioWorkletProcessor ??= class { constructor() { this.port = { onmessage: null, postMessage() {} }; } };
globalThis.registerProcessor = (_n, cls) => { Proc = cls; };
globalThis.currentFrame ??= 0;
const { MAX_STALE_QUANTA } = await import('../../../src/engine/io/capture-worklet.js');

const Q = 128;
const val = (f) => Math.fround((f % 65536) * 1e-5);                    // a sample's value names its true frame
const quantum = (f) => Float32Array.from({ length: Q }, (_, i) => val(f + i));
const settle = () => new Promise((r) => setTimeout(r, 20));

/** One real CaptureProcessor, one measurement stream [start, end); stamp(trueFrame) → the currentFrame the browser reports. */
async function run({ start, end, stamp = (f) => f, from = start - 8 * Q, to = end + 8 * Q }) {
  const P = new Proc(), posted = [];
  P.port.postMessage = (m) => posted.push(m);
  const { port1, port2 } = new MessageChannel(), msgs = [];
  port1.onmessage = ({ data }) => msgs.push(data);
  P.port.onmessage({ data: { type: 'port', id: 'm', port: port2, startFrame: start, endFrame: end } });
  for (let f = from; f < to; f += Q) { globalThis.currentFrame = stamp(f); P.process([[quantum(f)]]); }
  await settle(); port1.close(); port2.close();
  return { msgs, posted, chunks: msgs.filter((m) => m.type === 'chunk') };
}
const assemble = (start, n, chunks, opts) => { const a = new CaptureAssembler(start, n, opts); for (const c of chunks) a.push(c.frame, c.data); return a; };

for (const [name, N, k] of [['f261833: 1 quantum', 1574912, 1], ['8fef744: a batch of 3 quanta', 1536640, 3]]) {
  test(`BUG-123: currentFrame lagging one quantum for ${name} → every chunk at its true frames, no restamp, a measurement completes`, async () => {
    const start = N - 12 * Q * 32, end = N + 40 * Q;                    // the stale run sits inside the window
    const stale = (f) => (f >= N && f < N + k * Q ? N - Q : f);           // worker-live: all k carry N−128
    const { chunks, posted } = await run({ start, end, stamp: stale });
    for (const c of chunks) for (let i = 0; i < c.data.length; i += 31) assert.equal(c.data[i], val(c.frame + i), `chunk ${c.frame}: sample ${i} at its true frame`);
    const m = assemble(start, end - start, chunks);                      // a measurement (strict)
    assert.ok(m.done, 'the measurement stream completes'); assert.equal(m.duplicateFrames, 0);
    const c = assemble(start, end - start, chunks, { tolerateRerun: true });   // a ladder check stream
    assert.ok(c.done); assert.equal(c.restampedFrames, 0, 'the assembler safeguard never fires'); assert.equal(c.rerunFrames, 0);
    const s = posted.filter((p) => p.type === 'stale-stamp');
    assert.deepEqual(s.map((p) => [p.frame, p.quanta]), [[N, k]], 'the stale run is reported (telemetry)');
  });
}

test('BUG-123 (AD: limit 16): a stale run of 12 quanta (longer than the first limit 8) is still placed; the longest run is reported', async () => {
  assert.equal(MAX_STALE_QUANTA, 16);
  const N = 4096 + 40 * Q, start = 4096, end = 4096 + 128 * Q;
  const lag = (f) => (f >= N && f < N + 12 * Q ? N - Q : f);
  const two = (f) => (f >= N + 40 * Q && f < N + 42 * Q ? N + 39 * Q : lag(f));   // a later, shorter run of 2
  const { msgs, chunks, posted } = await run({ start, end, stamp: two });
  assert.ok(!msgs.some((m) => m.type === 'gap'), 'no gap');
  assert.ok(assemble(start, end - start, chunks).done, 'a measurement completes');
  const s = posted.filter((p) => p.type === 'stale-stamp');
  assert.deepEqual(s.map((p) => [p.quanta, p.longest]), [[12, 12], [2, 12]], 'each run, and the longest so far');
});

test('BUG-123: quanta really skipped (currentFrame ahead) still reach the consumers as a gap — never repaired', async () => {
  const start = 4096, end = 4096 + 64 * Q, skipFrom = 4096 + 20 * Q;
  const P = new Proc(); P.port.postMessage = () => {};
  const { port1, port2 } = new MessageChannel(), msgs = [];
  port1.onmessage = ({ data }) => msgs.push(data);
  P.port.onmessage({ data: { type: 'port', id: 'm', port: port2, startFrame: start, endFrame: end } });
  for (let f = start; f < end; f += Q) { if (f >= skipFrom && f < skipFrom + 2 * Q) continue; globalThis.currentFrame = f; P.process([[quantum(f)]]); }
  await settle(); port1.close(); port2.close();
  assert.throws(() => assemble(start, end - start, msgs.filter((m) => m.type === 'chunk')), (e) => e.code === 'capture-gap' && /gap/.test(e.message));
});

test('BUG-123: currentFrame behind for longer than a stale batch → the measurement stream gets a gap (clock-mismatch), reported', async () => {
  const start = 4096, end = 4096 + 128 * Q, stuckAt = 4096 + 30 * Q;
  const stuck = (f) => (f >= stuckAt && f < stuckAt + (MAX_STALE_QUANTA + 4) * Q ? stuckAt - Q : f);
  const { msgs, posted } = await run({ start, end, stamp: stuck });
  const gap = msgs.find((m) => m.type === 'gap');
  assert.ok(gap, 'a gap, never silent'); assert.equal(gap.reason, 'clock-mismatch');
  assert.ok(posted.some((p) => p.type === 'clock-mismatch'), 'reported to the main thread');
});

test('BUG-123: a normal clock → unchanged chunks (contiguous, 4096-frame chunks, no reports)', async () => {
  const start = 8192, end = 8192 + 40960;
  const { chunks, posted } = await run({ start, end });
  assert.ok(assemble(start, end - start, chunks).done);
  assert.ok(chunks.slice(0, -1).every((c) => c.data.length >= 4096 - 127), 'no early flushes');
  assert.equal(posted.length, 0);
});
