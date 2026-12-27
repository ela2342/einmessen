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

test('BUG-095: the plan is prepared in the engine worker when the engine offers it; a STOP meanwhile cancels the start', async () => {
  let prepared = null;
  // a fake engine with prepareContinuous: same plan shape as buildContPlan, after an await
  const calls = [];
  const session = { ...makeSession('t', undefined, { channels: LRSUB }), positions: makePositions() };
  const store = createStore({ ...initialState(), session });
  let stopGen = 0, release;
  const audio = { blockReason: () => null, get stopGeneration() { return stopGen; }, adapter: { raw: { openInfo: { sampleRate: 48000 }, nowFrame: () => 0 } },
    beginExternal: () => ({ active: () => true, end: () => {}, extendTo: () => {} }) };
  const sess0 = { on: () => () => {}, subscribe: () => { const o = () => {}; o.update = () => {}; return o; }, stop: () => {}, finish: async () => ({}) };
  const eng = {
    buildContPlan: () => { calls.push('build'); return { kind: 'cont', sampleRate: 48000, L: 131072, channels: [{ out: 0, levelDbfsRms: -40 }] }; },
    prepareContinuous: (a) => { calls.push(['prepare', a.client, a.sampleRate]); prepared = a; return new Promise((res) => { release = () => res({ kind: 'cont', sampleRate: 48000, L: 131072, channels: a.channels }); }); },
    startContinuous: () => { calls.push('start'); return sess0; },
  };
  const ladder = { handle: {}, summary: { channels: { 0: { confirmedDbfs: -30 }, 1: { confirmedDbfs: -30 }, 2: { confirmedDbfs: -30 } } } };
  const svc = createContService({ store, audio, getEngine: async () => eng, getLadder: () => ladder, getLive: () => ({}), getClient: async () => 'client', raf: () => 0, caf: () => {} });
  const p = svc.start('P1');
  await new Promise((res) => setTimeout(res, 0));
  assert.deepEqual(calls[0], ['prepare', 'client', 48000]); assert.ok(!calls.includes('build'), 'not built on the main thread');
  release(); assert.deepEqual(await p, { ok: true }); assert.ok(calls.includes('start'));
  assert.deepEqual(prepared.channels.map((c) => c.out), [0, 1, 2]);
  // a STOP while the worker prepares: nothing starts
  const svc2 = createContService({ store, audio, getEngine: async () => eng, getLadder: () => ladder, getLive: () => ({}), getClient: async () => 'client', raf: () => 0, caf: () => {} });
  calls.length = 0;
  const p2 = svc2.start('P2');
  await new Promise((res) => setTimeout(res, 0));
  stopGen++; release();
  assert.deepEqual(await p2, { ok: false, reason: 'Stopped before it started.' });
  assert.ok(!calls.includes('start'), 'no output after a STOP during the preparation');
});

test('BUG-141: the live view is shown (phase preparing) before the take starts; a failed start goes back to idle', async () => {
  const r = rig();
  const phases = []; r.store.subscribe((s) => { const p = s.cont && s.cont.phase; if (p && phases[phases.length - 1] !== p) phases.push(p); });
  await r.svc.start('P1');
  assert.deepEqual(phases.slice(0, 2), ['preparing', 'running']);
  const n = rig(); n.calls.length = 0;
  const bad = rig();
  bad.store.set((s) => s);
  const svcFail = bad.svc;
  // an engine without the continuous API: the start fails after 'preparing' and returns to idle
  const { createContService } = await import('../../../src/ui/services/cont.js');
  const s2 = createContService({ store: bad.store, audio: { blockReason: () => null, adapter: { raw: { openInfo: { sampleRate: 48000 } } } }, getEngine: async () => ({}), getLadder: () => ({ handle: {} }), getLive: () => ({}), getClient: async () => 'c' });
  const res = await s2.start('P1');
  assert.equal(res.ok, false); assert.equal(bad.store.get().cont.phase, 'idle');
  void svcFail; void n;
});

test('gate 52051864738: when the live view appears (preparing), the previous take\'s feed is already gone', async () => {
  const r = rig(); await r.svc.start('P1');
  r.session0.feed({ n: 1, loops: 3 }); r.frames.shift()();
  assert.equal(r.svc.latest().loops, 3);
  await r.svc.finish();
  let atPreparing = 'unset';
  const off = r.store.subscribe((s) => { if (s.cont && s.cont.phase === 'preparing' && atPreparing === 'unset') atPreparing = r.svc.latest(); });
  await r.svc.start('P2');
  off && off();
  assert.equal(atPreparing, null, 'the feed is cleared before the phase turns preparing (the view mounts then)');
});

test('a failed Finish take is shown with its reason, never lost silently; the next start clears it (team-lead 2026-12-27)', async () => {
  const { contFailedText } = await import('../../../src/ui/state/cont.js');
  const r = rig();
  assert.deepEqual(await r.svc.start('P1'), { ok: true });
  r.session0.finish = async () => { throw new Error('analysis failed: forced in the test'); };   // a forced reject
  const res = await r.svc.finish();
  assert.equal(res.ok, false);
  const c = r.store.get().cont;
  assert.deepEqual([c.phase, c.stopReason, c.stopWhere], ['idle', 'error', 'finish']);
  const { REPORT_TARGET } = await import('../../../src/ui/report.js');
  assert.equal(contFailedText(c), `✕ The continuous take couldn't be analysed, so nothing was saved: analysis failed: forced in the test. Start a new take to measure again. If it happens again, keep the session file and report it to ${REPORT_TARGET}.`);
  // ux-spec v1.210: a code text's own ✕ head is dropped
  assert.equal(contFailedText({ phase: 'idle', stopReason: 'error', stopWhere: 'running', stopMessage: '✕ Stopped: the output gate muted the run.' }), '✕ The continuous take stopped, so nothing was saved: the output gate muted the run. Start a new take to measure again.');
  assert.equal(contFailedText({ phase: 'idle', stopReason: 'error', stopWhere: 'running', stopMessage: '✕ Not started: x.' }).match(/✕/g).length, 1);
  assert.deepEqual(r.reviewed, [], 'no result card for a failed take');
  // a take that stopped with an error while running has its own variant; a STOP or a normal finish shows nothing
  assert.equal(contFailedText({ phase: 'idle', stopReason: 'error', stopWhere: 'running', stopMessage: 'The output device was lost.' }), '✕ The continuous take stopped, so nothing was saved: The output device was lost. Start a new take to measure again.');
  assert.match(contFailedText({ phase: 'idle', stopReason: 'error', stopWhere: 'finish', stopMessage: null }), /nothing was saved: the engine gave no reason\. Start/);
  for (const x of [{ phase: 'idle', stopReason: 'stopped' }, { phase: 'idle', stopReason: 'finished' }, { phase: 'running', stopReason: 'error' }, null]) assert.equal(contFailedText(x), null);
  r.session0.finish = async () => ({ status: 'ok', channels: [], plan: { method: 'cont' } });
  assert.deepEqual(await r.svc.start('P1'), { ok: true });
  assert.equal(contFailedText(r.store.get().cont), null, 'the next start clears the line');
});

test('the Measure view renders the failed-take line where the result card would appear (role alert)', async () => {
  const { readFileSync } = await import('node:fs');
  const v = readFileSync(new URL('../../../src/ui/views/measure.js', import.meta.url), 'utf8');
  assert.match(v, /const contFailed = contFailedText\(contState\);/);
  assert.match(v, /\$\{!contShown && contFailed && meas\.phase === 'idle' \? html`<div class="card err small" role="alert" data-testid="cont-failed">\$\{contFailed\}<\/div>` : null\}\n\s+\$\{meas\.phase === 'review'/);
});

test('a start refused or failing during preparation goes back to idle with its reason (shown as the Measure refusal)', async () => {
  const r = rig();
  // a rejection while preparing (here: the client) is returned as a refusal, never a live view stuck in 'preparing'
  const store = r.store;
  const { createContService } = await import('../../../src/ui/services/cont.js');
  const svc = createContService({ store, audio: { blockReason: () => null, adapter: { raw: {} }, beginExternal: () => ({}) }, getEngine: async () => ({ startContinuous: () => {}, buildContPlan: () => ({ kind: 'cont', sampleRate: 48000, L: 131072, channels: [] }) }),
    getLadder: () => ({ handle: {}, summary: { channels: {} } }), getLive: () => ({}), measure: { toReview() {}, keep: async () => {} }, getClient: async () => { throw new Error('engine client failed'); }, raf: () => 1, caf: () => {} });
  const res = await svc.start('P1');
  assert.equal(res.ok, false); assert.equal(res.reason, 'engine client failed');
  assert.equal(store.get().cont.phase, 'idle');
  // the Measure view shows any refused start as its error line (code 'refused', the reason as the text)
  const { readFileSync } = await import('node:fs');
  const v = readFileSync(new URL('../../../src/ui/views/measure.js', import.meta.url), 'utf8');
  assert.match(v, /services\.cont\.start\(p\.id\)[^\n]*if \(!r\.ok\) store\.set\([^\n]*\[p\.id\]: \{ code: 'refused', message: r\.reason \}/);
  assert.match(v, /err\.code === 'refused' \? err\.message/);
});

test('AD (set3): a throw after the engine take started stops that take, so a refusal always means nothing plays', async () => {
  for (const where of ['beginExternal', 'subscribe']) {
    const r = rig();
    let stops = 0;
    const s0 = r.session0, stop0 = s0.stop;
    s0.stop = () => { stops++; stop0(); };
    if (where === 'subscribe') s0.subscribe = () => { throw new Error('subscribe failed'); };
    const { createContService } = await import('../../../src/ui/services/cont.js');
    const store = r.store;
    const ext = [];
    const audio = { blockReason: () => null, adapter: { raw: {} },
      beginExternal: (spec, stop) => { if (where === 'beginExternal') throw new Error('band failed'); ext.push(spec); let on = true; return { active: () => on, end: () => { on = false; }, extendTo: () => {}, stop }; } };
    const svc = createContService({ store, audio, getEngine: async () => ({ buildContPlan: ({ channels, sampleRate }) => ({ kind: 'cont', sampleRate, L: 131072, channels }), startContinuous: () => s0 }),
      getLadder: () => ({ handle: {}, summary: { channels: { 0: { confirmedDbfs: -30 }, 1: { confirmedDbfs: -30 }, 2: { confirmedDbfs: -30 } } } }), getLive: () => ({}), measure: { toReview() {}, keep: async () => {} }, getClient: async () => 'client', raf: () => 1, caf: () => {} });
    const res = await svc.start('P1');
    assert.equal(res.ok, false, where);
    assert.equal(res.reason, where === 'beginExternal' ? 'band failed' : 'subscribe failed');
    assert.equal(stops, 1, `${where}: the engine take is stopped`);
    assert.equal(store.get().cont.phase, 'idle', `${where}: back to idle, not 'running'`);
    assert.deepEqual(await svc.start('P1').then((x) => x.reason !== '✕ Not started: a continuous take is already running. Finish it, or press STOP to end it.'), true, `${where}: no session left behind`);
  }
});
