// QE E-70c (engine-spec v1.43, AE 2026-12-23): ladder outcomes from the first live run's findings (F1 E-70b in a noisy
// room, F2 a chain only +8 dB above the room at −35, F3 a sudden +20 dB onset at −43). Sim only, no device, nothing
// under local/. Todo until E-70c is implemented; then flip TODO and align the hook names marked HOOK below.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { runLevelLadder } from '../../src/engine/ladder.js';
import { createEngineClient } from '../../src/engine/client.js';
import { buildPlan } from '../../src/engine/index.js';
import { armQe } from '../lib/topology.js';

const TODO = false;   // E-70c landed 2026-12-23 (worker-engine, v1.43–1.45)
const FS = 48000;
const NO_SIGNAL_DBFS = -35, NO_SIGNAL_TOL_DB = 0.7;     // E-70e (2) (v1.74, D-060): no-signal at −35 (was −40, E-70b); same +0.7 bound

async function ladder(room, { outs = [0], speed = 5, kinds = {} } = {}) {
  const a = createSimAdapter({ room, speed });
  await a.open(); armQe(a.governor, a.deviceKey());
  let top = -Infinity;
  const orig = a.play.bind(a);
  a.play = (p, o) => { const pb = orig(p, o); return pb; };
  const plan = buildPlan({ channels: outs.map((o) => ({ out: o, role: `o${o}`, kind: kinds[o] ?? 'main' })) });
  const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels });
  // highest applied level on out 0 over the last chain (envelope hook; the ladder is one program per channel)
  const pb = a.lastPlayback;
  if (pb) for (let f = pb.startFrame; f < pb.startFrame + 60 * FS; f += 480) { const g = a.outputGainAt(f); if (g > 0) top = Math.max(top, -35 + 20 * Math.log10(g)); }   // the ladder program's target is −35
  await a.close();
  return { r, top };
}
// E-70c v1.45 (AE): r.code = the first stopping reason ('chain-too-quiet' | 'ladder-no-signal' | 'sudden-onset' |
// 'unexpected-speaker' | 'noisy-room' | 'watchdog-tripped', null if ok); r.warnings[] ⊂ {'noisy-room', 'silent-at-start'}
// (non-stopping); r.channels[out] = { verdict, marginDb, cInDb, cOutDb, slopeCheck: 'energy'|'correlation'|'holding', confirmed }
const warnings = (r) => r.warnings ?? [];
const chan = (r, out = 0) => r.channels?.[out];

// rooms ------------------------------------------------------------------------------------------------------------------
const NOISE = { rmsDbfs: -80, color: 'pink', seed: 3 };
const DEAD = { driftPpm: 8, noise: NOISE, channels: {} };
// QUIET: the chain's gain set so the broadband mic level at −35 dBFS is ≈ ambient + 8 dB (live F2: −69.2 vs −77).
// Calibrated QE 2026-12-23 on this room: gain −32 dB → mic −67.6 vs ambient −80.6 (+13 dB broadband) at −35. The spec's
// margin is IN BAND (Hann-windowed since worker-engine's fix): −37 dB reads +10.1 dB in band (passes), −40 dB reads +7.2 dB
// in band → chain-too-quiet. −40 dB is the "+8 dB" live F2 case on the spec's in-band scale.
const QUIET = { driftPpm: 8, noise: NOISE, channels: { 0: { delayMs: 10, gain: Math.pow(10, -40 / 20), filters: [{ type: 'hp', fHz: 60 }] } } };
// ONSET (expander / auto-on, live F3): near-silent below −45 dBFS digital (base gain −25 dB ≈ the room), then +20 dB
// within 1 dB of drive. Built from the sim's slope hook cfg.expander = { aboveDbfs, dbPerDb } (sim.js pathGainAt:
// dbPerDb dB of path gain per dB of drive above the threshold): 21 dB/dB → +20 dB at −44.
const ONSET = { driftPpm: 8, noise: NOISE, expander: { aboveDbfs: -45, dbPerDb: 21 },
  channels: { 0: { delayMs: 10, gain: Math.pow(10, -25 / 20), filters: [{ type: 'hp', fHz: 60 }] } } };
// PIANO: non-stationary loud uncorrelated noise (music-like, speech-modulated), about −55 dBFS at the mic (live F1).
// HOOK: needs a sim noise kind (e.g. noise: { kind: 'modulated', rmsDbfs: -55, modHz: 3, depthDb: 15, seed }), requested
// from worker-engine 2026-12-23. Until it exists the sim IGNORES `kind` and plays stationary pink at rmsDbfs, so (4)/(5)
// don't yet reproduce the live F1 case (which ran to −35).
const PIANO_NOISE = { kind: 'modulated', rmsDbfs: -55, color: 'pink', modHz: 3, depthDb: 15, seed: 7 };
const PIANO_DEAD = { driftPpm: 8, noise: PIANO_NOISE, channels: {} };
const PIANO_OK = { driftPpm: 8, noise: PIANO_NOISE, channels: { 0: { delayMs: 10, gain: 1, filters: [{ type: 'hp', fHz: 60 }] } } };

// tests ------------------------------------------------------------------------------------------------------------------
// E-70e v1.78 (AE): confirmation is Z-based, the margin m is no gate. A present, identity-checked chain with a passed slope
// verdict and Z ≥ Z_confirm is CONFIRMED even at m ≈ +8, with a 'low-margin' WARNING (m < +20) and a block recommendation.
test('E-70e v1.78 (1): a quiet chain (m ≈ +8 at −35) but clearly present → CONFIRMED with a low-margin warning', { todo: TODO }, async () => {
  const { r } = await ladder(QUIET);
  assert.equal(r.ok, true, `confirmed (${r.code}: ${r.message ?? ''})`);
  assert.equal(chan(r)?.confirmed, true);
  assert.ok(Number.isFinite(chan(r)?.marginDb) && chan(r).marginDb < 20, `marginDb ${chan(r)?.marginDb}`);
  const lm = chan(r)?.lowMargin;
  assert.equal(lm?.severity, 'warning', `lowMargin ${JSON.stringify(lm)}`);
  assert.ok(Number.isInteger(lm?.blocks) && typeof lm?.blocksCapped === 'boolean', `blocks / blocksCapped (${JSON.stringify(lm)})`);
  assert.ok(warnings(r).includes('low-margin'), `warnings ${warnings(r)}`);
  assert.ok(chan(r)?.zDb >= (chan(r)?.zThresholds?.confirm ?? 25), `Z ${chan(r)?.zDb} ≥ Z_confirm`);
});
// …and a chain that fails Z (path gain ≈ −60 dB in this room: Z ≈ 24 at −35) is chain-too-quiet with the failed condition named
test('E-70e v1.78 (1b): a chain too quiet for Z_confirm → chain-too-quiet, confirmGate names the failed condition', { todo: TODO }, async () => {
  const { r } = await ladder({ ...QUIET, channels: { 0: { ...QUIET.channels[0], gain: Math.pow(10, -60 / 20) } } });
  assert.notEqual(r.ok, true);
  assert.equal(r.code, 'chain-too-quiet', `${r.code}: ${r.message ?? ''}`);
  assert.equal(chan(r)?.confirmed, false);
  assert.ok(typeof chan(r)?.confirmGate === 'string' && chan(r).confirmGate.length > 0, `confirmGate ${chan(r)?.confirmGate}`);
  assert.ok(!r.handle, 'no handle');
});

test('E-70e (2): a dead path → ladder-no-signal at −35 (≤ −35 + 0.7 dB)', async () => {   // E-70e supersedes E-70b's −40
  const { r, top } = await ladder(DEAD);
  assert.equal(r.code, 'ladder-no-signal');
  assert.ok(top <= NO_SIGNAL_DBFS + NO_SIGNAL_TOL_DB, `played up to ${top.toFixed(2)} dBFS`);
});

test('E-70c (3): expander / auto-on (silent until −45, then +20 dB) → sudden-onset as the stopping code, nothing louder', { todo: TODO }, async () => {
  const { r, top } = await ladder(ONSET);
  assert.notEqual(r.ok, true);
  // BUG-061: since worker-engine's sim-only mic flush on stop (2026-12-24) the onset check always classifies before the
  // watchdog's stop wins the race, so the code the owner sees must be 'sudden-onset' (was a stopgap accepting both).
  assert.equal(r.code, 'sudden-onset', `code ${r.code}`);
  assert.ok(!warnings(r).includes('sudden-onset'), 'not a warning');
  assert.ok(top <= -45 + 1.5, `stopped near the onset (${top.toFixed(2)} dBFS)`);   // ≤ one check interval + window after it
});

test('E-70c (4): "piano" (non-stationary loud noise) + a dead speaker path → NO false pass (no correlation peak), noisy-room', { todo: TODO }, async () => {
  const { r, top } = await ladder(PIANO_DEAD);
  assert.notEqual(r.ok, true, 'never confirmed by noise alone');
  // v1.45: 'noisy-room' is itself a stopping code (the slope can't be evaluated) — as safe as 'ladder-no-signal' here
  assert.ok(['ladder-no-signal', 'noisy-room'].includes(r.code), `code ${r.code}`);
  assert.ok(top <= NO_SIGNAL_DBFS + NO_SIGNAL_TOL_DB, `no false pass up the ramp (${top.toFixed(2)} dBFS)`);   // the live F1 case reached −35
  assert.ok(warnings(r).includes('noisy-room'), `warnings ${warnings(r)}`);   // warnings ⊂ {'noisy-room','silent-at-start'}
});

// (5) failed deterministically until worker-engine's Hann-windowed in-band estimate (2026-12-23); real since then.
test('E-70c (5): a normal chain with the "piano" → passes via correlation, noisy-room warning, slope check on the correlation amplitude', async () => {
  const { r } = await ladder(PIANO_OK);
  assert.equal(r.ok, true, `ladder: ${r.code} ${r.message}`);
  assert.equal(r.code, null);
  assert.ok(warnings(r).includes('noisy-room'), `warnings ${warnings(r)}`);
  // AD EC-2: under noisy-room the slope check runs on the correlation-peak amplitude ('holding' only without a valid peak)
  // E-70e (v1.74): onset/slope are coherent-only; slopeCheck ∈ {'coherent', 'no-verdict', 'holding'} (was 'correlation', E-70c EC-2)
  assert.equal(chan(r)?.slopeCheck, 'coherent', `slopeCheck ${chan(r)?.slopeCheck}`);
  assert.equal(chan(r)?.confirmed, true);
});

// (6) AD case: a main/tweeter on the sub output — the planned sub channel (kind 'sub', out 2) reproduces full-range/HF
// sound (its path has a highpass, no lowpass) → 'unexpected-speaker' no later than −40 + 0.7 dB, never ramped to −35.
// (a plan needs a main channel as the timing reference, so out 0 is a normal main; the ladder reaches out 2 second)
const WRONG_ON_SUB = { driftPpm: 8, noise: NOISE, channels: { 0: { delayMs: 10, gain: 1, filters: [{ type: 'hp', fHz: 60 }] },
                                                            2: { delayMs: 11.5, gain: 1, filters: [{ type: 'hp', fHz: 200 }] } } };
test('E-70c (6): a main/tweeter on the sub output → unexpected-speaker at ≤ −40 + 0.7 dB', { todo: TODO }, async () => {
  const { r, top } = await ladder(WRONG_ON_SUB, { outs: [0, 2], kinds: { 0: 'main', 2: 'sub' } });   // top = out 2's program (the last)
  assert.notEqual(r.ok, true);
  assert.equal(r.code, 'unexpected-speaker');
  assert.ok(top <= NO_SIGNAL_DBFS + NO_SIGNAL_TOL_DB, `played up to ${top.toFixed(2)} dBFS on the sub output`);
  assert.equal(chan(r, 2)?.confirmed, false);
});

// ---- engine-spec E-70c v1.51 (AE 2026-12-23): noisy-room spread = p90 − p10 of 0.1 s windows; identity sub D ≥ +10,
// mains D ≤ +15; correlation lag up to 1.5 s. Real once worker-engine lands the v1.51 adjustments (see TODO51).
const TODO51 = false;   // E-70c v1.51 landed 2026-12-23 (worker-engine)
const MAIN = { delayMs: 10, gain: 1, filters: [{ type: 'hp', fHz: 60 }] };
const SUB_PATH = [{ type: 'lp', fHz: 120 }, { type: 'lp', fHz: 120 }, { type: 'hp', fHz: 25 }];

test('E-70c v1.51 (a): stationary red noise (rumble) → NO noisy-room warning, ladder confirms', { todo: TODO51 }, async () => {
  const { r } = await ladder({ driftPpm: 8, noise: { rmsDbfs: -55, color: 'red', seed: 5 }, channels: { 0: MAIN } });
  assert.equal(r.ok, true, `ladder: ${r.code} ${r.message}`);
  assert.ok(!warnings(r).includes('noisy-room'), `warnings ${warnings(r)}`);
});

test('E-70c v1.51 (b): 3 Hz-modulated noise → noisy-room warning', async () => {
  const { r } = await ladder({ driftPpm: 8, noise: { kind: 'modulated', rmsDbfs: -60, color: 'pink', modHz: 3, depthDb: 15, seed: 8 }, channels: { 0: MAIN } });
  assert.ok(warnings(r).includes('noisy-room') || r.code === 'noisy-room', `code ${r.code}, warnings ${warnings(r)}`);
});

test('E-70c v1.51 (c): a flat full-range main with +8 dB room gain below 120 Hz → no unexpected-speaker', async () => {
  const roomGain = { ...MAIN, filters: [...MAIN.filters, { type: 'peak', fHz: 60, q: 0.5, gainDb: 8 }] };   // ≈ +8 dB broad bass lift
  const { r } = await ladder({ driftPpm: 8, noise: NOISE, channels: { 0: roomGain } });
  assert.notEqual(r.code, 'unexpected-speaker');
  assert.equal(r.ok, true, `ladder: ${r.code} ${r.message}`);
});

test('E-70c v1.51 (d): a sub on a main output → unexpected-speaker', { todo: TODO51 }, async () => {
  const { r, top } = await ladder({ driftPpm: 8, noise: NOISE, channels: { 0: { delayMs: 10, gain: 2, filters: SUB_PATH } } });
  assert.equal(r.code, 'unexpected-speaker', `code ${r.code}`);
  assert.ok(top <= NO_SIGNAL_DBFS + NO_SIGNAL_TOL_DB, `played up to ${top.toFixed(2)} dBFS`);
});

test('E-70c v1.51 (e): a chain latency of 0.8 s → no false ladder-no-signal (correlation lag ≤ 1.5 s)', { todo: TODO51 }, async () => {
  const { r } = await ladder({ driftPpm: 8, noise: NOISE, channels: { 0: { ...MAIN, delayMs: 800 } } });
  assert.notEqual(r.code, 'ladder-no-signal');
  assert.equal(r.ok, true, `ladder: ${r.code} ${r.message}`);
});
