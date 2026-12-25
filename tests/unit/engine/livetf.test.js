// US-007 live TF, stimulus mode: estimator (E-50…E-53, E-54a) on synthetic streams with known truth, and the output side
// (liveTfProgram, governor continuation rules, sim adapter continuations CC-1…CC-4, WD-4, the engine's own continuation) on the sim.
import test, { after } from 'node:test';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import assert from 'node:assert/strict';
import { LiveTf, liveSmoothingOct, TF_COHERENCE_LABEL } from '../../../src/engine/live/tf.js';
import { LiveCore } from '../../../src/engine/live/live.js';
import { channelStimulus } from '../../../src/engine/stimulus.js';
import { fftConvolve, delayIR, biquad, applyBiquad } from '../../../src/engine/io/sim-room.js';
import { interpAt, kernelForRate } from '../../../src/engine/dsp/resample.js';
import { mulberry32 } from '../../../src/engine/dsp/prng.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { SafetyGovernor, liveTfProgram, programFromPlan } from '../../../src/engine/io/adapter.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { startLiveTf, LIVE_TF_CONTINUE_LEAD_S, LIVE_TF_FIRST_CHUNK_MIN_S } from '../../../src/engine/livetf.js';
import { createLive } from '../../../src/engine/live/client.js';
import { _setLadderClock } from '../../../src/engine/ladder.js';
import { withLadder, RAMP_ROOM } from './_ladder.js';   // E-90: RAMP_ROOM confirms −35

const fs = 48000, L = 65536, SEED = 4242, LEVEL = -40;

/** Mic stream for a steady periodic stimulus through h, with drift eps, a lost sample at dropAtS, white noise. */
function micStream({ h, seconds, startFrame = 10000, phaseOffset = 0, eps = 0, noiseRms = 0, dropAtS = null, level = LEVEL, silentStimulus = false }) {
  const st = channelStimulus({ seed: SEED, L, fs, bandHz: [16, 21000], levelDbfsRms: level });
  const n = Math.round(seconds * fs) + 2 * L;
  const x = new Float64Array(n);
  if (!silentStimulus) for (let i = 0; i < n; i++) x[i] = st.period[(phaseOffset + i) % L];   // steady from startFrame (fades are tested in the sim)
  const ac = fftConvolve(x, h), rnd = mulberry32(99), k = kernelForRate(fs);
  const total = Math.round(seconds * fs), y = new Float32Array(total), drop = dropAtS !== null ? Math.round(dropAtS * fs) : null;
  for (let j = 0; j < total; j++) {
    const jj = drop !== null && j >= drop ? j + 1 : j;                  // one sample lost at dropAtS
    const t = jj / (1 + eps);
    y[j] = (eps === 0 ? ac[jj] : interpAt(ac, t, k)) + noiseRms * Math.sqrt(12) * (rnd() - 0.5);
  }
  return { y, startFrame, ref: { seed: SEED, levelDbfsRms: level, stimulusHpHz: null, L, startFrame, phaseOffset, latencyFrames: 0 } };
}
function feed(tf, y, startFrame, chunk = 4096) { for (let o = 0; o < y.length; o += chunk) tf.push(startFrame + o, y.subarray(o, Math.min(y.length, o + chunk))); }
const at = (ev, f) => { let best = 0; for (let i = 0; i < ev.fHz.length; i++) if (Math.abs(Math.log(ev.fHz[i] / f)) < Math.abs(Math.log(ev.fHz[best] / f))) best = i; return best; };

test('E-50/E-53: pure delay 480.37 samples × 0.5 at any offset → |H| −6.02 ± 0.1 dB, delay ± 0.01 ms, γ² → 1 noise-free', () => {
  const D = 480.37, h = delayIR(D, 0.5, 1024);
  const { y, startFrame, ref } = micStream({ h, seconds: 8, phaseOffset: 12345 });
  const tf = new LiveTf({ fs, stimulus: ref, averaging: 4 });
  feed(tf, y, startFrame);
  const ev = tf.read();
  assert.equal(ev.status, 'running');
  assert.equal(ev.coherenceLabel, TF_COHERENCE_LABEL);
  for (const f of [30, 100, 1000, 5000, 15000]) {
    const i = at(ev, f);
    assert.ok(Math.abs(ev.magDb[i] - 20 * Math.log10(0.5)) < 0.1, `${f} Hz: ${ev.magDb[i]}`);
    assert.ok(ev.coherence[i] > 0.999, `γ² ${ev.coherence[i]} at ${f} Hz`);
    assert.ok(Math.abs(ev.phaseDeg[i]) < 2, `phase with bulk delay removed ${ev.phaseDeg[i]}° at ${f} Hz`);
  }
  assert.ok(Math.abs(ev.delayMs - D / fs * 1000) < 0.01, `delay ${ev.delayMs} vs ${D / fs * 1000}`);
  assert.ok(ev.etc.db.length > 100 && ev.etc.db.length <= 1000);
  assert.ok(Math.abs(ev.etc.t0Ms - (ev.delayMs - 50)) < 0.1, 'ETC window starts 50 ms before t_peak');
});

test('E-50: a filtered IR (peak +6 dB at 2 kHz, HP 60 Hz) matches the truth within 0.1 dB (1/48 oct)', () => {
  const imp = new Float64Array(8192); imp[300] = 0.7;
  const h = applyBiquad(applyBiquad(imp, biquad('peak', 2000, 2, fs, 6)), biquad('hp', 60, Math.SQRT1_2, fs));
  const { y, startFrame, ref } = micStream({ h, seconds: 8, noiseRms: 1e-5 });
  const tf = new LiveTf({ fs, stimulus: ref, smoothing: 1 / 48 });
  feed(tf, y, startFrame);
  const ev = tf.read();
  // truth: exact frequency response of h at the grid frequency
  const H = (f) => { let re = 0, im = 0; for (let n = 0; n < h.length; n++) { const w = -2 * Math.PI * f * n / fs; re += h[n] * Math.cos(w); im += h[n] * Math.sin(w); } return 10 * Math.log10(re * re + im * im); };
  for (const f of [100, 500, 1000, 2000, 4000, 10000]) {
    const i = at(ev, f);
    assert.ok(Math.abs(ev.magDb[i] - H(ev.fHz[i])) < 0.1, `${f} Hz: ${ev.magDb[i]} vs ${H(ev.fHz[i])}`);
  }
});

test('E-52: uncorrelated mic noise (silent stimulus path) → bias-corrected γ² ≈ 0 within 2/√N_eff; "collecting" while N_eff < 2', () => {
  const { y, startFrame, ref } = micStream({ h: delayIR(100, 1, 256), seconds: 24, noiseRms: 1e-3, silentStimulus: true });
  const tf = new LiveTf({ fs, stimulus: ref, averaging: 'inf' });
  let sawCollecting = false;
  for (let o = 0; o < y.length; o += 4096) { tf.push(startFrame + o, y.subarray(o, Math.min(y.length, o + 4096))); if (tf.n > 0 && tf.read().status === 'collecting') sawCollecting = true; }
  assert.ok(sawCollecting);
  const ev = tf.read();
  assert.ok(ev.nEff > 10, `N_eff ${ev.nEff}`);
  const vals = [...ev.coherence].filter((v) => Number.isFinite(v));
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  assert.ok(mean < 2 / Math.sqrt(ev.nEff), `mean γ² ${mean} (N_eff ${ev.nEff.toFixed(1)})`);
});

test('E-52: smoothing defaults (1/24 < 300 Hz, 1/12, 1/6 > 2 kHz) and options are validated', () => {
  assert.equal(liveSmoothingOct(100), 1 / 24); assert.equal(liveSmoothingOct(1000), 1 / 12); assert.equal(liveSmoothingOct(5000), 1 / 6);
  const ref = { seed: SEED, levelDbfsRms: LEVEL, L, startFrame: 0 };
  assert.throws(() => new LiveTf({ fs, stimulus: ref, averaging: 3 }), (e) => e.code === 'tf-options');
  assert.throws(() => new LiveTf({ fs, stimulus: ref, smoothing: 1 / 96 }), (e) => e.code === 'tf-options');
  assert.throws(() => new LiveTf({ fs, stimulus: { seed: 1 } }), (e) => e.code === 'tf-reference');
});

for (const ppm of [8, 50]) {
  test(`E-51: mic drift ${ppm} ppm tracked (fit ± 1 ppm), averaged |H| stays −6.02 ± 0.1 dB to 15 kHz, γ² > 0.99`, () => {
    const D = 600.25, h = delayIR(D, 0.5, 1024);
    const { y, startFrame, ref } = micStream({ h, seconds: 20, eps: ppm * 1e-6 });
    const tf = new LiveTf({ fs, stimulus: ref, averaging: 'inf' });
    feed(tf, y, startFrame);
    const ev = tf.read();
    assert.ok(Math.abs(ev.driftPpm - ppm) < 1, `drift ${ev.driftPpm} ppm`);
    for (const f of [100, 1000, 8000, 15000]) {
      const i = at(ev, f);
      assert.ok(Math.abs(ev.magDb[i] + 6.0206) < 0.1, `${f} Hz: ${ev.magDb[i]}`);
      assert.ok(ev.coherence[i] > 0.99, `γ² ${ev.coherence[i]} at ${f} Hz`);
    }
    assert.ok(!ev.warnings.includes('clock-slip'));
  });
}

test('E-51: a lost sample (slip) → averaging reset + warning clock-slip; recovers', () => {
  const { y, startFrame, ref } = micStream({ h: delayIR(500, 0.5, 1024), seconds: 18, eps: 8e-6, dropAtS: 10 });
  const tf = new LiveTf({ fs, stimulus: ref, averaging: 'inf' });
  feed(tf, y, startFrame);
  const ev = tf.read();
  assert.ok(ev.warnings.includes('clock-slip'), JSON.stringify(ev.warnings));
  assert.ok(ev.frames < 60, `averaging restarted after the slip (${ev.frames} frames)`);
  assert.ok(Math.abs(ev.magDb[at(ev, 1000)] + 6.0206) < 0.1);
});

test('E-54a: no frame before startFrame + fade + latency + L + 0.2 s; none overlapping the output end; input gap → discarded + capture-gap', () => {
  const { y, startFrame, ref } = micStream({ h: delayIR(200, 0.5, 512), seconds: 6 });
  const tf = new LiveTf({ fs, stimulus: { ...ref, latencyFrames: 4800, endFrame: startFrame + 5 * fs } });
  const first = startFrame + 2400 + 4800 + L + 9600;
  feed(tf, y.subarray(0, first - startFrame + L - 1), startFrame);
  assert.equal(tf.n, 0, 'nothing valid yet');
  feed(tf, y.subarray(0, 5 * fs + 4 * fs / 5), startFrame);
  const n1 = tf.n;
  assert.ok(n1 > 0);
  // frames whose window ends after endFrame − fade are never used
  const maxFrames = Math.floor((startFrame + 5 * fs - 2400 - L - first) / 4800) + 1;
  assert.ok(n1 <= maxFrames, `${n1} ≤ ${maxFrames}`);
  // gap
  const tf2 = new LiveTf({ fs, stimulus: { ...ref, seams: [startFrame + 3 * fs] } });
  feed(tf2, y.subarray(0, 3 * fs), startFrame);
  feed(tf2, y.subarray(3 * fs + 4096), startFrame + 3 * fs + 4096);
  assert.ok(tf2.read().warnings.includes('seam-gap'));
});

test('LiveCore: tf layer at ≤ 10 Hz; unknown references refused (programme-input: US-024, live-progtf-core); update() keeps the average', () => {
  const evs = [];
  const core = new LiveCore({ fs, emit: (id, e) => evs.push(e) });
  assert.throws(() => core.subscribe(1, { layer: 'tf', reference: 'pink-noise' }), (e) => e.code === 'layer-unavailable');
  const { y, startFrame, ref } = micStream({ h: delayIR(300, 0.5, 512), seconds: 4 });
  core.subscribe(2, { layer: 'tf', reference: 'stimulus', stimulus: ref });
  for (let o = 0; o < y.length; o += 4096) core.push(startFrame + o, y.subarray(o, Math.min(y.length, o + 4096)));
  assert.ok(evs.length >= 1 && evs.every((e) => e.layer === 'tf'));
  const n = core.subs.get(2).inst.n;
  core.update(2, { delayMs: 1.5 });
  assert.equal(core.subs.get(2).inst.n, n);
  assert.equal(core.subs.get(2).inst.read().delayFrozen, true);
});

// ---------------- output side ----------------

test('liveTfProgram: one output, 2…120 s, phase-continuous buffers; governor regenerates it; fade-less start refused', () => {
  const g = new SafetyGovernor(); g.arm('k', { topology: simpleTopology() });
  const ctx = { outputLabel: 'Example Interface 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: fs };
  const p = liveTfProgram({ out: 1, levelDbfsRms: -40, durationS: 10, phaseOffset: 1000 });
  const c = g.check(p, ctx);
  assert.equal(c.provenance.kind, 'live-tf');
  assert.equal(c.buffers.size, 1);
  assert.throws(() => liveTfProgram({ out: 0, levelDbfsRms: -40, durationS: 121 }), (e) => e.code === 'duration');
  assert.throws(() => liveTfProgram({ out: [0, 1], levelDbfsRms: -40, durationS: 10 }), (e) => e.code === 'live-tf-outputs');
  assert.throws(() => g.check(liveTfProgram({ out: 5, levelDbfsRms: -40, durationS: 10 }), ctx), (e) => e.code === 'output-not-in-topology', 'D-068: the topology bounds the outputs');
  assert.throws(() => g.check(liveTfProgram({ out: 0, levelDbfsRms: -19, durationS: 10 }), ctx), (e) => e.code === 'level-above-cap');   // E-90: cap −20
  // a program built as a continuation, presented without the adapter's continuation context → refused (fade)
  assert.throws(() => g.check(liveTfProgram({ out: 0, levelDbfsRms: -40, durationS: 10 }, { continuation: true }), ctx), (e) => e.code === 'fade');
  // a second output smuggled into the buffers → refused
  const two = liveTfProgram({ out: 0, levelDbfsRms: -40, durationS: 10 }); two.buffers.set(1, two.buffers.get(0));
  assert.throws(() => g.check(two, ctx), (e) => e.code === 'provenance');
});

test('AD LT-1: a live TF above −35 with ONE operator attestation continues ≥ 3 times (the continuations inherit it); a new start needs a new one', () => {
  const g = new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -35 }) }); g.arm('k', { topology: simpleTopology() });
  const ctx = { outputLabel: 'Example Interface 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: fs };
  const base = { out: 0, levelDbfsRms: -30, durationS: 10, seed: 77 };
  assert.throws(() => g.check(liveTfProgram(base), ctx), (e) => e.code === 'chain-attestation-required', 'above −35 without an attestation');
  g.attestChain({ source: 'operator', verdict: 'GO' });   // qe-allow-operator-attest: governor unit test of the live-TF attestation (never live)
  let prev = g.check(liveTfProgram(base), ctx);
  assert.equal(prev.chainAttestation.source, 'operator');
  let phase = (prev.playFrames - prev.preambleFrames) % L;
  for (let i = 0; i < 3; i++) {
    const next = g.check(liveTfProgram({ ...base, durationS: 5, phaseOffset: phase }, { continuation: true }), { ...ctx, continuation: { prev } });
    assert.equal(next.chainAttestation, prev.chainAttestation, `continuation ${i + 1} inherits the session's attestation`);
    phase = (phase + next.playFrames) % L; prev = next;                 // a continuation has no preamble
  }
  assert.throws(() => g.check(liveTfProgram(base), ctx), (e) => e.code === 'chain-attestation-required', 'a new start (after a STOP) needs a new attestation');
});

test('governor continuation (QE #1): only the exact continuation of a governor-checked chunk; everything else refused', () => {
  const g = new SafetyGovernor(); g.arm('k', { topology: simpleTopology() });
  const ctx = { outputLabel: 'Example Interface 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: fs };
  const base = { out: 0, levelDbfsRms: -40, durationS: 10, seed: 77, stimulusHpHz: 300 };
  const A = g.check(liveTfProgram(base), ctx);
  const ph = (A.playFrames - A.preambleFrames) % L;                    // E-70: A's ramp preamble precedes its phaseOffset point
  assert.ok(A.preambleFrames > 0, 'A at −40 dBFS ramps from −50 (strictRamp)');
  const B = (o = {}) => liveTfProgram({ ...base, durationS: 5, phaseOffset: ph, ...o }, { continuation: true });
  const cont = { ...ctx, continuation: { prev: A } };
  assert.equal(g.check(B(), cont).fade.fadeInEndFrame, 0);
  const bad = [[{ phaseOffset: (ph + 1) % L }, 'phase'], [{ seed: 78 }, 'seed'], [{ levelDbfsRms: -41 }, 'level'], [{ stimulusHpHz: 200 }, 'HP'], [{ out: 1 }, 'out']];
  for (const [o, what] of bad) assert.throws(() => g.check(B(o), cont), (e) => e.code === 'continuation-mismatch', what);
  // a multinoise B, a forged prev (copy of A), a prev from another governor
  const plan = buildPlan({ channels: [{ out: 0, kind: 'main' }], levelDbfsRms: -40 });
  assert.throws(() => g.check(programFromPlan(plan), cont), (e) => e.code === 'continuation-mismatch');
  assert.throws(() => g.check(B(), { ...ctx, continuation: { prev: { ...A } } }), (e) => e.code === 'continuation-mismatch');
  const g2 = new SafetyGovernor(); g2.arm('k', { topology: simpleTopology() });
  assert.throws(() => g2.check(B(), cont), (e) => e.code === 'continuation-mismatch');
  // a level change mid-stream = a new program WITH a fade, never a continuation
  const newLevel = g.check(liveTfProgram({ ...base, levelDbfsRms: -45 }), ctx);
  assert.equal(newLevel.fade.fadeInEndFrame, 2400);
});

const opened = [];
after(async () => { for (const a of opened) await a.close(); });       // a failing test must not leave sim timers running
async function simLive(extra = {}) {
  const a = createSimAdapter({ room: RAMP_ROOM, speed: 20, liveStream: 'audio', ...extra });
  opened.push(a);
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  const ladder = await withLadder(a, [{ out: 0, kind: 'main' }]);
  return { a, ladder };
}
const waitFrame = (a, f) => new Promise((r) => { const t = () => (a.nowFrame() >= f ? r() : setTimeout(t, 2)); t(); });

test('live TF needs a ladder run handle; a step handle or none → refused', async () => {
  const a = createSimAdapter({ room: RAMP_ROOM, speed: 200 }); await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  assert.throws(() => a.play(liveTfProgram({ out: 0, levelDbfsRms: -55, durationS: 2 })), (e) => e.code === 'ladder-required');
  await a.close();
});

test('Extend (CC-1…CC-4, E-54) at the floor (no ramp): bit-exact seamless output across the seam, no fade at the seam; B ends with its own fade-out', async () => {
  const { a, ladder } = await simLive();
  const A = a.play(liveTfProgram({ out: 0, levelDbfsRms: -50, durationS: 4, phaseOffset: 0 }), { ladder });
  assert.ok(A.continuation && Object.isFrozen(A.continuation));
  const B = a.extend(A.continuation, { durationS: 3 });
  const seam = A.startFrame + A.durationFrames;
  assert.equal(B.startFrame, seam);
  const st = channelStimulus({ seed: 4242, L, fs, bandHz: [16, 21000], levelDbfsRms: -50 });
  for (let f = seam - 5000; f < seam + 5000; f++) assert.equal(a.outputSample(0, f), st.period[(f - A.startFrame) % L], `frame ${f}`);
  assert.equal(a.outputGainAt(seam - 1), 1); assert.equal(a.outputGainAt(seam), 1);
  assert.ok(a.outputGainAt(B.startFrame + B.durationFrames - 10) < 0.01, 'B fades out');
  assert.equal(await A.done, 'continued');
  assert.equal(await B.done, 'ended');
  await a.close();
});

test('continuation refusals: forged/copied/reused/stale handle, < 1 s before fade-out, CC-4 duration, after stopAll/trip (no user action needed: E-54 v1.115)', async () => {
  const { a, ladder } = await simLive();
  const A = a.play(liveTfProgram({ out: 0, levelDbfsRms: -50, durationS: 10 }), { ladder });
  assert.throws(() => a.extend({ ...A.continuation }), (e) => e.code === 'continuation-untrusted');
  assert.throws(() => a.extend(JSON.parse(JSON.stringify(A.continuation))), (e) => e.code === 'continuation-untrusted');
  assert.throws(() => a.extend(Object.freeze({ kind: 'einmessen-continuation', endFrame: A.startFrame + A.durationFrames })), (e) => e.code === 'continuation-untrusted');
  // CC-4: A ends ~10 s ahead → B ≤ 110 s
  assert.throws(() => a.extend(A.continuation, { durationS: 115 }), (e) => e.code === 'duration');
  const B = a.extend(A.continuation, { durationS: 3 });
  assert.throws(() => a.extend(A.continuation), (e) => e.code === 'continuation-used');
  assert.throws(() => a.extend(B.continuation, { durationS: 200 }), (e) => e.code === 'duration');
  a.stopAll();
  assert.throws(() => a.extend(B.continuation), (e) => e.code === 'continuation-stale');
  assert.equal(await B.done, 'stopped');
  // too late: < 1 s before the fade-out
  const C = a.play(liveTfProgram({ out: 0, levelDbfsRms: -50, durationS: 3 }), { ladder, startFrame: a.nowFrame() + 4800 });
  await waitFrame(a, C.fadeOutStartFrame - fs + 2400);
  // under load the poll may overshoot past C's end; then the handle is stale instead (both refuse)
  assert.throws(() => a.extend(C.continuation), (e) => (a.nowFrame() < C.startFrame + C.durationFrames ? e.code === 'extend-too-late' : ['extend-too-late', 'continuation-stale'].includes(e.code)));
  await C.done;
  await a.close();
});

test('QE #2: STOP right after Extend and shortly before the seam → nothing sounds after the seam (B cancelled too)', async () => {
  for (const when of ['after-extend', 'before-seam']) {
    const { a, ladder } = await simLive();
    const A = a.play(liveTfProgram({ out: 0, levelDbfsRms: -50, durationS: 3 }), { ladder });
    const B = a.extend(A.continuation, { durationS: 5 });
    const seam = B.startFrame;
    if (when === 'before-seam') await waitFrame(a, seam - 24000);    // 0.5 s virtual before the seam = 25 ms real margin at speed 20
    A.stop();
    if (!(a.lastPlayback.stopFrame < seam)) { await a.close(); continue; }   // event loop stalled past the seam: nothing to prove this round
    assert.ok(a.lastPlayback.stopFrame < seam);
    for (let f = seam; f < seam + 20000; f += 97) assert.equal(a.outputSample(0, f), 0, `${when}: frame ${f}`);
    assert.equal(await B.done, 'stopped');
    await a.close();
  }
});

test('QE #3 / WD-4: a continuation re-checks the ladder (token) but has no age limit (owner 2026-12-25); the watchdog is not re-armed and keeps its expectation', async () => {
  const { a, ladder } = await simLive();
  let t = 0; _setLadderClock(() => t);
  try {
    const A = a.play(liveTfProgram({ out: 0, levelDbfsRms: -50, durationS: 5 }), { ladder });
    t = 1e15;                                                           // far beyond the old 30 min
    const B = a.extend(A.continuation, { durationS: 3 });
    assert.ok(B, 'no ladder age limit');
    B.stop(); await B.done;
  } finally { _setLadderClock(null); }
  // WD-4: a loud step inside B trips the SAME watchdog (armed once at A's start) → whole chain stops
  const { a: a2, ladder: l2 } = await simLive({ room: { ...(await import('../../../src/engine/io/sim-room.js')).ROOMS.ideal, loudStep: { atS: 31, db: 30 } } });   // after every 29.1 s ladder program
  const errs = []; a2.on('error', (e) => errs.push(e));
  const A2 = a2.play(liveTfProgram({ out: 0, levelDbfsRms: -50, durationS: 30 }), { ladder: l2 });
  const B2 = a2.extend(A2.continuation, { durationS: 5 });
  assert.equal(await B2.done, 'stopped');
  assert.ok(errs.some((e) => e.code === 'watchdog-tripped'), JSON.stringify(errs));
  assert.ok(a2.lastPlayback.tripFrame > B2.startFrame, 'tripped inside the continuation');
  assert.throws(() => a2.extend(B2.continuation), (e) => e.code === 'continuation-stale' || e.code === 'continuation-used');
  await a2.close(); await a.close();
});

test('session + live worker on the sim (audio-clock stream): TF of the ideal room channel 1 (10 ms, gain 1), the engine continues by itself, no takes', async () => {
  const { a, ladder } = await simLive({ room: 'ideal' });               // the ideal room's exact 10 ms / 0 dB truth; E-90: at its confirmed −50
  const live = createLive({ mode: 'inline' }); live.attach(a);
  const s = startLiveTf({ adapter: a, ladder, out: 0, levelDbfsRms: -50, durationS: LIVE_TF_FIRST_CHUNK_MIN_S });
  const evs = [], chunks = [];
  s.on('chunk', (c) => chunks.push(c));
  s.subscribeTf(live, { averaging: 4 }, (e) => evs.push(e));
  await waitFrame(a, s.reference.startFrame + (LIVE_TF_FIRST_CHUNK_MIN_S + 3) * fs);
  assert.ok(chunks.length >= 1, 'E-54 v1.115: the engine scheduled the continuation itself');
  assert.equal(s.reference.seams[0], s.reference.startFrame + LIVE_TF_FIRST_CHUNK_MIN_S * fs, 'seamless: the seam at the end of the first chunk');
  s.stop();
  // the sim's live stream renders lazily within a time budget and may lag the virtual clock on a loaded machine
  // (worker-ui: flaky 2/4): wait for the analysis to catch up instead of a fixed sleep
  const t0 = Date.now();
  while (!evs.some((e) => e.status === 'running' && e.frames >= 20) && Date.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 50));
  const last = evs.filter((e) => e.status === 'running').pop();
  assert.ok(last, `got ${evs.length} events, statuses ${[...new Set(evs.map((e) => e.status))]}`);
  assert.ok(Math.abs(last.delayMs - 10) < 0.01, `delay ${last.delayMs}`);
  assert.ok(Math.abs(last.magDb[at(last, 1000)]) < 0.1, `|H| ${last.magDb[at(last, 1000)]}`);
  assert.ok(!last.warnings.includes('seam-gap') && !last.warnings.includes('clock-slip'), JSON.stringify(last.warnings));
  assert.equal(s.status.reason, 'user');
  // QE #7: nothing take-like: events are display data only
  for (const k of ['ir', 'sigma2Raw', 'kind', 'takeId']) assert.ok(!(k in last));
  assert.equal(typeof s.extend, 'undefined', 'no Extend click (owner 2026-12-25)');
  live.close(); await a.close();
});

test('E-54 v1.115 (owner 2026-12-25): no inactivity stop, no keepAlive — the run continues chunk after chunk until STOP; a refused continuation ends it with reason error', async () => {
  const { a, ladder } = await simLive();
  const s = startLiveTf({ adapter: a, ladder, out: 0, levelDbfsRms: -50, durationS: 7 });
  assert.equal(typeof s.keepAlive, 'undefined');
  const chunks = [], stops = [];
  s.on('chunk', (c) => chunks.push(c)); s.on('stopped', (e) => stops.push(e));
  // the first chunk: 7 s; with a 5 s lead the engine continues it (≈ 115 s chunks, CC-4); wait until past the first end
  await waitFrame(a, s.reference.outputStartFrame + 8 * fs);
  assert.ok(chunks.length >= 1 && stops.length === 0, `continued (chunks ${chunks.length}, stops ${JSON.stringify(stops)})`);
  assert.ok(s.status.running);
  assert.ok(chunks[0].endFrame - a.nowFrame() <= 120 * fs, 'CC-4: never more than 120 s scheduled ahead');
  s.stop();
  assert.deepEqual(stops, [{ reason: 'user' }]);
  await waitFrame(a, a.nowFrame() + 1 * fs);                             // the stop's fade has ended
  // QE finding: a requested first chunk shorter than the lead is lengthened, so the run continues instead of ending
  const s3 = startLiveTf({ adapter: a, ladder, out: 0, levelDbfsRms: -50, durationS: 3 }), c3 = [], st3 = [];
  s3.on('chunk', (c) => c3.push(c)); s3.on('stopped', (e) => st3.push(e));
  assert.ok(s3.status.chunks[0].endFrame - s3.status.chunks[0].startFrame >= LIVE_TF_FIRST_CHUNK_MIN_S * fs, 'the first chunk is at least the minimum');
  const t3 = Date.now(); while (!c3.length && !st3.length && Date.now() - t3 < 15000) await new Promise((r) => setTimeout(r, 50));
  assert.ok(c3.length >= 1 && st3.length === 0, `continued (chunks ${c3.length}, stops ${JSON.stringify(st3)})`);
  s3.stop();
  await waitFrame(a, a.nowFrame() + 1 * fs);
  // a refused continuation (here: the governor disarmed) ends the run with 'error' and its reason
  const s2 = startLiveTf({ adapter: a, ladder, out: 0, levelDbfsRms: -50, durationS: 7 }), st2 = [];
  s2.on('stopped', (e) => st2.push(e));
  a.extend = () => { throw Object.assign(new Error('refused for the test'), { code: 'not-armed' }); };
  const t0 = Date.now(); while (!st2.length && Date.now() - t0 < 10000) await new Promise((r) => setTimeout(r, 50));
  assert.equal(st2[0]?.reason, 'error'); assert.equal(st2[0].code, 'not-armed'); assert.match(st2[0].message, /refused for the test/);
  assert.equal(LIVE_TF_CONTINUE_LEAD_S, 5);
  assert.throws(() => startLiveTf({ adapter: a, ladder, out: 0 }), (e) => e.code === 'level-missing');
  await a.close();
});

test('resetAveraging (AE E-51 v1.24): H̄/P/N_eff restart, the drift model and its lags stay; via LiveCore too', () => {
  const { y, startFrame, ref } = micStream({ h: delayIR(600.25, 0.5, 1024), seconds: 10, eps: 20e-6 });
  const core = new LiveCore({ fs, emit: () => {} });
  core.subscribe(1, { layer: 'tf', reference: 'stimulus', stimulus: ref, averaging: 'inf' });
  for (let o = 0; o < y.length; o += 4096) core.push(startFrame + o, y.subarray(o, Math.min(y.length, o + 4096)));
  const tf = core.subs.get(1).inst, model = { ...tf.model }, nl = tf.lags.length;
  assert.ok(tf.n > 20 && nl > 10);
  core.resetAveraging(1);
  assert.equal(tf.n, 0); assert.equal(tf.nEff, 0); assert.deepEqual(tf.model, model); assert.equal(tf.lags.length, nl); assert.equal(tf.warm, true);
  assert.equal(tf.read().status, 'waiting');
});

test('E-70a RA-3: Extend is refused while A ramps; after the ramp B continues at A\'s constant gain, seamless, phase across the preamble', async () => {
  const { a, ladder } = await simLive({ speed: 20 });
  const A = a.play(liveTfProgram({ out: 0, levelDbfsRms: -40, durationS: 30, phaseOffset: 123 }), { ladder });   // long: an overshooting poll under load stays ≥ 1 s before the fade-out
  assert.ok(A.preambleFrames > 0 && A.envelope.rampEndFrame === A.preambleFrames, 'live TF ramps over the whole preamble');
  assert.ok(Math.abs(A.envelope.fromDbfs + 50) < 1e-9 && A.envelope.rateDbPerS <= 0.6);
  assert.throws(() => a.extend(A.continuation, { durationS: 3 }), (e) => e.code === 'extend-during-ramp');
  await waitFrame(a, A.startFrame + A.envelope.rampEndFrame + 2400);
  const B = a.extend(A.continuation, { durationS: 3 });
  const seam = A.startFrame + A.durationFrames;
  assert.equal(B.startFrame, seam);
  assert.equal(B.preambleFrames, 0); assert.equal(B.envelope, null);
  const st = channelStimulus({ seed: 4242, L, fs, bandHz: [16, 21000], levelDbfsRms: -40 });
  const c0 = A.programStartFrame;                                       // phase = phaseOffset at the content start
  for (let f = seam - 3000; f < seam + 3000; f++) assert.equal(a.outputSample(0, f), st.period[(123 + f - c0) % L], `frame ${f}`);
  assert.equal(a.outputGainAt(seam - 1), 1); assert.equal(a.outputGainAt(seam), 1);
  // the preamble is the same periodic sequence, continuous into the content
  for (let f = c0 - 2000; f < c0 + 2000; f += 7) assert.ok(Math.abs(a.outputSample(0, f) - st.period[(((123 + f - c0) % L) + L) % L] * a.outputGainAt(f)) < 1e-7);
  A.stop(); await B.done;
  await a.close();
});

test('E-70: startLiveTf references the content start (TF frames only after the ramp); default A fits CC-4 with the preamble', async () => {
  const { a, ladder } = await simLive({ speed: 100 });
  const s = startLiveTf({ adapter: a, ladder, out: 0, levelDbfsRms: -40 });
  const r = s.reference, ch = s.status.chunks[0];
  assert.equal(r.outputStartFrame, ch.startFrame);
  assert.ok(r.startFrame > r.outputStartFrame && r.rampEndFrame === r.startFrame, JSON.stringify(r));
  assert.ok(ch.endFrame - ch.startFrame <= 120 * fs, `scheduled ${(ch.endFrame - ch.startFrame) / fs} s ≤ 120 s`);
  s.stop(); await a.close();
});
