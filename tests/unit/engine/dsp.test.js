// E1 DSP core: fft, prng, stats, resampler (engine-spec U4, E-27).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fft, rfft, irfft } from '../../../src/engine/dsp/fft.js';
import { mulberry32 } from '../../../src/engine/dsp/prng.js';
import { median, percentile, lineFit, parabolicPeak } from '../../../src/engine/dsp/stats.js';
import { resampleDrift, kaiserSinc } from '../../../src/engine/dsp/resample.js';

const near = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m}: ${a} vs ${b} (tol ${tol})`);

test('fft matches naive DFT and round-trips', () => {
  const n = 128, u = mulberry32(3), x = Float64Array.from({ length: n }, () => u() - 0.5);
  const re = Float64Array.from(x), im = new Float64Array(n);
  fft(re, im);
  for (const k of [0, 1, 7, 63, 64, 100]) {
    let r = 0, i = 0;
    for (let t = 0; t < n; t++) { r += x[t] * Math.cos(-2 * Math.PI * k * t / n); i += x[t] * Math.sin(-2 * Math.PI * k * t / n); }
    near(re[k], r, 1e-12, `re[${k}]`); near(im[k], i, 1e-12, `im[${k}]`);
  }
  fft(re, im, true);
  for (let t = 0; t < n; t++) near(re[t], x[t], 1e-14, 'roundtrip');
});

test('rfft equals complex fft, irfft inverts (incl. zero padding and offset)', () => {
  const u = mulberry32(9);
  for (const n of [2, 4, 16, 1024, 65536]) {
    const x = Float64Array.from({ length: n }, () => u() - 0.5);
    const re = Float64Array.from(x), im = new Float64Array(n); fft(re, im);
    const R = rfft(x, n);
    assert.equal(R.re.length, n / 2 + 1);
    let m = 0; for (let k = 0; k <= n / 2; k++) m = Math.max(m, Math.abs(R.re[k] - re[k]), Math.abs(R.im[k] - im[k]));
    assert.ok(m < 1e-9 * Math.sqrt(n), `rfft n=${n} max err ${m}`);
    const y = irfft(R.re, R.im, n);
    let e = 0; for (let i = 0; i < n; i++) e = Math.max(e, Math.abs(y[i] - x[i]));
    assert.ok(e < 1e-13, `irfft n=${n} err ${e}`);
  }
  const x = Float64Array.from({ length: 10 }, (_, i) => i + 1);
  const R = rfft(x, 16, 2);   // x[2..9] then zeros
  let s = 0; for (let i = 2; i < 10; i++) s += x[i];
  near(R.re[0], s, 1e-12, 'DC with offset');
});

test('mulberry32 matches the spike sequence and is deterministic', () => {
  const a = mulberry32(4242), b = mulberry32(4242);
  for (let i = 0; i < 100; i++) assert.equal(a(), b());
  // reference values of the spike implementation (spike/index.html) for seed 1
  const spike = (s) => { let a2 = s; return () => { a2 |= 0; a2 = a2 + 0x6D2B79F5 | 0; let t = Math.imul(a2 ^ a2 >>> 15, 1 | a2); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
  const r1 = mulberry32(1), r2 = spike(1);
  for (let i = 0; i < 1000; i++) assert.equal(r1(), r2());
});

test('stats helpers', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  near(percentile([1, 2, 3, 4, 5], 10), 1.4, 1e-12, 'p10');
  const f = lineFit([0, 1, 2, 3], [1, 3, 5, 7]);
  near(f.a, 1, 1e-12, 'a'); near(f.b, 2, 1e-12, 'b'); near(f.rms, 0, 1e-12, 'rms');
  const p = parabolicPeak(1, 3, 2); // vertex of the parabola through (-1,1),(0,3),(1,2)
  near(p.offset, 1 / 6, 1e-12, 'offset');
});

test('Kaiser kernel: unity at 0, zero at integers, zero outside ±16', () => {
  near(kaiserSinc(0), 1, 1e-15, 'k(0)');
  for (const x of [1, 2, 5, 15, -3]) near(kaiserSinc(x), 0, 1e-15, `k(${x})`);
  assert.equal(kaiserSinc(16), 0); assert.equal(kaiserSinc(-17.5), 0);
});

test('U4 resampler: sines 1/10/15/20 kHz at ε = 100 ppm within the E-27 budget', () => {
  const fs = 48000, n = 48000, eps = 100e-6, origin = 1000;
  for (const f of [1000, 10000, 15000, 20000]) {
    const w = 2 * Math.PI * f / fs;
    const y = Float64Array.from({ length: n }, (_, i) => Math.sin(w * i));
    const out = resampleDrift(y, eps, origin);
    // least-squares complex gain against the exact resampled sine, away from the edges
    let ss = 0, sc = 0, cc = 0, os = 0, oc = 0;
    const a0 = 200, a1 = n - 2000;
    const ex = (i) => origin + (i - origin) * (1 + eps);
    for (let i = a0; i < a1; i++) {
      const s = Math.sin(w * ex(i)), c = Math.cos(w * ex(i));
      ss += s * s; sc += s * c; cc += c * c; os += out[i] * s; oc += out[i] * c;
    }
    const det = ss * cc - sc * sc, gs = (os * cc - oc * sc) / det, gc = (oc * ss - os * sc) / det;
    const ampDb = 20 * Math.log10(Math.hypot(gs, gc));
    let er = 0, sig = 0;
    for (let i = a0; i < a1; i++) {
      const s = Math.sin(w * ex(i)), c = Math.cos(w * ex(i));
      er += (out[i] - gs * s - gc * c) ** 2; sig += (gs * s + gc * c) ** 2;
    }
    const tvDb = 10 * Math.log10(er / sig);
    assert.ok(Math.abs(ampDb) <= 0.01, `${f} Hz amplitude error ${ampDb} dB`);
    assert.ok(Math.abs(Math.atan2(gc, gs)) < 1e-4, `${f} Hz phase error`);
    assert.ok(tvDb <= -70, `${f} Hz time-varying error ${tvDb.toFixed(1)} dB`);
    console.log(`  U4 ${f} Hz: amplitude ${ampDb.toExponential(2)} dB, time-varying ${tvDb.toFixed(1)} dB`);
  }
});

test('U4 v1.9: 44.1 kHz kernel (32/β10) and 96 kHz kernel (16/β8) within the E-27 budget at 20 kHz, ε = 100 ppm', async () => {
  const { kernelForRate } = await import('../../../src/engine/dsp/resample.js');
  assert.deepEqual(kernelForRate(44100), { halfWidth: 32, beta: 10 });
  assert.deepEqual(kernelForRate(48000), { halfWidth: 16, beta: 8 });
  for (const fs of [44100, 96000]) {
    const n = fs, eps = 100e-6, origin = 1000, kernel = kernelForRate(fs);
    for (const f of [1000, 10000, 15000, 20000]) {
      const w = 2 * Math.PI * f / fs, ex = (i) => origin + (i - origin) * (1 + eps);
      const out = resampleDrift(Float64Array.from({ length: n }, (_, i) => Math.sin(w * i)), eps, origin, kernel);
      let ss = 0, sc = 0, cc = 0, os = 0, oc = 0;
      for (let i = 200; i < n - 2000; i++) { const s = Math.sin(w * ex(i)), c = Math.cos(w * ex(i)); ss += s * s; sc += s * c; cc += c * c; os += out[i] * s; oc += out[i] * c; }
      const det = ss * cc - sc * sc, gs = (os * cc - oc * sc) / det, gc = (oc * ss - os * sc) / det;
      let er = 0, sig = 0;
      for (let i = 200; i < n - 2000; i++) { const s = Math.sin(w * ex(i)), c = Math.cos(w * ex(i)), m = gs * s + gc * c; er += (out[i] - m) ** 2; sig += m * m; }
      const ampDb = 20 * Math.log10(Math.hypot(gs, gc)), tvDb = 10 * Math.log10(er / sig);
      assert.ok(Math.abs(ampDb) <= 0.01 && tvDb <= -70, `${fs} Hz, ${f} Hz: amplitude ${ampDb} dB, time-varying ${tvDb} dB`);
      if (f === 20000) console.log(`  U4 ${fs}: 20 kHz amplitude ${ampDb.toExponential(2)} dB, time-varying ${tvDb.toFixed(1)} dB`);
    }
  }
});
