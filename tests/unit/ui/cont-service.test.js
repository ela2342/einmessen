// ux-spec v1.200 §10.3.6: the continuous-take service against a fake engine session (worker-engine's announced API):
// start → feed (latest per frame) → Finish → result card; STOP discards; averaging; nothing new blocks or stops.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, initialState } from '../../../src/ui/state/store.js';
import { createContService } from '../../../src/ui/services/cont.js';
import { makeSession } from '../../../src/ui/services/session.js';
import { makePositions } from '../../../src/ui/services/measure.js';
import { LRSUB } from './fixtures.js';

function rig({ blockReason = () => null, ladder = { handle: {}, summary: { channels: { 0: { confirmedDbfs: -42 }, 1: { confirmedDbfs: -30 }, 2: { confirmedDbfs: -30 } } } }, finishResult = { status: 'ok', channels: [], plan: { method: 'cont' } } } = {}) {
  const session = { ...makeSession('t', undefined, { channels: LRSUB }), positions: makePositions() };
  const store = createStore({ ...initialState(), session });
  const ended = []; const ext = [];
  const audio = { blockReason, adapter: { raw: { openInfo: { sampleRate: 48000 }, nowFrame: () => 0 } },
    beginExternal: (spec, stop) => { ext.push(spec); let on = true; return { active: () => on, end: () => { on = false; ended.push(spec.kind); }, extendTo: () => {}, stop }; } };
  const subs = [];
  const listeners = {};
  let stopped = false;
  const session0 = {
    on: (ev, cb) => { (listeners[ev] ||= []).push(cb); return () => {}; },
    subscribe: (live, opts, cb) => { const off = () => {}; off.update = (u) => subs.push(['update', u]); off.resetAveraging = () => subs.push(['reset']); subs.push(['sub', opts]); session0.feed = cb; return off; },
    stop: () => { stopped = true; for (const cb of listeners.stopped || []) cb({ reason: 'user' }); },
    finish: async () => finishResult,
  };
  const calls = [];
  const eng = { buildContPlan: ({ channels, sampleRate }) => { calls.push(['plan', channels]); return { kind: 'cont', sampleRate, L: 131072, channels }; },
    startContinuous: (o) => { calls.push(['start', o.durationS, o.record]); return session0; } };
  const reviewed = [], kept = [];
  const measure = { toReview: (m) => reviewed.push(m), keep: async (o) => kept.push(o) };
  const frames = [];
  const svc = createContService({ store, audio, getEngine: async () => eng, getLadder: () => ladder, getLive: () => ({}), measure, getClient: async () => 'client',
    raf: (fn) => { frames.push(fn); return frames.length; }, caf: () => {} });
  return { store, svc, session0, subs, calls, reviewed, kept, ended, ext, frames, isStopped: () => stopped };
}

test('start: the plan plays the set level, never above the ladder-confirmed level; the take is recorded; band open-ended; averaging 2', async () => {
  const r = rig();
  r.store.set((s) => ({ ...s, session: { ...s.session, setup: { ...s.session.setup, levelDbfsRms: -35 } } }));
  assert.deepEqual(await r.svc.start('P1'), { ok: true });
  const ch = r.calls[0][1];
  assert.deepEqual(ch.map((c) => c.out), [0, 1, 2]);
  const want = (o) => Math.min(-35 + Math.max(-20, Math.min(0, r.store.get().session.setup.channels.find((c) => c.out === o).trimDb || 0)), o === 0 ? -42 : -30);
  assert.deepEqual(ch.map((c) => c.levelDbfsRms), [0, 1, 2].map(want));
  assert.ok(ch.every((c) => c.levelDbfsRms <= (c.out === 0 ? -42 : -30)), 'never above the confirmed level');
  assert.equal(r.calls[1][2].client, 'client'); assert.ok(r.calls[1][2].roles);
  assert.equal(r.ext[0].kind, 'cont'); assert.equal(r.ext[0].openEnded, true);
  assert.deepEqual(r.subs[0], ['sub', { averaging: 2 }]);
  assert.equal(r.store.get().cont.phase, 'running'); assert.equal(r.store.get().cont.loopS.toFixed(2), '2.73');
});

test('the feed is drawn from the latest event per frame (one event per hop, the rest dropped)', async () => {
  const r = rig(); await r.svc.start('P1');
  const seen = []; r.svc.onFeed((e) => seen.push(e.n));
  r.session0.feed({ n: 1 }); r.session0.feed({ n: 2 }); r.session0.feed({ n: 3 });
  assert.equal(r.frames.length, 1); r.frames.shift()();
  assert.deepEqual(seen, [3]); assert.equal(r.svc.latest().n, 3);
});

test('Finish take → the take goes to the result card; STOP discards; nothing is refused on the way', async () => {
  const r = rig(); await r.svc.start('P2');
  const f = await r.svc.finish();
  assert.equal(f.ok, true); assert.equal(r.reviewed.length, 1); assert.equal(r.reviewed[0].positionId, 'P2');
  assert.equal(r.store.get().cont.phase, 'idle'); assert.deepEqual(r.ended, ['cont']);
  const s = rig(); await s.svc.start('P1'); s.svc.stop();
  assert.equal(s.isStopped(), true); assert.equal(s.reviewed.length, 0, 'STOP keeps nothing');
  assert.equal(s.store.get().cont.phase, 'idle'); assert.equal(s.store.get().cont.stopReason, 'user');
});

test('averaging 1·2·4·8·16·∞ and Reset averaging go to the running subscription', async () => {
  const r = rig(); await r.svc.start('P1');
  r.svc.setAveraging(8); r.svc.setAveraging('inf'); r.svc.setAveraging(3); r.svc.resetAveraging();
  assert.deepEqual(r.subs.slice(1), [['update', { averaging: 8 }], ['update', { averaging: 'inf' }], ['reset']]);
  assert.equal(r.store.get().cont.averaging, 'inf');
});

test('only the existing start rules apply; a pending take is kept first (never blocks)', async () => {
  const r = rig({ blockReason: () => 'Open audio in Setup first.' });
  assert.deepEqual(await r.svc.start('P1'), { ok: false, reason: 'Open audio in Setup first.' });
  const n = rig({ ladder: null });
  assert.match((await n.svc.start('P1')).reason, /level ladder first/);
  const p = rig();
  p.store.set((s) => ({ ...s, measure: { ...s.measure, phase: 'review', pendingResult: { measurement: { id: 'x' } } } }));
  await p.svc.start('P2');
  assert.deepEqual(p.kept, [{ pendingHint: true }]);
});

test('QE: a new take starts with no feed — never the previous take\'s loops or curves', async () => {
  const r = rig(); await r.svc.start('P1');
  const seen = []; r.svc.onFeed((e) => seen.push(e));
  r.session0.feed({ n: 1, loops: 3 }); r.frames.shift()();
  assert.equal(r.svc.latest().loops, 3);
  await r.svc.finish();
  await r.svc.start('P2');
  assert.equal(r.svc.latest(), null, 'cleared at the start');
  assert.equal(seen[seen.length - 1], null, 'the view is told at once');
});
