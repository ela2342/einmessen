// (c) CPU per hop, measured with the engine's own FFT (src/engine/dsp/fft.js), same operation counts as the sims.
import { rfft, irfft } from '../../../src/engine/dsp/fft.js';
const C = 3, M = 4, rnd = (n) => new Float64Array(n).map(() => Math.random() - 0.5);
function time(fn, n) { for (let i = 0; i < 3; i++) fn(); const t0 = performance.now(); for (let i = 0; i < n; i++) fn(); return (performance.now() - t0) / n; }
// (a) Hadamard periodic noise, sliding window: per hop ONE new rfft (the newest clean window; the older M−1 are cached),
//     undo the circular shift (one complex rotation per bin), combine M windows per output (fixed sign matrix), divide by X_c.
{
  const L = 65536, K = L / 2 + 1, y = rnd(L), cache = Array.from({ length: M }, () => ({ re: rnd(K), im: rnd(K) }));
  const Xr = Array.from({ length: C }, () => rnd(K)), Xi = Array.from({ length: C }, () => rnd(K));
  const Hr = Array.from({ length: C }, () => new Float64Array(K)), Hi = Array.from({ length: C }, () => new Float64Array(K));
  const ms = time(() => {
    const Y = rfft(y, L), sh = 12345;
    for (let k = 0; k < K; k++) { const a = -2 * Math.PI * k * sh / L, c = Math.cos(a), s = Math.sin(a); const r = Y.re[k] * c - Y.im[k] * s; Y.im[k] = Y.re[k] * s + Y.im[k] * c; Y.re[k] = r; }
    cache[0] = Y;
    for (let ch = 0; ch < C; ch++) for (let k = 0; k < K; k++) {
      let sr = 0, si = 0; for (let m = 0; m < M; m++) { const g = ((m + ch) & 1) ? -0.25 : 0.25; sr += g * cache[m].re[k]; si += g * cache[m].im[k]; }
      const d = Xr[ch][k] ** 2 + Xi[ch][k] ** 2 + 1e-30; Hr[ch][k] = (sr * Xr[ch][k] + si * Xi[ch][k]) / d; Hi[ch][k] = (si * Xr[ch][k] - sr * Xi[ch][k]) / d;
    }
  }, 40);
  console.log(`(a) Hadamard sliding, L=65536, 3 outputs: ${ms.toFixed(2)} ms per hop -> ${(100 * ms / (1024 / 48)).toFixed(1)} % of one core at a 1024-sample hop (21.3 ms)`);
}
// (b) non-repeating noise, exact least squares, 10 s window, Th=32768 taps per output, warm start, K iterations per hop.
//     Per hop: C rffts of the new played-signal window (size Nf), 1 rfft of the mic window, one residual (A then A^H),
//     and per iteration one A, one A^H and one preconditioner pass (size 2·Th, 3×3 per bin).
{
  const Th = 32768, n = 480000, Nf = 524288, Kf = Nf / 2 + 1, Np = 2 * Th, Kp = Np / 2 + 1;
  const xw = Array.from({ length: C }, () => rnd(n + Th)), yw = rnd(Nf), h = Array.from({ length: C }, () => rnd(Th));
  const Xs = xw.map((v) => rfft(v, Nf)), Pr = rnd(Kp * 9), Pi = rnd(Kp * 9);
  const A = () => { const sr = new Float64Array(Kf), si = new Float64Array(Kf);
    for (let c = 0; c < C; c++) { const Hc = rfft(h[c], Nf); for (let k = 0; k < Kf; k++) { sr[k] += Xs[c].re[k] * Hc.re[k] - Xs[c].im[k] * Hc.im[k]; si[k] += Xs[c].re[k] * Hc.im[k] + Xs[c].im[k] * Hc.re[k]; } }
    return irfft(sr, si, Nf); };
  const AH = (r) => { const R = rfft(r, Nf); const out = [];
    for (let c = 0; c < C; c++) { const gr = new Float64Array(Kf), gi = new Float64Array(Kf);
      for (let k = 0; k < Kf; k++) { gr[k] = Xs[c].re[k] * R.re[k] + Xs[c].im[k] * R.im[k]; gi[k] = Xs[c].re[k] * R.im[k] - Xs[c].im[k] * R.re[k]; }
      out.push(irfft(gr, gi, Nf)); } return out; };
  const P = (g) => { const G = g.map((v) => rfft(v, Np)); const out = [];
    for (let i = 0; i < C; i++) { const zr = new Float64Array(Kp), zi = new Float64Array(Kp);
      for (let j = 0; j < C; j++) for (let k = 0; k < Kp; k++) { const p = (k * 9 + i * 3 + j); zr[k] += Pr[p] * G[j].re[k] - Pi[p] * G[j].im[k]; zi[k] += Pr[p] * G[j].im[k] + Pi[p] * G[j].re[k]; }
      out.push(irfft(zr, zi, Np)); } return out; };
  const perHopFixed = time(() => { for (let c = 0; c < C; c++) rfft(xw[c], Nf); rfft(yw, Nf); AH(A()); }, 5);
  const perIter = time(() => { const r = AH(A()); P(r); }, 5);
  for (const K of [1, 2]) { const ms = perHopFixed + K * perIter;
    console.log(`(b) exact LS, 10 s window, 3 outputs, ${K} iteration(s)/hop: ${ms.toFixed(0)} ms per hop -> ${(100 * ms / 100).toFixed(0)} % of one core at a 0.1 s hop, ${(100 * ms / 21.3).toFixed(0)} % at a 1024-sample hop`); }
  console.log(`    (fixed part ${perHopFixed.toFixed(0)} ms, one iteration ${perIter.toFixed(0)} ms; cold start of ~40 iterations = ${(perHopFixed + 40 * perIter).toFixed(0)} ms)`);
}
// (b') partitioned-block frequency-domain adaptive filter (the cheap continuous alternative): hop B=1024,
//      P=32 partitions × 3 outputs, constrained update (one irfft+rfft per partition and output per hop).
{
  const B = 1024, P = 32, Kb = B + 1, x = rnd(2 * B);
  const W = Array.from({ length: P * C }, () => ({ re: rnd(Kb), im: rnd(Kb) })), Xd = Array.from({ length: P * C }, () => ({ re: rnd(Kb), im: rnd(Kb) }));
  const ms = time(() => {
    for (let c = 0; c < C; c++) rfft(x, 2 * B);
    const sr = new Float64Array(Kb), si = new Float64Array(Kb);
    for (let q = 0; q < P * C; q++) for (let k = 0; k < Kb; k++) { sr[k] += W[q].re[k] * Xd[q].re[k] - W[q].im[k] * Xd[q].im[k]; si[k] += W[q].re[k] * Xd[q].im[k] + W[q].im[k] * Xd[q].re[k]; }
    irfft(sr, si, 2 * B); const E = rfft(x, 2 * B);
    for (let q = 0; q < P * C; q++) { const gr = new Float64Array(Kb), gi = new Float64Array(Kb);
      for (let k = 0; k < Kb; k++) { gr[k] = Xd[q].re[k] * E.re[k] + Xd[q].im[k] * E.im[k]; gi[k] = Xd[q].re[k] * E.im[k] - Xd[q].im[k] * E.re[k]; }
      const g = irfft(gr, gi, 2 * B); g.fill(0, B); const G = rfft(g, 2 * B);
      for (let k = 0; k < Kb; k++) { W[q].re[k] += 0.5 * G.re[k]; W[q].im[k] += 0.5 * G.im[k]; } }
  }, 40);
  console.log(`(b') adaptive filter (FDAF), 3 outputs, 32 partitions: ${ms.toFixed(2)} ms per 1024-sample hop -> ${(100 * ms / 21.3).toFixed(0)} % of one core`);
}
// (c) circularly shifted copies of one sequence: per hop one rfft of the newest L-long window, multiply by the
//     precomputed conj(X)·T/|X|² (one complex multiply per bin, the window's circular shift folded in as a rotation),
//     one irfft, then one rfft per output of its Δ slot (size L/2, the next power of two above Δ = L/3) for its TF.
for (const L of [65536, 131072, 262144]) {
  const K = L / 2 + 1, y = rnd(L), Gr = rnd(K), Gi = rnd(K);
  const ms = time(() => {
    const Y = rfft(y, L), sh = 4321;
    for (let k = 0; k < K; k++) { const a = 2 * Math.PI * k * sh / L, c = Math.cos(a), s = Math.sin(a);
      const r = Y.re[k] * Gr[k] - Y.im[k] * Gi[k], i = Y.re[k] * Gi[k] + Y.im[k] * Gr[k]; Y.re[k] = r * c - i * s; Y.im[k] = r * s + i * c; }
    const h = irfft(Y.re, Y.im, L); const D = Math.floor(L / 3);
    for (let c = 0; c < C; c++) rfft(h.subarray(c * D, (c + 1) * D), L / 2);
  }, 20);
  console.log(`(c) shifted copies, L=${L}, 3 outputs: ${ms.toFixed(2)} ms per hop -> ${(100 * ms / 21.3).toFixed(0)} % of one core at a 1024-sample hop`);
}
