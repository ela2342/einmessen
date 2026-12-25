// BUG-092 (QE page rehearsal on 441df92): after a ladder on ONE sequence attestation, the Measure page's start was refused
// 'chain-attestation-required' — the page's end-of-ladder auto-trim rewrote the (rebuilt, channel-list) topology and the
// governor's byte compare cleared the sequence 'topology-changed'. Now the governor compares the SAFETY content: renames,
// regroups and LOWERED trims keep the sequence; any trim increase or a real change (routing, edges, outputs, protection)
// still clears it.
// qe-allow-operator-attest: engine sim test of the owner's one pause-panel attestation (never live)
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { runMeasurement } from '../../../src/engine/measure.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan, SafetyGovernor, SIM_ROOMS } from '../../../src/engine/index.js';
import { createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { topologyFromChannels } from '../../../src/contracts/session.js';
import { quietRoom, confirmedPlan } from './_ladder.js';

const client = createEngineClient({ mode: 'inline' }), opened = [];
after(async () => { for (const a of opened) await a.close(); });
const CH = [{ out: 0, role: 'L', kind: 'main', name: 'L', trimDb: 0 }, { out: 1, role: 'R', kind: 'main', name: 'R', trimDb: 0 }, { out: 2, role: 'Sub', kind: 'sub', name: 'Sub', trimDb: 0 }];
const withTrims = (t) => CH.map((c, i) => ({ ...c, trimDb: t[i] }));
// on the S2 lane (BB-3 / D-065): a DESCRIBED channel-list setup with explicit fixture edges, so it plays above −35 at all
const EDGES = { xoHz: 120, xoOrder: 4, hpHz: 30, hpOrder: 8 };
const topo = (ch) => ({ ...topologyFromChannels(ch, 0, EDGES), described: { at: '2026-01-01T00:00:00.000Z', by: 'fixture' } });

test('BUG-092 page path: ladder L → R → Sub → joint on ONE attestation, the auto-trim rewrite (lower trims), then the Measure start → ok', async () => {
  const a = createSimAdapter({ room: quietRoom(SIM_ROOMS.default), speed: 50, governor: new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -35 }) }) }); opened.push(a);
  await a.open(); a.governor.arm(a.deviceKey(), { topology: topo(CH) });
  const spec = CH.map(({ out, kind }) => ({ out, kind }));
  let asks = 0;
  const r = await runLevelLadder({ adapter: a, client, levelDbfsRms: -30, channels: buildPlan({ channels: spec }).channels,
    beforeProgram: (info) => { asks++; a.governor.attestChain({ source: 'operator', verdict: 'GO', scope: info.scope }); return true; } });   // qe-allow-operator-attest: the owner's one click
  assert.ok(r.ok, `${r.code} ${r.message}`);
  // the page's end-of-ladder auto-apply: trims LOWERED into the rebuilt channel-list topology (audio.syncTopology → setTopology)
  const res = a.governor.setTopology(topo(withTrims([-4.4, -4.7, 0])));
  assert.equal(res.disarmed, false);
  assert.ok(a.governor.sequenceAttestation, 'a lowered trim keeps the sequence attestation');
  // and a rename / regroup (display only)
  a.governor.setTopology(topo(withTrims([-4.4, -4.7, 0]).map((c) => ({ ...c, name: c.name + ' (x)', group: 'Front' }))));
  assert.ok(a.governor.sequenceAttestation, 'a rename keeps it');
  const plan = confirmedPlan(r.handle, { channels: spec, blocks: 1, levelDbfsRms: -30 });
  const m = await runMeasurement({ adapter: a, client, plan, ladder: r.handle, interim: false });
  assert.equal(m.status, 'ok', JSON.stringify(m.analysis?.errors));
  assert.equal(asks, 1, 'still ONE attestation for the ladder plan + the measurement');
});

test('BUG-092: a trim INCREASE or a real change (routing, outputs) still clears the sequence', () => {
  const g = new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -35 }) });
  const fresh = (t) => { g.arm('k', { topology: t }); g.attestChain({ source: 'operator', verdict: 'GO', scope: { outs: [0, 1, 2] } }); };   // qe-allow-operator-attest: governor-only unit test
  g.arm('k', { topology: topo(withTrims([-4, -4, 0])) });
  fresh(topo(withTrims([-4, -4, 0])));
  g.setTopology(topo(withTrims([-4, -3.9, 0])));
  assert.equal(g.sequenceAttestation, null, 'any trim increase clears');
  fresh(topo(withTrims([-4, -4, 0])));
  g.setTopology(topo(withTrims([-4, -4, 0]).slice(0, 2)));
  assert.equal(g.sequenceAttestation, null, 'an output removed clears');
  fresh(topo(withTrims([-4, -4, 0])));
  const t = topo(withTrims([-4, -4, 0])); t.routes.find((x) => x.input === 'in-L' && x.driver === 'drv-1').gainDb = -3;
  g.setTopology(t);
  assert.equal(g.sequenceAttestation, null, 'a routing (route gain) change clears');
  fresh(topo(withTrims([-4, -4, 0])));
  const e = topo(withTrims([-4, -4, 0])); e.edges.find((x) => x.kind === 'protect-hp').fcHz += 5;
  g.setTopology(e);
  assert.equal(g.sequenceAttestation, null, 'an edge change clears');
});
