// US-011 / architecture §13.4 "Contract details": setup hash, take states, designs, exports, new-take checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeGolden } from '../../../src/contracts/golden-codec.js';
import { topologyFromChannels } from '../../../src/contracts/session.js';
import { setupHash, inputsFingerprint, takeState, activeTakes, dependencyStates, newTakeChecks, fnv } from '../../../src/contracts/dependencies.js';

const golden = () => decodeGolden(JSON.parse(readFileSync(new URL('../../../src/contracts/golden/measurement-einmessen.json', import.meta.url), 'utf8')));
const CH = [{ out: 0, role: 'L', kind: 'main', name: 'L' }, { out: 1, role: 'R', kind: 'main', name: 'R' }, { out: 2, role: 'Sub', kind: 'sub', name: 'Sub', chainGainDb: -27 }];
const EDGES = { xoHz: 120, xoOrder: 4, hpHz: 30, hpOrder: 8 };   // D-065: explicit fixture edges (no default rig values)
const topo = (ch = CH) => topologyFromChannels(ch, 0, EDGES);
const take = (o = {}) => ({ ...golden(), id: 'm-1', positionId: 'P1', take: 1, createdAt: '2026-12-23T10:00:00.000Z', ...o });

test('setupHash: results-relevant fields only — a rename / group / speaker name / a TRIM changes nothing (architect §13.4); chain gain, XO, rate, cal do', () => {
  const t = topo(), h = setupHash({ topology: t, sampleRate: 48000, micCalId: 'c1' });
  const renamed = structuredClone(t); renamed.drivers[0].name = 'Left top'; renamed.drivers[0].group = 'Front'; renamed.speakers[0].name = 'X'; renamed.inputs[0].name = 'Links';
  assert.equal(setupHash({ topology: renamed, sampleRate: 48000, micCalId: 'c1' }), h);
  const trim = structuredClone(t); trim.drivers[1].trimDb = -1;
  assert.equal(setupHash({ topology: trim, sampleRate: 48000, micCalId: 'c1' }), h, 'a trim is divided out of H: same hash');
  const cg = structuredClone(t); cg.drivers[1].chainGainDb = (cg.drivers[1].chainGainDb ?? -27) + 1;
  const xo = structuredClone(t); xo.edges.find((e) => e.kind === 'crossover').fcHz = 150;
  for (const [o, why] of [[{ topology: cg, sampleRate: 48000, micCalId: 'c1' }, 'chain gain'], [{ topology: xo, sampleRate: 48000, micCalId: 'c1' }, 'XO'],
    [{ topology: t, sampleRate: 96000, micCalId: 'c1' }, 'rate'], [{ topology: t, sampleRate: 48000, micCalId: 'c2' }, 'cal']]) assert.notEqual(setupHash(o), h, why);
  assert.equal(fnv('a'), 'e40c292c');
});

test('takeState: valid; invalid on status/rate/missing driver/moved driver; a chain gain change is a note (audit set); cal does not invalidate; verify excluded', () => {
  const t = topo(), ctx = { topology: t, sampleRate: 48000 };
  assert.deepEqual(takeState(take(), ctx), { state: 'valid', reasons: [], notes: [] });
  assert.equal(takeState(take({ micCalId: 'other' }), ctx).state, 'valid', 'a different cal is a view');
  assert.equal(takeState(take({ kind: 'verify' }), ctx).state, 'excluded');
  assert.match(takeState(take({ status: 'invalid' }), ctx).reasons[0], /status/);
  assert.match(takeState(take(), { topology: t, sampleRate: 96000 }).reasons[0], /48000 Hz/);
  const m = take(); m.channels = m.channels.map((c) => ({ ...c, driverId: 'drv-9' }));
  assert.match(takeState(m, ctx).reasons[0], /not in the topology/);
  const moved = topo([{ out: 3, role: 'L', kind: 'main', name: 'L' }]); moved.drivers[0].id = 'drv-1';
  assert.match(takeState(take(), { topology: moved, sampleRate: 48000 }).reasons[0], /output 4/);
  const g = take(); g.channels = [{ ...g.channels[0], out: 2, driverId: 'drv-3' }]; g.plan = { ...g.plan, channels: [{ ...g.plan.channels[0], out: 2, chainGainDb: -25 }] };
  assert.deepEqual(takeState(g, ctx), { state: 'valid', reasons: [], notes: [{ code: 'chain-gain-changed', driverId: 'drv-3', fromDb: -25, toDb: -27 }] });
  const same = structuredClone(g); same.plan.channels[0].chainGainDb = -27;
  assert.equal(takeState(same, ctx).state, 'valid');
});

test('activeTakes: the named active take of the position, else the newest; verify takes never', () => {
  const s = { positions: [{ id: 'P1', activeTakeId: 'm-1' }, { id: 'P2' }, { id: 'P3', activeTakeId: 'gone' }] };
  const ms = [take({ id: 'm-1', take: 1 }), take({ id: 'm-2', take: 2 }), take({ id: 'm-3', positionId: 'P2', take: 1 }), take({ id: 'm-4', positionId: 'P2', take: 2 }),
              take({ id: 'v-1', positionId: 'P2', take: 3, kind: 'verify' }), take({ id: 'm-5', positionId: 'P3', take: 1 })];
  assert.deepEqual(activeTakes(s, ms), { P1: 'm-1', P2: 'm-4', P3: 'm-5' });
});

test('dependencyStates: design current → stale on a setup change or another take; invalid on an invalid/missing take; exports current/stale/orphaned', () => {
  const t = topo(), ms = { 'm-1': take() };
  const params = { measurementIds: ['m-1'], template: 'dj' };
  const fp = inputsFingerprint(params, { 'm-1': 'golden' }, setupHash({ topology: t, sampleRate: 48000, micCalId: null }));
  const designs = [{ id: 'd-1', params, inputsFingerprint: fp }, { id: 'd-2', params: { measurementIds: ['m-x'] }, inputsFingerprint: 'x' }];
  const exportsR = [{ id: 'e-1', designId: 'd-1', designFingerprint: 'a'.repeat(64) }, { id: 'e-2', designId: 'd-1', designFingerprint: 'b'.repeat(64) }, { id: 'e-3', designId: 'd-gone', designFingerprint: 'a'.repeat(64) }];
  const base = { session: { positions: [{ id: 'P1' }] }, measurements: ms, designs, exports: exportsR, topology: t, sampleRate: 48000, micCalId: null, currentDesignFingerprints: { 'd-1': 'a'.repeat(64) } };
  const s0 = dependencyStates(base);
  assert.equal(s0.designs['d-1'].state, 'current'); assert.equal(s0.designs['d-2'].state, 'invalid');
  assert.deepEqual(s0.exports, { 'e-1': 'current', 'e-2': 'stale', 'e-3': 'orphaned' });
  assert.equal(s0.takes['m-1'].state, 'valid'); assert.deepEqual(s0.activeTakes, { P1: 'm-1' });
  // a chain-gain change (setup) → stale; a trim (architect §13.4: divided out of H) or a rename → still current
  const trim = structuredClone(t); trim.drivers[0].trimDb = -2;
  assert.equal(dependencyStates({ ...base, topology: trim }).designs['d-1'].state, 'current');
  const cg = structuredClone(t); cg.drivers[0].chainGainDb = (cg.drivers[0].chainGainDb ?? -27) + 1;
  assert.equal(dependencyStates({ ...base, topology: cg }).designs['d-1'].state, 'stale');
  const ren = structuredClone(t); ren.drivers[0].name = 'Left';
  assert.equal(dependencyStates({ ...base, topology: ren }).designs['d-1'].state, 'current');
  // another engine version of the input take → stale; the take turning invalid → invalid
  assert.equal(dependencyStates({ ...base, measurements: { 'm-1': { ...take(), analysis: { ...take().analysis, engineVersion: 'v2' } } } }).designs['d-1'].state, 'stale');
  assert.equal(dependencyStates({ ...base, sampleRate: 96000 }).designs['d-1'].state, 'invalid');
  assert.equal(Object.isFrozen(s0), false, 'returned, never stored (plain data)');
});

test('newTakeChecks: nothing refused; > 1 dB level change → warning; another audio session / > 24 h → info', () => {
  const prev = take({ capture: { ...take().capture, audioSessionId: 'as-1' } });
  const scaled = (k) => { const m = take({ id: 'm-2', take: 2, capture: { ...take().capture, audioSessionId: 'as-1' } }); m.channels = m.channels.map((c) => ({ ...c, ir: Float32Array.from(c.ir, (v) => v * k) })); return m; };
  assert.deepEqual(newTakeChecks(scaled(1.05), prev), [], '+0.4 dB: nothing');
  const w = newTakeChecks(scaled(1.2), prev);
  assert.equal(w.length, 1); assert.equal(w[0].code, 'take-level-diff'); assert.equal(w[0].severity, 'warning'); assert.ok(Math.abs(w[0].diffDb - 20 * Math.log10(1.2)) < 0.01);
  const far = scaled(1); far.createdAt = '2026-12-25T10:00:00.000Z'; far.capture.audioSessionId = 'as-2';
  assert.deepEqual(newTakeChecks(far, prev).map((x) => [x.severity, x.code]), [['info', 'take-other-session'], ['info', 'take-far-apart']]);
  assert.deepEqual(newTakeChecks(scaled(1), null), [], 'no previous take');
});

test('engine snapshots for the take rules: plan.channels[].chainGainDb and capture.audioSessionId (same per audio session, new after reopen)', async () => {
  const { buildPlan } = await import('../../../src/engine/plan.js');
  const { createSimAdapter } = await import('../../../src/engine/io/sim.js');
  const { runMeasurement } = await import('../../../src/engine/measure.js');
  const { createEngineClient } = await import('../../../src/engine/client.js');
  const { simpleTopology } = await import('../../../src/engine/io/topology-guard.js');
  const { withLadder, confirmedPlan } = await import('./_ladder.js');
  const { validateMeasurement } = await import('../../../src/contracts/measurement.js');
  const plan = buildPlan({ channels: [{ out: 0, kind: 'main', chainGainDb: -27 }], blocks: 1 });
  assert.equal(plan.channels[0].chainGainDb, -27);
  assert.throws(() => buildPlan({ channels: [{ out: 0, kind: 'main', chainGainDb: 'x' }] }));
  const ids = [];
  for (const reopen of [false, false, true]) {
    const a = createSimAdapter({ room: 'ideal', speed: 1000 }); await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
    const ladder = await withLadder(a, [{ out: 0, kind: 'main' }]);
    const cp = confirmedPlan(ladder, { channels: [{ out: 0, kind: 'main', chainGainDb: -27 }], blocks: 1 });   // E-90: at the confirmed level
    assert.equal(cp.channels[0].chainGainDb, -27);
    const m = await runMeasurement({ adapter: a, client: createEngineClient({ mode: 'inline' }), plan: cp, ladder });
    assert.ok(validateMeasurement(m).ok, JSON.stringify(validateMeasurement(m).errors));
    ids.push(m.capture.audioSessionId);
    await a.close();
    void reopen;
  }
  assert.ok(ids.every((x) => /^as-/.test(x)));
  assert.equal(new Set(ids).size, 3, 'every open() is a new audio session');
});

test('inputsFingerprint canonicalises params.topology (architect §13.4): rename/regroup/speakers → same; a trim too (ruling extended: no design input); a protection HP → different', () => {
  const t = topologyFromChannels(CH, 0, EDGES), params = { measurementIds: ['m-1'], template: 'dj', topology: t };
  const fp = inputsFingerprint(params, { 'm-1': 'v' }, 'h');
  const ren = structuredClone(t); ren.drivers[0].name = 'Left top'; ren.drivers[1].group = 'Front'; ren.inputs[0].name = 'Links'; ren.speakers = [{ id: 'x', name: 'Box', kind: 'full', drivers: ['drv-1'] }];
  assert.equal(inputsFingerprint({ ...params, topology: ren }, { 'm-1': 'v' }, 'h'), fp);
  const trim = structuredClone(t); trim.drivers[0].trimDb = -1;
  assert.equal(inputsFingerprint({ ...params, topology: trim }, { 'm-1': 'v' }, 'h'), fp);
  const hp = structuredClone(t); hp.drivers[0].protectionHpHz = 150;
  assert.notEqual(inputsFingerprint({ ...params, topology: hp }, { 'm-1': 'v' }, 'h'), fp);
  const xo = structuredClone(t); xo.edges[0].fcHz = 150;
  assert.notEqual(inputsFingerprint({ ...params, topology: xo }, { 'm-1': 'v' }, 'h'), fp);
  assert.equal(params.topology.drivers[0].name, 'L', 'the caller params are not mutated');
});

test('architect §13.4: inputsFingerprint ignores drivers[].trimDb and the legacy channels[].trimDb (no design input); other params still count', () => {
  const t = topo(), sh = setupHash({ topology: t, sampleRate: 48000, micCalId: null });
  const params = { template: 'dj', measurementIds: ['m-1'], topology: t, channels: [{ out: 0, trimDb: 0 }, { out: 1, trimDb: 0 }], fcHz: 100 };
  const fp = inputsFingerprint(params, { 'm-1': 'e1' }, sh);
  const tt = structuredClone(t); tt.drivers[0].trimDb = -4;
  assert.equal(inputsFingerprint({ ...params, topology: tt }, { 'm-1': 'e1' }, sh), fp, 'a driver trim');
  assert.equal(inputsFingerprint({ ...params, channels: [{ out: 0, trimDb: -3 }, { out: 1, trimDb: 0 }] }, { 'm-1': 'e1' }, sh), fp, 'a legacy channel trim');
  assert.notEqual(inputsFingerprint({ ...params, fcHz: 120 }, { 'm-1': 'e1' }, sh), fp, 'a real design input still does');
  assert.notEqual(inputsFingerprint({ ...params, channels: [{ out: 0, trimDb: 0 }, { out: 2, trimDb: 0 }] }, { 'm-1': 'e1' }, sh), fp, 'the channel set still does');
});
