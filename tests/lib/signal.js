// Small, dependency-free signal helpers for tests. Independent of src/ on purpose:
// test truth must not be computed with the code under test.

export const db20 = (x) => 20 * Math.log10(Math.max(Math.abs(x), 1e-300));
export const db10 = (x) => 10 * Math.log10(Math.max(x, 1e-300));
export const nextPow2 = (n) => 1 << Math.ceil(Math.log2(Math.max(1, n)));

export function rms(x, start = 0, end = x.length) {
  let s = 0; for (let i = start; i < end; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, end - start));
}
export const rmsDbfs = (x, start, end) => db20(rms(x, start, end));

// In-place iterative radix-2 complex FFT. re/im: Float64Array of power-of-two length.
export function fft(re, im, inverse = false) {
  const n = re.length;
  if (n & (n - 1)) throw new Error('fft: length must be a power of two');
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (inverse ? 2 : -2) * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang), h = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < h; k++) {
        const a = i + k, b = a + h;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

// Spectrum of a real signal, zero-padded to n (power of two). Returns {re, im} of length n/2+1.
export function rspectrum(x, n = nextPow2(x.length)) {
  const re = new Float64Array(n), im = new Float64Array(n);
  re.set(x.length > n ? x.subarray(0, n) : x);
  fft(re, im);
  return { re: re.slice(0, n / 2 + 1), im: im.slice(0, n / 2 + 1), n };
}

// Linear convolution by FFT overlap-add. Returns Float64Array of length x.length + h.length - 1.
export function convolve(x, h) {
  const out = new Float64Array(x.length + h.length - 1);
  const block = nextPow2(h.length), n = 2 * block;
  const H = { re: new Float64Array(n), im: new Float64Array(n) };
  H.re.set(h); fft(H.re, H.im);
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let s = 0; s < x.length; s += block) {
    re.fill(0); im.fill(0);
    re.set(x.subarray(s, Math.min(s + block, x.length)));
    fft(re, im);
    for (let k = 0; k < n; k++) {
      const r = re[k] * H.re[k] - im[k] * H.im[k]; im[k] = re[k] * H.im[k] + im[k] * H.re[k]; re[k] = r;
    }
    fft(re, im, true);
    const m = Math.min(n, out.length - s);
    for (let i = 0; i < m; i++) out[s + i] += re[i];
  }
  return out;
}

// Modified Bessel function I0 (series), for Kaiser windows.
export function besselI0(x) {
  let sum = 1, term = 1;
  for (let k = 1; k < 50; k++) { term *= (x / (2 * k)) ** 2; sum += term; if (term < 1e-17 * sum) break; }
  return sum;
}
