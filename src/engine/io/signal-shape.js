// Signal-shape checks of the governor (engine-spec E-12a v1.8/v1.12, AD SP-8). Computed on a steady stimulus period
// with the governor's OWN FFT, never from the generator's X:
//  (1) every bin outside k_lo…k_hi ≤ −120 dB re the mean in-band bin power;
//  (2) octave bands 31.5 Hz…16 kHz: power per octave of coverage (the part of the band inside the stimulus band)
//      within ±0.5 dB of the median — i.e. pink, not a sine or narrow-band noise;
//  (3) crest factor 10.5…14.0 dB.
// Pure; Node and browser.

import { rfft } from '../dsp/fft.js';
import { median } from '../dsp/stats.js';
import { stimulusBins, lr4HpMag } from '../stimulus.js';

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
 * ([16, 21000] for v1/v2); hpHz = the E-03b protection HP of the channel (v2) or null.
 * (2) compares each octave's measured power with the EXPECTED profile (pink, × |LR4 HP|² for v2) computed per bin over
 * the same coverage: measured/expected within ±0.5 dB of the median ratio. Octaves whose expected power is > 60 dB below
 * the strongest expected octave (deep HP stopband, float32 floor) are checked one-sided instead: measured ≤ strongest
 * measured − 55 dB (AE) — a missing or wrong HP would put energy exactly there.
 * Returns [] if the period has the expected shape, else a list of human-readable reasons.
 */
export function signalShapeIssues(period, fs, band = [16, 21000], hpHz = null) {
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
  // (2) measured vs expected per octave (expected: 1/f per bin, × |HP|² for v2)
  const oct = OCTAVE_CENTRES_HZ.map((fc) => {
    const lo = Math.max(fc / Math.SQRT2, band[0]), hi = Math.min(fc * Math.SQRT2, band[1]);
    let m = 0, e = 0;
    for (let k = Math.max(kLo, Math.ceil(lo / df)); k <= Math.min(kHi, Math.floor(hi / df)); k++) {
      const f = k * df, h = hpHz ? lr4HpMag(f, hpHz) : 1;
      m += P[k]; e += (h * h) / f;
    }
    return { fc, mDb: 10 * Math.log10(Math.max(m, 1e-300)), eDb: 10 * Math.log10(Math.max(e, 1e-300)) };
  });
  const eMax = Math.max(...oct.map((b) => b.eDb)), mMax = Math.max(...oct.map((b) => b.mDb));
  const ratioBands = oct.filter((b) => b.eDb >= eMax - 60), stopBands = oct.filter((b) => b.eDb < eMax - 60);
  const med = median(ratioBands.map((b) => b.mDb - b.eDb));
  const bad = ratioBands.filter((b) => Math.abs(b.mDb - b.eDb - med) > SHAPE_OCTAVE_TOL_DB);
  if (bad.length) issues.push(`not the expected ${hpHz ? `pink × HP ${hpHz} Hz` : 'pink'} shape: octave bands ${bad.map((b) => `${b.fc} Hz ${(b.mDb - b.eDb - med).toFixed(1)} dB`).join(', ')} re median (±${SHAPE_OCTAVE_TOL_DB} dB)`);
  const loud = stopBands.filter((b) => b.mDb > mMax - 55);
  if (loud.length) issues.push(`energy in the HP stopband: ${loud.map((b) => `${b.fc} Hz at ${(b.mDb - mMax).toFixed(1)} dB re max (limit −55)`).join(', ')}`);
  const cr = crestDb(period);
  if (!(cr >= CREST_MIN_DB && cr <= CREST_MAX_DB)) issues.push(`crest ${cr.toFixed(2)} dB outside ${CREST_MIN_DB}…${CREST_MAX_DB} dB`);
  return issues;
}
