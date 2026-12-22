// Log frequency grid and fractional-octave smoothing on linear FFT bins (display only, not the design smoothing).
// Smoothing is rectangular in bins over [f·2^(−w/2), f·2^(+w/2)] with at least `minBins` bins, evaluated via prefix
// sums (O(bins + grid)). Power is smoothed, never dB (E-36).

/** Log grid fmin…fmax with `ppo` points per octave (inclusive of fmin; last point ≤ fmax). */
export function logGrid(fminHz, fmaxHz, ppo) {
  const n = Math.floor(Math.log2(fmaxHz / fminHz) * ppo + 1e-9) + 1;
  return Float64Array.from({ length: n }, (_, i) => fminHz * Math.pow(2, i / ppo));
}

function prefix(x) {
  const p = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) p[i + 1] = p[i] + x[i];
  return p;
}

/** Bin window [k0, k1] (inclusive) around frequency f for width `oct` octaves, at least minBins wide, clamped. */
export function binWindow(f, oct, df, nBins, minBins = 1, kMin = 0, kMax = nBins - 1) {
  let k0 = Math.ceil(f * Math.pow(2, -oct / 2) / df - 1e-9), k1 = Math.floor(f * Math.pow(2, oct / 2) / df + 1e-9);
  const kc = Math.round(f / df);
  if (k1 - k0 + 1 < minBins) { const h = Math.floor(minBins / 2); k0 = kc - h; k1 = k0 + minBins - 1; }
  k0 = Math.max(kMin, k0); k1 = Math.min(kMax, k1);
  return [k0, k1];
}

/**
 * Smooth one or more per-bin power arrays (same length, bin spacing df) onto grid frequencies `fHz`.
 * Returns an array of Float64Array (one per input), NaN where the window is empty.
 */
export function smoothPowers(arrays, df, fHz, { oct = 1 / 12, minBins = 5, kMin = 0, kMax } = {}) {
  const n = arrays[0].length, km = kMax ?? n - 1;
  const ps = arrays.map(prefix);
  return arrays.map((_, a) => Float64Array.from(fHz, (f) => {
    const [k0, k1] = binWindow(f, oct, df, n, minBins, kMin, km);
    if (k1 < k0) return NaN;
    return (ps[a][k1 + 1] - ps[a][k0]) / (k1 - k0 + 1);
  }));
}

export const smoothPower = (power, df, fHz, opts) => smoothPowers([power], df, fHz, opts)[0];

/** Complex smoothing (re and im separately) onto the grid; returns { re, im }. */
export function smoothComplex(re, im, df, fHz, opts) {
  const [r, i] = smoothPowers([re, im], df, fHz, opts);
  return { re: r, im: i };
}
