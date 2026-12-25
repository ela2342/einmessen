// D-040 / E-44 interim results: events per block, labels, convergence; interim on/off → bit-identical final Measurement.
import test from 'node:test';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { withLadder, confirmedPlan } from './_ladder.js';
import assert from 'node:assert/strict';
import { buildPlan } from '../../../src/engine/plan.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { runMeasurement } from '../../../src/engine/measure.js';

const chans = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }, { out: 2, role: 'Sub', kind: 'sub' }];

async function measure(interim, room = 'default', blocks = 3) {
  const adapter = createSimAdapter({ room, speed: 400 });
  await adapter.open(); adapter.governor.arm(adapter.deviceKey(), { topology: simpleTopology() });
  const events = [];
  const ladder = await withLadder(adapter, chans);   // E-90: the measurement plays at the confirmed levels
  const m = await runMeasurement({ ladder, adapter, client: createEngineClient({ mode: 'inline' }), plan: confirmedPlan(ladder, { channels: chans, blocks }),
    interim, onProgress: (p) => { if (p.type) events.push(p); } });
  await adapter.close();
  return { m, events };
}

function bits(m) {   // byte image of every typed array + JSON of the rest (createdAt and the per-session capture.audioSessionId excluded)
  const parts = [];
  const walk = (v, path) => {
    if (ArrayBuffer.isView(v)) parts.push(path + ':' + Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64'));
    else if (v && typeof v === 'object') for (const k of Object.keys(v).sort()) { if (k !== 'createdAt' && k !== 'audioSessionId') walk(v[k], `${path}.${k}`); }
    else parts.push(`${path}=${JSON.stringify(v)}`);
  };
  walk(m, '');
  return parts.join('\n');
}

test('D-040 events: prepare (1/3-oct stimulus spectrum), one block event per block, done; labels and Δ', async () => {
  const { m, events } = await measure(true);
  assert.equal(m.status, 'ok');
  const prep = events.find((e) => e.type === 'prepare');
  assert.deepEqual(Object.keys(prep.stimulusSpectrum), ['0', '1', '2']);
  const s0 = prep.stimulusSpectrum['0'];
  assert.equal(s0.fHz.length, 31);
  // pink: equal power per 1/3 octave (±0.5 dB away from the band edges); total ≈ −35 dBFS
  for (let i = 2; i < 29; i++) assert.ok(Math.abs(s0.dbfs[i] - s0.dbfs[15]) < 0.5, `band ${s0.fHz[i]} Hz`);
  const blocks = events.filter((e) => e.type === 'block');
  assert.deepEqual(blocks.map((b) => b.block), [1, 2, 3]);
  assert.equal(blocks[0].status, 'preliminary');
  assert.ok(blocks[0].grid.fHz.length > 400 && !blocks[1].grid, 'grid sent once');
  for (const b of blocks) for (const k of ['0', '1', '2']) assert.ok(b.perDriver[k].magDb.length === blocks[0].grid.fHz.length);
  assert.equal(blocks[0].perDriver['0'].snrSource, 'ambient');
  assert.equal(blocks[0].ambientSpectrum.fHz.length, 31); assert.equal(blocks[0].ambientSpectrum.calibrated, false);
  assert.ok(!blocks[1].ambientSpectrum, 'ambient sent once');
  assert.equal(blocks[2].perDriver['0'].snrSource, 'blocks');
  assert.ok(blocks[1].perDriver['0'].deltaDb < 0.2 && ['stable', 'converging'].includes(blocks[2].status), `Δ ${blocks[1].perDriver['0'].deltaDb}, ${blocks[2].status}`);
  assert.ok(Math.abs(blocks[2].driftPpm - 8) < 0.2, `provisional drift ${blocks[2].driftPpm}`);
  assert.equal(events.at(-1).type, 'done'); assert.equal(events.at(-1).measurement, m);
});

test('E-44 QE check: last interim magnitude vs final ≤ 0.2 dB in the correction band (1/6 oct)', async () => {
  const { m, events } = await measure(true);
  const last = events.filter((e) => e.type === 'block').at(-1), grid = events.find((e) => e.grid).grid.fHz;
  const { display } = await import('../../../src/engine/index.js');
  for (const ch of m.channels) {
    const fin = display.snr(ch, { fHz: grid, oct: 1 / 6 }).magDb;      // same raw H̄ (from ir), 1/6-oct smoothing
    const band = ch.kind === 'sub' ? [30, 250] : [150, 12000];
    let worst = 0;
    grid.forEach((f, i) => { if (f >= band[0] && f <= band[1]) worst = Math.max(worst, Math.abs(last.perDriver[String(ch.out)].magDb[i] - fin[i])); });
    assert.ok(worst <= 0.2, `${ch.role}: interim vs final ${worst.toFixed(3)} dB`);
  }
});

test('interim on vs off → bit-identical final Measurement, no frame gaps', async () => {
  const a = await measure(true), b = await measure(false);
  assert.equal(a.m.status, 'ok'); assert.equal(b.m.status, 'ok');
  assert.ok(!b.events.some((e) => e.type === 'block'));
  assert.equal(bits(a.m), bits(b.m));
});

test('E-44 at 100 ppm: hf-preliminary flagged, last interim vs final ≤ 0.2 dB up to 10 kHz; each pass < 1 s', async () => {
  const { InterimAnalyser } = await import('../../../src/engine/interim.js');
  const { buildProgram, fadeGainAt, timeline } = await import('../../../src/engine/stimulus.js');
  const { SimRoom } = await import('../../../src/engine/io/sim-room.js');
  const { analyse } = await import('../../../src/engine/analysis.js');
  const { display } = await import('../../../src/engine/index.js');
  const { toMeasurement } = await import('../../../src/engine/result.js');
  const plan = buildPlan({ channels: chans });
  const prog = buildProgram(plan), tl = timeline(plan);
  const room = { driftPpm: 100, noise: { rmsDbfs: -80, color: 'pink', seed: 5 },
                 channels: { 0: { delayMs: 10, filters: [{ type: 'hp', fHz: 60 }] }, 1: { delayMs: 11 }, 2: { delayMs: 12, filters: [{ type: 'lp', fHz: 120 }, { type: 'lp', fHz: 120 }] } } };
  const rec = new SimRoom(room).render(prog.buffers, -tl.preroll, tl.recFrames, (i) => fadeGainAt(prog.fade, i));
  const a = new InterimAnalyser(plan), evs = [];
  for (let f = 4096; f <= rec.length; f += 4096) {
    const t0 = performance.now(), e = a.update(rec, f), dt = performance.now() - t0;
    if (e.length) { assert.ok(dt < 1000, `interim pass ${dt.toFixed(0)} ms`); evs.push(...e); }
  }
  assert.equal(evs.length, 3);
  assert.ok(evs.at(-1).perDriver['0'].warnings.includes('hf-preliminary'));
  const m = toMeasurement({ result: analyse(rec, plan), error: null, plan, recording: null, meta: {} });
  const grid = evs[0].grid.fHz;
  for (const ch of m.channels) {
    const fin = display.snr(ch, { fHz: grid, oct: 1 / 6 }).magDb;
    const band = ch.kind === 'sub' ? [30, 250] : [150, 10000];
    let worst = 0;
    grid.forEach((f, i) => { if (f >= band[0] && f <= band[1]) worst = Math.max(worst, Math.abs(evs.at(-1).perDriver[String(ch.out)].magDb[i] - fin[i])); });
    assert.ok(worst <= 0.2, `${ch.role} @100 ppm: ${worst.toFixed(3)} dB`);
  }
});

test('BUG-015: deltaDb finite at blocks 2/3 even when the event arrays are transferred (detached) after each update', async () => {
  const { InterimAnalyser } = await import('../../../src/engine/interim.js');
  const { buildProgram, fadeGainAt, timeline } = await import('../../../src/engine/stimulus.js');
  const { SimRoom, ROOMS } = await import('../../../src/engine/io/sim-room.js');
  const plan = buildPlan({ channels: chans }), prog = buildProgram(plan), tl = timeline(plan);
  const rec = new SimRoom(ROOMS.default).render(prog.buffers, -tl.preroll, tl.recFrames, (i) => fadeGainAt(prog.fade, i));
  const a = new InterimAnalyser(plan), evs = [];
  for (let f = 4096; f <= rec.length; f += 4096) for (const e of a.update(rec, f)) {
    evs.push(JSON.parse(JSON.stringify({ status: e.status, d: Object.fromEntries(Object.entries(e.perDriver).map(([k, v]) => [k, v.deltaDb ?? null])) })));
    for (const v of Object.values(e.perDriver)) structuredClone(v.magDb, { transfer: [v.magDb.buffer] });   // detach like postMessage
  }
  assert.equal(evs.length, 3);
  for (const e of evs.slice(1)) for (const v of Object.values(e.d)) assert.ok(Number.isFinite(v), `deltaDb ${v}`);
  assert.notEqual(evs[2].status, 'unsettled');
});

test('BUG-016: the sim streams capture chunks in virtual real time → block events arrive DURING the run', async () => {
  // virtual audio clock, not wall-clock ratios (a loaded machine slows both the run and the analysis; team-lead 2026-12-23)
  // E-70: the capture also renders the ≈ 33 s ramp preamble (its reverb runs into segment 0), so under load the sim's
  // lazy mic rendering lags the virtual clock more at speed 20; speed 10 halves that lag (virtual s per real s).
  // S2 (E-94): the measurement also runs the coherent position watch on the main thread; under a full parallel tier the
  // margin at speed 10 fell to ≈ 0 (red 3/3 on the lane), at speed 5 it stays ≈ 22 s even with 8 busy cores
  const adapter = createSimAdapter({ room: 'default', speed: 5 });
  await adapter.open(); adapter.governor.arm(adapter.deviceKey(), { topology: simpleTopology() });
  const ladder = await withLadder(adapter, chans);
  const at = {};
  const m = await runMeasurement({ ladder, adapter, client: createEngineClient({ mode: 'inline' }), plan: confirmedPlan(ladder, { channels: chans }),
    onProgress: (p) => { if (p.type === 'block') at[p.block] = adapter.nowFrame(); } });
  const outputEnd = adapter.lastPlayback.startFrame + adapter.outputTap.playFrames;
  await adapter.close();
  assert.equal(m.status, 'ok');
  assert.ok(at[1] < at[2] && at[2] < at[3], `block events in order: ${JSON.stringify(at)}`);
  // block 1 is complete ~12.4 s after segment 0, i.e. ≈ 45 s into a ≈ 66 s output (33 s preamble): its event must arrive while the output is still playing
  assert.ok(at[1] < outputEnd, `block 1 event at frame ${at[1]}, output ends at ${outputEnd}`);
});
