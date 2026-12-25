// BUG-047 (AD §35 LD-1/LD-4): the adapter's 'playing' event carries the GOVERNOR-CHECKED levels, never caller intent.
import test from 'node:test';
import { withDriversDescribed } from '../../../src/contracts/session.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { pinkProgram, liveTfProgram, SafetyGovernor } from '../../../src/engine/io/adapter.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { verifyReference } from '../../../src/engine/verify.js';
import { decodeGolden } from '../../../src/contracts/golden-codec.js';
import { withLadder, RAMP_ROOM } from './_ladder.js';   // E-90: RAMP_ROOM confirms −35
import { bound } from './_confirm.js';   // IC-2: confirmations are bound to the output

async function sim(extra = {}, topology = simpleTopology()) {
  const a = createSimAdapter({ room: RAMP_ROOM, speed: 400, ...extra }); await a.open(); a.governor.arm(a.deviceKey(), { topology });
  const evs = []; a.on('playing', (e) => evs.push(e));
  return { a, evs };
}

test('ladder (E-70): one ramp program per channel, then the joint step; ladderStep, rampMode and the ramp summary', async () => {
  const { a, evs } = await sim();
  await withLadder(a, [{ out: 0, kind: 'main' }, { out: 2, kind: 'sub' }]);
  const on = evs.filter((e) => e.playing);
  assert.equal(on.length, 3);
  on.forEach((e, i) => {
    assert.ok(Object.isFrozen(e));
    assert.equal(e.rampMode, 'strict');
    assert.equal(e.ladderStep.index, i + 1);
    assert.equal(e.ladderStep.levelDbfs, -35);
    assert.ok(Math.abs(e.ramp.fromSumDbfs + 50) < 1e-9 && e.ramp.toDbfs === -35, JSON.stringify(e.ramp));   // RA-7: the sum starts at −50
    assert.ok(e.ramp.rateDbPerS <= 0.6 + 1e-9 && e.ramp.rateDbPerS > 0.599);
    assert.equal(e.ramp.holdS, 2);
  });
  assert.deepEqual(on.map((e) => e.kind), ['pink', 'pink', 'pink-set']);
  assert.deepEqual(on.map((e) => e.outs), [[0], [2], [0, 2]]);
  assert.deepEqual(on.map((e) => e.ladderStep.out), [0, 2, null]);
  assert.deepEqual(on[2].levelDbfsRms, { 0: -35, 2: -35 });
  assert.equal(evs.filter((e) => !e.playing).length, 3, 'every program ends with playing:false');
  assert.ok(evs.filter((e) => !e.playing).every((e) => e.reason === 'ended'));
  await a.close();
});

test('the level comes from the governor, not from the caller: a forged levelDbfsRms in play({ provenance }) is ignored', async () => {
  const { a, evs } = await sim();
  const pv = pinkProgram({ out: 1, levelDbfsRms: -55, durationS: 1 }).provenance;
  const pb = a.play({ provenance: pv, levelDbfsRms: { 1: -99 } });
  await pb.done;
  assert.equal(evs[0].levelDbfsRms[1], -55);
  assert.deepEqual(evs.map((e) => e.playing), [true, false]);
  await a.close();
});

test('verify ladder (LD-4): steps carry verifyInputId and ladderStep.verify; the probe step is flagged', async () => {
  const twoWay = { inputs: [{ id: 'in-M', name: 'M', refDriver: 'drv-w' }],
    drivers: [{ id: 'drv-w', name: 'W', out: 0, way: 'low', protectionHpHz: null, band: { low: 'xo-1', high: 'xo-2k' }, trimDb: 0, group: 'm' },
              { id: 'drv-t', name: 'T', out: 1, way: 'high', protectionHpHz: 900, protectionConfirmed: true, band: { low: 'xo-2k', high: null }, trimDb: 0, group: 'm' },
              { id: 'drv-s', name: 'S', out: 2, way: 'sub', protectionHpHz: null, band: { low: 'hp-1', high: 'xo-1' }, trimDb: 0, group: 's' }],
    edges: [{ id: 'xo-1', kind: 'crossover', fcHz: 200, type: 'lr', order: 4, phase: 'zero' }, { id: 'xo-2k', kind: 'crossover', fcHz: 2000, type: 'lr', order: 4, phase: 'zero' },
            { id: 'hp-1', kind: 'protect-hp', fcHz: 22, type: 'lr', order: 8, phase: 'zero' }],
    routes: [{ input: 'in-M', driver: 'drv-w', gainDb: 0 }, { input: 'in-M', driver: 'drv-t', gainDb: 0 }, { input: 'in-M', driver: 'drv-s', gainDb: 0 }], timingRefDriver: 'drv-w' };
  const a = createSimAdapter({ room: RAMP_ROOM, speed: 400, governor: new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -35 }) }) }); await a.open();
  a.governor.setFeedMap({ 'in-M': 0 }); a.governor.arm(a.deviceKey(), { topology: bound(twoWay) });
  const evs = []; a.on('playing', (e) => evs.push(e));
  const p = decodeGolden(JSON.parse(readFileSync(new URL('../../../src/contracts/golden/predict-result-position.json', import.meta.url), 'utf8')));
  p.inputs = { 'in-M': p.inputs['in-L'] };
  const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: buildPlan({ kind: 'verify', channels: [{ out: 0, kind: 'main', inputId: 'in-M' }] }).channels,
                                   plausibility: { reference: verifyReference(p) } });
  const on = evs.filter((e) => e.playing);
  assert.ok(on.length >= 1);
  assert.ok(on.every((e) => e.verifyInputId === 'in-M' && e.ladderStep.verify === true));
  assert.equal(on[0].ladderStep.probe, true, 'the F-114 tweeter probe');
  assert.equal(on[0].ladderStep.hpHz, 900);
  if (r.ok) assert.ok(on.slice(1).every((e) => e.ladderStep.probe === false));
  await a.close();
});

test('live-TF Extend: chunk 0 and chunk 1 each emit; one playing:false at the end (stopped)', async () => {
  const { a, evs } = await sim({ speed: 50, userActivation: () => true });
  const ladder = await withLadder(a, [{ out: 0, kind: 'main' }]);
  evs.length = 0;
  // at the floor (−50 dBFS) no ramp: Extend is allowed at once (E-70a RA-3 refuses it only while A still ramps)
  const A = a.play(liveTfProgram({ out: 0, levelDbfsRms: -50, durationS: 4 }), { ladder });
  const B = a.extend(A.continuation, { durationS: 3 });
  assert.deepEqual(evs.map((e) => [e.playing, e.kind, e.chunk, e.levelDbfsRms[0], e.ramp]), [[true, 'live-tf', 0, -50, null], [true, 'live-tf', 1, -50, null]]);
  assert.equal(evs[1].startFrame, B.startFrame);
  A.stop(); await B.done;
  assert.deepEqual(evs.slice(2), [{ playing: false, reason: 'stopped' }]);
  await a.close();
});

test('preview multi-out: one event with every output and its rendered (checked) level', async () => {
  const { render, play } = await import('../../../src/engine/io/preview.js');
  const { maxGainDb } = await import('../../../src/contracts/taps.js');
  const topo = withDriversDescribed(decodeGolden(JSON.parse(readFileSync(new URL('../../../src/contracts/golden/topology-example.json', import.meta.url), 'utf8'))));   // BB-3: a described fixture
  const fs = 48000, lp = (n, fc) => { const h = new Float64Array(n), m = (n - 1) / 2; for (let i = 0; i < n; i++) { const x = i - m, s = x === 0 ? 2 * fc / fs : Math.sin(2 * Math.PI * fc / fs * x) / (Math.PI * x); h[i] = s * (0.54 - 0.46 * Math.cos(2 * Math.PI * i / (n - 1))); } return h; };
  const scaleTo = (h, db) => { const t = Float32Array.from(h); const g = Math.pow(10, (db - maxGainDb(t, fs).maxGainDb) / 20); return Float32Array.from(t, (v) => v * g); };
  const l = lp(2401, 200), hp = Float64Array.from(l, (v, i) => (i === 1200 ? 1 : 0) - v);
  const f = (out, driver, taps) => ({ out, role: driver, driver, taps: scaleTo(taps, -0.2), sampleRate: fs, preDelaySamples: 1200, lengthSamples: taps.length });
  const design = { filters: [f(0, 'drv-1', hp), f(1, 'drv-2', hp), f(2, 'drv-3', l)], checks: { cutOnlyPass: true } };
  const { a, evs } = await sim({}, topo);
  const ladder = await withLadder(a, [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }, { out: 2, kind: 'sub' }]);
  evs.length = 0;
  const r = await render({ design, topology: topo, source: { kind: 'pink', durationS: 2 }, sampleRate: fs });
  const pb = play(r, { adapter: a, ladder, design, topology: topo }); await pb.done;
  assert.equal(evs[0].kind, 'preview-render'); assert.deepEqual(evs[0].outs, [0, 1, 2]);
  for (const out of [0, 1, 2]) assert.equal(evs[0].levelDbfsRms[out], r.rms[out]);
  assert.deepEqual(evs[1], { playing: false, reason: 'ended' });
  await a.close();
});

test('the WebAudio adapter emits the same event from its chunk scheduler (static: no Node AudioContext)', () => {
  const src = readFileSync(new URL('../../../src/engine/io/webaudio.js', import.meta.url), 'utf8');
  assert.match(src, /emit\('playing', playingEvent\(program, \{ startFrame: chunk\.startFrame, endFrame: chunk\.startFrame \+ n, chunk: session\.chunks\.length - 1, ladder \}\)\)/);
  assert.match(src, /emit\('playing', notPlayingEvent\(session\.stopped \? 'stopped' : 'ended'\)\)/);
  assert.match(src, /scheduleChunk\(program, t0, null, ladder\)/);
});

test('BUG-048: the event carries stimulusHpHz per output from the checked program (plan, pink, live-TF)', async () => {
  const { programFromPlan } = await import('../../../src/engine/io/adapter.js');
  const { a, evs } = await sim();
  const ladder = await withLadder(a, [{ out: 0, kind: 'main', stimulusHpHz: 300 }, { out: 2, kind: 'sub' }]);
  const steps = evs.filter((e) => e.playing);
  assert.ok(steps.filter((e) => e.outs[0] === 0).every((e) => e.stimulusHpHz[0] === 300));
  assert.ok(steps.filter((e) => e.outs[0] === 2).every((e) => e.stimulusHpHz[2] === null));
  evs.length = 0;
  const plan = buildPlan({ channels: [{ out: 0, kind: 'main', stimulusHpHz: 300 }, { out: 2, kind: 'sub' }], blocks: 1 });
  const pb = a.play(programFromPlan(plan), { ladder }); pb.stop(); await pb.done;
  assert.deepEqual({ ...evs[0].stimulusHpHz }, { 0: 300, 2: null });
  await a.close();
});
