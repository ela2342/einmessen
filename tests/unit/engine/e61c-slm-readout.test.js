// E-61c (engine-spec v1.119, BUG-103) + E-61b: the SLM's published readout advances every ≤ 0.2 s (p99) with the cal
// shape G on and off, the total latency is ≤ 0.3 s, the IEC decay slopes are unchanged, and the shorter-hop cal-shape
// filter computes exactly the same linear convolution as before (only released in shorter blocks).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CalShapeFilter, calShapeHop } from '../../../src/engine/live/calshape.js';
import { LiveCore } from '../../../src/engine/live/live.js';
import { parseMicCal } from '../../../src/engine/cal.js';
import { rfft, irfft } from '../../../src/engine/dsp/fft.js';
import { mulberry32 } from '../../lib/rng.js';

const micCal = parseMicCal(readFileSync(new URL('../../fixtures/mic/7161942.txt', import.meta.url), 'latin1'), '7161942.txt');

/** The filter's kernel (the first L taps of the inverse of its stored spectrum). */
function kernelOf(F) { return irfft(F.K.re, F.K.im, F.M).slice(0, F.L); }

test('E-61c: the short-hop filter is the same exact linear convolution (odd chunk sizes, zero history)', () => {
  const fs = 48000, F = new CalShapeFilter(micCal, fs), u = mulberry32(7);
  const n = 3 * fs, x = Float64Array.from({ length: n }, () => u() - 0.5);
  const out = [];
  for (let i = 0; i < n;) { const k = Math.min(n - i, 1 + Math.floor(u() * 5000)); out.push(F.process(x.subarray(i, i + k))); i += k; }
  const y = new Float64Array(out.reduce((s, o) => s + o.length, 0)); let p = 0; for (const o of out) { y.set(o, p); p += o.length; }
  assert.equal(y.length, Math.floor(n / F.H) * F.H, 'released in whole hops, every fed sample eventually');
  const h = kernelOf(F), N = 1 << Math.ceil(Math.log2(n + F.L));            // reference: one big FFT convolution
  const X = rfft(x, N), Hk = rfft(h, N), re = new Float64Array(X.re.length), im = new Float64Array(X.im.length);
  for (let k = 0; k < re.length; k++) { re[k] = X.re[k] * Hk.re[k] - X.im[k] * Hk.im[k]; im[k] = X.re[k] * Hk.im[k] + X.im[k] * Hk.re[k]; }
  const ref = irfft(re, im, N);
  let err = 0, mx = 0; for (let i = 0; i < y.length; i++) { err = Math.max(err, Math.abs(y[i] - ref[i])); mx = Math.max(mx, Math.abs(ref[i])); }
  assert.ok(err < 1e-9 * mx, `max |Δ| ${err} vs peak ${mx}`);
});

test('E-61c: hop ≤ 0.1 s and latency L/2 + hop ≤ 0.3 s at 44.1 / 48 / 96 kHz', () => {
  for (const fs of [44100, 48000, 96000]) {
    const F = new CalShapeFilter(micCal, fs);
    assert.equal(F.H, calShapeHop(fs));
    assert.ok(F.H / fs <= 0.1, `${fs}: hop ${F.H / fs} s`);
    assert.ok(F.latencySamples / fs <= 0.3, `${fs}: latency ${F.latencySamples / fs} s`);
  }
});

/** Steady noise for 8 s, then silence for 6 s, through LiveCore in 4096-frame chunks (as the capture worklet sends). */
function run(withCal, timeWeighting) {
  const fs = 48000, n = 14 * fs, u = mulberry32(3), chunk = 4096, ev = [];
  const core = new LiveCore({ fs, emit: (id, e) => ev.push(e) });
  core.subscribe('slm', { layer: 'slm', weighting: 'A', timeWeighting });
  if (withCal) core.setMicCal(micCal);
  for (let f = 0; f < n; f += chunk) {
    const d = new Float32Array(Math.min(chunk, n - f));
    for (let i = 0; i < d.length; i++) d[i] = f + i < 8 * fs ? 0.05 * (u() - 0.5) : 0;
    core.push(f, d);
  }
  return ev.map((e) => ({ at: e.at, db: e.levelDbfs }));
}

const p99 = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(0.99 * s.length))]; };

for (const g of [true, false]) {
  test(`E-61c: the published readout changes every ≤ 0.2 s (p99), G ${g ? 'on' : 'off'}`, () => {
    for (const tw of ['S', 'F']) {
      const ev = run(g, tw).filter((e) => e.at > 1 && e.at < 7.5);
      const ch = []; for (let i = 1; i < ev.length; i++) if (Math.abs(ev[i].db - ev[i - 1].db) > 1e-9) ch.push(ev[i].at);
      const iv = ch.slice(1).map((t, i) => t - ch[i]);
      assert.ok(iv.length > 20 && p99(iv) <= 0.2, `${tw}: p99 interval ${p99(iv)} s over ${iv.length}`);
    }
  });

  test(`E-61b/E-61c: IEC decay slopes unchanged and the onset after a stop ≤ 0.3 s, G ${g ? 'on' : 'off'}`, () => {
    for (const [tw, rate, lo, hi] of [['S', 10 * Math.log10(Math.E), 3.4, 5.3], ['F', 10 * Math.log10(Math.E) / 0.125, 26, Infinity]]) {
      const ev = run(g, tw);
      const pre = ev.filter((e) => e.at > 7 && e.at < 8).map((e) => e.db).sort((a, b) => a - b)[0];   // the lowest pre-stop reading
      const t3 = ev.find((e) => e.at > 8 && e.db <= pre - 3)?.at;
      // slope: a least-squares line through the published readings between −3 and −23 dB (they are exact at their times;
      // timing two crossings is quantised by the ≈ 85 ms emit interval, too coarse for Fast's ≈ 35 dB/s)
      const pts = ev.filter((e) => e.at > 8 && e.db <= pre - 3 && e.db >= pre - 23);
      assert.ok(t3 && pts.length >= 3, `${tw}: ${pts.length} points`);
      const mt = pts.reduce((s, e) => s + e.at, 0) / pts.length, md = pts.reduce((s, e) => s + e.db, 0) / pts.length;
      const slope = -pts.reduce((s, e) => s + (e.at - mt) * (e.db - md), 0) / pts.reduce((s, e) => s + (e.at - mt) ** 2, 0);
      assert.ok(slope >= lo && slope <= hi, `${tw}: slope ${slope.toFixed(2)} dB/s`);
      assert.ok(Math.abs(slope - rate) <= 0.1 * rate, `${tw}: slope ${slope.toFixed(2)} vs ${rate.toFixed(2)} dB/s`);
      const onset = t3 - 8 - 3 / rate;                                     // readout delay beyond the IEC fall time to −3 dB
      assert.ok(onset <= 0.3, `${tw}: onset delay ${onset.toFixed(3)} s`);
    }
  });
}

/** A 1 kHz tone through LiveCore (A, as published); burst: on for burstS, ending on a chunk boundary (so the published
 *  reading at the burst's end is the true maximum, also with G: its L/2 delay is a whole number of hops). → max reading. */
function tone({ withCal, timeWeighting, burstS = null }) {
  const fs = 48000, chunk = 4096, n = 6 * fs, ev = [];
  const end = 40 * chunk, start = burstS === null ? 0 : end - Math.round(burstS * fs);
  const core = new LiveCore({ fs, emit: (id, e) => ev.push(e) });
  core.subscribe('slm', { layer: 'slm', weighting: 'A', timeWeighting });
  if (withCal) core.setMicCal(micCal);
  for (let f = 0; f < n; f += chunk) {
    const d = new Float32Array(Math.min(chunk, n - f));
    for (let i = 0; i < d.length; i++) { const k = f + i; d[i] = burstS === null || (k >= start && k < end) ? 0.1 * Math.sin(2 * Math.PI * 1000 * k / fs) : 0; }
    core.push(f, d);
  }
  return burstS === null ? ev.filter((e) => e.at > 5).map((e) => e.levelDbfs).reduce((a, b) => a + b) / ev.filter((e) => e.at > 5).length
    : Math.max(...ev.map((e) => e.levelDbfs));
}

for (const g of [true, false]) {
  test(`E-61b tone burst (IEC): 200 ms at 1 kHz reads 10·log10(1 − e^(−T/τ)) below the steady tone, ±1 dB, G ${g ? 'on' : 'off'}`, () => {
    for (const [tw, tau] of [['S', 1], ['F', 0.125]]) {
      const steady = tone({ withCal: g, timeWeighting: tw }), burst = tone({ withCal: g, timeWeighting: tw, burstS: 0.2 });
      const want = 10 * Math.log10(1 - Math.exp(-0.2 / tau));            // S −7.4 dB, F −0.98 dB
      assert.ok(Math.abs(burst - steady - want) <= 1, `${tw}: ${(burst - steady).toFixed(2)} dB vs ${want.toFixed(2)} dB`);
    }
  });
}
