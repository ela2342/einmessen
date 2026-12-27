// E-61d v1.127 (owner decision, AE spec): the REW-compatible wide Z ('Zwide') next to IEC Z (default, unchanged).
// Zwide = the full cal correction (clamp ±20 dB as a guard), a 1st-order high-pass at 2.0 Hz instead of the LR4 at 10 Hz,
// the same BW4 low-pass at 20 kHz; Z only; every reading carries its weighting and band text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calShapeDb, CalShapeFilter, CAL_SHAPE_BANDS } from '../../../src/engine/live/calshape.js';
import { SoundLevelMeter, SLM_WEIGHTINGS, SLM_BAND_TEXT } from '../../../src/engine/live/slm.js';
import { LiveCore } from '../../../src/engine/live/live.js';
import * as engine from '../../../src/engine/index.js';
import { parseMicCal, calDbAt } from '../../../src/engine/cal.js';
import { rfft, irfft } from '../../../src/engine/dsp/fft.js';
import { mulberry32 } from '../../lib/rng.js';

const micCal = parseMicCal(readFileSync(new URL('../../fixtures/mic/7161942.txt', import.meta.url), 'latin1'), '7161942.txt');
const lr4 = (f, fc) => { const r = (f / fc) ** 4; return 20 * Math.log10(r / (1 + r)); };
const bw4 = (f) => -10 * Math.log10(1 + (f / 20000) ** 8);
const hp1 = (f, fc) => -10 * Math.log10(1 + (fc / f) ** 2);
const rel = (f) => calDbAt(micCal, f) - calDbAt(micCal, 1000);

test('E-61d: the IEC band is the unchanged E-61a formula; the wide band is the v1.127 formula', () => {
  assert.deepEqual([...CAL_SHAPE_BANDS], ['iec', 'wide']);
  for (let f = 1; f <= 24000; f *= 1.07) {
    const iec = -Math.max(-12, Math.min(12, rel(f))) + lr4(f, 10) + bw4(f);
    const wide = -Math.max(-20, Math.min(20, rel(f))) + hp1(f, 2) + bw4(f);
    assert.ok(Math.abs(calShapeDb(micCal, f) - iec) < 1e-12, `iec ${f}`);
    assert.ok(Math.abs(calShapeDb(micCal, f, 'iec') - iec) < 1e-12, `iec explicit ${f}`);
    assert.ok(Math.abs(calShapeDb(micCal, f, 'wide') - wide) < 1e-12, `wide ${f}`);
  }
  assert.throws(() => calShapeDb(micCal, 100, 'nope'), /band nope/);
});

test('E-61d: the wide filter realises its band on the 1/6-oct grid (≤ 0.2 dB from 20 Hz, ≤ 1 dB at 4–20 Hz)', () => {
  // as E-61a: the power mean of the bins over each 1/6 oct against the power mean of the band shape
  const fs = 48000, F = new CalShapeFilter(micCal, fs, 'wide'), n = 1 << 18, imp = new Float64Array(n); imp[0] = 1;
  const y = F.process(imp), Y = rfft(y.length >= n ? y.subarray(0, n) : Float64Array.from({ length: n }, (_, i) => y[i] ?? 0), n);
  for (let f = 4; f <= 20000; f *= 2 ** (1 / 6)) {
    const k0 = Math.ceil(f * 2 ** (-1 / 12) * n / fs), k1 = Math.floor(f * 2 ** (1 / 12) * n / fs);
    let a = 0, b = 0, c = 0; for (let k = k0; k <= k1; k++) { a += Y.re[k] ** 2 + Y.im[k] ** 2; b += 10 ** (calShapeDb(micCal, k * fs / n, 'wide') / 10); c++; }
    const got = 10 * Math.log10(a / c), want = 10 * Math.log10(b / c);
    assert.ok(Math.abs(got - want) <= (f >= 20 ? 0.2 : 1.0), `${f.toFixed(1)} Hz: ${got.toFixed(2)} vs ${want.toFixed(2)} dB`);
  }
});

/** A synthetic room at the mic: pink 20 Hz–20 kHz + strong infrasound 1–10 Hz, 2^21 samples (≈ 44 s); → { x, P (bin powers, Σ = mean square) }. */
function infrasoundRoom(fs = 48000, n = 1 << 21) {
  const u = mulberry32(11);
  const w = Float64Array.from({ length: n }, () => u() - 0.5), W = rfft(w, n), P = new Float64Array(W.re.length);
  for (let k = 1; k < W.re.length; k++) {
    const f = k * fs / n, a = f >= 20 && f <= 20000 ? 1 / Math.sqrt(f) : f >= 1 && f < 10 ? 4 / Math.sqrt(f) : 0;
    W.re[k] *= a; W.im[k] *= a;
  }
  W.re[0] = 0; W.im[0] = 0;
  const x = irfft(W.re, W.im, n);
  let ms = 0; for (let i = 0; i < n; i++) ms += x[i] * x[i]; ms /= n;
  const g = 0.02 / Math.sqrt(ms); for (let i = 0; i < n; i++) x[i] *= g;
  let tot = 0;
  for (let k = 1; k < W.re.length; k++) { P[k] = W.re[k] ** 2 + W.im[k] ** 2; tot += P[k]; }
  for (let k = 1; k < P.length; k++) P[k] *= 0.02 ** 2 / tot;
  return { x: Float32Array.from(x), P, n, fs };
}

/** LZeq (dBFS) of the room through LiveCore with the cal, as published, for weighting w. */
function liveLeq(room, w) {
  let last = null; const core = new LiveCore({ fs: room.fs, emit: (id, e) => { last = e; } });
  core.subscribe('m', { layer: 'slm', weighting: w, timeWeighting: 'S' });
  core.setMicCal(micCal);
  for (let f = 0; f < room.n; f += 4096) core.push(f, room.x.subarray(f, Math.min(room.n, f + 4096)));
  return last;
}
const analyticLeq = (room, band) => { let s = 0; for (let k = 1; k < room.P.length; k++) s += room.P[k] * 10 ** (calShapeDb(micCal, k * room.fs / room.n, band) / 10); return 10 * Math.log10(s); };

test('E-61d: on an infrasound room Zwide matches the analytic reference (full cal + HP1 2 Hz) within 0.1 dB; IEC Z its own band', () => {
  const room = infrasoundRoom();
  const zw = liveLeq(room, 'Zwide'), z = liveLeq(room, 'Z');
  const wantW = analyticLeq(room, 'wide'), wantZ = analyticLeq(room, 'iec');
  assert.ok(Math.abs(zw.leqDbfs - wantW) <= 0.1, `Zwide ${zw.leqDbfs.toFixed(2)} vs ${wantW.toFixed(2)} dBFS`);
  assert.ok(Math.abs(z.leqDbfs - wantZ) <= 0.1, `Z ${z.leqDbfs.toFixed(2)} vs ${wantZ.toFixed(2)} dBFS`);
  assert.ok(zw.leqDbfs - z.leqDbfs > 3, `the wide band counts the infrasound: +${(zw.leqDbfs - z.leqDbfs).toFixed(2)} dB`);
  assert.equal(zw.weighting, 'Zwide'); assert.equal(zw.band, '≈ 2 Hz–20 kHz');
  assert.equal(z.weighting, 'Z'); assert.equal(z.band, '10 Hz–20 kHz');
  assert.ok(Math.abs(zw.spl.leqDb - (zw.leqDbfs + zw.splOffsetDb)) < 1e-9, 'the same SPL offset as IEC Z');
});

test('E-61d: A and C are unaffected (no wide variant), every reading tags its weighting + band; Zwide only on the SLM', () => {
  assert.deepEqual([...SLM_WEIGHTINGS], ['A', 'C', 'Z', 'Zwide']);
  for (const w of ['A', 'C', 'Z', 'Zwide']) {
    const m = new SoundLevelMeter({ fs: 48000, weighting: w, timeWeighting: 'F' });
    m.setMicCal(micCal);
    assert.equal(m.g.band, w === 'Zwide' ? 'wide' : 'iec', w);
    const r = m.read();
    assert.equal(r.weighting, w); assert.equal(r.band, SLM_BAND_TEXT[w]);
  }
  assert.throws(() => new SoundLevelMeter({ fs: 48000, weighting: 'Zw' }), /SLM weighting Zw/);
  const core = new LiveCore({ fs: 48000, emit: () => {} });
  assert.throws(() => core.subscribe('r', { layer: 'rta', weighting: 'Zwide' }), (e) => e.code === 'layer-unavailable');
  // without a mic cal both Z variants are the same flat meter (the band lives in the cal shape, E-61a)
  const a = new SoundLevelMeter({ fs: 48000, weighting: 'Z' }), b = new SoundLevelMeter({ fs: 48000, weighting: 'Zwide' });
  const x = Float64Array.from({ length: 48000 }, (_, i) => Math.sin(i / 7) * 0.1);
  a.push(x); b.push(x);
  assert.equal(a.read().levelDbfs, b.read().levelDbfs);
});

test('E-61d: the engine entry exports the SLM weightings and band texts (the UI offers Z wide only from these)', () => {
  assert.equal(engine.SLM_WEIGHTINGS, SLM_WEIGHTINGS);
  assert.equal(engine.SLM_BAND_TEXT, SLM_BAND_TEXT);
  assert.ok(engine.SLM_WEIGHTINGS.includes('Zwide'));
});
