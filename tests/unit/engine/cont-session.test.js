// engine-spec §14 (E-100, E-108) playback: the governor regenerates a continuous chunk from its plan (layouts, never
// materialised), checks it like every program (cap, HP, shape, scans), accepts only the exact continuation of the playing
// chunk, and the session runs open-ended by the engine's own continuations through the layout player; the live worker's
// 'cont' layer gives a fresh per-output result. No new stop, warning, threshold or hold.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SafetyGovernor, contProgram, continuationProgram } from '../../../src/engine/io/adapter.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { buildContPlan } from '../../../src/engine/cont/stimulus.js';
import { startContinuous, contPlanFromLadder, CONT_FIRST_CHUNK_MIN_S } from '../../../src/engine/cont/session.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { createLive } from '../../../src/engine/live/client.js';
import { withLadder, confirmedOf } from './_ladder.js';

const fs = 48000;
const CTX = { outputLabel: 'Sim output', deviceKey: 'k', maxOutChannels: 8, sampleRate: fs };
const topo = () => simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }, { out: 2, kind: 'main' }]);
const plan3 = (lv = -50) => buildContPlan({ channels: [0, 1, 2].map((out) => ({ out, levelDbfsRms: lv })) });

test('governor: a continuous chunk regenerates from its plan as layouts; cap, tampering and continuations are checked', () => {
  const g = new SafetyGovernor(); g.arm('k', { topology: topo() });
  const p = plan3(), c = g.check(contProgram({ plan: p, durationS: 10 }), CTX);
  assert.ok(c.layouts && c.layouts.size === 3 && !('materialised' in c));
  assert.equal(c.provenance.kind, 'cont');
  // tampering: a plan whose sequence or slots don't regenerate
  const bad = { ...p, delta: p.delta - 1 };
  assert.throws(() => g.check(contProgram({ plan: bad, durationS: 10 }), CTX), (e) => e.code === 'provenance');
  // above the policy's cap
  const cap = g.policy.capDbfsRms;
  assert.throws(() => g.check(contProgram({ plan: buildContPlan({ channels: [{ out: 0, levelDbfsRms: cap + 1 }] }), durationS: 10 }), CTX), (e) => e.code === 'level-above-cap');
  // the exact continuation passes; another plan as the "continuation" is refused
  const B = continuationProgram(c, 10);
  const cb = g.check(B, { ...CTX, continuation: { prev: c } });
  assert.equal(cb.fade.fadeInEndFrame, 0, 'no fade-in at the seam');
  assert.throws(() => g.check(contProgram({ plan: plan3(-51), durationS: 10, phaseOffset: B.provenance.phaseOffset }, { continuation: true }), { ...CTX, continuation: { prev: c } }), (e) => e.code === 'continuation-mismatch');
  // the seam is sample-exact: B's first content sample continues A's sequence on every output
  for (const [o, la] of c.layouts) {
    const lb = cb.layouts.get(o), L = p.L, P = c.preambleFrames ?? 0;
    const aEnd = (((la.phase + c.playFrames) % L) + L) % L, bStart = lb.phase;
    assert.equal(bStart, aEnd, `out ${o}: B starts at A's end phase (preamble ${P})`);
  }
});

test('session on the sim: open-ended by its own continuations; the live "cont" layer gives each output\'s delay; STOP ends it', async () => {
  // speed 10: the inline live estimator shares this thread; at 20× its work could delay the 100 ms continuation timer past
  // the 5 s (0.25 s wall) lead under load (a sim artefact — on the page the live worker is its own thread)
  const a = createSimAdapter({ room: 'ideal', speed: 10, liveStream: 'audio' });
  await a.open(); a.governor.arm(a.deviceKey(), { topology: topo() });
  try {
    const chans = [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }, { out: 2, kind: 'main' }];
    const ladder = await withLadder(a, chans);
    const plan = contPlanFromLadder(ladder, [0, 1, 2]);                 // worker-ui: the levels come from the ladder
    plan.channels.forEach((c) => assert.ok(c.levelDbfsRms <= confirmedOf(ladder, c.out) + 1e-9 && c.levelDbfsRms > confirmedOf(ladder, c.out) - 10, `out ${c.out}: ${c.levelDbfsRms}`));
    const live = createLive({ mode: 'inline' }); live.attach(a);
    const s = startContinuous({ adapter: a, ladder, plan, durationS: CONT_FIRST_CHUNK_MIN_S });
    const evs = [], chunks = [];
    s.on('chunk', (c) => chunks.push(c));
    s.subscribe(live, { averaging: 2 }, (e) => evs.push(e));
    const until = s.reference.startFrame + (CONT_FIRST_CHUNK_MIN_S + 6) * fs;
    await new Promise((r) => { const t = () => (a.nowFrame() >= until ? r() : setTimeout(t, 5)); t(); });
    assert.ok(chunks.length >= 1, 'the engine continued the take by itself');
    const t0 = Date.now();
    while (!evs.some((e) => e.status !== 'waiting' && e.outputs.every((o) => Number.isFinite(o.delayMs))) && Date.now() - t0 < 30000) await new Promise((r) => setTimeout(r, 50));
    s.stop();
    const last = evs.filter((e) => e.status !== 'waiting').pop();
    assert.ok(last, `events ${evs.length}`);
    [10, 12.5].forEach((d, i) => assert.ok(Math.abs(last.outputs[i].delayMs - d) < 0.1, `out ${i} delay ${last.outputs[i].delayMs}`));
    assert.ok(last.outputs[2].delayMs >= 13.3 && last.outputs[2].delayMs < 30, `out 2 (low-passed: its peak lies after its 13.37 ms arrival) ${last.outputs[2].delayMs}`);
    assert.equal(s.status.reason, 'user');
    live.close();
  } finally { await a.close(); }
});

test('finish (E-105, §3.3a): a recorded session fades out and analyses into a valid Measurement (plan.method cont); STOP discards', async () => {
  const { createEngineClient } = await import('../../../src/engine/client.js');
  const { validateMeasurement } = await import('../../../src/contracts/measurement.js');
  const a = createSimAdapter({ room: 'ideal', speed: 20 });
  await a.open(); a.governor.arm(a.deviceKey(), { topology: topo() });
  try {
    const chans = [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }];
    const ladder = await withLadder(a, chans);
    const plan = buildContPlan({ channels: chans.map((c) => ({ out: c.out, kind: c.kind, levelDbfsRms: confirmedOf(ladder, c.out) })) });
    const client = createEngineClient({ mode: 'inline' });
    const s = startContinuous({ adapter: a, ladder, plan, durationS: CONT_FIRST_CHUNK_MIN_S, record: { client, roles: { 0: 'L', 1: 'R' }, timingRefOut: 0 } });
    const until = s.reference.startFrame + 4 * plan.L + fs;
    await new Promise((r) => { const t = () => (a.nowFrame() >= until ? r() : setTimeout(t, 5)); t(); });
    const { tRead } = await import('../../../src/engine/telemetry-bus.js');
    const seq0 = tRead().seq;
    const m = await s.finish({ positionId: 'P1' });
    // worker-live: a continuous take emits its 'measurement-summary' (diagnostics, as a block take does), never shown
    const sums = tRead(seq0).events.filter((e) => e.kind === 'measurement-summary');
    assert.equal(sums.length, 1, 'one measurement-summary per finished take');
    assert.equal(sums[0].positionId, 'P1'); assert.equal(sums[0].status, m.status); assert.equal(sums[0].sampleRate, fs);
    // the silent Finish defect: ONE 'cont-finish' event per finish — here ok, stage done
    const fin = tRead(seq0).events.filter((e) => e.kind === 'cont-finish');
    assert.equal(fin.length, 1); assert.equal(fin[0].ok, true); assert.equal(fin[0].stage, 'done'); assert.equal(fin[0].code, null); assert.equal(fin[0].status, m.status);
    assert.ok(sums[0].channels.every((c) => c.bandSnrDb && typeof c.bandSnrDb === 'object'), 'the summary carries the band SNR (computed in the analyse op)');
    const v = validateMeasurement(m); assert.ok(v.ok, v.errors.join('\n'));
    assert.equal(m.status, 'ok', JSON.stringify(m.analysis?.errors)); assert.equal(m.plan.method, 'cont');
    assert.ok(m.analysis.cont.periods >= 2, `periods ${m.analysis.cont.periods}`);
    [10, 12.5].forEach((d, i) => assert.ok(Math.abs(m.channels[i].tPeakS * 1000 - d) < 0.1, `out ${i} tPeakS ${m.channels[i].tPeakS}`));
    assert.equal(s.status.reason, 'finished');
    // STOP discards: no finish possible afterwards without a recorder
    const s2 = startContinuous({ adapter: a, ladder, plan, durationS: CONT_FIRST_CHUNK_MIN_S });
    s2.stop();
    await assert.rejects(() => s2.finish(), (e) => e.code === 'program');
  } finally { await a.close(); }
});
