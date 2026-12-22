// Signal-shape checks of the governor (engine-spec E-12a v1.8/v1.12, AD SP-8). Computed on a steady stimulus period
// with the governor's OWN FFT, never from the generator's X:
//  (1) every bin outside k_lo…k_hi ≤ −120 dB re the mean in-band bin power;
//  (2) octave bands 31.5 Hz…16 kHz: power per octave of coverage (the part of the band inside the stimulus band)
//      within ±0.5 dB of the median — i.e. pink, not a sine or narrow-band noise;
//  (3) crest factor 10.5…14.0 dB.
// Pure; Node and browser.

import { rfft } from '../dsp/fft.js';
import { median } from '../dsp/stats.js';
import { stimulusBins } from '../stimulus.js';

export const SHAPE_OUT_OF_BAND_DB = -120;
export const SHAPE_OCTAVE_TOL_DB = 0.5;
export const CREST_MIN_DB = 10.5;
export const CREST_MAX_DB = 14.0;
export const OCTAVE_CENTRES_HZ = Object.freeze([31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]);

/** Crest factor (dB) of x[from, to). */
export function crestDb(x, from = 0, to = x.length) {
  let s = 0, pk = 0;
  for (let i = from; i < to; i++) { const v = x[i]; s += v * v; const a = Math.abs(v); if (a > pk) pk = a; }
  return 20 * Math.log10(pk / Math.sqrt(s / (to - from)));
}

/**
 * Check one steady period (length L, power of two) of a stimulus at fs. band = the stimulus band of the version
 * ([16, 21000] for v1). Returns [] if the period is pink-shaped, else a list of human-readable reasons.
 */
export function signalShapeIssues(period, fs, band = [16, 21000]) {
  const L = period.length, issues = [];
  const X = rfft(period, L), { kLo, kHi } = stimulusBins(L, fs, band), df = fs / L;
  const P = new Float64Array(L / 2 + 1);
  let inSum = 0;
  for (let k = 0; k <= L / 2; k++) { P[k] = X.re[k] ** 2 + X.im[k] ** 2; if (k >= kLo && k <= kHi) inSum += P[k]; }
  const inMean = inSum / (kHi - kLo + 1);
  let worstOut = 0;
  for (let k = 0; k <= L / 2; k++) if ((k < kLo || k > kHi) && P[k] > worstOut) worstOut = P[k];
  const outDb = 10 * Math.log10(Math.max(worstOut, 1e-300) / inMean);
  if (outDb > SHAPE_OUT_OF_BAND_DB) issues.push(`energy outside ${band[0]}–${band[1]} Hz at ${outDb.toFixed(1)} dB re in-band (limit ${SHAPE_OUT_OF_BAND_DB})`);
  // (2) power per octave of coverage
  const perOct = OCTAVE_CENTRES_HZ.map((fc) => {
    const lo = Math.max(fc / Math.SQRT2, band[0]), hi = Math.min(fc * Math.SQRT2, band[1]);
    let s = 0;
    for (let k = Math.ceil(lo / df); k <= Math.floor(hi / df); k++) s += P[k];
    return { fc, db: 10 * Math.log10(Math.max(s, 1e-300) / Math.log2(hi / lo)) };
  });
  const med = median(perOct.map((b) => b.db));
  const bad = perOct.filter((b) => Math.abs(b.db - med) > SHAPE_OCTAVE_TOL_DB);
  if (bad.length) issues.push(`not pink: octave bands ${bad.map((b) => `${b.fc} Hz ${(b.db - med).toFixed(1)} dB`).join(', ')} re median (±${SHAPE_OCTAVE_TOL_DB} dB)`);
  const cr = crestDb(period);
  if (!(cr >= CREST_MIN_DB && cr <= CREST_MAX_DB)) issues.push(`crest ${cr.toFixed(2)} dB outside ${CREST_MIN_DB}…${CREST_MAX_DB} dB`);
  return issues;
}
