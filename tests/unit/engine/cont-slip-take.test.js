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
  assert.ok(b.analysis.cont.slipsRepaired >= 1, `the slip was found and repaired (${b.analysis.cont.slipsRepaired})`);
  assert.ok(b.analysis.warnings.includes('clock-slip-repaired'), 'the note stays');
  const Pa = a.analysis.cont.periods, Pb = b.analysis.cont.periods, dropped = b.analysis.cont.slipPeriodsDropped;
  assert.ok(dropped >= 1 && dropped <= 2 * b.analysis.cont.slipsRepaired, `1–2 periods dropped per slip (${dropped})`);
  assert.ok(Pb >= Pa - dropped && Pb < Pa, `fewer periods with the slip: ${Pb} vs ${Pa}`);
  assert.deepEqual(b.analysis.cont.slipStepsSamples.map(Math.abs), b.analysis.cont.slipStepsSamples.map(() => 1), `a whole-sample step (${b.analysis.cont.slipStepsSamples})`);
  for (const ca of a.channels) {
    const cb = b.channels.find((c) => c.out === ca.out);
    assert.ok(Math.abs(cb.tPeakS - ca.tPeakS) <= 1e-5, `out ${ca.out}: tPeakS ${cb.tPeakS} vs ${ca.tPeakS} (≤ 0.01 ms)`);
    // the response: |H| at a few bins in the output's band within 0.5 dB of the slip-free take (smeared before: phase ramp)
    const Ns = ca.ir.length, bins = (ca.kind === 'sub' ? [40, 60, 90] : [500, 2000, 8000]).map((f) => Math.round(f * Ns / fs));
    for (const k of bins) assert.ok(Math.abs(magDb(cb.ir, k) - magDb(ca.ir, k)) <= 0.5, `out ${ca.out} @ ${(k * fs / Ns).toFixed(0)} Hz: ${(magDb(cb.ir, k) - magDb(ca.ir, k)).toFixed(2)} dB`);
  }
});

test('E-104: the stepped lag model — one ε over every segment, a whole-sample step rounded within ±0.2, no slip → the plain fit', () => {
  const lag = (tc) => 2 + 3e-6 * tc + (tc >= 500000 ? -1.07 : 0);
  const lagLog = []; for (let tc = 100000; tc < 1000000; tc += 4096) lagLog.push({ tc, lag: lag(tc), used: true, rho: 1 });
  const m = takeLagModel({ slips: [500000], slipSteps: [-1.07], lagLog, model: { a: 0, b: 0 } });
  assert.ok(Math.abs(m.b - 3e-6) < 1e-12, `the common slope ${m.b}`);
  assert.deepEqual(m.bounds, [500000]); assert.deepEqual(m.offsets, [0, -1], 'the step rounds to −1 (within 0.2)');
  const m2 = takeLagModel({ slips: [500000], slipSteps: [-0.6], lagLog: lagLog.map((q) => ({ ...q, lag: q.lag + (q.tc >= 500000 ? 1.07 - 0.6 : 0) })), model: { a: 0, b: 0 } });
  assert.ok(Math.abs(m2.offsets[1] - -0.6) < 1e-9, `a non-integer step stays measured (${m2.offsets[1]})`);
  const m0 = takeLagModel({ slips: [], slipSteps: [], lagLog, model: { a: 0, b: 0 } });
  assert.deepEqual(m0.bounds, []); assert.deepEqual(m0.offsets, [0]);
});
