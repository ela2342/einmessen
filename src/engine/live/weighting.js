// A/C/Z frequency weighting (IEC 61672-1 analog prototypes) as per-sample IIR cascades of first-order sections
// (high-pass sections: bilinear with pre-warping; 12.2 kHz low-pass poles: matched-z), normalised to 0 dB at 1 kHz. float64. Indicative/relative
// (not "class 1", AE ruling). Deviation from the analog curve (weightingDeviationDb): ≤ 0.3 dB up to 16 kHz at all rates;
// at 20 kHz +1.5 dB (44.1k), +1.0 dB (48k), +0.03 dB (96k).

const F1 = 20.598997, F2 = 107.65265, F3 = 737.86223, F4 = 12194.217;

/** Analog weighting in dB at f (IEC 61672-1 closed form; A1000/C1000 normalise to 0 dB at 1 kHz). */
export function analogWeightingDb(kind, f) {
  if (kind === 'Z') return 0;
  const f2 = f * f;
  const rc = (F4 * F4 * f2) / ((f2 + F1 * F1) * (f2 + F4 * F4));
  if (kind === 'C') return 20 * Math.log10(rc) + 0.0619;
  const ra = (F4 * F4 * f2 * f2) / ((f2 + F1 * F1) * Math.sqrt((f2 + F2 * F2) * (f2 + F3 * F3)) * (f2 + F4 * F4));
  if (kind === 'A') return 20 * Math.log10(ra) + 2.0;
  throw new Error(`weighting ${kind}`);
}

// first-order sections: 'hp' = s/(s+ω), 'lp' = ω/(s+ω)
const SECTIONS = {
  A: [['hp', F1], ['hp', F1], ['hp', F2], ['hp', F3], ['lp', F4], ['lp', F4]],
  C: [['hp', F1], ['hp', F1], ['lp', F4], ['lp', F4]],
  Z: [],
};

let qOverride = null;
export function _setLpZeroQ(q) { qOverride = q; }                      // fitting hook (tests/tools only)
function lpZeroQ(fs) { return qOverride ?? LP_ZERO_Q[fs] ?? 0.5; }
const LP_ZERO_Q = { 44100: 0.110, 48000: 0.110, 96000: 0.105 };   // fitted: max |dev| ≤ 0.3 dB to 16 kHz

function design(kind, fs) {
  const k = 2 * fs;
  const secs = SECTIONS[kind].map(([type, f]) => {
    if (type === 'hp') {                                                // bilinear, pre-warped pole (exact zero at DC)
      const w = k * Math.tan(Math.PI * f / fs), a0 = k + w;
      return { b0: k / a0, b1: -k / a0, a1: (w - k) / a0 };
    }
    // low-pass poles (12.2 kHz): matched-z pole p = e^(−ω/fs) with a zero at z = −q, DC gain 1. q interpolates between
    // matched-z (q = 0, too much HF) and bilinear (q = 1, too little); LP_ZERO_Q[fs] is fitted to the analog curve 1–16 kHz.
    const pz = Math.exp(-2 * Math.PI * f / fs), q = lpZeroQ(fs), b0 = (1 - pz) / (1 + q);
    return { b0, b1: q * b0, a1: -pz };
  });
  // normalise to 0 dB at 1 kHz
  const g = 1 / Math.pow(10, responseDb(secs, 1000, fs) / 20);
  return { secs, g };
}

function responseDb(secs, f, fs) {
  const w = 2 * Math.PI * f / fs, cr = Math.cos(w), ci = -Math.sin(w);      // z^-1
  let mr = 1, mi = 0;
  for (const s of secs) {
    const nr = s.b0 + s.b1 * cr, ni = s.b1 * ci, dr = 1 + s.a1 * cr, di = s.a1 * ci;
    const d2 = dr * dr + di * di, hr = (nr * dr + ni * di) / d2, hi = (ni * dr - nr * di) / d2;
    const tr = mr * hr - mi * hi; mi = mr * hi + mi * hr; mr = tr;
  }
  return 10 * Math.log10(mr * mr + mi * mi);
}

/** Digital response of the implemented filter in dB at f. */
export function digitalWeightingDb(kind, f, fs) {
  if (kind === 'Z') return 0;
  const d = design(kind, fs);
  return responseDb(d.secs, f, fs) + 20 * Math.log10(d.g);
}

export const weightingDeviationDb = (kind, f, fs) => digitalWeightingDb(kind, f, fs) - analogWeightingDb(kind, f);

/** Stateful per-sample filter: process(input Float32Array|Float64Array) → Float64Array. */
export class WeightingFilter {
  constructor(kind, fs) {
    this.kind = kind;
    const d = kind === 'Z' ? { secs: [], g: 1 } : design(kind, fs);
    this.secs = d.secs; this.g = d.g;
    this.x1 = new Float64Array(this.secs.length); this.y1 = new Float64Array(this.secs.length);
  }
  process(x) {
    const n = x.length, out = new Float64Array(n), S = this.secs, x1 = this.x1, y1 = this.y1, g = this.g;
    for (let i = 0; i < n; i++) {
      let v = x[i];
      for (let j = 0; j < S.length; j++) {
        const s = S[j], y = s.b0 * v + s.b1 * x1[j] - s.a1 * y1[j];
        x1[j] = v; y1[j] = y; v = y;
      }
      out[i] = v * g;
    }
    return out;
  }
  reset() { this.x1.fill(0); this.y1.fill(0); }
}
