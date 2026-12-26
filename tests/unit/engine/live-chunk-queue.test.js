// Live-analysis worker (team-lead; worker-ui's finding at sim 20×: the worker, busy 99 % of wall time, never processed new
// subscription messages): the port handlers only enqueue, ONE chunk is processed per task, so a control message is handled
// within one chunk time under any backlog; a display backlog beyond LIVE_BACKLOG_MAX_S is dropped oldest-first and counted;
// during a room-noise capture nothing is dropped (the capture stays contiguous; no new refusal for the owner).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ChunkQueue, LIVE_BACKLOG_MAX_S } from '../../../src/engine/live/chunk-queue.js';
import { LiveCore } from '../../../src/engine/live/live.js';

const fs = 48000, N = 4096;
const chunk = (k) => ({ type: 'chunk', frame: k * N, data: new Float32Array(N).fill(0.01) });
/** A deterministic task queue standing in for the worker's event loop (FIFO; every task runs to completion). */
function loop() { const tasks = []; return { tasks, post: (f) => tasks.push(f), run(max = Infinity) { let n = 0; while (tasks.length && n++ < max) tasks.shift()(); } }; }

test('a control message queued behind 50 chunk messages is handled after at most ONE processed chunk', () => {
  const el = loop(), done = [];
  let controlAt = null;
  const q = new ChunkQueue({ fs, process: (c) => done.push(c.frame), schedule: el.post, maxBacklogS: 1000 });
  for (let k = 0; k < 50; k++) el.post(() => q.push(chunk(k)));           // the port's chunk messages (now cheap)
  el.post(() => { controlAt = done.length; });                            // e.g. { op: 'subscribe' } on self.onmessage
  el.run();
  assert.ok(controlAt !== null && controlAt <= 1, `processed before the control message: ${controlAt}`);
  assert.equal(done.length, 50, 'every chunk is still processed afterwards, in order');
  assert.deepEqual(done, [...done].sort((a, b) => a - b));
});

test('a display backlog beyond the bound drops the OLDEST chunks and counts them; the newest audio wins', () => {
  const el = loop(), core = new LiveCore({ fs, emit: () => {} });
  let dropped = 0;
  const q = new ChunkQueue({ fs, process: (c) => core.push(c.frame, c.data), schedule: el.post, onDrop: (n) => { dropped += n; } });
  q.push(chunk(0)); el.run();                                             // the core has seen frame 0
  for (let k = 1; k < 100; k++) q.push(chunk(k));                         // ≈ 8.4 s queued without a pump (the worker is behind)
  assert.ok(q.frames <= LIVE_BACKLOG_MAX_S * fs + N, `bounded: ${q.frames}`);
  assert.ok(dropped > 0 && dropped === q.droppedFrames, `counted: ${dropped}`);
  el.run();
  assert.equal(core.nextFrame, 100 * N, 'the newest audio reached the core (the gap is a frame jump, counted by the core, never filled)');
  assert.equal(q.q.length, 0);
});

test('during a room-noise capture nothing is dropped (contiguous); after it, the backlog is trimmed again', async () => {
  const el = loop(), core = new LiveCore({ fs, emit: () => {} });
  const q = new ChunkQueue({ fs, process: (c) => core.push(c.frame, c.data), hold: () => !!core.ambientJobs?.size, schedule: el.post });
  const amb = core.captureAmbient(3);
  for (let k = 0; k < 60; k++) q.push(chunk(k));                          // ≈ 5 s queued during the capture: above the bound
  assert.equal(q.droppedFrames, 0, 'no drop while the capture runs');
  el.run();
  const r = await amb;
  assert.ok(r && !r.cancelled, 'the capture completed');
  assert.equal(core.dropped, 0, 'contiguous: no gap reached the core');
  for (let k = 60; k < 160; k++) q.push(chunk(k));                        // no capture now: bounded again
  assert.ok(q.droppedFrames > 0);
});
