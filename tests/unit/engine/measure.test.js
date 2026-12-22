// E4/E5: governor (U2, E-12), sim adapter, runMeasurement end to end in Node (inline engine), abort and capture gap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../../../src/engine/plan.js';
import { SafetyGovernor, programFromPlan, pinkProgram } from '../../../src/engine/io/adapter.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { runMeasurement } from '../../../src/engine/measure.js';
import { STRICT_POLICY, createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { validateMeasurement } from '../../../src/contracts/measurement.js';

const chans = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }, { out: 2, role: 'Sub', kind: 'sub' }];
const ctx = { outputLabel: 'BlackHole 16ch', deviceKey: 'k' };
const armed = (policy) => { const g = new SafetyGovernor(policy ? { policy } : {}); g.arm('k'); return g; };

test('U2 governor: not armed, wrong device, label, signal type, loop, channel, declared/actual level, peak', () => {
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
  assert.throws(() => g.check({ ...prog, maxDurationS: 500 }, ctx), (e) => e.code === 'duration');
  assert.throws(() => g.check({ ...prog, levelDbfsRms: { ...prog.levelDbfsRms, 0: -20 } }, ctx), (e) => e.code === 'level-above-cap');
  // manipulated buffer: +6 dB (actual RMS −29 vs declared −35) and a −6 dBFS peak
  const loud = new Map(prog.buffers); loud.set(0, Float32Array.from(prog.buffers.get(0), (v) => v * 2));
  assert.throws(() => g.check({ ...prog, buffers: loud }, ctx), (e) => e.code === 'level-above-cap');
  const spiky = new Map(prog.buffers); const b = Float32Array.from(prog.buffers.get(1)); b[1000] = 0.5; spiky.set(1, b);
  assert.throws(() => g.check({ ...prog, buffers: spiky }, ctx), (e) => e.code === 'peak');
  const extra = new Map(prog.buffers); extra.set(3, new Float32Array(10));
  assert.throws(() => g.check({ ...prog, buffers: extra, levelDbfsRms: { ...prog.levelDbfsRms, 3: -40 } }, ctx), (e) => e.code === 'channel-not-allowed');
  g.disarm();
  assert.throws(() => g.check(prog, ctx), (e) => e.code === 'not-armed');
  assert.throws(() => new SafetyGovernor({ policy: { ...STRICT_POLICY } }), (e) => e.code === 'invalid-policy');
});

test('program: exactly buildProgram buffers, declared level incl. trim; pink program ≤ −35 passes', () => {
  const plan = buildPlan({ channels: [{ out: 0, role: 'L' }, { out: 2, role: 'Sub', kind: 'sub', trimDb: -6 }] });
  const prog = programFromPlan(plan);
  assert.deepEqual(prog.levelDbfsRms, { 0: -35, 2: -41 });
  assert.ok(armed().check(prog, ctx));
  assert.ok(armed().check(pinkProgram({ out: 1, levelDbfsRms: -50, durationS: 3 }), ctx));
  assert.throws(() => armed().check(pinkProgram({ out: 1, levelDbfsRms: -30, durationS: 3 }), ctx), (e) => e.code === 'level-above-cap');
  assert.ok(armed(createSafetyPolicy({ capDbfsRms: -30 })).check(pinkProgram({ out: 1, levelDbfsRms: -30, durationS: 3 }), ctx));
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
