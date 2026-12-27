// The cont-finish set (team-lead, 2026-12-27). (1) The silent Finish defect (gate 52101407276): a continuous take's finish()
// rejected and the reason reached no one — now one 'cont-finish' telemetry event per finish names it (code, message, the
// stage). (2) worker-live (×4: a 134 ms main-thread task at the finish): the summary's IR-derived parts (the per-band SNR's
// FFT and medians) are computed in the analyse op and sent with the result; the median is a selection. (3) ux-spec v1.211
// §10.3.6 (the AE): the feed's completeLoops — the take's own first-window terms, 0 until the arrivals, one per loop.
// Diagnostics and a display count only: nothing here changes what plays, is checked or is stored.
import test from 'node:test';
import assert from 'node:assert/strict';
import { _median, measurementSummary, summaryParts } from '../../../src/engine/measurement-summary.js';
import { createEngineCore } from '../../../src/engine/rpc-core.js';
import { buildContPlan, contLayouts } from '../../../src/engine/cont/stimulus.js';
import { measurementPlanOfCont } from '../../../src/engine/cont/take.js';
import { ContEstimator } from '../../../src/engine/cont/estimator.js';
import { renderLayout } from '../../../src/engine/io/layout-player-core.js';
import { SimRoom, ROOMS } from '../../../src/engine/io/sim-room.js';
import { startContinuous, CONT_FIRST_CHUNK_MIN_S } from '../../../src/engine/cont/session.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { tRead } from '../../../src/engine/telemetry-bus.js';
import { withLadder, confirmedOf } from './_ladder.js';

const fs = 48000;
let sd = 9; const rnd = () => { sd = sd + 0x6D2B79F5 | 0; let t = Math.imul(sd ^ sd >>> 15, 1 | sd); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const sortMedian = (v) => { const s = [...v].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

test('the summary median is a selection with exactly the sort\'s values (odd, even, duplicates, one, none)', () => {
  assert.equal(_median([]), null); assert.equal(_median([3]), 3);
  for (let n = 1; n <= 64; n++) for (let r = 0; r < 20; r++) {
    const v = Array.from({ length: n }, () => (r % 3 ? rnd() * 100 - 50 : Math.round(rnd() * 5)));
    assert.equal(_median(v), sortMedian(v), `n ${n}: ${v.join(',')}`);
  }
});

async function storedTake() {
  const cp = buildContPlan({ channels: [{ out: 0, kind: 'main', levelDbfsRms: -35 }, { out: 1, kind: 'sub', levelDbfsRms: -35 }] });
  const plan = measurementPlanOfCont(cp, { roles: { 0: 'L', 1: 'Sub' }, timingRefOut: 0, tPrerollS: 0.5 });
  const P0 = Math.round(0.5 * fs), N = 4 * cp.L + fs, F = Math.round(0.05 * fs);
  const prog = new Map([...contLayouts(cp, N)].map(([o, l]) => [o, renderLayout(l)]));
  const rec = new SimRoom({ channels: { 0: ROOMS.default.channels[0], 1: ROOMS.default.channels[2] }, noise: { rmsDbfs: -80, color: 'pink', seed: 2 } })
    .render(prog, -P0, P0 + N + Math.round(0.2 * fs), (i) => (i < F ? i / F : i >= N - F ? (N - 1 - i) / F : 1));
  return { cp, plan, rec: Float32Array.from(rec), P0, F };
}

test('the analyse op sends the summary\'s IR-derived parts just before the result; with them the summary is identical to computing it here', async () => {
  const { plan, rec } = await storedTake();
  const progress = [];
  const m = await createEngineCore().ops.analyse(1, { recording: rec, plan, meta: { source: 'sim' } }, (p) => progress.push(p));
  assert.equal(m.status, 'ok', JSON.stringify(m.analysis?.errors));
  const parts = progress.filter((p) => p?.type === 'measurement-summary-parts');
  assert.equal(parts.length, 1, 'one parts message'); assert.equal(progress[progress.length - 1], parts[0], 'the last progress before the result');
  assert.deepEqual(parts[0].parts, summaryParts(m));
  assert.deepEqual(measurementSummary(m, { parts: structuredClone(parts[0].parts) }), measurementSummary(m), 'the same summary, computed in the worker');
});

test('completeLoops: 0 until the arrivals are found, then floor((newest − (start + F + D_max + Δ)) / L), one per loop — the stored take\'s own terms', async () => {
  const { cp, rec, P0, F } = await storedTake();
  const est = new ContEstimator({ plan: cp, startFrame: P0, averaging: 2 });
  assert.equal(est.read().completeLoops, 0, 'nothing pushed');
  const seen = [];
  for (let o = 0; o < rec.length; o += 8192) {
    est.push(o, rec.subarray(o, Math.min(rec.length, o + 8192)));
    const c = est.read().completeLoops;
    if (est.dShift === null) assert.equal(c, 0, 'no arrivals yet → 0');
    else {
      const Dmax = Math.max(...est.arrivals.filter((a) => a.valid).map((a) => a.lagSamples));
      assert.equal(c, Math.max(0, Math.floor((est.newest - (P0 + F + Dmax + cp.delta)) / cp.L)));
    }
    seen.push(c);
  }
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i] >= seen[i - 1] && seen[i] - seen[i - 1] <= 1, `monotonic, one at a time (${seen[i - 1]} → ${seen[i]})`);
  assert.ok(seen[seen.length - 1] >= 3, `counts the loops (${seen[seen.length - 1]})`);
});

test('the silent Finish defect: a finish that fails emits ONE \'cont-finish\' with ok false, the error\'s code and message, and the stage (analyse); finish still rejects', { timeout: 120000 }, async () => {
  const { createEngineClient } = await import('../../../src/engine/client.js');
  const topo = () => simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }]);
  const a = createSimAdapter({ room: 'ideal', speed: 20 });
  await a.open(); a.governor.arm(a.deviceKey(), { topology: topo() });
  try {
    const chans = [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }];
    const ladder = await withLadder(a, chans);
    const plan = buildContPlan({ channels: chans.map((c) => ({ out: c.out, kind: c.kind, levelDbfsRms: confirmedOf(ladder, c.out) })) });
    const real = createEngineClient({ mode: 'inline' });
    const client = { ...real, capture: real.capture.bind(real), analyse: () => Promise.reject(Object.assign(new Error('the engine worker failed (test)'), { code: 'worker-failed' })) };
    const s = startContinuous({ adapter: a, ladder, plan, durationS: CONT_FIRST_CHUNK_MIN_S, record: { client, roles: { 0: 'L', 1: 'R' }, timingRefOut: 0 } });
    const until = s.reference.startFrame + 3 * plan.L + fs;
    await new Promise((r) => { const t = () => (a.nowFrame() >= until ? r() : setTimeout(t, 5)); t(); });
    const seq0 = tRead().seq;
    await assert.rejects(s.finish({ positionId: 'P1' }), (e) => e.code === 'worker-failed');
    const fin = tRead(seq0).events.filter((e) => e.kind === 'cont-finish');
    assert.equal(fin.length, 1);
    assert.deepEqual([fin[0].ok, fin[0].code, fin[0].stage], [false, 'worker-failed', 'analyse']);
    assert.match(fin[0].message, /engine worker failed/); assert.ok(fin[0].ms >= 0);
    assert.equal(tRead(seq0).events.filter((e) => e.kind === 'measurement-summary').length, 0, 'no summary for a failed take');
  } finally { await a.close(); }
});

test('the silent Finish defect, sim end to end: a forced capture gap in the take\'s recording (the test\'s recorder client: its 2nd window rejects capture-gap) → finish rejects capture-gap, and ONE cont-finish names it (ok false, code capture-gap, stage windows)', { timeout: 120000 }, async () => {
  const { createEngineClient } = await import('../../../src/engine/client.js');
  const a = createSimAdapter({ room: 'ideal', speed: 20 });
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }]) });
  try {
    const chans = [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }];
    const ladder = await withLadder(a, chans);
    const plan = buildContPlan({ channels: chans.map((c) => ({ out: c.out, kind: c.kind, levelDbfsRms: confirmedOf(ladder, c.out) })) });
    // the forcing lives in the TEST (no product hook): the real engine client, except that the take's 2nd recording window
    // fails as a capture assembler does on a gap — the recorder's own failure path in finish()
    const real = createEngineClient({ mode: 'inline' }); let n = 0;
    const client = { ...real, analyse: real.analyse.bind(real), capture: (start, frames, port, o) => (++n === 2
      ? Promise.reject(Object.assign(new Error('capture gap: expected frame 1, got 4097 (forced by the test)'), { code: 'capture-gap' }))
      : real.capture(start, frames, port, o)) };
    const s = startContinuous({ adapter: a, ladder, plan, durationS: CONT_FIRST_CHUNK_MIN_S, record: { client, roles: { 0: 'L', 1: 'R' }, timingRefOut: 0 } });
    const until = s.reference.startFrame + 3 * plan.L + fs;
    await new Promise((r) => { const t = () => (a.nowFrame() >= until ? r() : setTimeout(t, 5)); t(); });
    const seq0 = tRead().seq;
    await assert.rejects(s.finish({ positionId: 'P1' }), (e) => e.code === 'capture-gap');
    const fin = tRead(seq0).events.filter((e) => e.kind === 'cont-finish');
    assert.equal(fin.length, 1);
    assert.deepEqual([fin[0].ok, fin[0].code, fin[0].stage], [false, 'capture-gap', 'windows']);
    assert.ok(typeof fin[0].message === 'string' && fin[0].message.length > 0, fin[0].message);
  } finally { await a.close(); }
});
