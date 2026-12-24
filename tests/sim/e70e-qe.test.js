// QE E-70e (engine-spec v1.74–v1.77, D-060; AE ruling, AD §66 R1–R8 / §68 EE-1…EE-4): the ladder below the room noise.
// Sim cases L1–L8, the regressions and EE-1/EE-2/EE-4, exactly as the AE's list at the end of E-70e. Oracle: m = C_in − A_in
// (coherent in-band level minus in-band ambient), presence via Z = corr peak / corr RMS in the expected band.
// Rooms use the sim hooks requested from worker-engine 2026-12-24 (noise component list: 'rumble', 'floor', 'burst';
// channel standby / gainStep / compressor / gainLfo; presenceZ export). Todo until E-70e + the hooks land; then flip TODO_E70E.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { runLevelLadder } from '../../src/engine/ladder.js';
import { createEngineClient } from '../../src/engine/client.js';
import { buildPlan } from '../../src/engine/index.js';
import { armQe } from '../lib/topology.js';
import { attestedGovernor } from '../lib/attest.js';

const TODO_E70E = 'E-70e (D-060) + sim hooks (rumble/floor/burst noise, standby, gainStep, compressor, gainLfo, presenceZ) — worker-engine';
const T = { todo: TODO_E70E };
const FS = 48000, TOP = -20, NOSIG_AT = -35, NOSIG_TOL = 0.7;

// ---- the L1 room (AE): LF rumble 20–80 Hz with 1–3 Hz AM (broadband p90−p10 ≥ 10 dB over 1.5 s) plus an in-band floor A_in.
// Calibration: speaker coupling g dB → C_in(L) = L + g; A_in = −76 → m(L) = L + g + 76. L1: g = −46 → m(−50) = −20, m(−20) = +10.
const A_IN = -76;
const RUMBLE = { kind: 'rumble', bandHz: [20, 80], rmsDbfs: -70, modHz: [1, 3], depthDb: 12, seed: 24 };
const FLOOR = { kind: 'floor', bandHz: [200, 5000], rmsDbfs: A_IN, seed: 25 };
const L1_NOISE = [RUMBLE, FLOOR];
const mains = (gDb, extra = {}) => ({ delayMs: 9.0, gain: 10 ** (gDb / 20), filters: [{ type: 'hp', fHz: 90 }], tail: { rt60S: 0.5, levelDb: -12 }, ...extra });
const sub = (gDb, extra = {}) => ({ delayMs: 11.0, gain: 10 ** (gDb / 20), filters: [{ type: 'lp', fHz: 120 }, { type: 'lp', fHz: 120 }, { type: 'hp', fHz: 25 }], ...extra });
const room = (channels, noise = L1_NOISE) => ({ driftPpm: 8, noise, channels });
const gFor = (m50, aIn = A_IN) => m50 + aIn + 50;           // coupling for a wanted m(−50)

async function ladder(rm, { outs = [0], kinds = {}, hp = { 0: 100, 1: 100 }, level = TOP, speed = 20 } = {}) {
  const a = createSimAdapter({ room: rm, speed, governor: attestedGovernor() });
  await a.open(); armQe(a.governor, a.deviceKey());
  const trace = [];
  // a plan needs a main timing reference: a sub-only ladder is planned with a main ref and run on the requested outs only
  const ref = outs.some((o) => (kinds[o] ?? 'main') === 'main') ? [] : [{ out: 0, role: 'ref', kind: 'main', stimulusHpHz: 100 }];
  const plan = buildPlan({ channels: [...ref, ...outs.map((o) => ({ out: o, role: `o${o}`, kind: kinds[o] ?? 'main', ...(hp[o] ? { stimulusHpHz: hp[o] } : {}) }))] });
  try {
    const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels.filter((c) => outs.includes(c.out)), levelDbfsRms: level, onRamp: (x) => trace.push(x) });
    return { r, trace };
  } finally { await a.close(); }
}
const ch = (r, out = 0) => r.channels?.[out] ?? {};
const warn = (r) => r.warnings ?? [];
const info = (r) => r.info ?? r.infos ?? [];
const codeOf = (r) => (r.ok ? null : r.code);
const FALSE_STOPS = ['sudden-onset', 'ladder-nonlinear', 'watchdog-tripped', 'ladder-no-signal', 'noisy-room'];

// ---- L1 / L1b: owner replay -------------------------------------------------------------------------------------------
test('E-70e L1: owner replay m(−50) = −20 → no stop, present by ≤ −45, confirmed at −20 with m ≈ +10, low-margin WARNING', T, async () => {
  const { r } = await ladder(room({ 0: mains(gFor(-20)) }));
  assert.equal(r.ok, true, `no stop (${codeOf(r)}: ${r.message ?? ''})`);
  const c = ch(r);
  assert.ok(c.presenceAtDb <= -45 + 1e-9, `present by −45 (presenceAtDb ${c.presenceAtDb})`);
  assert.ok(Math.abs(c.confirmedDbfs - TOP) <= 0.7, `confirmed at the top (${c.confirmedDbfs})`);
  assert.ok(Math.abs(c.marginDb - 10) <= 3, `m ≈ +10 (${c.marginDb})`);
  assert.equal(c.slopeCheck, 'coherent');
  assert.ok(warn(r).includes('low-margin'), `low-margin is a warning at +10 ≤ m < +20 (${JSON.stringify(warn(r))})`);
  assert.ok(!warn(r).includes('late-presence'), "'late-presence' is never a warning (v1.75)");
  assert.ok(!info(r).includes('late-presence'), 'presence was at ≤ −45, so no late-presence info');
});

test('E-70e L1b: m(−50) = −15 → confirmed at −20 with m ≈ +15 (low-margin warning)', T, async () => {
  const { r } = await ladder(room({ 0: mains(gFor(-15)) }));
  assert.equal(r.ok, true, `no stop (${codeOf(r)})`);
  assert.ok(Math.abs(ch(r).marginDb - 15) <= 3, `m ≈ +15 (${ch(r).marginDb})`);
  assert.ok(warn(r).includes('low-margin'));
});

test('E-70e: late presence (first present above −40) is an INFO, never a warning (v1.75)', T, async () => {
  const { r } = await ladder(room({ 0: mains(gFor(-28)) }));    // m(−40) ≈ −18: presence only above −40 in the mains band
  assert.equal(r.ok, true, `no stop (${codeOf(r)})`);
  assert.ok(ch(r).presenceAtDb > -40, `presence above −40 (${ch(r).presenceAtDb})`);
  assert.ok(info(r).includes('late-presence'), `late-presence info (${JSON.stringify(info(r))})`);
  assert.ok(!warn(r).includes('late-presence'));
});

// ---- L2: room transients ----------------------------------------------------------------------------------------------
test('E-70e L2a: uncorrelated +20 dB bursts (0.3 s) at the −50 hold and at −45, below the absolute limits → no stop', T, async () => {
  const burst = { kind: 'burst', atS: [1.0, 9.0], durS: 0.3, gainDb: 20, seed: 26 };
  const { r } = await ladder(room({ 0: mains(gFor(-20)) }, [...L1_NOISE, burst]));
  assert.equal(r.ok, true, `no stop from room transients (${codeOf(r)}: ${r.message ?? ''})`);
});

test('E-70e L2b: the same burst above −25 dBFS RMS for ≥ 300 ms → watchdog stop (the absolute limit still works)', T, async () => {
  const burst = { kind: 'burst', atS: [9.0], durS: 0.4, rmsDbfs: -20, seed: 27 };
  const { r } = await ladder(room({ 0: mains(gFor(-20)) }, [...L1_NOISE, burst]));
  assert.notEqual(r.ok, true);
  assert.ok(['watchdog-tripped', 'mic-too-loud'].includes(codeOf(r)), `absolute mic limit (${codeOf(r)})`);
});

// ---- L3: amp auto-on, chain-gain step ---------------------------------------------------------------------------------
test('E-70e L3a: amp in standby until −45, then wakes with m = +15 → sudden-onset (emergence rule)', T, async () => {
  // m(−45) = +15 → g = 15 + A_IN + 45 = −16
  const { r } = await ladder(room({ 0: mains(-16, { standby: { belowDbfs: -45 } }) }));
  assert.equal(codeOf(r), 'sudden-onset', `emergence absent→present with m ≥ +10 at ≤ 3 dB gain rise (${codeOf(r)}: ${r.message ?? ''})`);
});

test('E-70e L3b: a +12 dB chain-gain step while present (Z ≥ 25) → sudden-onset (coherent, threshold ≈ 9 dB)', T, async () => {
  const { r } = await ladder(room({ 0: mains(gFor(0), { gainStep: { atS: 25, db: 12 } }) }));   // m(−50) = 0: present early, Z high by then
  assert.equal(codeOf(r), 'sudden-onset', `coherent sudden onset (${codeOf(r)}: ${r.message ?? ''})`);
});

test('E-70e EE-3: an emergence to 0 < m < +10 is NOT an onset (documented, accepted)', T, async () => {
  const { r } = await ladder(room({ 0: mains(5 + A_IN + 45, { standby: { belowDbfs: -45 } }) }));   // wakes at −45 with m = +5
  assert.notEqual(codeOf(r), 'sudden-onset', `no onset for a small emergence (${codeOf(r)})`);
});

// ---- L4–L8 ------------------------------------------------------------------------------------------------------------
test('E-70e L4: a tweeter-band response on the SUB output in the L1 room → unexpected-speaker at the first present check ≥ −40', T, async () => {
  const tweeterOnSub = { delayMs: 10, gain: 10 ** (gFor(-10) / 20), filters: [{ type: 'hp', fHz: 3000 }] };
  const { r } = await ladder(room({ 2: tweeterOnSub }), { outs: [2], kinds: { 2: 'sub' }, hp: { 2: 22 } });
  assert.equal(codeOf(r), 'unexpected-speaker', `${codeOf(r)}: ${r.message ?? ''}`);
  if (Number.isFinite(r.levelDbfs)) assert.ok(r.levelDbfs >= -40 - 0.7, `judged at ≥ −40 (${r.levelDbfs})`);
});

test('E-70e L5: a dead path in the L1 room → ladder-no-signal at −35 (+0.7), never earlier, never a sudden-onset/nonlinear stop', T, async () => {
  const { r, trace } = await ladder(room({}));
  assert.equal(codeOf(r), 'ladder-no-signal', `${codeOf(r)}: ${r.message ?? ''}`);
  const top = Math.max(...trace.map((x) => x.levelDbfs).filter(Number.isFinite));
  assert.ok(top >= NOSIG_AT - 1.0, `not earlier than −35 (max level ${top})`);
  assert.ok(top <= NOSIG_AT + NOSIG_TOL, `binding overshoot ≤ −35 + 0.7 (max level ${top})`);
  if (Number.isFinite(r.levelDbfs)) assert.ok(r.levelDbfs <= NOSIG_AT + NOSIG_TOL && r.levelDbfs >= NOSIG_AT - 1.0, `stop level ${r.levelDbfs}`);
});

test('E-70e L6: a 3:1 compressor above −30 dBFS output (m ≥ +20) → ladder-nonlinear before −25', T, async () => {
  const { r } = await ladder(room({ 0: mains(gFor(+5), { compressor: { thresholdDbfs: -30, ratio: 3 } }) }));   // m(−30) = +25
  assert.equal(codeOf(r), 'ladder-nonlinear', `${codeOf(r)}: ${r.message ?? ''}`);
  if (Number.isFinite(r.levelDbfs)) assert.ok(r.levelDbfs < -25, `before −25 (${r.levelDbfs})`);
});

test('E-70e L7: presence flicker (Z 12…18 dB) → no stop, the rise holds while lost and continues when present', T, async () => {
  const { r, trace } = await ladder(room({ 0: mains(gFor(-12), { gainLfo: { hz: 0.15, depthDb: 6 } }) }));
  assert.ok(!['sudden-onset', 'ladder-nonlinear'].includes(codeOf(r)), `no false stop (${codeOf(r)})`);
  assert.ok(trace.some((x) => x.phase === 'holding' || x.slopeCheck === 'holding' || x.hold === true), 'the rise held at least once while lost');
  // never rising while lost (E-70e (1))
  for (let i = 1; i < trace.length; i++) if (trace[i - 1].presence === 'lost' && trace[i].presence === 'lost')
    assert.ok(trace[i].levelDbfs <= trace[i - 1].levelDbfs + 0.05, `no rise while lost at ${trace[i].levelDbfs}`);
});

test('E-70e EE-4: repeated flicker up to the cumulative 20 s hold bound → noisy-room just before it, never an internal error', T, async () => {
  const { r } = await ladder(room({ 0: mains(gFor(-14), { gainLfo: { hz: 0.08, depthDb: 9 } }) }));
  assert.equal(codeOf(r), 'noisy-room', `${codeOf(r)}: ${r.message ?? ''}`);
  assert.ok(!/internal|TypeError|undefined/i.test(r.message ?? ''), 'a reasoned stop, not an internal error');
});

test('E-70e L8: SUB band, m(−50) = −5 in the L1 room → no false stop, presence detected, identity OK', T, async () => {
  const { r } = await ladder(room({ 2: sub(gFor(-5)) }), { outs: [2], kinds: { 2: 'sub' }, hp: { 2: 22 } });
  assert.ok(!FALSE_STOPS.includes(codeOf(r)) || r.ok, `no false stop (${codeOf(r)}: ${r.message ?? ''})`);
  assert.ok(Number.isFinite(ch(r, 2).presenceAtDb), 'presence detected');
  assert.notEqual(codeOf(r), 'unexpected-speaker');
});

// ---- regressions ------------------------------------------------------------------------------------------------------
test('E-70e regression: a loud chain (m(−50) = +25) → early stop at m ≥ +30, unchanged', T, async () => {
  const { r } = await ladder(room({ 0: mains(gFor(+25)) }));
  assert.equal(r.ok, true, `${codeOf(r)}`);
  assert.ok(ch(r).early === true || ch(r).confirmedDbfs < TOP - 1, `early stop below the top (${ch(r).confirmedDbfs})`);
  assert.ok(ch(r).marginDb >= 30 - 1, `m ≥ +30 at the early stop (${ch(r).marginDb})`);
});

test('E-70e regression: a quiet room (no rumble) → E-70c behaviour unchanged, onset/slope now coherent', T, async () => {
  const quiet = room({ 0: mains(gFor(+10)) }, [FLOOR]);
  const { r } = await ladder(quiet);
  assert.equal(r.ok, true, `${codeOf(r)}`);
  assert.equal(ch(r).slopeCheck, 'coherent');
  assert.ok(!warn(r).includes('noisy-room'));
});

// ---- EE-1: the relaxations are ladder-only (real since worker-engine's EE-1, 2026-12-24) --------------------------------------
// In the D-060 live noise (the L1 room's noise list isn't built); gainStep counts from EACH program's start, so it is armed only
// after the ladder confirmed — it then hits the measurement / the forged program alone.
const EE1_NOISE = { kind: 'modulated', rmsDbfs: -72, color: 'pink', modHz: 1, depthDb: 9, seed: 24 };
async function ee1(fn) {
  const { pinkProgram } = await import('../../src/engine/index.js');
  const rm = { driftPpm: 8, noise: EE1_NOISE, channels: { 0: mains(-46) } };
  const a = createSimAdapter({ room: rm, speed: 5, governor: attestedGovernor() });
  await a.open(); armQe(a.governor, a.deviceKey());
  const errs = []; a.on('error', (e) => errs.push(e.code));
  try {
    const plan = buildPlan({ channels: [{ out: 0, role: 'o0', kind: 'main', stimulusHpHz: 100 }] });
    const lad = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels, levelDbfsRms: TOP });
    assert.equal(lad.ok, true, `ladder confirmed first (${lad.code})`);
    rm.channels[0].gainStep = { atS: 6, db: 12 };
    const p = pinkProgram({ out: 0, levelDbfsRms: lad.channels[0].confirmedDbfs, durationS: 15, sampleRate: FS, stimulusHpHz: 100 });
    return await fn({ a, lad, p, errs });
  } finally { await a.close(); }
}
test('E-70e EE-1a: a MEASUREMENT program with a +12 dB chain step still trips the relative watchdog (c)', async () => {
  await ee1(async ({ a, lad, p, errs }) => {
    await a.governor.pullChainAttestation?.();
    const end = await a.play(p, { ladder: lad.handle }).done;
    assert.ok(errs.includes('watchdog-tripped') || end === 'stopped', `(c) stopped it (errors ${errs}, end ${end})`);
  });
});
test('E-70e EE-1b: a non-ladder provenance can\'t obtain the ladder suspension (no caller flag reaches the gate)', async () => {
  await ee1(async ({ a, lad, p, errs }) => {
    for (const forged of [{ ladderSuspension: true }, { relaxWatchdog: true }, { kind: 'ladder' }, { relativeWatch: false }]) {
      errs.length = 0;
      await a.governor.pullChainAttestation?.();
      let pb = null;
      try { pb = a.play({ ...p, ...forged }, { ladder: lad.handle, ...forged }); } catch { continue; }   // refused outright is fine too
      assert.equal(typeof pb.setRelativeWatch, 'undefined', `forged ${JSON.stringify(forged)}: no setRelativeWatch on a non-ladder playback`);
      const end = await pb.done;
      assert.ok(errs.includes('watchdog-tripped') || end === 'stopped', `forged ${JSON.stringify(forged)}: (c) still active (errors ${errs}, end ${end})`);
      a.governor.disarm?.('test'); armQe(a.governor, a.deviceKey());
    }
  });
});

// ---- EE-2: the Z distribution with the speaker MUTED ----------------------------------------------------------------------
test('E-70e EE-2: muted speaker in the L1 room — Z over ≥ 1000 windows, mains and sub, 2 s and 4 s: max ≈ 13–13.5 dB, false-present (2 consecutive ≥ 15) ≤ 1e−4', T, async () => {
  const sim = await import('../../src/engine/io/sim-room.js');
  const { presenceZ } = await import('../../src/engine/ladder.js').then((m) => (m.presenceZ ? m : import('../../src/engine/presence.js')));
  assert.equal(typeof presenceZ, 'function', 'HOOK: presenceZ export');
  const r = new sim.SimRoom(room({}), FS);
  const stim = (await import('../../src/engine/index.js')).pinkProgram({ out: 0, levelDbfsRms: -35, durationS: 4, sampleRate: FS }).channels?.[0];
  const report = {};
  for (const band of ['mains', 'sub']) for (const windowS of [2, 4]) {
    const n = 1000, zs = [];
    for (let k = 0; k < n; k++) zs.push(presenceZ({ mic: r.renderNoise(windowS * FS, k), stimulus: stim, fs: FS, band, windowS, maxLagS: 1.5 }));
    zs.sort((x, y) => x - y);
    const p999 = zs[Math.floor(0.999 * (n - 1))], max = zs[n - 1];
    const above = zs.filter((z) => z >= 15).length / n;
    report[`${band}/${windowS}s`] = { p999: +p999.toFixed(2), max: +max.toFixed(2), above15: above };
    assert.ok(max <= 14.5, `${band} ${windowS} s: max Z ${max.toFixed(2)} (expected ≈ 13–13.5)`);
    assert.ok(above * above <= 1e-4, `${band} ${windowS} s: false-present rate with 2 consecutive checks ≤ 1e−4 (single ${above})`);
  }
  console.log('EE-2 Z distribution (muted):', JSON.stringify(report));
});
