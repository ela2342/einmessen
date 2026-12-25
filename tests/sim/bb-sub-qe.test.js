// QE AD §103 (low, availability; worker-engine 2026-12-24): SB-1 judges a 'sub' on a BLACK-BOX output from the first check
// (1–4 kHz present (2 consecutive) with the sub band absent, or D = C(40–120) − C(1–4 kHz) < +10 → 'unexpected-speaker').
// A REAL sub (the e70e-sub-qe model) on a black-box output must confirm in the noisy rooms, with no false 'unexpected-speaker'.
// Rooms: the D-060 live room (pink, 1 Hz ±9 dB, −72) and an LF rumble room (red, 0.5 Hz ±9 dB, −66) — the sim has one noise
// source, so the E-70e L1 two-component room is approximated by these two. Black-box outputs are capped at −35 (BB-1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { runLevelLadder } from '../../src/engine/ladder.js';
import { createEngineClient } from '../../src/engine/client.js';
import { buildPlan, SafetyGovernor, STRICT_POLICY } from '../../src/engine/index.js';
import { blackBoxTopology } from '../../src/contracts/session.js';

const LIVE_NOISE = { kind: 'modulated', rmsDbfs: -72, color: 'pink', modHz: 1, depthDb: 9, seed: 24 };
const RUMBLE = { kind: 'modulated', rmsDbfs: -66, color: 'red', modHz: 0.5, depthDb: 9, seed: 7 };
const MAIN = { delayMs: 9.0, gain: 10 ** (-40 / 20), filters: [{ type: 'hp', fHz: 90 }], tail: { rt60S: 0.5, levelDb: -12 } };
const subCh = (couplingDb) => ({ delayMs: 11.0, gain: 10 ** (couplingDb / 20), filters: [{ type: 'lp', fHz: 120 }, { type: 'lp', fHz: 120 }, { type: 'hp', fHz: 25 }] });
const M_OFFSET = 70, coupling = (m, L) => m - L - M_OFFSET;   // e70e-sub-qe calibration: m(L) ≈ L + coupling + 70

async function bbLadder(noise, subCouplingDb, { outs = [0, 2] } = {}) {
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null });
  const a = createSimAdapter({ room: { driftPpm: 8, noise, channels: { 0: MAIN, 2: subCh(subCouplingDb) } }, speed: 10, governor });
  await a.open();
  governor.arm(a.deviceKey(), { topology: blackBoxTopology([{ out: 0 }, { out: 2, kind: 'sub' }]) });
  const trace = [];
  const plan = buildPlan({ channels: [{ out: 0, role: 'Out 1', kind: 'main' }, { out: 2, role: 'Out 3', kind: 'sub' }], levelDbfsRms: -35 });
  try {
    const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels.filter((c) => outs.includes(c.out)),
      levelDbfsRms: -35, onRamp: (x) => { if ((x.out ?? x.outs?.[0]) === 2) trace.push(x); } });
    return { r, trace };
  } finally { await a.close(); }
}
const brief = (trace) => trace.slice(0, 40).map((x) => ({ L: x.levelDbfs?.toFixed?.(1), Z: (x.zDb ?? x.presenceZ ?? x.z)?.toFixed?.(1), D: (x.identityDb ?? x.dDb ?? x.D)?.toFixed?.(1), present: x.present }));

for (const [name, noise] of [['live room', LIVE_NOISE], ['rumble room', RUMBLE]]) {
  for (const m of [+10, +15]) {
    test(`AD §103 SB-1: a real sub on a black-box output in the ${name} (m(−35) ≈ ${m}) → confirmed, no false unexpected-speaker`, async () => {
      const { r, trace } = await bbLadder(noise, coupling(m, -35));
      const c = r.channels?.[2] ?? {};
      const info = JSON.stringify({ code: r.code, msg: r.message, verdict: c.verdict, confirmed: c.confirmedDbfs, warnings: r.warnings, trace: brief(trace) });
      assert.notEqual(r.code, 'unexpected-speaker', `false unexpected-speaker: ${info}`);
      assert.notEqual(c.verdict, 'unexpected-speaker', info);
      assert.equal(r.ok, true, info);
      assert.ok(Number.isFinite(c.confirmedDbfs) && c.confirmedDbfs <= -35 + 1e-6, info);
    });
  }
}

// the rule must still catch a real wrong speaker: a MAIN (full range) played on the black-box 'sub' output
test('AD §103 SB-1 still stops: a full-range speaker on the black-box sub output → unexpected-speaker', async () => {
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null });
  const a = createSimAdapter({ room: { driftPpm: 8, noise: LIVE_NOISE, channels: { 2: { ...MAIN, gain: 10 ** (-35 / 20) } } }, speed: 10, governor });
  await a.open();
  governor.arm(a.deviceKey(), { topology: blackBoxTopology([{ out: 0 }, { out: 2, kind: 'sub' }]) });
  try {
    const plan = buildPlan({ channels: [{ out: 0, role: 'Out 1', kind: 'main' }, { out: 2, role: 'Out 3', kind: 'sub' }], levelDbfsRms: -35 });
    const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels.filter((c) => c.out === 2), levelDbfsRms: -35 });
    assert.ok(r.code === 'unexpected-speaker' || r.channels?.[2]?.verdict === 'unexpected-speaker', JSON.stringify({ code: r.code, msg: r.message }));
  } finally { await a.close(); }
});
