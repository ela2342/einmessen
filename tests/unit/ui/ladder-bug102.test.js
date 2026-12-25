// BUG-102: the ladder's display callbacks never throw into the engine, and a double start runs one engine ladder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../../../src/ui/state/store.js';
import { createLadderService } from '../../../src/ui/services/ladder.js';

const chans = [{ out: 0, name: 'Main L', kind: 'main' }, { out: 1, name: 'Main R', kind: 'main' }];
function rig(body) {
  const store = createStore({ audio: { status: 'open', governor: { armed: true } }, session: { id: 'S', setup: { channels: chans, levelDbfsRms: -35 }, positions: [] }, ladder: { phase: 'idle' }, measure: {}, ui: {} });
  const st = { starts: 0, thrown: [] };
  const eng = { LADDER_STEPS_DBFS: [-50, -35], ladderDurationS: () => 30, createEngineClient: () => ({}),
    async runLevelLadder(o) { st.starts++; const call = (fn, p) => { try { fn(p); } catch (e) { st.thrown.push(e); } }; await body(o, call, store); return { ok: false, code: 'aborted', message: 'test end' }; } };
  const audio = { blockReason: () => null, beginExternal: () => ({ active: () => false, end() {}, extendTo() {} }),
    adapter: { raw: { sessionToken: 't', governor: { policy: { capDbfsRms: -20 } } }, governor: { policy: { capDbfsRms: -20 } } }, onStop: () => () => {} };
  const svc = createLadderService({ store, audio, getEngine: async () => eng, planFor: () => ({ channels: chans.map((c) => ({ ...c })), levelDbfsRms: -35 }) });
  return { store, svc, st };
}

test('BUG-102: live-like payloads (null/NaN/absent fields, 2nd speaker) never throw out of onRamp/onStep', async () => {
  const { svc, st } = rig(async ({ channels, onRamp, onStep }, call) => {
    for (const ch of channels) {
      call(onRamp, { out: ch.out, outs: [ch.out], levelDbfs: -50, rmsDbfs: -78.3, phase: 'hold', present: true, coherentDbfs: -95.9, ambientInBandDbfs: -88.6 });
      call(onStep, { out: ch.out, levelDbfs: -50, rmsDbfs: -78.3, inBandDbfs: -88.6 });
      call(onRamp, { out: ch.out, outs: [ch.out], levelDbfs: -50, rmsDbfs: NaN, peakDbfs: null, phase: 'hold', coherentDbfs: null });
    }
  });
  await svc.run();
  assert.equal(st.thrown.length, 0);
});

test('BUG-102: a ladder state replaced mid-run (rows gone) is caught and logged, never thrown into the engine', async () => {
  const { svc, st, store } = rig(async ({ onRamp, onStep }, call, s) => {
    call(onRamp, { out: 0, outs: [0], levelDbfs: -50, rmsDbfs: -70, phase: 'hold' });
    s.set((x) => ({ ...x, ladder: { phase: 'running' } }));             // rows missing
    call(onRamp, { out: 1, outs: [1], levelDbfs: -50, rmsDbfs: -70, phase: 'hold' });
    call(onStep, { out: 1, levelDbfs: -50, rmsDbfs: -70 });
  });
  await svc.run();
  assert.equal(st.thrown.length, 0);
  assert.ok(store.get().ladder.rows && store.get().ladder.rows[1]);       // recreated null-safe
});

test('BUG-102: two clicks before the first await starts the program run ONE engine ladder', async () => {
  const { svc, st } = rig(async () => { await new Promise((r) => setTimeout(r, 5)); });
  const [a, b] = await Promise.all([svc.run(), svc.run()]);
  assert.equal(st.starts, 1);
  assert.equal(a, b);
});

test('AD (1538747): STOP between Start and beginExternal (engine still loading) cancels the start: nothing begins, result aborted', async () => {
  const store = createStore({ audio: { status: 'open', governor: { armed: true } }, session: { id: 'S', setup: { channels: chans, levelDbfsRms: -35 }, positions: [] }, ladder: { phase: 'idle' }, measure: {}, ui: {} });
  let gen = 0, began = 0, starts = 0, release;
  const eng = { LADDER_STEPS_DBFS: [-50, -35], ladderDurationS: () => 30, createEngineClient: () => ({}), async runLevelLadder() { starts++; return { ok: true }; } };
  const audio = { blockReason: () => null, get stopGeneration() { return gen; }, beginExternal: () => { began++; return { active: () => false, end() {}, extendTo() {} }; },
    adapter: { raw: { sessionToken: 't', governor: { policy: { capDbfsRms: -20 } } }, governor: { policy: { capDbfsRms: -20 } } }, onStop: () => () => {} };
  const svc = createLadderService({ store, audio, getEngine: () => new Promise((r) => { release = () => r(eng); }), planFor: () => ({ channels: chans.map((c) => ({ ...c })), levelDbfsRms: -35 }) });
  const p = svc.run();
  gen++;                                                                  // STOP / Esc while the engine module loads
  release();
  const r = await p;
  assert.equal(r.ok, false); assert.equal(r.code, 'aborted');
  assert.equal(began, 0, 'no external playback began'); assert.equal(starts, 0, 'the engine ladder never started');
});
