// E-104 (the AE, 2026-12-27): a stored continuous take with a repaired clock slip. Before: every period was averaged in,
// the one holding the slip too, and pass 2 resampled with one linear ε, so the periods before and after the slip sat at
// different delays. Now: the periods overlapping the slip are dropped, and the drift is resampled piecewise with the
// measured step (a whole sample), the take's r = 0 segment the reference. Pinned against the same take without the slip:
// fewer periods (1–2), the same arrival times (tPeakS within 0.01 ms, the AE's check of the reference segment), the same
// response; the note 'clock-slip-repaired' stays. Neutral sim rooms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContPlan, contLayouts } from '../../../src/engine/cont/stimulus.js';
import { measurementPlanOfCont, takeLagModel } from '../../../src/engine/cont/take.js';
import { renderLayout } from '../../../src/engine/io/layout-player-core.js';
import { SimRoom, ROOMS } from '../../../src/engine/io/sim-room.js';
import { createEngineCore } from '../../../src/engine/rpc-core.js';

const fs = 48000;
async function take(roomCfg, seconds = 30, { quiet = false } = {}) {
  const cp = buildContPlan({ channels: [{ out: 0, kind: 'main', levelDbfsRms: -35 }, { out: 1, kind: 'main', levelDbfsRms: -35 }, { out: 2, kind: 'sub', levelDbfsRms: -35 }] });
  const plan = measurementPlanOfCont(cp, { roles: { 0: 'L', 1: 'R', 2: 'Sub' }, timingRefOut: 0, tPrerollS: 0.5 });
  const P0 = Math.round(0.5 * fs), N = Math.round(seconds * fs), F = Math.round(0.05 * fs);
  const lay = contLayouts(cp, N), prog = new Map([...lay].map(([o, l]) => [o, renderLayout(l)]));
  const fadeAt = (i) => (i < F ? i / F : i >= N - F ? (N - 1 - i) / F : 1);
  const rec = new SimRoom(quiet ? roomCfg : { ...roomCfg, noise: { rmsDbfs: -90, color: 'pink', seed: 5 } }).render(prog, -P0, P0 + N + Math.round(0.2 * fs), fadeAt);
  const m = await createEngineCore().ops.analyse(1, { recording: Float32Array.from(rec), plan, meta: { source: 'sim' } }, () => {});
  return m;
}
const magDb = (ir, k) => { let re = 0, im = 0; for (let i = 0; i < ir.length; i++) { const w = -2 * Math.PI * k * i / ir.length; re += ir[i] * Math.cos(w); im += ir[i] * Math.sin(w); } return 10 * Math.log10(re * re + im * im + 1e-300); };

test('E-104: a take with a repaired slip drops the slip periods and resamples with the step — the same arrivals and response as without the slip', { timeout: 300000 }, async () => {
  const clean = { ...ROOMS.slip, insertions: [] };
  const a = await take(clean), b = await take(ROOMS.slip);
  assert.equal(a.status, 'ok', JSON.stringify(a.analysis?.errors)); assert.equal(b.status, 'ok', JSON.stringify(b.analysis?.errors));
  assert.equal(a.analysis.cont.slipsRepaired, 0);
  assert.equal(b.analysis.cont.slipsRepaired, 1, `the one slip found and repaired (${b.analysis.cont.slipsRepaired})`);
  assert.ok(b.analysis.warnings.includes('clock-slip-repaired'), 'the note stays');
  const Pa = a.analysis.cont.periods, Pb = b.analysis.cont.periods, dropped = b.analysis.cont.slipPeriodsDropped;
  assert.ok(dropped >= 1 && dropped <= 2, `1–2 periods dropped for the slip (${dropped})`);
  assert.ok(Pb >= Pa - dropped && Pb < Pa, `fewer periods with the slip: ${Pb} vs ${Pa}`);
  assert.deepEqual(b.analysis.cont.slipStepsSamples, b.analysis.cont.slipStepsSamples.map(() => -1), `the −1-sample insertion measured as a whole-sample step (${b.analysis.cont.slipStepsSamples})`);
  for (const ca of a.channels) {
    const cb = b.channels.find((c) => c.out === ca.out);
    assert.ok(Math.abs(cb.tPeakS - ca.tPeakS) <= 1e-5, `out ${ca.out}: tPeakS ${cb.tPeakS} vs ${ca.tPeakS} (≤ 0.01 ms)`);
    // the response: |H| at a few bins in the output's band within 0.5 dB of the slip-free take (smeared before: phase ramp)
    const Ns = ca.ir.length, bins = (ca.kind === 'sub' ? [40, 60, 90] : [500, 2000, 8000]).map((f) => Math.round(f * Ns / fs));
    for (const k of bins) assert.ok(Math.abs(magDb(cb.ir, k) - magDb(ca.ir, k)) <= 0.5, `out ${ca.out} @ ${(k * fs / Ns).toFixed(0)} Hz: ${(magDb(cb.ir, k) - magDb(ca.ir, k)).toFixed(2)} dB`);
  }
});

test('E-104: the lag model — one ε over every segment (each segment\'s lags only consistent within it), the slips as bounds; no slip → the plain fit', () => {
  // two segments with different arbitrary offsets (the estimator rebuilds its lag reference after a repair): the common slope
  const lag = (tc) => 2 + 3e-6 * tc + (tc >= 500000 ? 7.3 : 0);
  const lagLog = []; for (let tc = 100000; tc < 1000000; tc += 4096) lagLog.push({ tc, lag: lag(tc), used: true, rho: 1 });
  const m = takeLagModel({ slips: [500000], slipSteps: [-0.5], lagLog, model: { a: 0, b: 0 } }, { L: 65536, hop: 4096 });
  assert.ok(Math.abs(m.b - 3e-6) < 1e-12, `the common slope ${m.b}`);
  assert.deepEqual(m.bounds, [500000]); assert.equal(m.offsets.length, 2, 'one offset per segment (measured from the data, slipOffsets)');
  const m0 = takeLagModel({ slips: [], slipSteps: [], lagLog, model: { a: 0, b: 0 } });
  assert.deepEqual(m0.bounds, []); assert.deepEqual(m0.offsets, [0]);
});

test('E-104 (the AD): two slips about one period apart (the lag track places the second wrongly: it needs 10 fresh lags after a repair) — the scan finds both, a whole sample each, and the arrivals are as without the slips', { timeout: 300000 }, async () => {
  const clean = await take({ ...ROOMS.slip, insertions: [] });
  const two = await take({ ...ROOMS.slip, insertions: [{ atS: 15, samples: -1 }, { atS: 18, samples: -1 }] });
  assert.equal(two.status, 'ok', JSON.stringify(two.analysis?.errors));
  assert.deepEqual(two.analysis.cont.slipStepsSamples, [-1, -1], `both slips found, each a whole sample: ${two.analysis.cont.slipStepsSamples}`);
  assert.equal(two.analysis.cont.slipStepUnmeasured, false, 'segment 0 has periods: every later segment is tied to r = 0');
  for (const ca of clean.channels) {
    const cb = two.channels.find((c) => c.out === ca.out);
    assert.ok(Math.abs(cb.tPeakS - ca.tPeakS) <= 1e-5, `out ${ca.out}: tPeakS ${cb.tPeakS} vs ${ca.tPeakS} (≤ 0.01 ms: −2 samples in total, none guessed as 0)`);
  }
});

test('E-104 (the AD): slipScan on a slip inside the take\'s first period — no clean first window, so the step can\'t be tied to r = 0: unmeasured (said so, never a guessed 0); a clean take: no slip, measured', { timeout: 300000 }, async () => {
  const { slipScan } = await import('../../../src/engine/cont/take.js');
  const { ContEstimator } = await import('../../../src/engine/cont/estimator.js');
  const { resampleDrift, kernelForRate } = await import('../../../src/engine/dsp/resample.js');
  const cp = buildContPlan({ channels: [{ out: 0, kind: 'main', levelDbfsRms: -35 }, { out: 1, kind: 'main', levelDbfsRms: -35 }] });
  const P0 = Math.round(0.5 * fs), N = 12 * fs, F = Math.round(0.05 * fs);
  const prog = new Map([...contLayouts(cp, N)].map(([o, l]) => [o, renderLayout(l)]));
  const scan = (insertions) => {
    const y = Float32Array.from(new SimRoom({ driftPpm: 8, insertions, channels: { 0: { delayMs: 10 }, 1: { delayMs: 12.5 } }, noise: { rmsDbfs: -90, color: 'pink', seed: 5 } })
      .render(prog, -P0, P0 + N + Math.round(0.2 * fs), (i) => (i < F ? i / F : i >= N - F ? (N - 1 - i) / F : 1)));
    const est = new ContEstimator({ plan: cp, startFrame: P0, averaging: 'inf', hop: 4096, lagOnly: true, storedTake: true });
    for (let o = 0; o < y.length; o += 32768) est.push(o, y.subarray(o, Math.min(y.length, o + 32768)));
    const e = new ContEstimator({ plan: cp, startFrame: P0, averaging: 'inf' }); e.dShift = est.dShift; e.arrivals = est.arrivals;
    const first = P0 + F + Math.max(...est.arrivals.filter((a) => a.valid).map((a) => a.lagSamples)) + cp.delta;
    return slipScan(resampleDrift(y, 8e-6, P0, kernelForRate(fs)), e, first, y.length - F, cp.L);
  };
  const clean = scan([]);
  assert.deepEqual([clean.bounds.length, clean.unmeasured], [0, false]);
  // a slip in the MIDDLE of the first period (first ≈ 1.48 s, L ≈ 2.73 s): the reference window is half old, half new.
  // (A slip in the first few percent of it can't be told from a clean start by any of the paths — the reference is then
  // effectively post-slip: a known limit, as with a slip pass 1's lag track misses before it has 10 lags.)
  const early = scan([{ atS: 2.8, samples: -1 }]);
  assert.equal(early.unmeasured, true, 'the first period isn\'t clean: unmeasured');
});

test('E-104 (the AE): the step is measured LOCALLY — a residual ε error before the scan (0.5 ppm on a 60 s take, the bias of 0.05 ppm over 10 min) doesn\'t reach it: still exactly −1', { timeout: 300000 }, async () => {
  const { slipScan } = await import('../../../src/engine/cont/take.js');
  const { ContEstimator } = await import('../../../src/engine/cont/estimator.js');
  const { resampleDrift, kernelForRate } = await import('../../../src/engine/dsp/resample.js');
  const cp = buildContPlan({ channels: [{ out: 0, kind: 'main', levelDbfsRms: -35 }, { out: 1, kind: 'main', levelDbfsRms: -35 }] });
  const P0 = Math.round(0.5 * fs), N = 60 * fs, F = Math.round(0.05 * fs);
  const prog = new Map([...contLayouts(cp, N)].map(([o, l]) => [o, renderLayout(l)]));
  const y = Float32Array.from(new SimRoom({ driftPpm: 8, insertions: [{ atS: 50, samples: -1 }], channels: { 0: { delayMs: 10 }, 1: { delayMs: 12.5 } }, noise: { rmsDbfs: -90, color: 'pink', seed: 5 } })
    .render(prog, -P0, P0 + N + Math.round(0.2 * fs), (i) => (i < F ? i / F : i >= N - F ? (N - 1 - i) / F : 1)));
  const est = new ContEstimator({ plan: cp, startFrame: P0, averaging: 'inf', hop: 4096, lagOnly: true, storedTake: true });
  for (let o = 0; o < 20 * fs; o += 32768) est.push(o, y.subarray(o, Math.min(y.length, o + 32768)));   // arrivals only
  const e = new ContEstimator({ plan: cp, startFrame: P0, averaging: 'inf' }); e.dShift = est.dShift; e.arrivals = est.arrivals;
  const first = P0 + F + Math.max(...est.arrivals.filter((a) => a.valid).map((a) => a.lagSamples)) + cp.delta;
  // the true drift is 8 ppm; resampled with 8.5 ppm, the plateaus before and after the slip tilt by 0.5 ppm — their means'
  // difference would carry ≈ 0.5e-6 × (the centres' distance ≈ 30 s × 48 k) ≈ 0.7 samples on top of the step
  const sc = slipScan(resampleDrift(y, 8.5e-6, P0, kernelForRate(fs)), e, first, y.length - F, cp.L);
  assert.deepEqual(sc.steps, [-1], `the step stays a whole −1 (${sc.steps})`);
  assert.equal(sc.unmeasured, false);
});

test('E-104 (the AE\'s check): with no room noise the repair is exact — |H| of the slip take equals the slip-free take\'s within 0.01 dB in every band, arrivals within 0.005 ms (so the 0.5 dB tolerance above is the noise of one period fewer, not a misalignment)', { timeout: 300000 }, async () => {
  const { rfft } = await import('../../../src/engine/dsp/fft.js');
  const quiet = { ...ROOMS.slip }; delete quiet.noise;
  const a = await take({ ...quiet, insertions: [] }, 30, { quiet: true }), b = await take(quiet, 30, { quiet: true });
  assert.deepEqual(b.analysis.cont.slipStepsSamples, [-1]);
  for (const ca of a.channels) {
    const cb = b.channels.find((c) => c.out === ca.out), Ns = ca.ir.length, A = rfft(ca.ir, Ns), B = rfft(cb.ir, Ns);
    assert.ok(Math.abs(cb.tPeakS - ca.tPeakS) <= 5e-6, `out ${ca.out}: tPeakS ${cb.tPeakS} vs ${ca.tPeakS}`);
    const [lo, hi] = ca.kind === 'sub' ? [25, 200] : [50, 20000];
    let worst = 0; for (let k = Math.ceil(lo * Ns / fs); k <= Math.floor(hi * Ns / fs); k++) worst = Math.max(worst, Math.abs(10 * Math.log10((B.re[k] ** 2 + B.im[k] ** 2) / (A.re[k] ** 2 + A.im[k] ** 2))));
    assert.ok(worst <= 0.01, `out ${ca.out}: max |Δ|H|| ${worst.toFixed(4)} dB in ${lo}–${hi} Hz`);
  }
});
