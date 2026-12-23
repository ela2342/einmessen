// Gate core (dead-man switch, AD A-1): trips without heartbeat within GATE_TRIP_MS + fade + one quantum; latched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GateCore } from '../../../src/engine/io/gate-core.js';
import { GATE_HEARTBEAT_MS, GATE_TRIP_MS, GATE_FADE_MS } from '../../../src/engine/io/gate-constants.js';

const fs = 48000, Q = 128;
function run(core, fromS, toS, heartbeat, record) {
  const input = [new Float32Array(Q).fill(0.1)];
  let nextHb = fromS;
  for (let t = fromS; t < toS; t += Q / fs) {
    if (heartbeat && t >= nextHb) { core.heartbeat(t); nextHb += GATE_HEARTBEAT_MS / 1000; }
    const out = [new Float32Array(Q)];
    core.micQuantum(Q * 1e-8, 2e-4, Q, t);                              // quiet mic (−80 dBFS): the watchdog stays calm
    core.process(input, out, t);
    record?.push([t, out[0][Q - 1]]);
  }
}

test('gate: passes when armed + heartbeat; mutes within trip + fade + 1 quantum after the main thread blocks; latched', () => {
  const g = new GateCore(fs), rec = [];
  run(g, 0, 0.5, true, rec);                     // not armed → silent
  assert.equal(rec.at(-1)[1], 0);
  g.arm(0.5);
  run(g, 0.5, 1.0, true, rec);
  assert.ok(Math.abs(rec.at(-1)[1] - 0.1) < 1e-7, 'passes while healthy');
  const blockAt = 1.0;
  run(g, 1.0, 3.0, false, rec);                  // 2 s main-thread block: no heartbeats
  const limit = blockAt + (GATE_TRIP_MS + GATE_FADE_MS) / 1000 + Q / fs;
  const firstSilent = rec.find(([t, v]) => t > blockAt && v === 0)[0];
  assert.ok(firstSilent <= limit, `muted at ${firstSilent}, limit ${limit}`);
  run(g, 3.0, 3.5, true, rec);                   // heartbeats resume → still muted (latched)
  assert.equal(rec.at(-1)[1], 0, 'latched until re-armed');
  assert.ok(g.takeEvents().some((e) => e.type === 'tripped' && e.reason === 'heartbeat-missed'));
  g.arm(3.5); run(g, 3.5, 3.7, true, rec);
  assert.ok(rec.at(-1)[1] > 0.099, 're-armed');
  g.stop('esc'); run(g, 3.7, 3.7 + GATE_FADE_MS / 1000 + 2 * Q / fs, true, rec);
  assert.equal(rec.at(-1)[1], 0, 'STOP fades to 0 within 50 ms');
});
