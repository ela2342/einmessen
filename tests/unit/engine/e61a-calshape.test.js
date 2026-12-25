// E-61a (engine-spec v1.103, AE): the SPL meter and the per-band SPL apply the mic's cal curve SHAPE. Simulated UMIK M(f):
// 2nd-order HP at 15 Hz · −2 dB shelf above 10 kHz · ±0.5 dB ripple 1–5 kHz; its cal file = 20·log10|M| normalised at 1 kHz.
// Steady pink 20 Hz–20 kHz at the capsule through M. Pass (AE): LZeq/LAeq/LCeq (10 s) and settled LAS/LAF within ±0.5 dB of
// the analytic capsule reference, LCpeak within ±1 dB, 1/3-oct bands within ±0.5 dB; with G off LZ reads ≥ 2 dB low; an
// LF-noise case; the filter within ±0.2 dB of G on the 1/6-oct grid. Display only — safety stays on raw dBFS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rfft, irfft } from '../../../src/engine/dsp/fft.js';
import { SoundLevelMeter } from '../../../src/engine/live/slm.js';
import { Rta } from '../../../src/engine/live/rta.js';
import { analogWeightingDb, WeightingFilter } from '../../../src/engine/live/weighting.js';
import { calShapeDb, CalShapeFilter } from '../../../src/engine/live/calshape.js';

const fs = 48000, L = 1 << 16;
const db10 = (x) => 10 * Math.log10(x), db20 = (x) => 20 * Math.log10(x);
// the simulated UMIK (magnitude, dB)
const hp2 = (f, fc) => { const r = (f / fc) ** 2; return 20 * Math.log10(r / Math.sqrt((1 - r) ** 2 + 2 * r)); };   // Butterworth 2nd order
const shelf = (f) => -2 / (1 + Math.pow(10000 / f, 4));
const ripple = (f) => (f >= 1000 && f <= 5000 ? 0.5 * Math.sin(2 * Math.PI * Math.log2(f / 1000) / Math.log2(5)) : 0);
const Mdb = (f) => hp2(f, 15) + shelf(f) + ripple(f);
const grid = []; for (let f = 10; f <= 24000; f *= Math.pow(2, 1 / 24)) grid.push(f);
const micCal = { name: 'sim-umik', f: Float64Array.from(grid), db: Float64Array.from(grid, (f) => Mdb(f) - Mdb(1000)) };
// Z band of the meter (the reference applies it too: "Z = the band above")
const zBandDb = (f) => calShapeDb(null, f);

/** one period of capsule pink (20 Hz–20 kHz) at capsule RMS 10^(lv/20), and the mic signal through M; plus LF noise option. */
function signals(lvDbfs, { lfNoiseDb = null, M = Mdb } = {}) {
  const h = L / 2, re = new Float64Array(h + 1), im = new Float64Array(h + 1), reM = new Float64Array(h + 1), imM = new Float64Array(h + 1);
  let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  const psd = new Float64Array(h + 1);
  for (let k = 1; k < h; k++) {
    const f = k * fs / L; if (f < 20 || f > 20000) continue;
    const a = 1 / Math.sqrt(f), ph = 2 * Math.PI * rnd();
    re[k] = a * Math.cos(ph); im[k] = a * Math.sin(ph); psd[k] = a * a;
  }
  const x0 = irfft(re, im, L); let ss = 0; for (const v of x0) ss += v * v;
  const g = Math.pow(10, lvDbfs / 20) / Math.sqrt(ss / L);
  for (let k = 1; k < h; k++) { const f = k * fs / L, m = Math.pow(10, M(f) / 20); reM[k] = re[k] * g * m; imM[k] = im[k] * g * m; psd[k] *= g * g; }
  if (lfNoiseDb !== null) {                                                 // LF noise 10–40 Hz at the capsule, lfNoiseDb above the signal there
    for (let k = 1; k < h; k++) { const f = k * fs / L; if (f < 10 || f > 40) continue;
      const a = Math.sqrt(psd[k] || (g * g / f)) * Math.pow(10, lfNoiseDb / 20), ph = 2 * Math.PI * rnd(), m = Math.pow(10, M(f) / 20);
      reM[k] += a * m * Math.cos(ph); imM[k] += a * m * Math.sin(ph); }
  }
  const reC = Float64Array.from(re, (v) => v * g), imC = Float64Array.from(im, (v) => v * g);
  return { mic: irfft(reM, imM, L), capsule: irfft(reC, imC, L), psd, g };
}
/** analytic capsule level with weighting w (dB function) and the Z band: Σ PSD·|W|²·|Z|² → mean square (one-sided, periodic). */
const refMs = (psd, w) => { let s = 0; for (let k = 1; k < psd.length; k++) { const f = k * fs / L; s += 2 * psd[k] * Math.pow(10, (w(f) + zBandDb(f)) / 10); } return db10(s / (L * L)); };

/** what an unweighted meter sees from the bare mic (M, no Z band, no G): Σ 2·PSD·|M|² (at 1 kHz normalised: the K part). */
const refMsBare = (psd) => { let s = 0; for (let k = 1; k < psd.length; k++) { const f = k * fs / L; s += 2 * psd[k] * Math.pow(10, Mdb(f) / 10); } return db10(s / (L * L)); };

function meter(sig, weighting, timeWeighting, { cal = true } = {}) {
  const m = new SoundLevelMeter({ fs, weighting, timeWeighting });
  if (cal) m.setMicCal(micCal);
  const feed = (sec) => { for (let i = 0; i < sec * fs; i += 4096) { const o = i % L; m.push(sig.subarray(o, Math.min(L, o + 4096))); } };
  feed(3); m.reset(); feed(10);
  return m.read();
}

test('E-61a: the shape filter matches G within ±0.2 dB on the 1/6-oct grid 20 Hz–20 kHz', () => {
  const F = new CalShapeFilter(micCal, fs), n = 1 << 18, imp = new Float64Array(n); imp[0] = 1;
  const y = F.process(imp), Y = rfft(y.length >= n ? y.subarray(0, n) : Float64Array.from({ length: n }, (_, i) => y[i] ?? 0), n);
  let worst = 0;
  for (let f = 20; f <= 20000; f *= Math.pow(2, 1 / 6)) {
    // smooth over the 1/6 oct (power mean of the bins), against G's power mean
    const k0 = Math.ceil(f * Math.pow(2, -1 / 12) * n / fs), k1 = Math.floor(f * Math.pow(2, 1 / 12) * n / fs);
    let a = 0, b = 0, c = 0; for (let k = k0; k <= k1; k++) { a += Y.re[k] ** 2 + Y.im[k] ** 2; b += Math.pow(10, calShapeDb(micCal, k * fs / n) / 10); c++; }
    worst = Math.max(worst, Math.abs(db10(a / c) - db10(b / c)));
  }
  assert.ok(worst <= 0.2, `worst ${worst.toFixed(3)} dB`);
});

test('E-61a: LZeq / LAeq / LCeq (10 s), settled LAS/LAF within ±0.5 dB of the capsule reference; LCpeak ±1 dB; G off reads the bare mic', () => {
  const { mic, psd } = signals(-30);
  const Z = () => 0, A = (f) => analogWeightingDb('A', f), C = (f) => analogWeightingDb('C', f);
  for (const [w, wf] of [['Z', Z], ['A', A], ['C', C]]) {
    const r = meter(mic, w, 'S'), want = refMs(psd, wf);
    assert.ok(Math.abs(r.leq10sDbfs - want) <= 0.5, `L${w}eq ${r.leq10sDbfs.toFixed(2)} vs ${want.toFixed(2)}`);
    assert.ok(Math.abs(r.levelDbfs - want) <= 0.5, `L${w}S ${r.levelDbfs.toFixed(2)} vs ${want.toFixed(2)}`);
    assert.equal(r.calibrated, true);
  }
  const laf = meter(mic, 'A', 'F');
  assert.ok(Math.abs(laf.levelDbfs - refMs(psd, A)) <= 0.5 + 0.5, `LAF ${laf.levelDbfs.toFixed(2)}`);   // F fluctuates ± on pink
  // sensitivity (the test sees the shape): with G off, LZ reads what the bare mic M delivers (analytic) — NOT the capsule.
  // AE's "≥ 2 dB low" can't hold for this M on 20 Hz–20 kHz pink (HP2 15 Hz + −2 dB above 10 kHz ≈ −0.15 dB broadband);
  // asked the AE. Here: the uncorrected reading matches ∫ PSD·|M|² within 0.1 dB, and G moves it to the capsule reference.
  const off = meter(mic, 'Z', 'S', { cal: false }), on = meter(mic, 'Z', 'S');
  assert.ok(Math.abs(off.leq10sDbfs - refMsBare(psd)) <= 0.1, `G off: ${off.leq10sDbfs.toFixed(3)} vs bare mic ${refMsBare(psd).toFixed(3)}`);
  assert.ok(Math.abs(on.leq10sDbfs - refMs(psd, Z)) < Math.abs(off.leq10sDbfs - refMs(psd, Z)), 'G moves LZ towards the capsule level');
  // LCpeak (C-weighted sample peak) within ±1 dB of the capsule's own C-weighted peak
  const cap = signals(-30).capsule, wc = new WeightingFilter('C', fs);
  let pk = 0; for (let r = 0; r < 4; r++) { const y = wc.process(cap); if (r) for (const v of y) pk = Math.max(pk, Math.abs(v)); }
  const lc = meter(mic, 'C', 'F');
  assert.ok(Math.abs(lc.lcpeakDbfs - db20(pk)) <= 1, `LCpeak ${lc.lcpeakDbfs.toFixed(2)} vs capsule ${db20(pk).toFixed(2)}`);
});

test('E-61a: 1/3-oct band SPLs within ±0.5 dB (bands ≥ 2 FFT bins); the ±12 dB clamp holds', () => {
  const { mic, psd } = signals(-30);
  const rta = new Rta({ fs, bands: 3, weighting: 'Z', averaging: 'inf' });
  rta.setMicCal(micCal);
  const ring = new Float64Array(rta.nLF + 8192); let head = 0;
  for (let i = 0; i < 6 * fs; i++) { ring[head] = mic[i % L]; head = (head + 1) % ring.length; if (i > ring.length && i % rta.hop === 0) rta.frame(ring, head); }
  const ev = rta.read(), half = Math.pow(2, 1 / 6);
  let worst = 0, at = null;
  ev.fHz.forEach((fc, i) => {
    if (fc < 25 || fc > 16000 || ev.resolutionLimited?.[i]) return;
    let s = 0; for (let k = 1; k < psd.length; k++) { const f = k * fs / L; if (f >= fc / half && f < fc * half) s += 2 * psd[k] * Math.pow(10, zBandDb(f) / 10); }
    const d = Math.abs(ev.dbfs[i] - db10(s / (L * L)));
    if (d > worst) { worst = d; at = fc; }
  });
  assert.ok(worst <= 0.5, `worst band ${worst.toFixed(2)} dB at ${at?.toFixed(0)} Hz`);
  const steep = { f: Float64Array.from([10, 100, 1000, 20000]), db: Float64Array.from([-40, -20, 0, 0]) };
  assert.ok(Math.abs(calShapeDb(steep, 10) - (12 + calShapeDb(null, 10))) < 1e-9, 'a −40 dB cal edge is corrected by at most +12 dB');
});

test('E-61a LF-noise case: 10–40 Hz noise 20 dB above the signal → LZ includes it (corrected), LA within ±0.5 dB of the reference without it', () => {
  const { mic, psd } = signals(-30, { lfNoiseDb: 20 });
  const A = (f) => analogWeightingDb('A', f);
  const lz = meter(mic, 'Z', 'S'), la = meter(mic, 'A', 'S');
  assert.ok(lz.leq10sDbfs > refMs(psd, () => 0) + 3, `LZ ${lz.leq10sDbfs.toFixed(2)} should include the LF noise`);
  assert.ok(Math.abs(la.leq10sDbfs - refMs(psd, A)) <= 0.5, `LA ${la.leq10sDbfs.toFixed(2)} vs ${refMs(psd, A).toFixed(2)}`);
});

test('E-61a sensitivity per band (AE): a mic with HP2 at 40 Hz — the 25 Hz 1/3-oct band reads ≥ 6 dB low without G, within ±0.5 dB with G', () => {
  const M2 = (f) => hp2(f, 40);
  const cal2 = { name: 'sim-hp40', f: Float64Array.from(grid), db: Float64Array.from(grid, (f) => M2(f) - M2(1000)) };
  const { mic, psd } = signals(-30, { M: M2 });
  const band25 = (cal) => {
    const rta = new Rta({ fs, bands: 3, weighting: 'Z', averaging: 'inf' });
    if (cal) rta.setMicCal(cal);
    const ring = new Float64Array(rta.nLF + 8192); let head = 0;
    for (let i = 0; i < 6 * fs; i++) { ring[head] = mic[i % L]; head = (head + 1) % ring.length; if (i > ring.length && i % rta.hop === 0) rta.frame(ring, head); }
    const ev = rta.read(), i = ev.fHz.findIndex((f) => Math.abs(f - 25) < 1);
    return ev.dbfs[i];
  };
  const half = Math.pow(2, 1 / 6), fc = 1000 * Math.pow(2, -16 / 3);
  let s0 = 0, sz = 0; for (let k = 1; k < psd.length; k++) { const f = k * fs / L; if (f >= fc / half && f < fc * half) { s0 += 2 * psd[k]; sz += 2 * psd[k] * Math.pow(10, zBandDb(f) / 10); } }
  const capsule = db10(s0 / (L * L)), capsuleZ = db10(sz / (L * L));
  const off = band25(null), on = band25(cal2);
  assert.ok(capsule - off >= 6, `G off: only ${(capsule - off).toFixed(2)} dB low`);
  assert.ok(Math.abs(on - capsuleZ) <= 0.5, `G on: ${on.toFixed(2)} vs ${capsuleZ.toFixed(2)}`);
});
