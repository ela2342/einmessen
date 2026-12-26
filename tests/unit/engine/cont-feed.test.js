// engine-spec §14 E-107 (owner: "Why not with a 60Hz refresh rate?"): the live 'cont' layer emits ONE event per hop (no
// throttle), each with per output magDb/phase/γ²/latestDb/q10Db/delayMs/tailDb, plus loops and the loop length periodS.
// The cost per event (read() + the structured clone postMessage makes) is measured and logged, not asserted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContPlan, contLayouts } from '../../../src/engine/cont/stimulus.js';
import { LiveCore } from '../../../src/engine/live/live.js';
import { renderLayout } from '../../../src/engine/io/layout-player-core.js';
import { fftConvolve } from '../../../src/engine/io/sim-room.js';

const fs = 48000;
const ir = (d, g) => { const h = new Float64Array(d + 64); h[d] = g; return h; };

test('E-107: one event per hop, with Q10 per output (null before 2 loops), loops and periodS; cost per event logged', (t) => {
  const plan = buildContPlan({ channels: [0, 1, 2].map((out) => ({ out, levelDbfsRms: -30 })) });
  const frames = 6 * plan.L, lay = contLayouts(plan, frames), y = new Float64Array(frames);
  [ir(480, 1), ir(600, 0.8), ir(700, 1.1)].forEach((h, i) => { const v = fftConvolve(Float64Array.from(renderLayout(lay.get(i))), h); for (let j = 0; j < frames; j++) y[j] += v[j]; });
  for (let j = 0; j < frames; j++) y[j] += 1e-5 * (Math.random() - 0.5);
  const evs = [];
  const core = new LiveCore({ fs, emit: (id, e) => evs.push(e) });
  core.subscribe('c', { layer: 'cont', reference: { plan, startFrame: 0 }, averaging: 2 });
  for (let o = 0; o < frames; o += 4096) core.push(o, Float32Array.from(y.subarray(o, Math.min(frames, o + 4096))));
  const inst = core.subs.get('c').inst;
  assert.equal(evs.length, inst.accumulated, 'one event per analysed hop');
  const hops = evs.map((e) => e.hopFrame);
  for (let i = 1; i < hops.length; i++) assert.equal(hops[i] - hops[i - 1], plan.hop, 'consecutive hops, no gaps');
  const last = evs.at(-1);
  assert.equal(last.periodS, plan.L / fs); assert.ok(last.loops >= 2, `loops ${last.loops}`);
  for (const o of last.outputs) assert.ok(Number.isFinite(o.q10Db) && o.q10Db > 20, `out ${o.out} q10 ${o.q10Db}`);
  assert.ok(evs.find((e) => e.nEff < 2).outputs.every((o) => o.q10Db === null), 'Q10 null before 2 loops');
  // cost (logged): read() per event and the structured clone a worker → page postMessage makes
  const t0 = performance.now(); for (let i = 0; i < 20; i++) inst.read(); const readMs = (performance.now() - t0) / 20;
  const t1 = performance.now(); for (let i = 0; i < 20; i++) structuredClone(last); const cloneMs = (performance.now() - t1) / 20;
  const perS = fs / plan.hop;
  t.diagnostic(`per event: read ${readMs.toFixed(2)} ms, clone ${cloneMs.toFixed(3)} ms; ${perS.toFixed(1)} events/s → ${(perS * (readMs + cloneMs) / 10).toFixed(1)} % of a core`);
});

test('v1.141 E-103: behind (more audio queued) → the due hops are skipped, never queued; the next push analyses the newest window', () => {
  const plan = buildContPlan({ channels: [0, 1].map((out) => ({ out, levelDbfsRms: -30 })) });
  const frames = 5 * plan.L, lay = contLayouts(plan, frames), y = new Float64Array(frames);
  [ir(480, 1), ir(600, 0.8)].forEach((h, i) => { const v = fftConvolve(Float64Array.from(renderLayout(lay.get(i))), h); for (let j = 0; j < frames; j++) y[j] += v[j]; });
  const evs = [], core = new LiveCore({ fs, emit: (id, e) => evs.push(e) });
  core.subscribe('c', { layer: 'cont', reference: { plan, startFrame: 0 }, averaging: 2 });
  const C = 4096, chunks = []; for (let o = 0; o < frames; o += C) chunks.push([o, Float32Array.from(y.subarray(o, Math.min(frames, o + C)))]);
  const half = Math.floor(chunks.length * 0.6);
  for (let i = 0; i < half; i++) core.push(...chunks[i]);                // keeps up
  const before = evs.length;
  for (let i = half; i < chunks.length - 1; i++) core.push(...chunks[i], { behind: true });   // a backlog: stored, skipped
  assert.equal(evs.length, before, 'nothing analysed while behind');
  core.push(...chunks.at(-1));                                            // caught up: the newest windows only
  const last = evs.at(-1), inst = core.subs.get('c').inst;
  assert.ok(evs.length > before && evs.length - before <= Math.ceil(C / plan.hop), `only the newest chunk's hops (${evs.length - before})`);
  assert.ok(last.hopFrame + plan.L > frames - C - plan.hop, `the newest window (${last.hopFrame + plan.L} of ${frames})`);
  assert.ok(last.skippedHops > 0 && inst.skippedHops === last.skippedHops, `skipped ${last.skippedHops}`);
  assert.equal(last.status !== 'waiting', true);
});

test('v1.141 E-103: the live worker\'s queue tells the core it is behind (more chunks waiting)', async () => {
  const { ChunkQueue } = await import('../../../src/engine/live/chunk-queue.js');
  const seen = [], tasks = [];
  const q = new ChunkQueue({ fs, process: (d, o) => seen.push(o.behind), schedule: (f) => tasks.push(f) });
  for (let i = 0; i < 3; i++) q.push({ frame: i * 128, data: new Float32Array(128) });
  while (tasks.length) tasks.shift()();
  assert.deepEqual(seen, [true, true, false]);
});

test('E-103 lead-in (worker-ui: first event 6–8 s after start): the first event comes once the first steady window is in — ≈ fade + arrival + T_tail + L', () => {
  const plan = buildContPlan({ channels: [0, 1, 2].map((out) => ({ out, levelDbfsRms: -30 })) });
  const frames = 3 * plan.L, lay = contLayouts(plan, frames), y = new Float64Array(frames);
  [ir(480, 1), ir(600, 0.8), ir(700, 1.1)].forEach((h, i) => { const v = fftConvolve(Float64Array.from(renderLayout(lay.get(i))), h); for (let j = 0; j < frames; j++) y[j] += v[j]; });
  const evs = [], core = new LiveCore({ fs, emit: (id, e) => evs.push(e) });
  core.subscribe('c', { layer: 'cont', reference: { plan, startFrame: 0 }, averaging: 2 });
  let firstAt = null;
  for (let o = 0; o < frames && firstAt === null; o += 1024) { core.push(o, Float32Array.from(y.subarray(o, o + 1024))); if (evs.length) firstAt = (o + 1024) / fs; }
  const expect = (Math.round(0.05 * fs) + 700 + (plan.delta - Math.round(plan.tPreS * fs)) + plan.L) / fs;
  assert.ok(firstAt !== null && firstAt <= expect + 0.05, `first event after ${firstAt?.toFixed(2)} s (E-103: ≈ ${expect.toFixed(2)} s)`);
  assert.ok(firstAt >= expect - 0.05, 'not before the first steady window');
});
