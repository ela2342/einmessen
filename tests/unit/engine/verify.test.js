// §13.5 verify safety (architect; QE conditions): feed map { inputId: out } in the governor; verify plans bound to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SafetyGovernor, programFromPlan, pinkProgram } from '../../../src/engine/io/adapter.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { SAFETY_ERROR_CODES } from '../../../src/contracts/safety.js';
import { withLadder } from './_ladder.js';
import { createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { verifyReference, checkPlausibility } from '../../../src/engine/verify.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { decodeGolden } from '../../../src/contracts/golden-codec.js';
import { readFileSync } from 'node:fs';

/** Stereo playback chain: in-L → full-range L (out 0), in-R → full-range R (out 1), both → sub (out 2). */
const stereo = () => { const t = simpleTopology(); t.inputs = [{ id: 'in-L', name: 'L', refDriver: 'drv-0' }, { id: 'in-R', name: 'R', refDriver: 'drv-1' }];
  t.routes = [{ input: 'in-L', driver: 'drv-0', gainDb: 0 }, { input: 'in-R', driver: 'drv-1', gainDb: 0 }, { input: 'in-L', driver: 'drv-2', gainDb: 0 }, { input: 'in-R', driver: 'drv-2', gainDb: 0 }]; return t; };
/** 2-way + sub on in-M (woofer 0, tweeter 1 confirmed 900 Hz, XO 2 kHz); hf: + in-T feeding only a protected HF driver on out 3. */
function twoWay({ hf = false } = {}) {
  const t = { inputs: [{ id: 'in-M', name: 'M', refDriver: 'drv-w' }],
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
  return t;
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

const CTX = { outputLabel: 'BlackHole 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: 48000 };
const vplan = (chs, policy) => buildPlan({ kind: 'verify', channels: chs }, policy ? { policy } : {});
const vchans = [{ out: 0, kind: 'main', inputId: 'in-L' }, { out: 1, kind: 'main', inputId: 'in-R' }];

test('codes (QE #5)', () => { for (const c of ['feed-map-invalid', 'feed-map-mismatch', 'verify-implausible', 'verify-reference-missing', 'verify-supervised-only']) assert.ok(SAFETY_ERROR_CODES[c], c); });

test('setFeedMap: validated (ids, policy outs, no output twice), deep-copied + frozen; verify plan bound to it', () => {
  const g = new SafetyGovernor(); g.arm('k', { topology: stereo() });
  assert.throws(() => g.check(programFromPlan(vplan(vchans)), CTX), (e) => e.code === 'feed-map-mismatch', 'no feed map');
  for (const bad of [null, [], { 'in-L': 5 }, { 'in-L': 0, 'in-R': 0 }, { 'in-L': '0' }, { '': 1 }, new Proxy({}, {})])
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
  const a = createSimAdapter({ room: 'ideal', speed: 100 }); await a.open();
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
  const g = new SafetyGovernor(); g.setFeedMap({ 'in-M': 0 }); g.arm('k', { topology: twoWay() });
  assert.ok(g.check(programFromPlan(vplan([{ out: 0, kind: 'main', inputId: 'in-M' }])), CTX).checked);
  assert.ok(g.check(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2, verifyInputId: 'in-M' }), CTX).checked);
  const g2 = new SafetyGovernor(); g2.setFeedMap({ 'in-M': 1 }); g2.arm('k', { topology: twoWay() });   // out 1 = the tweeter's driver output
  assert.throws(() => g2.check(programFromPlan(vplan([{ out: 1, kind: 'main', inputId: 'in-M' }])), CTX), (e) => e.code === 'feed-map-mismatch' && /F-114/.test(e.message));
  const { SAFETY_ERROR_CODES: C } = await import('../../../src/contracts/safety.js');
  assert.equal(C['verify-tweeter-supervised-only'], undefined);
  // the WebAudio adapter refuses live verify under strict/webdriver before any output (static: not instantiable in Node)
  const src = readFileSync(new URL('../../../src/engine/io/webaudio.js', import.meta.url), 'utf8');
  assert.match(src, /governor\.policy\.kind === 'strict' \|\| globalThis\.navigator\?\.webdriver === true\)\)\s*throw new SafetyError\('verify-supervised-only'/);
  assert.ok(src.indexOf("'verify-supervised-only'") < src.indexOf('resolveLadderExpectation(ladder, program, adapter)'), 'refused before the ladder and before scheduling');
});

test('owner profile (not strict): F-114 — an input feeding only mid/high runs with its required HP; mixed inputs are free after the probe', () => {
  const P = createSafetyPolicy({ capDbfsRms: -35, channels: [0, 1, 2, 3, 4] });
  const g = new SafetyGovernor({ policy: P }); g.setFeedMap({ 'in-M': 0, 'in-T': 4 }); g.arm('k', { topology: twoWay({ hf: true }) });   // out 4: a feed output, not a driver output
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
  assert.equal((await runLevelLadder({ adapter: a, client, channels, plausibility: { reference: ref, maxDevDb: 60 } })).code, 'verify-reference-missing');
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
  const v = a.play(programFromPlan(plan), { ladder: ok.handle }); v.stop(); await v.done;
  const design = await withLadder(a, [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }]);
  assert.throws(() => a.play(programFromPlan(plan), { ladder: design }), (e) => e.code === 'ladder-stale');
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
