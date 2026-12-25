// BUG-121 (engine-spec v1.125, AE; worker-live's neutral-fixture loopback: the black-box Sub stopped at −50 with
// "C(40–120 Hz) − C(1–4 kHz) = -Infinity dB"): in a normal noisy room (pink noise: most of it in the bass) a real sub's
// 40–120 Hz band is still undetected while its faint 1–4 kHz leakage already correlates. An undetected band now counts at
// its detection limit (an upper bound), so the identity is judged on the bound of D: a wrong speaker is still stopped, a
// real sub goes on until it can be judged. Acceptance in the sim's 'living-room-noisy' room (no loopback, no device).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan, SafetyGovernor, STRICT_POLICY, SIM_ROOMS } from '../../../src/engine/index.js';
import { blackBoxTopology } from '../../../src/contracts/session.js';
import { armQe } from '../../lib/topology.js';
import { bandPresence, identityBounds } from '../../../src/engine/presence.js';

const client = createEngineClient({ mode: 'inline' });
const NOISY = SIM_ROOMS['living-room-noisy'];
const PLAN = [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }, { out: 2, kind: 'sub' }];
const withRoom = (patch) => ({ ...NOISY, channels: { ...NOISY.channels, ...patch } });
async function ladder(room, arm, channels = PLAN) {
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null });
  const a = createSimAdapter({ room, speed: 50, governor });
  await a.open(); arm(governor, a.deviceKey());
  // a sub-only plan has no timing reference: plan with a main, ladder only the outputs asked for
  const plan = buildPlan({ channels: channels.some((c) => c.kind === 'main') ? channels : [{ out: 0, kind: 'main' }, ...channels] });
  const outs = new Set(channels.map((c) => c.out));
  try { return await runLevelLadder({ adapter: a, client, channels: plan.channels.filter((c) => outs.has(c.out)), levelDbfsRms: -35 }); }
  finally { await a.close(); }
}
const blackBox = (g, key) => g.arm(key, { topology: blackBoxTopology([0, 1, 2]) });
const tweeter = [{ type: 'hp', fHz: 1500 }, { type: 'hp', fHz: 1500 }];

test('v1.125 identityBounds: an absent band counts at its detection limit (never ±∞ as a value)', () => {
  const p = (present, levelDbfs, limDbfs) => ({ present, levelDbfs, limDbfs, peakDb: present ? 20 : 5 });
  assert.deepEqual(identityBounds({ low: p(true, -60, -90), high: p(true, -75, -95) }), { lo: 15, hi: 15 });
  assert.deepEqual(identityBounds({ low: p(false, -100, -62), high: p(true, -80, -95) }), { lo: -Infinity, hi: 18 }, 'LF absent: D ≤ lim − C_high');
  assert.deepEqual(identityBounds({ low: p(true, -60, -90), high: p(false, -110, -85) }), { lo: 25, hi: Infinity }, 'HF absent: D ≥ C_low − lim');
  assert.equal(identityBounds({ low: p(false, -100, -60), high: p(false, -100, -80) }), null);
  // the detection limit is the level a Z = 15 dB peak would have: on pure noise it sits above the (noise) peak's level
  const fs = 48000, n = 2 * fs; let s = 9; const rnd = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 - 0.5; };
  const ref = Float64Array.from({ length: 3 * fs + n }, rnd), y = Float32Array.from({ length: n }, () => 0.01 * rnd());
  const r = bandPresence(y, 0, (k) => ref[k + 2 * fs] ?? 0, fs, { low: [40, 120] }).low;
  assert.equal(r.present, false); assert.ok(Number.isFinite(r.limDbfs) && r.limDbfs > r.levelDbfs, JSON.stringify(r));
});

test('v1.125 (black-box, living-room-noisy): two full-range outputs and a sub all confirm', async () => {
  const lad = await ladder(NOISY, blackBox);
  assert.equal(lad.ok, true, `${lad.code} ${lad.message}`);
  for (const o of [0, 1, 2]) assert.ok(Number.isFinite(lad.channels[o].confirmedDbfs), `out ${o}: ${JSON.stringify(lad.channels[o])}`);
});

test('v1.125 (black-box, living-room-noisy): a real sub alone confirms (was: unexpected-speaker at −50 with "-Infinity dB"); its identity passes before the −40 deadline', async () => {
  const lad = await ladder(NOISY, blackBox, [{ out: 2, kind: 'sub' }]);
  assert.equal(lad.ok, true, `${lad.code} ${lad.message}`);
  const at = lad.channels[2].identityPassedAtDbfs;
  assert.ok(Number.isFinite(at) && at < -40, `identity passed at ${at} dBFS (the AD's margin to the −40 deadline)`);
  console.log(`# sub identity passed at ${at.toFixed(1)} dBFS (living-room-noisy, black-box)`);
});

// AD (engine-bb): SB-1 keeps a deadline — in a rumbling room (+10 dB of room noise over living-room-noisy) the bound can leave a
// tweeter on a black-box sub output "undecided"; 1–4 kHz present but no proven sub identity by −40 → 'sub-unverified'
test('AD SB-1 deadline (black-box, living-room-noisy + 10 dB rumble): a tweeter on the sub output stops by −40', async () => {
  const rumble = { ...NOISY, noise: { ...NOISY.noise, rmsDbfs: NOISY.noise.rmsDbfs + 10 } };
  const r = await ladder({ ...rumble, channels: { ...rumble.channels, 2: { ...NOISY.channels[0], filters: tweeter } } }, blackBox, [{ out: 2, kind: 'sub' }]);
  // AD follow-up: this room leaves the bound undecided, so it is the DEADLINE that stops it (not the bound)
  assert.equal(r.code, 'sub-unverified', `${r.code} ${r.message}`);
  assert.ok(r.levelDbfs <= -40 + 0.5, `stopped at ${r.levelDbfs}`);
});

test('v1.125 (black-box, living-room-noisy): a main on the sub output still stops unexpected-speaker at once; no "Infinity" in any text', async () => {
  const r = await ladder(withRoom({ 2: { ...NOISY.channels[0] } }), blackBox, [{ out: 2, kind: 'sub' }]);
  assert.equal(r.code, 'unexpected-speaker', `${r.code} ${r.message}`);
  assert.ok(r.levelDbfs <= -45, `stopped at ${r.levelDbfs}`);
  assert.doesNotMatch(String(r.message), /Infinity/);
  // v1.130 acceptance: a tweeter on the (black-box) sub output stops before −40 — its C(HF) rises with the output while the
  // sub band's limit stays at the room's bass noise
  const tw = await ladder(withRoom({ 2: { ...NOISY.channels[0], filters: tweeter } }), blackBox, [{ out: 2, kind: 'sub' }]);
  assert.equal(tw.code, 'unexpected-speaker', `${tw.code} ${tw.message}`);
  assert.ok(tw.levelDbfs < -40, `stopped at ${tw.levelDbfs}`);
});

// ⚑ AE question (reported): in this room (speaker → mic −46 dB) a bare tweeter never reaches Z_H ≥ 30 with M provably
// absent, so it stops 'hf-only-unverified' at the −40 deadline — as before this change — not 'hf-only-output'. A stop
// below −40 either way; pinned here so a change shows.
test('v1.125 (black-box, living-room-noisy): a bare tweeter stops by −40 (hf-only-unverified here), never plays higher', async () => {
  const r = await ladder(withRoom({ 0: { ...NOISY.channels[0], filters: tweeter } }), blackBox, [{ out: 0, kind: 'main' }]);
  assert.ok(['hf-only-output', 'hf-only-unverified'].includes(r.code), `${r.code} ${r.message}`);
  assert.ok(r.levelDbfs <= -39.5, `stopped at ${r.levelDbfs}`);
});

// ⚑ AE question (reported): a DESCRIBED sub gets a sub-band stimulus (≤ 120 Hz), so a main or a tweeter wired to it shows
// nothing at 1–4 kHz and can't be told apart by identity; in this room they end 'ladder-no-signal' at −35 (unchanged by
// this change) — a stop at the black-box-free cap, not 'unexpected-speaker'.
test('v1.125 (described 2.1, living-room-noisy): the sub confirms; a main or a tweeter on the sub output stops by −35', async () => {
  const ok = await ladder(NOISY, armQe, [{ out: 2, kind: 'sub' }]);
  assert.equal(ok.ok, true, `${ok.code} ${ok.message}`);
  for (const ch of [{ ...NOISY.channels[0] }, { ...NOISY.channels[0], filters: tweeter }]) {
    const r = await ladder(withRoom({ 2: ch }), armQe, [{ out: 2, kind: 'sub' }]);
    assert.ok(['unexpected-speaker', 'ladder-no-signal'].includes(r.code), `${r.code} ${r.message}`);
    assert.ok(r.levelDbfs <= -35 + 1e-9, `stopped at ${r.levelDbfs}`);
  }
});
