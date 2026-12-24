// QE AD §72: sub cases for worker-engine's v1.78–v1.80 delta (engine-spec E-70e v1.79/v1.80: the sub band 40–120 Hz uses a 4 s
// coherent window once present; Z_slope = Z_confirm = 16.5; coherent onset without an m precondition; the emergence rule keeps
// m ≥ +10; condition (c) waived at m ≥ +30). Room: the D-060 live room (pink, 1 Hz ±9 dB modulation, −72 dBFS), whose sub-band
// ambient is ≈ −80 dBFS; m(L) ≈ L + coupling + 70 (measured).
// Sim hooks used: channels[out].standby / gainStep (worker-engine, step 1). Todo until the v1.80 delta lands.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { runLevelLadder } from '../../src/engine/ladder.js';
import { createEngineClient } from '../../src/engine/client.js';
import { buildPlan } from '../../src/engine/index.js';
import { armQe } from '../lib/topology.js';
import { attestedGovernor } from '../lib/attest.js';

const TODO_V180 = { todo: 'engine-spec v1.78–v1.80 sub delta (4 s window, Z 16.5) — worker-engine' };
const FS = 48000;
const LIVE_NOISE = { kind: 'modulated', rmsDbfs: -72, color: 'pink', modHz: 1, depthDb: 9, seed: 24 };
const SUB_A_IN = -80;                                   // sub-band ambient A_in of LIVE_NOISE (engine reports −80.5)
const M_OFFSET = 70;                                    // measured 2026-12-24: m = L + coupling + 70 (the coherent sub level sits ≈ 10 dB below L + coupling)
const subCh = (couplingDb, extra = {}) => ({ delayMs: 11.0, gain: 10 ** (couplingDb / 20),
  filters: [{ type: 'lp', fHz: 120 }, { type: 'lp', fHz: 120 }, { type: 'hp', fHz: 25 }], ...extra });
const coupling = (m, L) => m - L - M_OFFSET;            // wanted m at level L → coupling dB

async function subLadder(channel, { level = -20, speed = 5 } = {}) {
  const a = createSimAdapter({ room: { driftPpm: 8, noise: LIVE_NOISE, channels: channel ? { 2: channel } : {} }, speed, governor: attestedGovernor() });
  await a.open(); armQe(a.governor, a.deviceKey());
  const checks = [], env = [];
  // a plan needs a main timing reference; the ladder is run on the sub channel only
  const plan = buildPlan({ channels: [{ out: 0, role: 'ref', kind: 'main', stimulusHpHz: 100 }, { out: 2, role: 'sub', kind: 'sub', stimulusHpHz: 22 }] });
  try {
    const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels.filter((c) => c.out === 2), levelDbfsRms: level,
      onRamp: (x) => checks.push(x) });
    const pb = a.lastPlayback;
    if (pb && typeof a.outputGainAt === 'function') for (let f = pb.startFrame; f < pb.startFrame + 90 * FS; f += 480) {
      const g = a.outputGainAt(f); if (g > 0) env.push(level + 20 * Math.log10(g));
    }
    return { r, checks, env, hold: pb?.hold ?? null };
  } finally { await a.close(); }
}
const c2 = (r) => r.channels?.[2] ?? {};
const zOf = (x) => x.zDb ?? x.z ?? x.Z ?? null;

test('AD §72 calibration: the live room\'s sub-band ambient is ≈ −80 dBFS (±3)', TODO_V180, async () => {
  const { r, checks } = await subLadder(subCh(coupling(+15, -35)));
  const fromChecks = checks.map((x) => x.ambientInBandDbfs).filter(Number.isFinite);
  const a = c2(r).ambientInBandDbfs ?? r.ambientInBandDbfs ?? (fromChecks.length ? fromChecks[fromChecks.length - 1] : null);
  assert.ok(Number.isFinite(a), `ambient in-band reported (${a})`);
  assert.ok(Math.abs(a - SUB_A_IN) <= 3, `sub-band ambient ${a} (assumed ${SUB_A_IN})`);
});

test('AD §72 (1): sub amp in standby until −45, wakes with m ≈ +15 → STOP (emergence sudden-onset, or watchdog (c)) — never confirmed', TODO_V180, async () => {
  const { r, checks } = await subLadder(subCh(coupling(+15, -45), { standby: { belowDbfs: -45 } }));
  console.log(`AD §72 (1) sub standby: ok ${r.ok} code ${r.code} verdict ${c2(r).verdict} at ${r.levelDbfs} (${r.message ?? ''}); presence ${c2(r).presenceAtDb}`);
  assert.notEqual(r.ok, true, 'never confirmed');
  // AD §72 (1) asks which rule stops it (report, not prescribe). v1.79: coherent onset/slope has no m precondition, so the
  // slope check may catch the wake first ('ladder-nonlinear' "+5.7 dB of gain gave 15.5 dB" on 2026-12-24); any stop is safe.
  assert.ok(['sudden-onset', 'watchdog-tripped', 'ladder-nonlinear'].includes(r.code), `stopped (${r.code}: ${r.message ?? ''})`);
  void checks;
});

test('AD §72 (2): sub early stop (m ≥ +30): the applied level overshoots the decision by ≤ 0.6·(D + 4/2 + 0.5) + 0.1 ≈ 1.6 dB (AD ≈ +1.5)', TODO_V180, async () => {
  const D = 0.011;                                     // sub delay 11 ms
  const bound = 0.6 * (D + 4 / 2 + 0.5) + 0.1;
  const { r, env, hold } = await subLadder(subCh(coupling(+25, -50)));   // m(−50) = +25 → m +30 at ≈ −45
  assert.equal(r.ok, true, `confirmed early (${r.code}: ${r.message ?? ''})`);
  const c = c2(r);
  assert.ok(c.early === true || c.confirmedDbfs < -21, `an early stop below the top (${c.confirmedDbfs})`);
  const decision = hold?.decisionDbfs ?? c.confirmedDbfs;
  const top = Math.max(...env);
  console.log(`AD §72 (2) sub early stop: confirmed ${c.confirmedDbfs}, held ${hold?.levelDbfs}, max applied ${top.toFixed(2)}, overshoot ${(top - decision).toFixed(2)} dB (bound ${bound.toFixed(2)})`);
  assert.ok(top - decision <= bound + 0.05, `overshoot ${(top - decision).toFixed(2)} dB > ${bound.toFixed(2)}`);
  if (hold?.levelDbfs !== undefined) assert.ok(hold.levelDbfs <= decision + 0.05, `held ${hold.levelDbfs} ≤ decision + 0.05`);
});

test('AD §72 (3): sub MUTED in the noisy room — Z of every check in the sub band stays below 16.5 (AD ≈ 10.5); never present', TODO_V180, async () => {
  const zs = [];
  let presentSeen = false;
  for (let k = 0; k < 6; k++) {                        // dead path ladders; each streaming check reports Z
    const { r, checks } = await subLadder(null, { speed: 10 });
    for (const x of checks) { const z = zOf(x); if (Number.isFinite(z)) zs.push(z); if (x.present === true || x.presence === 'present') presentSeen = true; }
    assert.notEqual(r.ok, true);
  }
  assert.ok(zs.length >= 100, `Z values reported by the streaming checks (${zs.length}; HOOK: onRamp x.zDb)`);
  zs.sort((x, y) => x - y);
  const p50 = zs[Math.floor(zs.length / 2)], p99 = zs[Math.floor(0.99 * (zs.length - 1))], max = zs[zs.length - 1];
  console.log(`AD §72 (3) muted sub Z: n ${zs.length} median ${p50.toFixed(2)} p99 ${p99.toFixed(2)} max ${max.toFixed(2)} (threshold 16.5, AD ≈ 10.5)`);
  assert.ok(max < 16.5, `max Z ${max.toFixed(2)} < 16.5`);
  assert.equal(presentSeen, false, 'the muted sub is never `present`');
});

test('AD §72 (4): sub dead path → ladder-no-signal at the −35 window end (≤ −35 + 0.7) with the 4 s window, never earlier', TODO_V180, async () => {
  const { r, checks } = await subLadder(null);
  assert.equal(r.code, 'ladder-no-signal', `${r.code}: ${r.message ?? ''}`);
  const top = Math.max(...checks.map((x) => x.levelDbfs).filter(Number.isFinite));
  assert.ok(top <= -35 + 0.7 && top >= -36, `max streaming level ${top}`);
});
