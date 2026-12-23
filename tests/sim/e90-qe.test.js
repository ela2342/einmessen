// QE E-90 / v1.48 (D-056 cap −20, AE owner-rig rulings): tops protection HP 100 Hz (v1.50) confirmed → stimulus HP, never full
// band; an unconfirmed protection → refused; 'chain-gain-changed' against the stored owner-rig reference. Sim only.
// Todo until worker-engine lands the rules; the stimulus-HP oracle is engine-independent (spectrum of the played buffer).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { runLevelLadder } from '../../src/engine/ladder.js';
import { createEngineClient } from '../../src/engine/client.js';
import { buildPlan } from '../../src/engine/index.js';
import { ownerRigTopology } from '../lib/topology.js';
import { rspectrum } from '../lib/signal.js';

const TODO = 'E-90 / v1.48 owner-rig rulings pending (worker-engine); flip to false when they land';
const FS = 48000;

// band power (dB) of a buffer between f1 and f2
function bandDb(x, f1, f2) {
  const n = Math.min(x.length, 1 << 17), S = rspectrum(x.subarray(0, n), n);
  let p = 0, k1 = Math.ceil(f1 * n / FS), k2 = Math.floor(f2 * n / FS);
  for (let k = k1; k <= k2; k++) p += S.re[k] ** 2 + S.im[k] ** 2;
  return 10 * Math.log10(p / Math.max(1, k2 - k1 + 1));
}

async function ownerLadder({ topsConfirmed = true, outs = [0, 1, 2] } = {}) {
  const a = createSimAdapter({ room: 'default', speed: 20 });
  await a.open();
  const programs = [];
  try { a.governor.arm(a.deviceKey(), { topology: ownerRigTopology({ topsConfirmed }) }); }
  catch (e) { await a.close(); return { r: { ok: false, code: e.code ?? e.name, message: e.message, atArm: true }, programs }; }   // v1.49: arming refused
  const orig = a.play.bind(a);
  a.play = (p, o) => { const pb = orig(p, o); programs.push(a.outputTap); return pb; };   // outputTap = the checked program
  const kinds = { 0: 'main', 1: 'main', 2: 'sub' };
  // the UI derives the stimulus HP from the topology (≥ the confirmed protectionHpHz); the plan carries it per channel
  const hp = { 0: 100, 1: 100, 2: null };   // AE v1.50: tops protectionHpHz 100 Hz (= XO/2)
  const plan = buildPlan({ channels: outs.map((o) => ({ out: o, role: `o${o}`, kind: kinds[o], ...(hp[o] ? { stimulusHpHz: hp[o] } : {}) })) });
  let r;
  try { r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels }); }
  catch (e) { r = { ok: false, code: e.code ?? e.name, message: e.message, thrown: true }; }
  await a.close();
  return { r, programs };
}

test('E-03b/v1.48 (holds today): every ladder program on the tops (outs 1/2) carries the confirmed 100 Hz stimulus HP: 25–50 Hz ≥ 24 dB down vs 200–2000 Hz', async () => {
  const { r, programs } = await ownerLadder({ outs: [0, 1] });
  assert.equal(r.ok, true, `ladder: ${r.code} ${r.message}`);
  let seen = 0;
  for (const p of programs) for (const out of [0, 1]) {
    const b = p?.buffers?.get(out);
    if (!b) continue;
    seen++;
    const lo = bandDb(b, 25, 50), mid = bandDb(b, 200, 2000);
    // AE v1.50: LR4 at 100 Hz is −24.6 dB at 50 Hz. Per-bin pink power is HIGHER at low f (≈ +10 dB/decade towards 25–50 Hz
    // vs the 200–2000 Hz band), so "≥ 24 dB down" against the unfiltered pink slope is the conservative reading:
    // lo − mid ≤ −24 + the pink tilt between the band centres (≈ 10·log10(632/35) ≈ +12.6 dB) → lo − mid ≤ −11.4
    const tilt = 10 * Math.log10(Math.sqrt(200 * 2000) / Math.sqrt(25 * 50));
    assert.ok(lo - mid <= -24 + tilt, `out ${out + 1}: 25–50 Hz is ${(lo - mid).toFixed(1)} dB vs 200–2000 Hz per bin (needs ≤ ${(-24 + tilt).toFixed(1)}: 100 Hz LR4 stimulus HP?)`);
  }
  assert.ok(seen >= 2, `checked ${seen} tops programs`);
});

// today's guard (fail-safe, already real): a tops plan WITHOUT the stimulus HP is refused before any sound
test('E-03b (holds today): a tops program without its 100 Hz stimulus HP → stimulus-hp-required, nothing played', async () => {
  const a = createSimAdapter({ room: 'default', speed: 20 });
  await a.open(); a.governor.arm(a.deviceKey(), { topology: ownerRigTopology() });
  const plan = buildPlan({ channels: [{ out: 0, role: 'o0', kind: 'main' }] });   // no stimulusHpHz
  let code = 'ok';
  try { const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels }); code = r.ok ? 'ok' : r.code; }
  catch (e) { code = e.code ?? e.name; }
  assert.equal(code, 'stimulus-hp-required');
  assert.equal(a.isPlaying, false);
  await a.close();
});

test('v1.48: tops with protectionHpHz 100 but NOT confirmed → no sound on the tops (refused before any program)', { todo: TODO }, async () => {
  const { r, programs } = await ownerLadder({ topsConfirmed: false, outs: [0] });
  assert.notEqual(r.ok, true);
  assert.equal(r.code, 'protection-unconfirmed', `code ${r.code}`);   // engine-spec v1.49: any way, value set but unconfirmed → arming refused
  assert.equal(programs.filter((p) => p?.buffers?.has(0)).length, 0, 'nothing played on out 1');
});

test('v1.48: chain-gain-changed — chain gain +6 dB vs the stored owner-rig reference → stop at the first evaluable check', { todo: TODO }, () => {
  // Needs the engine's stored owner-rig acoustic reference (mic level per dB of output) and its API; the QE case:
  // reference from a default-room ladder, then the same rig with channel gain ×2 (+6 dB) → 'chain-gain-changed' before
  // the ramp goes past the first evaluable level, nothing louder afterwards.
  assert.fail('API pending (worker-engine)');
});
