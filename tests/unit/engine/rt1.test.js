// RT-1 (AD challenges.md §26, high): the engine is the authority for the stimulus protection HP (E-03b). The governor
// holds a frozen copy of the topology (arm/setTopology) and refuses every path whose HP is below the engine's minimum.
import test, { after } from 'node:test';
import { withDriversDescribed } from '../../../src/contracts/session.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import assert from 'node:assert/strict';
import { SafetyGovernor, pinkProgram, liveTfProgram, programFromPlan } from '../../../src/engine/io/adapter.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { render, play as previewPlay } from '../../../src/engine/io/preview.js';
import { maxGainDb } from '../../../src/contracts/taps.js';
import { SAFETY_ERROR_CODES } from '../../../src/contracts/safety.js';
import { withLadder, RAMP_ROOM } from './_ladder.js';   // E-90: RAMP_ROOM confirms −35 (the loud rooms stop at −50)
import { bound, withId } from './_confirm.js';

const fs = 48000;
/** 2-way + sub, mono: woofer 0 (200…2000 Hz), tweeter 1 (≥ 2 kHz, confirmed protection 900 Hz → min = XO/2 = 1000 Hz), sub 2. */
function topo3(o = {}) {
  return bound(withDriversDescribed({   // BB-3 / AD §108: a described fixture, per driver
    inputs: [{ id: 'in-M', name: 'M', refDriver: 'drv-w' }],
    drivers: [
      { id: 'drv-w', name: 'Woofer', out: 0, way: 'low', protectionHpHz: null, band: { low: 'xo-200', high: 'xo-2k' }, trimDb: 0, group: 'main' },
      { id: 'drv-t', name: 'Tweeter', out: 1, way: 'high', protectionHpHz: 900, protectionConfirmed: true, band: { low: 'xo-2k', high: null }, trimDb: 0, group: 'main', ...o.tweeter },
      { id: 'drv-sub', name: 'Sub', out: 2, way: 'sub', protectionHpHz: null, band: { low: 'hp-22', high: 'xo-200' }, trimDb: 0, group: 'sub' },
    ],
    edges: [{ id: 'xo-200', kind: 'crossover', fcHz: 200, type: 'lr', order: 4, phase: 'zero' }, { id: 'xo-2k', kind: 'crossover', fcHz: 2000, type: 'lr', order: 4, phase: 'zero' },
            { id: 'hp-22', kind: 'protect-hp', fcHz: 22, type: 'lr', order: 8, phase: 'zero' }],
    routes: [{ input: 'in-M', driver: 'drv-w', gainDb: 0 }, { input: 'in-M', driver: 'drv-t', gainDb: 0 }, { input: 'in-M', driver: 'drv-sub', gainDb: 0 }],
    timingRefDriver: 'drv-w',
  }));   // IC-2: `true` → the binding for the sim output
}
const CTX = { outputLabel: 'BlackHole 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: fs };
const armed = (t = topo3()) => { const g = withId(new SafetyGovernor()); g.arm('k', { topology: t }); return g; };
const chans = (hp = 1000, o = {}) => [{ out: 0, kind: 'main', driverId: 'drv-w' }, { out: 1, kind: 'main', driverId: 'drv-t', stimulusHpHz: hp, ...o }, { out: 2, kind: 'sub', driverId: 'drv-sub' }];

test('codes exist in SAFETY_ERROR_CODES (QE #6)', () => {
  for (const c of ['tweeter-unconfirmed', 'unprotected-hf-driver', 'stimulus-hp-required', 'output-not-in-topology', 'driver-mismatch', 'preview-hp-mask', 'topology-invalid']) assert.ok(SAFETY_ERROR_CODES[c], c);
});

test('arm refusals: unconfirmed tweeter, HF driver without a lower edge, topology errors, a Proxy (QE #5)', () => {
  const g = withId(new SafetyGovernor());
  // E-03b v1.49 (AE): a protectionHpHz that isn't confirmed → 'protection-unconfirmed' for ANY way; 'tweeter-unconfirmed'
  // stays for a 'high' driver without any value
  assert.throws(() => g.arm('k', { topology: topo3({ tweeter: { protectionConfirmed: false } }) }), (e) => e.code === 'protection-unconfirmed');
  assert.throws(() => g.arm('k', { topology: topo3({ tweeter: { protectionConfirmed: undefined } }) }), (e) => e.code === 'protection-unconfirmed');
  const fullUnconf = topo3(); fullUnconf.drivers[0].protectionHpHz = 100; fullUnconf.drivers[0].protectionConfirmed = false;
  assert.throws(() => g.arm('k', { topology: fullUnconf }), (e) => e.code === 'protection-unconfirmed', 'a full-range driver with an unconfirmed limit too');
  let fullConf = topo3(); fullConf.drivers[0].protectionHpHz = 100; fullConf.drivers[0].protectionConfirmed = true; fullConf = bound(fullConf);
  const gc = withId(new SafetyGovernor()); gc.arm('k', { topology: fullConf });
  assert.equal(gc.requiredHpByOutput()[0], 100, 'v1.48: a confirmed limit raises the stimulus HP whatever the way (owner tops 100 Hz)');
  assert.throws(() => g.arm('k', { topology: topo3({ tweeter: { protectionHpHz: null } }) }), (e) => e.code === 'tweeter-unconfirmed');
  assert.throws(() => g.arm('k', { topology: topo3({ tweeter: { band: { low: null, high: null } } }) }), (e) => e.code === 'unprotected-hf-driver');
  const dup = topo3(); dup.drivers[2].out = 1;                           // QE #1: two drivers on one out = duplicate-output (error)
  assert.throws(() => g.arm('k', { topology: dup }), (e) => e.code === 'topology-invalid');
  assert.throws(() => g.arm('k', { topology: new Proxy(topo3(), {}) }), (e) => e.code === 'topology-invalid');
  assert.equal(g.armed, false);
  // mid driver: XO_low/2 automatically, no confirmation needed
  const mid = topo3({ tweeter: { way: 'mid', protectionHpHz: null, protectionConfirmed: undefined } });
  const g2 = withId(new SafetyGovernor()); g2.arm('k', { topology: mid });
  assert.deepEqual(g2.requiredHpByOutput(), { 0: null, 1: 1000, 2: null });
});

test('frozen copy (QE #5): mutating the caller topology or the copy changes nothing', () => {
  const t = topo3(), g = armed(t);
  t.drivers[1].protectionHpHz = 20; t.drivers[1].way = 'full'; t.edges[1].fcHz = 20; t.routes.length = 0;
  assert.equal(g.requiredHpByOutput()[1], 1000);
  assert.throws(() => g.check(pinkProgram({ out: 1, levelDbfsRms: -50, durationS: 1, stimulusHpHz: 20 }), CTX), (e) => e.code === 'stimulus-hp-required');
});

test('pink / identify / ladder-step path: tweeter HP null, 20 Hz, XO/2 − 1 Hz, XO/2 − 1e-9 → refused; exactly XO/2 → ok; out not in topology → refused', () => {
  const g = armed();
  for (const hp of [null, 20, 999, 1000 - 1e-9]) assert.throws(() => g.check(pinkProgram({ out: 1, levelDbfsRms: -50, durationS: 1, stimulusHpHz: hp }), CTX), (e) => e.code === 'stimulus-hp-required', `hp ${hp}`);
  for (const hp of [1000, 1000 + 1e-9, 1500]) assert.ok(g.check(pinkProgram({ out: 1, levelDbfsRms: -50, durationS: 1, stimulusHpHz: hp }), CTX).checked, `hp ${hp}`);
  assert.ok(g.check(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 1 }), CTX).checked, 'woofer: no minimum');
  const two = topo3(); two.drivers.pop(); two.routes.pop(); two.edges.pop(); two.drivers[0].band.low = null;
  const g2 = armed(two);
  assert.throws(() => g2.check(pinkProgram({ out: 2, levelDbfsRms: -50, durationS: 1 }), CTX), (e) => e.code === 'output-not-in-topology');
});

test('measurement path: plan HP below the minimum or a foreign driverId → refused; correct plan (with or without driverId) → ok', () => {
  const g = armed();
  assert.ok(g.check(programFromPlan(buildPlan({ channels: chans(1000) })), CTX).checked);
  assert.throws(() => g.check(programFromPlan(buildPlan({ channels: chans(999) })), CTX), (e) => e.code === 'stimulus-hp-required');
  assert.throws(() => g.check(programFromPlan(buildPlan({ channels: chans(1000, { stimulusHpHz: undefined }) })), CTX), (e) => e.code === 'stimulus-hp-required');
  assert.ok(g.check(programFromPlan(buildPlan({ channels: chans(1000, { driverId: undefined }) })), CTX).checked, 'no driverId: bound to the driver on its out');
  assert.throws(() => g.check(programFromPlan(buildPlan({ channels: chans(1000, { driverId: 'drv-w' }) })), CTX), (e) => e.code === 'driver-mismatch');
});

test('live-TF path incl. a continuation: same rule (QE #6, identical code)', () => {
  const g = armed();
  assert.throws(() => g.check(liveTfProgram({ out: 1, levelDbfsRms: -40, durationS: 5 }), CTX), (e) => e.code === 'stimulus-hp-required');
  const A = g.check(liveTfProgram({ out: 1, levelDbfsRms: -40, durationS: 5, stimulusHpHz: 1000 }), CTX);
  const B = liveTfProgram({ out: 1, levelDbfsRms: -40, durationS: 3, stimulusHpHz: 1000, phaseOffset: (A.playFrames - A.preambleFrames) % 65536 }, { continuation: true });
  assert.ok(g.check(B, { ...CTX, continuation: { prev: A } }).checked);
});

test('play({ provenance }) (QE #4): governor generates the program; the same validation; HP below → refused; SP-2 for caller buffers unchanged', async () => {
  const a = createSimAdapter({ room: 'ideal', speed: 400 }); await a.open(); a.governor.arm(a.deviceKey(), { topology: topo3() });
  const ok = pinkProgram({ out: 1, levelDbfsRms: -55, durationS: 1, stimulusHpHz: 1000 });
  const pb = a.play({ provenance: ok.provenance });
  assert.ok(a.outputTap.buffers.get(1).every((v, i) => v === ok.buffers.get(1)[i]), 'governor-generated = engine stimulus');
  await pb.done;
  assert.throws(() => a.play({ provenance: { ...ok.provenance, stimulusHpHz: 20 } }), (e) => e.code === 'stimulus-hp-required');
  // hand-built buffers that claim a compliant HP but carry full-band pink → SP-2 refuses (bits ≠ regeneration)
  const forged = { ...ok, buffers: new Map([[1, pinkProgram({ out: 1, levelDbfsRms: -55, durationS: 1 }).buffers.get(1)]]) };
  assert.throws(() => a.play(forged), (e) => e.code === 'provenance');
  await a.close();
});

test('ladder path: a ladder whose tweeter HP is below the minimum is refused at its first tweeter step', async () => {
  const a = createSimAdapter({ room: 'ideal', speed: 400 }); await a.open(); a.governor.arm(a.deviceKey(), { topology: topo3() });
  await assert.rejects(withLadder(a, chans(500)), (e) => e.code === 'stimulus-hp-required');
  const ladder = await withLadder(a, chans(1000));
  assert.ok(ladder);
  await a.close();
});

test('setTopology: refused while playing; stays armed on a safer change; disarms on a riskier one (→ ladder stale); arm with another topology while playing stops it', async () => {
  const a = createSimAdapter({ room: RAMP_ROOM, speed: 100 }); await a.open(); a.governor.arm(a.deviceKey(), { topology: topo3() });
  const ladder = await withLadder(a, chans(1000));
  const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: -40, durationS: 2 }), { ladder });
  assert.throws(() => a.governor.setTopology(topo3({ tweeter: { protectionHpHz: 1500 } })), (e) => e.code === 'busy');
  await pb.done;
  const safer = a.governor.setTopology(topo3({ tweeter: { protectionHpHz: 1500 } }));
  assert.deepEqual({ ...safer }, { disarmed: false, reason: null }); assert.ok(a.governor.armed);
  assert.equal(a.governor.requiredHpByOutput()[1], 1500);
  assert.throws(() => a.play(pinkProgram({ out: 1, levelDbfsRms: -40, durationS: 1, stimulusHpHz: 1000 }), { ladder }), (e) => e.code === 'stimulus-hp-required');
  const riskier = a.governor.setTopology(topo3());
  assert.equal(riskier.disarmed, true); assert.match(riskier.reason, /lowered/); assert.equal(a.governor.armed, false);
  a.governor.arm(a.deviceKey());                                       // re-arm keeps the governor's (new) topology
  assert.throws(() => a.play(pinkProgram({ out: 0, levelDbfsRms: -40, durationS: 2 }), { ladder }), (e) => e.code === 'ladder-stale');
  // arm with a DIFFERENT topology while playing → everything stops, new token (QE #3)
  const l2 = await withLadder(a, chans(1000));
  const pb2 = a.play(pinkProgram({ out: 0, levelDbfsRms: -40, durationS: 10 }), { ladder: l2 });
  a.governor.arm(a.deviceKey(), { topology: topo3({ tweeter: { protectionHpHz: 1100 } }) });
  assert.equal(await pb2.done, 'stopped');
  assert.throws(() => a.play(pinkProgram({ out: 0, levelDbfsRms: -40, durationS: 2 }), { ladder: l2 }), (e) => e.code === 'ladder-stale');
  await a.close();
});

test('preview path (AE −50 dB floor): full-band pink or an LR4 one octave too low → preview-hp-mask; a 2401-tap FIR HP at XO passes; render for another topology → preview-binding', async () => {
  const lp = (n, fc) => { const h = new Float64Array(n), m = (n - 1) / 2; for (let i = 0; i < n; i++) { const x = i - m, s = x === 0 ? 2 * fc / fs : Math.sin(2 * Math.PI * fc / fs * x) / (Math.PI * x); h[i] = s * (0.54 - 0.46 * Math.cos(2 * Math.PI * i / (n - 1))); } return h; };
  const scaleTo = (h, db) => { const t = Float32Array.from(h); const g = Math.pow(10, (db - maxGainDb(t, fs).maxGainDb) / 20); return Float32Array.from(t, (v) => v * g); };
  const hp2k = Float64Array.from(lp(2401, 2000), (v, i) => (i === 1200 ? 1 : 0) - v), dirac = Float64Array.from({ length: 2401 }, (_, i) => (i === 1200 ? 1 : 0));
  const f = (out, driver, taps) => ({ out, role: driver, driver, taps: scaleTo(taps, -0.2), sampleRate: fs, preDelaySamples: 1200, lengthSamples: taps.length });
  const design = (tw) => ({ filters: [f(0, 'drv-w', lp(2401, 2000)), f(1, 'drv-t', tw), f(2, 'drv-sub', lp(2401, 200))], checks: { cutOnlyPass: true } });
  const t = topo3();
  const a = createSimAdapter({ room: RAMP_ROOM, speed: 400 }); await a.open(); a.governor.arm(a.deviceKey(), { topology: t });
  const ladder = await withLadder(a, chans(1000));
  const bad = await render({ design: design(dirac), topology: t, source: { kind: 'pink', durationS: 2 }, sampleRate: fs });
  assert.throws(() => previewPlay(bad, { adapter: a, ladder, design: design(dirac), topology: t }), (e) => e.code === 'preview-hp-mask');
  const good = await render({ design: design(hp2k), topology: t, source: { kind: 'pink', durationS: 2 }, sampleRate: fs });
  const pb = previewPlay(good, { adapter: a, ladder, design: design(hp2k), topology: t });
  await pb.done;
  // an LR4-magnitude HP one octave too low (minHp/2 = 500 Hz): −6 dB at 500 Hz vs a mask of −24.6 dB → refused (AE)
  const { lr4HpMag } = await import('../../../src/engine/stimulus.js');
  const lr4At = (fc) => { const N = 4096, re = new Float64Array(N / 2 + 1); for (let k = 0; k <= N / 2; k++) re[k] = lr4HpMag(k * fs / N, fc);
    const h = new Float64Array(2401);
    for (let i = 0; i < 2401; i++) { let v = 0; for (let k = 0; k <= N / 2; k++) v += (k === 0 || k === N / 2 ? 1 : 2) * re[k] * Math.cos(2 * Math.PI * k * (i - 1200) / N); h[i] = v / N * (0.54 - 0.46 * Math.cos(2 * Math.PI * i / 2400)); } return h; };
  const low = await render({ design: design(lr4At(500)), topology: t, source: { kind: 'pink', durationS: 2 }, sampleRate: fs });
  assert.throws(() => previewPlay(low, { adapter: a, ladder, design: design(lr4At(500)), topology: t }), (e) => e.code === 'preview-hp-mask');
  const other = topo3({ tweeter: { protectionHpHz: 1200 } });
  const r3 = await render({ design: design(hp2k), topology: other, source: { kind: 'pink', durationS: 2 }, sampleRate: fs });
  assert.throws(() => previewPlay(r3, { adapter: a, ladder, design: design(hp2k), topology: other }), (e) => e.code === 'preview-binding');
  await a.close();
});

test('AD TG-1: no legacy bypass — arm without a topology (undefined/null) → topology-required; setTopology(null) refused; a plain topology works', () => {
  const g = withId(new SafetyGovernor());
  assert.throws(() => g.arm('k'), (e) => e.code === 'topology-required');
  assert.throws(() => g.arm('k', { topology: null }), (e) => e.code === 'topology-required');
  assert.equal(g.armed, false);
  g.arm('k', { topology: simpleTopology() });
  assert.deepEqual(g.requiredHpByOutput(), { 0: null, 1: null, 2: null });
  assert.ok(g.check(pinkProgram({ out: 1, levelDbfsRms: -50, durationS: 1 }), CTX).checked, 'declared full-range: no minimum');
  assert.throws(() => g.setTopology(null), (e) => e.code === 'topology-required');
  g.disarm(); g.arm('k');                                               // re-arm without passing it again: the held topology stays
  assert.ok(g.armed && g.hasTopology);
});

test('describeStimulus (architect §11.2): played level/peak from the generator period, after the HP; equals the governor-checked buffers', async () => {
  const { describeStimulus } = await import('../../../src/engine/plan.js');
  const plan = buildPlan({ channels: chans(1000), levelDbfsRms: -40 });
  const d = describeStimulus(plan), prog = programFromPlan(plan);
  assert.equal(d.length, 3);
  const tw = d.find((x) => x.out === 1), wo = d.find((x) => x.out === 0);
  assert.equal(tw.stimulusHpHz, 1000); assert.equal(tw.driverId, 'drv-t'); assert.equal(tw.requestedDbfsRms, -40);
  assert.ok(tw.playedDbfsRms < -40 - 0.5, `HP lowers the played level: ${tw.playedDbfsRms}`);
  assert.ok(Math.abs(wo.playedDbfsRms + 40) < 0.01, 'no HP: played = requested');
  // peak of the whole governor-checked program buffer = the period peak (Hadamard signs and fades don't raise it)
  const b = armed().check(prog, CTX).buffers.get(1); let pk = 0; for (const v of b) pk = Math.max(pk, Math.abs(v));
  assert.ok(Math.abs(20 * Math.log10(pk) - tw.peakDbfs) < 1e-6);
});

test('RT-3b (AD §27): outProtection raises the per-output minimum; lowering it is a risk increase (disarm), computed by the engine', () => {
  const t = { ...topo3(), outProtection: { 0: 80, 1: 1500 } };
  const g = armed(t);
  assert.deepEqual(g.requiredHpByOutput(), { 0: 80, 1: 1500, 2: null });
  assert.throws(() => g.check(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 1 }), CTX), (e) => e.code === 'stimulus-hp-required');
  assert.ok(g.check(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 1, stimulusHpHz: 80 }), CTX).checked);
  assert.equal(g.setTopology({ ...topo3(), outProtection: { 0: 100, 1: 1500 } }).disarmed, false, 'raised → stays armed');
  const r = g.setTopology({ ...topo3(), outProtection: { 1: 1500 } });
  assert.equal(r.disarmed, true); assert.match(r.reason, /output 1/);
  assert.throws(() => armed({ ...topo3(), outProtection: { 0: 5 } }), (e) => e.code === 'topology-invalid');
});
