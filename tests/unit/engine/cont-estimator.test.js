// engine-spec §14 (E-100…E-107) first slice: the continuous estimator's core, offline. 3 outputs at 48 kHz (L = 131072,
// Δ = 0.91 s), a synthetic room (exponentially decaying noise IRs, RT 0.5 s, arrivals 10 / 12.5 / 20 ms), the mic a
// convolution of the played layouts (the same layouts the player renders). Claims: E-101 sizes; separation (E-109 (1));
// drift tracking (E-104, 20 ppm); reaction of latestDb (E-109 (4)); every hop a result.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContPlan, contSizes, contHop, contLayouts, contSequence } from '../../../src/engine/cont/stimulus.js';
import { ContEstimator } from '../../../src/engine/cont/estimator.js';
import { renderLayout } from '../../../src/engine/io/layout-player-core.js';
import { fftConvolve } from '../../../src/engine/io/sim-room.js';
import { resampleDrift } from '../../../src/engine/dsp/resample.js';
import { rfft } from '../../../src/engine/dsp/fft.js';
import { mulberry32 } from '../../../src/engine/dsp/prng.js';

const fs = 48000;
function roomIr(delayMs, rtS, gain, seed) {
  const n = Math.round(delayMs / 1000 * fs) + Math.round(1.5 * rtS * fs), h = new Float64Array(n), d = Math.round(delayMs / 1000 * fs), r = mulberry32(seed);
  h[d] = gain;                                                            // direct sound
  const k = Math.log(1000) / (rtS * fs);                                  // −60 dB over RT
  for (let i = d + 48; i < n; i++) h[i] += 0.05 * gain * (r() - 0.5) * Math.exp(-k * (i - d));
  return h;
}
function mic(plan, irs, frames, { stepAt = null, stepDb = 0, stepOut = 1 } = {}) {
  const lay = contLayouts(plan, frames), y = new Float64Array(frames);
  for (const c of plan.channels) {
    const x = Float64Array.from(renderLayout(lay.get(c.out)));
    if (stepAt !== null && c.out === stepOut) { const g = Math.pow(10, stepDb / 20); for (let i = stepAt; i < frames; i++) x[i] *= g; }
    const v = fftConvolve(x, irs[c.slot]);
    for (let i = 0; i < frames; i++) y[i] += v[i];
  }
  return y;
}
const feed = (est, y, chunk = 4096) => { for (let o = 0; o < y.length; o += chunk) est.push(o, Float32Array.from(y.subarray(o, Math.min(y.length, o + chunk)))); };
/** error of the estimate vs the truth in a band (dB re the truth), on the slot's own grid (the truth cut to the slot). */
function bandErrDb(est, r, h, f1, f2) {
  const Ns = est.Ns, D = est.delta, s = new Float64Array(Ns);
  for (let i = 0; i < D; i++) { const j = est.dShift + i; if (j >= 0 && j < h.length) s[i] = h[j]; }
  const T = rfft(s, Ns), df = fs / Ns;
  let e = 0, p = 0;
  for (let k = Math.ceil(f1 / df); k <= Math.floor(f2 / df); k++) { e += (r.re[k] - T.re[k]) ** 2 + (r.im[k] - T.im[k]) ** 2; p += T.re[k] ** 2 + T.im[k] ** 2; }
  return 10 * Math.log10(e / p);
}

test('E-101: L, Δ and the hop per output count and rate', () => {
  assert.deepEqual(contSizes(1, 48000), { L: 65536, delta: 65536 });
  assert.deepEqual(contSizes(3, 48000), { L: 131072, delta: 43690 });
  assert.equal(contSizes(4, 48000).L, 262144); assert.equal(contSizes(7, 48000).L, 524288);
  assert.equal(contSizes(3, 96000).L, 262144);
  assert.equal(contHop(131072, 48000), 1024); assert.equal(contHop(262144, 48000), 2048); assert.equal(contHop(262144, 96000), 4096);
  // one sequence: every copy passes the crest rule; the layouts are circular shifts of it
  const plan = buildContPlan({ channels: [{ out: 0, levelDbfsRms: -30 }, { out: 1, levelDbfsRms: -30 }, { out: 2, levelDbfsRms: -30, kind: 'sub' }] });
  const lay = contLayouts(plan, plan.L), a = renderLayout(lay.get(0)), b = renderLayout(lay.get(1));
  for (let i = 0; i < plan.L; i += 997) assert.equal(b[(i + plan.delta) % plan.L], a[i], 'output 1 = output 0 delayed by Δ');
  assert.ok(contSequence({ L: plan.L, fs, hps: [] }).seed >= 4242);
});

test('SP-3: no RMS window (the governor\'s length) of any copy exceeds the declared level; the window length is the governor\'s', async () => {
  const { RMS_WINDOW } = await import('../../../src/engine/io/adapter.js');
  const { CONT_RMS_WINDOW } = await import('../../../src/engine/cont/stimulus.js');
  assert.equal(CONT_RMS_WINDOW, RMS_WINDOW);
  const seq = contSequence({ L: 131072, fs, hps: [60, 1000] });
  for (const v of [seq.x, ...seq.shaped.values()]) {
    const L = v.length, W = 65536; let s = 0; for (let i = 0; i < W; i++) s += v[i] ** 2;
    let worst = s; for (let o = 1; o < L; o++) { s += v[(o + W - 1) % L] ** 2 - v[o - 1] ** 2; worst = Math.max(worst, s); }
    assert.ok(Math.sqrt(worst / W) <= 1 + 1e-12, `max window RMS ${Math.sqrt(worst / W)}`);
  }
});

test('separation and timing (E-109 (1), RT 0.5): own error and crosstalk ≤ −55 dB in 200 Hz–16 kHz; arrivals and delays per output', () => {
  const plan = buildContPlan({ channels: [{ out: 0, levelDbfsRms: -30 }, { out: 1, levelDbfsRms: -30 }, { out: 2, levelDbfsRms: -30 }] });
  const irs = [roomIr(10, 0.5, 1, 1), roomIr(12.5, 0.5, 0.8, 2), roomIr(20, 0.5, 1.2, 3)];
  const frames = 5 * plan.L, y = mic(plan, irs, frames);
  const est = new ContEstimator({ plan, startFrame: 0, averaging: 'inf' });
  feed(est, y);
  assert.ok(est.n > 100, `hops analysed: ${est.n}`);
  assert.equal(est.dShift, 480 - Math.round(0.1 * fs), 'D_shift = D_min − T_pre');
  const res = est.results();
  res.forEach((r, c) => {
    for (const [f1, f2] of [[200, 2000], [2000, 16000]]) { const e = bandErrDb(est, r, irs[c], f1, f2); assert.ok(e <= -55, `out ${c} ${f1}–${f2} Hz: ${e.toFixed(1)} dB`); }
    assert.ok(Math.abs(r.delayMs - [10, 12.5, 20][c]) < 0.05, `out ${c} delay ${r.delayMs}`);
    assert.equal(r.polarity, 1);
  });
  const feedEv = est.read();
  assert.equal(feedEv.status, 'running'); assert.equal(feedEv.outputs.length, 3);
  for (const o of feedEv.outputs) { assert.ok(o.magDb && o.coherence && o.latestDb); assert.ok(Number.isFinite(o.tailDb)); }
});

test('drift (E-104): a 20 ppm mic clock is tracked (ε within 0.3 ppm) and the averaged magnitude stays within 0.5 dB at 200 Hz–8 kHz', () => {
  const plan = buildContPlan({ channels: [{ out: 0, levelDbfsRms: -30 }, { out: 1, levelDbfsRms: -30 }] });
  const irs = [roomIr(10, 0.4, 1, 5), roomIr(15, 0.4, 1, 6)];
  const frames = 9 * plan.L, y = resampleDrift(mic(plan, irs, frames), 20e-6);
  const est = new ContEstimator({ plan, startFrame: 0, averaging: 'inf' });
  feed(est, y);
  const ppm = est.read().driftPpm;
  // resampleDrift(y, +ε) reads the mic ε faster (y(i·(1+ε))): its lag shrinks by ε per sample → the model's b = −ε (as live/tf.js)
  assert.ok(Math.abs(ppm + 20) < 0.3, `ε ${ppm} ppm`);
  const ref = new ContEstimator({ plan, startFrame: 0, averaging: 'inf' }); feed(ref, mic(plan, irs, frames));
  const a = est.read().outputs, b = ref.read().outputs, f = est.fGrid;
  for (let c = 0; c < 2; c++) for (let g = 0; g < f.length; g++) if (f[g] >= 200 && f[g] <= 8000)
    assert.ok(Math.abs(a[c].magDb[g] - b[c].magDb[g]) < 0.5, `out ${c} ${f[g].toFixed(0)} Hz: ${a[c].magDb[g].toFixed(2)} vs ${b[c].magDb[g].toFixed(2)}`);
});

test('reaction (E-109 (4)): a −6 dB step on output 1 shows in latestDb within L + tail + hop; outputs 0 and 2 stay within 0.1 dB', () => {
  const plan = buildContPlan({ channels: [{ out: 0, levelDbfsRms: -30 }, { out: 1, levelDbfsRms: -30 }, { out: 2, levelDbfsRms: -30 }] });
  const irs = [roomIr(10, 0.3, 1, 7), roomIr(12, 0.3, 1, 8), roomIr(14, 0.3, 1, 9)];
  const stepAt = 3 * plan.L, frames = 3 * plan.L + Math.round(3.7 * fs) + plan.L / 4;
  const y = mic(plan, irs, frames, { stepAt, stepDb: -6, stepOut: 1 });
  const est = new ContEstimator({ plan, startFrame: 0, averaging: 2 });
  feed(est, y.subarray(0, stepAt));
  const before = est.read().outputs.map((o) => o.latestDb);
  for (let o = stepAt; o < frames; o += 4096) est.push(o, Float32Array.from(y.subarray(o, Math.min(frames, o + 4096))));
  const after = est.read().outputs.map((o) => o.latestDb), f = est.fGrid;
  const mean = (c) => { let s = 0, n = 0; for (let g = 0; g < f.length; g++) if (f[g] >= 200 && f[g] <= 8000) { s += after[c][g] - before[c][g]; n++; } return s / n; };
  assert.ok(mean(1) <= -5.5, `output 1 moved ${mean(1).toFixed(2)} dB`);
  assert.ok(Math.abs(mean(0)) <= 0.1 && Math.abs(mean(2)) <= 0.1, `outputs 0/2 moved ${mean(0).toFixed(3)} / ${mean(2).toFixed(3)} dB`);
});
