// Band-limited peak refinement. A 3-point parabola on |x| is biased by up to ~0.1 samples for broadband fractional
// delays (S1/S2 need ±0.01). Here x(t) is evaluated exactly as the band-limited continuous signal of its rfft bins
// kLo…kHi, x(t) = (2/L)·Σ Re(X_k·e^(+j2πkt/L)), and |x(t)| is maximised by golden-section search around the sample peak.

/** Continuous band-limited value at time t (samples) from rfft bins kLo…kHi (DC/Nyquist excluded by construction). */
export function bandlimitedAt(re, im, kLo, kHi, L, t) {
  const w = 2 * Math.PI * t / L;
  const cs = Math.cos(w), sn = Math.sin(w);
  let cr = Math.cos(w * kLo), ci = Math.sin(w * kLo), acc = 0;
  for (let k = kLo; k <= kHi; k++) {
    acc += re[k] * cr - im[k] * ci;
    const t2 = cr * cs - ci * sn; ci = cr * sn + ci * cs; cr = t2;
    if (((k - kLo) & 1023) === 1023) { cr = Math.cos(w * (k + 1)); ci = Math.sin(w * (k + 1)); }   // re-anchor the phasor
  }
  return (2 / L) * acc;
}

/**
 * Maximise |x(t)| for t ∈ [t0 − 1, t0 + 1] (t0 = integer sample peak). Returns { t, value (signed x(t)) }.
 */
export function refinePeak(re, im, kLo, kHi, L, t0, iters = 32) {
  const f = (t) => Math.abs(bandlimitedAt(re, im, kLo, kHi, L, t));
  const g = (Math.sqrt(5) - 1) / 2;
  let a = t0 - 1, b = t0 + 1;
  let c = b - g * (b - a), d = a + g * (b - a), fc = f(c), fd = f(d);
  for (let i = 0; i < iters; i++) {
    if (fc > fd) { b = d; d = c; fd = fc; c = b - g * (b - a); fc = f(c); }
    else { a = c; c = d; fc = fd; d = a + g * (b - a); fd = f(d); }
  }
  const t = 0.5 * (a + b);
  return { t, value: bandlimitedAt(re, im, kLo, kHi, L, t) };
}
