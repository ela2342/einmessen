// US-007 live TF service on the engine sim. Owner 2026-12-25 (E-54 v1.115): it runs until stopped; the engine continues
// it itself, the UI has no Extend click, no keep-alive and no inactivity stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createStore, initialState } from '../../../src/ui/state/store.js';
import { createAudioService } from '../../../src/ui/services/audio.js';
import { createEngineBridge } from '../../../src/ui/services/engine-bridge.js';
import { makeSession } from '../../../src/ui/services/session.js';
import { createMeasureService } from '../../../src/ui/services/measure.js';
import { createLadderService } from '../../../src/ui/services/ladder.js';
import { createLiveTfService } from '../../../src/ui/services/livetf.js';
import { subscribeLive } from '../../../src/ui/services/live.js';
import { LRSUB } from './fixtures.js';

let eng = null;
try { eng = await import('../../../src/engine/index.js'); } catch { /* not there */ }
const skip = !(eng && eng.startLiveTf && eng.createLive) && 'engine live TF not available';
const wait = (pred, ms = 30000) => new Promise((res, rej) => { const t0 = Date.now(); const k = () => (pred() ? res() : Date.now() - t0 > ms ? rej(new Error('timeout')) : setTimeout(k, 20)); k(); });

test('live TF: needs the ladder; runs on one driver through the audio band (open-ended); frames arrive; the engine continues it (chunk → backstop follows); a level change stops it', { skip, timeout: 120000 }, async () => {
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const audio = createAudioService({ store, toast: () => {} });
  const bridge = await createEngineBridge(eng, 'sim', { speed: 10, liveStream: 'audio' });
  audio.init(bridge, 'engine');
  const d = await audio.listDevices();
  await audio.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id });
  audio.arm();
  let ladder = null;
  const measure = createMeasureService({ store, audio, db: { measurements: { put: async () => {} } }, toast: () => {}, getEngine: async () => eng, getLadder: () => ladder && ladder.current() });
  ladder = createLadderService({ store, audio, getEngine: async () => eng, planFor: (e) => measure.planFor(e) });
  const live = subscribeLive(audio.adapter, () => {});
  const tf = createLiveTfService({ store, audio, getEngine: async () => eng, getLadder: () => ladder.current(), getLive: () => live.engineLive });
  assert.match(tf.blockReason(0), /level ladder first/);
  assert.ok((await ladder.run()).ok);
  const r = await tf.start(0);
  assert.ok(r.ok, r.reason);
  assert.equal(store.get().audio.playing.kind, 'liveTf');
  assert.equal(store.get().audio.playing.openEnded, true, 'the band shows the elapsed time only');
  assert.equal(store.get().liveTf.phase, 'running');
  assert.equal(tf.extendFromButton, undefined, 'no Extend click any more');
  assert.equal(tf.userAction, undefined, 'no keep-alive any more');
  await wait(() => tf.latest() && tf.latest().frames >= 3);
  const ev = tf.latest();
  assert.ok(ev.magDb && ev.fHz && ev.magDb.length === ev.fHz.length, 'magnitude per frame');
  // level change stops the live TF (§13.3)
  audio.setLevel(store.get().session.setup.levelDbfsRms - 1);
  await wait(() => store.get().liveTf.phase === 'idle');
  assert.equal(store.get().audio.playing, null);
  // QE: the stop names its cause and the new level (like the level check)
  assert.equal(store.get().liveTf.stopReason, 'level-change');
  assert.equal(store.get().liveTf.stopLevelDbfs, store.get().session.setup.levelDbfsRms);
  live.unsubscribe();
  await bridge.close();
});

test('live TF (fake engine): a chunk moves the backstop to the new part\'s end; a refused continuation (stopped: error) keeps its reason', async () => {
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const ext = []; let ended = 0;
  const audio = { blockReason: () => null, needsAttestation: () => false, stopGeneration: 0,
    beginExternal: (meta) => { ext.push(['begin', meta.openEnded]); return { active: () => !ended, end() { ended++; }, extendTo(a, b) { ext.push(['extend', Math.round(a * 10) / 10, b > 0]); } }; },
    adapter: { raw: { openInfo: { sampleRate: 48000 }, nowFrame: () => 48000 } } };
  const handlers = {};
  const fakeEng = { startLiveTf: () => ({ reference: { L: 65536 }, on: (ev, cb) => { handlers[ev] = cb; return () => {}; }, subscribeTf: () => () => {}, stop() {}, status: { endFrame: 0 } }) };
  const tf = createLiveTfService({ store, audio, getEngine: async () => fakeEng, getLadder: () => ({ handle: {} }), getLive: () => ({}) });
  assert.equal((await tf.start(0)).ok, true);
  assert.deepEqual(ext[0], ['begin', true]);
  handlers.chunk({ startFrame: 48000 * 100, endFrame: 48000 * 241 });   // the new part ends 240 s from now
  assert.deepEqual(ext[1], ['extend', 240.5, true]);
  handlers.stopped({ reason: 'error', code: 'some-unknown-code', message: 'the level is above what the ladder confirmed' });
  assert.equal(store.get().liveTf.phase, 'idle');
  assert.equal(store.get().liveTf.stopReason, 'error');
  assert.equal(store.get().liveTf.stopMessage, 'the level is above what the ladder confirmed');
  assert.equal(store.get().liveTf.stopCodeText, null, 'a code without a UI text falls back to the message');
  const src = readFileSync(new URL('../../../src/ui/components/livetf-view.js', import.meta.url), 'utf8');
  assert.match(src, /lt\.stopCodeText \|\| `Live TF stopped: \$\{lt\.stopMessage \|\| 'it could not continue\.'\}`/, 'UX: the code\'s own text, else "Live TF stopped: {engine message}"');
  assert.match(src, /ended: 'Live TF ended: the computer was too busy to keep it running \(the page couldn\\'t run for over 5 s\)\. Close other heavy programs or tabs, then press ▶ Live TF\.'/);
  assert.equal(ended, 1, 'the band ends with it');
});

test('owner 2026-12-25 (static): no Extend, keep-alive, inactivity stop or "time left" in the live TF UI', () => {
  const ui = new URL('../../../src/ui/', import.meta.url);
  const files = [];
  const walk = (u) => { for (const n of readdirSync(u, { withFileTypes: true })) { if (n.isDirectory()) walk(new URL(`${n.name}/`, u)); else if (n.name.endsWith('.js') && n.name !== 'tips.js' && n.name !== 'sources.js') files.push(new URL(n.name, u)); } };
  walk(ui);
  for (const f of files) {
    const src = readFileSync(f, 'utf8'), name = f.pathname.split('/src/ui/')[1];
    assert.doesNotMatch(src, /keepAlive\(|extendFromButton|live-stop-warning|inactivityMs|\+120 s|Keep running/, `${name}: a retired live-TF timer or Extend remains`);
  }
});

test('D-056 (b): above the attestation level, live TF start pulls the chain-check GO right before startLiveTf; STOP meanwhile cancels', async () => {
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  let gen = 0, pulls = 0, starts = 0, release = null;
  const audio = { blockReason: () => null, needsAttestation: (l) => l > -50, get stopGeneration() { return gen; },
    prepareAttestation: () => { pulls++; return new Promise((r) => { release = () => r({ ok: true }); }); },
    beginExternal: () => ({ active: () => true, end() {}, extendTo() {} }), adapter: { raw: { openInfo: { sampleRate: 48000 }, nowFrame: () => 0 } } };
  const fakeEng = { startLiveTf: () => { starts++; return { reference: { L: 65536 }, on: () => () => {}, subscribeTf: () => () => {}, stop() {}, status: { endFrame: 0 } }; } };
  const tf = createLiveTfService({ store, audio, getEngine: async () => fakeEng, getLadder: () => ({ handle: {} }), getLive: () => ({}) });
  const p = tf.start(0);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(pulls, 1); assert.equal(starts, 0, 'nothing starts before the pull resolves');
  release(); assert.equal((await p).ok, true); assert.equal(starts, 1);
  // STOP during the pull: no start
  const store2 = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const tf2 = createLiveTfService({ store: store2, audio, getEngine: async () => fakeEng, getLadder: () => ({ handle: {} }), getLive: () => ({}) });
  const q = tf2.start(0);
  await new Promise((r) => setTimeout(r, 0));
  gen++; release();
  assert.equal((await q).ok, false); assert.equal(starts, 1);
});
