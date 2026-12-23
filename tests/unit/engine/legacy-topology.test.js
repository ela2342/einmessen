// The canonical legacy projection moved into src/contracts/session.js (architecture §11.2, B'): identical to worker-ui's
// src/ui/state/topology.js implementation (agreement), clean against validateTopology, ids from the output only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { topologyFromChannels, legacyDriverId, legacyInputMap, legacyAlignmentKeys, LEGACY_EDGES, validateTopology } from '../../../src/contracts/session.js';
import * as UI from '../../../src/ui/state/topology.js';
import { SafetyGovernor, programFromPlan } from '../../../src/engine/io/adapter.js';
import { buildPlan } from '../../../src/engine/plan.js';

const MAPS = [
  [],
  [{ out: 0, role: 'L', kind: 'main', name: 'L' }, { out: 1, role: 'R', kind: 'main', name: 'R' }, { out: 2, role: 'Sub', kind: 'sub', name: 'Sub' }],
  [{ out: 0, role: 'L', kind: 'main', name: 'L', group: 'Mains', trimDb: 0, chainGainDb: null }, { out: 1, role: 'R', kind: 'main', name: 'R', group: 'Mains', trimDb: -1, chainGainDb: null },
   { out: 2, role: 'Sub', kind: 'sub', name: 'Sub', group: 'Sub', trimDb: 0, chainGainDb: -27 }],
  [{ out: 0, role: 'L', kind: 'main' }, { out: 1, role: 'R', kind: 'main' }, { out: 2, role: 'C', kind: 'main' }, { out: 3, role: 'Sub', kind: 'sub' }, { out: 4, role: 'Sub2', kind: 'sub' }],
  [{ out: 2, role: 'Left', kind: 'main', name: 'Front' }, { out: 0, role: 'x', kind: 'main' }],
  [{ out: 1, role: 'Sub', kind: 'sub' }],
];

test('agreement: contracts topologyFromChannels / legacyDriverId / legacyInputMap / legacyAlignmentKeys = the UI implementation', async () => {
  const { legacyAlignmentKeys: uiAlign } = await import('../../../src/ui/services/design.js');
  // architect F1 changed the input ids of non-L/R/C mains (in-{out+1}); agreement holds for L/R/C maps (and everywhere once
  // worker-ui re-exports the canonical function)
  const lrc = MAPS.filter((ch) => ch.every((c) => c.kind === 'sub' || ['L', 'R', 'C'].includes(c.role)));
  for (const ch of lrc) for (const ref of [null, 0, 1, 2]) for (const legacy of [undefined, { xoHz: 120 }, { hpHz: 30, hpOrder: 4 }])
    assert.deepEqual(topologyFromChannels(ch, ref, legacy), UI.topologyFromChannels(ch, ref, legacy), JSON.stringify({ ch, ref, legacy }));
  for (const ch of MAPS) {
    if (lrc.includes(ch)) assert.deepEqual(legacyInputMap(ch), UI.legacyInputMap(ch));
    for (const c of ch) assert.equal(legacyDriverId(c), UI.legacyDriverId(c));
    const manual = Object.fromEntries(ch.map((c, i) => [i % 2 ? c.role : legacyDriverId(c), { delaySamples: i }]));
    assert.deepEqual(legacyAlignmentKeys(manual, ch), uiAlign(manual, ch));
  }
  assert.deepEqual(LEGACY_EDGES, UI.LEGACY_EDGES);
});

test('the projection validates clean, ids from the output only, and arms the governor (TG-1 path)', () => {
  const ch = MAPS[2], t = topologyFromChannels(ch, 0);
  assert.deepEqual(validateTopology(t).filter((i) => i.severity === 'error'), []);
  assert.deepEqual(t.drivers.map((d) => d.id), ['drv-1', 'drv-2', 'drv-3']);
  assert.deepEqual(t.edges.map((e) => [e.kind, e.fcHz, e.order]).sort(), [['crossover', 200, 4], ['protect-hp', 22, 8]]);
  assert.equal(legacyDriverId({ out: 0, role: 'Left' }), 'drv-1');
  const g = new SafetyGovernor(); g.arm('k', { topology: t });
  const plan = buildPlan({ channels: ch.map((c) => ({ out: c.out, kind: c.kind, driverId: legacyDriverId(c) })) });
  assert.ok(g.check(programFromPlan(plan), { outputLabel: 'BlackHole 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: 48000 }).checked);
});

test('architect F1: a main other than L/R/C gets input id in-{out+1}; renaming it keeps the input (and driver) id', () => {
  const a = topologyFromChannels([{ out: 2, role: 'x', kind: 'main', name: 'Front' }, { out: 3, role: 'L', kind: 'main', name: 'L' }]);
  const b = topologyFromChannels([{ out: 2, role: 'x', kind: 'main', name: 'Fill' }, { out: 3, role: 'L', kind: 'main', name: 'L' }]);
  assert.deepEqual(a.inputs.map((i) => i.id), ['in-3', 'in-L']);
  assert.deepEqual(b.inputs.map((i) => i.id), ['in-3', 'in-L']);
  assert.deepEqual(a.routes, b.routes);
  assert.deepEqual(a.inputs.map((i) => i.name), ['Front', 'L']); assert.deepEqual(b.inputs.map((i) => i.name), ['Fill', 'L']);
  assert.deepEqual(legacyInputMap([{ out: 2, role: 'x', kind: 'main', name: 'Front' }]), { 'in-3': 'Front' });
  // two non-LRC mains with the same name are two inputs (ids from the output), not one merged input
  const c = topologyFromChannels([{ out: 0, role: 'a', kind: 'main', name: 'Mon' }, { out: 1, role: 'b', kind: 'main', name: 'Mon' }]);
  assert.deepEqual(c.inputs.map((i) => i.id), ['in-1', 'in-2']);
  assert.deepEqual(validateTopology(a).filter((i) => i.severity === 'error'), []);
});
