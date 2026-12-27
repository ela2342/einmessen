// BUG-137 (AE: the live 'cont' delayMs read ≈ 0.375 ms above the stored tPeakS of the same take): the live windows are
// aligned to the clock of the first analysed window, so the drift accumulated before it sat in the live IR. The live delay
// is now referred to the take's own r = 0 (startFrame), the stored take's E-27 origin. Pinned at 0 and 8 ppm, and with the
// live estimator started 40 s after the playback start (the AE's condition: the reference, not a lucky early window).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContPlan, contLayouts } from '../../../src/engine/cont/stimulus.js';
import { ContEstimator } from '../../../src/engine/cont/estimator.js';
import { analyseCont, measurementPlanOfCont } from '../../../src/engine/cont/take.js';
import { renderLayout } from '../../../src/engine/io/layout-player-core.js';
import { SimRoom } from '../../../src/engine/io/sim-room.js';

const fs = 48000;
const room = (ppm) => new SimRoom({ driftPpm: ppm, clip: false, channels: { 0: { delayMs: 10 }, 1: { delayMs: 10.6, gain: 0.9 } } }, fs);

for (const [ppm, lateS] of [[0, 0], [8, 0], [8, 40]]) {
  test(`BUG-137: live delayMs = stored tPeakS within 0.005 ms (${ppm} ppm, live estimator from ${lateS} s)`, () => {
    const plan = buildContPlan({ channels: [0, 1].map((out) => ({ out, levelDbfsRms: -30 })) });
    const P0 = Math.round(0.5 * fs), N = Math.round((lateS + 25) * fs), lay = contLayouts(plan, N);
    const rec = room(ppm).render(new Map(plan.channels.map((c) => [c.out, renderLayout(lay.get(c.out))])), -P0, P0 + N, () => 1);
    const stored = analyseCont(rec, measurementPlanOfCont(plan, { tPrerollS: 0.5, timingRefOut: 0 }));
    const est = new ContEstimator({ plan, startFrame: P0, averaging: 'inf' });
    const from = P0 + Math.round(lateS * fs);
    for (let o = from; o < rec.length; o += 4096) est.push(o, Float32Array.from(rec.subarray(o, Math.min(rec.length, o + 4096))));
    est.resCache = null;
    const live = est.read().outputs;
    stored.channels.forEach((c, i) => {
      const s = (stored.dShiftSamples + c.peakIdx) / fs * 1000;
      assert.ok(Math.abs(live[i].delayMs - s) <= 0.005, `out ${i}: live ${live[i].delayMs.toFixed(4)} ms, stored ${s.toFixed(4)} ms`);
    });
  });
}
