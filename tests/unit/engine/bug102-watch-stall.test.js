// BUG-102 / audit set (owner, 2026-12-26: a warning never blocks the next step): a MEASUREMENT's position watch whose check
// stream goes silent no longer stops the run ('checks-stalled' from the watch is deleted). The watch ends unevaluated after
// ≈ 1 s without a completed check, the run plays to its end, and the take carries the note 'position-check-missing' and
// stays verified. (The LADDER's own checks-stalled stop is unchanged: ladder tests.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { runMeasurement } from '../../../src/engine/measure.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { withLadder, confirmedPlan } from './_ladder.js';

test("audit set: the position watch's stream goes silent before its check is done → the run plays on; the take is ok, verified, with the note position-check-missing", async () => {
  const chans = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }];
  const adapter = createSimAdapter({ room: 'default', speed: 2 });
  const orig = console.warn; console.warn = () => {};
  const relays = [];
  try {
    await adapter.open(); adapter.governor.arm(adapter.deviceKey(), { topology: simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }]) });
    const ladder = await withLadder(adapter, chans);
    adapter.pace = () => () => {};        // a device's clock runs on although the checks stop (the paced sim clock would wait)
    const capture = adapter.capture.bind(adapter);
    let calls = 0, checks = 0;
    adapter.capture = (startFrame, nFrames, port) => {                    // the run registers its recording, then the watch's stream
      if (++calls !== 2) return capture(startFrame, nFrames, port);
      const mc = new MessageChannel(); relays.push(mc.port1, mc.port2); let k = 0;
      mc.port1.onmessage = ({ data }) => { if (k++ < 36) port.postMessage(data); };   // ≈ 3 s, before the position check is done, then silence
      mc.port1.start?.();
      return capture(startFrame, nFrames, mc.port2);
    };
    const m = await runMeasurement({ adapter, ladder, client: createEngineClient({ mode: 'inline' }), plan: confirmedPlan(ladder, { channels: chans }), interim: false,
      testHooks: { positionWatchOnEvent: () => { checks++; } } });
    assert.ok(checks >= 4, `checks ran before the stall (${checks})`);
    assert.equal(m.status, 'ok', JSON.stringify(m.analysis?.errors));
    assert.ok(m.analysis.warnings.includes('position-check-missing'), `warnings ${m.analysis.warnings}`);
    assert.equal(m.analysis.verification, 'verified');
    assert.equal(adapter.governor.armed, true, 'nothing latched');
    assert.equal(adapter.lastPlayback.tripReason ?? null, null);
  } finally { console.warn = orig; for (const p of relays) { try { p.close(); } catch { /* closed */ } } await adapter.close(); }
});
