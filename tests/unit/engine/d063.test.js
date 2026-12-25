// D-063 minimal (GOAL 2026-12-24): the ladder stops rising at the loudness target at the mic (dB SPL, coherent, with a
// plausible cal) or at room + 30 (coherent in a noisy room), whichever first, else at its top; the silent room is checked
// for an implausibly quiet mic input before any sound. Sim only.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { SafetyGovernor } from '../../../src/engine/io/adapter.js';
import { createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { runLevelLadder, LADDER_TARGET_SPL_DB } from '../../../src/engine/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { decodeGolden } from '../../../src/contracts/golden-codec.js';

const client = createEngineClient({ mode: 'inline' }), opened = [];
after(async () => { for (const a of opened) await a.close(); });
// the synthetic golden mic (no AGain field: E-80 v1.116 assumes the nominal 18 dB as REW does → 'provisional', SPL mode)
const micCal = decodeGolden(JSON.parse(readFileSync(new URL('../../../src/contracts/golden/mic-cal.json', import.meta.url), 'utf8')));
const room = (gainDb, noiseDb = -72) => ({ driftPpm: 8, noise: { kind: 'modulated', rmsDbfs: noiseDb, color: 'pink', modHz: 1, depthDb: 9, seed: 24 },
  channels: { 0: { delayMs: 9, gain: Math.pow(10, gainDb / 20), filters: [{ type: 'hp', fHz: 90 }] } } });
// (BUG-101: the corrected E-80 offset reads 9 dB higher, so the SPL-mode room is 9 dB lower in dBFS than before — the same SPLs)
async function run(r, { cal = micCal, target } = {}) {
  const a = createSimAdapter({ room: r, speed: 20, inputLabel: 'Umik-1  Gain: 18dB', governor: new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -10 }) }) }); opened.push(a);
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  const waits = [], plays = [];
  a.on('playing', (e) => { if (e.playing) plays.push(e); });
  const res = await runLevelLadder({ adapter: a, client, levelDbfsRms: -20, micCal: cal, ...(target !== undefined ? { targetSplDb: target } : {}),
    onWaiting: (w) => waits.push({ ...w, playsBefore: plays.length }), channels: buildPlan({ channels: [{ out: 0, kind: 'main' }] }).channels });
  return { a, res, waits };
}

test('E-93 (1) SPL mode (plausible cal, the hiss test passes): the ladder stops rising at 75 dB SPL with m ≥ +20; limitedBy target-spl; a lower target stops no later', async () => {
  assert.equal(LADDER_TARGET_SPL_DB, 75);
  const { res } = await run(room(-21, -69));
  assert.ok(res.ok, `${res.code} ${res.message}`);
  assert.equal(res.micCheck.mode, 'spl');
  const c = res.channels[0];
  assert.equal(c.limitedBy.code, 'target-spl');
  assert.ok(c.limitedBy.splDb >= 75 && c.limitedBy.splDb < 77 && c.limitedBy.marginDb >= 20, JSON.stringify(c.limitedBy));
  assert.ok(c.confirmedDbfs < -20, `stopped at ${c.confirmedDbfs}`);
  const lower = (await run(room(-21, -69), { target: 70 })).res.channels[0];
  assert.ok(lower.confirmedDbfs <= c.confirmedDbfs + 1e-9, `${lower.confirmedDbfs} vs ${c.confirmedDbfs}`);
  // the option is capped at the hearing max (81 with the golden cal's provisional SPL)
  const capped = (await run(room(-5, -50), { target: 100 })).res.channels[0];
  assert.ok(['hearing-limit', 'target-spl', 'margin', 'mic-headroom'].includes(capped.limitedBy?.code), JSON.stringify(capped.limitedBy));
  if (capped.limitedBy.code !== 'mic-headroom') assert.ok(capped.limitedBy.splDb <= 81 + 2, JSON.stringify(capped.limitedBy));
});

test('E-93: a quiet chain never reaches the target → the planned top decides; the coherent room + 30 stops in every mode', async () => {
  const q = (await run(room(-46))).res;
  assert.ok(q.ok, `${q.code} ${q.message}`); assert.equal(q.channels[0].confirmedDbfs, -20); assert.equal(q.channels[0].limitedBy, undefined);
  const nc = (await run(room(-5), { cal: null })).res;
  assert.ok(nc.ok, `${nc.code} ${nc.message}`);
  assert.ok(['margin', 'mic-headroom'].includes(nc.channels[0].limitedBy.code), JSON.stringify(nc.channels[0].limitedBy));
});

test('E-93 (2) mic-reads-low by the hiss test (the mic input 15 dB low): warning before any sound, the watchdog (a)/(b) tightened by 15 for the session, relative mode (no SPL target)', async () => {
  // an LF-dominated room (red): the 10–16 kHz band is the mic's own hiss (as in a quiet living room)
  const red = (o) => { const x = room(-30, -60); x.noise = { ...x.noise, color: 'red' }; return { ...x, ...o }; };
  const r = red({ mic: { selfNoiseHfDbfs: -96, attenuationDb: 15 } });
  const { res, waits, a } = await run(r);
  assert.ok(res.warnings.includes('mic-reads-low'), `${res.warnings}`);
  assert.ok(res.micCheck.lowByDb >= 12 && res.micCheck.lowByDb <= 18, `d ${res.micCheck.lowByDb}`);
  assert.equal(res.micCheck.mode, 'relative'); assert.equal(a.governor.micTighteningDb, 15);
  const w = waits.find((x) => x.state === 'mic-check');
  assert.ok(w && w.playsBefore === 0 && w.severity === 'warning', 'reported before any program');
  assert.notEqual(res.channels?.[0]?.limitedBy?.code, 'target-spl');
  // a correct mic (same self-noise, no attenuation): no warning, no tightening, SPL mode
  const ok = await run(red({ mic: { selfNoiseHfDbfs: -96, attenuationDb: 0 } }));
  assert.ok(!ok.res.warnings.includes('mic-reads-low')); assert.equal(ok.a.governor.micTighteningDb, 0); assert.equal(ok.res.micCheck.mode, 'spl');
});

test('E-93 v1.90 (tonight): an unmeasured mic unit → the 15 dB tightening unconditionally + relative mode; the mic-headroom stop keeps a loud chain below the tightened (b)', async () => {
  const { res, a } = await run({ ...room(-5, -60), mic: { unknownHiss: true } });
  assert.equal(a.governor.micTighteningDb, 15);
  assert.equal(res.micCheck.mode, 'relative'); assert.equal(res.micCheck.source, 'room-fallback');
  assert.ok(res.ok, `${res.code} ${res.message}`);
  assert.ok(['mic-headroom', 'margin'].includes(res.channels[0].limitedBy.code), JSON.stringify(res.channels[0].limitedBy));
  if (res.channels[0].limitedBy.code === 'mic-headroom') assert.ok(res.channels[0].limitedBy.rmsDbfs >= -46 && res.channels[0].limitedBy.rmsDbfs < -40);
  // the watchdog is tightened: (b) at −40 dBFS
  const { Watchdog } = await import('../../../src/engine/io/watchdog.js');
  const wd = new Watchdog(48000); wd.setTightening(15); wd.arm(0); wd.setTightening(0);
  assert.equal(wd.tightenDb, 15, 'never loosened');
});

test("E-80 v1.110 (BUG-101): a cal at another stated gain ('provisional-gain') never drives the SPL target: relative mode", async () => {
  const { res } = await run(room(-21, -69), { cal: { ...micCal, againDb: 0 } });
  assert.ok(res.ok, `${res.code} ${res.message}`);
  assert.equal(res.micCheck.mode, 'relative');
  assert.notEqual(res.channels[0].limitedBy?.code, 'target-spl');
});
