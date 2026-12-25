// Live hotfix 3 (2026-12-24, D-062; AD pre-criteria): an absolute mic limit (mic-rms-abs / peak, the silent-mic rule) that
// the room exceeds while NO program plays (idle, or the ladder waiting between programs) never trips or disarms. "Playing"
// = from the gate's arm for the program to its scheduled end + fade + the max chain latency (1.5 s); continuations extend
// it. While playing, every rule judges as before. Idle levels are still measured (telemetry probe).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GateCore } from '../../../src/engine/io/gate-core.js';
import { WATCHDOG_IDLE_TAIL_S, GATE_FADE_MS } from '../../../src/engine/io/gate-constants.js';

const fs = 48000, Q = 128, lin = (db) => Math.pow(10, db / 20);
const loud = (g, t) => g.micQuantum(Q * lin(-15) ** 2, lin(-8), Q, t);   // a door slam: RMS −15, peak −8 dBFS (> −25 / −10)

test('hotfix 3: a loud room AFTER the program (+ fade + 1.5 s) → no trip, still measured; DURING it → trip as before', () => {
  const g = new GateCore(fs);
  g.arm(0); g.heartbeat(0);
  const endS = 10 + GATE_FADE_MS / 1000 + WATCHDOG_IDLE_TAIL_S;            // the adapter's 'active-until' for a 10 s program
  g.activeUntil(endS);
  let t = endS + 0.01;
  for (let i = 0; i < 200; i++) { t += Q / fs; g.heartbeat(t); loud(g, t); }
  assert.equal(g.tripped, false, 'idle room noise never trips');
  assert.ok(g.wd.rms300Dbfs() > -20, `measured ${g.wd.rms300Dbfs()}`);
  // silent mic while idle (rule d): no trip either
  for (let i = 0; i < 2000; i++) { t += Q / fs; g.heartbeat(t); g.micQuantum(0, 0, Q, t); g.healthy(t); }
  assert.equal(g.tripped, false, 'no silent-mic trip while idle');
  // the next program: arm again → judged until its own end
  const g2 = new GateCore(fs);
  g2.arm(0); g2.heartbeat(0); g2.activeUntil(endS);
  let t2 = 5;
  for (let i = 0; i < 200 && !g2.tripped; i++) { t2 += Q / fs; g2.heartbeat(t2); loud(g2, t2); }
  assert.equal(g2.tripped, true, 'while playing, the absolute limits trip as before');
});

test('hotfix 3: within the 1.5 s chain-latency tail the rules still judge; a continuation extends, never shortens', () => {
  const g = new GateCore(fs);
  g.arm(0); g.heartbeat(0); g.activeUntil(12); g.activeUntil(11);         // 11 does not shorten it
  let t = 11.5;
  for (let i = 0; i < 200 && !g.tripped; i++) { t += Q / fs; g.heartbeat(t); loud(g, t); }
  assert.equal(g.tripped, true, 'still judged before 12 s');
  const h = new GateCore(fs);
  h.arm(0); h.heartbeat(0);                                                 // no active-until yet → judged (fail-safe)
  let u = 100;
  for (let i = 0; i < 200 && !h.tripped; i++) { u += Q / fs; h.heartbeat(u); loud(h, u); }
  assert.equal(h.tripped, true, 'without an end the watchdog judges (fail-safe)');
});

test('hotfix 3 (static): the WebAudio adapter posts active-until for every scheduled chunk; the worklet forwards it', () => {
  const wa = readFileSync(new URL('../../../src/engine/io/webaudio.js', import.meta.url), 'utf8');
  const sc = wa.slice(wa.indexOf('function scheduleChunk('), wa.indexOf('function scheduleChunk(') + 3000);
  assert.match(sc, /type: 'active-until', atS: t0 \+ n \/ FS \+ GATE_FADE_MS \/ 1000 \+ WATCHDOG_IDLE_TAIL_S/);
  assert.match(readFileSync(new URL('../../../src/engine/io/gate-worklet.js', import.meta.url), 'utf8'), /'active-until'\) this\.core\.activeUntil\(data\.atS\)/);
});
