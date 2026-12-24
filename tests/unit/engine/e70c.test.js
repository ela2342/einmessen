// E-70c (engine-spec v1.43…v1.45, AD §40 EC-1…EC-3, AG-2/AG-3): presence by band-limited correlation, identity, result
// fields, the amp-gain reset option. Sim only. (The QE's live-finding cases are tests/sim/e70c-qe.test.js.)
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { bandPresence, identityDb } from '../../../src/engine/presence.js';
import { channelStimulus } from '../../../src/engine/stimulus.js';
import { mulberry32 } from '../../../src/engine/dsp/prng.js';
import { ROOMS } from '../../../src/engine/io/sim-room.js';

const fs = 48000, client = createEngineClient({ mode: 'inline' });
const opened = [];
after(async () => { for (const a of opened) await a.close(); });
async function ladder(room, channels, opts = {}) {
  const a = createSimAdapter({ room, speed: 50 }); opened.push(a);
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology(buildPlan({ channels }).channels) });
  return { a, r: await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels }).channels, ...opts }) };
}

test('bandPresence: the played stimulus behind 10 ms is found (≥ 15 dB) with its coherent level; uncorrelated loud noise is not', () => {
  const L = 65536, p = channelStimulus({ seed: 4242, L, fs, bandHz: [16, 21000], levelDbfsRms: -35 }).period, D = 480;
  const refAt = (k) => (k >= 0 ? p[k % L] : 0), rnd = mulberry32(3);
  const n = 2 * fs, a = 3 * fs, y = new Float32Array(n), z = new Float32Array(n);
  for (let i = 0; i < n; i++) { const noise = 0.03 * (rnd() - 0.5); y[i] = 0.1 * refAt(a + i - D) + noise; z[i] = noise * 3; }
  const r = bandPresence(y, a, refAt, fs, { in: [200, 5000] });
  assert.ok(r.in.present && r.in.lagFrames === D, JSON.stringify(r.in));
  const exp = 10 * Math.log10(0.01 * p.reduce((s, v) => s + v * v, 0) / L) - 10 * Math.log10(1);   // ≈ the band share is below the broadband level
  assert.ok(r.in.levelDbfs < exp && r.in.levelDbfs > exp - 8, `coherent level ${r.in.levelDbfs} vs broadband ${exp}`);
  assert.equal(bandPresence(z, a, refAt, fs, { in: [200, 5000] }).in.present, false, 'noise alone is never "present"');
  assert.equal(identityDb({ low: { present: false }, high: { present: false } }), null);
});

test('E-70c ok path: result fields per channel (verdict ok, confirmed, energy slope, margin, coherent levels); mains and sub pass identity', async () => {
  const { r } = await ladder('default', [{ out: 0, role: 'L' }, { out: 2, role: 'Sub', kind: 'sub' }]);
  assert.equal(r.ok, true, `${r.code} ${r.message}`); assert.equal(r.code, null);
  for (const out of [0, 2]) {
    const c = r.channels[out];
    assert.equal(c.verdict, 'ok'); assert.equal(c.confirmed, true); assert.equal(c.slopeCheck, 'energy');
    assert.ok(c.marginDb > 10 && Number.isFinite(c.cInDb), JSON.stringify(c));
  }
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.referenceInvalidated, []);
});

test('E-70c: a sub wired to a main output → unexpected-speaker at ≈ −40 (identity D ≥ +10 dB is a sub, mains need ≤ 0 dB)', async () => {
  const room = { ...ROOMS.default, channels: { ...ROOMS.default.channels, 0: ROOMS.default.channels[2] } };   // out 0 plays like the sub
  const { r } = await ladder(room, [{ out: 0, role: 'L' }]);
  assert.equal(r.code, 'unexpected-speaker', `${r.code} ${r.message}`);
  assert.ok(r.levelDbfs <= -39.3, `stopped at ${r.levelDbfs}`);
  assert.equal(r.channels[0].confirmed, false); assert.ok(!r.handle);
});

test('AG-2/AG-3: gainChangedOuts invalidates the reference of exactly those outputs for this run; recorded in the result and summary', async () => {   // qe-allow-gainchange: the engine test of AG-2/AG-3
  const { a, r } = await ladder('default', [{ out: 0, role: 'L' }], { gainChangedOuts: [0] });   // qe-allow-gainchange: proves the engine option records AG-3
  assert.equal(r.ok, true);
  assert.equal(r.referenceInvalidated.length, 1);
  assert.deepEqual({ ...r.referenceInvalidated[0], at: null }, { out: 0, by: 'gain-changed', at: null });   // qe-allow-gainchange: the engine test of AG-2/AG-3
  assert.deepEqual(r.summary.referenceInvalidated.map((x) => x.out), [0]);
  const bad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: [{ out: 0 }] }).channels, gainChangedOuts: [1] });   // qe-allow-gainchange: refusal of a foreign output
  assert.equal(bad.code, 'ladder-options-invalid');
  a.governor.disarm('t');
  const na = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: [{ out: 0 }] }).channels, gainChangedOuts: [0] });   // qe-allow-gainchange: only while armed
  assert.equal(na.code, 'not-armed');
  // the next run without the option: nothing invalidated (consumed by its one run)
  a.governor.arm(a.deviceKey());
  const next = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: [{ out: 0 }] }).channels });
  assert.deepEqual(next.referenceInvalidated, []);
});

test('E-70c/AE v1.78: chain-too-quiet (the Z / slope confirm gate fails) records referenceInvalidated (EC-3); a low margin alone confirms with low-margin', async () => {
  const q = (db) => ({ driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: { 0: { delayMs: 10, gain: Math.pow(10, db / 20), filters: [{ type: 'hp', fHz: 60 }] } } });
  const { r } = await ladder(q(-60), [{ out: 0, role: 'L' }]);                 // Z ≈ 24 at −35 (< 25), no slope verdict
  assert.equal(r.code, 'chain-too-quiet', `${r.code} ${r.message}`);
  assert.deepEqual(r.referenceInvalidated.map((x) => [x.out, x.by]), [[0, 'chain-too-quiet']]);
  assert.ok(r.channels[0].confirmGate, 'the failed gate is named');
  const ok = (await ladder(q(-50), [{ out: 0, role: 'L' }])).r;                 // m ≈ −3, Z ≈ 31: confirmed, low-margin warning, blocks capped
  assert.equal(ok.ok, true, `${ok.code} ${ok.message}`);
  assert.ok(ok.warnings.includes('low-margin'));
  assert.equal(ok.channels[0].lowMargin.severity, 'warning'); assert.equal(ok.channels[0].lowMargin.blocks, 10); assert.equal(ok.channels[0].lowMargin.blocksCapped, true);
});

test('E-70c: a path that is truly silent at −50 (nothing correlated) gets the info silent-at-start and continues', async () => {
  // an expander that is shut below −45 (base −60 dB) and normal from −44: at the −50 hold nothing correlates
  const room = { driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, expander: { aboveDbfs: -45, dbPerDb: 1 },
                 channels: { 0: { delayMs: 10, gain: Math.pow(10, -70 / 20), filters: [{ type: 'hp', fHz: 60 }] } } };
  const { r } = await ladder(room, [{ out: 0, role: 'L' }]);
  assert.ok(r.warnings.includes('silent-at-start'), `${r.code} ${r.warnings}`);
});

test('AE v1.51: noisy-room = p90 − p10 of 0.1 s windows > 6 dB — a 3 Hz modulated noise is noisy', async () => {
  const chain = { 0: { delayMs: 10, gain: 1, filters: [{ type: 'hp', fHz: 60 }] } };
  // (stationary red rumble: the QE's e70c-qe (a); the sim's red noise restarts its random walk every 65536-sample block,
  // which is a sim artefact for this statistic, so it is not repeated with other seeds here)
  const mod = await ladder({ driftPpm: 8, noise: { kind: 'modulated', rmsDbfs: -60, color: 'pink', modHz: 3, depthDb: 15, seed: 7 }, channels: chain }, [{ out: 0, role: 'L' }]);
  assert.ok(mod.r.warnings.includes('noisy-room'), `modulated: ${mod.r.warnings}`);
});

test('AE v1.51: presence finds a chain delay of 0.9 s (DAW pre-delay; lag search 0…1.5 s), the earliest of the periodic peaks', () => {
  const L = 65536, p = channelStimulus({ seed: 4242, L, fs, bandHz: [16, 21000], levelDbfsRms: -35 }).period, D = Math.round(0.9 * fs);
  const refAt = (k) => (k >= 0 ? p[k % L] : 0), n = 2 * fs, a = 4 * fs, y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = 0.1 * refAt(a + i - D);
  const r = bandPresence(y, a, refAt, fs, { in: [200, 5000] });
  assert.ok(r.in.present && r.in.lagFrames === D, JSON.stringify(r.in));
});

test('team-lead: ladder warnings name their output (warningOuts); captureAmbient carries dbaFs + spl like recordRoomNoise', async () => {
  const mod = await ladder({ driftPpm: 8, noise: { kind: 'modulated', rmsDbfs: -60, color: 'pink', modHz: 3, depthDb: 15, seed: 7 },
                             channels: { 0: { delayMs: 10, gain: 1, filters: [{ type: 'hp', fHz: 60 }] } } }, [{ out: 0, role: 'L' }]);
  assert.deepEqual(mod.r.warningOuts['noisy-room'], [0]);
  const { LiveCore } = await import('../../../src/engine/live/live.js');
  const core = new LiveCore({ fs, emit: () => {} });
  const p = core.captureAmbient(1);
  const rnd = mulberry32(4);
  for (let f = 0; f < 2 * fs; f += 4096) core.push(f, Float32Array.from({ length: 4096 }, () => 0.003 * (rnd() - 0.5)));
  const s = await p;
  assert.ok(Number.isFinite(s.dbaFs) && s.dbaFs < s.dbfsRms + 0.5, `dbaFs ${s.dbaFs} vs ${s.dbfsRms}`);
  assert.equal(s.spl, null, 'no cal → no SPL');
});

test('AE (step c): the coherent level does not depend on where the delay falls on the 8-frame coarse lag grid (±0.1 dB); presence/lag unchanged', () => {
  const L = 65536, p = channelStimulus({ seed: 4242, L, fs, bandHz: [16, 21000], levelDbfsRms: -35 }).period;
  const refAt = (k) => (k >= 0 ? p[k % L] : 0), n = 2 * fs, a = 4 * fs;
  const at = (D) => { const y = new Float32Array(n); for (let i = 0; i < n; i++) y[i] = 0.1 * refAt(a + i - D); return bandPresence(y, a, refAt, fs, { in: [200, 5000], high: [1000, 4000] }); };
  const r0 = at(480);
  for (const D of [481, 482, 484, 486, 487]) {
    const r = at(D);
    assert.ok(r.in.present && r.high.present);
    assert.ok(Math.abs(r.in.levelDbfs - r0.in.levelDbfs) < 0.1, `D ${D}: in ${r.in.levelDbfs.toFixed(2)} vs ${r0.in.levelDbfs.toFixed(2)}`);
    assert.ok(Math.abs(r.high.levelDbfs - r0.high.levelDbfs) < 0.1, `D ${D}: high ${r.high.levelDbfs.toFixed(2)} vs ${r0.high.levelDbfs.toFixed(2)}`);
    assert.ok(Math.abs(r.in.lagFrames - D) <= 4, `lag ${r.in.lagFrames} vs ${D}`);
  }
});
