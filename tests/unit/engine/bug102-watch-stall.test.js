// BUG-102 / E-70e v1.114 (AD §112, AE): a MEASUREMENT programme expects its position checks from the start of the ramp
// until every channel's check is done. Its check stream going silent (no completed check within 2 × 0.5 s) → the
// latched STOP 'checks-stalled' (coherent trip path); the run is aborted with that code, never a blind rise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { runMeasurement } from '../../../src/engine/measure.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { withLadder, confirmedPlan } from './_ladder.js';

test("E-70e v1.114: the position watch's stream goes silent before its check is done → 'checks-stalled' within ≈ 1 s, latched, the run aborted", async () => {
  const chans = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }];
  const adapter = createSimAdapter({ room: 'default', speed: 2 });
  const errs = []; const orig = console.error; console.error = (...x) => errs.push(x.map(String).join(' '));
  const relays = [];
  try {
    await adapter.open(); adapter.governor.arm(adapter.deviceKey(), { topology: simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }]) });
    const ladder = await withLadder(adapter, chans);
    adapter.pace = () => () => {};        // a device's clock runs on although the checks stop (the paced sim clock would wait)
    const capture = adapter.capture.bind(adapter);
    let calls = 0, lastCheckAt = null, checks = 0;
    adapter.capture = (startFrame, nFrames, port) => {                    // the run registers its recording, then the watch's stream
      if (++calls !== 2) return capture(startFrame, nFrames, port);
      const mc = new MessageChannel(); relays.push(mc.port1, mc.port2); let k = 0;
      mc.port1.onmessage = ({ data }) => { if (k++ < 36) port.postMessage(data); };   // ≈ 3 s (owner: no measurement ramp; before the position check is done), then silence
      mc.port1.start?.();
      return capture(startFrame, nFrames, mc.port2);
    };
    const m = await runMeasurement({ adapter, ladder, client: createEngineClient({ mode: 'inline' }), plan: confirmedPlan(ladder, { channels: chans }), interim: false,
      testHooks: { positionWatchOnEvent: () => { checks++; lastCheckAt = adapter.nowFrame(); } } });
    assert.ok(checks >= 4, `checks ran before the stall (${checks})`);
    assert.equal(m.status, 'aborted');
    assert.deepEqual(m.analysis.errors, ['checks-stalled'], JSON.stringify(m.analysis));
    assert.equal(adapter.governor.armed, false, 'latched like a watchdog trip');
    assert.equal(adapter.lastPlayback.tripReason, 'checks-stalled');
    const idle = (adapter.lastPlayback.stopFrame - lastCheckAt) / 48000;
    assert.ok(idle >= 0.95 && idle < 1.6, `stopped ${idle.toFixed(2)} s after the last completed check`);
    assert.ok(errs.some((e) => /checks stalled/.test(e)), 'the real reason on the console');
  } finally { console.error = orig; for (const p of relays) { try { p.close(); } catch { /* closed */ } } await adapter.close(); }
});

test("BUG-114: with the UI's options (interim passes on, progress events) a stall stop ends the run promise promptly with a visible 'checks-stalled' failure", async () => {
  const chans = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }];
  const adapter = createSimAdapter({ room: 'default', speed: 2 });
  const orig = console.error; console.error = () => {};
  const relays = [];
  try {
    await adapter.open(); adapter.governor.arm(adapter.deviceKey(), { topology: simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }]) });
    const ladder = await withLadder(adapter, chans);
    adapter.pace = () => () => {};
    const capture = adapter.capture.bind(adapter);
    let calls = 0;
    adapter.capture = (startFrame, nFrames, port) => {
      if (++calls !== 2) return capture(startFrame, nFrames, port);
      const mc = new MessageChannel(); relays.push(mc.port1, mc.port2); let k = 0;
      mc.port1.onmessage = ({ data }) => { if (k++ < 36) port.postMessage(data); };   // ≈ 3 s: before the position check is done (no measurement ramp)
      mc.port1.start?.();
      return capture(startFrame, nFrames, mc.port2);
    };
    let stoppedAt = null, lastPhase = null;
    adapter.on('error', (e) => { if (e?.reason === 'checks-stalled') { stoppedAt = Date.now(); adapter.stopAll(); } });   // the UI's synchronous STOP
    const m = await runMeasurement({ adapter, ladder, client: createEngineClient({ mode: 'inline' }), plan: confirmedPlan(ladder, { channels: chans }), interim: true,
      onProgress: (p) => { lastPhase = p.phase ?? p.type; } });
    assert.ok(stoppedAt !== null, 'the stall stop fired');
    const settleMs = Date.now() - stoppedAt;
    assert.ok(settleMs < 3000, `the run promise settled ${settleMs} ms after the stop`);
    assert.equal(m.status, 'aborted');
    assert.deepEqual(m.analysis.errors, ['checks-stalled']);
    assert.ok(m.analysis.errorMessages?.length || m.analysis.errors.length, 'a visible failure');
    void lastPhase;
  } finally { console.error = orig; for (const p of relays) { try { p.close(); } catch { /* closed */ } } await adapter.close(); }
});
