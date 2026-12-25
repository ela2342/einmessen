// E-90 / engine-spec v1.52–v1.55, architecture §3.1 (step c): cap −20, the ladder "only as high as needed" (early stop at
// ambient + 30 dB, the confirmed level), 'level-above-confirmed', SAFE-2 driver limits, the owner-rig chain-gain check,
// waiting for the chain check in silence (beforeProgram / GO poll / 'chain-wait-timeout'), and the stimulus peak ceilings.
// Pure Node, sim only (no audio); the GO "file" is injected (never a file on disk).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { SafetyGovernor, pinkProgram, PEAK_LIMIT_DBFS, PEAK_CREST_DB, OUTPUT_PEAK_CEILING_DBFS } from '../../../src/engine/io/adapter.js';
import { createSafetyPolicy, STRICT_POLICY } from '../../../src/engine/io/safety-policy.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runLevelLadder, acousticReferenceProposal, ladderGapFrames, EARLY_STOP_MARGIN_DB, CHAIN_GAIN_TOL_DB } from '../../../src/engine/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { bound, withId } from './_confirm.js';

const fs = 48000;
const client = createEngineClient({ mode: 'inline' });
const opened = [];
after(async () => { for (const a of opened) await a.close(); });
const hp60 = [{ type: 'hp', fHz: 60 }];
const room = (gain) => ({ driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: { 0: { delayMs: 10, gain, filters: hp60 } } });
const EARLY = room(0.25);     // margin ≈ +35 dB at −35: the ramp reaches ambient + 30 dB on its way up
const QUIET30 = room(0.02);   // margin ≈ +18 dB at −30: no early stop below −30
const RAMP35 = room(0.05);    // margin ≈ +21 dB at −35: ramps to −35, the chain-gain check evaluable from ≈ −46
async function sim(r, { speed = 50, governor } = {}) {
  const a = createSimAdapter({ room: r, speed, ...(governor ? { governor } : {}) }); opened.push(a);
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  return a;
}
const ladder = (a, opts = {}) => runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }] }).channels, ...opts });

// the harness GO (tests only): an injected chain-check file and a governor with a test policy
const REF = 'a'.repeat(64);
function rig(extra = {}) {
  let file = null, n = 0;
  const policy = createSafetyPolicy({ capDbfsRms: -20, chainAttestationUrl: 'go.json', chainReferenceSha: REF, attestationAboveDbfsRms: -35, ...extra });
  const go = (o = {}) => { file = { source: 'chain-check', verdict: 'GO', snapshotSha: 's'.repeat(64), takenAt: new Date().toISOString(), referenceSha: REF, nonce: `n${++n}`, mode: 'full', ...o }; };
  const g = new SafetyGovernor({ policy, attestationFetch: async () => (file ? structuredClone(file) : null) });
  return { g, go, clear: () => { file = null; } };
}

test('E-90 constants: cap −20 (strict), stimulus peak ceiling cap + 14.1 = −5.9, the gate never passes > −3; early stop +30, chain gain ±3', () => {
  assert.equal(STRICT_POLICY.capDbfsRms, -20);
  assert.equal(PEAK_CREST_DB, 14.1);
  assert.ok(Math.abs(PEAK_LIMIT_DBFS - (-5.9)) < 1e-9);
  assert.equal(OUTPUT_PEAK_CEILING_DBFS, -3);
  assert.equal(EARLY_STOP_MARGIN_DB, 30); assert.equal(CHAIN_GAIN_TOL_DB, 3);
});

test('E-90 early stop: the ramp stops at ambient + 30 dB; confirmed = the level of the deciding window (its centre); nothing played > confirmed + 0.7 dB', async () => {
  const a = await sim(EARLY, { speed: 5 });                             // slow virtual clock: the bound is about the engine, not sim lag
  const reads = [];
  const r = await ladder(a, { onRamp: (x) => reads.push(x) });
  assert.ok(r.ok, `${r.code} ${r.message}`);
  const c = r.channels[0], conf = r.summary.channels[0].confirmedDbfs;
  assert.equal(c.early, true);
  assert.ok(conf > -50 && conf < -35 - 1, `confirmed ${conf}`);
  assert.equal(c.confirmedDbfs, conf);
  assert.ok(c.marginDb >= EARLY_STOP_MARGIN_DB - 1e-9 && c.marginDb < EARLY_STOP_MARGIN_DB + 3, `margin ${c.marginDb}`);
  assert.equal(r.summary.channels[0].marginDb, c.marginDb);
  // the deciding window is the last streamed check: its (delay-compensated) centre level is the confirmed level
  assert.ok(Math.abs(reads[reads.length - 1].levelDbfs - conf) <= 0.1, `last check ${reads[reads.length - 1].levelDbfs} vs ${conf}`);
  // QE (bounded overshoot): the program is −35 at gain 1; the highest applied level from its start to its stop
  const pb = a.lastPlayback;
  let maxG = 0; for (let f = pb.startFrame; f <= pb.stopFrame + Math.round(0.06 * fs); f += 48) maxG = Math.max(maxG, a.outputGainAt(f));
  const maxLv = -35 + 20 * Math.log10(maxG);
  assert.ok(maxLv <= conf + 0.7, `played up to ${maxLv.toFixed(2)} dBFS, confirmed ${conf.toFixed(2)}`);
});

test('E-90 level-above-confirmed: +0.1 dB above the confirmed level is refused (details), at it plays; a measurement plan above it is refused', async () => {
  const a = await sim(EARLY, { speed: 200 });
  const r = await ladder(a);
  assert.ok(r.ok, `${r.code} ${r.message}`);
  const conf = r.summary.channels[0].confirmedDbfs;
  assert.throws(() => a.play(pinkProgram({ out: 0, levelDbfsRms: conf + 0.1, durationS: 2 }), { ladder: r.handle }), (e) => e.code === 'level-above-confirmed'
    && e.details.out === 0 && Math.abs(e.details.levelDbfs - (conf + 0.1)) < 1e-9 && e.details.confirmedDbfs === conf && e.details.marginDb === r.channels[0].marginDb
    && /blocks/.test(e.message));
  const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: conf, durationS: 2 }), { ladder: r.handle });
  pb.stop(); await pb.done;
  // a measurement plan above it → refused (the run levels themselves come from the UI's confirmedLevelProposal, AE)
  const { runMeasurement } = await import('../../../src/engine/measure.js');
  const hot = buildPlan({ channels: [{ out: 0, kind: 'main' }], blocks: 1, levelDbfsRms: conf + 0.1 });
  await assert.rejects(runMeasurement({ adapter: a, client, plan: hot, ladder: r.handle, interim: false }), (e) => e.code === 'level-above-confirmed');
});

test('v1.48 chain-gain check: no stored reference → not-evaluable; +3.1 dB louder than the reference → chain-gain-changed (late ≤ +3.1, AD), +2.7 dB → ok', async () => {
  const a = await sim(RAMP35, { speed: 200 });
  const r0 = await ladder(a);
  assert.ok(r0.ok, `${r0.code} ${r0.message}`);
  assert.equal(r0.channels[0].chainGainCheck, 'not-evaluable');
  const g0 = r0.channels[0].gainDb;
  assert.ok(Number.isFinite(g0), `gainDb ${g0}`);
  // the reference = the last window's gain of a run; every window is checked, and the window gains scatter by ≈ ±0.15 dB
  // (1.37 s of pink). AD: the bound is asymmetric — a change of +3.1 dB must ALWAYS stop (every window is checked, so the
  // scatter makes it stop earlier, never later); stopping a little early is the safe side (+2.7 must still pass)
  for (const [dDb, ok] of [[2.7, true], [3.1, false]]) {
    const policy = createSafetyPolicy({ capDbfsRms: -20, acousticReference: { 0: { gainDb: g0 - dDb } } });
    const b = await sim(RAMP35, { speed: 200, governor: new SafetyGovernor({ policy }) });
    const r = await ladder(b);
    assert.equal(r.channels[0].chainGainBasis, 'energy', 'quiet room: energy vs energy');
    if (ok) { assert.ok(r.ok, `+${dDb}: ${r.code} ${r.message}`); assert.equal(r.channels[0].chainGainCheck, 'ok'); }
    else { assert.equal(r.code, 'chain-gain-changed', `+${dDb}: ${r.code} ${r.message}`); assert.equal(r.channels[0].chainGainCheck, 'changed'); assert.ok(!r.handle); }
  }
  // the reference comes from another session: other room-noise seeds still stop a +3.1 dB change
  for (const seed of [5, 11, 17]) {
    const policy = createSafetyPolicy({ capDbfsRms: -20, acousticReference: { 0: { gainDb: g0 - 3.1 } } });
    const R = { ...RAMP35, noise: { ...RAMP35.noise, seed } };
    const r = await ladder(await sim(R, { speed: 200, governor: new SafetyGovernor({ policy }) }));
    assert.equal(r.code, 'chain-gain-changed', `seed ${seed}: ${r.code} ${r.message}`);
  }
});

test('AE (E-70c): like with like — in a noisy room the check compares the coherent gain with the reference coherentGainDb: +3.1 dB → chain-gain-changed, +2.7 → ok', async () => {
  const noisyRoom = (gain) => ({ driftPpm: 8, noise: { kind: 'modulated', rmsDbfs: -60, color: 'pink', modHz: 3, depthDb: 15, seed: 7 }, channels: { 0: { delayMs: 10, gain, filters: hp60 } } });
  const R = noisyRoom(0.3);
  const r0 = await ladder(await sim(R, { speed: 200 }));
  assert.ok(r0.ok, `${r0.code} ${r0.message}`);
  assert.ok(r0.warnings.includes('noisy-room'));
  const c0 = r0.channels[0].coherentGainDb;
  assert.ok(Number.isFinite(c0), `coherentGainDb ${c0}`);
  for (const [dDb, ok] of [[2.7, true], [3.1, false]]) {
    // the energy reference is set far below (it would stop): only the coherent one may decide in the noisy room
    const policy = createSafetyPolicy({ capDbfsRms: -20, acousticReference: { 0: { gainDb: -200, coherentGainDb: c0 - dDb } } });
    const r = await ladder(await sim(R, { speed: 200, governor: new SafetyGovernor({ policy }) }));
    if (ok) assert.ok(r.ok, `+${dDb}: ${r.code} ${r.message}`); else assert.equal(r.code, 'chain-gain-changed', `+${dDb}: ${r.code} ${r.message}`);
    assert.equal(r.channels[0].chainGainBasis, 'coherent');
  }
  // a reference without coherentGainDb: the energy is compared anyway (safe direction — music only makes it louder)
  const e = await ladder(await sim(R, { speed: 200, governor: new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, acousticReference: { 0: { gainDb: r0.channels[0].gainDb - 2.7 } } }) }) }));
  assert.equal(e.channels[0].chainGainBasis, 'energy');
  assert.throws(() => createSafetyPolicy({ acousticReference: { 0: { gainDb: -20, coherentGainDb: 'x' } } }), (x) => x.code === 'test-policy-invalid');
});

test('AE (E-70c): acousticReferenceProposal — a quiet-room ladder offers { gainDb, coherentGainDb }; an old energy-only reference only gains coherentGainDb; noisy outputs are left out', async () => {
  const r = await ladder(await sim(RAMP35, { speed: 200 }));
  assert.ok(r.ok, `${r.code} ${r.message}`);
  const c = r.channels[0];
  assert.deepEqual(acousticReferenceProposal(r), { reference: { 0: { gainDb: c.gainDb, coherentGainDb: c.coherentGainDb } }, outs: [0] });
  // an old reference keeps its energy value (the owner-consented one); only the missing coherent value is added
  assert.deepEqual(acousticReferenceProposal(r, { 0: { gainDb: -31 }, 5: { gainDb: -20 } }).reference, { 0: { gainDb: -31, coherentGainDb: c.coherentGainDb }, 5: { gainDb: -20 } });
  assert.equal(acousticReferenceProposal({ ...r, warningOuts: { 'noisy-room': [0] } }), null);
  assert.equal(acousticReferenceProposal({ ok: false }), null);
});

test('E-70c/E-90: an early stop below −40 still checks the identity (a sub on a main output never gets confirmed)', async () => {
  const sub = { driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: { 0: { delayMs: 10, gain: 2, filters: [{ type: 'lp', fHz: 120 }, { type: 'lp', fHz: 120 }] } } };
  const a = await sim(sub, { speed: 50 });
  const r = await ladder(a);
  assert.equal(r.code, 'unexpected-speaker', `${r.code} ${r.message}`);
  assert.ok(!r.handle);
});

test('architecture §3.1 waiting-chain: silent until a fresh GO (engine poll) — waiting/resumed reported; no GO → chain-wait-timeout; nothing plays meanwhile', async () => {
  {
    const R = rig(), a = await sim(QUIET30, { speed: 50, governor: R.g });
    const plays = [], waits = [];
    a.on('playing', (e) => { if (e.playing) plays.push(e); });
    const p = ladder(a, { levelDbfsRms: -30, onWaiting: (w) => { if (w.state !== 'mic-check') waits.push({ ...w, plays: plays.length }); } });   // (D-063: the mic check reports via onWaiting too)
    await new Promise((res) => setTimeout(res, 300));
    assert.deepEqual(waits.map((w) => w.state), ['waiting-chain']);
    assert.deepEqual(waits[0].outs, [0]); assert.equal(waits[0].levelDbfs, -30); assert.equal(waits[0].joint, false);
    assert.equal(plays.length, 0, 'silent while waiting');
    R.go();
    const r = await p;
    assert.ok(r.ok, `${r.code} ${r.message}`);
    assert.deepEqual(waits.map((w) => [w.state, w.by ?? null, w.plays]), [['waiting-chain', null, 0], ['resumed', 'file', 0]]);
    assert.equal(plays[0].chainAttestation.source, 'chain-check');
    assert.equal(r.summary.channels[0].confirmedDbfs, -30);
  }
  {
    const R = rig(), a = await sim(QUIET30, { speed: 50, governor: R.g });
    const plays = []; a.on('playing', (e) => { if (e.playing) plays.push(e); });
    const r = await ladder(a, { levelDbfsRms: -30, chainWaitMs: 400 });
    assert.equal(r.code, 'chain-wait-timeout', `${r.code} ${r.message}`);
    assert.equal(plays.length, 0);
  }
  {
    // a program at ≤ −35 never waits
    const R = rig(), a = await sim(QUIET30, { speed: 200, governor: R.g });
    const waits = [];
    const r = await ladder(a, { levelDbfsRms: -35, onWaiting: (w) => { if (w.state !== 'mic-check') waits.push(w); } });
    assert.ok(r.ok, `${r.code} ${r.message}`); assert.deepEqual(waits, []);
  }
});

test('architecture §3.1 beforeProgram: false → aborted before any sound; true after the operator attestation → plays (operator source)', async () => {
  {
    const R = rig(), a = await sim(QUIET30, { speed: 50, governor: R.g });
    const plays = []; a.on('playing', (e) => { if (e.playing) plays.push(e); });
    const asked = [];
    const r = await ladder(a, { levelDbfsRms: -30, beforeProgram: async (info) => { asked.push(info); return false; } });
    assert.equal(r.code, 'aborted', `${r.code} ${r.message}`);
    assert.equal(plays.length, 0);
    assert.deepEqual(asked.map((x) => [x.outs, x.levelDbfs, x.index, x.joint]), [[[0], -30, 1, false]]);
  }
  {
    const R = rig(), a = await sim(QUIET30, { speed: 50, governor: R.g });
    const plays = [], waits = []; a.on('playing', (e) => { if (e.playing) plays.push(e); });
    const r = await ladder(a, { levelDbfsRms: -30, onWaiting: (w) => { if (w.state !== 'mic-check') waits.push(w.state + (w.by ? `:${w.by}` : '')); },
      beforeProgram: async () => { R.g.attestChain({ source: 'operator', verdict: 'GO' }); return true; } });   // qe-allow-operator-attest: engine unit test of the beforeProgram operator path (sim only)
    assert.ok(r.ok, `${r.code} ${r.message}`);
    assert.deepEqual(waits, ['waiting-chain', 'resumed:operator']);
    assert.equal(plays[0].chainAttestation.source, 'operator');
  }
});

test('SAFE-2 (AE v1.53, §3.1): L_max = 10·log10(Pe_max/4 · Z_min) − the reference chain gain; owner tops −15.1 (cap decides); it only lowers; the ladder caps its top and says so', async () => {
  const CTX = { outputLabel: 'Example Interface 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: fs };
  const lMax = (g) => 10 * Math.log10((7 / 4) * 3.2) - g;
  assert.ok(Math.abs(lMax(22.56) - (-15.08)) < 0.01, 'the owner tops at the reference +22.56 dB');
  const gov = (gain, d0 = {}) => { const g = withId(new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -10, chainReferenceGainDbByOut: { 0: gain } }) }));
    const t = simpleTopology(); Object.assign(t.drivers[0], { peMaxW: 7, zMinOhm: 3.2, peMaxConfirmed: true, ...d0 }); g.arm('k', { topology: bound(t) }); return g; };
  const run = (g, lv) => { try { return { ok: g.check(pinkProgram({ out: 0, levelDbfsRms: lv, durationS: 2 }), CTX) }; } catch (e) { return { e }; } };
  assert.ok(run(gov(22.56), -20).ok, 'owner tops: −15.1 is above the cap, the cap (−20) decides');
  const hot = run(gov(39.48), -31);
  assert.equal(hot.e?.code, 'level-above-driver-limit'); assert.equal(hot.e.details.out, 0); assert.ok(Math.abs(hot.e.details.limitDbfs - lMax(39.48)) < 1e-9);
  assert.ok(run(gov(39.48), -33).ok);
  assert.equal(run(gov(0, { peMaxW: 1200 }), -19).e?.code, 'level-above-cap', 'only lowers: a limit above the cap never raises it');
  // the ladder: L_max −37.5 (gain 45) caps the ramp top below the planned −35 and reports it
  const a = await sim(RAMP35, { speed: 200, governor: new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, chainReferenceGainDbByOut: { 0: 45 } }) }) });
  const t = simpleTopology(); Object.assign(t.drivers[0], { peMaxW: 7, zMinOhm: 3.2, peMaxConfirmed: true }); a.governor.arm(a.deviceKey(), { topology: bound(t) });
  const r = await ladder(a);
  assert.ok(r.ok, `${r.code} ${r.message}`);
  assert.ok(r.summary.channels[0].confirmedDbfs <= lMax(45) + 1e-9, `confirmed ${r.summary.channels[0].confirmedDbfs}`);
  assert.equal(r.channels[0].limitedBy?.code, 'driver-limit-estimate'); assert.ok(Math.abs(r.channels[0].limitedBy.limitDbfs - lMax(45)) < 1e-9);
  // unknown gain (no reference constant; test policies inherit the strict one unless set): the ladder refuses before any sound
  const b = await sim(RAMP35, { speed: 200, governor: new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, chainReferenceGainDbByOut: null }) }) });
  const plays = []; b.on('playing', (e) => { if (e.playing) plays.push(e); });
  b.governor.arm(b.deviceKey(), { topology: bound(t) });
  const u = await ladder(b);
  assert.equal(u.code, 'driver-limit-unknown-gain'); assert.equal(plays.length, 0);
});

test('E-70d (AE, AD): the gap rule itself — max(0.5 s, D + 0.5 s); before a measured D: base + output latency + 0.5 s', () => {
  assert.equal(ladderGapFrames({ chainDelayFrames: Math.round(0.6 * fs), fs }), Math.round(1.1 * fs));
  assert.equal(ladderGapFrames({ chainDelayFrames: 0, fs }), Math.round(0.5 * fs));
  assert.equal(ladderGapFrames({ info: { baseLatencyS: 0.01, outputLatencyS: 0.09 }, fs }), Math.round(1.1 * fs));
  assert.equal(ladderGapFrames({ fs }), Math.round(1.0 * fs));
});

// (integration: in the sim the program's own capture already runs D past its end, so this is a lower bound, not a
// discriminating test of the rule — the rule is tested above)
test('E-70d (AE, AD): after every ladder program the next capture starts ≥ max(0.5 s, D_chain + 0.5 s) after its end — 0.6 s chain latency (0.5 s FIR)', async () => {
  const fir = { driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: {
    0: { delayMs: 600, gain: 0.05, filters: hp60 }, 1: { delayMs: 600, gain: 0.05, filters: hp60 } } };
  const a = await sim(fir, { speed: 100 });
  const progs = [], caps = [];
  a.on('playing', (e) => { if (e.playing) progs.push({ start: e.startFrame, end: e.endFrame }); });
  const cap = a.capture.bind(a);
  a.capture = (start, n, port) => { caps.push(start); return cap(start, n, port); };
  const r = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }] }).channels });
  assert.ok(r.ok, `${r.code} ${r.message}`);
  assert.equal(progs.length, 3, 'two channels + the joint step');
  const gapMin = Math.max(0.5, 0.6 + 0.5) * fs;
  for (const p of progs.slice(0, -1)) {
    const next = caps.find((c) => c > p.start && c >= p.end - 1);   // the first capture after this program's end (the next ambient)
    assert.ok(next !== undefined, 'a capture follows');
    assert.ok(next - p.end >= gapMin - 1, `capture ${((next - p.end) / fs).toFixed(2)} s after the program end (≥ ${(gapMin / fs).toFixed(2)} s)`);
  }
});

test('E-70a v1.60 / AD PR-1…PR-3: the preamble limit is derived from the policy (n = its channels: strict 63.0 s); the −20 joint ramp of 3 channels passes; a 4th channel is refused first; total > 180 s → duration', async () => {
  const { maxPreambleS, MAX_TOTAL_S, totalDurationIssue, pinkSetProgram, programFromPlan, RAMP_FLOOR_DBFS } = await import('../../../src/engine/io/adapter.js');
  const strictV = (STRICT_POLICY.capDbfsRms - RAMP_FLOOR_DBFS + 10 * Math.log10(STRICT_POLICY.channels.length)) / 0.6 + 5 + 0.05;
  assert.ok(Math.abs(maxPreambleS(STRICT_POLICY) - strictV) < 1e-9 && Math.abs(strictV - 80.14) < 0.01, `strict ${maxPreambleS(STRICT_POLICY)} (D-068: n = 32 outputs)`);
  const p7 = createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -10, channels: [0, 1, 2, 3, 4, 5, 6] });
  assert.ok(Math.abs(maxPreambleS(p7) - ((30 + 10 * Math.log10(7)) / 0.6 + 5.05)) < 1e-9, 'n from the policy, never from the program');
  const CTX = { outputLabel: 'Example Interface 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: fs };
  const pol = createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -10 });
  const g = new SafetyGovernor({ policy: pol }); g.arm('k', { topology: simpleTopology() });
  // PR-3 (1): every channel at −20 → the joint step's preamble 60.0 s (> the old 60 s), now allowed
  const c = g.check(pinkSetProgram({ channels: [{ out: 0 }, { out: 1 }, { out: 2 }], levelDbfsRms: -20, durationS: 2, preHoldS: 2 }), CTX);
  assert.ok(c.preambleFrames / fs > 60 && c.preambleFrames / fs <= maxPreambleS(pol), `preamble ${c.preambleFrames / fs}`);
  // PR-3 (2): more channels than the policy has → refused before any duration rule
  assert.throws(() => g.check(pinkSetProgram({ channels: [{ out: 0 }, { out: 1 }, { out: 2 }, { out: 3 }], levelDbfsRms: -20, durationS: 2, preHoldS: 2 }), CTX), (e) => e.code === 'channel-not-allowed');
  // PR-3 (3)/PR-2: the hard total bound — the rule itself, and the longest legal program today stays below it
  assert.equal(totalDurationIssue(120 * fs, 61 * fs, fs) !== null, true);
  assert.match(totalDurationIssue(120 * fs, 61 * fs, fs), /> 180 s in total \(PR-2\)/);
  assert.equal(totalDurationIssue(120 * fs, 60 * fs, fs), null);
  assert.equal(MAX_TOTAL_S, 180);
  const chs = [0, 1, 2, 3, 4, 5, 6].map((o) => ({ out: o, kind: 'main' }));
  const g7 = new SafetyGovernor({ policy: p7 }); g7.arm('k', { topology: simpleTopology(chs) });
  const longest = g7.check(programFromPlan(buildPlan({ channels: chs, levelDbfsRms: -20, blocks: 5 }, { policy: p7 })), CTX);
  assert.ok((longest.playFrames) / fs <= MAX_TOTAL_S, `7 channels × 5 blocks at −20: ${(longest.playFrames / fs).toFixed(1)} s in total`);
});
