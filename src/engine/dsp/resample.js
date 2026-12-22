// Drift-correction resampler (engine-spec E-27, D-015, v1.9 §0.1): Kaiser-windowed sinc, cutoff at Nyquist.
// 48/96 kHz: half-width 16 (32 taps), β = 8. 44.1 kHz: half-width 32 (64 taps), β = 10 (20 kHz = 0.907 × Nyquist).
// Polyphase table with PHASES phases, linear interpolation between neighbouring phases, float64.

export const HALF_WIDTH = 16;
export const BETA = 8;
export const PHASES = 4096;

/** Kernel for a sample rate (engine-spec v1.9 §0.1). */
export function kernelForRate(fs) {
  return fs === 44100 ? { halfWidth: 32, beta: 10 } : { halfWidth: HALF_WIDTH, beta: BETA };
}

/** Modified Bessel function of the first kind, order 0 (power series; converges fast for |x| ≤ ~30). */
export function besselI0(x) {
  let sum = 1, term = 1;
  const q = (x * x) / 4;
  for (let k = 1; k < 200; k++) {
    term *= q / (k * k);
    sum += term;
    if (term < sum * 1e-17) break;
  }
  return sum;
}

/** Continuous kernel value at offset x (samples). */
export function kaiserSinc(x, halfWidth = HALF_WIDTH, beta = BETA) {
  const ax = Math.abs(x);
  if (ax >= halfWidth) return 0;
  const s = ax < 1e-12 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
  const r = x / halfWidth;
  return s * besselI0(beta * Math.sqrt(1 - r * r)) / besselI0(beta);
}

const tables = new Map();
function getTable(halfWidth, beta) {
  const key = `${halfWidth}|${beta}`;
  let t = tables.get(key);
  if (t) return t;
  const T = 2 * halfWidth;
  t = new Float64Array((PHASES + 1) * T);
  for (let p = 0; p <= PHASES; p++) {
    const f = p / PHASES;
    for (let j = 0; j < T; j++) t[p * T + j] = kaiserSinc(f + (halfWidth - 1) - j, halfWidth, beta);
  }
  tables.set(key, t);
  return t;
}

/** Interpolated value of y at fractional input position t (zero outside the signal). */
export function interpAt(y, t, kernel = null) {
  const hw = kernel?.halfWidth ?? HALF_WIDTH, tab = getTable(hw, kernel?.beta ?? BETA), T = 2 * hw;
  const i0 = Math.floor(t);
  const fp = (t - i0) * PHASES, p = Math.min(PHASES - 1, Math.floor(fp)), a = fp - p;
  const r0 = p * T, r1 = r0 + T, base = i0 - (hw - 1), n = y.length;
  let acc = 0;
  if (base >= 0 && base + T <= n) {
    for (let j = 0; j < T; j++) { const c0 = tab[r0 + j]; acc += y[base + j] * (c0 + a * (tab[r1 + j] - c0)); }
  } else {
    for (let j = 0; j < T; j++) {
      const k = base + j;
      if (k < 0 || k >= n) continue;
      const c0 = tab[r0 + j];
      acc += y[k] * (c0 + a * (tab[r1 + j] - c0));
    }
  }
  return acc;
}

/**
 * Drift correction: out[i] = y(origin + (i − origin)·(1 + eps)), i.e. y′[j] = y(j·(1 + ε)) with j counted from the
 * playback start at index `origin` (E-27). Same length as y; zero where the source position is outside y.
 * eps is dimensionless (ppm·1e-6). kernel: { halfWidth, beta } (default 16/8 = 48/96 kHz). Returns Float64Array.
 */
export function resampleDrift(y, eps, origin = 0, kernel = null) {
  const n = y.length, out = new Float64Array(n), ratio = 1 + eps, hw = kernel?.halfWidth ?? HALF_WIDTH;
  for (let i = 0; i < n; i++) {
    const t = origin + (i - origin) * ratio;
    if (t <= -hw || t >= n + hw) continue;
    out[i] = interpAt(y, t, kernel);
  }
  return out;
}
