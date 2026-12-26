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
