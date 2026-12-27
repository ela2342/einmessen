import { rfft } from '../../../src/engine/dsp/fft.js';
for (const N of [65536, 131072, 262144]) {
  const x = new Float64Array(N).map(() => Math.random() - 0.5);
  for (let i = 0; i < 5; i++) rfft(x, N);            // warm-up
  const n = 40, t0 = performance.now();
  for (let i = 0; i < n; i++) { const X = rfft(x, N); }
  const ms = (performance.now() - t0) / n;
  // per-hop extra: per-output complex divide + exponential average over all bins (3 outputs)
  const K = N / 2 + 1, a = new Float64Array(K * 2), b = new Float64Array(K * 2);
  const t1 = performance.now();
  for (let i = 0; i < n; i++) for (let k = 0; k < K * 2; k++) a[k] = 0.95 * a[k] + 0.05 * b[k];
  const avg = (performance.now() - t1) / n;
  console.log(`N=${N}: rfft ${ms.toFixed(2)} ms, average pass ${avg.toFixed(2)} ms`);
}
