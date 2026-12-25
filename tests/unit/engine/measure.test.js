// E4/E5: governor (U2, E-12), sim adapter, runMeasurement end to end in Node (inline engine), abort and capture gap.
import test from 'node:test';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { withLadder, confirmedPlan, RAMP_ROOM } from './_ladder.js';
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
const ctx = { outputLabel: 'BlackHole 16ch (Virtual)', deviceKey: 'k', maxOutChannels: 16, sampleRate: 48000 };
const armed = (policy) => { const g = new SafetyGovernor(policy ? { policy } : {}); g.arm('k', { topology: simpleTopology() }); return g; };

test('U2 governor: not armed, wrong device, signal type, loop, level, manipulated buffers (D-068: any device label)', () => {
  const plan = buildPlan({ channels: chans });
  const prog = programFromPlan(plan);
  const g = new SafetyGovernor();
  assert.throws(() => g.check(prog, ctx), (e) => e.code === 'not-armed');
  g.arm('k', { topology: simpleTopology() });
  assert.ok(g.check(prog, ctx));
  assert.throws(() => g.check(prog, { ...ctx, deviceKey: 'other' }), (e) => e.code === 'device-changed');
  assert.ok(g.check(prog, { ...ctx, outputLabel: 'MacBook Pro Speakers' }), 'D-068: the device name never decides');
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

test('D-068 universal devices: any output label and any channel count are accepted; an output beyond the device → channel-missing; outside the topology → output-not-in-topology', () => {
  const prog = programFromPlan(buildPlan({ channels: chans }));
  const g = armed();
  for (const label of ['Any Interface', 'MacBook Pro Speakers', 'Aggregate Device', 'Some Device (Virtual)', 'USB Audio 2.0'])
    assert.ok(g.check(prog, { ...ctx, outputLabel: label }), label);
  for (const n of [3, 8, 16, 32]) assert.ok(g.check(prog, { ...ctx, maxOutChannels: n }), String(n));
  assert.throws(() => g.check(prog, { ...ctx, maxOutChannels: 2 }), (e) => e.code === 'channel-missing', 'the device has only 2 outputs');
  assert.throws(() => g.check(pinkProgram({ out: 9, levelDbfsRms: -40, durationS: 2 }), ctx), (e) => e.code === 'output-not-in-topology', 'not described in the topology');
  assert.equal(STRICT_POLICY.channels.length, 32);
  assert.deepEqual([...STRICT_POLICY.sampleRates], [44100, 48000, 96000]);
  assert.ok(!('outputLabelPatterns' in STRICT_POLICY) && !('requiredMaxChannelCount' in STRICT_POLICY));
});

test('SP-1 policy cannot be swapped: no setter, frozen governor, test-only policies not deployable, not in index.js', async () => {
  const g = new SafetyGovernor();
  const owner = createSafetyPolicy({ channels: [0, 1, 2, 3, 4, 5, 6, 7], capDbfsRms: -30 });
  assert.throws(() => { 'use strict'; g.policy = owner; }, TypeError);
  assert.throws(() => { 'use strict'; g.armedKey = 'x'; }, TypeError);
  assert.equal(g.policy, STRICT_POLICY);
  assert.ok(!isDeployablePolicy(owner) && isDeployablePolicy(STRICT_POLICY));
  const idx = await import('../../../src/engine/index.js');
  assert.ok(!('createSafetyPolicy' in idx) && !('parseSafetyUnlock' in idx));
  // in Node the WebAudio adapter is refused outright (audio mode); the test-only-policy refusal on a live page is
  // tested in audio-mode-live.test.js (own process with a fake ?audio=live page)
  assert.throws(() => createWebAudioAdapter({ governor: new SafetyGovernor({ policy: owner }) }), (e) => e.code === 'audio-mode');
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
  assert.throws(() => g.check({ ...pk, provenance: { ...provenance, levelDbfsRms: -19 } }, ctx), (e) => e.code === 'level-above-cap');   // E-90: the cap is −20
  assert.throws(() => g.check({ ...pk, provenance: { ...provenance, out: 5 } }, ctx), (e) => ['provenance', 'channel-not-allowed', 'output-not-in-topology'].includes(e.code));
  const plan = buildPlan({ channels: chans }), prog = programFromPlan(plan);
  assert.throws(() => g.check({ ...prog, provenance: { kind: 'plan', plan: { ...plan, levelDbfsRms: -19 } } }, ctx), (e) => e.code === 'level-above-cap');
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
  adapter.governor.arm(adapter.deviceKey(), { topology: simpleTopology() });
  return { adapter, client: createEngineClient({ mode: 'inline' }) };
}

test('runMeasurement on the sim adapter → valid Measurement (M1 path, inline engine)', async () => {
  const { adapter, client } = await setup('default');
  const ladder = await withLadder(adapter, chans);
  const plan = confirmedPlan(ladder, { channels: chans });              // E-90: the run at the ladder's confirmed levels
  const phases = new Set();
  let preambleS = null;
  const m = await runMeasurement({ ladder, adapter, client, plan, meta: { sessionId: 's', positionId: 'MLP' },
    onProgress: (p) => { phases.add(p.phase); if (p.preambleS !== undefined) preambleS = p.preambleS; } });
  assert.ok(preambleS >= 0 && preambleS < 34, `strictRamp preamble ${preambleS} s (none at the −50 floor)`);
  assert.equal(m.status, 'ok', JSON.stringify(m.analysis.errors));
  const v = validateMeasurement(m); assert.ok(v.ok, v.errors.join('\n'));
  assert.ok(Math.abs(m.analysis.driftPpm - 8) < 0.01, `drift ${m.analysis.driftPpm}`);
  // the sim's mic clock starts at the capture start: the cut-out preamble shifts every arrival by ε·P (common to all
  // channels, physically a clock-phase offset like latency)
  assert.ok(Math.abs(m.channels[0].tPeakS - 0.010 - 8e-6 * preambleS) < 2e-5, `L t_peak ${m.channels[0].tPeakS}`);
  assert.equal(m.timeRefS, m.channels[0].tPeakS);
  for (const c of m.channels) assert.ok(c.quality.grade === 'good', `${c.role} ${c.quality.grade} q10 ${c.quality.q10Db}`);
  for (const s of m.analysis.stimulus.perChannel) { const c = plan.channels.find((x) => x.out === s.out); assert.ok(Math.abs(s.levelDbfsRms - (plan.levelDbfsRms + c.trimDb)) <= 0.01); }
  assert.equal(m.source, 'sim');
  assert.ok(['prepare', 'playing', 'analysing', 'done'].every((p) => phases.has(p)), [...phases].join());
  await adapter.close();
});

test('abort mid-run → status aborted, not analysed; capture gap → aborted capture-gap; not armed → SafetyError', async () => {
  {
    const { adapter, client } = await setup('ideal');
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 30);
    const ladder = await withLadder(adapter, chans);
    const m = await runMeasurement({ ladder, adapter, client, plan: confirmedPlan(ladder, { channels: chans }), signal: ac.signal });
    assert.equal(m.status, 'aborted'); assert.deepEqual(m.channels, []);
    assert.ok(validateMeasurement(m).ok, validateMeasurement(m).errors.join('\n'));
    await adapter.close();
  }
  {
    // a chunk drop 14 s after the program start: inside the measurement (≈ 8 s RA-7 preamble + 33 s), after every ladder
    // program (E-90: the channel ramps stop early, ≈ 2 s; the joint step at −50 each ramps its −45.2 dBFS sum: 12 s)
    const { adapter, client } = await setup('ideal', { dropChunkAtS: 14 });
    const ladder = await withLadder(adapter, chans);
    const m = await runMeasurement({ ladder, adapter, client, plan: confirmedPlan(ladder, { channels: chans }) });
    assert.equal(m.status, 'aborted'); assert.deepEqual(m.analysis.errors, ['capture-gap']);
    await adapter.close();
  }
  {
    const adapter = createSimAdapter({ room: 'ideal', speed: 400 }); await adapter.open();
    await assert.rejects(runMeasurement({ adapter, client: createEngineClient({ mode: 'inline' }), plan: buildPlan({ channels: chans }) }),
      (e) => e.code === 'ladder-required');                            // WD-1: refused before anything else
    await assert.rejects(withLadder(adapter, chans), (e) => e.code === 'not-armed');
    const any = createSimAdapter({ room: 'ideal', outputLabel: 'MacBook Pro Speakers', speed: 400 }); await any.open(); any.governor.arm(any.deviceKey(), { topology: simpleTopology() });
    assert.equal(any.openInfo?.outputLabel ?? 'MacBook Pro Speakers', 'MacBook Pro Speakers');   // D-068: any output device opens
    await any.close();
  }
});

test('SP-8: narrow stimulus bands are not plan parameters; E-12a refuses sine / narrow-band periods', async () => {
  const { signalShapeIssues } = await import('../../../src/engine/io/signal-shape.js');
  const { periodicPinkUnit, channelStimulus } = await import('../../../src/engine/stimulus.js');
  for (const b of [[997, 998], [1000, 1002], [997, 1200], [20, 20000]])
    assert.throws(() => buildPlan({ channels: chans, stimulusBandHz: b }), (e) => e.code === 'band', String(b));
  assert.throws(() => buildPlan({ channels: chans, validBandHz: [100, 1000] }), (e) => e.code === 'band');
  // the real stimulus passes at every rate
  for (const [L, fs] of [[65536, 44100], [65536, 48000], [131072, 96000]])
    for (const out of [0, 1, 2, 3]) assert.deepEqual(signalShapeIssues(channelStimulus({ seed: 4242 + 17 * out, L, fs, bandHz: [16, 21000], levelDbfsRms: -35 }).period, fs), []);
  const narrow = (b) => Float32Array.from(periodicPinkUnit({ seed: 7, L: 65536, fs: 48000, bandHz: b }).x, (v) => v * 0.0178);
  const sine = Float32Array.from({ length: 65536 }, (_, i) => 0.025 * Math.sin(2 * Math.PI * 1365 * i / 65536));
  assert.ok(signalShapeIssues(sine, 48000).some((m) => /not the expected/.test(m)));
  const nb = signalShapeIssues(narrow([997, 1200]), 48000);
  assert.ok(nb.some((m) => /not the expected/.test(m)) && !nb.some((m) => /crest/.test(m)), 'narrow-band noise is refused by the octave check, not by crest: ' + nb);
  assert.ok(signalShapeIssues(narrow([997, 998]), 48000).some((m) => /not the expected/.test(m)));
});

test('SP-9: a Map subclass with a lying get()/entries() — refused or the adapter schedules only the governor program', async () => {
  const adapter = createSimAdapter({ room: 'ideal', speed: 1000 }); await adapter.open(); adapter.governor.arm(adapter.deviceKey(), { topology: simpleTopology() });
  const pk = pinkProgram({ out: 1, levelDbfsRms: -50, durationS: 2 });     // ≤ −50 dBFS / 2 s: allowed before the ladder
  const dc = new Float32Array(pk.playFrames).fill(0.5);                      // −6 dBFS DC
  // (a) stores DC, get() lies with the real buffer → the governor reads through Map.prototype → refused
  class LyingGet extends Map { get(k) { return pk.buffers.get(k); } }
  assert.throws(() => adapter.play({ ...pk, buffers: new LyingGet([[1, dc]]) }), (e) => e.code === 'provenance');
  // (b) stores the real buffer, iteration lies with DC → passes the check, but only the regenerated program is scheduled
  class LyingIter extends Map { *entries() { yield [1, dc]; } [Symbol.iterator]() { return this.entries(); } values() { return [dc].values(); } }
  const pb = adapter.play({ ...pk, buffers: new LyingIter([[1, pk.buffers.get(1)]]) });
  const tap = adapter.outputTap;
  assert.ok(tap.checked && Object.isFrozen(tap));
  const ref = pk.buffers.get(1);
  for (const [, b] of tap.buffers) assert.ok(b.length === ref.length && b.every((v, i) => v === ref[i]), 'scheduled buffer is the regenerated one, not the DC');
  pb.stop(); await pb.done; await adapter.close();
});

test('SP-9: check() returns a frozen regenerated program; its buffers cannot be replaced', () => {
  const g = armed(), pk = pinkProgram({ out: 0, levelDbfsRms: -40, durationS: 2 });
  const c = g.check(pk, ctx);
  assert.ok(Object.isFrozen(c) && Object.isFrozen(c.fade) && c.checked === true);
  assert.notEqual(c.buffers.get(0), pk.buffers.get(0), 'own copy, not the caller array');
  assert.equal(typeof c.buffers.set, 'undefined');
  assert.throws(() => { 'use strict'; c.buffers = new Map(); }, TypeError);
});

test('BUG-007 / E-03.7a: a 1 s identify burst passes at every output and seed; its RMS between the fades = declared', async () => {
  const g = armed();
  for (const out of [0, 1, 2]) for (const level of [-35, -45, -50]) for (const durationS of [0.5, 1, 1.3]) {
    const pk = pinkProgram({ out, levelDbfsRms: level, durationS });
    assert.ok(g.check(pk, ctx), `out ${out} ${level} dBFS ${durationS} s`);
    const b = pk.buffers.get(out), F = 2400; let s = 0;
    for (let i = F; i < b.length - F; i++) s += b[i] * b[i];
    assert.ok(Math.abs(10 * Math.log10(s / (b.length - 2 * F)) - level) < 0.001);
  }
});

test('SP-10: the policy loader holds its own fetch reference (module load)', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../../../src/engine/io/safety-policy.js', import.meta.url), 'utf8');
  assert.match(src, /const fetchRef = typeof globalThis\.fetch === 'function' \? globalThis\.fetch\.bind\(globalThis\) : null;/);
  assert.ok(!/await fetch\(/.test(src), 'no late global fetch lookup');
});

test('BUG-013/BUG-008: level check stopped with Esc → the next measurements are OK (no stale "stopped" capture gap)', async () => {
  const adapter = createSimAdapter({ room: 'default', speed: 400 }); await adapter.open(); adapter.governor.arm(adapter.deviceKey(), { topology: simpleTopology() });
  const client = createEngineClient({ mode: 'inline' });
  const ladder0 = await withLadder(adapter, chans), plan = confirmedPlan(ladder0, { channels: chans });
  assert.equal((await runMeasurement({ ladder: ladder0, adapter, client, plan, interim: false })).status, 'ok');
  // level check R, stopped like Esc (stopAll) shortly after start
  const ladder = await withLadder(adapter, chans);                       // the level check needs the ladder (E-14b v1.18)
  const pb = adapter.play(pinkProgram({ out: 1, levelDbfsRms: Math.min(-45, plan.levelDbfsRms + plan.channels[1].trimDb), durationS: 5 }), { ladder });
  await new Promise((r) => setTimeout(r, 5));
  adapter.stopAll();
  assert.equal(await pb.done, 'stopped');
  for (let i = 0; i < 3; i++) {
    const m = await runMeasurement({ ladder: await withLadder(adapter, plan.channels), adapter, client, plan, interim: false });
    assert.equal(m.status, 'ok', `measurement ${i + 1} after the Esc: ${JSON.stringify(m.analysis.errors)}`);
  }
  // an abort of the measurement itself still aborts (capture-gap/aborted), and the following one is fine again
  const ac = new AbortController(); setTimeout(() => ac.abort(), 10);
  assert.equal((await runMeasurement({ ladder: await withLadder(adapter, plan.channels), adapter, client, plan, signal: ac.signal, interim: false })).status, 'aborted');
  assert.equal((await runMeasurement({ ladder: await withLadder(adapter, plan.channels), adapter, client, plan, interim: false })).status, 'ok');
  await adapter.close();
});
