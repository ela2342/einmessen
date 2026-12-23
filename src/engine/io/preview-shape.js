// F-106 (design-spec v1.18, AE): signal-shape rule for a rendered preview output (refusal 'preview-signal-shape').
//  (1) spectral domination: every 1/3-oct band 20 Hz–20 kHz of the output ≤ the source at that output + 0.5 dB
//      (D-037 made measurable: gain ≤ 1 at every frequency). The engine records the source band energies of the actual
//      routed input mix (Σ g·x_i) at render time, inside the branded render; the output side is computed here from the bytes;
//  (2) noise-like width: ≥ 3 ADJACENT 1/3-oct bands within 20 dB of the strongest band (super-tweeter 10–20 kHz passes);
//  (3) crest ≥ 10 dB (no upper bound: peak ≤ cap + 18 dB and < −6 dBFS cover that).
// Band energies by Parseval on one FFT of the whole signal (energy per band is length-independent, so the full-length
// convolution output and its source compare directly).

import { rfft, nextPow2 } from '../dsp/fft.js';
import { lr4HpMag } from '../stimulus.js';

export const HP_MASK_FLOOR_DB = -50;                                  // AE F-106 (4) v1.23: relative floor for FIR stopbands
export const F106_TOL_DB = 0.5, F106_WIDTH_DB = 20, F106_MIN_ADJACENT = 3, F106_MIN_CREST_DB = 10;
export const THIRD_OCT_CENTRES = Object.freeze((() => { const c = []; for (let i = -17; i <= 13; i++) c.push(1000 * Math.pow(2, i / 3)); return c; })());

/** Energy per 1/3-oct band (Float64Array, 31 bands 20 Hz–20 kHz) of a signal x at fs; nfft = minimum FFT length (zero-padded). */
export function thirdOctaveEnergies(x, fs, nfft = 0) {
  const N = Math.max(nextPow2(x.length), nfft), X = rfft(x, N), df = fs / N, e = new Float64Array(THIRD_OCT_CENTRES.length);
  THIRD_OCT_CENTRES.forEach((fc, b) => {
    const k0 = Math.ceil(fc * Math.pow(2, -1 / 6) / df), k1 = Math.min(N / 2 - 1, Math.floor(fc * Math.pow(2, 1 / 6) / df - 1e-9));
    let s = 0; for (let k = k0; k <= k1; k++) s += X.re[k] ** 2 + X.im[k] ** 2;
    e[b] = 2 * s / N;
  });
  return e;
}

/** Returns null if the output passes F-106, else the reason. src = the recorded source band energies of this output. */
export function previewShapeIssue(y, fs, from, to, src) {
  const e = thirdOctaveEnergies(y, fs);
  let maxE = 0; for (const v of e) maxE = Math.max(maxE, v);
  const tol = Math.pow(10, F106_TOL_DB / 10), floor = maxE * 1e-12;
  for (let b = 0; b < e.length; b++)
    if (e[b] > floor && e[b] > src[b] * tol) return `band ${THIRD_OCT_CENTRES[b].toFixed(0)} Hz is ${(10 * Math.log10(e[b] / src[b])).toFixed(2)} dB above the source (F-106: ≤ +${F106_TOL_DB} dB, gain ≤ 1)`;
  let run = 0, best = 0;
  for (const v of e) { run = v >= maxE * Math.pow(10, -F106_WIDTH_DB / 10) ? run + 1 : 0; best = Math.max(best, run); }
  if (best < F106_MIN_ADJACENT) return `only ${best} adjacent 1/3-oct band(s) within ${F106_WIDTH_DB} dB of the maximum (F-106: ≥ ${F106_MIN_ADJACENT}, tone-like)`;
  let ss = 0, pk = 0; for (let i = from; i < to; i++) { ss += y[i] * y[i]; const a = Math.abs(y[i]); if (a > pk) pk = a; }
  const crest = 20 * Math.log10(pk / Math.sqrt(ss / (to - from)));
  if (crest < F106_MIN_CREST_DB) return `crest ${crest.toFixed(1)} dB < ${F106_MIN_CREST_DB} dB (F-106: deterministic/sinusoid-like)`;
  return null;
}

/**
 * RT-1 (AE, F-106 (4) v1.23): for every 1/3-oct band with centre < 2·minHp, the output's band energy must be ≤ the
 * actual routed source mix through the LR4 protection HP at minHp, floored at −50 dB (Σ_bins |MIX|²·max(|HP|², 10^−5)) + 0.5 dB. One FFT each, linear
 * length N ≥ output length. Returns null or the reason ('preview-hp-mask').
 */
export function hpMaskIssue(y, mix, fs, minHp) {
  const N = nextPow2(Math.max(y.length, mix.length)), Y = rfft(y, N), M = rfft(mix, N), df = fs / N, tol = Math.pow(10, F106_TOL_DB / 10), FLOOR = Math.pow(10, HP_MASK_FLOOR_DB / 10);
  let maxE = 0; const res = [];
  THIRD_OCT_CENTRES.forEach((fc) => {
    if (fc >= 2 * minHp) return;
    const k0 = Math.max(1, Math.ceil(fc * Math.pow(2, -1 / 6) / df)), k1 = Math.min(N / 2 - 1, Math.floor(fc * Math.pow(2, 1 / 6) / df - 1e-9));
    let ey = 0, em = 0;
    for (let k = k0; k <= k1; k++) { ey += Y.re[k] ** 2 + Y.im[k] ** 2; const h = lr4HpMag(k * df, minHp); em += (M.re[k] ** 2 + M.im[k] ** 2) * Math.max(h * h, FLOOR); }
    res.push([fc, ey, em]); maxE = Math.max(maxE, ey);
  });
  for (const [fc, ey, em] of res)
    if (ey > maxE * 1e-12 && ey > em * tol) return `band ${fc.toFixed(0)} Hz is ${(10 * Math.log10(ey / Math.max(em, 1e-300))).toFixed(1)} dB above the protection HP mask at ${minHp} Hz (RT-1)`;
  return null;
}
