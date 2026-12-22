// E4/E5: governor (U2, E-12), sim adapter, runMeasurement end to end in Node (inline engine), abort and capture gap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../../../src/engine/plan.js';
import { SafetyGovernor, programFromPlan, pinkProgram, maxWindowRmsDbfs } from '../../../src/engine/io/adapter.js';
import { createWebAudioAdapter } from '../../../src/engine/io/webaudio.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { runMeasurement } from '../../../src/engine/measure.js';
import { STRICT_POLICY, createSafetyPolicy, isDeployablePolicy } from '../../../src/engine/io/safety-policy.js';
import { validateMeasurement } from '../../../src/contracts/measurement.js';

const chans = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }, { out: 2, role: 'Sub', kind: 'sub' }];
const ctx = { outputLabel: 'BlackHole 16ch (Virtual)', deviceKey: 'k', maxOutChannels: 16 };
const armed = (policy) => { const g = new SafetyGovernor(policy ? { policy } : {}); g.arm('k'); return g; };

test('U2 governor: not armed, wrong device, label, channel count, signal type, loop, level, manipulated buffers', () => {
  const plan = buildPlan({ channels: chans });
  const prog = programFromPlan(plan);
  const g = new SafetyGovernor();
  assert.throws(() => g.check(prog, ctx), (e) => e.code === 'not-armed');
  g.arm('k');
  assert.ok(g.check(prog, ctx));
  assert.throws(() => g.check(prog, { ...ctx, deviceKey: 'other' }), (e) => e.code === 'device-changed');
  assert.throws(() => g.check(prog, { ...ctx, outputLabel: 'MacBook Pro Speakers' }), (e) => e.code === 'output-not-allowed');
  assert.throws(() => g.check({ ...prog, signalType: 'sweep' }, ctx), (e) => e.code === 'signal-not-allowed');
  assert.throws(() => g.check({ ...prog, loop: true }, ctx), (e) => e.code === 'loop');
  assert.throws(() => g.check({ ...prog, levelDbfsRms: { ...prog.levelDbfsRms, 0: -20 } }, ctx), (e) => e.code === 'provenance');
  const loud = new Map(prog.buffers); loud.set(0, Float32Array.from(prog.buffers.get(0), (v) => v * 2));
  assert.throws(() => g.check({ ...prog, buffers: loud }, ctx), (e) => e.code === 'provenance');
  const extra = new Map(prog.buffers); extra.set(3, new Float32Array(prog.playFrames));
  assert.throws(() => g.check({ ...prog, buffers: extra }, ctx), (e) => e.code === 'provenance');
  g.disarm();
  assert.throws(() => g.check(prog, ctx), (e) => e.code === 'not-armed');
  assert.throws(() => new SafetyGovernor({ policy: { ...STRICT_POLICY } }), (e) => e.code === 'invalid-policy');
});

test('D-026 strict device rule: exact BlackHole 16ch label (+ " (Virtual)") and exactly 16 output channels', () => {
  const prog = programFromPlan(buildPlan({ channels: chans }));
  const g = armed();
  for (const label of ['BlackHole 16ch', 'BlackHole 16ch (Virtual)']) assert.ok(g.check(prog, { ...ctx, outputLabel: label }), label);
  for (const label of ['BlackHole 2ch', 'BlackHole + USBStreamer', 'BlackHole 16ch + USBStreamer', 'Aggregate Device',
                       'blackhole 16ch', 'BlackHole 16ch (Virtual) ', 'USBStreamer'])
    assert.throws(() => g.check(prog, { ...ctx, outputLabel: label }), (e) => e.code === 'output-not-allowed', label);
  for (const n of [2, 8, 15, 17, 32, undefined]) assert.throws(() => g.check(prog, { ...ctx, maxOutChannels: n }), (e) => e.code === 'channel-count', String(n));
});

test('SP-1 policy cannot be swapped: no setter, frozen governor, test-only policies not deployable, not in index.js', async () => {
  const g = new SafetyGovernor();
  const owner = createSafetyPolicy({ outputLabels: ['USBStreamer'], channels: [0, 1, 2, 3, 4, 5, 6, 7], capDbfsRms: -30 });
  assert.throws(() => { 'use strict'; g.policy = owner; }, TypeError);
  assert.throws(() => { 'use strict'; g.armedKey = 'x'; }, TypeError);
  assert.equal(g.policy, STRICT_POLICY);
  assert.ok(!isDeployablePolicy(owner) && isDeployablePolicy(STRICT_POLICY));
  const idx = await import('../../../src/engine/index.js');
  assert.ok(!('createSafetyPolicy' in idx) && !('parseSafetyUnlock' in idx));
  // WebAudio adapter refuses a test-only policy before touching any device (Node: fails before window/navigator use)
  const wa = createWebAudioAdapter({ governor: new SafetyGovernor({ policy: owner }) });
  await assert.rejects(wa.open({ outputId: 'x' }), (e) => e.code === 'policy-not-deployable');
});

test('SP-2 provenance: a non-pink buffer labelled pink, a re-seeded buffer, a missing provenance → refused', () => {
  const g = armed(), pk = pinkProgram({ out: 1, levelDbfsRms: -40, durationS: 2 });
  assert.ok(g.check(pk, ctx));
  const sine = Float32Array.from({ length: pk.playFrames }, (_, i) => 0.01 * Math.sin(2 * Math.PI * 1000 * i / 48000));
  assert.throws(() => g.check({ ...pk, buffers: new Map([[1, sine]]) }, ctx), (e) => e.code === 'provenance');
  const clicks = Float32Array.from(pk.buffers.get(1)); clicks[50000] = 0.2;
  assert.throws(() => g.check({ ...pk, buffers: new Map([[1, clicks]]) }, ctx), (e) => e.code === 'provenance');
  const other = pinkProgram({ out: 1, levelDbfsRms: -40, durationS: 2, seed: 99 });
  assert.throws(() => g.check({ ...pk, buffers: other.buffers }, ctx), (e) => e.code === 'provenance');
  const { provenance, ...bare } = pk;
  assert.throws(() => g.check(bare, ctx), (e) => e.code === 'provenance');
  assert.throws(() => g.check({ ...pk, provenance: { ...provenance, levelDbfsRms: -20 } }, ctx), (e) => e.code === 'level-above-cap');
  assert.throws(() => g.check({ ...pk, provenance: { ...provenance, out: 5 } }, ctx), (e) => e.code === 'provenance' || e.code === 'channel-not-allowed');
  const plan = buildPlan({ channels: chans }), prog = programFromPlan(plan);
  assert.throws(() => g.check({ ...prog, provenance: { kind: 'plan', plan: { ...plan, levelDbfsRms: -20 } } }, ctx), (e) => e.code === 'level-above-cap');
  assert.throws(() => g.check({ ...prog, provenance: { kind: 'magic' } }, ctx), (e) => e.code === 'provenance');
});

test('SP-3 fade/length/period are not caller-controlled; buildPlan fixes tFadeS = 0.05', () => {
  const g = armed(), prog = programFromPlan(buildPlan({ channels: chans }));
  for (const fade of [{ ...prog.fade, fadeInEndFrame: 0 }, { ...prog.fade, fadeFrames: 1, fadeInEndFrame: 1 }, { ...prog.fade, fadeOutStartFrame: prog.playFrames }])
    assert.throws(() => g.check({ ...prog, fade }, ctx), (e) => e.code === 'fade');
  assert.throws(() => g.check({ ...prog, playFrames: prog.playFrames + 48000 }, ctx), (e) => e.code === 'fade');
  assert.throws(() => g.check({ ...prog, periodSamples: 1 << 24 }, ctx), (e) => e.code === 'provenance');
  assert.throws(() => g.check({ ...prog, maxDurationS: 500 }, ctx), (e) => e.code === 'provenance');
  assert.throws(() => buildPlan({ channels: chans, tFadeS: 1 / 48000 }), (e) => e.code === 'fade');
  assert.throws(() => buildPlan({ channels: chans, tFadeS: 0.02 }), (e) => e.code === 'fade');
});

test('SP-3/SP-4 measurement primitives: sliding-window RMS catches a short loud burst; window ≤ length', () => {
  const n = 48000 * 10, buf = new Float32Array(n).fill(0.001);           // −60 dBFS
  for (let i = 100000; i < 106554; i++) buf[i] = 0.1;                     // 10 % of one 65536 window at −20 dBFS
  assert.ok(maxWindowRmsDbfs(buf, 2400, n - 2400) > -31, 'a −20 dBFS burst over 10 % of a window reads above −35');
  const short = new Float32Array(48000).fill(0.01);
  assert.ok(Math.abs(maxWindowRmsDbfs(short, 2400, 45600) + 40) < 1e-6);
});

async function setup(room = 'default', extra = {}) {
  const adapter = createSimAdapter({ room, speed: 400, ...extra });
  await adapter.open();
  adapter.governor.arm(adapter.deviceKey());
  return { adapter, client: createEngineClient({ mode: 'inline' }) };
}

test('runMeasurement on the sim adapter → valid Measurement (M1 path, inline engine)', async () => {
  const { adapter, client } = await setup('default');
  const plan = buildPlan({ channels: chans });
  const phases = new Set();
  const m = await runMeasurement({ adapter, client, plan, meta: { sessionId: 's', positionId: 'MLP' }, onProgress: (p) => phases.add(p.phase) });
  assert.equal(m.status, 'ok', JSON.stringify(m.analysis.errors));
  const v = validateMeasurement(m); assert.ok(v.ok, v.errors.join('\n'));
  assert.ok(Math.abs(m.analysis.driftPpm - 8) < 0.01, `drift ${m.analysis.driftPpm}`);
  assert.ok(Math.abs(m.channels[0].tPeakS - 0.010) < 2e-5, `L t_peak ${m.channels[0].tPeakS}`);
  assert.equal(m.timeRefS, m.channels[0].tPeakS);
  for (const c of m.channels) assert.ok(c.quality.grade === 'good', `${c.role} ${c.quality.grade} q10 ${c.quality.q10Db}`);
  for (const s of m.analysis.stimulus.perChannel) assert.ok(Math.abs(s.levelDbfsRms + 35) <= 0.01 && s.levelDbfsRms <= -35 + 0.01);
  assert.equal(m.source, 'sim');
  assert.ok(['prepare', 'playing', 'analysing', 'done'].every((p) => phases.has(p)), [...phases].join());
  await adapter.close();
});

test('abort mid-run → status aborted, not analysed; capture gap → aborted capture-gap; not armed → SafetyError', async () => {
  {
    const { adapter, client } = await setup('ideal');
    const ac = new AbortController();
    const plan = buildPlan({ channels: chans });
    setTimeout(() => ac.abort(), 30);
    const m = await runMeasurement({ adapter, client, plan, signal: ac.signal });
    assert.equal(m.status, 'aborted'); assert.deepEqual(m.channels, []);
    assert.ok(validateMeasurement(m).ok, validateMeasurement(m).errors.join('\n'));
    await adapter.close();
  }
  {
    const { adapter, client } = await setup('ideal', { dropChunkAtS: 10 });
    const m = await runMeasurement({ adapter, client, plan: buildPlan({ channels: chans }) });
    assert.equal(m.status, 'aborted'); assert.deepEqual(m.analysis.errors, ['capture-gap']);
    await adapter.close();
  }
  {
    const adapter = createSimAdapter({ room: 'ideal', speed: 400 }); await adapter.open();
    await assert.rejects(runMeasurement({ adapter, client: createEngineClient({ mode: 'inline' }), plan: buildPlan({ channels: chans }) }),
      (e) => e.code === 'not-armed');
    const bad = createSimAdapter({ room: 'ideal', outputLabel: 'MacBook Pro Speakers' }); await bad.open(); bad.governor.arm(bad.deviceKey());
    await assert.rejects(runMeasurement({ adapter: bad, client: createEngineClient({ mode: 'inline' }), plan: buildPlan({ channels: chans }) }),
      (e) => e.code === 'output-not-allowed');
  }
});
