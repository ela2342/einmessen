// BUG-137 (worker-ui's page probe: the live 'cont' delay a constant +0.349 ms above the stored arrival on every output):
// the sim modelled the mic drift with two origins — the live stream from the live port's creation, the capture from each
// playback's start — so on the page (≈ 44 s between them at 8 ppm) the live samples lagged the recorded ones by 16.75
// samples. Now ONE mic clock: both count from the playback chain's first sample. Pinned: the live port and a capture of the
// same frames give the same samples, long after the live port was created; and a continuation continues that clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { pinkProgram } from '../../../src/engine/io/adapter.js';

const fs = 48000;
const waitFrame = (a, f) => new Promise((r) => { const t = () => (a.nowFrame() >= f ? r() : setTimeout(t, 2)); t(); });
// CI 52033603171 (slow runner): the comparison ran before the capture's (time-budgeted) render and its port messages had
// all arrived, so part of `cap` was still zeros. Wait on what was RECEIVED, never on the virtual clock (the test timeout bounds it).
// Bounded in real time (below the test timeout), so a failure still reaches the finally and closes the ports.
const waitUntil = (pred, what, ms = 40000) => new Promise((r, j) => { const end = Date.now() + ms; const t = () => (pred() ? r() : Date.now() > end ? j(new Error(`timed out waiting for ${what}`)) : setTimeout(t, 5)); t(); });

test('BUG-137: the sim\'s live port and its capture share one drift origin (8 ppm, the live port created 8 s before the playback)', { timeout: 60000 }, async () => {
  const a = createSimAdapter({ room: { driftPpm: 8, channels: { 0: { delayMs: 10 } } }, speed: 20, liveStream: 'audio' });
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology([{ out: 0, kind: 'main' }]) });
  const ports = [];   // closed in finally: an open MessagePort after a failed assert kept the process alive (the old hangs)
  try {
    const live = new Map();
    const port = a.livePort(); ports.push(port); port.onmessage = ({ data }) => { if (data?.type === 'chunk') live.set(data.frame, data.data); }; port.start?.();
    await waitFrame(a, a.nowFrame() + 8 * fs);                              // the session runs on before the take (the page: ≈ 44 s)
    const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2 }));
    const c0 = pb.startFrame + Math.round(0.5 * fs), n = Math.round(0.5 * fs);
    const { port1, port2 } = new MessageChannel(); ports.push(port1, port2); const cap = new Float32Array(n); let capGot = 0, capGap = null;
    port1.onmessage = ({ data }) => { if (data?.type === 'chunk') { cap.set(data.data, data.frame - c0); capGot += data.data.length; } else if (data?.type === 'gap') capGap = data; }; port1.start?.();
    const capture = a.capture(c0, n, port2);
    await pb.done; await capture.done;
    await waitUntil(() => capGot >= n || capGap, 'the capture chunks');                            // every capture chunk delivered
    assert.equal(capGap, null, 'the capture reported no gap');
    const liveEnd = () => { let e = 0; for (const [f, d] of live) e = Math.max(e, f + d.length); return e; };
    await waitUntil(() => liveEnd() >= c0 + n, 'the live chunks');                              // the live port has delivered past the captured span
    let worst = 0, peak = 0, compared = 0;
    for (const [f, d] of live) for (let i = 0; i < d.length; i++) {
      const k = f + i - c0; if (k < 0 || k >= n) continue;
      worst = Math.max(worst, Math.abs(d[i] - cap[k])); peak = Math.max(peak, Math.abs(cap[k])); compared++;
    }
    assert.ok(compared > n * 0.9, `compared ${compared} of ${n} frames`);
    assert.ok(peak > 0 && worst <= 1e-4 * peak, `live vs capture: max |Δ| ${worst.toExponential(2)} re peak ${peak.toExponential(2)}`);
  } finally { for (const p of ports) p.close?.(); await a.close(); }
});
