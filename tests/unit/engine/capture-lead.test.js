// Live D1 (2026-12-23): "capture-gap: capture started late: first chunk at 244173952 > start 244173152" on the real WebAudio
// adapter during the ladder. Root cause: "as soon as possible" captures started only 50 ms ahead of ctx.currentTime as the
// main thread sees it, while the audio thread runs ahead by up to a device buffer plus the message delay (≥ 67 ms seen).
// Fix: every such capture starts CAPTURE_LEAD_S (0.3 s, the playback lead) ahead; the WebAudio adapter refuses a start
// closer than CAPTURE_MIN_LEAD_S up front; a late registration is reported as 'capture-late' (not a dropout).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { recordRoomNoise } from '../../../src/engine/roomnoise.js';
import { runMeasurement } from '../../../src/engine/measure.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { CaptureAssembler } from '../../../src/engine/io/capture-assembler.js';
import { CAPTURE_LEAD_S, CAPTURE_MIN_LEAD_S } from '../../../src/engine/io/gate-constants.js';
import { confirmedPlan } from './_ladder.js';

const fs = 48000;
const opened = [];
after(async () => { for (const a of opened) await a.close(); });
async function sim(latencyS, speed = 50) {
  // CL-2 (AD §41): deterministic — the sim clock is stable within a task (like AudioContext.currentTime), so a start
  // computed and registered in the same task keeps its exact lead under any load and any speed
  const a = createSimAdapter({ room: 'ideal', speed, captureLatencyS: latencyS }); opened.push(a);
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  return a;
}
const client = createEngineClient({ mode: 'inline' });

test('D1 reproduced: a capture 50 ms ahead with a 67 ms late registration → capture-late (not capture-gap)', async () => {
  const a = await sim(0.0667);
  const { port1, port2 } = new MessageChannel();
  const p = client.capture(a.nowFrame() + Math.round(0.05 * fs), fs, port1);
  a.capture(a.nowFrame() + Math.round(0.05 * fs), fs, port2);
  await assert.rejects(p, (e) => e.code === 'capture-late' && /started late/.test(e.message));
});

test('D1 fixed: with the same 67 ms (and 250 ms) late registration the ladder, room noise and a measurement all capture', async () => {
  for (const lat of [0.0667, 0.25]) {
    const a = await sim(lat, 200);
    const plan = buildPlan({ channels: [{ out: 0, role: 'L' }, { out: 1, role: 'R' }], blocks: 1 });
    const lad = await runLevelLadder({ adapter: a, client, channels: plan.channels });
    assert.ok(lad.ok, `ladder at ${lat * 1000} ms: ${lad.code} ${lad.message}`);
    const rn = await recordRoomNoise({ adapter: a, client, durationS: 2 });
    assert.ok(rn.ok, `room noise: ${rn.code} ${rn.message}`);
    const m = await runMeasurement({ adapter: a, client, plan: confirmedPlan(lad.handle, { channels: plan.channels, blocks: 1 }), ladder: lad.handle, interim: false });   // E-90: at the confirmed levels
    assert.equal(m.status, 'ok', `measurement: ${JSON.stringify(m.analysis.errors)}`);
  }
  assert.ok(CAPTURE_LEAD_S >= 2 * CAPTURE_MIN_LEAD_S && CAPTURE_MIN_LEAD_S >= 0.1);
});

test('D1: the assembler names a late first chunk capture-late; a later hole stays capture-gap', () => {
  const late = new CaptureAssembler(1000, 4096);
  assert.throws(() => late.push(1800, new Float32Array(4096)), (e) => e.code === 'capture-late' && /800 frames/.test(e.message));
  const gap = new CaptureAssembler(1000, 8192);
  gap.push(0, new Float32Array(4096));
  assert.throws(() => gap.push(4100, new Float32Array(4096)), (e) => e.code === 'capture-gap');
});

test('D1 static: no "as soon as possible" capture starts closer than CAPTURE_LEAD_S; WebAudio refuses < CAPTURE_MIN_LEAD_S; the worklet reports registered-late', () => {
  const src = (p) => readFileSync(new URL(`../../../src/engine/${p}`, import.meta.url), 'utf8');
  for (const f of ['ladder.js', 'roomnoise.js']) {
    const s = src(f);
    assert.doesNotMatch(s, /captureWindow\(adapter, client, adapter\.nowFrame\(\) \+ Math\.round\(0\.0\d/, `${f}: a capture ${'<'} 0.1 s ahead`);
    assert.doesNotMatch(s, /nowFrame\(\) \+ Math\.round\(0\.[0-2]\d* \* fs\)/, `${f}: a start < 0.3 s ahead`);
  }
  const wa = src('io/webaudio.js'), cap = wa.slice(wa.indexOf('    capture(startFrame, nFrames, port) {'), wa.indexOf('    meter(cb) {'));
  assert.ok(cap.indexOf('CAPTURE_MIN_LEAD_S') >= 0 && cap.indexOf("'capture-late'") < cap.indexOf('s.capture.port.postMessage'), 'refuse before registering');
  assert.match(src('io/capture-worklet.js'), /reason: 'registered-late'/);
  // the measurement registers its captures BEFORE play() (the governor check of a long program blocks the main thread)
  const ms = src('measure.js');
  assert.ok(ms.indexOf('adapter.capture(capStart') < ms.indexOf('playback = adapter.play(program'), 'measurement: capture before play');
});

test('CL-1 (AD §41): an aborted measurement / ladder / room noise leaves no capture running', async () => {
  const a = await sim(0, 50);
  const plan = buildPlan({ channels: [{ out: 0, role: 'L' }], blocks: 1 });
  const lad = await runLevelLadder({ adapter: a, client, channels: plan.channels });
  assert.ok(lad.ok);
  const ac = new AbortController();
  const p = runMeasurement({ adapter: a, client, plan: confirmedPlan(lad.handle, { channels: plan.channels, blocks: 1 }), ladder: lad.handle, interim: false, signal: ac.signal });
  await new Promise((r) => setTimeout(r, 100)); ac.abort();
  assert.equal((await p).status, 'aborted');
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(a.activeCaptureCount, 0, 'measurement capture ended');
  const ac2 = new AbortController();
  const lp = runLevelLadder({ adapter: a, client, channels: plan.channels, signal: ac2.signal });
  await new Promise((r) => setTimeout(r, 30)); ac2.abort();   // E-90: the early-stopping ladder is short at speed 50
  assert.equal((await lp).ok, false);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(a.activeCaptureCount, 0, 'ladder capture ended');
  const ac3 = new AbortController();
  const rp = recordRoomNoise({ adapter: a, client, durationS: 5, signal: ac3.signal });
  await new Promise((r) => setTimeout(r, 20)); ac3.abort();
  assert.equal((await rp).ok, false);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(a.activeCaptureCount, 0, 'room-noise capture ended');
  // WebAudio: the worklet 'end' carries the capture id (never ends a newer capture)
  const wl = readFileSync(new URL('../../../src/engine/io/capture-worklet.js', import.meta.url), 'utf8');
  assert.match(wl, /data\.id === undefined \|\| data\.id === k/);   // several streams since 2026-12-25: each ended by its own id
  const ms = readFileSync(new URL('../../../src/engine/measure.js', import.meta.url), 'utf8');
  assert.match(ms.slice(ms.indexOf('const abort = '), ms.indexOf('const offErr')), /cap\?\.end\?\.\(\)/);
});
