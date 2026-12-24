// D-059 (owner): live telemetry — a pure observer, ≈ 4 records/s while audio is open, JSON-safe, every number agents need.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createTelemetry, TELEMETRY_VERSION, outputLevelsAt } from '../../../src/engine/telemetry.js';
import { tReset } from '../../../src/engine/telemetry-bus.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { RAMP_ROOM } from './_ladder.js';

const fs = 48000, client = createEngineClient({ mode: 'inline' });
const opened = [];
after(async () => { for (const a of opened) await a.close(); });
async function sim(speed = 20) { const a = createSimAdapter({ room: RAMP_ROOM, speed }); opened.push(a); await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() }); return a; }
const ladder = (a) => runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }] }).channels });

test('D-059: records ≈ 4/s, JSON-safe (no NaN/∞), versioned; output level, ladder (coherent, delay, presence), ambient, mic, watchdog, gate and stops are all there', async () => {
  tReset();
  const a = await sim(5);
  const tel = createTelemetry({ adapter: a, periodMs: 250 });
  const recs = [];
  tel.subscribe((r) => recs.push(r));
  const t0 = Date.now();
  const r = await ladder(a);
  const dt = (Date.now() - t0) / 1000;
  await new Promise((res) => setTimeout(res, 300));
  tel.close();
  assert.ok(r.ok, `${r.code} ${r.message}`);
  assert.ok(recs.length >= 3.5 * dt * 0.8 && recs.length <= 4 * dt + 3, `${recs.length} records in ${dt.toFixed(1)} s`);
  for (const x of recs) {
    assert.equal(x.v, TELEMETRY_VERSION);
    assert.deepEqual(JSON.parse(JSON.stringify(x)), x, 'JSON round trip is lossless (plain, finite or null)');
  }
  const during = recs.filter((x) => x.outputs['0']);
  assert.ok(during.length > 5, 'output levels while playing');
  assert.ok(during.every((x) => x.outputs['0'].levelDbfs <= -35 + 1e-6 && x.outputs['0'].levelDbfs >= -50.5 && x.outputs['0'].kind === 'pink'));
  const lad = recs.map((x) => x.ladder).filter(Boolean);
  assert.ok(lad.some((l) => Number.isFinite(l.coherentDbfs) && l.present === true && Number.isFinite(l.delayMs) && Number.isFinite(l.inBandDbfs)), 'ladder: coherent level, presence, delay');
  assert.ok(recs.some((x) => x.ambient && Number.isFinite(x.ambient.rmsDbfs)), 'room noise');
  assert.ok(recs.some((x) => Number.isFinite(x.mic.rmsDbfs)), 'mic RMS');
  assert.ok(recs.some((x) => x.watchdog && x.watchdog.expectedDbfs !== null && Number.isFinite(x.watchdog.measuredDbfs) && Number.isFinite(x.watchdog.marginDb)), 'watchdog expected vs measured');
  assert.ok(recs.some((x) => x.gate && x.gate.armed === true), 'gate state');
  const ev = recs.flatMap((x) => x.events);
  assert.ok(ev.some((e) => e.kind === 'ladder-channel' && e.out === 0) && ev.some((e) => e.kind === 'ladder-done'), 'ladder verdicts');
  assert.ok(ev.some((e) => e.kind === 'program-end'));
});

test('D-059: the output level follows the applied envelope (ramp summary + hold) within 0.05 dB of the sim oracle', async () => {
  const a = await sim(20);
  const evs = []; a.on('playing', (e) => { if (e.playing) evs.push(e); });
  const { pinkProgram } = await import('../../../src/engine/io/adapter.js');
  const { withLadder } = await import('./_ladder.js');
  const lad = await withLadder(a, [{ out: 0, kind: 'main' }]);
  const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: -35, durationS: 2 }), { ladder: lad });
  const e = evs[evs.length - 1], prog = { ...e, id: 1, stopFrame: null, hold: null };
  for (const f of [pb.startFrame + 4800, pb.startFrame + 5 * fs, pb.startFrame + 20 * fs]) {
    const got = outputLevelsAt(prog, f, fs)['0'].levelDbfs, want = -35 + 20 * Math.log10(a.outputGainAt(f));
    assert.ok(Math.abs(got - want) < 0.05, `frame +${(f - pb.startFrame) / fs} s: ${got} vs ${want}`);
  }
  prog.hold = { levelDbfs: -45, atFrame: pb.startFrame + 10 * fs };
  assert.equal(outputLevelsAt(prog, pb.startFrame + 20 * fs, fs)['0'].levelDbfs, -45);
  pb.stop(); await pb.done;
});

test('D-059 no back-channel: a throwing / mutating / slow subscriber changes nothing — the ladder result is identical with and without telemetry', async () => {
  tReset();
  const a1 = await sim(200); const r1 = await ladder(a1);
  const a2 = await sim(200);
  const tel = createTelemetry({ adapter: a2, periodMs: 50 });
  tel.subscribe(() => { throw new Error('boom'); });
  tel.subscribe((r) => { r.outputs = null; r.audio.armed = false; for (let i = 0; i < 1e5; i++); });
  const r2 = await ladder(a2);
  tel.close();
  assert.ok(r1.ok && r2.ok);
  assert.equal(r2.summary.channels[0].confirmedDbfs, r1.summary.channels[0].confirmedDbfs);
  assert.equal(r2.channels[0].marginDb, r1.channels[0].marginDb);
  assert.equal(a2.governor.armed, true);
});

test('D-059 static: telemetry only observes — no state-changing calls in telemetry.js / telemetry-bus.js; only telemetry.js reads the bus', () => {
  const src = (p) => readFileSync(new URL(`../../../src/engine/${p}`, import.meta.url), 'utf8');
  const strip = (s) => s.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const f of ['telemetry.js', 'telemetry-bus.js']) {
    const s = strip(src(f));
    for (const re of [/\.play\(/, /\.stop\(/, /stopAll\(/, /\.arm\(/, /disarm\(/, /attestChain\(/, /pullChainAttestation\(/, /setTopology\(/, /setFeedMap\(/, /\.capture\(/, /holdAt\(/, /extend\(/, /\.open\(/, /\.close\(\)/, /check\(/])
      assert.doesNotMatch(s, re, `${f}: ${re}`);
  }
  const walk = (d) => readdirSync(d).flatMap((n) => { const p = `${d}/${n}`; return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : []; });
  const root = new URL('../../../src/', import.meta.url).pathname;
  for (const p of walk(root)) {
    if (p.endsWith('/engine/telemetry.js') || p.endsWith('/engine/telemetry-bus.js')) continue;
    assert.doesNotMatch(readFileSync(p, 'utf8'), /\btRead\b/, `${p} must not read the telemetry bus`);
  }
});
