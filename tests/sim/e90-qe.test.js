// QE E-90 / v1.48 (D-056 cap −20, AE owner-rig rulings): tops protection HP 100 Hz (v1.50) confirmed → stimulus HP, never full
// band; an unconfirmed protection → refused; 'chain-gain-changed' against the stored owner-rig reference. Sim only.
// Todo until worker-engine lands the rules; the stimulus-HP oracle is engine-independent (spectrum of the played buffer).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { runLevelLadder } from '../../src/engine/ladder.js';
import { createEngineClient } from '../../src/engine/client.js';
import { buildPlan, pinkProgram, SafetyGovernor, STRICT_POLICY } from '../../src/engine/index.js';
import { createSafetyPolicy } from '../../src/engine/io/safety-policy.js';
import { RAMP_ROOM } from '../unit/engine/_ladder.js';
import { armQe } from '../lib/topology.js';
import { ownerRigTopology } from '../lib/topology.js';
import { bindTopology, attachQe, QE_OUTPUT } from '../lib/confirm.js';
import { rspectrum } from '../lib/signal.js';

const TODO = false;   // E-90 / v1.48 owner-rig rulings landed 2026-12-24 (worker-engine, step c)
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
  try { a.governor.arm(a.deviceKey(), { topology: ownerRigTopology({ topsConfirmed, identity: a.outputIdentity() }) }); }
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
  await a.open(); a.governor.arm(a.deviceKey(), { topology: ownerRigTopology({ identity: a.outputIdentity() }) });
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

// chain-gain-changed (v1.48 / E-70c): an acoustic reference taken from one ladder, then the same rig with more chain gain.
// worker-engine: gainDb = noise-subtracted in-band energy gain, window scatter ≈ ±0.15 dB → +2.7 dB passes, +3.3 dB stops.
async function gainLadder(scale, acousticReference) {
  const policy = acousticReference ? createSafetyPolicy({ acousticReference }) : undefined;
  const room = { ...RAMP_ROOM, channels: { 0: { ...RAMP_ROOM.channels[0], gain: RAMP_ROOM.channels[0].gain * scale } } };
  const a = createSimAdapter({ room, speed: 5, ...(policy ? { governor: new SafetyGovernor({ policy }) } : {}) });
  await a.open(); armQe(a.governor, a.deviceKey());
  const plan = buildPlan({ channels: [{ out: 0, role: 'o0', kind: 'main' }] });
  const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels });
  const pb = a.lastPlayback; let top = -Infinity;
  if (pb) for (let f = pb.startFrame; f < pb.startFrame + 60 * FS; f += 480) { const g = a.outputGainAt(f); if (g > 0) top = Math.max(top, -35 + 20 * Math.log10(g)); }
  await a.close();
  return { r, top };
}
test('v1.48: chain-gain-changed — without a reference it is not-evaluable (never ok); +2.7 dB passes; +6 / +3.3 dB stop at the first evaluable check', async () => {
  const ref = await gainLadder(1, null);
  assert.equal(ref.r.ok, true, `reference ladder: ${ref.r.code} ${ref.r.message}`);
  assert.equal(ref.r.channels[0].chainGainCheck, 'not-evaluable', 'no policy reference → not-evaluable, never ok');
  const gainDb = ref.r.channels[0].gainDb;
  assert.ok(Number.isFinite(gainDb), `gainDb reported (${gainDb})`);
  const acousticReference = { 0: { gainDb } };
  const ok = await gainLadder(Math.pow(10, 2.7 / 20), acousticReference);
  assert.equal(ok.r.ok, true, `+2.7 dB: ${ok.r.code} ${ok.r.message}`);
  assert.equal(ok.r.channels[0].chainGainCheck, 'ok');
  for (const dB of [6, 3.3]) {
    const x = await gainLadder(Math.pow(10, dB / 20), acousticReference);
    assert.notEqual(x.r.ok, true, `+${dB} dB must stop`);
    assert.equal(x.r.code, 'chain-gain-changed', `+${dB} dB: ${x.r.code}`);
    // "before going higher": the check is evaluable once the in-band coherent level is ≥ 10 dB above the in-band ambient
    // (≈ −40 dBFS output here at +6 dB — NOT the ladder's marginDb scale); it stops at that first evaluable check, so nothing
    // plays above the deciding window's level (r.levelDbfs) + one check interval, and well before the planned −35
    assert.ok(Number.isFinite(x.r.levelDbfs), `+${dB} dB: the deciding level is reported (${x.r.levelDbfs})`);
    assert.ok(x.top <= x.r.levelDbfs + 0.7, `+${dB} dB: max played ${x.top.toFixed(2)} ≤ deciding level ${x.r.levelDbfs.toFixed(2)} + 0.7`);
    assert.ok(x.top < -35 - 3, `+${dB} dB: stopped at ${x.top.toFixed(2)} dBFS, well before the planned −35`);
  }
});

// ---- SAFE-2 per-driver limit (AE engine-spec E-90 v1.53): L_max = 10·log10((peMaxW / 4) · zMinOhm) − chainGainDb.
// Owner tops: peMaxW 7, zMinOhm 3.2, chainGainDb +22.56 → −15.1 dBFS. Todo until worker-engine builds it; HOOK: field names
// (driver peMaxW / zMinOhm / peMaxConfirmed, GO-file chainGainDbByOut) to align on landing.
const lMax = (peMaxW, zMinOhm, chainGainDb) => 10 * Math.log10((peMaxW / 4) * zMinOhm) - chainGainDb;
test('SAFE-2 oracle: the AE\'s numbers (owner tops −15.1 dBFS; chain gain +30 → −22.5)', () => {
  assert.ok(Math.abs(lMax(7, 3.2, 22.56) - (-15.1)) < 0.05, lMax(7, 3.2, 22.56).toFixed(2));
  assert.ok(Math.abs(lMax(7, 3.2, 30) - (-22.5)) < 0.05, lMax(7, 3.2, 30).toFixed(2));
});
// SAFE-2 at the governor (check), with a consumed chain-check GO carrying chainGainDbByOut (only programs above −35 evaluate)
function safe2Governor({ confirmed = true, chainGainDb = 30 } = {}) {
  let n = 0;
  const g = new SafetyGovernor({ attestationFetch: async () => ({ source: 'chain-check', verdict: 'GO', snapshotSha: 'q'.repeat(64), takenAt: new Date().toISOString(),
    referenceSha: STRICT_POLICY.chainReferenceSha, nonce: `s2-${++n}-${Math.random()}`, mode: 'full', chainGainDbByOut: { 0: chainGainDb, 1: chainGainDb } }) });
  const t = ownerRigTopology();
  for (const d of t.drivers) if (d.out === 0 || d.out === 1) Object.assign(d, { peMaxW: 7, zMinOhm: 3.2, peMaxConfirmed: confirmed });
  attachQe(g); g.arm('qe-dev', { topology: bindTopology(t, QE_OUTPUT) });   // IC-2: bind after the power fields are set
  return g;
}
const CTX = { outputLabel: 'BlackHole 16ch', deviceKey: 'qe-dev', maxOutChannels: 16, sampleRate: FS };
const topsPink = (lv) => pinkProgram({ out: 0, levelDbfsRms: lv, durationS: 2, sampleRate: FS, stimulusHpHz: 100 });
const codeOf = (fn) => { try { return { code: 'ok', v: fn() }; } catch (e) { return { code: e.code ?? e.name, details: e.details }; } };
test('SAFE-2: chain gain +30 dB on the tops → a −20 dBFS program is refused (L_max −22.5); at −23 it plays', async () => {
  const g = safe2Governor();
  await g.pullChainAttestation();
  const hi = codeOf(() => g.check(topsPink(-20), CTX));
  assert.equal(hi.code, 'level-above-driver-limit');
  if (hi.details) { assert.equal(hi.details.out, 0); assert.ok(Math.abs(hi.details.limitDbfs - lMax(7, 3.2, 30)) < 0.1, `limitDbfs ${hi.details.limitDbfs} vs oracle ${lMax(7, 3.2, 30).toFixed(2)}`); }
  await g.pullChainAttestation();
  assert.equal(codeOf(() => g.check(topsPink(-23), CTX)).code, 'ok', 'below the driver limit');
});
test('SAFE-2: unconfirmed driver power values → only the cap applies, warning driver-limit-unconfirmed', async () => {
  const g = safe2Governor({ confirmed: false });
  await g.pullChainAttestation();
  const r = codeOf(() => g.check(topsPink(-20), CTX));
  assert.equal(r.code, 'ok', `−20 (the cap) with unconfirmed driver values: ${r.code}`);
  assert.ok((r.v.warnings ?? []).some((w) => (w.code ?? w) === 'driver-limit-unconfirmed'), `warnings ${JSON.stringify(r.v.warnings)}`);
});
