// BUG-116 (worker-live's CPU profile, loopback gate): SafetyGovernor.check inside play() ran a synchronous full-buffer
// ramp build + two scans of every sample (244 ms at a measurement start, up to 158 ms per ladder step) — over the gate's
// 200 ms heartbeat under load. The check is unchanged in what it guarantees (every played sample is scanned, every SP-3
// window evaluated); it now scans each played sample ONCE (peak + window sums in one pass) and builds the ramp preamble
// in block copies. Pinned: the longest check of a realistic measurement and ladder program stays well under 150 ms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SafetyGovernor, programFromPlan, pinkSetProgram, scanBuffer, maxWindowRmsDbfs, windowStarts } from '../../../src/engine/io/adapter.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { mulberry32 } from '../../../src/engine/dsp/prng.js';

const CTX = { outputLabel: 'Example Interface 8ch', deviceKey: 'k', maxOutChannels: 8, sampleRate: 48000 };
const gov = () => { const g = new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -10 }) }); g.arm('k', { topology: simpleTopology() }); return g; };
const best = (fn, k = 3) => { let m = Infinity; for (let i = 0; i < k; i++) { const t0 = performance.now(); fn(); m = Math.min(m, performance.now() - t0); } return m; };

test('BUG-116: one pass gives exactly the old peak and the old SP-3 window maximum (random and edge buffers)', () => {
  const r = mulberry32(7);
  for (const [n, from, to] of [[200000, 2400, 197600], [5000, 0, 5000], [3000, 100, 2900], [70000, 2400, 2400 + 4800 * 3 + 17]]) {
    const x = Float32Array.from({ length: n }, () => (r() - 0.5) * 0.3);
    x[Math.floor(n / 3)] = 0.9;                                           // the peak inside the windows
    x[5] = -0.95;                                                          // and one in the fade (outside the RMS range)
    let pk = 0; for (const v of x) pk = Math.max(pk, Math.abs(v));
    const sc = scanBuffer(x, from, to);
    assert.equal(sc.peak, pk, `peak n=${n}`);
    assert.equal(sc.worstRmsDbfs, maxWindowRmsDbfs(x, from, to), `windows n=${n}`);
    assert.ok(windowStarts(from, to).starts.length > 0);
  }
  for (const bad of [NaN, Infinity, -Infinity]) {
    const x = new Float32Array(10000).fill(0.01); x[9990] = bad;           // in the fade-out region too
    assert.ok(Number.isNaN(scanBuffer(x, 2400, 7600).peak), String(bad));
    const y = new Float32Array(10000).fill(0.01); y[5000] = bad;
    assert.ok(Number.isNaN(scanBuffer(y, 2400, 7600).peak), `${bad} in range`);
  }
});

test('BUG-116: the longest governor check (3-channel measurement with a 41 s strict ramp; a joint ladder step) stays < 150 ms', () => {
  const g = gov();
  const plan = buildPlan({ channels: [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }, { out: 2, kind: 'sub' }], levelDbfsRms: -30, blocks: 3 });
  const prog = programFromPlan(plan);
  let checked = null;
  const tMeas = best(() => { checked = g.check(prog, CTX); });
  assert.ok(checked.preambleFrames / 48000 > 40, `a long strict ramp (${(checked.preambleFrames / 48000).toFixed(1)} s)`);
  const joint = pinkSetProgram({ channels: [{ out: 0 }, { out: 1 }, { out: 2 }], levelDbfsRms: -35, durationS: 2, preHoldS: 2 });
  const tStep = best(() => g.check(joint, CTX));
  assert.ok(tMeas < 150, `measurement check ${tMeas.toFixed(0)} ms`);
  assert.ok(tStep < 150, `ladder joint step ${tStep.toFixed(0)} ms`);
});
