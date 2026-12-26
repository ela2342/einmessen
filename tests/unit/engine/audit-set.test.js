// Audit set (team-lead, owner 2026-12-26: "a warning never blocks the next step"), the parts without their own test file:
//  - the watchdog's rule (c) judges only from the programme's start + output latency (live 10:11:17: it stopped a live TF
//    151 ms before its first sample on room sound); (a)/(b) stay always on; the trip carries its own expectation;
//  - drift not determinable → the best estimate and the note drift-uncertain; arrival spread → a note;
//  - contracts: validateDesignResult accepts alignment null and an empty rolloffModel; the new take notes are codes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Watchdog } from '../../../src/engine/io/watchdog.js';
import { GateCore } from '../../../src/engine/io/gate-core.js';
import { decodeGolden } from '../../../src/contracts/golden-codec.js';
import { validateDesignResult } from '../../../src/contracts/design.js';
import { MEASUREMENT_WARNINGS, MEASUREMENT_CODES } from '../../../src/contracts/measurement.js';

const fs = 48000, Q = 128;
const quantum = (dbfs) => { const a = Math.pow(10, dbfs / 20); return { s: a * a * Q, p: a * 1.4, n: Q }; };
function feed(w, fromS, toS, dbfs) {
  const q = quantum(dbfs);
  for (let t = fromS; t + Q / fs <= toS + 1e-12; t += Q / fs) { const r = w.quantum(q.s, q.p, q.n, t + Q / fs); if (r) return { r, t: t + Q / fs }; }   // t: the quantum's end (its audio time)
  return null;
}

test('watchdog (c): loud room sound before the programme\'s start (+ output latency) never trips (c); the same after the start does', () => {
  const w = new Watchdog(fs); w.arm(0); w.expect(-60); w.setRelativeFrom(0.3);   // the programme's first sample + latency at 0.3 s
  assert.equal(feed(w, 0, 0.3, -40), null, 'room/voice at −40 dBFS (≫ −60 + 10) before the start: einmessen plays nothing yet');
  const after = feed(w, 0.3, 1.0, -40);
  assert.ok(after && after.r === 'mic-rms-expected' && after.t >= 0.3 - 1e-9, JSON.stringify(after));
  // (a) and (b) are judged before the start too
  const b = new Watchdog(fs); b.arm(0); b.expect(-60); b.setRelativeFrom(5);
  assert.equal(feed(b, 0, 1, -20)?.r, 'mic-rms-abs');
  // re-arming (every play) resets it: a new programme's start is its own
  const c = new Watchdog(fs); c.arm(0); c.setRelativeFrom(10); c.arm(1); c.expect(-60);
  assert.equal(c.relativeFromS, -Infinity);
});

test('gate: the watchdog trip event carries the expectation and the measured RMS at the trip; relative-from via the core', () => {
  const g = new GateCore(fs); g.arm(0); g.expect(-60); g.relativeFrom(0.2);
  const q = quantum(-40);
  for (let t = 0; t < 1; t += Q / fs) { g.heartbeat(t); g.micQuantum(q.s, q.p, q.n, t + Q / fs); }
  const tr = g.takeEvents().find((e) => e.type === 'tripped');
  assert.equal(tr.reason, 'watchdog:mic-rms-expected');
  assert.ok(Math.abs(tr.expectedDbfs + 60) < 1e-9 && tr.measuredDbfs > -41 && tr.measuredDbfs < -39 && tr.atS >= 0.2 && tr.relativeFromS === 0.2, JSON.stringify(tr));
});

test('contracts: a design with no aligned pair (alignment null) and the full-range design (empty rolloffModel) validate; another empty curve does not', () => {
  const load = () => decodeGolden(JSON.parse(readFileSync(new URL('../../../src/contracts/golden/design-result.json', import.meta.url), 'utf8')));
  const a = load(); a.alignment = null;
  assert.ok(validateDesignResult(a).ok, validateDesignResult(a).errors?.join('\n'));
  const r = load(); r.curves.rolloffModel = new Float32Array(0);
  assert.ok(validateDesignResult(r).ok, validateDesignResult(r).errors?.join('\n'));
  const bad = load(); bad.curves.target = new Float32Array(0);
  assert.equal(validateDesignResult(bad).ok, false);
});

test('contracts: the former errors are take notes (warnings); the deleted stops stay readable in stored takes', () => {
  for (const w of ['input-clipping', 'arrival-spread', 'drift-uncertain', 'chain-louder-than-ladder', 'position-check-missing']) assert.ok(w in MEASUREMENT_WARNINGS, w);
  for (const old of ['position-much-louder', 'position-watch-failed', 'chain-changed-since-ladder', 'no-valid-drift-channel', 'drift-not-determinable']) assert.ok(old in MEASUREMENT_CODES, old);
});

test('rule (c) starts at the first ARRIVAL: the ladder records each output\'s measured output → mic lag, the watch gives the earliest among the playing outputs', async () => {
  const { createSimAdapter } = await import('../../../src/engine/io/sim.js');
  const { simpleTopology } = await import('../../../src/engine/io/topology-guard.js');
  const { resolveLadderWatch } = await import('../../../src/engine/ladder.js');
  const { withLadder, confirmedPlan } = await import('./_ladder.js');
  const a = createSimAdapter({ room: 'default', speed: 20 });
  try {
    await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }]) });
    const chans = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }];
    const ladder = await withLadder(a, chans);
    const plan = confirmedPlan(ladder, { channels: chans });
    const w = resolveLadderWatch(ladder, { signalType: 'multinoise', provenance: { kind: 'plan', plan } }, a);   // reads the plan only
    assert.ok(Number.isFinite(w.arrivalS) && w.arrivalS > 0 && w.arrivalS < 1.5, `arrivalS ${w.arrivalS}`);
    // a watchdog started at that arrival: room sound inside [t0, t0 + arrival) never trips (c)
    const wd = new Watchdog(fs); wd.arm(0); wd.expect(-60); wd.setRelativeFrom(0.3 + w.arrivalS);
    assert.equal(feed(wd, 0, 0.3 + w.arrivalS, -40), null);
  } finally { await a.close(); }
});
