// Owner (2026-12-25, live on main 2ae7040: her real, correctly wired Sub stopped 'unexpected-speaker' at the ladder — "IT'S A
// USELESS FEATURE"): the speaker-type identity stop (EC-1 D = C(40–120 Hz) − C(1–4 kHz), the black-box SB-1 rules, the
// slope classification and the confirm gate's 'type') is deleted completely. Reproduced: the ladder plays full-band pink
// into a 'sub' output and an UNFILTERED real sub (its cone radiating to 1.5–2 kHz; before einmessen designs a crossover
// nothing upstream needs to low-pass it) gave D ≈ +4.5 < +10 → stopped at −50. Now it confirms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runLevelLadder, LADDER_CODES } from '../../../src/engine/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan, SafetyGovernor, STRICT_POLICY, SIM_ROOMS } from '../../../src/engine/index.js';
import { armQe } from '../../lib/topology.js';

const base = SIM_ROOMS.default;
async function subLadder(filters) {
  const room = { ...base, channels: { ...base.channels, 2: { ...base.channels[2], filters } } };
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null });
  const a = createSimAdapter({ room, speed: 50, governor });
  await a.open(); armQe(governor, a.deviceKey());
  const plan = buildPlan({ channels: [{ out: 0, kind: 'main' }, { out: 2, kind: 'sub' }] });   // a sub-only plan needs a timing ref
  try { return await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels.filter((c) => c.out === 2) }); }
  finally { await a.close(); }
}
const HP25 = { type: 'hp', fHz: 25 };

test('owner: a real UNFILTERED sub (coherent 1–4 kHz, D < +10) confirms — was unexpected-speaker at −50 on 2ae7040', async () => {
  for (const filters of [[{ type: 'lp', fHz: 1500 }, HP25], [{ type: 'lp', fHz: 2000 }, { type: 'peak', fHz: 1000, q: 0.7, gainDb: -6 }, HP25]]) {
    const r = await subLadder(filters);
    assert.equal(r.ok, true, `${JSON.stringify(filters)}: ${r.code} ${r.message}`);
    assert.ok(Number.isFinite(r.channels[2].confirmedDbfs), JSON.stringify(r.channels[2]));
  }
});

test("owner: 'unexpected-speaker' is gone from the engine (code list and every stop path; deleted, not flagged off)", () => {
  assert.ok(!LADDER_CODES.includes('unexpected-speaker'));
  for (const f of ['ladder.js', 'presence.js']) {
    const src = readFileSync(new URL(`../../../src/engine/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /stopWith\('unexpected-speaker'|identityDb|IDENTITY_SUB_MIN_DB|IDENTITY_MAIN_MAX_DB|identityPassed|sbCheck/, f);
  }
});

// owner (2026-12-25, team-lead): "Every single one of these rules is a failure to deliver a measurement under pressure in a
// real life situation." — the ladder stops she never asked for are deleted too; the safety limits stay.
test('owner: the unrequested ladder stops are deleted (sudden-onset, noisy-room, chain-gain-changed, ladder-/joint-nonlinear, hf-only-*); the limits stay', () => {
  assert.deepEqual([...LADDER_CODES].sort(), ['ladder-no-signal', 'watchdog-tripped']);   // audit set: chain-too-quiet → the low-confidence note
  const src = readFileSync(new URL('../../../src/engine/ladder.js', import.meta.url), 'utf8');
  for (const code of ['unexpected-speaker', 'sudden-onset', 'noisy-room', 'chain-gain-changed', 'ladder-nonlinear', 'joint-nonlinear', 'hf-only-output', 'hf-only-unverified', 'chain-too-quiet', 'verify-implausible', 'verify-inconclusive'])
    assert.doesNotMatch(src, new RegExp(`(stopWith|fail)\\('${code}'`), code);
  for (const kept of ['ladder-loud', 'ladder-peak', 'ladder-no-signal']) assert.match(src, new RegExp(`stopWith\\('${kept}'`), kept);
});
