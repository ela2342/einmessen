// Small statistics helpers: median, percentile, least-squares line, parabolic peak, robust slope. Pure.

export function median(values) {
  const a = Float64Array.from(values).sort();
  const n = a.length;
  if (!n) return NaN;
  return n % 2 ? a[(n - 1) / 2] : 0.5 * (a[n / 2 - 1] + a[n / 2]);
}

/** Percentile p ∈ [0, 100] with linear interpolation between order statistics (numpy default 'linear'). */
export function percentile(values, p) {
  const a = Float64Array.from(values).sort();
  const n = a.length;
  if (!n) return NaN;
  const pos = (p / 100) * (n - 1), i = Math.floor(pos), f = pos - i;
  return i + 1 < n ? a[i] + f * (a[i + 1] - a[i]) : a[n - 1];
}

/** Weighted least-squares y = a + b·x. Returns { a, b, residuals, rms }. */
export function lineFit(x, y, w = null) {
  const n = x.length;
  let sw = 0, sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { const wi = w ? w[i] : 1; sw += wi; sx += wi * x[i]; sy += wi * y[i]; }
  const mx = sx / sw, my = sy / sw;
  let nu = 0, de = 0;
  for (let i = 0; i < n; i++) { const wi = w ? w[i] : 1; nu += wi * (x[i] - mx) * (y[i] - my); de += wi * (x[i] - mx) ** 2; }
  const b = de > 0 ? nu / de : 0, a = my - b * mx;
  const residuals = new Float64Array(n);
  let s2 = 0;
  for (let i = 0; i < n; i++) { residuals[i] = y[i] - (a + b * x[i]); s2 += residuals[i] ** 2; }
  return { a, b, residuals, rms: Math.sqrt(s2 / Math.max(1, n)) };
}

/**
 * 3-point parabolic interpolation around index i of values v (accessed through get(i), so callers can wrap).
 * Returns { offset ∈ (−0.5, 0.5), value } of the vertex.
 */
export function parabolicPeak(ym1, y0, yp1) {
  const den = ym1 - 2 * y0 + yp1;
  if (!(den < 0) && !(den > 0)) return { offset: 0, value: y0 };
  let offset = 0.5 * (ym1 - yp1) / den;
  if (offset > 0.5) offset = 0.5; else if (offset < -0.5) offset = -0.5;
  return { offset, value: y0 - 0.25 * (ym1 - yp1) * offset };
}

/** Median absolute deviation scaled to σ for Gaussian data. */
export function madSigma(values) {
  const m = median(values);
  return 1.4826 * median(Array.from(values, (v) => Math.abs(v - m)));
}

export function mean(values) {
  let s = 0; for (const v of values) s += v;
  return s / values.length;
}
