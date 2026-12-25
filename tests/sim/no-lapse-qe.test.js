// QE owner decision 2026-12-25 ("Imagine being in a large venue. One engineer carries the microphone around, the other
// monitors the measurements."): a long session never lapses. DELETED behaviour (not shelved): the live TF 10-min inactivity
// stop and its 30 s warning, the per-120 s Extend click, the sequence attestation's 10-min lapse, the ladder's 30-min
// staleness. Agent-only limits (the harness 10-min cap for agent runs) stay. These checks are todo until the removal lands
// (worker-engine / worker-ui), then they must be green. Pure Node, sim adapter, no device.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { startLiveTf } from '../../src/engine/livetf.js';
import { runLevelLadder, _setLadderClock } from '../../src/engine/ladder.js';
import { runMeasurement } from '../../src/engine/measure.js';
import { createEngineClient } from '../../src/engine/client.js';
import { buildPlan, SafetyGovernor, STRICT_POLICY } from '../../src/engine/index.js';
import { armQe } from '../lib/topology.js';
import { RAMP_ROOM } from '../unit/engine/_ladder.js';

const TODO = {};   // owner 2026-12-25: the timers are deleted (worker-engine's change set); these pin that they stay gone
const client = createEngineClient({ mode: 'inline' });
const opened = [];
after(async () => { for (const a of opened) { try { a.stopAll(); await a.close(); } catch { /* closed */ } } });
const MIN = 60 * 1000;

async function session({ speed = 50, clock = null } = {}) {
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null, ...(clock ? { clock } : {}) });
  const a = createSimAdapter({ room: RAMP_ROOM, speed, liveStream: 'audio', userActivation: () => true, governor });
  opened.push(a);
  await a.open(); armQe(governor, a.deviceKey());
  const plan = buildPlan({ channels: [{ out: 0, role: 'o0', kind: 'main' }] });
  const r = await runLevelLadder({ adapter: a, client, channels: plan.channels, levelDbfsRms: -35 });
  assert.equal(r.ok, true, `ladder: ${r.code} ${r.message}`);
  return { a, governor, ladder: r.handle, plan };
}

test('no lapse: a ladder 2 h old still allows a measurement (no ladder-stale)', TODO, async () => {
  let now = Date.now(); _setLadderClock(() => now);
  try {
    const { a, ladder, plan } = await session();
    now += 120 * MIN;
    const m = await runMeasurement({ adapter: a, client, plan: buildPlan({ channels: plan.channels, blocks: 1 }), ladder, interim: false });
    assert.notEqual(m.analysis?.errors?.[0], 'ladder-stale', JSON.stringify(m.analysis?.errors));
    assert.equal(m.status, 'ok', `status ${m.status} ${JSON.stringify(m.analysis?.errors)}`);
  } finally { _setLadderClock(null); }
});

test('no lapse: the one sequence attestation still covers a start 2 h later (no 10-min lapse)', TODO, async () => {
  let now = Date.now();
  const { governor } = await session({ clock: () => now });
  governor.attestChain({ source: 'operator', verdict: 'GO', scope: { outs: [0] } });   // qe-allow-operator-attest: sim stand-in for the owner's one click (no sound)
  now += 120 * MIN;
  const q = governor.sequenceAttestation;
  assert.ok(q, 'the sequence attestation is still there after 2 h');
  assert.equal(governor.sequenceCovers([0]), true, 'and still covers out 0');
});

test('no lapse: a live TF runs 15 min (virtual) with no inactivity stop, no warning and no Extend click', TODO, async () => {
  const { a, ladder } = await session({ speed: 20 });   // 20×: the engine's continuation lead (5 s audio) stays ≫ timer jitter
  const events = [];
  const s = startLiveTf({ adapter: a, ladder, out: 0, levelDbfsRms: -45 });
  try {
    for (const ev of ['stopped', 'warning', 'inactivity']) { try { s.on(ev, (e) => events.push([ev, e?.reason ?? null, e?.code ?? null, (e?.message ?? '').slice(0, 160), (a.nowFrame() - t0) / fs])); } catch { /* event not offered */ } }
    const fs = a.openInfo.sampleRate, t0 = a.nowFrame();
    while ((a.nowFrame() - t0) / fs < 15 * 60) await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(events, [], `no stop/warning in 15 min: ${JSON.stringify(events)}`);
    assert.equal(s.status?.state ?? s.status?.phase ?? 'running', 'running', JSON.stringify(s.status));
  } finally { s.stop(); }
});
