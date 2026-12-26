// Radix-2 complex FFT and real-FFT helpers (float64). Pure, no DOM; runs in Node and browsers.
// Twiddles come from a per-size table of Math.cos/Math.sin (exact per entry, no recurrence drift).
// NOTE: the stimulus generator (stimulus.js, stimulusVersion 1) uses irfft() from this module; its output is
// pinned by a golden SHA-256 test (architecture A18). Any numerical change here changes the stimulus → new version.

const plans = new Map();

function plan(n) {
  let p = plans.get(n);
  if (p) return p;
  if (!(n >= 1) || (n & (n - 1))) throw new Error(`fft: length must be a power of two, got ${n}`);
  const rev = new Uint32Array(n);
  const bits = Math.round(Math.log2(n));
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0, v = i; b < bits; b++, v >>= 1) r = (r << 1) | (v & 1);
    rev[i] = r;
  }
  const half = n >> 1, cos = new Float64Array(Math.max(1, half)), sin = new Float64Array(Math.max(1, half));
  for (let k = 0; k < half; k++) { const a = -2 * Math.PI * k / n; cos[k] = Math.cos(a); sin[k] = Math.sin(a); }
  p = { n, rev, cos, sin };
  plans.set(n, p);
  return p;
}

/**
 * BUG-095: copies of the size-n plan tables (built here if needed), so a plan can be built in the engine worker and
 * handed to another thread (the copies are transferred; this thread's own plan stays intact).
 */
export function fftPlanTables(n) {
  const p = plan(n);
  return { n, rev: p.rev.slice(), cos: p.cos.slice(), sin: p.sin.slice() };
}

/**
 * The size-n plan's twiddles e^(−j2πk/n), k < n/2 (read-only views; callers must not write): e^(−j2πm/n) for any m is
 * (cos[m], sin[m]) for m < n/2 and (−cos[m − n/2], −sin[m − n/2]) above. §14: the per-hop phase rotation without trig calls.
 */
export function twiddles(n) { const p = plan(n); return { cos: p.cos, sin: p.sin }; }

/** BUG-095: whether this thread already has the size-n plan. */
export function hasFftPlan(n) { return plans.has(n); }

/**
 * BUG-095: install plan tables from fftPlanTables(n) built in another thread. Never replaces a cached plan. Checks the
 * shape and a spread of entries against this thread's own formulas (bit reversal, Math.cos/Math.sin); on any mismatch
 * nothing is installed and the plan is built here on first use. → true when the tables were installed.
 */
export function primeFftPlan(t) {
  const n = t?.n;
  if (!(n >= 2) || (n & (n - 1)) || plans.has(n)) return false;
  const half = n >> 1, bits = Math.round(Math.log2(n));
  if (!(t.rev instanceof Uint32Array) || t.rev.length !== n) return false;
  if (!(t.cos instanceof Float64Array) || t.cos.length !== half || !(t.sin instanceof Float64Array) || t.sin.length !== half) return false;
  const stride = Math.max(1, Math.floor(half / 256));
  for (let k = 0; k < half; k += stride) {
    const a = -2 * Math.PI * k / n;
    if (t.cos[k] !== Math.cos(a) || t.sin[k] !== Math.sin(a)) return false;
  }
  for (let i = 0; i < n; i += stride) {
    let r = 0;
    for (let b = 0, v = i; b < bits; b++, v >>= 1) r = (r << 1) | (v & 1);
    if (t.rev[i] !== r) return false;
  }
  plans.set(n, { n, rev: t.rev, cos: t.cos, sin: t.sin });
  return true;
}

/** In-place complex FFT. Forward: X_k = Σ x_n e^(−j2πkn/N). Inverse (inverse=true) includes the 1/N scale. */
export function fft(re, im, inverse = false) {
  const n = re.length;
  if (im.length !== n) throw new Error('fft: re/im length mismatch');
  if (n <= 1) return;
  const { rev, cos, sin } = plan(n);
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  const sgn = inverse ? -1 : 1;
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, step = n / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0, t = 0; k < h; k++, t += step) {
        const wr = cos[t], wi = sgn * sin[t];
        const a = i + k, b = a + h;
        const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  }
  if (inverse) { const s = 1 / n; for (let i = 0; i < n; i++) { re[i] *= s; im[i] *= s; } }
}

/**
 * Real FFT of x (zero-padded or truncated to n, n power of two ≥ 2), optionally starting at x[offset].
 * Returns { re, im } of length n/2 + 1 (bins 0…n/2).
 */
export function rfft(x, n = x.length, offset = 0) {
  const h = n >> 1;
  const zr = new Float64Array(h), zi = new Float64Array(h);
  const avail = Math.max(0, Math.min(n, x.length - offset));
  for (let m = 0; m < h; m++) {
    const i = 2 * m;
    zr[m] = i < avail ? x[offset + i] : 0;
    zi[m] = i + 1 < avail ? x[offset + i + 1] : 0;
  }
  fft(zr, zi, false);
  const { cos, sin } = plan(n);
  const re = new Float64Array(h + 1), im = new Float64Array(h + 1);
  re[0] = zr[0] + zi[0]; im[0] = 0;
  re[h] = zr[0] - zi[0]; im[h] = 0;
  for (let k = 1; k < h; k++) {
    const ar = zr[k], ai = zi[k], br = zr[h - k], bi = -zi[h - k];      // Z[k], conj(Z[h−k])
    const er = 0.5 * (ar + br), ei = 0.5 * (ai + bi);                   // even part
    const or = 0.5 * (ai - bi), oi = -0.5 * (ar - br);                  // odd part = (Z − conj)/(2j)
    const wr = cos[k], wi = sin[k];                                      // e^(−j2πk/n)
    re[k] = er + or * wr - oi * wi;
    im[k] = ei + or * wi + oi * wr;
  }
  return { re, im };
}

/** Inverse of rfft: bins 0…n/2 → real Float64Array of length n (imaginary parts of DC/Nyquist ignored). */
export function irfft(re, im, n = 2 * (re.length - 1)) {
  const h = n >> 1;
  if (re.length < h + 1) throw new Error('irfft: need n/2+1 bins');
  const { cos, sin } = plan(n);
  const zr = new Float64Array(h), zi = new Float64Array(h);
  for (let k = 0; k < h; k++) {
    const ar = re[k], ai = k === 0 ? 0 : im[k];
    const br = re[h - k], bi = h - k === h ? 0 : -im[h - k];             // conj(X[h−k])
    const er = 0.5 * (ar + br), ei = 0.5 * (ai + bi);
    const dr = 0.5 * (ar - br), di = 0.5 * (ai - bi);
    const wr = cos[k], wi = -sin[k];                                     // e^(+j2πk/n)
    const or = dr * wr - di * wi, oi = dr * wi + di * wr;
    zr[k] = er - oi; zi[k] = ei + or;                                    // Z = E + jO
  }
  fft(zr, zi, true);
  const x = new Float64Array(n);
  for (let m = 0; m < h; m++) { x[2 * m] = zr[m]; x[2 * m + 1] = zi[m]; }
  return x;
}

export const isPow2 = (n) => n >= 1 && (n & (n - 1)) === 0;
export const nextPow2 = (n) => { let p = 1; while (p < n) p *= 2; return p; };
