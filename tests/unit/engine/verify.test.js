// §13.5 verify safety (architect; QE conditions): feed map { inputId: out } in the governor; verify plans bound to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SafetyGovernor, programFromPlan, pinkProgram } from '../../../src/engine/io/adapter.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { SAFETY_ERROR_CODES } from '../../../src/contracts/safety.js';
import { withLadder, RAMP_ROOM, confirmedPlan } from './_ladder.js';
import { createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { verifyReference, checkPlausibility } from '../../../src/engine/verify.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { decodeGolden } from '../../../src/contracts/golden-codec.js';
import { readFileSync } from 'node:fs';
import { bound, withId } from './_confirm.js';   // IC-2: confirmations are bound to the output

/** Stereo playback chain: in-L → full-range L (out 0), in-R → full-range R (out 1), both → sub (out 2). */
const stereo = () => { const t = simpleTopology(); t.inputs = [{ id: 'in-L', name: 'L', refDriver: 'drv-0' }, { id: 'in-R', name: 'R', refDriver: 'drv-1' }];
  t.routes = [{ input: 'in-L', driver: 'drv-0', gainDb: 0 }, { input: 'in-R', driver: 'drv-1', gainDb: 0 }, { input: 'in-L', driver: 'drv-2', gainDb: 0 }, { input: 'in-R', driver: 'drv-2', gainDb: 0 }]; return t; };
/** 2-way + sub on in-M (woofer 0, tweeter 1 confirmed 900 Hz, XO 2 kHz); hf: + in-T feeding only a protected HF driver on out 3. */
function twoWay({ hf = false } = {}) {
  const t = { described: { at: '2026-01-01T00:00:00.000Z', by: 'fixture' },   // BB-3: a described fixture
    inputs: [{ id: 'in-M', name: 'M', refDriver: 'drv-w' }],
    drivers: [{ id: 'drv-w', name: 'W', out: 0, way: 'low', protectionHpHz: null, band: { low: 'xo-200', high: 'xo-2k' }, trimDb: 0, group: 'm' },
              { id: 'drv-t', name: 'T', out: 1, way: 'high', protectionHpHz: 900, protectionConfirmed: true, band: { low: 'xo-2k', high: null }, trimDb: 0, group: 'm' },
              { id: 'drv-s', name: 'S', out: 2, way: 'sub', protectionHpHz: null, band: { low: 'hp-22', high: 'xo-200' }, trimDb: 0, group: 's' }],
    edges: [{ id: 'xo-200', kind: 'crossover', fcHz: 200, type: 'lr', order: 4, phase: 'zero' }, { id: 'xo-2k', kind: 'crossover', fcHz: 2000, type: 'lr', order: 4, phase: 'zero' },
            { id: 'hp-22', kind: 'protect-hp', fcHz: 22, type: 'lr', order: 8, phase: 'zero' }],
    routes: [{ input: 'in-M', driver: 'drv-w', gainDb: 0 }, { input: 'in-M', driver: 'drv-t', gainDb: 0 }, { input: 'in-M', driver: 'drv-s', gainDb: 0 }],
    timingRefDriver: 'drv-w' };
  if (hf) {
    t.inputs.push({ id: 'in-T', name: 'T', refDriver: 'drv-hf' });
    t.drivers.push({ id: 'drv-hf', name: 'HF', out: 3, way: 'high', protectionHpHz: 900, protectionConfirmed: true, band: { low: 'hp-2k', high: null }, trimDb: 0, group: 'hf' });
    t.edges.push({ id: 'hp-2k', kind: 'protect-hp', fcHz: 2000, type: 'lr', order: 4, phase: 'zero' });
    t.routes.push({ input: 'in-T', driver: 'drv-hf', gainDb: 0 });
  }
  return bound(t);
}
/** A contract-valid PredictResult (golden) with flat 0 dB per input, optionally + bumpDb over [f1, f2]. */
function predict(inputs, bump = null) {
  const p = decodeGolden(JSON.parse(readFileSync(new URL('../../../src/contracts/golden/predict-result-position.json', import.meta.url), 'utf8')));
  const f = Float32Array.from({ length: 481 }, (_, i) => 20 * Math.pow(2, i / 48)).filter((x) => x <= 20000);
  p.grid = { f };
  p.inputs = Object.fromEntries(inputs.map((id) => [id, { magDb6: new Float32Array(f.length), magDb3: Float32Array.from(f, (x) => (bump && x >= bump[0] && x <= bump[1] ? bump[2] : 0)) }]));
  p.drivers = null; p.timing = null;
  return p;
}

const CTX = { outputLabel: 'Example Interface 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: 48000 };
const vplan = (chs, policy) => buildPlan({ kind: 'verify', channels: chs }, policy ? { policy } : {});
const vchans = [{ out: 0, kind: 'main', inputId: 'in-L' }, { out: 1, kind: 'main', inputId: 'in-R' }];

test('codes (QE #5)', () => { for (const c of ['feed-map-invalid', 'feed-map-mismatch', 'verify-implausible', 'verify-reference-missing', 'verify-supervised-only', 'verify-options-invalid', 'verify-inconclusive']) assert.ok(SAFETY_ERROR_CODES[c], c); });

test('setFeedMap: validated (ids, policy outs, no output twice), deep-copied + frozen; verify plan bound to it', () => {
  const g = withId(new SafetyGovernor()); g.arm('k', { topology: stereo() });
  assert.throws(() => g.check(programFromPlan(vplan(vchans)), CTX), (e) => e.code === 'feed-map-mismatch', 'no feed map');
  for (const bad of [null, [], { 'in-L': 40 }, { 'in-L': 0, 'in-R': 0 }, { 'in-L': '0' }, { '': 1 }, new Proxy({}, {})])
    assert.throws(() => g.setFeedMap(bad), (e) => e.code === 'feed-map-invalid', JSON.stringify(bad));
  const src = { 'in-L': 0, 'in-R': 1 };
  g.disarm(); const fm = g.setFeedMap(src); g.arm('k');
  src['in-L'] = 1;                                                       // caller mutation changes nothing (QE #3)
  assert.ok(Object.isFrozen(fm)); assert.equal(g.feedMap['in-L'], 0);
  assert.ok(g.check(programFromPlan(vplan(vchans)), CTX).checked);
  assert.throws(() => g.check(programFromPlan(vplan([{ out: 0, kind: 'main', inputId: 'in-R' }])), CTX), (e) => e.code === 'feed-map-mismatch');
  assert.throws(() => g.check(programFromPlan(vplan([{ out: 0, kind: 'main', inputId: 'in-C' }])), CTX), (e) => e.code === 'feed-map-mismatch');
  // design runs and pink are unaffected by the feed map
  assert.ok(g.check(pinkProgram({ out: 2, levelDbfsRms: -50, durationS: 1 }), CTX).checked);
});

test('setFeedMap while playing → busy; a changed feed map disarms (→ ladder handles stale); the same map again does not', async () => {
  const a = createSimAdapter({ room: RAMP_ROOM, speed: 100 }); await a.open();   // E-90: RAMP_ROOM confirms the planned −35 (−40 below it)
  a.governor.setFeedMap({ 'in-L': 0, 'in-R': 1 }); a.governor.arm(a.deviceKey(), { topology: stereo() });
  const ladder = await withLadder(a, [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }]);
  const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: -40, durationS: 2 }), { ladder });
  assert.throws(() => a.governor.setFeedMap({ 'in-L': 1, 'in-R': 0 }), (e) => e.code === 'busy');
  await pb.done;
  a.governor.setFeedMap({ 'in-L': 0, 'in-R': 1 });
  assert.ok(a.governor.armed, 'unchanged map: stays armed');
  a.governor.setFeedMap({ 'in-L': 1, 'in-R': 0 });
  assert.equal(a.governor.armed, false);
  a.governor.arm(a.deviceKey());
  assert.throws(() => a.play(pinkProgram({ out: 0, levelDbfsRms: -40, durationS: 2 }), { ladder }), (e) => e.code === 'ladder-stale');
  await a.close();
});

test('D-046 amended: the governor/sim allow verify under strict (the live refusal sits in the WebAudio adapter); a feed output that is a protected driver output → refused (F-114)', async () => {
  const g = withId(new SafetyGovernor()); g.setFeedMap({ 'in-M': 0 }); g.arm('k', { topology: twoWay() });
  assert.ok(g.check(programFromPlan(vplan([{ out: 0, kind: 'main', inputId: 'in-M' }])), CTX).checked);
  assert.ok(g.check(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2, verifyInputId: 'in-M' }), CTX).checked);
  const g2 = withId(new SafetyGovernor()); g2.setFeedMap({ 'in-M': 1 }); g2.arm('k', { topology: twoWay() });   // out 1 = the tweeter's driver output
  assert.throws(() => g2.check(programFromPlan(vplan([{ out: 1, kind: 'main', inputId: 'in-M' }])), CTX), (e) => e.code === 'feed-map-mismatch' && /F-114/.test(e.message));
  const { SAFETY_ERROR_CODES: C } = await import('../../../src/contracts/safety.js');
  assert.equal(C['verify-tweeter-supervised-only'], undefined);
  // D-046: the live gate is unconditional (pure function), and the WebAudio adapter calls it before the ladder/scheduling
  const { assertLiveVerifyAllowed } = await import('../../../src/engine/io/verify-gate.js');
  assert.throws(() => assertLiveVerifyAllowed(programFromPlan(vplan([{ out: 0, kind: 'main', inputId: 'in-M' }]))), (e) => e.code === 'verify-supervised-only');
  assert.throws(() => assertLiveVerifyAllowed(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2, verifyInputId: 'in-M' })), (e) => e.code === 'verify-supervised-only');
  assertLiveVerifyAllowed(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2 }));
  assertLiveVerifyAllowed(programFromPlan(buildPlan({ channels: [{ out: 0, kind: 'main' }] })));
  const src = readFileSync(new URL('../../../src/engine/io/webaudio.js', import.meta.url), 'utf8');
  const play = src.slice(src.indexOf('    play(program, { startFrame, ladder } = {}) {'), src.indexOf('    extend(handle'));
  const gate = play.indexOf('assertLiveVerifyAllowed(program, governor.policy);'), check = play.indexOf('governor.check('), lad = play.indexOf('resolveLadderWatch('), sched = play.indexOf('scheduleChunk(');
  assert.ok(check >= 0 && gate > check && gate < lad && gate < sched, 'gate on the governor-checked program, before the ladder and scheduling');
  assert.doesNotMatch(src, /webdriver/);
});

test('owner profile (not strict): F-114 — an input feeding only mid/high runs with its required HP; mixed inputs are free after the probe', () => {
  const P = createSafetyPolicy({ capDbfsRms: -35, channels: [0, 1, 2, 3, 4] });
  const g = withId(new SafetyGovernor({ policy: P })); g.setFeedMap({ 'in-M': 0, 'in-T': 4 }); g.arm('k', { topology: twoWay({ hf: true }) });   // out 4: a feed output, not a driver output
  assert.deepEqual({ ...g.verifyRouting('in-T') }, { known: true, drivers: ['drv-hf'], nonFull: ['drv-hf'], feedsNonFull: true, feedsHigh: true, onlyHf: true, probeHpHz: 900, minHpHz: 1000 });
  assert.throws(() => g.check(programFromPlan(vplan([{ out: 4, kind: 'main', inputId: 'in-T' }], P)), CTX), (e) => e.code === 'stimulus-hp-required');
  assert.ok(g.check(programFromPlan(vplan([{ out: 4, kind: 'main', inputId: 'in-T', stimulusHpHz: 1000 }], P)), CTX).checked);
  assert.ok(g.check(programFromPlan(vplan([{ out: 0, kind: 'main', inputId: 'in-M' }])), CTX).checked, 'mixed input: full band after the probe');
});

test('verifyReference (QE #1): only from a contract-valid PredictResult; plain objects and looser thresholds refused', async () => {
  assert.throws(() => verifyReference({ inputs: {} }), (e) => e.code === 'verify-reference-missing');
  const a = createSimAdapter({ room: 'ideal', speed: 400 }); await a.open(); a.governor.setFeedMap({ 'in-L': 0, 'in-R': 1 }); a.governor.arm(a.deviceKey(), { topology: stereo() });
  const client = createEngineClient({ mode: 'inline' }), channels = buildPlan({ kind: 'verify', channels: vchans }).channels;
  const plain = { perInput: { 'in-L': { fHz: new Float32Array(31), db: new Float32Array(31) }, 'in-R': { fHz: new Float32Array(31), db: new Float32Array(31) } } };
  assert.equal((await runLevelLadder({ adapter: a, client, channels, plausibility: { reference: plain } })).code, 'verify-reference-missing');
  assert.equal((await runLevelLadder({ adapter: a, client, channels })).code, 'verify-reference-missing');
  const ref = verifyReference(predict(['in-L', 'in-R']));
  assert.equal((await runLevelLadder({ adapter: a, client, channels, plausibility: { reference: ref, maxDevDb: 60 } })).code, 'verify-options-invalid');
  await a.close();
});

test('verify ladder on the sim: plausible → ok + a verify run handle; a +10 dB bump over ≥ 3 bands → verify-implausible after step 1, nothing louder ever plays (QE #4)', async () => {
  const a = createSimAdapter({ room: 'ideal', speed: 400 }); await a.open(); a.governor.setFeedMap({ 'in-L': 0, 'in-R': 1 }); a.governor.arm(a.deviceKey(), { topology: stereo() });
  const client = createEngineClient({ mode: 'inline' }), plan = buildPlan({ kind: 'verify', channels: vchans });
  const played = []; const orig = a.play; a.play = (p, o) => { played.push(p.provenance); return orig(p, o); };
  // ideal room: out 0 gain 1 (0 dB), out 1 gain 0.8 (−1.9 dB, removed by the level alignment)
  const ok = await runLevelLadder({ adapter: a, client, channels: plan.channels, plausibility: { reference: verifyReference(predict(['in-L', 'in-R'])) } });
  assert.ok(ok.ok, JSON.stringify(ok));
  assert.ok(played.every((p) => p.verifyInputId), 'ladder steps carry the verify input');
  // a verify run needs the verify ladder; a design ladder can't start it (and vice versa)
  const vp = confirmedPlan(ok.handle, { kind: 'verify', channels: vchans });   // E-90: at the verify ladder's confirmed levels
  const v = a.play(programFromPlan(vp), { ladder: ok.handle }); v.stop(); await v.done;
  const design = await withLadder(a, [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }]);
  assert.throws(() => a.play(programFromPlan(vp), { ladder: design }), (e) => e.code === 'ladder-stale');
  // implausible: the prediction claims +10 dB at 2.5–5 kHz (4 bands) that the room doesn't have
  played.length = 0;
  const bad = await runLevelLadder({ adapter: a, client, channels: plan.channels, plausibility: { reference: verifyReference(predict(['in-L', 'in-R'], [2400, 5200, 10])) } });
  assert.equal(bad.code, 'verify-implausible'); assert.ok(bad.rows.length >= 3, JSON.stringify(bad.rows));
  assert.equal(played.length, 1, 'only the −50 dBFS first step was ever played');
  assert.equal(played[0].levelDbfsRms, -50);
  // a 2-band deviation is tolerated
  const two = await runLevelLadder({ adapter: a, client, channels: plan.channels, plausibility: { reference: verifyReference(predict(['in-L', 'in-R'], [2900, 4100, 10])) } });
  assert.ok(two.ok, JSON.stringify(two.code));
  await a.close();
});

test('F-114 probe (owner profile): an input with a tweeter gets the probe HP (its confirmed limit) on the first step only; evaluated from 1.5·HP', async () => {
  const a = createSimAdapter({ room: 'ideal', speed: 400, governor: new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -35 }) }) }); await a.open();
  a.governor.setFeedMap({ 'in-M': 0 }); a.governor.arm(a.deviceKey(), { topology: twoWay() });
  const client = createEngineClient({ mode: 'inline' }), plan = buildPlan({ kind: 'verify', channels: [{ out: 0, kind: 'main', inputId: 'in-M' }] });
  const played = []; const orig = a.play; a.play = (p, o) => { played.push(p.provenance); return orig(p, o); };
  const r = await runLevelLadder({ adapter: a, client, channels: plan.channels, plausibility: { reference: verifyReference(predict(['in-M'])) } });
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(played[0].stimulusHpHz, 900, 'probe at the confirmed tweeter limit');
  assert.ok(played.slice(1).every((p) => p.stimulusHpHz === null), 'full band only after plausibility passed');
  await a.close();
});

test('ladderSummary.at is wall-clock time (worker-ui); the 30 min expiry uses the monotonic clock', async () => {
  const { ladderSummary } = await import('../../../src/engine/ladder.js');
  const a = createSimAdapter({ room: 'ideal', speed: 400 }); await a.open(); a.governor.arm(a.deviceKey(), { topology: stereo() });
  const t0 = Date.now(), h = await withLadder(a, [{ out: 0, kind: 'main' }]);
  const at = Date.parse(ladderSummary(h).at);
  assert.ok(at >= t0 - 1000 && at <= Date.now() + 1000, `summary at ${ladderSummary(h).at}`);
  await a.close();
});

test('BUG-036: verifyGate is behavioural for every policy × program kind; the WebAudio play() path (plans AND ladder steps) calls it before scheduling', async () => {
  const { verifyGate, programKind, assertLiveVerifyAllowed } = await import('../../../src/engine/io/verify-gate.js');
  const { STRICT_POLICY } = await import('../../../src/engine/io/safety-policy.js');
  const policies = [STRICT_POLICY, createSafetyPolicy({ capDbfsRms: -30, channels: [0, 1, 2, 3] }), null];
  const kinds = { 'design-plan': null, 'verify-plan': 'verify-supervised-only', pink: null, 'verify-step': 'verify-supervised-only', 'live-tf': null, preview: null, unknown: null };
  for (const p of policies) for (const [k, want] of Object.entries(kinds)) assert.equal(verifyGate(p, k), want, `${p?.kind ?? 'none'} × ${k}`);
  // programKind on real programs (the ladder step is what runLevelLadder plays for verify channels)
  const { liveTfProgram } = await import('../../../src/engine/io/adapter.js');
  assert.equal(programKind(programFromPlan(vplan(vchans)).provenance), 'verify-plan');
  assert.equal(programKind(programFromPlan(buildPlan({ channels: [{ out: 0, kind: 'main' }] })).provenance), 'design-plan');
  assert.equal(programKind(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2, verifyInputId: 'in-L' }).provenance), 'verify-step');
  assert.equal(programKind(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2 }).provenance), 'pink');
  assert.equal(programKind(liveTfProgram({ out: 0, levelDbfsRms: -40, durationS: 5 }).provenance), 'live-tf');
  for (const p of policies) assert.throws(() => assertLiveVerifyAllowed(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2, verifyInputId: 'in-L' }), p), (e) => e.code === 'verify-supervised-only');
  // static: play() is the only scheduling entry for plans and ladder steps (runLevelLadder → adapter.play); extend() only continues live-TF chunks
  const src = readFileSync(new URL('../../../src/engine/io/webaudio.js', import.meta.url), 'utf8');
  const play = src.slice(src.indexOf('    play(program, { startFrame, ladder } = {}) {'), src.indexOf('    extend(handle'));
  assert.ok(play.indexOf('assertLiveVerifyAllowed(program, governor.policy);') > play.indexOf('governor.check(') && play.indexOf('assertLiveVerifyAllowed(') < play.indexOf('scheduleChunk('));
  const ext = src.slice(src.indexOf('    extend(handle'), src.indexOf('    /** Live-analysis port'));
  // §14: extend builds continuations only through continuationProgram, which continues ONLY live-TF and continuous chunks
  assert.match(ext, /continuationProgram\(A\.program, d\)/, 'extend builds only live-TF / continuous continuations');
  const { continuationProgram } = await import('../../../src/engine/io/adapter.js');
  assert.throws(() => continuationProgram({ provenance: programFromPlan(vplan(vchans)).provenance, playFrames: 48000, periodSamples: 65536 }, 5), (e) => e.code === 'continuation-mismatch');
  assert.throws(() => continuationProgram({ provenance: pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2, verifyInputId: 'in-L' }).provenance, playFrames: 48000, periodSamples: 65536 }, 5), (e) => e.code === 'continuation-mismatch');
  assert.equal((src.match(/scheduleChunk\(/g) ?? []).length, 3, 'scheduleChunk: definition + play + extend only');
  const lad = readFileSync(new URL('../../../src/engine/ladder.js', import.meta.url), 'utf8');
  // BUG-124: both ladder play paths (ramp steps and plausibility steps) pass an explicit startFrame
  assert.equal((lad.match(/adapter\.play\(prog, \{ startFrame: [^}]*, ladder: stepHandle \}\)/g) ?? []).length, 2, 'ladder ramp and plausibility steps go through adapter.play');
  assert.equal((lad.match(/adapter\.play\(/g) ?? []).length, 2, 'no other play path in the ladder');
});

test('F-114 v1.27 room noise: a noisy room → verify-inconclusive after the −50 step (never a pass); with explicit consent the check repeats at −45/−40, then stops', async () => {
  const { ROOMS } = await import('../../../src/engine/io/sim-room.js');
  const room = { ...ROOMS.ideal, noise: { rmsDbfs: -48, color: 'white', seed: 5 } };   // white noise swamps the pink's upper bands
  const a = createSimAdapter({ room, speed: 400 }); await a.open(); a.governor.setFeedMap({ 'in-L': 0 }); a.governor.arm(a.deviceKey(), { topology: stereo() });
  const client = createEngineClient({ mode: 'inline' }), channels = buildPlan({ kind: 'verify', channels: [{ out: 0, kind: 'main', inputId: 'in-L' }] }).channels;
  const played = []; const orig = a.play; a.play = (p, o) => { played.push(p.provenance.levelDbfsRms); return orig(p, o); };
  const ref = verifyReference(predict(['in-L']));
  const r1 = await runLevelLadder({ adapter: a, client, channels, plausibility: { reference: ref } });
  assert.equal(r1.code, 'verify-inconclusive', JSON.stringify(r1));
  assert.deepEqual(played, [-50]);
  played.length = 0;
  const r2 = await runLevelLadder({ adapter: a, client, channels, plausibility: { reference: ref, retryInconclusive: true } });
  assert.ok(['verify-inconclusive', 'verify-implausible'].includes(r2.code) || r2.ok, JSON.stringify(r2.code));
  assert.ok(played.every((l) => l <= -40) || r2.ok, `never above −40 before plausibility passed: ${played}`);
  if (r2.code === 'verify-inconclusive') assert.deepEqual(played, [-50, -45, -40]);
  await a.close();
});

test('checkPlausibility: inconclusive bands break adjacency and never count as a pass', async () => {
  const { PLAUSIBILITY } = await import('../../../src/engine/verify.js');
  assert.equal(PLAUSIBILITY.ambientS, 2); assert.equal(PLAUSIBILITY.noiseMarginDb, 10); assert.equal(PLAUSIBILITY.minEvaluable, 8);
  // synthetic: the mic = stimulus exactly (flat 0 dB reference) except a +10 dB deviation on bands 2–4 kHz;
  // ambient just below the mic in the middle of those three → the run of 3 is broken → not implausible
  const fs = 48000, prog = pinkProgram({ out: 0, levelDbfsRms: -40, durationS: 4 });
  const x = prog.buffers.get(0).subarray(0, fs * 3);
  const ref = verifyReference(predict(['in-L'])).perInput['in-L'];
  const base = checkPlausibility({ x, fs, program: prog, ref });
  assert.equal(base.status, 'ok', 'self-consistent: mic = stimulus, flat prediction');
  const bump = { ...ref, db: Float32Array.from(ref.db, (v, i) => (ref.fHz[i] >= 1900 && ref.fHz[i] <= 4100 ? -10 : v)) };
  assert.equal(checkPlausibility({ x, fs, program: prog, ref: bump }).status, 'implausible');
  const est = (await import('../../../src/engine/roomnoise.js')).NoiseEstimator;
  const e = new est({ fs, bands: 3 }); e.push(x); const mic = e.result().spectrum;
  const amb = Float32Array.from(mic, (v, i) => (Math.abs(ref.fHz[i] - 3150) < 200 ? v - 5 : v - 40));   // the middle band within 10 dB of the noise
  const r = checkPlausibility({ x, fs, program: prog, ref: bump, ambient: amb });
  assert.equal(r.status, 'ok', `adjacency broken by the inconclusive band: ${JSON.stringify(r.rows)}`);
  assert.ok(r.inconclusive.some((f) => Math.abs(f - 3150) < 200));
  const all = checkPlausibility({ x, fs, program: prog, ref, ambient: Float32Array.from(mic, (v) => v - 3) });
  assert.equal(all.status, 'inconclusive', 'nothing evaluable → never a pass');
});

test('BUG-037: worker-ui\'s browser parameters (verify plan tPreS 0.6, blocks 3, level −45, in-L → out 0, liveStream audio, default room, real-time-ish speed) run integer capture windows', async () => {
  const a = createSimAdapter({ room: 'default', speed: 20, liveStream: 'audio' }); await a.open();
  a.governor.setFeedMap({ 'in-L': 0, 'in-R': 1 }); a.governor.arm(a.deviceKey(), { topology: stereo() });
  const caps = []; const orig = a.capture; a.capture = (s, n, p) => { caps.push([s, n]); return orig(s, n, p); };
  const channels = buildPlan({ kind: 'verify', tPreS: 0.6, channels: [{ out: 0, inputId: 'in-L', kind: 'main', role: 'L', trimDb: 0 }], levelDbfsRms: -45, sampleRate: 48000, blocks: 3, timingRef: { out: 0 } }).channels;
  const golden = decodeGolden(JSON.parse(readFileSync(new URL('../../../src/contracts/golden/predict-result-position.json', import.meta.url), 'utf8')));
  const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels, plausibility: { reference: verifyReference(golden) } });
  assert.ok(r.ok || ['verify-implausible', 'verify-inconclusive'].includes(r.code), JSON.stringify(r));
  assert.ok(caps.length >= 3 && caps.every(([s, n]) => Number.isInteger(s) && Number.isInteger(n) && n > 0), JSON.stringify(caps));
  assert.ok(caps.some(([, n]) => n === 2 * 48000), 'the 2 s verify ambient window');
  await a.close();
});

test('plausibility options are strictly typed (QE): strings, NaN, Infinity, malformed bands → refused; stricter numbers ok', async () => {
  const { plausibilityRules } = await import('../../../src/engine/verify.js');
  for (const o of [{ maxDevDb: '6' }, { maxDevDb: NaN }, { maxDevDb: Infinity }, { adjacentBands: '3' }, { adjacentBands: 2.5 }, { bandHz: ['50', 10000] }, { bandHz: [50] },
                   { bandHz: [NaN, 10000] }, { alignBandHz: '500-2000' }, { retryInconclusive: 'yes' }, { maxDevDb: null }])
    assert.throws(() => plausibilityRules(o), (e) => e.code === 'verify-options-invalid', JSON.stringify(o));
  assert.equal(plausibilityRules({ maxDevDb: 4, adjacentBands: 2 }).maxDevDb, 4);
  assert.deepEqual(plausibilityRules({}).bandHz, [50, 10000]);
});

test('sim room "unfiltered" (QE E2E): ≥ 4 adjacent thirds +≥ 6 dB around 3–6 kHz on outs 0/1 → a verify ladder against a flat prediction is implausible', async () => {
  const { ROOMS, SimRoom } = await import('../../../src/engine/io/sim-room.js');
  const room = new SimRoom(ROOMS.unfiltered, 48000), h = room.irs.get(0);
  const mag = (f) => { let re = 0, im = 0; for (let n = 0; n < h.length; n++) { const w = -2 * Math.PI * f * n / 48000; re += h[n] * Math.cos(w); im += h[n] * Math.sin(w); } return 10 * Math.log10(re * re + im * im); };
  const thirds = [2500, 3150, 4000, 5000, 6300].map(mag);
  assert.ok(thirds.filter((v) => v > 6.5).length >= 4, `bump ${thirds.map((v) => v.toFixed(1))}`);
  assert.ok(Math.abs(mag(500)) < 0.5 && Math.abs(mag(15000)) < 1.5, 'flat elsewhere');
  const a = createSimAdapter({ room: 'unfiltered', speed: 400 }); await a.open(); a.governor.setFeedMap({ 'in-L': 0, 'in-R': 1 }); a.governor.arm(a.deviceKey(), { topology: stereo() });
  const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: buildPlan({ kind: 'verify', channels: vchans }).channels,
                                  plausibility: { reference: verifyReference(predict(['in-L', 'in-R'])) } });
  assert.equal(r.code, 'verify-implausible', JSON.stringify(r.code));
  await a.close();
});
