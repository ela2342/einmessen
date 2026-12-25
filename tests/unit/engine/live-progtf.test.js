// US-024 live TF with the programme as the reference (engine-spec E-96 items 1–7), milestone 1: same-device programme
// input — delay search, Welch multi-window TF + coherence, stereo signal sum, re-sync, no-correlation, gaps.
// Synthetic streams with a known truth (neutral fixtures: a generic PA latency and a generic room, no rig values).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ProgrammeTf, ptfWindowSizes, PTF_MIN_TAU_S } from '../../../src/engine/live/progtf.js';
import { channelIR, fftConvolve, coloredNoise, biquad } from '../../../src/engine/io/sim-room.js';

const fs = 48000, CH = 480;

/** Programme L/R (independent pink), the mic = h ∗ (L + R) (+ noise); h may change at changeAtS. */
function scene({ seconds, h, h2 = null, changeAtS = null, noiseRms = 0, progRms = 0.05, uncorrelated = false, seed = 5 }) {
  const n = Math.round(seconds * fs);
  const L = coloredNoise(n, progRms, 'pink', seed), R = coloredNoise(n, progRms, 'pink', seed + 1);
  const s = Float64Array.from(L, (v, i) => v + R[i]);
  const src = uncorrelated ? coloredNoise(n, progRms * 1.4, 'pink', seed + 9) : s;
  let y = fftConvolve(src, h).subarray(0, n);
  if (h2) { const y2 = fftConvolve(src, h2).subarray(0, n), c = Math.round(changeAtS * fs); y = Float64Array.from(y, (v, i) => (i < c ? v : y2[i])); }
  const nz = noiseRms ? coloredNoise(n, noiseRms, 'white', seed + 3) : null;
  return { L: Float32Array.from(L), R: Float32Array.from(R), y: Float32Array.from(y, (v, i) => v + (nz ? nz[i] : 0)), n };
}

function run(tf, sc, { startFrame = 96000, dropMicAt = null, every = null } = {}) {
  const evs = [];
  for (let i = 0; i + CH <= sc.n; i += CH) {
    const f = startFrame + i;
    tf.pushProgramme(f, [sc.L.subarray(i, i + CH), sc.R.subarray(i, i + CH)]);
    if (dropMicAt === null || i < dropMicAt * fs || i >= dropMicAt * fs + CH) tf.pushMic(f, sc.y.subarray(i, i + CH));
    if (every && (i / CH) % Math.round(every * fs / CH) === 0) evs.push(tf.read(f / fs));
  }
  return evs;
}

/** True |H| (dB) of an IR at f, by direct DFT. */
function trueMagDb(h, f) { let re = 0, im = 0; for (let n = 0; n < h.length; n++) { const p = -2 * Math.PI * f * n / fs; re += h[n] * Math.cos(p); im += h[n] * Math.sin(p); } return 10 * Math.log10(re * re + im * im); }

const PA = { delayMs: 312.5, gain: 0.5, filters: [{ type: 'peak', fHz: 1000, q: 2, gainDb: 6 }, { type: 'hp', fHz: 40 }], lengthS: 0.5 };

test('window sizes and option checks', () => {
  assert.deepEqual(ptfWindowSizes(48000), { lf: 65536, mf: 16384, hf: 4096 });
  assert.deepEqual(ptfWindowSizes(96000), { lf: 131072, mf: 32768, hf: 8192 });
  assert.throws(() => new ProgrammeTf({ fs, averagingTauS: PTF_MIN_TAU_S - 1 }), { code: 'tf-options' });
  assert.throws(() => new ProgrammeTf({ fs, tapPoint: 'somewhere' }), { code: 'tf-options' });
  const e = new ProgrammeTf({ fs }).read(0);
  assert.equal(e.state, 'waiting'); assert.equal(e.reference, 'programme-input'); assert.equal(e.magDb, null); assert.equal(e.delayMs, null);
});

test('same device: finds the delay, measures |H| of the summed stereo programme, high coherence', () => {
  const h = channelIR(PA, fs);
  const sc = scene({ seconds: 24, h, noiseRms: 0.0005 });
  const tf = new ProgrammeTf({ fs });
  run(tf, sc);
  const e = tf.read(24);
  assert.equal(e.state, 'ok');
  assert.ok(Math.abs(e.delayMs - PA.delayMs) < 0.1, `delay ${e.delayMs}`);
  assert.equal(e.clock, 'same-device'); assert.equal(e.driftPpm, null);
  assert.ok(e.nEff >= 2, `nEff ${e.nEff}`);
  const checks = [60, 120, 250, 500, 1000, 2000, 4000, 8000, 12000];
  for (const fc of checks) {
    const g = e.fHz.findIndex((f) => f >= fc);
    const want = trueMagDb(h, e.fHz[g]);
    assert.ok(Math.abs(e.magDb[g] - want) < 1.0, `|H| at ${e.fHz[g].toFixed(0)} Hz: ${e.magDb[g].toFixed(2)} vs ${want.toFixed(2)}`);
    assert.ok(e.coherence[g] > 0.9, `γ² at ${e.fHz[g].toFixed(0)} Hz: ${e.coherence[g]}`);
  }
  // the phase has the bulk delay removed: near 0 at 1 kHz (peak EQ centre, min-phase → 0°)
  const g1k = e.fHz.findIndex((f) => f >= 1000);
  assert.ok(Math.abs(e.phaseDeg[g1k]) < 20, `phase at 1 kHz ${e.phaseDeg[g1k]}`);
});

test('stereo: X is the SIGNAL sum of the programme channels (a single channel as X would be biased)', () => {
  const h = channelIR({ delayMs: 50, gain: 1, lengthS: 0.1 }, fs);
  const sc = scene({ seconds: 20, h });
  const tf = new ProgrammeTf({ fs });
  run(tf, sc);
  const e = tf.read(20), g = e.fHz.findIndex((f) => f >= 1000);
  assert.ok(Math.abs(e.magDb[g]) < 0.3, `|H| ${e.magDb[g]} (sum reference → 0 dB)`);
  assert.ok(e.coherence[g] > 0.97);
});

test('uncorrelated mic → no-correlation after 10 s of loud programme; never ok', () => {
  const h = channelIR({ delayMs: 20, lengthS: 0.05 }, fs);
  const sc = scene({ seconds: 20, h, uncorrelated: true });
  const tf = new ProgrammeTf({ fs });
  const evs = run(tf, sc, { every: 1 });
  assert.ok(evs.every((e) => e.state !== 'ok' && e.state !== 'collecting'));
  assert.equal(tf.read(20).state, 'no-correlation');
  assert.equal(tf.read(20).quality.reasons[0].code, 'no-correlation');
});

test('silent programme → never no-correlation (the music is just quiet)', () => {
  const h = channelIR({ delayMs: 20, lengthS: 0.05 }, fs);
  const sc = scene({ seconds: 16, h, progRms: 1e-5 });
  const tf = new ProgrammeTf({ fs });
  run(tf, sc);
  assert.notEqual(tf.read(16).state, 'no-correlation');
});

test('delay change (PA processing latency changes) → re-syncing, then the new delay', () => {
  const h = channelIR({ delayMs: 100, lengthS: 0.2 }, fs), h2 = channelIR({ delayMs: 140, lengthS: 0.2 }, fs);
  const sc = scene({ seconds: 34, h, h2, changeAtS: 16 });
  const tf = new ProgrammeTf({ fs });
  const evs = run(tf, sc, { every: 0.5 });
  assert.ok(evs.some((e) => e.state === 're-syncing'), 're-syncing shown');
  const e = tf.read(34);
  assert.ok(Math.abs(e.delayMs - 140) < 0.1, `new delay ${e.delayMs}`);
  assert.ok(e.warnings.includes('re-synced'));
  assert.equal(e.state, 'ok');
});

test('a mic capture gap is reported and windows across it are discarded; the TF stays right', () => {
  const h = channelIR({ delayMs: 30, lengthS: 0.1 }, fs);
  const sc = scene({ seconds: 22, h });
  const tf = new ProgrammeTf({ fs });
  run(tf, sc, { dropMicAt: 15 });
  const e = tf.read(22), g = e.fHz.findIndex((f) => f >= 1000);
  assert.ok(e.warnings.includes('capture-gap'));
  assert.ok(e.discarded > 0);
  assert.ok(Math.abs(e.magDb[g]) < 0.3);
});

/** The comparison curve = the true response of an IR on a 1/12-oct grid (as the UI would pass a design's prediction). */
function compareOf(h, kind = 'design') {
  const f = []; for (let x = 20; x < 20000; x *= Math.pow(2, 1 / 12)) f.push(x);
  return { kind, label: 'fixture', fHz: Float32Array.from(f), db: Float32Array.from(f, (x) => trueMagDb(h, x)), atMeasuredPosition: false, rangeHz: null };
}

test('quality end to end: the system as designed → good; a +10 dB presence bump the design does not have → far off', () => {
  const design = { delayMs: 80, gain: 0.5, filters: [{ type: 'hp', fHz: 40 }, { type: 'peak', fHz: 600, q: 1.5, gainDb: -4 }], lengthS: 0.3 };
  const hDesign = channelIR(design, fs);
  const asDesigned = new ProgrammeTf({ fs, compare: compareOf(hDesign) });
  run(asDesigned, scene({ seconds: 36, h: hDesign, noiseRms: 0.0005 }));
  const a = asDesigned.read(36).quality;
  assert.equal(a.status, 'good', JSON.stringify({ s: a.status, p90: a.p90Db, r: a.reasons }));
  assert.ok(a.p90Db < 1, `p90 ${a.p90Db}`);
  const hOff = channelIR({ ...design, filters: [...design.filters, { type: 'peak', fHz: 4000, q: 0.7, gainDb: 10 }] }, fs);
  const off = new ProgrammeTf({ fs, compare: compareOf(hDesign) });
  run(off, scene({ seconds: 36, h: hOff, noiseRms: 0.0005 }));
  const b = off.read(36).quality;
  assert.equal(b.status, 'far-off');
  assert.ok(b.worst.fHz > 2500 && b.worst.fHz < 5000 && b.worst.deltaDb > 6, JSON.stringify(b.worst));
});

test('quality: collecting until N_eff ≥ 10 on the 30 s average, never judged before the delay is found', () => {
  const h = channelIR({ delayMs: 40, lengthS: 0.1 }, fs);
  const tf = new ProgrammeTf({ fs, compare: compareOf(h) });
  const evs = run(tf, scene({ seconds: 30, h }), { every: 1 });
  const firstJudged = evs.findIndex((e) => e.quality.status !== 'collecting');
  assert.ok(firstJudged > 0, 'starts collecting');
  for (const e of evs.slice(0, firstJudged)) assert.equal(e.quality.status, 'collecting');
  assert.ok(evs[firstJudged].delayMs !== null);
  assert.equal(evs.at(-1).quality.status, 'good');
});

test('programme input closed → waiting, quality "no-programme"; reopened → searches again', () => {
  const h = channelIR({ delayMs: 25, lengthS: 0.1 }, fs);
  const tf = new ProgrammeTf({ fs, compare: compareOf(h) });
  assert.equal(tf.read(0).quality.reasons[0].code, 'no-programme');
  run(tf, scene({ seconds: 14, h }));
  assert.ok(tf.read(14).delayMs !== null);
  tf.programmeClosed();
  const e = tf.read(14);
  assert.equal(e.state, 'waiting'); assert.equal(e.delayMs, null); assert.equal(e.magDb, null);
  assert.equal(e.quality.reasons[0].code, 'no-programme');
  run(tf, scene({ seconds: 14, h, seed: 11 }), { startFrame: 96000 + 14 * fs });
  assert.ok(Math.abs(tf.read(28).delayMs - 25) < 0.1);
});

test('two speakers at different distances (stereo sum) and a strong early reflection: the first arrival is found', () => {
  const n = 16 * fs, L = coloredNoise(n, 0.05, 'pink', 5), R = coloredNoise(n, 0.05, 'pink', 6);
  const hl = channelIR({ delayMs: 50, lengthS: 0.2 }, fs), hr = channelIR({ delayMs: 57, gain: 1.1, lengthS: 0.2 }, fs);
  const a = fftConvolve(L, hl), b = fftConvolve(R, hr);
  const sc = { L: Float32Array.from(L), R: Float32Array.from(R), y: Float32Array.from({ length: n }, (_, i) => a[i] + b[i]), n };
  const tf = new ProgrammeTf({ fs });
  run(tf, sc);
  assert.ok(Math.abs(tf.read(16).delayMs - 50) < 0.1, `stereo offset: delay ${tf.read(16).delayMs}`);
  const h = channelIR({ delayMs: 50, lengthS: 0.2 }, fs), r = channelIR({ delayMs: 54, gain: 0.9, lengthS: 0.2 }, fs);
  const tf2 = new ProgrammeTf({ fs });
  run(tf2, scene({ seconds: 16, h: Float64Array.from(h, (v, i) => v + r[i]) }));
  assert.ok(Math.abs(tf2.read(16).delayMs - 50) < 0.1, `reflection: delay ${tf2.read(16).delayMs}`);
});

test('mic cal: display magDb and the quality comparison are in the calibrated domain (calibrated: true, micCalSha)', () => {
  const h = channelIR({ delayMs: 30, lengthS: 0.1 }, fs);
  const tf = new ProgrammeTf({ fs });
  tf.setMicCal({ f: [20, 1000, 20000], db: [0, 0, 6], sha256: 'fixture' });
  run(tf, scene({ seconds: 16, h }));
  const e = tf.read(16), g = e.fHz.findIndex((f) => f >= 10000);
  assert.equal(e.calibrated, true); assert.equal(e.micCalSha, 'fixture');
  const want = -6 * Math.log2(e.fHz[g] / 1000) / Math.log2(20);       // the cal (mic deviation) removed
  assert.ok(Math.abs(e.magDb[g] - want) < 0.3, `${e.magDb[g]} vs ${want}`);
});
