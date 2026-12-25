// Measure run state machine on the engine's sim adapter (no sound): start → playing → analysing → review → keep;
// STOP discards; review blocks the next start; Redo/Discard; countdown cancel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, initialState } from '../../../src/ui/state/store.js';
import { createAudioService } from '../../../src/ui/services/audio.js';
import { createEngineBridge } from '../../../src/ui/services/engine-bridge.js';
import { createMeasureService, makePositions, nextPosition, summarize, ladderValidity } from '../../../src/ui/services/measure.js';
import { createLadderService, ladderAbortText, ladderDurationS, watchdogText } from '../../../src/ui/services/ladder.js';
import { makeSession } from '../../../src/ui/services/session.js';
import { LRSUB } from './fixtures.js';

let eng = null;
try { eng = await import('../../../src/engine/index.js'); } catch { /* not there */ }
const skip = !(eng && eng.runMeasurement && eng.createAdapter) && 'engine runMeasurement not available';

async function setup({ withLadder = true } = {}) {
  const toasts = [];
  const session = { ...makeSession('t', undefined, { channels: LRSUB }), positions: makePositions() };
  session.setup.blocks = 2;
  const store = createStore({ ...initialState(), session });
  const audio = createAudioService({ store, toast: (t) => toasts.push(t) });
  const bridge = await createEngineBridge(eng, 'sim', { speed: 50 });
  audio.init(bridge, 'engine');
  const d = await audio.listDevices();
  await audio.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id });
  audio.arm();
  const saved = [];
  const rows = new Map();
  const db = { measurements: { put: async (m) => { saved.push(m); rows.set(m.id, m); }, get: async (id) => rows.get(id), delete: async (id) => { rows.delete(id); } } };
  let ladder = null;
  const measure = createMeasureService({ store, audio, db, toast: (t) => toasts.push(t), getEngine: async () => eng, getLadder: () => ladder && ladder.current() });
  ladder = createLadderService({ store, audio, getEngine: async () => eng, planFor: (e) => measure.planFor(e) });
  if (withLadder) { const r = await ladder.run(); assert.ok(r.ok, r.reason); }
  return { store, audio, measure, ladder, bridge, toasts, saved, rows };
}
const waitFor = async (pred, ms = 20000) => { const t0 = Date.now(); while (!pred()) { if (Date.now() - t0 > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 20)); } };

test('pattern and next-position helpers', () => {
  const p = makePositions();
  assert.equal(p.length, 7); assert.equal(p.filter((x) => x.isMlp).length, 1); assert.equal(p.filter((x) => x.bassCluster).length, 5);
  const s = { positions: p };
  assert.equal(nextPosition(s, {}), 'P1');
  assert.equal(nextPosition(s, { a: { positionId: 'P1' } }, 'P1'), 'P2');
  assert.equal(nextPosition(s, { a: { positionId: 'P1' }, b: { positionId: 'P2' } }, 'P7'), 'P3');
});

test('sim run: playing → analysing → review → keep; band shows the run; next start blocked while in review', { skip, timeout: 60000 }, async () => {
  const { store, measure, audio, bridge, saved } = await setup();
  const phases = new Set();
  const off = store.subscribe((s) => phases.add(s.measure.phase));
  const r = await measure.start('P1');
  assert.ok(r.ok, r.reason);
  await waitFor(() => store.get().audio.playing);
  assert.equal(store.get().audio.playing.kind, 'measure');
  assert.equal(store.get().audio.playing.label, 'Measure P1');
  await waitFor(() => store.get().measure.phase === 'review');
  off();
  assert.ok(phases.has('playing') && phases.has('analysing'));
  assert.equal(store.get().audio.playing, null, 'output ended before review');
  const m = store.get().measure.pendingResult.measurement;
  assert.ok(['ok', 'invalid'].includes(m.status), m.status);
  assert.equal(m.positionId, 'P1'); assert.ok(m.id);
  assert.equal(audio.blockReason({ outs: [0, 1, 2], kind: 'measure' }), 'Keep or discard the last result first.');
  audio.stopAll('esc');
  assert.equal(store.get().measure.phase, 'review', 'Esc never discards in review');
  await measure.keep();
  assert.equal(saved.length, 1);
  assert.equal(store.get().measure.phase, 'idle');
  assert.deepEqual(store.get().session.measurementIds, [m.id]);
  assert.equal(store.get().measurements[m.id].positionId, 'P1');
  assert.equal(store.get().measure.activePositionId, 'P2', 'advances to the next position');
  assert.equal(store.get().measure.lastRun.positionId, 'P1', 'UX P1-6: the last run stays visible after Keep');
  assert.equal(store.get().measure.lastRun.measurementId, m.id);
  assert.equal(store.get().audio.governor.armed, true);
  await bridge.close();
});

test('sim run: STOP while playing discards (nothing saved, back to idle)', { skip, timeout: 60000 }, async () => {
  const { store, measure, audio, bridge, toasts, saved } = await setup();
  assert.ok((await measure.start('P2')).ok);
  await waitFor(() => store.get().measure.phase === 'playing' && store.get().audio.playing);
  audio.stopAll('button');
  assert.equal(store.get().measure.phase, 'idle');
  assert.equal(store.get().audio.playing, null);
  assert.match(toasts.at(-1), /Measurement P2 stopped — nothing saved/);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(store.get().measure.phase, 'idle', 'late engine result ignored');
  assert.equal(saved.length, 0);
  await bridge.close();
});

test('countdown: Esc cancels before any output; redo/discard', { skip, timeout: 60000 }, async () => {
  const { store, measure, audio, bridge } = await setup();
  store.set((s) => ({ ...s, measure: { ...s.measure, startDelayS: 3 } }));
  assert.ok((await measure.start('P1')).ok);
  assert.equal(store.get().measure.phase, 'countdown');
  assert.ok(store.get().audio.countdown);
  audio.stopAll('esc');
  assert.equal(store.get().measure.phase, 'idle');
  assert.equal(store.get().audio.countdown, null);
  await new Promise((r) => setTimeout(r, 3200));
  assert.equal(store.get().audio.playing, null, 'nothing started after the cancelled countdown');
  await bridge.close();
});

test('summarize keeps only small fields', () => {
  const s = summarize({ id: 'M', positionId: 'P1', status: 'ok', sampleRate: 48000, analysis: { engineVersion: 'x', driftPpm: 8 },
    channels: [{ out: 0, role: 'L', kind: 'main', ir: new Float32Array(10), quality: { grade: 'good', q10Db: 40, usefulBandHz: [150, 12000] }, tPeakS: 0.2 }] });
  assert.ok(!JSON.stringify(s).includes('ir'));
  assert.equal(s.channels[0].grade, 'good');
});

test('run monitor helpers: labels per §11.3, Q10 trend per §11.4, first-result ETA', async () => {
  const { interimLabel, q10Trend, firstResultEtaS } = await import('../../../src/ui/services/measure.js');
  assert.equal(interimLabel({ block: 1 }, 3).text, 'preliminary (block 1/3)');
  assert.equal(interimLabel({ block: 2, deltaDb: 0.6 }, 3).key, 'converging');
  assert.equal(interimLabel({ block: 2, deltaDb: 0.15 }, 3).key, 'stable');
  assert.equal(interimLabel({ block: 2, deltaDb: 2.4 }, 3).cls, 'warn');
  assert.equal(q10Trend(28, 31, 2).arrow, '↗'); assert.equal(q10Trend(28, 28.3, 2).arrow, '→'); assert.equal(q10Trend(30, 27, 3).arrow, '↘');
  assert.equal(q10Trend(null, 30, 2), null);
  const pr = { prerollS: 1.5, segS: 2.73, M: 4, elapsedS: 0 };
  assert.ok(Math.abs(firstResultEtaS(pr, 3) - (1.5 + 4 * 2.73 + 0.3)) < 1e-9);
  assert.ok(firstResultEtaS(pr, 1) < 5);
});

test('sim run delivers prepare + block events into measure.monitor (D-040)', { skip, timeout: 60000 }, async () => {
  const { store, measure, bridge } = await setup();
  assert.ok((await measure.start('P1')).ok);
  const t0 = Date.now();
  while (store.get().measure.phase !== 'review' && Date.now() - t0 < 40000) await new Promise((r) => setTimeout(r, 50));
  const mo = store.get().measure.monitor;
  assert.ok(mo.stimulus && Object.keys(mo.stimulus).length === 3, 'stimulus per output');
  assert.ok(mo.blocks.length >= 1, 'block events');
  assert.ok(mo.grid && mo.grid.length > 10, 'grid from block 1');
  assert.ok(mo.ambient && mo.ambient.fHz && mo.ambient.dbfs && mo.ambient.calibrated === false, 'UX R4: pre-roll ambient from block 1');
  const b = mo.blocks.at(-1);
  assert.ok(b.perDriver['0'] && b.perDriver['0'].magDb.length === mo.grid.length);
  await bridge.close();
});


test('E-14b / E-90: no measurement without a level ladder; the ladder result unlocks it; a quieter trim keeps it valid, a louder level is refused', { skip, timeout: 90000 }, async () => {
  const { store, measure, ladder, audio } = await setup({ withLadder: false });
  let r = await measure.start('P1');
  assert.equal(r.ok, false); assert.equal(r.code, 'ladder-required'); assert.match(r.reason, /level ladder first/);
  assert.equal(store.get().audio.playing, null, 'nothing played');
  const lr = await ladder.run();
  assert.ok(lr.ok, lr.reason);
  assert.equal(store.get().ladder.phase, 'done');
  const lad = store.get().session.setup.levelLadder;
  assert.ok(lad && lad.deviceKey && Object.keys(lad.channels).length === 3);
  assert.equal((await measure.ladderStatus()).state, 'ok');
  // AE (E-90 v1.56) / worker-engine option (a): a QUIETER trim keeps the ladder valid
  store.set((s) => ({ ...s, session: { ...s.session, setup: { ...s.session.setup, channels: s.session.setup.channels.map((c, i) => (i === 1 ? { ...c, trimDb: Math.max(-20, (c.trimDb || 0) - 3) } : c)) } } }));
  assert.equal((await measure.ladderStatus()).state, 'ok', 'a quieter trim keeps the ladder');
  // … a level above what the ladder confirmed is refused by the engine (never silently clamped by it)
  store.set((s) => ({ ...s, session: { ...s.session, setup: { ...s.session.setup, levelDbfsRms: s.session.setup.levelDbfsRms + 5 } } }));
  r = await measure.start('P1');
  if (r.ok) await new Promise((res) => { const t = setInterval(() => { if (store.get().measure.phase === 'idle') { clearInterval(t); res(); } }, 50); });
  const err = store.get().measure.errors?.P1;
  assert.ok(!r.ok || (err && err.code === 'level-above-confirmed'), `refused: ${JSON.stringify(r)} ${JSON.stringify(err)}`);
  audio.stopAll('test');
});

test('ladder texts: abort reasons per ux-spec §5.6, stale "what", watchdog banner, duration', () => {
  const nameOf = (o) => ['L', 'R', 'Sub'][o];
  const partial = { channels: { 2: { steps: [{ levelDbfs: -50, rmsDbfs: -60, peakDbfs: -48, inBandDbfs: -62 }, { levelDbfs: -45, rmsDbfs: -20, peakDbfs: -8.04, inBandDbfs: -50 }] } } };
  assert.match(ladderAbortText({ code: 'ladder-peak', channel: 2, levelDbfs: -45, partial }, nameOf).text, /mic peaked at −8\.0 dBFS on Sub at −45\.0 dBFS/);
  assert.match(ladderAbortText({ code: 'ladder-loud', channel: 2, levelDbfs: -45, partial }, nameOf).text, /Sub was louder .* \(5\.0 dB over\)/);
  assert.match(ladderAbortText({ code: 'ladder-nonlinear', channel: 2, levelDbfs: -45, partial }, nameOf).text, /5\.0 dB more in, 12\.0 dB at the mic/);
  assert.match(ladderAbortText({ code: 'ladder-no-signal', channel: 0, levelDbfs: -35 }, nameOf).text, /no sound from L reached the mic at −40 dBFS/);
  const sum = { deviceKey: 'k', sampleRate: 48000, channels: { 0: { kind: 'main', trimDb: 0, stimulusHpHz: null }, 2: { kind: 'sub', trimDb: 0, stimulusHpHz: null } } };
  const raw = { sessionToken: 't1', deviceKey: () => 'k' };
  const plan = { sampleRate: 48000, channels: [{ out: 0, kind: 'main', trimDb: 0 }, { out: 2, kind: 'sub', trimDb: 0 }] };
  const cur = { handle: {}, token: 't1', summary: sum, atMs: 1000 };
  assert.equal(ladderValidity(null, raw, plan).state, 'none');
  assert.equal(ladderValidity(cur, raw, plan, { now: 2000 }).state, 'ok');
  assert.equal(ladderValidity(cur, { ...raw, sessionToken: 't2' }, plan, { now: 2000 }).what, 'audio was reopened');
  assert.equal(ladderValidity(cur, { ...raw, deviceKey: () => 'x' }, plan, { now: 2000 }).what, 'audio device changed');
  assert.equal(ladderValidity(cur, raw, plan, { now: 1000 + 31 * 60 * 1000 }).state, 'ok', 'BUG-104: no age limit');
  assert.equal(ladderValidity(cur, raw, { ...plan, channels: [{ out: 0, kind: 'main', trimDb: 0, stimulusHpHz: 2000 }] }, { now: 2000 }).what, 'protection high-pass of output 1 changed');
  assert.equal(ladderValidity({ ...cur, invalidatedBy: 'watchdog' }, raw, plan, { now: 2000 }).what, 'acoustic watchdog tripped');
  assert.match(watchdogText('mic-rms-expected', 'Sub'), /much louder than expected on Sub\. Nothing saved/);
  assert.equal(Math.round(ladderDurationS(3, 4)), 37);
});

test('shortWhat: engine ladderCheck reasons → short chip text', async () => {
  const { shortWhat } = await import('../../../src/ui/services/measure.js');
  assert.equal(shortWhat('trim of output 2 changed since the ladder'), 'trim of output 2 changed');
  assert.equal(shortWhat('ladder ran in another audio session (reopen, device change or watchdog trip): run it again'), 'audio was reopened');
  assert.equal(shortWhat('output 3 was not part of the ladder'), 'output 3 not in the ladder');
});

test('BUG-047 (AD §35 LD-1/2/4): the band shows only the governor-checked program, never UI intent or inferred steps', async () => {
  const { bandNow, bandOutsText } = await import('../../../src/ui/services/ladder.js');
  const chans = [{ out: 0, name: 'Main L', role: 'L' }, { out: 1, name: 'Main R', role: 'R' }, { out: 2, name: 'Sub', role: 'Sub' }];
  // the UI registered the ladder with its TARGET level −35; the engine plays −50 on out 0
  const playing = { kind: 'ladder', label: 'Level ladder', outs: [0, 1, 2], names: ['Main L', 'Main R', 'Sub'], channels: ['L', 'R', 'Sub'], levelDbfs: -35, durationS: 37 };
  const step = Object.freeze({ playing: true, kind: 'pink', outs: [0], levelDbfsRms: { 0: -50 }, ladderStep: { out: 0, levelDbfs: -50, index: 1, hpHz: null, verify: false, probe: false } });
  const b = bandNow(playing, step, chans);
  assert.equal(b.levelDbfs, -50, 'never the registered −35');
  assert.equal(b.label, 'Level ladder Main L');
  assert.equal(b.stepText, 'step 1');
  assert.deepEqual(b.outs, [0]); assert.deepEqual(b.names, ['Main L']); assert.equal(b.checked, true);
  // between steps (playing:false → checked null): no level at all, not the target
  const gap = bandNow(playing, null, chans);
  assert.equal(gap.levelDbfs, null); assert.equal(gap.checked, false); assert.equal(gap.label, 'Level ladder');
  // LD-4: a verify-ladder step and the tweeter probe
  assert.equal(bandNow(playing, { ...step, ladderStep: { ...step.ladderStep, verify: true } }, chans).label, 'Verify ladder Main L');
  const probe = bandNow(playing, { ...step, outs: [1], levelDbfsRms: { 1: -50 }, ladderStep: { out: 1, levelDbfs: -50, index: 1, hpHz: 900, verify: true, probe: true } }, chans);
  assert.equal(probe.stepText, 'tweeter probe'); assert.equal(probe.hpHz, 900);
  // multi-output program: the band shows the max, the tooltip lists every output
  const plan = { playing: true, kind: 'plan', planKind: 'design', outs: [0, 1, 2], levelDbfsRms: { 0: -45, 1: -46, 2: -48 } };
  const m = bandNow({ kind: 'measure', label: 'Measure P1', outs: [0, 1, 2], levelDbfs: -30, durationS: 36 }, plan, chans);
  assert.equal(m.levelDbfs, -45); assert.equal(m.label, 'Measure P1');
  assert.equal(bandOutsText(m, (x) => x.toFixed(1)), 'Main L -45.0 · Main R -46.0 · Sub -48.0 dBFS RMS');
  // engine output the UI never registered: still shown (never hide sound)
  const orphan = bandNow(null, { playing: true, kind: 'pink', outs: [5], levelDbfsRms: { 5: -50 } }, chans);
  assert.equal(orphan.label, 'Pink noise'); assert.equal(orphan.levelDbfs, -50); assert.deepEqual(orphan.names, ['out 6']);
  assert.equal(bandNow(null, null, chans), null);
  assert.equal(bandNow(null, { playing: false, reason: 'ended' }, chans), null);
});

test('BUG-047: the audio service mirrors the adapter playing event into audio.checked (mock adapter)', async () => {
  const { createMockAdapter } = await import('../../../src/ui/services/mock-adapter.js');
  const store = createStore(initialState());
  const a = createMockAdapter();
  const audio = createAudioService({ store, toast: () => {}, adapter: a, adapterSource: 'mock' });
  audio.init(a, 'mock');
  await a.open({ outputId: 'mock-bh16', inputId: 'mock-umik' }); a.governor.arm('k');
  const pb = a.play({ signalType: 'pink', channels: [1], levelsDbfs: { 1: -52 }, maxDurationS: 1 });
  assert.deepEqual(store.get().audio.checked.levelDbfsRms, { 1: -52 });
  pb.stop();
  assert.equal(store.get().audio.checked, null);
});

test('UX §14 P1-6: lastRunSummary / runVerdict', async () => {
  const { lastRunSummary, runVerdict } = await import('../../../src/ui/services/measure.js');
  const m = { id: 'm1', positionId: 'P1', status: 'ok', analysis: { driftPpm: 8.04 },
    channels: [{ out: 0, role: 'L', quality: { grade: 'good', q10Db: 61.2 } }, { out: 1, role: 'R', quality: { grade: 'ok', q10Db: 60 } }, { out: 2, role: 'Sub', quality: { grade: 'good', q10Db: NaN } }] };
  const names = { 0: 'Main L', 1: 'Main R', 2: 'Sub' };
  const r = lastRunSummary(m, (c) => names[c.out]);
  assert.equal(r.positionId, 'P1');
  assert.equal(r.grade, 'ok');
  assert.deepEqual(r.q10.map((q) => q.q10Db), [61.2, 60, null]);
  assert.equal(r.driftPpm, 8.04);
  assert.equal(r.verdict, 'Usable: fine, but Main R is a bit noisy in its band.');
  assert.equal(lastRunSummary({ ...m, status: 'invalid' }).grade, null);
  assert.match(runVerdict({ ...m, status: 'invalid' }), /invalid/);
  assert.equal(runVerdict({ ...m, channels: [m.channels[0]] }), 'Good: clean enough for the design.');
  assert.equal(lastRunSummary({ ...m, analysis: {} }).driftPpm, null);
});

test('band label drops the name its single chip already shows', async () => {
  const { bandLabel } = await import('../../../src/ui/services/ladder.js');
  assert.equal(bandLabel({ label: 'Level ladder Main L', names: ['Main L'] }), 'Level ladder');
  assert.equal(bandLabel({ label: 'Identify Sub', names: ['Sub'] }), 'Identify');
  assert.equal(bandLabel({ label: 'Measure P1', names: ['Main L', 'Main R', 'Sub'] }), 'Measure P1');
  assert.equal(bandLabel({ label: 'Level check Main L', names: ['Main R'] }), 'Level check Main L');
});

test('live-run texts: capture-gap has its own cause/action; the watchdog shows the level (from the last ramp level if the engine sends none)', async () => {
  const { ladderAbortText, watchdogText } = await import('../../../src/ui/services/ladder.js');
  const nameOf = (o) => ({ 0: 'Main L', 1: 'Main R', 2: 'Sub' }[o]);
  const cg = ladderAbortText({ code: 'capture-gap', channel: null, levelDbfs: null }, nameOf, { lastLevelDbfs: -41.2, lastOut: 1 }).text;
  assert.match(cg, /Stopped at −41\.2 dBFS: the recording lost audio/); assert.doesNotMatch(cg, /failed on a driver/);
  assert.match(ladderAbortText({ code: 'capture-late', channel: null }, nameOf).text, /started the recording too late\. That's on our side/);
  assert.match(ladderAbortText({ code: 'capture-gap', message: 'microphone track ended' }, nameOf).text, /microphone disappeared/);
  const wd = ladderAbortText({ code: 'watchdog-tripped', channel: null, levelDbfs: null }, nameOf, { lastLevelDbfs: -38, lastOut: 2 }).text;
  assert.match(wd, /watchdog on Sub at −38\.0 dBFS/); assert.doesNotMatch(wd, /—/);
  assert.doesNotMatch(ladderAbortText({ code: 'watchdog-tripped', channel: 0 }, nameOf).text, / at — dBFS/, 'no level known: no "at —"');
  assert.match(watchdogText('mic-peak', 'Main L', -40), /on Main L at −40\.0 dBFS/);
  assert.match(ladderAbortText({ code: 'weird-new', channel: 0, levelDbfs: -45 }, nameOf).text, /stopped on Main L at −45\.0 dBFS \(weird-new\)/);
});

test('E-70c ladder texts (ux-spec v1.47 §5.6): stop codes carry their numbers; chips; warnings; reference reset (EC-3)', async () => {
  const L = await import('../../../src/ui/services/ladder.js');
  const nameOf = (o) => ({ 0: 'Main L', 1: 'Main R', 2: 'Sub' }[o]);
  // ux-spec v1.146: chain-too-quiet by the engine's confirmGate; the margin only in the value line
  const tq = (gate, m = 6.4) => L.ladderAbortText({ code: 'chain-too-quiet', channel: 2, levelDbfs: -35, channels: { 2: { verdict: 'chain-too-quiet', marginDb: m, confirmed: false, confirmGate: gate } } }, nameOf, { capDbfs: -35 });
  const q = tq('the test signal is too weak at the mic (Z 12.0 dB < 25.0)');
  assert.equal(q.text, "✕ Not confirmed: einmessen couldn't clearly detect Sub's test signal even at its top level (−35.0 dBFS). Allow a higher level (Highest digital level, up to −35 dBFS), or try again in a quieter moment. More amplifier gain or a closer mic would also help.");
  assert.equal(q.value, '6 dB relative to the room noise in its band');
  assert.match(tq('the level rise could not be checked even once').text, /^✕ Not confirmed: Sub's signal stayed too weak to check that it rises properly/);
  assert.match(tq('its speaker type could not be checked').text, /^✕ Not confirmed: einmessen couldn't check that Sub plays the expected kind of sound\./);
  assert.equal(tq('x', -3.2).value, '−3 dB relative to the room noise in its band');
  assert.doesNotMatch(q.text, /at least 10 dB|blocks/);
  assert.match(L.ladderAbortText({ code: 'chain-too-quiet', channel: 2, channels: {} }, nameOf).text, /up to the cap dBFS|up to the cap/);
  assert.match(L.ladderAbortText({ code: 'sudden-onset', channel: 0, levelDbfs: -42, message: 'the speaker came on abruptly (+12.3 dB within 1 s at -42.0 dBFS)' }, nameOf).text, /^✕ Stopped: Main L came on abruptly \(\+12\.3 dB at the mic within 0\.5 s/);
  assert.match(L.ladderAbortText({ code: 'unexpected-speaker', channel: 2, levelDbfs: -40 }, nameOf, { wayOf: () => 'sub' }).text, /doesn't fit a sub \(too much bass or treble/);
  assert.match(L.ladderAbortText({ code: 'noisy-room', channel: 1, levelDbfs: -44 }, nameOf).text, /too noisy to check that Main R rises steadily/);
  assert.match(L.ladderAbortText({ code: 'ladder-no-signal', channel: 1, levelDbfs: -40 }, nameOf).text, /no sound from Main R reached the mic at −40 dBFS/);
  assert.equal(L.ladderAbortText({ code: 'noisy-room', channel: 1 }, nameOf).channel, 1);
  assert.deepEqual(L.ladderVerdictText({ verdict: 'ok', marginDb: 18.44, confirmed: true }), { ok: true, text: '✓ confirmed · 18 dB above room noise' });
  assert.equal(L.ladderVerdictText({ verdict: 'ok', marginDb: 18.44, confirmed: true, confirmedDbfs: -28 }).text, '✓ confirmed at −28 dBFS · 18 dB above room noise');
  assert.equal(L.ladderVerdictText({ verdict: 'ok', marginDb: -4.4, confirmed: true, confirmedDbfs: -28 }).text, '✓ confirmed at −28 dBFS · detected 4 dB below room noise');   // v1.145
  const notes = L.ladderDriverNotes('low-margin', [0, 1, 2], { 0: { lowMargin: { marginDb: 24.2, blocks: 6 }, confirmedDbfs: -30 }, 1: { lowMargin: { marginDb: 14, blocks: 10 } }, 2: { lowMargin: { marginDb: -5, blocks: 10 } } }, nameOf);
  assert.deepEqual(notes.map((n) => n.sev), ['info', 'warning', 'warning']);
  assert.match(notes[0].text, /^ⓘ Main L reaches 24 dB above the room noise at −30\.0 dBFS/);
  assert.match(notes[1].text, /^! Main R reaches only 14 dB above the room noise\./);
  assert.equal(notes[2].text, "! Sub's test signal is clearly detected, but 5 dB below the room noise in its band. The measurement will be noisy: use 10 blocks.");
  assert.match(L.ladderDriverNotes('late-presence', [2], { 2: { presenceAtDb: -42.3 } }, nameOf)[0].text, /only became detectable at −42\.3 dBFS, because the room is louder than Sub/);
  assert.equal(L.levelAboveConfirmedText({ levelDbfs: -25, driver: 'Sub', confirmedDbfs: -28, marginDb: 31.6 }), '✕ Not started: −25 dBFS is above what the level ladder confirmed for Sub (−28 dBFS), which already gives 32 dB above the room noise. Lower the level to −28 dBFS. If a region of the result is still noisy (often the deep bass), use more blocks instead of more level.');
  assert.deepEqual(L.ladderVerdictText({ verdict: 'chain-too-quiet', marginDb: 6.1, confirmed: false }), { ok: false, text: '✕ too quiet' });
  assert.equal(L.ladderVerdictText({ verdict: 'ladder-nonlinear' }).text, '✕ not in step');
  assert.equal(L.ladderVerdictText(undefined), null);
  assert.match(L.ladderWarningText('silent-at-start', 'Sub'), /^ⓘ Sub isn't audible yet at the start level \(−50 dBFS\)/);
  assert.match(L.ladderWarningText('silent-at-start', ['Main L', 'Main R', 'Sub']), /^ⓘ Main L, Main R and Sub aren't audible yet/);
  assert.match(L.ladderWarningText('silent-at-start', []), /^ⓘ A speaker isn't audible yet/);
  assert.match(L.ladderWarningText('noisy-room'), /^! The room isn't quiet/);
  assert.match(L.referenceResetText({ out: 2, by: 'chain-too-quiet' }, nameOf), /^ⓘ Sub: the comparison with the previous session was reset \(because the chain was too quiet\)/);
});

test('US-011: a re-measure is take 2 (active); the superseded take loses its raw recording unless pinned (D-039 §6)', { skip, timeout: 120000 }, async () => {
  const { store, measure, bridge, rows } = await setup();
  const run = async () => {
    const r = await measure.start('P1'); assert.ok(r.ok, r.reason);
    await waitFor(() => store.get().measure.phase === 'review');
    const id = store.get().measure.pendingResult.measurement.id;
    await measure.keep();
    return id;
  };
  const t1 = await run();
  assert.equal(store.get().measurements[t1].hasRecording, !!rows.get(t1).recording);
  const t2 = await run();
  assert.equal(rows.get(t2).take, 2);
  assert.equal(store.get().session.positions.find((p) => p.id === 'P1').activeTakeId, t2);
  assert.equal(rows.get(t1).recording, null, 'superseded, unpinned: raw recording dropped');
  assert.equal(store.get().measurements[t1].hasRecording, false);
  assert.ok(rows.get(t1).channels && rows.get(t1).channels.length, 'its results stay');
  assert.ok(Array.isArray(store.get().measure.takeChecks.P1), 'new-take checks ran against the active take');
  // a pinned take keeps its raw recording when the next take replaces it
  assert.ok((await measure.pinTake(t2, true)).ok);
  assert.equal(store.get().measurements[t2].pinned, true);
  const t3 = await run();
  assert.ok(rows.get(t2).recording, 'pinned: raw recording kept');
  assert.equal(rows.get(t3).take, 3);
  await bridge.close();
});

test('AD HD-1 (HOLD-1): after the ladder lowers and holds, the band shows the held level (from its frame on), every output shifted alike', async () => {
  const { bandNow } = await import('../../../src/ui/services/ladder.js');
  const chans = [{ out: 0, name: 'Main L', role: 'L' }, { out: 2, name: 'Sub', role: 'Sub' }];
  const playing = { kind: 'ladder', label: 'Level ladder', outs: [0, 2], levelDbfs: -30, durationS: 40 };
  const ck = { playing: true, kind: 'pink-set', outs: [0, 2], levelDbfsRms: { 0: -30, 2: -32 }, ladderStep: { out: null, levelDbfs: -30, index: 4 } };
  assert.equal(bandNow(playing, ck, chans).levelDbfs, -30);
  const held = { ...ck, held: { levelDbfs: -31.2, atFrame: 48000, outs: [0, 2] } };
  assert.equal(bandNow(playing, held, chans, 47000).levelDbfs, -30, 'before the hold frame: unchanged');
  const b = bandNow(playing, held, chans, 48128);
  assert.ok(Math.abs(b.levelDbfs + 31.2) < 1e-9); assert.equal(b.held, true); assert.equal(b.ramp, null);
  assert.deepEqual(b.perOut.map((x) => Math.round(x.levelDbfs * 10) / 10), [-31.2, -33.2]);
  assert.ok(Math.abs(bandNow(playing, held, chans, null).levelDbfs + 31.2) < 1e-9, 'no frame clock: the hold applies');
});

test('AD HD-1: the audio service stores the engine \'held\' event on the checked program; a new program clears it', async () => {
  const { createMockAdapter } = await import('../../../src/ui/services/mock-adapter.js');
  const { createAudioService } = await import('../../../src/ui/services/audio.js');
  const { createStore, initialState } = await import('../../../src/ui/state/store.js');
  const store = createStore(initialState());
  const m = createMockAdapter();
  const cbs = {};
  const on0 = m.on.bind(m);
  m.on = (ev, cb) => { cbs[ev] = cb; return on0(ev, cb); };
  createAudioService({ store, toast: () => {} }).init(m, 'mock');
  cbs.playing({ playing: true, outs: [0], levelDbfsRms: { 0: -30 } });
  cbs.held({ levelDbfs: -31, atFrame: 1000, outs: [0] });
  assert.deepEqual(store.get().audio.checked.held, { levelDbfs: -31, atFrame: 1000, outs: [0] });
  cbs.playing({ playing: true, outs: [0], levelDbfsRms: { 0: -30 } });
  assert.equal(store.get().audio.checked.held, undefined, 'the next program starts unheld');
});

test('ux-spec v1.72 §5.6 (UI mirror of the ladder check): a lowered trim keeps the ladder, a raised one makes it stale', async () => {
  const { ladderValidity } = await import('../../../src/ui/services/measure.js');
  const cur = { handle: {}, token: 't', atMs: Date.now(), summary: { channels: { 0: { kind: 'main', trimDb: 0, stimulusHpHz: null } } } };
  const plan = (t) => ({ levelDbfsRms: -40, channels: [{ out: 0, kind: 'main', trimDb: t }] });
  assert.equal(ladderValidity(cur, { sessionToken: 't' }, plan(-3)).state, 'ok');
  assert.deepEqual(ladderValidity({ ...cur, summary: { channels: { 0: { kind: 'main', trimDb: -3 } } } }, { sessionToken: 't' }, plan(0)), { state: 'stale', what: 'trim of output 1 raised' });
});

test('ux-spec v1.103 M3: position sequence progress, redo count, all measured; texts', async () => {
  const { positionSequence, sequenceNextText, sequenceDoneText, takeNeedsRedo } = await import('../../../src/ui/services/measure.js');
  const P = (id, o = {}) => ({ id, label: 'cluster', order: Number(id.slice(1)), ...o });
  const pos = [P('P1'), P('P2'), P('P3'), P('P4', { excluded: true })];
  const good = { status: 'ok', channels: [{ grade: 'good' }] }, poor = { status: 'ok', channels: [{ grade: 'good' }, { grade: 'weak' }] };
  assert.deepEqual(positionSequence(pos, {}), { k: 0, N: 3, redo: 0, all: false, progress: '0 of 3 positions measured' });
  const s = positionSequence(pos, { P1: good, P2: poor });
  assert.equal(s.progress, '2 of 3 positions measured · 1 need a redo');
  const done = positionSequence(pos, { P1: good, P2: poor, P3: good });
  assert.equal(done.all, true); assert.equal(sequenceDoneText(done), 'All 3 positions measured. 1 need a redo.');
  assert.equal(takeNeedsRedo({ status: 'invalid', channels: [] }), true); assert.equal(takeNeedsRedo(good), false);
  assert.deepEqual(sequenceNextText(P('P2', { note: 'left of the head' })), { heading: 'Next: P2 — left of the head',
    body: 'Move the mic to P2, keep it pointing the same way, then press Measure P2.', confirm: 'Mic at P2 and nobody touching it? Then press Measure P2.' });
  assert.equal(positionSequence([], {}).progress, null);
});

test('E-94: meta.atLadderPosition is true only for the MLP', async () => {
  const { atLadderPosition } = await import('../../../src/ui/services/measure.js');
  const s = { positions: [{ id: 'P1', isMlp: true }, { id: 'P2', isMlp: false }] };
  assert.equal(atLadderPosition(s, 'P1'), true); assert.equal(atLadderPosition(s, 'P2'), false); assert.equal(atLadderPosition(s, 'P9'), false);
});

test('ux-spec v1.148: checks-stalled names the driver and the stall time; v1.149: the report target is the issue tracker (link in the UI)', async () => {
  const L = await import('../../../src/ui/services/ladder.js');
  const { reportParts, REPORT_URL, REPORT_TARGET } = await import('../../../src/ui/report.js');
  const t = L.ladderAbortText({ code: 'checks-stalled', channel: 1, message: "the level check's analysis stopped (no completed check for 1.2 s while the programme played)" }, (o) => ['Main L', 'Main R'][o]).text;
  assert.match(t, /^✕ Stopped: einmessen's safety checks stopped keeping up while Main R played \(no result for 1\.2 s\)/);
  assert.match(t, /report it to the einmessen issue tracker \(github\.com\/ela2342\/einmessen\/issues\)\.$/);
  assert.match(L.ladderAbortText({ code: 'checks-stalled', channel: null }, () => 'x').text, /while the test signal played/);
  assert.equal(REPORT_TARGET, 'the einmessen issue tracker (github.com/ela2342/einmessen/issues)');
  const parts = reportParts(`report it to ${REPORT_TARGET}.`);
  assert.deepEqual(parts.map((p) => (typeof p === 'string' ? p : p.link)), ['report it to the einmessen issue tracker (', REPORT_URL, ').']);
});

test('E-v1.129 (ux-spec v1.175): lag spread null from the engine (blocks too weak to time) shows — and never a number', async () => {
  const { lagSpread: L } = await import('../../../src/ui/services/measure.js');
  assert.equal(L({ lagSpreadSamples: null, lagPerBlockSamples: [0, 3] }), null, "the engine's null wins over the per-block lags");
  assert.equal(L({ lagSpreadSamples: 0.25, lagPerBlockSamples: [0, 3] }), 0.25);
  assert.equal(L({ lagPerBlockSamples: [1, -0.5, 2] }), 2.5, 'older takes without the field: computed as before');
  assert.equal(L({}), null);
  assert.equal(L({ lagPerBlockSamples: Float32Array.from([NaN, 1.5, NaN, 0.5]) }), 1, 'NaN blocks (untimeable) are skipped');
  assert.equal(L({ lagPerBlockSamples: Float32Array.from([NaN, 1.5]) }), null, 'one timed block → no spread, never 0');
  assert.equal(L({ lagPerBlockSamples: Float32Array.from([NaN, NaN]) }), null, 'none timed → —, never −Infinity');
  const { sourceLine } = await import('../../../src/ui/sourceline.js');
  assert.match(sourceLine('lagSpread', { value: '—' }), /too little signal to time on its own/);
});
