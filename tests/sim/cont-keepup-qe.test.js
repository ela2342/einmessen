// QE, engine-spec v1.141 E-103 "keeping up with real time" (AE): when the live worker is behind (more audio already
// queued: push(..., { behind: true })), it skips the hops due and never queues them; the next push that isn't behind
// analyses the NEWEST window. So no result ever lags behind the sound, and the skips are counted (skippedHops).
// The stored take is unaffected by construction (E-105 reads the recording, not the live hops), so it isn't re-tested here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContPlan, contLayouts } from '../../src/engine/cont/stimulus.js';
import { LiveCore } from '../../src/engine/live/live.js';
import { renderLayout } from '../../src/engine/io/layout-player-core.js';

const fs = 48000, CH = 4096;

test('E-103 v1.141: a behind stretch skips hops (counted), never queues them; the first result after it is from the newest window', () => {
  const plan = buildContPlan({ channels: [0, 1, 2].map((out) => ({ out, levelDbfsRms: -30 })) });
  const L = plan.L, lay = contLayouts(plan, 3 * L);
  const per = [0, 1, 2].map((i) => Float64Array.from(renderLayout(lay.get(i))));
  const arrival = [480, 600, 700], gain = [1, 0.8, 1.1];
  const evs = [];
  const core = new LiveCore({ fs, emit: (id, e) => evs.push({ hopFrame: e.hopFrame, skipped: e.skippedHops ?? 0, at: newest }) });
  core.subscribe('c', { layer: 'cont', reference: { plan, startFrame: 0 }, averaging: 2 });
  const total = 30 * fs, behindFrom = 10 * fs, behindTo = 15 * fs, buf = new Float32Array(CH);
  let newest = 0, seed = 11; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296 - 0.5);
  let firstAfter = null, eventsWhileBehind = 0;
  for (let o = 0; o < total; o += CH) {
    const n = Math.min(CH, total - o);
    for (let j = 0; j < n; j++) {
      const f = o + j; let y = 1e-5 * rnd();
      for (let c = 0; c < 3; c++) { const k = f - arrival[c]; if (k >= 0) y += gain[c] * per[c][k % L]; }
      buf[j] = y;
    }
    newest = o + n;
    const behind = o >= behindFrom && o < behindTo, before = evs.length;
    core.push(o, n === CH ? buf : buf.subarray(0, n), { behind });
    if (behind) eventsWhileBehind += evs.length - before;
    else if (o >= behindTo && firstAfter === null && evs.length > before) firstAfter = evs[evs.length - 1];
  }
  assert.ok(evs.length > 100, `results arrived (${evs.length})`);
  assert.equal(eventsWhileBehind, 0, 'nothing is analysed (or emitted) while behind');
  const skipped = evs.at(-1).skipped, expectSkip = Math.floor((behindTo - behindFrom) / plan.hop);
  assert.ok(Math.abs(skipped - expectSkip) <= 2, `the behind stretch's hops are skipped and counted: ${skipped} vs ≈ ${expectSkip}`);
  // never queued: at most ONE jump in hopFrame (over the stretch), every other step is exactly one hop
  const steps = evs.slice(1).map((e, i) => e.hopFrame - evs[i].hopFrame);
  assert.equal(steps.filter((d) => d !== plan.hop).length, 1, `one jump over the skipped hops, otherwise hop steps: ${[...new Set(steps)]}`);
  // the first result after the stretch is from the newest window: its window ends within one chunk + one hop of the newest sample
  assert.ok(firstAfter, 'a result after the stretch');
  const lag = firstAfter.at - (firstAfter.hopFrame + L);
  assert.ok(lag >= 0 && lag <= CH + plan.hop, `first result after the stretch lags the newest sample by ${lag} frames (≤ ${CH + plan.hop})`);
  // and no result ever lags more than that, before or after
  const worst = Math.max(...evs.map((e) => e.at - (e.hopFrame + L)));
  assert.ok(worst <= CH + plan.hop, `no growing lag: worst ${worst} frames`);
});

test('E-103 v1.141 (AD corner): behind from the take\'s start (before the first window) → no catch-up burst; the first result is the newest window', () => {
  const plan = buildContPlan({ channels: [0, 1, 2].map((out) => ({ out, levelDbfsRms: -30 })) });
  const L = plan.L, lay = contLayouts(plan, 3 * L);
  const per = [0, 1, 2].map((i) => Float64Array.from(renderLayout(lay.get(i))));
  const arrival = [480, 600, 700], gain = [1, 0.8, 1.1];
  let newest = 0; const evs = [];
  const core = new LiveCore({ fs, emit: (id, e) => evs.push({ hopFrame: e.hopFrame, at: newest }) });
  core.subscribe('c', { layer: 'cont', reference: { plan, startFrame: 0 }, averaging: 2 });
  const buf = new Float32Array(CH); let whileBehind = 0, firstPush = null;
  for (let o = 0; o < 15 * fs; o += CH) {
    for (let j = 0; j < CH; j++) { const f = o + j; let y = 0; for (let c = 0; c < 3; c++) { const k = f - arrival[c]; if (k >= 0) y += gain[c] * per[c][k % L]; } buf[j] = y; }
    newest = o + CH; const behind = o < 5 * fs, before = evs.length;
    core.push(o, buf, { behind });
    if (behind) whileBehind += evs.length - before;
    else if (firstPush === null && evs.length > before) firstPush = { n: evs.length - before, last: evs[evs.length - 1] };
  }
  assert.equal(whileBehind, 0, 'nothing analysed while behind');
  assert.ok(firstPush, 'results after the stretch');
  assert.ok(firstPush.n <= 2, `no catch-up burst: the first push after the stretch emits ${firstPush.n} result(s)`);
  const lag = firstPush.last.at - (firstPush.last.hopFrame + L);
  assert.ok(lag >= 0 && lag <= CH + plan.hop, `its result is the newest window (lag ${lag} frames ≤ ${CH + plan.hop})`);
});
