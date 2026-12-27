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
async function take(roomCfg, seconds = 30) {
  const cp = buildContPlan({ channels: [{ out: 0, kind: 'main', levelDbfsRms: -35 }, { out: 1, kind: 'main', levelDbfsRms: -35 }, { out: 2, kind: 'sub', levelDbfsRms: -35 }] });
  const plan = measurementPlanOfCont(cp, { roles: { 0: 'L', 1: 'R', 2: 'Sub' }, timingRefOut: 0, tPrerollS: 0.5 });
  const P0 = Math.round(0.5 * fs), N = Math.round(seconds * fs), F = Math.round(0.05 * fs);
  const lay = contLayouts(cp, N), prog = new Map([...lay].map(([o, l]) => [o, renderLayout(l)]));
  const fadeAt = (i) => (i < F ? i / F : i >= N - F ? (N - 1 - i) / F : 1);
  const rec = new SimRoom({ ...roomCfg, noise: { rmsDbfs: -90, color: 'pink', seed: 5 } }).render(prog, -P0, P0 + N + Math.round(0.2 * fs), fadeAt);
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

test('E-104 (the AD): two slips about one period apart — the segment between them has no slip-free period, so the step is measured ACROSS it (both slips once); arrivals as without the slips. A slip before the first complete loop: its step is unmeasured, recorded (cont.slipStepUnmeasured, the step null), never a block', { timeout: 300000 }, async () => {
  const clean = await take({ ...ROOMS.slip, insertions: [] });
  const two = await take({ ...ROOMS.slip, insertions: [{ atS: 15, samples: -1 }, { atS: 18, samples: -1 }] });
  assert.equal(two.status, 'ok', JSON.stringify(two.analysis?.errors));
  assert.ok(two.analysis.cont.slipsRepaired >= 1, `repaired (${two.analysis.cont.slipsRepaired}: two slips closer than a window are one step)`);
  assert.equal(two.analysis.cont.slipStepsSamples.reduce((x, y) => x + y, 0), -2, `both slips counted once: ${two.analysis.cont.slipStepsSamples}`);
  assert.equal(two.analysis.cont.slipStepUnmeasured, false, 'segment 0 has periods: every later segment is tied to r = 0');
  for (const ca of clean.channels) {
    const cb = two.channels.find((c) => c.out === ca.out);
    assert.ok(Math.abs(cb.tPeakS - ca.tPeakS) <= 1e-5, `out ${ca.out}: tPeakS ${cb.tPeakS} vs ${ca.tPeakS} (≤ 0.01 ms: −2 samples in total, none guessed as 0)`);
  }
  const early = await take({ ...ROOMS.slip, insertions: [{ atS: 1.5, samples: -1 }] });
  assert.equal(early.status, 'ok', JSON.stringify(early.analysis?.errors));
  if (early.analysis.cont.slipsRepaired >= 1) {
    assert.equal(early.analysis.cont.slipStepUnmeasured, true, 'a slip before the first complete loop: unmeasured, said so');
    assert.equal(early.analysis.cont.slipStepsSamples[0], null, 'the step is null, never a guessed 0');
    assert.ok(early.analysis.cont.periods >= 2, 'the take after it is used');
  }
});
