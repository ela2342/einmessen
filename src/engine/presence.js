// E-70c (engine-spec v1.43…v1.45, AD §40 EC-1): "signal present" by a band-limited matched filter, not by energy.
// The mic window is cross-correlated with the PLAYED stimulus of this channel (incl. the gain envelope) inside a band;
// present = correlation peak ≥ 15 dB over the correlation RMS (as E-19). The coherent band level C (dBFS) is the power of
// the mic component that is correlated with the stimulus, from the peak: room noise and music (uncorrelated) don't
// contribute. Pure; Node and browser.

import { rfft, irfft, fft } from './dsp/fft.js';

export const PRESENCE_PEAK_DB = 15;                                   // as E-19
export const PRESENCE_WINDOW_S = 2;                                   // the last 2 s of mic
export const PRESENCE_MAX_LAG_S = 1.5;                                // AE v1.51: output → mic delay searched (DAW FIR pre-delay + device; as E-19)
export const IDENTITY_LOW_HZ = Object.freeze([40, 120]), IDENTITY_HIGH_HZ = Object.freeze([1000, 4000]);   // A0 identity bands
const nextPow2 = (n) => 1 << Math.ceil(Math.log2(n));

/**
 * y: mic samples of program frames [a, b) (Float32Array/Float64Array, length b − a); refAt(k) → the played sample at program
 * frame k (0 before the program), or { fill(k0, out) } writing frames k0 … k0 + out.length − 1 at once (faster). bands: { name: [f1, f2] }. → { [name]: { present, peakDb (peak/RMS), levelDbfs (coherent),
 * lagFrames } }. One forward FFT of each signal, one inverse per band.
 */
export function bandPresence(y, a, refAt, fs, bands, { maxLagS = PRESENCE_MAX_LAG_S } = {}) {
  const n = y.length, M = Math.round(maxLagS * fs), N = nextPow2(n + M);
  const xr = new Float64Array(N);                                       // xr[j] = played sample at frame a − M + j
  if (typeof refAt === 'function') for (let j = 0; j < n + M; j++) xr[j] = refAt(a - M + j);
  else refAt.fill(a - M, xr.subarray(0, n + M));
  const yy = new Float64Array(N); for (let i = 0; i < n; i++) yy[i] = y[i];
  const X = rfft(xr, N), Y = rfft(yy, N), K = N / 2 + 1, df = fs / N;
  // broadband energy of the reference: total and per alignment (prefix sums), to scale the band energy to the overlap
  const pre = new Float64Array(n + M + 1); for (let j = 0; j < n + M; j++) pre[j + 1] = pre[j] + xr[j] * xr[j];
  const eTot = pre[n + M];
  const out = {};
  for (const [name, [f1, f2]] of Object.entries(bands)) {
    const re = new Float64Array(K), im = new Float64Array(K);
    let ex = 0;                                                         // band energy of the reference over the mic's span
    for (let k = Math.max(1, Math.ceil(f1 / df)); k <= Math.min(K - 1, Math.floor(f2 / df)); k++) {
      // conj(X)·Y → r[m] = Σ_j xr[j]·y[j + m] (circular); lag τ (mic later by τ) ↔ m = τ − M
      re[k] = X.re[k] * Y.re[k] + X.im[k] * Y.im[k]; im[k] = X.re[k] * Y.im[k] - X.im[k] * Y.re[k];
      ex += 2 * (X.re[k] ** 2 + X.im[k] ** 2) / N;
    }
    // the correlation's analytic envelope on an 8× coarser lag grid (complex inverse FFT of N/8 over the band's bins,
    // every band ≤ fs/8): 4× cheaper per band than the full-rate inverse; the envelope is smooth, so the coarse grid keeps
    // its peak (team-lead: ≤ one ladder check per task, < 50 ms). Bands above fs/8 use the full-rate real correlation.
    const D8 = 8, Nd = N / D8, coarse = f2 < 0.95 * fs / D8;
    let pk = 0, pkAt = 0, ss = 0, cnt = 0, lag = 0, pkLevel = null;   // pkLevel: the refined peak, for the LEVEL only
    if (coarse) {
      const zr = new Float64Array(Nd), zi = new Float64Array(Nd), sc = 2 / D8;   // z = (Nd/N)·Σ 2·C_k·e^(+j…) (fft's 1/Nd)
      for (let k = 1; k < Math.min(K, Nd); k++) { zr[k] = re[k] * sc; zi[k] = im[k] * sc; }
      fft(zr, zi, true);
      const env = [];
      for (let j = 0; D8 * j <= M; j++) {                                // τ = M − 8j ↔ coarse index (Nd − j) mod Nd
        const m = (Nd - j) % Nd, v = Math.hypot(zr[m], zi[m]);
        env.push([M - D8 * j, v]); ss += v * v / 2; cnt++;               // |z|² = r² + r̂²: E|z|² = 2·E r²
        if (v > Math.abs(pk)) { pk = v; pkAt = M - D8 * j; }
      }
      env.sort((p, q) => p[0] - q[0]);
      // AE (step c): the coarse grid samples the envelope's peak up to 4 frames off (≈ 1.4 dB low for the main band,
      // moving with the fractional delay and the clock drift): for the LEVEL, the full-rate envelope is evaluated directly
      // at every frame within ±8 of the coarse peak (z(m) = (2/N)·Σ_band C_k·e^(+j2πkm/N), m = τ − M); presence and the
      // delay keep the coarse values (never easier)
      {
        const k1 = Math.max(1, Math.ceil(f1 / df)), k2 = Math.min(K - 1, Math.floor(f2 / df));
        let best = 0;
        for (let tau = Math.max(0, pkAt - D8 + 1); tau <= Math.min(M, pkAt + D8 - 1); tau++) {
          const m = tau - M, w = 2 * Math.PI * m / N, wr = Math.cos(w), wi = Math.sin(w);
          let pr = Math.cos(w * k1), pi = Math.sin(w * k1), sr = 0, si = 0;
          for (let k = k1; k <= k2; k++) {
            sr += re[k] * pr - im[k] * pi; si += re[k] * pi + im[k] * pr;
            const t = pr * wr - pi * wi; pi = pr * wi + pi * wr; pr = t;
          }
          const v = 2 * Math.hypot(sr, si) / N;
          if (v > best) best = v;
        }
        if (best > pk) pkLevel = best;
      }
      lag = pkAt;
      for (let i = 0; i < env.length && env[i][0] < pkAt; i++) {
        const v = env[i][1];
        if (v >= pk * Math.pow(10, -3 / 20) && v >= (env[i - 1]?.[1] ?? 0) && v >= (env[i + 1]?.[1] ?? 0)) { lag = env[i][0]; break; }
      }
    } else {
      const r = irfft(re, im, N);
      for (let tau = 0; tau <= M; tau++) {
        const v = r[(tau - M + N) % N]; ss += v * v; cnt++;
        if (Math.abs(v) > Math.abs(pk)) { pk = v; pkAt = tau; }
      }
      // the stimulus is periodic (L ≈ 1.37 s < the 1.5 s lag search): the delay is the EARLIEST peak within 3 dB of the
      // largest (as E-19 v1.27); the level comes from the largest (the true alignment matches the envelope best)
      lag = pkAt;
      for (let tau = 0; tau < pkAt; tau++) {
        const v = Math.abs(r[(tau - M + N) % N]);
        if (v >= Math.abs(pk) * Math.pow(10, -3 / 20) && v >= Math.abs(r[(tau - 1 - M + N) % N]) && v >= Math.abs(r[(tau + 1 - M + N) % N])) { lag = tau; break; }
      }
    }
    const rms = Math.sqrt(ss / Math.max(cnt, 1));
    const peakDb = rms > 0 ? 20 * Math.log10(Math.abs(pk) / rms) : -Infinity;
    const eOv = pre[M - pkAt + n] - pre[M - pkAt];                       // broadband reference energy facing y at the peak
    const exOv = eTot > 0 ? ex * eOv / eTot : 0;                         // the band's share of it (stationary pink spectrum)
    const pkL = pkLevel ?? pk;
    const levelDbfs = exOv > 0 && pkL !== 0 ? 10 * Math.log10((pkL * pkL) / (exOv * n)) : -Infinity;   // P_coh = g²·Ex/n, g = peak/Ex
    // v1.125 (1): an absent band's coherent level is bounded by its detection limit — the level a correlation peak would have
    // at Z = PRESENCE_PEAK_DB in this window (correlation RMS × 10^(15/20), in the same units as levelDbfs)
    const limDbfs = exOv > 0 && rms > 0 ? 10 * Math.log10((rms * Math.pow(10, PRESENCE_PEAK_DB / 20)) ** 2 / (exOv * n)) : Infinity;
    out[name] = { present: peakDb >= PRESENCE_PEAK_DB, peakDb, levelDbfs, limDbfs, lagFrames: lag };
  }
  return out;
}

/**
 * v1.125 (1): bounds on D = C(40–120 Hz) − C(1–4 kHz) when a band is absent (its C ≤ its detection limit): → { lo, hi }
 * (−∞ / +∞ = unbounded), or null when both bands are absent. Both present → lo = hi = D.
 */
export function identityBounds(pres) {
  const lo = pres.low, hi = pres.high;
  if (!lo?.present && !hi?.present) return null;
  if (lo?.present && hi?.present) { const d = lo.levelDbfs - hi.levelDbfs; return { lo: d, hi: d }; }
  if (lo?.present) return { lo: lo.levelDbfs - (hi?.limDbfs ?? Infinity), hi: Infinity };   // HF absent: D ≥ C_low − C_high,lim
  return { lo: -Infinity, hi: (lo?.limDbfs ?? Infinity) - hi.levelDbfs };                   // LF absent: D ≤ C_low,lim − C_high
}

/** The ladder's identity metric D = C(40–120 Hz) − C(1–4 kHz) on coherent levels (absent band → ±∞ side). */
export function identityDb(pres) {
  const lo = pres.low, hi = pres.high;
  const l = lo?.present ? lo.levelDbfs : -Infinity, h = hi?.present ? hi.levelDbfs : -Infinity;
  if (l === -Infinity && h === -Infinity) return null;
  return l - h;
}
