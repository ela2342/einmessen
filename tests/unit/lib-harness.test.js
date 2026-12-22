// Self-tests of the test harness (tests/lib). If these fail, no other result can be trusted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32, gaussian } from '../lib/rng.js';
import { fft, rspectrum, convolve, rms, db20 } from '../lib/signal.js';
import { close, allClose } from '../lib/approx.js';
import { fracDelayIR, renderRoom } from '../lib/sim-room.js';

test('rng is deterministic per seed and differs between seeds', () => {
  const a = mulberry32(42), b = mulberry32(42), c = mulberry32(43);
  const xa = Array.from({ length: 5 }, a), xb = Array.from({ length: 5 }, b), xc = Array.from({ length: 5 }, c);
  assert.deepEqual(xa, xb);
  assert.notDeepEqual(xa, xc);
  const g = gaussian(1); let s = 0, s2 = 0; const n = 200000;
  for (let i = 0; i < n; i++) { const v = g(); s += v; s2 += v * v; }
  close(s / n, 0, 0.01, 'gaussian mean'); close(s2 / n, 1, 0.01, 'gaussian variance');
});

test('fft matches a naive DFT and inverts', () => {
  const n = 64, u = mulberry32(7), x = Float64Array.from({ length: n }, () => u() - 0.5);
  const re = Float64Array.from(x), im = new Float64Array(n); fft(re, im);
  for (const k of [0, 1, 5, 31, 32, 63]) {
    let r = 0, i = 0;
    for (let t = 0; t < n; t++) { r += x[t] * Math.cos(-2 * Math.PI * k * t / n); i += x[t] * Math.sin(-2 * Math.PI * k * t / n); }
    close(re[k], r, 1e-12, `re[${k}]`); close(im[k], i, 1e-12, `im[${k}]`);
  }
  fft(re, im, true); allClose(re, x, 1e-14, 'round trip');
});

test('convolve equals direct convolution', () => {
  const u = mulberry32(3), x = Float64Array.from({ length: 1000 }, () => u() - 0.5), h = Float64Array.from({ length: 77 }, () => u() - 0.5);
  const y = convolve(x, h), d = new Float64Array(x.length + h.length - 1);
  for (let i = 0; i < x.length; i++) for (let j = 0; j < h.length; j++) d[i + j] += x[i] * h[j];
  allClose(y, d, 1e-12, 'convolution');
});

test('fracDelayIR is a flat fractional delay up to 0.8 Nyquist', () => {
  const d = 100.37, h = fracDelayIR(d, 0.5), S = rspectrum(h, 4096);
  for (let k = 1; k <= 0.8 * 2048; k += 37) {
    const w = 2 * Math.PI * k / 4096, mag = Math.hypot(S.re[k], S.im[k]);
    close(db20(mag / 0.5), 0, 0.01, `|H| dB at bin ${k}`);
    const ph = Math.atan2(S.im[k], S.re[k]), err = Math.atan2(Math.sin(ph + w * d), Math.cos(ph + w * d));
    close(err, 0, 1e-3, `phase error rad at bin ${k}`);
  }
});

test('renderRoom: integer delay without drift is exact; noise has the requested RMS', () => {
  const u = mulberry32(11), x = Float64Array.from({ length: 4000 }, () => u() - 0.5);
  const h = new Float64Array(11); h[10] = 0.5;
  const { mic, clean, noise } = renderRoom({ stimuli: [x], irs: [h], noise: { rms: 1e-3, seed: 5 } });
  for (let i = 0; i < x.length; i++) close(clean[i + 10], 0.5 * x[i], 1e-14, `sample ${i}`);  // FFT convolution: exact to rounding
  close(rms(noise), 1e-3, 1e-12, 'noise rms');
  close(mic[500], clean[500] + noise[500], 1e-15, 'mic = clean + noise');
});

test('renderRoom: drift resamples the mic clock (positive ppm = lag grows)', () => {
  const n = 48000, f = 100, x = Float64Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * f * i / 48000));
  const ppm = 50, { clean } = renderRoom({ stimuli: [x], irs: [Float64Array.of(1)], ppm, length: n - 100 });
  for (const i of [1000, 20000, 40000]) {
    const t = i * (1 - ppm * 1e-6);
    close(clean[i], Math.sin(2 * Math.PI * f * t / 48000), 1e-5, `sample ${i}`);
  }
});

test('renderRoom: drift resampling is accurate up to 20 kHz (simulator must beat the engine, engine-spec §8.1)', () => {
  const n = 16384;
  for (const f of [1000, 10000, 15000, 20000]) {
    const x = Float64Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * f * i / 48000));
    const ppm = 100, { clean } = renderRoom({ stimuli: [x], irs: [Float64Array.of(1)], ppm, length: n - 200 });
    let e = 0, s = 0;
    for (let i = 2000; i < n - 2000; i++) {
      const t = i * (1 - ppm * 1e-6), d = clean[i] - Math.sin(2 * Math.PI * f * t / 48000);
      e += d * d; s += 0.5;
    }
    const errDb = 10 * Math.log10(e / s);
    assert.ok(errDb < -100, `${f} Hz: resampling error ${errDb.toFixed(1)} dB re signal (need < -100 dB)`);
  }
});

test('renderRoom: clock slips drop or insert samples from a given index', () => {
  const x = Float64Array.from({ length: 1000 }, (_, i) => i + 1);
  const one = Float64Array.of(1);
  const lost = renderRoom({ stimuli: [x], irs: [one], slips: [{ at: 500, samples: 3 }], length: 990 }).clean;
  assert.equal(lost[499], 500); assert.equal(lost[500], 504);
  const ins = renderRoom({ stimuli: [x], irs: [one], slips: [{ at: 500, samples: -2 }], length: 990 }).clean;
  assert.equal(ins[499], 500); assert.equal(ins[500], 499); assert.equal(ins[502], 501);
});

test('renderRoom: resampling accuracy at 44.1 and 96 kHz up to 20 kHz (engine-spec S17, D-035)', () => {
  for (const fs of [44100, 96000]) {
    const n = 16384;
    for (const f of [1000, 15000, 20000]) {
      const x = Float64Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * f * i / fs));
      const ppm = 100, { clean } = renderRoom({ stimuli: [x], irs: [Float64Array.of(1)], ppm, length: n - 200 });
      let e = 0, s = 0;
      for (let i = 2000; i < n - 2000; i++) { const d = clean[i] - Math.sin(2 * Math.PI * f * i * (1 - ppm * 1e-6) / fs); e += d * d; s += 0.5; }
      const errDb = 10 * Math.log10(e / s);
      assert.ok(errDb < -100, `${fs} Hz, ${f} Hz: resampling error ${errDb.toFixed(1)} dB (need < -100 dB)`);
    }
  }
});
