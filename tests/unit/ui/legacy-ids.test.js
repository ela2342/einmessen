// Team-lead HIGH (main_flow "no channel for driver 'L'") / BUG-038: exactly ONE legacy → topology projection.
// legacy session → arm topology → measure plan → recorded measurement → design params → verify inputMap all use the
// same driver / input ids. The design's own legacy bridge (src/design/py/einmessen_design/topology.py from_legacy) uses
// driver id = channel role and input id = role; legacyDriverId must reproduce exactly that for every map it accepts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeSession } from '../../../src/ui/services/session.js';
import { makePositions, planChannels } from '../../../src/ui/services/measure.js';
import { effectiveTopology } from '../../../src/ui/services/audio.js';
import { resolveParams, withLegacyDriverIds, verifyCompareOpts } from '../../../src/ui/services/design.js';
import { legacyDriverId, legacyIdRemap, legacyInputMap, topologyFromChannels } from '../../../src/ui/state/topology.js';

const presets = JSON.parse(readFileSync(new URL('../../../src/design/presets.json', import.meta.url)));
let eng = null;
try { eng = await import('../../../src/engine/index.js'); } catch { /* not there */ }
const skip = !(eng && eng.runMeasurement) && 'engine not available';

/** What design.py from_legacy uses as driver id for each channel of params.channels (mirrors topology.py:17). */
const fromLegacyDriverIds = (params) => params.channels.map((c) => c.role);

const legacySession = () => {
  const s = { ...makeSession('legacy'), positions: makePositions() };
  delete s.setup.topology;
  s.setup.channels = [{ out: 0, role: 'L', kind: 'main', name: 'Left' }, { out: 1, role: 'R', kind: 'main', name: 'Right' }, { out: 2, role: 'Sub', kind: 'sub', name: 'Sub' }];
  s.setup.timingRefOut = 0;
  return s;
};

test('legacyDriverId: unique role, else drv-{out+1}', () => {
  const ch = [{ out: 0, role: 'L' }, { out: 1, role: 'Sub' }, { out: 2, role: 'Sub' }, { out: 3, role: '' }];
  assert.deepEqual(ch.map((c) => legacyDriverId(c, ch)), ['L', 'drv-2', 'drv-3', 'drv-4']);
  assert.deepEqual(legacyIdRemap(ch), { 'drv-1': 'L' });
});

test('one projection: arm topology, plan, design params and verify inputMap agree (legacy session)', () => {
  const s = legacySession();
  const armIds = effectiveTopology(s).drivers.map((d) => [d.out, d.id]);
  const planIds = planChannels(s.setup).map((c) => [c.out, c.driverId]);
  const p = resolveParams({ template: 'dj', label: 'DJ', overrides: {}, allowUncalibrated: true }, presets.dj, s, {});
  assert.equal(p.topology, undefined, 'a legacy session designs through the design\'s legacy bridge');
  const designIds = p.channels.map((c, k) => [c.out, fromLegacyDriverIds(p)[k]]);
  const sort = (a) => [...a].sort((x, y) => x[0] - y[0]);
  assert.deepEqual(sort(armIds), sort(planIds));
  assert.deepEqual(sort(planIds), sort(designIds));
  assert.deepEqual(verifyCompareOpts(p, s, { positionId: 'P1' }), { positionId: 'P1', inputMap: { 'in-L': 'L', 'in-R': 'R' } });
  assert.deepEqual(legacyInputMap(s.setup.channels), Object.fromEntries(effectiveTopology(s).inputs.map((i) => [i.id, i.name])));
});

test('a design with a topology needs no inputMap; old drv-N measurements are remapped for legacy sessions only', () => {
  const s = legacySession();
  assert.deepEqual(verifyCompareOpts({ topology: {} }, s, { positionId: 'P1' }), { positionId: 'P1' });
  const old = { id: 'm', channels: [{ out: 0, driverId: 'drv-1' }, { out: 2, driverId: 'drv-3' }] };
  assert.deepEqual(withLegacyDriverIds(old, s).channels.map((c) => c.driverId), ['L', 'Sub']);
  assert.equal(old.channels[0].driverId, 'drv-1', 'the stored record is not mutated');
  const t = { ...s, setup: { ...s.setup, topology: topologyFromChannels(s.setup.channels, 0) } };
  assert.equal(withLegacyDriverIds(old, t), old, 'topology sessions pass through');
});

test('real sim run: armed with the legacy topology, the recorded driverIds are the design\'s ids', { skip }, async () => {
  const s = legacySession();
  const g = new eng.SafetyGovernor({ policy: eng.STRICT_POLICY });
  const a = eng.createAdapter('sim', { governor: g, speed: 200 });
  const d = await a.listDevices(); await a.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id });
  g.arm(a.deviceKey(), { topology: effectiveTopology(s) });
  const plan = eng.buildPlan({ blocks: 2, levelDbfsRms: -40, channels: planChannels(s.setup), timingRef: { out: 0 } });
  const client = eng.createEngineClient({ mode: 'inline' });
  const lad = await eng.runLevelLadder({ adapter: a, client, channels: plan.channels });
  assert.ok(lad.ok, lad.message);
  const m = await eng.runMeasurement({ adapter: a, client, plan, ladder: lad.handle });
  await a.close();
  const p = resolveParams({ template: 'dj', label: 'DJ', overrides: {}, allowUncalibrated: true }, presets.dj, s, {});
  const want = Object.fromEntries(p.channels.map((c, k) => [c.out, fromLegacyDriverIds(p)[k]]));
  for (const ch of m.channels) assert.equal(ch.driverId, want[ch.out], `out ${ch.out}`);
});
