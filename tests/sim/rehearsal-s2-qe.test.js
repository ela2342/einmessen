// QE S2 dress rehearsal (roadmap 2026-12-24: M2 + M3 + M4; docs/test-plan.md §9.2). The gate before the S2 live session:
// Main L, Main R and Sub with the joint step, a multi-position sequence (takes, re-measure), then the design from those takes,
// unattended in the owner-like room (the S1 room, tests/sim/rehearsal-qe.test.js); the faults still stop or flag; the
// attestation count as designed (one per sequence, US-020). The design half is tests/py/validation/test_rehearsal_s2_design.py
// (native CPython via pyodide_entry.call on the SPA's encoded design request).
//
// Needs (todo until built):
//   H-1 (worker-engine, sim hook): moving the mic between positions inside ONE audio session — e.g. adapter.simSetPosition(cfg.channels')
//       rebuilding the room IRs (today SimRoom builds room.irs once in its constructor).
//   US-020 (worker-engine item (0)): one operator attestation per sequence.
//   US-011 (takes) / the re-measure flow: the measure service's take model (src/ui/services/measure.js).
//   E-94 (engine-spec v1.91/v1.92, AE): the ladder runs at the MLP; 'chain-gain-changed' is ladder-only; positions never
//   re-ladder: +3 dB → nothing, +8 dB → info 'position-louder', +12 dB → (c) trip.
import test from 'node:test';

const T = (why) => ({ todo: why });
const H1 = 'H-1 sim hook: move the mic between positions in one audio session (worker-engine)';
// Data point (QE, 2026-12-24, owner room at −30): the 3-channel ladder L/R/Sub + joint confirms today with FOUR pause-panel
// attestations (one per program: L, R, Sub, joint) — US-020's 'one per sequence' must cover all of them.
const US020 = 'US-020: one operator attestation per sequence (worker-engine item (0))';

// ---- M2: all channels + the joint step -------------------------------------------------------------------------------------
test('S2 M2: ladder Main L, Main R, Sub + the joint step in the owner-like room → all confirmed (Z-based), joint within RA-7', T(US020));
test('S2 M2: one 3-channel measurement at the confirmed levels (per-channel trims) → ok, a result card per driver', T(US020));
test('S2 M2 E-94 joint: a shared limiter that compresses only with all 3 channels → joint-nonlinear naming the channel', T('E-94 + a sim shared-limiter hook'));
test('S2 M2 E-94 joint: the sum reaching mic-headroom → all channels lowered equally', T('E-94 / E-93 (1b)'));
test('S2 M2 E-94 joint: a clean 2.1 set → the joint step confirmed', T(US020));
test('S2 M2 fault: the sub path dead → ladder-no-signal on Sub only; L/R results kept as designed', T(US020));

// L↔R swap (AE 2026-12-24): NOT acoustically detectable by the ladder or one position (same band/identity/level, symmetric
// geometry at the MLP) → dropped from the gate. The designed check is human: Identify + "What did you hear?" (ctl.identify-heard).
// A later geometry rule from multi-position timing ('mains-maybe-swapped', a warning, never a stop) is post-M6, if the PM wants it.
test('S2 M2: Identify with a swapped routing + the answer "Main R" for Main L → the swap offer (ctl.identify-heard)', T('the Identify flow in the sim (worker-ui)'));

// ---- M3: multi-position sequence (E-94) -----------------------------------------------------------------------------------
test('S2 M3: 7 positions in one sequence (the mic moved, ladder at the MLP only) → one take each, graded independently, no refusal', T(H1));
test('S2 M3: re-measure P3 → the new take replaces/adds per US-011, the old one kept as designed', T(H1));
test('S2 M3: the attestation count over the whole sequence = 1 — the ladder plan (L, R, Sub, joint) + all measurements (team-lead ruling)', T(`${H1}; ${US020}`));
test('S2 M3: after a (c) trip the recovery ladder needs a FRESH attestation (any stop clears it; team-lead ruling)', T(`${H1}; ${US020}`));
test('S2 M3 E-94: a position 3 dB louder → nothing (no stop, no re-ladder)', T(H1));
test("S2 M3 E-94: a position 8 dB louder for one driver → info 'position-louder', no stop", T(H1));
test('S2 M3 E-94: a position 12 dB louder → the watchdog (c) trips, that take not saved, the sequence can resume', T(H1));
test("S2 M3 E-94: the ladder NOT at the MLP (reference at the MLP), mic 4 dB closer → 'chain-gain-changed' in the ladder (expected)", T('E-94'));
test('S2 M3: bursts in P2/P4 (voice 3 s, door 0.3 s, real level) → graded down or blocks re-taken (US-014), never stopped', T(`${H1}; E-92 / US-014`));
test('S2 M3 fault: a +12 dB chain step during P3 → stopped, P3 not saved, the sequence can resume', T('AE v1.94/v1.95 PS-1 + post-hoc check (worker-engine, after S1)'));
// AE v1.94/v1.95 (via worker-engine): (1) real-time coherent position check after the ramp → > +10 dB 'position-much-louder' (latched,
// attestation cleared); (2) PS-1 during the measurement ramp vs the scheduled envelope (> expected + 10 dB + e(Z), once present);
// (3) post-hoc 'chain-changed-since-ladder' (ladder matched filter, presence band; T = 3 dB + e(Z_l) + e(Z_m) at the MLP, else 10 dB)
test("S2 (1): a position > +10 dB coherent after the ramp → stop 'position-much-louder', latched, the attestation cleared", T('AE v1.94 (1)'));
test('S2 (2) PS-1: a +12 dB chain step inside the measurement ramp (the S1 gap, AD §90) → stopped once the channel is present', T('AE v1.94 PS-1'));
test("S2 (3): a +6 dB chain step during a measurement at the MLP → 'invalid' chain-changed-since-ladder; −6 dB → a warning; at another position T = 10 dB", T('AE v1.95 post-hoc'));
test('S2 M4: the design from ≥ 3 verified positions (worker-design tests/py/unit/test_design_from_takes.py on s2-takes.json)', T('regenerate the dump in one session (H-1) with HP 100 (BUG-082 fixed)'));
// D-065 (owner, 2026-12-24): the DEFAULT is no speaker setup — each output a black-box full-range channel (one common level,
// no XO / alignment / AP, bands from each output's own F-81c edges); the topology (120 Hz XO) design stays the optional variant
test('S2 M4 D-065: the same takes with NO topology → a black-box room correction design succeeds (cut-only, equalised levels)', T('D-065 resolveParams/design path + a params variant in the dump'));

// ---- M4 handoff (agreed with worker-design 2026-12-24): real engine takes → tests/reports/s2-takes.json (git-ignored) →
// tests/py/unit/test_design_from_takes.py (worker-design) runs the real design on them: ONE session, the ladder at the MLP,
// the mic moved between positions (H-1), the protection stimulus HP on; still a quiet-ish room (labelled in source.room).
import { writeFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { runLevelLadder, ladderSummary } from '../../src/engine/ladder.js';
import { runMeasurement } from '../../src/engine/measure.js';
import { createEngineClient } from '../../src/engine/client.js';
import { buildPlan, SafetyGovernor, STRICT_POLICY, ENGINE_VERSION } from '../../src/engine/index.js';
import { confirmedLevelProposal } from '../../src/ui/services/ladder.js';
import { encodeGolden } from '../../src/contracts/golden-codec.js';
import { armQe, ownerRigTopology } from '../lib/topology.js';
import { readFileSync } from 'node:fs';
import { resolveParams, TEMPLATES } from '../../src/ui/services/design.js';
import { setupPatchFor } from '../../src/ui/services/routing.js';

const MAIN_P = (g, d) => ({ delayMs: d, gain: 10 ** (g / 20), filters: [{ type: 'hp', fHz: 90 }], tail: { rt60S: 0.5, levelDb: -12 } });
const SUB_P = (g, d) => ({ delayMs: d, gain: 10 ** (g / 20), filters: [{ type: 'lp', fHz: 120 }, { type: 'lp', fHz: 120 }, { type: 'hp', fHz: 25 }] });
const POSITIONS = {     // per position: L/R/Sub coupling (dB) and arrival delay (ms) — a 1–2 m spread around the MLP
  P1: { 0: MAIN_P(-40, 9.0), 1: MAIN_P(-40, 9.6), 2: SUB_P(-34, 11.0) },
  P2: { 0: MAIN_P(-38, 7.8), 1: MAIN_P(-42, 11.2), 2: SUB_P(-33, 10.4) },
  P3: { 0: MAIN_P(-42, 11.0), 1: MAIN_P(-38, 8.1), 2: SUB_P(-35, 12.0) },
};
const STOPGAP_HP = true;                                       // BUG-082 fixed (worker-engine): the protection stimulus HP is on

test('S2 M4 handoff: 3 positions × (L, R, Sub) real takes in ONE session (mic moved, H-1) → tests/reports/s2-takes.json', async () => {
  const client = createEngineClient({ mode: 'inline' }), measurements = [];
  // the plan channels as the UI builds them from the session topology (driver ids, protection HP floors)
  const topology = ownerRigTopology();
  // the UI's own projection (src/ui/services/routing.js setupPatchFor → channelsFromTopology with the protection-HP rule)
  const ch = setupPatchFor(topology, null).channels.map(({ stimulusHpHz, ...c }) => (STOPGAP_HP && stimulusHpHz != null ? { ...c, stimulusHpHz } : c));
  assert.ok(!STOPGAP_HP || ch.filter((c) => c.kind === 'main').every((c) => c.stimulusHpHz === 100), `the tops carry the protection HP: ${JSON.stringify(ch.map((c) => [c.out, c.stimulusHpHz]))}`);
  let a = null; const T0 = Date.parse('2026-12-25T08:00:00Z');
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null, clock: () => T0 + (a ? a.nowFrame() / 48 : 0) });
  const cfg = { driftPpm: 8, noise: { rmsDbfs: -84, color: 'pink', seed: 31 }, channels: POSITIONS.P1 };
  a = createSimAdapter({ room: cfg, speed: 20, governor });
  try {
    await a.open(); armQe(governor, a.deviceKey());
    // E-94: the ladder once, at the MLP (P1); positions never re-ladder
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: ch, levelDbfsRms: -35 }).channels, levelDbfsRms: -35 });
    assert.equal(lad.ok, true, `ladder ${lad.code} ${lad.message}`);
    const conf = Object.fromEntries(ch.map((c) => [c.out, ladderSummary(lad.handle).channels[c.out]?.confirmedDbfs]));
    const p = confirmedLevelProposal({ levelDbfs: -35, channels: ch.map((c) => ({ out: c.out, name: c.role, trimDb: 0 })), confirmed: conf });
    const plan = buildPlan({ channels: ch.map((c) => ({ ...c, trimDb: p.trims[c.out] })), levelDbfsRms: p.levelDbfs, blocks: 3 });
    for (const [pos, channels] of Object.entries(POSITIONS)) {
      if (pos !== 'P1') a.simSetPosition(channels);             // the owner moves the mic (sim hook H-1)
      const m = await runMeasurement({ adapter: a, client, plan, ladder: lad.handle, interim: false, meta: { sessionId: 'qe-s2-rehearsal', positionId: pos } });
      assert.equal(m.status, 'ok', `${pos} measurement ${m.status} ${JSON.stringify(m.analysis?.errors)}`);
      assert.ok(!STOPGAP_HP || m.plan.channels.filter((c) => c.kind === 'main').every((c) => c.stimulusHpHz === 100), `${pos}: the take's plan carries HP 100`);
      measurements.push({ ...m, id: `qe-s2-${pos}-take1` });    // the measure service assigns the id (newId) when it stores a take
    }
  } finally { await a.close(); }
  // the SPA's own design request (worker-design): resolveParams(variant, preset, session, measurements) per template
  const presets = JSON.parse(readFileSync(new URL('../../src/design/presets.json', import.meta.url), 'utf8'));
  const session = { positions: Object.keys(POSITIONS).map((id) => ({ id })), setup: { channels: ch, topology, micCalId: null, sampleRate: 48000 } };
  const byId = Object.fromEntries(measurements.map((m) => [m.id, m]));
  const params = Object.fromEntries(TEMPLATES.map((t) => [t, resolveParams({ template: t, label: t, overrides: {}, allowUncalibrated: true }, presets[t] ?? presets.presets?.[t], session, byId)]));
  for (const [t, pr] of Object.entries(params)) assert.equal(pr.measurementIds.length, measurements.length, `${t}: every take is a design input (${pr.measurementIds.length})`);
  mkdirSync(new URL('../reports/', import.meta.url), { recursive: true });
  const dump = { params, source: { generator: 'rehearsal-s2-qe', room: `one session, ladder at P1 (MLP), mic moved via simSetPosition; quiet-ish −84 pink; stimulus HP ${STOPGAP_HP ? 'ON (100 tops / 22 sub)' : 'OFF (BUG-082)'}`,
                           createdAt: new Date().toISOString(), engineVersion: ENGINE_VERSION },
                 measurements, topology, micCal: null };
  writeFileSync(new URL('../reports/s2-takes.json', import.meta.url), JSON.stringify(encodeGolden(dump)) + '\n');
});
