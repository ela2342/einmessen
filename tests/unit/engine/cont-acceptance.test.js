// engine-spec §14 E-109 (3) and (7) as engine tests (3 outputs, 48 kHz, L = 131072, T_pre = 0.1 s).
// (3) Room noise 10 dB below the speakers, 10 s take: the stored take's own error ≤ −12 dB, and the E-105 SNR predicts the
//     measured error within 3 dB per 1/3 octave (200 Hz–8 kHz).
// (7) A 2nd-order product on output 0 at −40 dB: the other outputs' slots show it at −40 ± 6 dB re their own response and
//     the live coherence is unaffected (≥ 0.99). This documents the property (E-106); it is not a defect, and nothing
//     detects or flags it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContPlan, contLayouts } from '../../../src/engine/cont/stimulus.js';
import { ContEstimator } from '../../../src/engine/cont/estimator.js';
import { analyseCont, measurementPlanOfCont } from '../../../src/engine/cont/take.js';
import { renderLayout } from '../../../src/engine/io/layout-player-core.js';
import { fftConvolve, coloredNoise } from '../../../src/engine/io/sim-room.js';
import { rfft } from '../../../src/engine/dsp/fft.js';
import { mulberry32 } from '../../../src/engine/dsp/prng.js';

const fs = 48000, F = Math.round(0.05 * fs);
function roomIr(delayMs, rtS, gain, seed) {
  const d = Math.round(delayMs / 1000 * fs), n = d + Math.round(1.5 * rtS * fs), h = new Float64Array(n), r = mulberry32(seed), k = Math.log(1000) / (rtS * fs);
  h[d] = gain; for (let i = d + 48; i < n; i++) h[i] += 0.05 * gain * (r() - 0.5) * Math.exp(-k * (i - d));
  return h;
}
/** The speakers' mic signal (no noise) over `frames`, optionally with a 2nd-order product on output 0. */
function speakers(plan, irs, frames, { fade = false, h2 = 0 } = {}) {
  const lay = contLayouts(plan, frames), y = new Float64Array(frames);
  for (const c of plan.channels) {
    const x = Float64Array.from(renderLayout(lay.get(c.out)));
    if (fade) for (let i = 0; i < F; i++) { x[i] *= i / F; x[frames - 1 - i] *= i / F; }
    if (h2 && c.slot === 0) { let m = 0; for (let i = 0; i < frames; i++) m += x[i] * x[i]; m /= frames; for (let i = 0; i < frames; i++) x[i] += h2 * (x[i] * x[i] - m); }
    const v = fftConvolve(x, irs[c.slot]);
    for (let i = 0; i < frames; i++) y[i] += v[i];
  }
  return y;
}
/** The truth on the slot grid: the room IR cut to the output's slot (from D_shift), its DFT. */
function truth(h, dShift, D, Ns) { const s = new Float64Array(Ns); for (let i = 0; i < D; i++) { const j = dShift + i; if (j >= 0 && j < h.length) s[i] = h[j]; } return rfft(s, Ns); }
const thirds = (lo, hi) => { const f = []; for (let i = -17; i <= 13; i++) { const fc = 1000 * 2 ** (i / 3); if (fc >= lo && fc <= hi) f.push(fc); } return f; };

test('E-109 (3): room noise 10 dB below the speakers, 10 s: own error ≤ −12 dB; the E-105 SNR predicts the error within 3 dB per 1/3 octave', () => {
  const plan = buildContPlan({ channels: [0, 1, 2].map((out) => ({ out, levelDbfsRms: -30 })) });
  const irs = [roomIr(10, 0.5, 1, 21), roomIr(12, 0.5, 1, 22), roomIr(20, 0.5, 1, 23)];
  const P0 = Math.round(0.5 * fs), take = Math.round(10 * fs), y = new Float64Array(P0 + take + Math.round(0.2 * fs));
  const sp = speakers(plan, irs, take, { fade: true });
  let ss = 0; for (let i = 0; i < take; i++) { y[P0 + i] = sp[i]; ss += sp[i] * sp[i]; }
  const nz = coloredNoise(y.length, Math.sqrt(ss / take) * 10 ** (-10 / 20), 'pink', 31);
  for (let i = 0; i < y.length; i++) y[i] += nz[i];
  const r = analyseCont(Float32Array.from(y), measurementPlanOfCont(plan, { timingRefOut: 0 }));
  assert.ok(r.cont.periods >= 2, `periods ${r.cont.periods}`);
  const Ns = r.channels[0].ir.length, df = fs / Ns, D = plan.delta;
  r.channels.forEach((c, i) => {
    const T = truth(irs[i], r.dShiftSamples, D, Ns), P = c.blocks;
    let eAll = 0, pAll = 0;
    for (const fc of thirds(200, 8000)) {
      const k0 = Math.ceil(fc * 2 ** (-1 / 6) / df), k1 = Math.floor(fc * 2 ** (1 / 6) / df);
      let e = 0, p = 0, nb = 0;
      for (let k = k0; k <= k1; k++) { e += (c.hRe[k] - T.re[k]) ** 2 + (c.hIm[k] - T.im[k]) ** 2; p += T.re[k] ** 2 + T.im[k] ** 2; nb += c.sigma2[k] / P; }
      eAll += e; pAll += p;
      const errDb = 10 * Math.log10(e / p), predDb = 10 * Math.log10(nb / p);       // the take's own noise figure N̄ re |H|²
      assert.ok(Math.abs(errDb - predDb) <= 3, `out ${i} ${fc.toFixed(0)} Hz: error ${errDb.toFixed(1)} dB, SNR predicts ${predDb.toFixed(1)} dB`);
    }
    const own = 10 * Math.log10(eAll / pAll);
    assert.ok(own <= -12, `out ${i}: own error ${own.toFixed(1)} dB`);
  });
});

test('E-109 (7) / E-106: a 2nd-order product on output 0 at −40 dB lands in the other slots at −40 ± 6 dB; γ² stays ≥ 0.99', () => {
  const plan = buildContPlan({ channels: [0, 1, 2].map((out) => ({ out, levelDbfsRms: -30 })) });
  const irs = [roomIr(10, 0.3, 1, 41), roomIr(12, 0.3, 1, 42), roomIr(14, 0.3, 1, 43)];
  // h2 so that the product's power is −40 dB re output 0's signal: for unit-RMS-scaled pink at −30 dBFS, var(x²) ≈ 2σ⁴
  const sigma = 10 ** (-30 / 20), h2 = 10 ** (-40 / 20) / (Math.SQRT2 * sigma);
  const frames = 5 * plan.L, y = speakers(plan, irs, frames, { h2 });
  const est = new ContEstimator({ plan, startFrame: 0, averaging: 'inf' });
  for (let o = 0; o < frames; o += 4096) est.push(o, Float32Array.from(y.subarray(o, Math.min(frames, o + 4096))));
  const res = est.results(), Ns = est.Ns, df = fs / Ns;
  for (const i of [1, 2]) {
    const T = truth(irs[i], est.dShift, est.delta, Ns);
    let e = 0, p = 0;
    for (let k = Math.ceil(200 / df); k <= Math.floor(16000 / df); k++) { e += (res[i].re[k] - T.re[k]) ** 2 + (res[i].im[k] - T.im[k]) ** 2; p += T.re[k] ** 2 + T.im[k] ** 2; }
    const db = 10 * Math.log10(e / p);
    assert.ok(db >= -46 && db <= -34, `out ${i}: output 0's 2nd-order product in its slot at ${db.toFixed(1)} dB`);
  }
  const ev = est.read();
  for (const o of ev.outputs) {
    const g = [...o.coherence].filter((v, j) => Number.isFinite(v) && ev.fHz[j] >= 200 && ev.fHz[j] <= 8000).sort((a, b) => a - b);
    assert.ok(g[Math.floor(g.length / 2)] >= 0.99, `out ${o.out}: median γ² ${g[Math.floor(g.length / 2)]}`);
  }
});
