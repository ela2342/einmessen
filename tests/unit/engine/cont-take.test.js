// engine-spec §14 E-104/E-105 + architecture §3.3a: a stored continuous take is an ordinary Measurement (plan.method
// 'cont'). Claims: the engine client's analyse() dispatches on the method; the take validates (P ≥ 2 and P = 1);
// σ² from the period-to-period variation; the timing axis as E-102 (t0S = D_shift/fs, tPeakS = the arrival); drift is
// resampled out; Hadamard keys in a 'cont' plan are field-invalid; the Hadamard path is untouched (its tests).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContPlan, contLayouts } from '../../../src/engine/cont/stimulus.js';
import { measurementPlanOfCont } from '../../../src/engine/cont/take.js';
import { renderLayout } from '../../../src/engine/io/layout-player-core.js';
import { fftConvolve, coloredNoise } from '../../../src/engine/io/sim-room.js';
import { resampleDrift } from '../../../src/engine/dsp/resample.js';
import { mulberry32 } from '../../../src/engine/dsp/prng.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { validateMeasurement } from '../../../src/contracts/measurement.js';

const fs = 48000, F = Math.round(0.05 * fs);
function roomIr(delayMs, rtS, gain, seed) {
  const d = Math.round(delayMs / 1000 * fs), n = d + Math.round(1.5 * rtS * fs), h = new Float64Array(n), r = mulberry32(seed), k = Math.log(1000) / (rtS * fs);
  h[d] = gain; for (let i = d + 48; i < n; i++) h[i] += 0.05 * gain * (r() - 0.5) * Math.exp(-k * (i - d));
  return h;
}
/** A recording as the adapter makes it: pre-roll, then the take (faded in/out at T_fade), the room, optional noise and drift. */
function takeRecording(plan, irs, takeFrames, { tPrerollS = 0.5, noiseRms = 0, ppm = 0 } = {}) {
  const P0 = Math.round(tPrerollS * fs), lay = contLayouts(plan, takeFrames), y = new Float64Array(P0 + takeFrames + Math.round(0.2 * fs));
  for (const c of plan.channels) {
    const x = Float64Array.from(renderLayout(lay.get(c.out)));
    for (let i = 0; i < F; i++) { x[i] *= i / F; x[takeFrames - 1 - i] *= i / F; }
    const v = fftConvolve(x, irs[c.slot]);
    for (let i = 0; i < v.length && P0 + i < y.length; i++) y[P0 + i] += v[i];
  }
  if (noiseRms) { const nz = coloredNoise(y.length, noiseRms, 'pink', 11); for (let i = 0; i < y.length; i++) y[i] += nz[i]; }
  return Float32Array.from(ppm ? resampleDrift(y, ppm * 1e-6, P0) : y);
}
const chans3 = [{ out: 0, levelDbfsRms: -30 }, { out: 1, levelDbfsRms: -32 }, { out: 2, levelDbfsRms: -30, kind: 'sub', stimulusHpHz: null }];

test('§3.3a: a continuous take (P ≥ 2) analyses into a valid Measurement — slots, σ² from the periods, timing, drift', async () => {
  const plan = buildContPlan({ channels: chans3 }), irs = [roomIr(10, 0.4, 1, 1), roomIr(12.5, 0.4, 0.8, 2), roomIr(14, 0.4, 1.2, 3)];
  const mp = measurementPlanOfCont(plan, { roles: { 0: 'L', 1: 'R', 2: 'Sub' }, timingRefOut: 0 });
  const rec = takeRecording(plan, irs, 6 * plan.L, { noiseRms: 1e-4, ppm: 10 });
  const m = await createEngineClient({ mode: 'inline' }).analyse(rec, mp);
  const v = validateMeasurement(m); assert.ok(v.ok, v.errors.join('\n'));
  assert.equal(m.status, 'ok'); assert.equal(m.plan.method, 'cont'); assert.equal(m.analysis.verification, 'verified');
  const P = m.analysis.cont.periods, Ns = 65536;
  assert.ok(P >= 3, `periods ${P}`);
  // the Hadamard path's convention: driftPpm = the ε the recording is resampled by; a mic read 10 ppm fast (y(j·(1+10e-6))) → −10
  assert.ok(Math.abs(m.analysis.driftPpm + 10) < 0.5, `drift ${m.analysis.driftPpm}`);
  m.channels.forEach((c, i) => {
    assert.equal(c.ir.length, Ns); assert.equal(c.blocks, P); assert.equal(c.noiseSource, 'periods'); assert.equal(c.row, null); assert.equal(c.slot, i);
    assert.equal(c.sigma2Raw.length, Ns / 2 + 1); assert.equal(c.lagPerBlockSamples.length, P);
    assert.equal(c.t0S, m.analysis.dShiftSamples / fs, 't0S = D_shift/fs for every output');
    assert.ok(Math.abs(c.tPeakS * 1000 - [10, 12.5, 14][i]) < 0.05, `out ${i} tPeakS ${c.tPeakS}`);
    assert.ok(c.quality && Number.isFinite(c.quality.q10Db) && c.quality.q10Db > 20, `out ${i} q10 ${c.quality?.q10Db}`);
  });
  assert.equal(m.timeRefS, m.channels[0].tPeakS);
});

test('§3.3a: P = 1 (one steady period) → valid, status ok, no noise figure yet (sigma2Raw / quality / noiseSource null)', async () => {
  const plan = buildContPlan({ channels: [{ out: 0, levelDbfsRms: -30 }, { out: 1, levelDbfsRms: -30 }] });
  const mp = measurementPlanOfCont(plan, { timingRefOut: 0 });
  const take = 2 * plan.L + Math.round(0.6 * fs);                       // one steady period after the first valid window
  const m = await createEngineClient({ mode: 'inline' }).analyse(takeRecording(plan, [roomIr(10, 0.3, 1, 4), roomIr(12, 0.3, 1, 5)], take), mp);
  const v = validateMeasurement(m); assert.ok(v.ok, v.errors.join('\n'));
  assert.equal(m.analysis.cont.periods, 1);
  for (const c of m.channels) { assert.equal(c.sigma2Raw, null); assert.equal(c.quality, null); assert.equal(c.noiseSource, null); assert.equal(c.blocks, 1); }
});

test('§3.3a: Hadamard keys in a \'cont\' plan are field-invalid; a wrong L or Δ is invalid; the method defaults to hadamard', async () => {
  const plan = buildContPlan({ channels: [{ out: 0, levelDbfsRms: -30 }, { out: 1, levelDbfsRms: -30 }] });
  const mp = measurementPlanOfCont(plan, { timingRefOut: 0 });
  const m = await createEngineClient({ mode: 'inline' }).analyse(takeRecording(plan, [roomIr(10, 0.3, 1, 6), roomIr(12, 0.3, 1, 7)], 4 * plan.L), mp);
  assert.ok(validateMeasurement(m).ok);
  for (const [k, val] of [['blocks', 3], ['hadamardOrder', 4], ['periodsPerSegment', 2], ['tPostrollS', 1]]) {
    const bad = { ...m, plan: { ...m.plan, [k]: val } };
    assert.equal(validateMeasurement(bad).ok, false, k);
  }
  assert.equal(validateMeasurement({ ...m, plan: { ...m.plan, channels: m.plan.channels.map((c) => ({ ...c, row: 1 })) } }).ok, false, 'channels[].row');
  assert.equal(validateMeasurement({ ...m, plan: { ...m.plan, periodSamples: 65536 } }).ok, false, 'L per E-101');
  assert.equal(validateMeasurement({ ...m, plan: { ...m.plan, slotSamples: 1000 } }).ok, false, 'Δ = floor(L/C)');
  const { planMethod } = await import('../../../src/contracts/measurement.js');
  assert.equal(planMethod({}), 'hadamard'); assert.equal(planMethod(m.plan), 'cont');
});
