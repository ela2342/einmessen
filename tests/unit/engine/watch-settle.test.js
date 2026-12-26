// team-lead 2026-12-25 (an unexplained hung sim run on the merged tree): runMeasurement awaits the S2 position watch after
// the analysis — that wait must always settle. A throwing check ends the watch (result settles, flagged), an abort during
// the post-take phase settles the measurement at once, and runMeasurement never waits on the watch longer than a bound.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startPositionWatch } from '../../../src/engine/position-watch.js';
import { pinkProgram } from '../../../src/engine/io/adapter.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runMeasurement } from '../../../src/engine/measure.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { freezeLayout } from '../../../src/engine/io/layout-player-core.js';
// BUG-095 (B): the watch reads the PLAYED view (layouts); a built pink program as one layout (its buffer as the period)
const played = (p) => ({ sampleRate: p.sampleRate, periodSamples: p.periodSamples, playFrames: p.playFrames, levelDbfsRms: p.levelDbfsRms, preambleFrames: 0,
  layouts: new Map([...p.buffers].map(([o, b]) => [o, freezeLayout({ period: b, phase: 0, frames: b.length, segments: [{ start: 0, end: b.length, gain: 1 }] })])) });
import { withLadder, confirmedPlan } from './_ladder.js';

/** a stand-in adapter whose capture streams zeros in 4096-frame chunks */
function fakeAdapter() {
  return { capture(startFrame, nFrames, port) {
    let f = 0; const tick = () => { if (f >= nFrames) return; const n = Math.min(4096, nFrames - f); port.postMessage({ type: 'chunk', frame: startFrame + f, data: new Float32Array(n) }); f += n; setTimeout(tick, 0); };
    setTimeout(tick, 0); return { done: Promise.resolve(), end() {} };
  } };
}

test('a throwing check ends the watch: result settles (evaluated false, error recorded), never hangs', async () => {
  const program = pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 6 });
  const refs = { 0: { kind: 'main', bandHz: [200, 5000], windowS: 2, coherentDbfs: -70, coherentZDb: 30, confirmedDbfs: -50, zSlope: 20, zConfirm: 25 } };
  const w = startPositionWatch({ adapter: fakeAdapter(), refs, program: played(program), playback: { preambleFrames: 0, envelope: null }, startFrame: 0,
    onTrip: () => {}, onEvent: () => { throw new Error('boom'); } });
  const r = await Promise.race([w.result, new Promise((res) => setTimeout(() => res('TIMEOUT'), 3000))]);
  assert.notEqual(r, 'TIMEOUT', 'the watch result never settled');
  assert.equal(r.evaluated, false); assert.match(r.error, /boom/);
});

test('an abort in the post-take phase (analysis / position watch / chain check) settles the measurement within 1 s', async () => {
  const chans = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }];
  const adapter = createSimAdapter({ room: 'default', speed: 50 });
  try {
    await adapter.open(); adapter.governor.arm(adapter.deviceKey(), { topology: simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }]) });
    const ladder = await withLadder(adapter, chans);
    const ac = new AbortController();
    let abortedAt = null;
    const m = await runMeasurement({ adapter, ladder, client: createEngineClient({ mode: 'inline' }), plan: confirmedPlan(ladder, { channels: chans }), interim: false, signal: ac.signal,
      onProgress: (p) => { if (p.phase === 'analysing' && abortedAt === null) setTimeout(() => { abortedAt = performance.now(); ac.abort(); }, 0); } });
    const settled = performance.now();
    assert.ok(abortedAt !== null, 'the abort fired');
    assert.ok(settled - abortedAt < 1000, `settled ${(settled - abortedAt).toFixed(0)} ms after the abort`);
    assert.ok(['aborted', 'ok'].includes(m.status), m.status);
  } finally { await adapter.close(); }
});

test('AD §106 WS-A: a check that throws while the program plays → stopped at once: position-watch-failed, latched', async () => {
  const chans = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }];
  const adapter = createSimAdapter({ room: 'default', speed: 20 });
  try {
    await adapter.open(); adapter.governor.arm(adapter.deviceKey(), { topology: simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }]) });
    const ladder = await withLadder(adapter, chans);
    let n = 0, thrownAt = null;
    const m = await runMeasurement({ adapter, ladder, client: createEngineClient({ mode: 'inline' }), plan: confirmedPlan(ladder, { channels: chans }), interim: false,
      testHooks: { positionWatchOnEvent: () => { if (++n === 2) { thrownAt = adapter.nowFrame(); throw new Error('injected'); } } } });   // owner: no measurement ramp any more — any watch check
    assert.ok(thrownAt !== null, 'the injected failure happened while the program played');
    assert.equal(m.status, 'aborted');
    assert.deepEqual(m.analysis.errors, ['position-watch-failed'], JSON.stringify(m.analysis));
    assert.equal(adapter.governor.armed, false, 'latched like a watchdog trip');
    assert.ok(adapter.lastPlayback.stopFrame !== null && adapter.lastPlayback.stopFrame - thrownAt < 0.5 * 48000, `stopped ${((adapter.lastPlayback.stopFrame - thrownAt) / 48000).toFixed(2)} s after the failure`);
  } finally { await adapter.close(); }
});

test("AD §106 WS-B: a watch that doesn't finish is cancelled after the bound → take unverified ('position-check-missing'), never 'ok, verified'", async () => {
  const chans = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }];
  const adapter = createSimAdapter({ room: 'default', speed: 50 });
  try {
    await adapter.open(); adapter.governor.arm(adapter.deviceKey(), { topology: simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }]) });
    const ladder = await withLadder(adapter, chans);
    const t0 = performance.now();
    const m = await runMeasurement({ adapter, ladder, client: createEngineClient({ mode: 'inline' }), plan: confirmedPlan(ladder, { channels: chans }), interim: false,
      testHooks: { positionWatchHoldOpen: true, watchSettleMs: 200 } });
    assert.ok(performance.now() - t0 < 60000);
    assert.equal(m.analysis.verification, 'unverified');
    assert.ok(m.analysis.verificationReasons.includes('position-check-missing'), JSON.stringify(m.analysis.verificationReasons));
    assert.ok(m.analysis.warnings.includes('position-check-missing'));
  } finally { await adapter.close(); }
});

test('AD §106 WS-C: a take shorter than one sub window (no full window at the run level) → not evaluated, error names it', async () => {
  const program = pinkProgram({ out: 2, levelDbfsRms: -50, durationS: 3 });          // 3 s < the sub's 4 s window
  const refs = { 2: { kind: 'sub', bandHz: [40, 120], windowS: 4, coherentDbfs: -70, coherentZDb: 20, confirmedDbfs: -50, zSlope: 16.5, zConfirm: 16.5 } };
  const w = startPositionWatch({ adapter: fakeAdapter(), refs, program: played(program), playback: { preambleFrames: 0, envelope: null, done: Promise.resolve() }, startFrame: 0, onTrip: () => {} });
  const r = await Promise.race([w.result, new Promise((res) => setTimeout(() => res('TIMEOUT'), 3000))]);
  assert.notEqual(r, 'TIMEOUT');
  assert.equal(r.evaluated, false, 'a channel without its position check is never evaluated');
  assert.match(r.error, /did not finish/);
  assert.deepEqual(r.missing, [2], 'names the output that never got its check');
});
