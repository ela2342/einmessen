// BUG-095/147 (team-lead, the sim gates: cont-start 73–124 ms, the Continuous start's long task, was the SIM adapter
// materialising the whole 120 s first chunk in schedule()): the sim fills a layout program's played outputs on demand
// (sim-room.js lazyLayoutBuffer / needFrames). Pinned: (1) the lazily filled buffer equals renderLayout bit for bit, for
// reads in any window — across fill blocks, segment (gain) boundaries and the period's wrap; (2) a sim Continuous take
// renders exactly as with the old whole materialisation (opts.materialiseLayouts) — recorder captures at the take's start
// and across the first chunk's end (the continuation), the output samples there, and the live stream — for two first-chunk
// lengths; (3) the start no longer renders the chunk: right after startContinuous almost nothing is filled.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lazyLayoutBuffer, needFrames, filledFrames, LAZY_FILL_FRAMES, ROOMS, SimRoom, MicStream } from '../../../src/engine/io/sim-room.js';
import { renderLayout, freezeLayout } from '../../../src/engine/io/layout-player-core.js';
import { contProgram, programFromPlan, pinkProgram, SafetyGovernor } from '../../../src/engine/io/adapter.js';
import { PERIOD_SAMPLES_BY_RATE } from '../../../src/contracts/constants.js';
import { buildContPlan, contSequence } from '../../../src/engine/cont/stimulus.js';
import { periodicPinkUnit } from '../../../src/engine/stimulus.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { contPlanFromLadder, startContinuous, CONT_FIRST_CHUNK_MIN_S } from '../../../src/engine/cont/session.js';
import { withLadder } from './_ladder.js';

const fs = 48000;
const bytes = (x) => Buffer.from(x.buffer, x.byteOffset, x.byteLength);
// AD: the live-stream wait's bound per take, and the take test's timeout that holds two takes with it (+ ladder and take)
const LIVE_WAIT_MS = 45000, TAKE_TEST_TIMEOUT_MS = 2 * (LIVE_WAIT_MS + 60000) + 30000;

test('lazyLayoutBuffer: filled on demand, bit-identical to renderLayout for windows across fill blocks, segments and the period wrap', () => {
  let x = 12345; const per = new Float32Array(4099).map(() => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x7fffffff - 0.5; });
  for (const frames of [1, 4098, 4099 + 7, 3 * LAZY_FILL_FRAMES + 5]) {
    const cuts = [0, Math.floor(frames / 5), Math.floor(frames / 2), Math.floor(frames * 0.8), frames].filter((v, i, a) => i === 0 || v > a[i - 1]);
    const gains = [0.25, 1, -1, 0.7071];
    const lay = freezeLayout({ period: per, phase: 1234 % per.length, frames, segments: cuts.slice(1).map((end, i) => ({ start: cuts[i], end, gain: gains[i % gains.length] })) });
    const ref = renderLayout(lay), b = lazyLayoutBuffer(lay);
    assert.equal(b.length, frames);
    assert.equal(filledFrames(b), 0, 'nothing rendered at creation');
    // reads in growing windows that start and end inside fill blocks and segments (each reader asks for what it reads)
    for (const end of [1, 129, LAZY_FILL_FRAMES - 3, LAZY_FILL_FRAMES + 1, Math.floor(frames / 2) + 17, frames - 1, frames, frames + 1000]) {
      const e = Math.min(end, frames);
      needFrames(b, end);
      assert.ok(filledFrames(b) >= e, `filled to ${filledFrames(b)} ≥ ${e}`);
      assert.ok(bytes(b.subarray(0, e)).equals(bytes(ref.subarray(0, e))), `frames ${frames}: [0, ${e}) bit-identical`);
    }
    assert.ok(bytes(b).equals(bytes(ref)), `frames ${frames}: the whole buffer bit-identical`);
    needFrames(new Float32Array(3), 99);                                 // a plain buffer: a no-op
  }
});

async function take(materialiseLayouts, firstS) {
  const a = createSimAdapter({ room: 'ideal', speed: 20, liveStream: 'audio', materialiseLayouts });
  await a.open();
  const chans = [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }, { out: 2, kind: 'sub' }];
  a.governor.arm(a.deviceKey(), { topology: simpleTopology(chans) });
  const ports = [];
  try {
    const live = new Map();
    const lp = a.livePort(); ports.push(lp); lp.onmessage = ({ data }) => { if (data?.type === 'chunk') live.set(data.frame, data.data); }; lp.start?.();
    const ladder = await withLadder(a, chans);
    const plan = contPlanFromLadder(ladder, [0, 1, 2]);
    const s = startContinuous({ adapter: a, ladder, plan, durationS: firstS });
    const played = a._lastPlayed()?.buffers;
    const filledAtStart = played ? Math.max(...[...played.values()].map(filledFrames)) : null;
    const s0 = s.reference.startFrame, chunkEnd = s0 + Math.round(firstS * fs);   // content starts at s0; the first chunk ends near s0 + firstS
    const wins = [[s0 + Math.round(0.2 * fs), Math.round(1.5 * fs)], [chunkEnd - fs, 2 * fs]];
    const caps = wins.map(([c0, n]) => {
      const { port1, port2 } = new MessageChannel(); ports.push(port1, port2);
      const got = new Float32Array(n); let have = 0, gap = null;
      port1.onmessage = ({ data }) => { if (data?.type === 'chunk') { got.set(data.data, data.frame - c0); have += data.data.length; } else if (data?.type === 'gap') gap = data; }; port1.start?.();
      a.capture(c0, n, port2);
      return { c0, n, got, done: () => have >= n || gap, gap: () => gap };
    });
    const until = chunkEnd + 2 * fs;
    await new Promise((r) => { const t = () => (a.nowFrame() >= until && caps.every((c) => c.done()) ? r() : setTimeout(t, 10)); t(); });
    // the live stream renders behind the clock on a slow runner (CI 52173614197: 3329 frames had arrived): wait until it
    // has delivered the whole compared span (bounded; the comparison below then asserts the coverage)
    const liveEnd = () => { let e = 0; for (const [f, d] of live) e = Math.max(e, f + d.length); return e; };
    const t0 = Date.now();
    await new Promise((r) => { const t = () => (liveEnd() >= until || Date.now() - t0 > LIVE_WAIT_MS ? r() : setTimeout(t, 20)); t(); });
    assert.ok(liveEnd() >= until, `live stream reached ${liveEnd()} of ${until} frames within ${LIVE_WAIT_MS / 1000} s`);
    // the live samples over [s0, until), one array (NaN: not delivered), built in one pass over what arrived (linear)
    const liveRel = new Float64Array(until - s0).fill(NaN);
    for (const [f, d] of live) for (let i = Math.max(0, s0 - f); i < d.length && f + i < until; i++) liveRel[f + i - s0] = d[i];
    const samples = [];
    for (const f of [s0 + 100, s0 + LAZY_FILL_FRAMES + 3, chunkEnd - 1, chunkEnd, chunkEnd + 1, chunkEnd + 777]) for (const o of [0, 1, 2]) samples.push(a.outputSample(o, f));
    s.stop();
    for (const c of caps) assert.equal(c.gap(), null, `capture at ${c.c0}: no gap`);
    return { s0, caps: caps.map((c) => c.got), samples, liveRel, filledAtStart };
  } finally { for (const p of ports) p.close?.(); await a.close(); }
}

for (const firstS of [CONT_FIRST_CHUNK_MIN_S, CONT_FIRST_CHUNK_MIN_S + 2.5]) {
  test(`sim Continuous take, first chunk ${firstS} s: lazy layout buffers render exactly as the old whole materialisation (captures, output samples across the continuation, live stream)`, { timeout: TAKE_TEST_TIMEOUT_MS }, async () => {
    const neu = await take(false, firstS), old = await take(true, firstS);
    assert.ok(neu.filledAtStart !== null && neu.filledAtStart <= LAZY_FILL_FRAMES, `lazy: ${neu.filledAtStart} frames filled right after the start (not the chunk)`);
    assert.ok(old.filledAtStart >= firstS * fs, `materialised: the whole chunk (${old.filledAtStart} frames)`);
    neu.caps.forEach((c, i) => assert.ok(bytes(c).equals(bytes(old.caps[i])), `capture window ${i}: bit-identical`));
    assert.deepEqual(neu.samples, old.samples, 'output samples around the fill blocks and the chunk end: identical');
    assert.ok(neu.samples.some((v) => v !== 0), 'the samples carry signal');
    // the live stream starts at a wall-clock-dependent frame and adds its own noise: compared where both delivered, to a
    // tolerance far below the signal (the 'ideal' room's −100 dBFS noise, two independent draws: |Δ| ≲ 3.5e-5) and far
    // above the noise; a frame read before it was filled would be ≈ the whole signal off
    let worst = 0, peak = 0, n = 0;
    const L = Math.min(neu.liveRel.length, old.liveRel.length);
    for (let k = 0; k < L; k++) {
      const u = neu.liveRel[k], v = old.liveRel[k];
      if (Number.isNaN(u) || Number.isNaN(v)) continue;
      worst = Math.max(worst, Math.abs(u - v)); peak = Math.max(peak, Math.abs(v)); n++;
    }
    assert.ok(n >= 0.9 * L, `live frames compared: ${n} of ${L}`);
    assert.ok(peak > 0 && worst <= 5e-3 * peak, `live: max |Δ| ${worst.toExponential(2)} re peak ${peak.toExponential(2)}`);
  });
}

test('the sim watchdog fills what it judges itself: a Continuous take with no capture and no live stream is filled up to the judged frame', { timeout: 120000 }, async () => {
  const a = createSimAdapter({ room: 'ideal', speed: 20 });
  await a.open();
  const chans = [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }];
  a.governor.arm(a.deviceKey(), { topology: simpleTopology(chans) });
  try {
    const ladder = await withLadder(a, chans);
    const s = startContinuous({ adapter: a, ladder, plan: contPlanFromLadder(ladder, [0, 1]), durationS: 60 });
    try {
      const until = s.reference.startFrame + 3 * fs;
      await new Promise((r) => { const t = () => (a.nowFrame() >= until ? r() : setTimeout(t, 10)); t(); });
      const p = a._lastPlayed();
      const judged = p.judgedFrame - p.startFrame;
      assert.ok(judged > 2 * fs, `the watchdog judged ${judged} frames`);
      for (const b of p.buffers.values()) {
        assert.ok(filledFrames(b) >= judged, `filled ${filledFrames(b)} ≥ judged ${judged} (only the watchdog reads this chunk)`);
        assert.ok(filledFrames(b) < b.length, `and not the whole 60 s chunk (${filledFrames(b)} of ${b.length})`);
      }
    } finally { s.stop(); }
  } finally { await a.close(); }
});

test('the recorder (MicStream) and SimRoom.render fill a lazy buffer themselves: windows from fresh lazy buffers equal those from rendered ones, bit for bit', () => {
  let x = 777; const per = new Float32Array(8191).map(() => { x = (x * 1103515245 + 12345) & 0x7fffffff; return (x / 0x7fffffff - 0.5) * 0.03; });
  const N = 12 * fs, lay = (ph) => freezeLayout({ period: per, phase: ph, frames: N, segments: [{ start: 0, end: 5 * fs, gain: 0.5 }, { start: 5 * fs, end: N, gain: 1 }] });
  const room = new SimRoom({ ...ROOMS.slip, channels: { 0: ROOMS.default.channels[0], 1: ROOMS.default.channels[2] }, noise: { rmsDbfs: -80, color: 'pink', seed: 4 } });
  const gainAt = (k) => (k < 0 || k >= N ? 0 : 1);
  for (const startS of [0, 4.9, 9.5]) {                                 // the first window from 0, one across the gain step, one late
    const n = 2 * fs, r0 = Math.round(startS * fs);
    const fresh = new Map([[0, lazyLayoutBuffer(lay(0))], [1, lazyLayoutBuffer(lay(1000))]]), full = new Map([[0, renderLayout(lay(0))], [1, renderLayout(lay(1000))]]);
    const a = new MicStream(room, [{ buffers: fresh, r0, gainAt }], n).produce(n), b = new MicStream(room, [{ buffers: full, r0, gainAt }], n).produce(n);
    assert.ok(bytes(a).equals(bytes(b)), `window at ${startS} s: bit-identical`);
    if (startS < 9) assert.ok(Math.max(...[...fresh.values()].map(filledFrames)) < N, 'a window fills only up to what it reads (the late one reaches the end)');
  }
  const short = 3 * fs, l3 = freezeLayout({ period: per, phase: 5, frames: short, segments: [{ start: 0, end: short, gain: 1 }] });
  const ra = room.render(new Map([[0, lazyLayoutBuffer(l3)]]), 0, fs), rb = room.render(new Map([[0, renderLayout(l3)]]), 0, fs);
  assert.ok(bytes(ra).equals(bytes(rb)), 'SimRoom.render: bit-identical');
});

test('SP-9/SP-11 (AD): the sim plays a private copy of each layout period — writing into checked.layouts after play() changes nothing it renders later', { timeout: 120000 }, async () => {
  const a = createSimAdapter({ room: 'ideal', speed: 20 });
  await a.open();
  const chans = [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }];
  a.governor.arm(a.deviceKey(), { topology: simpleTopology(chans) });
  let restore = [];
  try {
    const ladder = await withLadder(a, chans);
    const plan = contPlanFromLadder(ladder, [0, 1]);
    const pb = a.play(contProgram({ plan, durationS: 20 }), { ladder });
    try {
      const checked = a.outputTap, played = a._lastPlayed().buffers;
      const expected = new Map([...checked.layouts].map(([k, lay]) => [k, renderLayout({ ...lay, period: lay.period.slice() })]));
      const f = pb.startFrame + 10 * fs, before = [0, 1].map((o) => a.outputSample(o, f));
      // the attack: scribble over the checked program's periods (per-check copies, not the engine's caches; restored anyway)
      restore = [...checked.layouts.values()].map((lay) => [lay.period, lay.period.slice()]);
      for (const lay of checked.layouts.values()) lay.period.fill(0.9);
      for (const [k, b] of played) {
        assert.ok(filledFrames(b) < b.length, 'still mostly unfilled when the attack happens');
        needFrames(b, b.length);
        assert.ok(bytes(b).equals(bytes(expected.get(k))), `output ${k}: the later fills render the checked period, not the scribbled one`);
      }
      assert.deepEqual([0, 1].map((o) => a.outputSample(o, f)), before, 'output samples unchanged');
    } finally { pb.stop(); }
  } finally { for (const [p, copy] of restore) p.set(copy); a.stopAll?.(); await a.close(); }
});

// team-lead (a): pin what makes a holder's write to a checked program harmless for every LATER program — each check builds
// its own period arrays (scaled copies of the cached unit / sequence), never hands out the cache itself. A future caching
// optimisation that shares them fails here.
test('checked periods are per-check arrays, never the engine\'s cache: a write to one check\'s period leaves the next check and the cache bit-identical (cont, plan, pink)', () => {
  const CTX = { outputLabel: 'Sim output', deviceKey: 'k', maxOutChannels: 8, sampleRate: fs };
  const g = new SafetyGovernor(); g.arm('k', { topology: simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }]) });
  const cplan = buildContPlan({ channels: [{ out: 0, levelDbfsRms: -50 }, { out: 1, levelDbfsRms: -50 }], sampleRate: fs });
  const mplan = buildPlan({ channels: [{ out: 0 }, { out: 1 }] });
  // each case's cache is rebuilt from what its program actually uses (AD: no assumed parameters): pink from the checked
  // provenance (seed, rate → L, HP → version), plan and cont from their plans; `scale` is the gain the period is that cache
  // times, so the identity is proven, not assumed: period[i] === fround(cache[i mod L] × scale)
  const pinkL = (c) => PERIOD_SAMPLES_BY_RATE[c.provenance.sampleRate], db = (x) => Math.pow(10, x / 20);
  const ch0 = mplan.channels[0];
  const cases = [
    { kind: 'cont', make: () => contProgram({ plan: cplan, durationS: 10 }), period: (c) => c.layouts.get(0).period,
      cache: () => contSequence({ L: cplan.L, fs, hps: cplan.channels.map((c) => c.stimulusHpHz ?? null) }).x, L: () => cplan.L, scale: () => db(cplan.channels[0].levelDbfsRms) },
    { kind: 'plan', make: () => programFromPlan(mplan), period: (c) => c.layouts.get(0).period,
      cache: () => periodicPinkUnit({ seed: ch0.seed, L: mplan.periodSamples, fs: mplan.sampleRate, bandHz: mplan.stimulusBandHz, version: mplan.stimulusVersion, hpHz: ch0.stimulusHpHz ?? null }).x,
      L: () => mplan.periodSamples, scale: () => db(mplan.levelDbfsRms + (ch0.trimDb ?? 0)) },
    { kind: 'pink', make: () => pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 5 }), period: (c) => c.buffers.get(0),
      cache: (c) => { const hp = c.provenance.stimulusHpHz ?? null; return periodicPinkUnit({ seed: c.provenance.seed, L: pinkL(c), fs: c.provenance.sampleRate, bandHz: [16, 21000], version: hp !== null ? 2 : 1, hpHz: hp }).x; },
      L: (c) => pinkL(c), scale: (c) => db(c.provenance.levelDbfsRms) },
  ];
  for (const { kind, make, period, cache: cacheOf, L: Lof, scale } of cases) {
    const c1 = g.check(make(), CTX), p1 = period(c1);
    assert.ok(p1 instanceof Float32Array && p1.length > 0, `${kind}: a period`);
    const x = cacheOf(c1), L = Lof(c1), k = scale(c1);
    assert.equal(cacheOf(c1), x, `${kind}: the rebuilt cache is the cached object (a hit, not a new unit)`);
    let same = 0; for (let i = 0; i < 4096; i++) if (p1[i] === Math.fround(x[i % L] * k)) same++;
    assert.equal(same, 4096, `${kind}: the checked period is that cache × its gain (the real cache: ${same} of 4096)`);
    const caches = () => [x];
    const cache = caches(), cacheCopies = cache.map((x) => x.slice()), want = p1.slice();
    for (const x of cache) assert.notEqual(p1.buffer, x.buffer, `${kind}: the checked period is not a cache array`);
    p1.fill(0.9);                                                        // a holder of the checked program scribbles
    const p2 = period(g.check(make(), CTX));
    assert.notEqual(p2.buffer, p1.buffer, `${kind}: the next check has its own array`);
    assert.ok(bytes(p2).equals(bytes(want)), `${kind}: the next check is bit-identical to the first before the write`);
    cache.forEach((x, i) => assert.ok(bytes(x).equals(bytes(cacheCopies[i])), `${kind}: cache ${i} untouched`));
  }
});
