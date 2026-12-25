// §13.2 programme-input analysis (AE ruling 2026-12-23, architect): input rule, sim adapter, programme-rta (power sum),
// programme-slm (unweighted + true peak), programme-diff (P1), ambient capture, session contract.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ProgrammeCore, ProgrammeDiff, TruePeak, PROGRAMME_UNIT } from '../../../src/engine/live/programme.js';
import { LiveCore } from '../../../src/engine/live/live.js';
import { programmeInputAllowed, STRICT_POLICY, createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { createLive } from '../../../src/engine/live/client.js';
import { validateSession } from '../../../src/contracts/session.js';
import { mulberry32 } from '../../../src/engine/dsp/prng.js';
import { readFileSync } from 'node:fs';
import { decodeGolden } from '../../../src/contracts/golden-codec.js';

const fs = 48000;
const white = (n, rms, seed) => { const r = mulberry32(seed), x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = (r() - 0.5) * Math.sqrt(12) * rms; return x; };

test('programme input rule: loopback/output device allowed with ownOutput flags; not the mic; 1–2 distinct channels', () => {
  const out = { id: 'bh', label: 'Example Interface 16ch' }, mic = { id: 'umik', label: 'UMIK-1' };
  const r = programmeInputAllowed(STRICT_POLICY, { id: 'bh', label: 'Example Interface 16ch' }, [0, 5], mic, out);
  assert.equal(r.why, null);
  assert.deepEqual(r.ownOutput, [true, true], 'D-068: on the output device every channel may carry einmessen\'s own output');
  assert.deepEqual(programmeInputAllowed(createSafetyPolicy({ channels: [0, 1, 2] }), { id: 'bh', label: 'Example Interface 16ch' }, [0, 5], mic, out).ownOutput, [true, false], 'a policy with outputs 1–3');
  assert.deepEqual(programmeInputAllowed(STRICT_POLICY, { id: 'line', label: 'Line in' }, [0, 1], mic, out).ownOutput, [false, false]);
  // architect §13.2: the mic's device is allowed with disjoint channels (Smaart: mic on 1, console on 3/4)
  assert.equal(programmeInputAllowed(STRICT_POLICY, { id: 'umik', label: 'UMIK-1' }, [0], { ...mic, channel: 0 }, out).code, 'programme-overlaps-mic');
  assert.equal(programmeInputAllowed(STRICT_POLICY, { id: 'umik', label: 'UMIK-1' }, [2, 3], { ...mic, channel: 0 }, out).why, null);
  assert.equal(programmeInputAllowed(STRICT_POLICY, { id: 'umik', label: 'UMIK-1' }, [0, 1], { ...mic, channel: 1 }, out).code, 'programme-overlaps-mic');
  for (const ch of [[], [0, 0], [0, 1, 2], [-1], [0.5]]) assert.equal(programmeInputAllowed(STRICT_POLICY, { id: 'line', label: 'x' }, ch, mic, out).code, 'programme-channels', JSON.stringify(ch));
});

test('programme-rta: same RTA, no cal, Z, "dBFS (electrical)"; sum = POWER sum (L+R = +3.01 dB for equal uncorrelated channels)', () => {
  const evs = new Map();
  const core = new ProgrammeCore({ fs, channels: 2, emit: (id, e) => evs.set(id, e) });
  core.subscribe(1, { layer: 'programme-rta', channel: 0, bands: 3, averaging: 'inf' });
  core.subscribe(2, { layer: 'programme-rta', channel: 'sum', bands: 3, averaging: 'inf' });
  assert.throws(() => core.subscribe(3, { layer: 'programme-rta', channel: 2 }), (e) => e.code === 'programme-channels');
  const n = 65536 + 8192 + 4096 * 40, L = white(n, 0.05, 1), R = white(n, 0.05, 2);
  for (let o = 0; o + 4096 <= n; o += 4096) core.push(o, [L.subarray(o, o + 4096), R.subarray(o, o + 4096)]);
  const a = evs.get(1), s = evs.get(2);
  assert.equal(a.unitLabel, PROGRAMME_UNIT); assert.equal(a.calibrated, false); assert.equal(a.weighting, 'Z'); assert.equal(s.channelLabel, 'L+R (power)');
  const i1k = [...a.fHz].findIndex((f) => Math.abs(f - 1000) < 1);
  // equal-level uncorrelated white: sum ≈ L + 3.01 dB (statistical spread over 40 frames ≈ ±0.3 dB)
  assert.ok(Math.abs(s.dbfs[i1k] - a.dbfs[i1k] - 3.01) < 0.5, `${s.dbfs[i1k] - a.dbfs[i1k]}`);
});

test('programme-slm: unweighted RMS, sample peak, true peak (4×): a sine at fs/4 phase 45° has sample peak −3.01 dB below its true peak', () => {
  const tp = new TruePeak();
  const x = Float32Array.from({ length: 4800 }, (_, i) => 0.5 * Math.sin(2 * Math.PI * i / 4 + Math.PI / 4));
  tp.push(x);
  let sp = 0; for (const v of x) sp = Math.max(sp, Math.abs(v));
  assert.ok(Math.abs(20 * Math.log10(sp / 0.5) + 3.01) < 0.01, 'sample peak −3.01 dB');
  assert.ok(Math.abs(20 * Math.log10(tp.peak / 0.5)) < 0.2, `true peak ${20 * Math.log10(tp.peak / 0.5)} dB re amplitude`);
  const evs = [];
  const core = new ProgrammeCore({ fs, channels: 1, ownOutput: [true], emit: (id, e) => evs.push(e) });
  core.subscribe(1, { layer: 'programme-slm', timeWeighting: 'S' });
  const y = white(fs * 3, 0.1, 3);
  for (let o = 0; o < y.length; o += 4096) core.push(o, [y.subarray(o, Math.min(y.length, o + 4096))]);
  const e = evs[evs.length - 1], c = e.perChannel[0];
  assert.ok(Math.abs(c.leqDbfs + 20) < 0.1, `Leq ${c.leqDbfs}`);
  assert.ok(c.truePeakDbtp >= c.samplePeakDbfs);
  assert.equal(c.ownOutput, true); assert.equal(e.unitLabel, PROGRAMME_UNIT);
  assert.ok(!('lcpeakDbfs' in c) && !('weighting' in e), 'no A/C weighting on the programme');
});

test('programme-diff (P1): mic = programme × known shape → normalised diff = shape; hidden bands; ambient stale/missing; τ ≥ 10 s', () => {
  assert.throws(() => new ProgrammeDiff({ fs, tauS: 5 }), (e) => e.code === 'tf-options');
  const mic = new LiveCore({ fs, emit: () => {} }), prog = new ProgrammeCore({ fs, channels: 2, emit: () => {} });
  mic.link(prog);
  let last = null;
  mic.emit = (id, e) => { if (id === 9) last = e; };
  // programme: white L/R band-limited below 8 kHz (one-pole-free: just white) ; mic: (L + R) through a −6 dB gain
  mic.subscribe(9, { layer: 'programme-diff', tauS: 10, ambient: { at: new Date(Date.now() - 31 * 60 * 1000).toISOString(), bands: 6, spectrum: new Float32Array(59).fill(-200) } });
  const secs = 14, n = fs * secs, L = white(n, 0.05, 11), R = white(n, 0.05, 12);
  const m = Float32Array.from(L, (v, i) => 0.5 * (v + R[i]));          // power: 0.25·(P_L + P_R) → −6.02 dB vs the power sum
  for (let o = 0; o + 4096 <= n; o += 4096) { prog.push(o, [L.subarray(o, o + 4096), R.subarray(o, o + 4096)]); mic.push(o, m.subarray(o, o + 4096)); }
  assert.ok(last && last.layer === 'programme-diff');
  assert.equal(last.label, 'approximate (power ratio)');
  assert.ok(last.settled, 'τ elapsed on both');
  assert.ok(last.warnings.includes('ambient-stale'));
  assert.ok(Math.abs(last.offsetDb + 6.02) < 0.3, `offset ${last.offsetDb}`);
  const vis = [...last.diffDb].filter((v, i) => Number.isFinite(v) && last.fHz[i] > 100);
  assert.ok(vis.length > 30 && vis.every((v) => Math.abs(v) < 1), 'flat after normalisation');
  // a programme without HF content (a 200 Hz tone + −90 dBFS white) → the HF bands are hidden (bit 1, < max − 50 dB)
  const d = new ProgrammeDiff({ fs, tauS: 10 });
  const ring = new Float64Array(65536 + 8192), wn = white(ring.length, 3e-5, 5);
  for (let i = 0; i < ring.length; i++) ring[i] = 0.1 * Math.sin(2 * Math.PI * 200 * i / fs) + wn[i];
  d.progFrame([ring, ring], 0, 0); d.micFrame(Float64Array.from(white(ring.length, 0.05, 6)), 0, 0);
  const r = d.read();
  assert.ok(r.warnings.includes('ambient-missing'));
  const hi = [...r.fHz].findIndex((f) => f > 10000);
  assert.equal(r.hidden[hi] & 1, 1); assert.ok(Number.isNaN(r.diffDb[hi]));
});

test('sim adapter: programme input opens on loopback/line or the mic device (disjoint channels), streams 2 channels, loss → no stopAll; live client routes programme layers', async () => {
  const a = createSimAdapter({ room: 'ideal', speed: 20, programme: { levelDbfs: -20 } });
  await a.open();
  await assert.rejects(a.openProgrammeInput({ inputId: 'sim-in', channels: [0] }), (e) => e.code === 'programme-overlaps-mic');
  await assert.rejects(a.openProgrammeInput({ inputId: 'sim-in', channels: [2, 3] }), (e) => e.code === 'input-channels-unavailable', 'the sim caps at 2 channels');
  const shared = await a.openProgrammeInput({ inputId: 'sim-in', channels: [1] });
  assert.equal(shared.sharedWithMic, true); a.closeProgrammeInput();
  await assert.rejects(a.openProgrammeInput({ inputId: 'sim-line', channels: [0, 2] }), (e) => e.code === 'input-channels-unavailable');
  const info = await a.openProgrammeInput({ inputId: 'sim-loop', channels: [0, 1] });
  assert.deepEqual(info.ownOutput, [true, true]);
  assert.equal(info.graph.outputs, 0);
  const live = createLive({ mode: 'inline' });
  live.attach(a);
  const got = { rta: 0, slm: 0 }; let lastSlm = null;
  live.subscribe({ layer: 'programme-rta', channel: 'sum', bands: 3 }, (e) => { got.rta++; assert.equal(e.source, 'programme'); });
  live.subscribe({ layer: 'programme-slm' }, (e) => { got.slm++; lastSlm = e; });
  await new Promise((r) => setTimeout(r, 1800));
  assert.ok(got.rta > 2 && got.slm > 5, JSON.stringify(got));
  assert.ok(Math.abs(lastSlm.perChannel[0].leqDbfs + 20) < 0.5, `programme Leq ${lastSlm.perChannel[0].leqDbfs}`);
  const errs = []; a.on('error', (e) => errs.push(e.code));
  let stopped = 0; const orig = a.stopAll; a.stopAll = () => { stopped++; orig(); };
  a.simulateProgrammeLoss();
  assert.deepEqual(errs, ['programme-input-lost']); assert.equal(stopped, 0, 'nothing plays: no stopAll');
  assert.equal(a.programmeInfo, null);
  const n = got.slm; await new Promise((r) => setTimeout(r, 300)); assert.equal(got.slm, n, 'programme layers stop with the input');
  live.close(); await a.close();
});

test('BUG-044: captureAmbient keeps a per-bin raw ambient in memory; returns the 1/3-oct summary; rta and diff form their bands at use (current cal); stale after 30 min', async () => {
  const evs = new Map();
  const core = new LiveCore({ fs, emit: (id, e) => evs.set(id, e) });
  core.subscribe(1, { layer: 'rta', bands: 6, averaging: 'inf' });
  const y = white(fs * 6, 0.01, 7);
  let o = 0; const push = (n) => { for (const end = o + n; o < end; o += 4096) core.push(o, y.subarray(o, Math.min(y.length, o + 4096))); };
  push(fs * 1.5);
  assert.equal(evs.get(1).ambient.status, 'missing');
  const p = core.captureAmbient(2);
  push(fs * 3);
  const amb = await p;
  // the small summary (+ compatibility fields)
  assert.equal(amb.fHz.length, 31); assert.equal(amb.db.length, 31); assert.equal(amb.spectrum, amb.db); assert.equal(amb.bands, 3);
  assert.ok(Date.parse(amb.at) > 0 && amb.micCalSha === null && amb.calibrated === false && Math.abs(amb.dbfsRms + 40) < 0.2);
  // white noise: 1/3-oct band levels rise 1 dB per band (10 dB per decade)
  assert.ok(Math.abs(amb.db[25] - amb.db[15] - 10) < 1, `${amb.db[25]} ${amb.db[15]}`);
  push(fs * 1);
  const e = evs.get(1);
  assert.equal(e.ambient.status, 'ok'); assert.equal(e.ambient.dbfs.length, e.fHz.length, 'on the subscription\'s own (1/6-oct) bands');
  // current cal at use: a +3 dB cal lowers the ambient bands by exactly 3 dB, no new capture
  const { parseMicCal } = await import('../../../src/engine/cal.js');
  const before = Float32Array.from(e.ambient.dbfs), cal = parseMicCal(['* +3', ...[10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 24000].map((f) => `${f}\t3.0`)].join('\n'));
  cal.sha256 = 'b'.repeat(64);
  core.setMicCal(cal); push(fs * 0.5);
  const after = evs.get(1).ambient.dbfs;
  // E-61a: −3 dB where the Z band of G is flat; at its edges also the Z band's attenuation
  const { calShapeDb } = await import('../../../src/engine/live/calshape.js');
  const fc = e.fHz;
  for (let i = 5; i < after.length; i += 7) {
    const z = calShapeDb(null, fc[i]), d = after[i] - before[i];
    assert.ok(Math.abs(d + 3 - z) < 0.01 + Math.abs(z) * 0.5, `band ${i} (${fc[i].toFixed(0)} Hz): ${before[i]} → ${after[i]} (Z ${z.toFixed(2)})`);
  }
  // the diff uses it automatically at 1/6 oct; > 30 min → stale (rule b dropped, never a silent pass)
  const d = new ProgrammeDiff({ fs, tauS: 10, live: (rta) => ({ status: core.ambientStatus(), db: core.ambientBands(rta) }) });
  const ring = Float64Array.from(white(65536 + 8192, 0.01, 8)); d.progFrame([ring], 0, 0); d.micFrame(ring, 0, 0);
  assert.equal(d.read().ambient, 'ok');
  assert.equal(core.ambientStatus(Date.now() + 31 * 60 * 1000), 'stale');
  const d2 = new ProgrammeDiff({ fs, tauS: 10, live: () => ({ status: 'stale', db: null }) }); d2.progFrame([ring], 0, 0); d2.micFrame(ring, 0, 0);
  assert.ok(d2.read().warnings.includes('ambient-stale')); assert.equal(d2.read().ambient, 'stale');
  // a new live session (new core) has no ambient
  assert.equal(new LiveCore({ fs, emit: () => {} }).ambientStatus(), 'missing');
});

test('session contract: setup.programmeInput { deviceLabel, channels } | null', () => {
  const s = decodeGolden(JSON.parse(readFileSync(new URL('../../../src/contracts/golden/session.json', import.meta.url), 'utf8')));
  const ok = (pi) => validateSession({ ...s, setup: { ...s.setup, programmeInput: pi } }).ok;
  assert.ok(ok(null)); assert.ok(ok({ deviceLabel: 'Example Interface 16ch', channels: [0, 1] }));
  assert.ok(!ok({ deviceLabel: 'x', channels: [] })); assert.ok(!ok({ deviceLabel: 'x', channels: [1, 1] })); assert.ok(!ok({ channels: [0] }));
});

test('rule (b): a fresh ambient hides bands where the mic is < ambient + 10 dB (bit 2)', () => {
  const d = new ProgrammeDiff({ fs, tauS: 10, ambient: { at: new Date().toISOString(), bands: 6, spectrum: new Float32Array(59).fill(-30) } });
  const ring = Float64Array.from(white(65536 + 8192, 0.01, 8));           // mic ≈ −40 dBFS total → every band < −30 + 10
  d.progFrame([ring], 0, 0); d.micFrame(ring, 0, 0);
  const r = d.read();
  assert.ok(!r.warnings.includes('ambient-stale') && !r.warnings.includes('ambient-missing'));
  assert.ok([...r.hidden].every((h) => h & 2));
});

test('architect §13.2 (static): the programme worklet has 0 outputs, is never connected onwards, never gets the watchdog port', () => {
  const src = readFileSync(new URL('../../../src/engine/io/webaudio.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('async openProgrammeInput('), src.indexOf('get programmeInfo()')).replace(/\/\/.*$/gm, '');
  assert.match(body, /CAPTURE_PROCESSOR_NAME, \{ numberOfInputs: 1, numberOfOutputs: 0,/);
  assert.doesNotMatch(body, /node\.connect\(/);
  assert.doesNotMatch(body, /watchdog-port/);
  assert.doesNotMatch(body, /\b(master|gate|destination)\b/);
});

test('?ambientAgeS= (QE, BUG-044 E2E): only under audio=sim; a dated ambient reads stale', async () => {
  const { ambientAgeFromSearch } = await import('../../../src/engine/live/live.js');
  assert.equal(ambientAgeFromSearch('?audio=sim&ambientAgeS=1900', 'sim'), 1900000);
  for (const [q, m] of [['?audio=live&ambientAgeS=1900', 'live'], ['?ambientAgeS=1900', 'off'], ['?ambientAgeS=1900', 'node'], ['?audio=sim&ambientAgeS=-5', 'sim'],
    ['?audio=sim&ambientAgeS=1e4', 'sim'], ['?audio=sim&ambientAgeS=99999', 'sim'], ['?audio=sim&ambientAgeS=1&ambientAgeS=2', 'sim']]) assert.equal(ambientAgeFromSearch(q, m), 0, `${q} ${m}`);
  const core = new LiveCore({ fs, emit: () => {}, ambientAgeOffsetMs: 1900000 });
  const p = core.captureAmbient(2), y = white(fs * 4, 0.01, 7);
  for (let o = 0; o < y.length; o += 4096) core.push(o, y.subarray(o, Math.min(y.length, o + 4096)));
  await p;
  assert.equal(core.ambientStatus(), 'stale');
});

test('captureAmbient is abortable (Esc/STOP): resolves { cancelled: true } within 100 ms; the previous ambient is untouched', async () => {
  const core = new LiveCore({ fs, emit: () => {} });
  const y = white(fs * 8, 0.01, 7);
  let o = 0; const push = (n) => { for (const end = o + n; o < end; o += 4096) core.push(o, y.subarray(o, Math.min(y.length, o + 4096))); };
  const p1 = core.captureAmbient(2); push(fs * 3); const first = await p1;
  const held = core.ambient;
  const ac = new AbortController(), p2 = core.captureAmbient(10, { signal: ac.signal });
  push(fs * 1);
  const t0 = Date.now(); ac.abort();
  assert.deepEqual({ ...(await p2) }, { cancelled: true });
  assert.ok(Date.now() - t0 < 100);
  assert.equal(core.ambient, held, 'the previous ambient stays'); assert.equal(core.ambientJobs.size, 0);
  push(fs * 3);
  assert.equal(core.ambient, held, 'a cancelled job never lands later');
  assert.ok(first.db.length === 31);
  // pre-aborted signal → immediate
  const ac2 = new AbortController(); ac2.abort();
  assert.deepEqual({ ...(await core.captureAmbient(10, { signal: ac2.signal })) }, { cancelled: true });
  // the inline client passes the signal through
  const { createLive } = await import('../../../src/engine/live/client.js');
  const live = createLive({ mode: 'inline' });
  const ac3 = new AbortController(); ac3.abort();
  assert.deepEqual({ ...(await live.captureAmbient(10, { signal: ac3.signal })) }, { cancelled: true });
  live.close();
});
