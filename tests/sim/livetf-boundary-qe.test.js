// QE US-007 boundary cases (team-lead 2026-12-23, low priority): engine-spec v1.20 E-51 slip rule and ρ gate, E-54b.
// Black box: QE-generated mic streams (periodic Kaiser-sinc evaluation of the E-03 period at any fractional time).
// White box: the decision rule alone, with scripted residuals/ρ via a LiveTf subclass (only residualLag is replaced).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { LiveTf, TF_SLIP_SAMPLES, TF_LAG_MIN_RHO } from '../../src/engine/live/tf.js';
import { channelStimulus } from '../../src/engine/stimulus.js';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { startLiveTf } from '../../src/engine/livetf.js';
import { runLevelLadder } from '../../src/engine/ladder.js';
import { createEngineClient } from '../../src/engine/client.js';
import { buildPlan } from '../../src/engine/plan.js';
import { gaussian } from '../lib/rng.js';
import { armQe } from '../lib/topology.js';

const fs = 48000, L = 65536, SEED = 778, LEVEL = -40, D = 240;
const P = channelStimulus({ seed: SEED, L, fs, bandHz: [16, 21000], levelDbfsRms: LEVEL }).period;
const REF = { seed: SEED, levelDbfsRms: LEVEL, stimulusHpHz: null, L, startFrame: 0, phaseOffset: 0, latencyFrames: 0 };

// periodic windowed sinc, 64 taps, β 9, 4096 fractional phases
const HALF = 32, PH = 4096;
const I0 = (x) => { let s = 1, t = 1; for (let k = 1; k < 40; k++) { t *= (x / (2 * k)) ** 2; s += t; } return s; };
const TABLE = Array.from({ length: PH + 1 }, (_, q) => Float64Array.from({ length: 2 * HALF }, (_, j) => {
  const d = q / PH - (j - HALF + 1), r = d / HALF, s = d === 0 ? 1 : Math.sin(Math.PI * d) / (Math.PI * d);
  return Math.abs(r) < 1 ? s * I0(9 * Math.sqrt(1 - r * r)) / I0(9) : 0;
}));
function at(t) { const n0 = Math.floor(t), w = TABLE[Math.round((t - n0) * PH)]; let v = 0; for (let j = 0; j < 2 * HALF; j++) { const n = n0 + j - HALF + 1; v += P[((n % L) + L) % L] * w[j]; } return v; }

/** Mic stream: frame i hears stimulus sample i − D + shift(i); sigma white noise; noiseOnly(i) replaces the signal by noise. */
function stream({ seconds, shift = () => 0, sigma = 1e-5, noiseOnly = () => false, seed = 1 }) {
  const n = Math.round(seconds * fs), y = new Float32Array(n), g = gaussian(seed), rms = Math.pow(10, LEVEL / 20);
  for (let i = 0; i < n; i++) y[i] = noiseOnly(i) ? rms * g() : at(i - D + shift(i)) + sigma * g();
  return y;
}
function feed(tf, y, { onChunk } = {}) { for (let o = 0; o < y.length; o += 4800) { tf.push(o, y.subarray(o, Math.min(y.length, o + 4800))); onChunk?.(tf, o); } return tf.read(); }

// ---------------------------------------------------------------------------------------------------------------- black box
// engine-spec v1.23 E-51 (worker-engine fix after the QE boundary finding of 2026-12-23): the slip test runs against the fit of the
// lags older than one window, so the ramp of overlapping windows is no longer absorbed. Measured threshold now between 0.45 and 0.6
// samples (both averaging 4 and ∞, clean and 30 dB SNR). v1.24: ≥ 1 sample reliable, < 0.5 not, 0.5…1 grey zone (not tested here).
let nNoStep = null;
for (const [step, slip, todo] of [[0, false], [0.3, false], [0.45, false], [1, true]]) {
  test(`E-51 stream: a persistent ${step}-sample timing step at 10 s → ${slip ? 'clock-slip, averaging reset, |H| clean' : 'no reset'}`, { todo }, () => {
    const ts = 10 * fs, y = stream({ seconds: 20, shift: (i) => (i >= ts ? step : 0), sigma: Math.pow(10, (LEVEL - 30) / 20), seed: 7 });
    const ev = feed(new LiveTf({ fs, stimulus: REF, averaging: 'inf' }), y);
    if (step === 0) nNoStep = ev.frames;
    assert.equal(ev.warnings.includes('clock-slip'), slip, `warnings ${JSON.stringify(ev.warnings)}`);
    if (slip) assert.ok(nNoStep !== null && ev.frames < nNoStep - 40, `averaging restarted (${ev.frames} frames vs ${nNoStep} without a step)`);
    else if (step > 0) assert.equal(ev.frames, nNoStep, 'averaging continued');
    const i10 = ev.fHz.findIndex((f) => f >= 10000);
    if (slip || step === 0) assert.ok(Math.abs(ev.magDb[i10]) < 0.1, `|H| at 10 kHz ${ev.magDb[i10].toFixed(3)} dB after the step`);
  });
}

// engine-spec v1.24 E-51 (AE ruling (a)): after an undetected sub-sample step, back within the E-51 targets (±0.1 dB, γ² > 0.99, to
// 15 kHz) after ≤ 30 s + 3·τ with finite averaging (the 30 s drift refit has to pass the step first); no recovery with ∞ (UI: Reset averaging).
for (const averaging of [4, 16]) for (const step of [0.3, 0.45]) {
  test(`E-51 v1.24: after an undetected ${step}-sample step, |H| ±0.1 dB and γ² > 0.99 to 15 kHz within 30 s + 3·τ (averaging ${averaging})`, () => {
    const tau = averaging * L / fs, ts = 10 * fs;
    const y = stream({ seconds: 10 + 30 + 3 * tau, shift: (i) => (i >= ts ? step : 0), sigma: Math.pow(10, (LEVEL - 30) / 20), seed: 8 });
    let worst = 0;
    const ev = feed(new LiveTf({ fs, stimulus: REF, averaging }), y, { onChunk: (t, o) => {     // the transient is real (else the test proves nothing)
      if (o > ts + 2 * fs && o < ts + 6 * fs && t.n > 0) { const e = t.read(), i = e.fHz.findIndex((f) => f >= 15000); worst = Math.min(worst, e.coherence[i] - 0.99); }
    } });
    assert.ok(!ev.warnings.includes('clock-slip'), 'not detected (below the threshold)');
    assert.ok(worst < 0, `the transient exists: γ² at 15 kHz dropped ${(-worst).toFixed(3)} below 0.99 shortly after the step`);
    const rows = [];
    for (const f of [1000, 5000, 10000, 15000]) { const i = ev.fHz.findIndex((x) => x >= f); rows.push(`${f} Hz ${ev.magDb[i].toFixed(3)} dB γ² ${ev.coherence[i].toFixed(4)}`); }
    for (const f of [1000, 5000, 10000, 15000]) { const i = ev.fHz.findIndex((x) => x >= f); assert.ok(Math.abs(ev.magDb[i]) <= 0.1 && ev.coherence[i] > 0.99, `at step + ${(30 + 3 * tau).toFixed(1)} s: ${rows.join('; ')}`); }
  });
}

test('E-51 v1.24: with averaging ∞ an undetected step is NOT recovered (the UI offers Reset averaging)', () => {
  const ts = 10 * fs, y = stream({ seconds: 70, shift: (i) => (i >= ts ? 0.45 : 0), sigma: Math.pow(10, (LEVEL - 30) / 20), seed: 8 });
  const ev = feed(new LiveTf({ fs, stimulus: REF, averaging: 'inf' }), y);
  const i = ev.fHz.findIndex((x) => x >= 15000);
  assert.ok(!ev.warnings.includes('clock-slip') && ev.coherence[i] < 0.99, `documented limitation: γ² ${ev.coherence[i].toFixed(4)} at 15 kHz after 60 s`);
});

// AE soak (false alarms): 10 min, no step, ε = 50 ppm, random 40 ms excursions of 0.6 samples every ~20 s → 0 resets at 20 and 40 dB SNR.
// ≈ 20 s per SNR (part of the sim tier).
for (const snr of [20, 40]) {
  test(`E-51 soak: 10 min, 50 ppm drift, ${snr} dB SNR, a 0.6-sample/40 ms excursion every ~20 s → 0 clock-slips`, () => {
    const seconds = 600, n = seconds * fs, eps = 50e-6, rnd = gaussian(100 + snr), sigma = Math.pow(10, (LEVEL - snr) / 20);
    const exc = []; for (let t = 15; t < seconds - 5; t += 15 + 10 * Math.abs(rnd()) % 10) exc.push(Math.round(t * fs));
    const tf = new LiveTf({ fs, stimulus: REF, averaging: 4 }), g = gaussian(200 + snr), CH = 48000, buf = new Float32Array(CH);
    let e = 0;
    for (let o = 0; o < n; o += CH) {
      for (let j = 0; j < CH; j++) {
        const i = o + j; while (e < exc.length && i >= exc[e] + 0.04 * fs) e++;
        const sh = e < exc.length && i >= exc[e] ? 0.6 : 0;
        buf[j] = at(i / (1 + eps) - D + sh) + sigma * g();
      }
      tf.push(o, buf);
    }
    const ev = tf.read();
    assert.ok(exc.length >= 25, `${exc.length} excursions`);
    assert.ok(!ev.warnings.includes('clock-slip'), `${snr} dB: warnings ${JSON.stringify(ev.warnings)} (${exc.length} excursions, drift ${ev.driftPpm?.toFixed(2)} ppm)`);
    assert.ok(Math.abs(ev.driftPpm - 50) < 1, `drift ${ev.driftPpm} ppm`);
  });
}

test('E-51 stream: a 0.6-sample excursion lasting 40 ms (then back) → no clock-slip', () => {
  const ts = 10 * fs, y = stream({ seconds: 16, shift: (i) => (i >= ts && i < ts + 0.04 * fs ? 0.6 : 0) });
  const ev = feed(new LiveTf({ fs, stimulus: REF, averaging: 'inf' }), y);
  assert.ok(!ev.warnings.includes('clock-slip'), JSON.stringify(ev.warnings));
});

test('E-51 ρ gate (stream): 2 s of noise only after warm-up → frames still enter the average, no lag/slip test, no clock-slip', () => {
  const t0 = 9 * fs, t1 = 11 * fs, y = stream({ seconds: 16, noiseOnly: (i) => i >= t0 && i < t1, seed: 4 });
  let lagsAtNoise = null, nAtNoise = null, nAfterNoise = null, lagsAfterNoise = null;
  const ev = feed(new LiveTf({ fs, stimulus: REF, averaging: 'inf' }), y, { onChunk: (tf, o) => {
    if (o >= t0 + L && lagsAtNoise === null) { lagsAtNoise = tf.lags.length; nAtNoise = tf.n; }   // windows now entirely noise
    if (o >= t1 - 4800 && nAfterNoise === null) { nAfterNoise = tf.n; lagsAfterNoise = tf.lags.length; }
  } });
  assert.ok(!ev.warnings.includes('clock-slip'), JSON.stringify(ev.warnings));
  assert.ok(nAfterNoise > nAtNoise, `noise-only frames were averaged (${nAtNoise} → ${nAfterNoise})`);
  assert.equal(lagsAfterNoise, lagsAtNoise, 'no lag was taken from noise-only frames');
});

// ---------------------------------------------------------------------------------------------------------------- white box
/** LiveTf whose residualLag returns a scripted residual and ρ once `armedAt` frames are reached (real values before). */
class Scripted extends LiveTf {
  constructor(opts, script) { super(opts); this.script = script; this.k = 0; this.trace = []; }
  residualLag(Hr, Hi, pred) {
    const real = super.residualLag(Hr, Hi, pred);
    if (!this.script.armed(this)) return real;
    const s = this.script.next(this.k++);
    if (s === undefined) return real;
    this.lastRho = s.rho ?? 0.99;
    this.trace.push(s);
    return s.r;
  }
}
function scripted(seq, { warmFrames = 30 } = {}) {
  const tf = new Scripted({ fs, stimulus: REF, averaging: 'inf' }, { armed: (t) => t.lags.length >= warmFrames || t.k > 0, next: (k) => seq[k] });
  const y = stream({ seconds: 4 + (warmFrames + seq.length + 5) * 0.1 + 2, seed: 9 });
  const ev = feed(tf, y);
  return { tf, ev };
}

test(`E-51 rule: |r| > ${TF_SLIP_SAMPLES} on 2 consecutive frames → reset; one frame, 0.5 exactly, or two non-consecutive → no reset`, () => {
  const cases = [
    ['0.6, 0.6', [{ r: 0.6 }, { r: 0.6 }], true],
    ['−0.6, −0.6', [{ r: -0.6 }, { r: -0.6 }], true],
    ['0.6 once', [{ r: 0.6 }, { r: 0 }, { r: 0 }], false],
    ['0.3, 0.3', [{ r: 0.3 }, { r: 0.3 }], false],
    ['0.5, 0.5 (not > 0.5)', [{ r: 0.5 }, { r: 0.5 }], false],
    ['0.6, 0, 0.6', [{ r: 0.6 }, { r: 0 }, { r: 0.6 }], false],
  ];
  for (const [name, seq, slip] of cases) {
    const { tf, ev } = scripted(seq);
    assert.equal(tf.trace.length, seq.length, `${name}: every scripted residual was consumed`);
    assert.equal(ev.warnings.includes('clock-slip'), slip, `${name}: warnings ${JSON.stringify(ev.warnings)}`);
  }
});

test(`E-51 rule: ρ < ${TF_LAG_MIN_RHO} → the frame enters the average but gives no lag and no slip test (even with r = 5)`, () => {
  const { tf, ev } = scripted([{ r: 5, rho: 0.3 }, { r: 5, rho: 0.3 }, { r: 5, rho: 0.49 }]);
  assert.ok(!ev.warnings.includes('clock-slip'), JSON.stringify(ev.warnings));
  const { tf: tf2, ev: ev2 } = scripted([{ r: 5, rho: 0.5 }, { r: 5, rho: 0.5 }]);          // at the gate: lag taken → slip
  assert.ok(ev2.warnings.includes('clock-slip'), `ρ = 0.5 (not < 0.5) is a valid lag: ${JSON.stringify(ev2.warnings)}`);
  void tf; void tf2;
  // averaged: frames counted identically with or without the low-ρ frames (they enter the average)
  const { ev: ref } = scripted([{ r: 0 }, { r: 0 }, { r: 0 }]);
  assert.equal(ev.frames, ref.frames, `low-ρ frames averaged (${ev.frames} vs ${ref.frames})`);
});

// ---------------------------------------------------------------------------------------------------------------- E-54b
const opened = [];
after(async () => { for (const a of opened) { try { a.stopAll(); await a.close(); } catch { /* closed */ } } });

test('E-54b: STOP less than 50 ms before the seam → the next chunk never starts; A ends at the seam (ramp cut) and nothing after', async () => {
  const a = createSimAdapter({ room: 'ideal', speed: 1, liveStream: 'audio', userActivation: () => true });
  opened.push(a);
  await a.open(); armQe(a.governor, a.deviceKey());
  const plan = buildPlan({ channels: [{ out: 0, role: 'o0', kind: 'main' }] });
  const lad = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels });
  assert.equal(lad.ok, true);
  const s = startLiveTf({ adapter: a, ladder: lad.handle, out: 0, levelDbfsRms: -50, durationS: 6 });   // E-70: at the floor (no ramp)
  await new Promise((r) => { const t = () => ((s.reference?.seams || []).length ? r() : setTimeout(t, 5)); t(); });   // the engine's continuation
  const seam = s.reference.seams[0], fs2 = a.openInfo.sampleRate, target = seam - Math.round(0.03 * fs2);
  await new Promise((r) => { const t = () => (a.nowFrame() >= target ? r() : setTimeout(t, 1)); t(); });
  s.stop();
  const stopAt = a.nowFrame();
  assert.ok(stopAt >= seam - 0.05 * fs2 && stopAt < seam, `STOP ${((seam - stopAt) / fs2 * 1000).toFixed(1)} ms before the seam`);
  await new Promise((r) => setTimeout(r, 400));
  for (const f of [seam, seam + 1, seam + 480, seam + fs2]) assert.equal(a.outputGainAt(f), 0, `gain ${a.outputGainAt(f)} at seam + ${f - seam}`);
  for (const f of [seam, seam + 100, seam + 10000]) assert.equal(a.outputSample(0, f), 0, `sample after the seam at +${f - seam}`);
  assert.equal(s.status.running, false);
});
