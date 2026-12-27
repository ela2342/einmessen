// BUG-095 (worker-live, 821c62c ×4: each ladder channel's first play paid ≈ 220 ms for the governor's E-12a shape FFT):
// the ladder has the engine worker run the SAME check (signalShapeIssues) on the SAME unit before it plays; only a pass is
// recorded for the governor (primeShapePassed). Claims (the AD checks the trust): worker verdict ≡ the main thread's;
// a non-empty or malformed verdict records nothing; the ladder asks for each channel at its top level.
// Plus (AE): the measurement summary carries the signs of both IR lobes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ladderShapeChecks } from '../../../src/engine/ladder-dsp.js';
import { signalShapeIssues } from '../../../src/engine/io/signal-shape.js';
import { channelPeriod } from '../../../src/engine/stimulus.js';
import { primeShapePassed, _clearShapePassed } from '../../../src/engine/io/adapter.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { measurementSummary } from '../../../src/engine/measurement-summary.js';

const fs = 48000, L = 65536;
const P = (o) => ({ seed: 4242 + 17 * o.out, L, fs, bandHz: [16, 21000], version: o.hp != null ? 2 : 1, hpHz: o.hp ?? null, levelDbfsRms: o.level ?? -35 });

test('the worker verdict is the main thread\'s own signalShapeIssues on the same unit (pass and HP variants)', async () => {
  const params = [P({ out: 0 }), P({ out: 2, hp: 60 })];
  const got = await createEngineClient({ mode: 'inline' }).shapeChecks(params);
  const local = ladderShapeChecks(params);
  params.forEach((p, i) => {
    const own = signalShapeIssues(channelPeriod(p).period, fs, [16, 21000], p.hpHz);
    assert.deepEqual(got[i].issues, own); assert.deepEqual(local[i].issues, own);
  });
  assert.deepEqual(got.map((v) => v.issues.length), [0, 0], 'the engine\'s own units pass');
});

test('primeShapePassed records only a pass; issues, a non-array or malformed params record nothing', () => {
  _clearShapePassed();
  assert.equal(primeShapePassed(P({ out: 0 }), []), true);
  assert.equal(primeShapePassed(P({ out: 1 }), ['not pink']), false);
  assert.equal(primeShapePassed(P({ out: 1 }), undefined), false);
  assert.equal(primeShapePassed({ ...P({ out: 1 }), seed: 'x' }, []), false);
  _clearShapePassed();
});

test('the ladder asks the worker for every channel at its top level, before the first play, bounded, failure-tolerant', () => {
  const src = readFileSync(new URL('../../../src/engine/ladder.js', import.meta.url), 'utf8');
  assert.match(src, /client\.shapeChecks\(params\.map\(\(p, i\) => \(\{ \.\.\.p, levelDbfsRms: topFor\(channels\[i\]\) \}\)\)\), LADDER_DSP_MIN_BOUND_MS \* 2\)/);
  assert.match(src, /verdicts\.forEach\(\(v, i\) => primeShapePassed\(params\[i\], v\?\.issues\)\)/);
});

test('measurement summary (AE): the signs of the IR peak and the second lobe', () => {
  const ir = new Float32Array(4800); ir[480] = -0.9; ir[1200] = 0.85;      // two lobes 0.5 dB apart, opposite signs
  const s = measurementSummary({ sampleRate: fs, analysis: {}, plan: {}, channels: [{ out: 0, ir }] });
  assert.equal(s.channels[0].ir.peakIdx, 480); assert.equal(s.channels[0].ir.peakSign, -1);
  assert.equal(s.channels[0].ir.secondIdx, 1200); assert.equal(s.channels[0].ir.secondSign, 1);
});

test('diagnostic (worker-live): the prime and the governor lookup log their key, the verdict and hit/miss (telemetry only)', async () => {
  const { tRead, tReset } = await import('../../../src/engine/telemetry-bus.js');
  const { SafetyGovernor, pinkProgram } = await import('../../../src/engine/io/adapter.js');
  const { simpleTopology } = await import('../../../src/engine/io/topology-guard.js');
  _clearShapePassed(); tReset();
  const p = P({ out: 0 });
  assert.equal(primeShapePassed(p, []), true);
  const g = new SafetyGovernor(); g.arm('k', { topology: simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }]) });
  const CTX = { outputLabel: 'Sim output', deviceKey: 'k', maxOutChannels: 8, sampleRate: fs };
  g.check(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2 }), CTX);
  g.check(pinkProgram({ out: 1, levelDbfsRms: -50, durationS: 2 }), CTX);
  const ev = tRead().events;
  const prime = ev.find((e) => e.kind === 'shape-prime'), checks = ev.filter((e) => e.kind === 'shape-check');
  assert.equal(prime.pass, true);
  assert.equal(checks[0].key, prime.key); assert.equal(checks[0].hit, true, 'the primed key is the key check() looks up');
  assert.equal(checks[1].hit, false); assert.ok(checks[1].ms >= 0);
  _clearShapePassed();
});

test('worker-live (×4 telemetry, crest NaN): the rpc pinkUnits reply is transferred, yet the worker\'s own units stay intact — its next shapeChecks passes', async () => {
  const { createEngineCore, transferablesOf } = await import('../../../src/engine/rpc-core.js');
  const core = createEngineCore(), params = [P({ out: 5 }), P({ out: 6, hp: 80 })], msgs = [];
  await core.handle({ id: 1, op: 'pinkUnits', args: { params } }, (m) => msgs.push(m));
  const res = msgs.find((m) => m.id === 1 && m.ok).result;
  for (const buf of transferablesOf(res)) structuredClone(buf, { transfer: [buf] });   // detach, as postMessage does
  await core.handle({ id: 2, op: 'shapeChecks', args: { params } }, (m) => msgs.push(m));
  const v = msgs.find((m) => m.id === 2 && m.ok).result;
  assert.deepEqual(v.map((x) => x.issues), [[], []], JSON.stringify(v));
});

test('AD: after a ladder\'s pinkUnits in the SAME engine core (reply detached), a Blocks analysis of a default plan equals one made before it', async () => {
  const { createEngineCore, transferablesOf } = await import('../../../src/engine/rpc-core.js');
  const { buildPlan } = await import('../../../src/engine/plan.js');
  const { buildProgram, timeline, fadeGainAt } = await import('../../../src/engine/stimulus.js');
  const { SimRoom } = await import('../../../src/engine/io/sim-room.js');
  // a default plan uses exactly the ladder's unit keys (seed 4242 + 17·out, L 65536, band 16–21000 Hz, v1)
  const plan = buildPlan({ channels: [{ out: 3, role: 'L', kind: 'main' }], blocks: 2 });
  const prog = buildProgram(plan), tl = timeline(plan);
  const rec = new SimRoom({ channels: { 3: { delayMs: 10 } }, noise: { rmsDbfs: -90, color: 'pink', seed: 2 } }).render(prog.buffers, -tl.preroll, tl.recFrames, (i) => fadeGainAt(prog.fade, i));
  const run = async (core, id) => { const msgs = []; await core.handle({ id, op: 'analyse', args: { recording: Float32Array.from(rec), plan, meta: { keepRecording: false } } }, (m) => msgs.push(m)); return msgs.find((m) => m.id === id && m.ok).result; };
  const before = await run(createEngineCore(), 1);
  const core = createEngineCore(), msgs = [];
  await core.handle({ id: 2, op: 'pinkUnits', args: { params: [{ seed: 4242 + 17 * 3, L: 65536, fs, bandHz: [16, 21000], version: 1, hpHz: null }] } }, (m) => msgs.push(m));
  for (const buf of transferablesOf(msgs.find((m) => m.id === 2).result)) structuredClone(buf, { transfer: [buf] });   // detached, as postMessage does
  const after = await run(core, 3);
  assert.equal(after.status, 'ok', JSON.stringify(after.analysis?.errors));
  assert.equal(after.channels[0].tPeakS, before.channels[0].tPeakS);
  assert.deepEqual(after.channels[0].ir, before.channels[0].ir, 'the analysis is the same as without the ladder before it');
});

test('team-lead: the other readers of the pink cache (interim pass, live TF) get the full unit after a detached pinkUnits reply in the same thread', async () => {
  const { createEngineCore, transferablesOf } = await import('../../../src/engine/rpc-core.js');
  const { buildPlan } = await import('../../../src/engine/plan.js');
  const { InterimAnalyser } = await import('../../../src/engine/interim.js');
  const { LiveTf } = await import('../../../src/engine/live/tf.js');
  const core = createEngineCore(), msgs = [], out = 4;
  await core.handle({ id: 1, op: 'pinkUnits', args: { params: [{ seed: 4242 + 17 * out, L: 65536, fs, bandHz: [16, 21000], version: 1, hpHz: null }] } }, (m) => msgs.push(m));
  for (const buf of transferablesOf(msgs[0].result)) structuredClone(buf, { transfer: [buf] });
  const ia = new InterimAnalyser(buildPlan({ channels: [{ out, role: 'L', kind: 'main' }], blocks: 2 }));
  assert.equal(ia.stim[0].period.length, 65536);
  assert.ok(ia.stim[0].period.every(Number.isFinite) && ia.stim[0].period.some((v) => v !== 0), 'the interim pass reads a full period');
  const tf = new LiveTf({ fs, stimulus: { seed: 4242 + 17 * out, levelDbfsRms: -40, L: 65536, startFrame: 0 } });
  assert.ok(tf.Xre.every(Number.isFinite) && tf.Xre.some((v) => v !== 0), 'the live TF reads a full reference');
});
