// US-007 live TF service on the engine sim, plus the AD §24 rules EX-1 (extend only from the +120 s button handler)
// and EX-2 (keepAlive only on deliberate user actions).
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

test('live TF: needs the ladder; runs on one driver through the audio band; frames arrive; +120 s only via the button; STOP ends it', { skip, timeout: 120000 }, async () => {
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const audio = createAudioService({ store, toast: () => {} });
  let active = true;
  const bridge = await createEngineBridge(eng, 'sim', { speed: 10, liveStream: 'audio', userActivation: () => active });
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
  assert.equal(store.get().liveTf.phase, 'running');
  await wait(() => tf.latest() && tf.latest().frames >= 3);
  const ev = tf.latest();
  assert.ok(ev.magDb && ev.fHz && ev.magDb.length === ev.fHz.length, 'magnitude per frame');
  // EX-1: anything but the button's click event is refused before reaching the engine
  assert.equal(tf.extendFromButton(null).ok, false);
  assert.equal(tf.extendFromButton({ type: 'keydown' }).ok, false);
  const ex = tf.extendFromButton({ type: 'click', isTrusted: true });
  assert.ok(ex.ok, ex.reason);
  active = false;   // CC-3: without the browser's user activation the engine refuses too
  const ex2 = tf.extendFromButton({ type: 'click', isTrusted: true });
  assert.equal(ex2.ok, false);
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

test('AD §24 EX-1/EX-2 (static): extend() and keepAlive() are reachable only from the allowed handlers', () => {
  const ui = new URL('../../../src/ui/', import.meta.url);
  const files = [];
  const walk = (u) => { for (const n of readdirSync(u, { withFileTypes: true })) { if (n.isDirectory()) walk(new URL(`${n.name}/`, u)); else if (n.name.endsWith('.js')) files.push(new URL(n.name, u)); } };
  walk(ui);
  for (const f of files) {
    const src = readFileSync(f, 'utf8'), name = f.pathname.split('/src/ui/')[1];
    // EX-1: engine extend() only inside livetf.js extendFromButton; extendFromButton only from an onClick handler
    if (name !== 'services/livetf.js') assert.doesNotMatch(src, /\.extend\(/, `${name}: extend() outside services/livetf.js (EX-1)`);
    for (const m of src.matchAll(/\.extendFromButton\(([^)]*)\)/g)) if (name !== 'services/livetf.js') assert.match(src.slice(Math.max(0, m.index - 80), m.index), /onClick=\$\{\(\w+\) =>\s*[^}]*$/, `${name}: extendFromButton outside an onClick (EX-1)`);
    // EX-2: keepAlive()/userAction() never from timers, pointer movement, scroll or hover handlers
    if (name !== 'services/livetf.js') assert.doesNotMatch(src, /keepAlive\(/, `${name}: keepAlive() must go through userAction() (EX-2)`);
    for (const m of src.matchAll(/(setTimeout|setInterval|requestAnimationFrame|onPointerMove|onMouseMove|onMouseEnter|onMouseOver|onScroll|onWheel|addEventListener\('(?:pointermove|mousemove|scroll|wheel|mouseover)')[^\n]*userAction\(/g))
      assert.fail(`${name}: userAction() from ${m[1]} (EX-2)`);
  }
  const svc = readFileSync(new URL('services/livetf.js', ui), 'utf8');
  assert.match(svc, /evt\.type !== 'click'/, 'extendFromButton requires the click event');
});

test('live TF: the 30 s warning shows, a deliberate action clears it, and without interaction it stops (inactivity)', { skip, timeout: 120000 }, async () => {
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const audio = createAudioService({ store, toast: () => {} });
  const bridge = await createEngineBridge(eng, 'sim', { speed: 10, liveStream: 'audio', userActivation: () => true });
  audio.init(bridge, 'engine');
  const d = await audio.listDevices();
  await audio.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id });
  audio.arm();
  let ladder = null;
  const measure = createMeasureService({ store, audio, db: { measurements: { put: async () => {} } }, toast: () => {}, getEngine: async () => eng, getLadder: () => ladder && ladder.current() });
  ladder = createLadderService({ store, audio, getEngine: async () => eng, planFor: (e) => measure.planFor(e) });
  const live = subscribeLive(audio.adapter, () => {});
  const tf = createLiveTfService({ store, audio, getEngine: async () => eng, getLadder: () => ladder.current(), getLive: () => live.engineLive, inactivityMs: 1500, warningMs: 1000 });
  assert.ok((await ladder.run()).ok);
  assert.ok((await tf.start(0)).ok);
  await wait(() => store.get().liveTf.warning, 5000);
  tf.userAction();   // e.g. the "Keep running" click
  assert.equal(store.get().liveTf.warning, null);
  await wait(() => store.get().liveTf.phase === 'idle', 8000);
  assert.equal(store.get().liveTf.stopReason, 'inactivity');
  assert.equal(store.get().audio.playing, null, 'the band ends with it');
  live.unsubscribe();
  await bridge.close();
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
