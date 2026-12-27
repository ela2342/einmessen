// worker-live / AD on 49ad795 (team-lead, high priority): an imported session file's `topology.described` marker lifted the
// black-box −35 dBFS cap. IC-1: a file carries no owner statements, so the import drops it; the governor then caps every
// output at −35 (BB-1). Also: the other topology fields stripConfirmations keeps can't lift anything.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stripConfirmations } from '../../../src/ui/services/session.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { SafetyGovernor, STRICT_POLICY } from '../../../src/engine/index.js';
import { BLACK_BOX_CAP_DBFS, topologyDescribed } from '../../../src/contracts/session.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';

const outs = [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }, { out: 2, kind: 'sub' }];

test('an import with topology.described ends with every output black-box and capped at −35 dBFS', async () => {
  const t = { ...simpleTopology(outs), outChainGainDb: { 0: 20, 1: 20, 2: 20 }, outProtection: { 0: 80 } };   // neutral fixture values
  assert.ok(t.described, 'the fixture carries the marker');
  assert.deepEqual(topologyDescribed(t), { 0: true, 1: true, 2: true }, 'before the import: described');
  const imported = stripConfirmations({ session: { id: 'S', setup: { topology: t, levelLadder: { at: 'x' } } } }).session.setup;
  assert.equal('described' in imported.topology, false, 'the marker is gone');
  assert.deepEqual(topologyDescribed(imported.topology), { 0: false, 1: false, 2: false });
  assert.deepEqual(imported.topology.outProtection, { 0: 80 }, 'the protection floor stays (only safer)');
  assert.deepEqual(imported.topology.outChainGainDb, { 0: 20, 1: 20, 2: 20 }, 'the chain gain stays: it only lowers a power limit, which needs a confirmation');
  // the real governor: every output black-box, capped at −35
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null });
  const a = createSimAdapter({ room: 'ideal', speed: 50, governor });
  await a.open();
  try {
    governor.arm(a.deviceKey(), { topology: imported.topology });
    for (const { out } of outs) {
      assert.equal(governor.isBlackBoxOutput(out), true, `output ${out + 1}`);
      assert.equal(governor.outputCapDbfs(out), BLACK_BOX_CAP_DBFS, `output ${out + 1}`);
    }
  } finally { await a.close(); }
});

test('a topology without a drivers array loses the marker too; a session without a topology is unchanged', () => {
  const s = stripConfirmations({ session: { id: 'S', setup: { topology: { described: { at: '2026-01-01T00:00:00.000Z', by: 'file' } } } } }).session.setup;
  assert.equal('described' in s.topology, false);
  const plain = stripConfirmations({ session: { id: 'S', setup: { channels: [] } } }).session.setup;
  assert.equal('topology' in plain, false);
});

test('AD §108 BB3-4/BB3-5 (from cf3838f): the topology-wide and the per-driver markers are both removed; the input is not mutated', () => {
  const at = '2026-01-01T00:00:00.000Z';
  const t = { described: { at, by: 'x' }, drivers: [{ id: 'a', out: 0, way: 'full', described: { at, by: 'editor' } }] };
  const s = stripConfirmations({ session: { id: 'S', setup: { topology: t } } }).session.setup.topology;
  assert.equal(s.described, undefined);
  assert.equal(s.drivers[0].described, undefined);
  assert.equal(t.drivers[0].described.by, 'editor');
});
