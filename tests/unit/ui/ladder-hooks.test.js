// D-056 (b) / architecture §3.1 A, OA-5/OA-6: the ladder's per-program chain wait, UI side (ladder service chainHooks).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, initialState } from '../../../src/ui/state/store.js';
import { createLadderService } from '../../../src/ui/services/ladder.js';

function fakeAudio() {
  const calls = { pause: [], cancel: 0 };
  let resolve = null;
  return { calls, release: (v) => resolve(v),
    adapter: { governor: { policy: { capDbfsRms: -20 } } }, onStop: () => () => {}, setCeilingSource: () => {},
    chainPause: (x) => { calls.pause.push(x); return new Promise((r) => { resolve = r; }); },
    cancelChainPause: () => { calls.cancel++; if (resolve) resolve(false); } };
}

test('chainHooks: beforeProgram opens the pause naming driver, outputs and level; true only after Continue', async () => {
  const audio = fakeAudio();
  const lad = createLadderService({ store: createStore(initialState()), audio, getEngine: async () => null, planFor: () => null });
  let paused = 'unset';
  const h = lad.chainHooks((o) => ['L', 'R', 'Sub'][o], () => {}, (n) => { paused = n; });
  const p = h.beforeProgram({ outs: [0, 2], levelDbfs: -28.5, index: 3, joint: true, scope: { outs: [0, 1, 2] } });
  assert.deepEqual(audio.calls.pause[0], { driver: 'L + Sub', out: '1, 3', levelDbfs: -28.5, scope: { outs: [0, 1, 2] } }, 'US-020: the ladder\'s scope goes to the pause (one attestation per sequence)');
  assert.equal(paused, 'L + Sub');
  audio.release(true);
  assert.equal(await p, true); assert.equal(paused, null, 'continued: no "ended before" text later');
  const q = h.beforeProgram({ outs: [1], levelDbfs: -30, index: 4, joint: false });
  audio.release(false);
  assert.equal(await q, false); assert.equal(paused, 'R');
});

test('chainHooks (D-068): the silent wait before a program above −35 only feeds the backstop; nothing but the operator closes the pause', async () => {
  const audio = fakeAudio();
  const lad = createLadderService({ store: createStore(initialState()), audio, getEngine: async () => null, planFor: () => null });
  const waits = [];
  const h = lad.chainHooks((o) => `out${o}`, (w) => waits.push(w));
  h.onWaiting({ state: 'waiting-chain', outs: [0], levelDbfs: -30, index: 1, joint: false });
  h.beforeProgram({ outs: [0], levelDbfs: -30, index: 1, joint: false });
  h.onWaiting({ state: 'resumed', by: 'operator', outs: [0], levelDbfs: -30 });
  assert.equal(audio.calls.cancel || 0, 0, 'no file closes the operator panel any more');
  assert.deepEqual(waits, [{ outs: [0], levelDbfs: -30 }, null]);
});

test('ladderHandleFor (E-90 option (a)): a changed trim keeps the handle; HP, kind, session or invalidation drop it', async () => {
  const { ladderHandleFor } = await import('../../../src/ui/services/ladder.js');
  const cur = { handle: { h: 1 }, token: 't', summary: { channels: { 0: { kind: 'main', trimDb: 0, stimulusHpHz: null } } } };
  const raw = { sessionToken: 't' };
  const ch = { out: 0, kind: 'main', trimDb: 0, stimulusHpHz: null };
  assert.equal(ladderHandleFor(cur, 0, ch, raw), cur.handle);
  assert.equal(ladderHandleFor(cur, 0, { ...ch, trimDb: -4.4 }, raw), cur.handle, 'the ladder set this trim itself');
  assert.equal(ladderHandleFor(cur, 0, { ...ch, stimulusHpHz: 100 }, raw), null);
  assert.equal(ladderHandleFor(cur, 0, { ...ch, kind: 'sub' }, raw), null);
  assert.equal(ladderHandleFor(cur, 0, ch, { sessionToken: 'x' }), null);
  assert.equal(ladderHandleFor({ ...cur, invalidatedBy: 'watchdog' }, 0, ch, raw), null);
  assert.equal(ladderHandleFor(cur, 1, ch, raw), null, 'an output the ladder never played');
});

test('live bug 2026-12-24: a ladder refused before any output says so ({ refused: true }), so the start button can show it', async () => {
  const audio = { ...fakeAudio(), blockReason: () => 'Run the safety check again (output was disabled by the acoustic watchdog).' };
  const store = createStore(initialState());
  store.set((s) => ({ ...s, session: { setup: { channels: [{ out: 0, name: 'L', kind: 'main' }] } } }));
  const lad = createLadderService({ store, audio, getEngine: async () => null, planFor: () => null });
  assert.deepEqual(await lad.run(), { ok: false, refused: true, reason: 'Run the safety check again (output was disabled by the acoustic watchdog).' });
});

test('D-063 / E-93: the ladder gets the session mic cal (SPL target, mic check); none without a matching cal', async () => {
  const seen = [];
  const eng = { runLevelLadder: async (o) => { seen.push(o); return { ok: false, code: 'aborted', channel: null }; }, createEngineClient: () => ({}),
    LADDER_STEPS_DBFS: [-50, -35], ladderDurationS: () => 30 };
  const audio = { ...fakeAudio(), blockReason: () => null, beginExternal: () => ({ end() {}, extendTo() {}, active: () => true }),
    adapter: { raw: { sessionToken: 't' }, governor: { policy: { capDbfsRms: -20 } } } };
  const store = createStore(initialState());
  const cal = { id: 'c1', f: [20, 20000], db: [0, 0], sensFactorDb: -1.4 };
  store.set((s) => ({ ...s, micCal: cal, session: { id: 's', setup: { micCalId: 'c1', levelDbfsRms: -35, channels: [{ out: 0, name: 'L', kind: 'main' }] } } }));
  const lad = createLadderService({ store, audio, getEngine: async () => eng, planFor: () => ({ channels: [{ out: 0 }], levelDbfsRms: -35 }) });
  await lad.run();
  assert.equal(seen[0].micCal, cal);
  store.set((s) => ({ ...s, session: { ...s.session, setup: { ...s.session.setup, micCalId: 'other' } } }));
  await lad.run();
  assert.equal(seen[1].micCal, undefined, 'a cal of another session is never used');
});

test('AD §96: the ladder records its position (selected position, else the MLP)', async () => {
  const { ladderPositionId } = await import('../../../src/ui/services/ladder.js');
  const session = { positions: [{ id: 'P1', isMlp: true }, { id: 'P2' }] };
  assert.equal(ladderPositionId({ session, measure: {} }), 'P1');
  assert.equal(ladderPositionId({ session, measure: { activePositionId: 'P2' } }), 'P2');
  assert.equal(ladderPositionId({ session, measure: { activePositionId: 'P9' } }), 'P1');
  assert.equal(ladderPositionId({ session: { positions: [] }, measure: {} }), null);
});

test('BUG-088: the ladder runs only on the chosen speakers; none chosen is refused; texts', async () => {
  const { ladderOuts, LADDER_NONE_CHOSEN } = await import('../../../src/ui/services/ladder.js');
  const { ladderMissingText } = await import('../../../src/ui/services/measure.js');
  const setup = { channels: [{ out: 0 }, { out: 1 }, { out: 2 }] };
  assert.deepEqual(ladderOuts(setup), [0, 1, 2]);
  assert.deepEqual(ladderOuts({ ...setup, ladderOuts: [2, 0, 7] }), [0, 2]);
  assert.deepEqual(ladderOuts({ ...setup, ladderOuts: [] }), []);
  assert.equal(LADDER_NONE_CHOSEN, 'Choose at least one speaker for the level ladder.');
  assert.equal(ladderMissingText(['Sub']), 'Run the level ladder for Sub first.');
  assert.equal(ladderMissingText(['Main L', 'Main R', 'Sub']), 'Run the level ladder for Main L, Main R and Sub first.');
  const seen = [];
  const eng = { runLevelLadder: async (o) => { seen.push(o.channels.map((c) => c.out)); return { ok: false, code: 'aborted', channel: null }; }, createEngineClient: () => ({}), LADDER_STEPS_DBFS: [-50, -35], ladderDurationS: () => 30 };
  const audio = { ...fakeAudio(), blockReason: () => null, beginExternal: () => ({ end() {}, extendTo() {}, active: () => true }), adapter: { raw: { sessionToken: 't' }, governor: { policy: { capDbfsRms: -20 } } } };
  const store = createStore(initialState());
  store.set((s) => ({ ...s, session: { id: 's', positions: [], setup: { levelDbfsRms: -35, ladderOuts: [1], channels: [{ out: 0, name: 'L' }, { out: 1, name: 'R' }] } } }));
  const lad = createLadderService({ store, audio, getEngine: async () => eng, planFor: () => ({ channels: [{ out: 0 }, { out: 1 }], levelDbfsRms: -35 }) });
  await lad.run();
  assert.deepEqual(seen[0], [1], 'only the chosen speaker plays');
  store.set((s) => ({ ...s, session: { ...s.session, setup: { ...s.session.setup, ladderOuts: [] } } }));
  assert.deepEqual(await lad.run(), { ok: false, refused: true, reason: LADDER_NONE_CHOSEN });
});

test('ux-spec v1.126: a new ladder that drops speakers of the current valid one says so before the run', async () => {
  const { ladderReplacesText } = await import('../../../src/ui/services/ladder.js');
  const cur = { handle: {}, summary: { channels: { 0: {}, 1: {}, 2: {} } } };
  const nameOf = (o) => ['Main L', 'Main R', 'Sub'][o];
  assert.equal(ladderReplacesText(cur, [2], nameOf), "! This replaces the earlier level ladder: Main L and Main R won't have a valid level check afterwards. Add them to this run, or run them again later.");
  assert.equal(ladderReplacesText(cur, [0, 1, 2], nameOf), null, 'nothing dropped');
  assert.equal(ladderReplacesText({ ...cur, invalidatedBy: 'watchdog' }, [2], nameOf), null, 'no valid earlier ladder');
  assert.equal(ladderReplacesText(null, [0], nameOf), null);
});

test('ux-spec v1.215 §5.6: an engine timeout on the operator pause (chain-wait-timeout) reads like an unused ask, ladder and verify run', async () => {
  const { readFileSync } = await import('node:fs');
  const l = readFileSync(new URL('../../../src/ui/services/ladder.js', import.meta.url), 'utf8');
  assert.match(l, /if \(\(res\.code === 'aborted' && pausedBefore\) \|\| res\.code === 'chain-wait-timeout'\) \{[\s\S]{0,300}const text = `Ladder ended before \$\{drv\}: no chain check\. Start the ladder again to continue\.`;/);
  const v = readFileSync(new URL('../../../src/ui/services/verify.js', import.meta.url), 'utf8');
  assert.match(v, /\(\(lad\.code === 'aborted' && pausedBefore\) \|\| lad\.code === 'chain-wait-timeout'\)\)[\s\S]{0,200}`Run ended before \$\{pausedBefore \|\| names\}: no chain check\. Nothing was saved\.`/);
});

test('team-lead (ladder-end chain): after the engine returns, the ladder yields once before handling its result; the output has ended first', async () => {
  const order = [];
  let ended = false;
  const eng = { runLevelLadder: async () => { order.push('engine'); setTimeout(() => order.push(`timer (output ended: ${ended})`), 0); return { ok: false, code: 'aborted', channel: null }; },
    createEngineClient: () => ({}), LADDER_STEPS_DBFS: [-50, -35], ladderDurationS: () => 30 };
  const audio = { ...fakeAudio(), blockReason: () => null, beginExternal: () => ({ end() { ended = true; }, extendTo() {}, active: () => !ended }),
    adapter: { raw: { sessionToken: 't' }, governor: { policy: { capDbfsRms: -20 } } } };
  const store = createStore(initialState());
  store.set((s) => ({ ...s, session: { id: 's', setup: { levelDbfsRms: -35, channels: [{ out: 0, name: 'L', kind: 'main' }] } } }));
  const off = store.subscribe((s) => { if (s.ladder && s.ladder.phase === 'failed' && !order.includes('result')) order.push('result'); });
  const lad = createLadderService({ store, audio, getEngine: async () => eng, planFor: () => ({ channels: [{ out: 0 }], levelDbfsRms: -35 }) });
  await lad.run();
  off();
  assert.deepEqual(order, ['engine', 'timer (output ended: true)', 'result'], 'a due timer (the heartbeat) runs between the engine and the result');
});

test('AD (ladder hop): audio closed, the session switched or a new run during the hop never leaves this result stored as valid', async () => {
  const { ladderValidity } = await import('../../../src/ui/services/measure.js');
  const mk = (during) => {
    const store = createStore(initialState());
    store.set((s) => ({ ...s, audio: { ...s.audio, status: 'open' }, session: { id: 's1', setup: { levelDbfsRms: -35, channels: [{ out: 0, name: 'L', kind: 'main' }] } } }));
    const raw = { sessionToken: 't1', governor: { policy: { capDbfsRms: -20 } } };
    const audio = { ...fakeAudio(), blockReason: () => null, beginExternal: () => ({ end() {}, extendTo() {}, active: () => false }), adapter: { raw, governor: { policy: { capDbfsRms: -20 } } }, applyLadderLevels: () => true };
    let lad;
    const eng = { runLevelLadder: async () => { setTimeout(() => during({ store, raw, lad }), 0); return { ok: true, handle: { h: 1 }, summary: { channels: { 0: { confirmedDbfs: -40 } } }, channels: { 0: { verdict: 'ok', confirmed: true } }, warnings: [] }; },
      createEngineClient: () => ({}), LADDER_STEPS_DBFS: [-50, -35], ladderDurationS: () => 30 };
    lad = createLadderService({ store, audio, getEngine: async () => eng, planFor: () => ({ channels: [{ out: 0 }], levelDbfsRms: -35 }) });
    return { store, raw, lad };
  };
  // 1. audio closed (and reopened with a new token) during the hop: shown, stale, nothing written into the session
  { const r = mk(({ store, raw }) => { store.set((s) => ({ ...s, audio: { ...s.audio, status: 'closed' } })); raw.sessionToken = 't2'; store.set((s) => ({ ...s, audio: { ...s.audio, status: 'open' } })); });
    await r.lad.run();
    const c = r.lad.current();
    assert.equal(c.invalidatedBy, 'audio closed'); assert.equal(c.token, 't1', 'the token from before the hop');
    assert.equal(r.store.get().session.setup.levelLadder, undefined, 'no summary written');
    assert.deepEqual(ladderValidity(c, r.raw, null), { state: 'stale', what: 'audio was reopened' }); }
  // 2. the session switched during the hop: nothing written into the other session, no ladder kept
  { const r = mk(({ store }) => store.set((s) => ({ ...s, session: { id: 's2', setup: { levelDbfsRms: -35, channels: [{ out: 0, name: 'L', kind: 'main' }] } } })));
    const res = await r.lad.run();
    assert.equal(res.code, 'session-changed'); assert.equal(r.lad.current(), null);
    assert.equal(r.store.get().session.id, 's2'); assert.equal(r.store.get().session.setup.levelLadder, undefined); assert.equal(r.store.get().ladder.phase, 'idle'); }
  // 3. a second Start during the hop joins the run in flight (BUG-102 guard), so no second run can take over meanwhile
  { let n = 0, second = null;
    const r = mk(({ lad }) => { if (n++ === 0) second = lad.run(); });
    const p1 = r.lad.run();
    const first = await p1;
    assert.equal(await second, first, 'joined, the same result'); assert.equal(n, 1, 'one engine ladder'); }
  // 4. nothing changed: stored as valid, summary written (the normal path)
  { const r = mk(() => {});
    assert.equal((await r.lad.run()).ok, true);
    assert.equal(r.lad.current().invalidatedBy, undefined); assert.ok(r.store.get().session.setup.levelLadder); }
});

test('ux-spec v1.216b: a ladder marked "audio closed" reads "audio was closed" until audio is reopened, then "audio was reopened"', async () => {
  const { ladderValidity, ladderStaleReason } = await import('../../../src/ui/services/measure.js');
  const cur = { handle: {}, token: 't1', summary: { channels: {} }, invalidatedBy: 'audio closed' };
  assert.deepEqual(ladderValidity(cur, { sessionToken: 't1' }, null), { state: 'stale', what: 'audio was closed' }, 'closed, same audio session');
  assert.deepEqual(ladderValidity(cur, { sessionToken: 't2' }, null), { state: 'stale', what: 'audio was reopened' }, 'reopened: a new token');
  assert.equal(ladderStaleReason('audio was closed'), 'Level ladder out of date (audio was closed). Reopen audio, then repeat it before measuring.');
  assert.equal(ladderStaleReason('audio was reopened'), 'Level ladder out of date (audio was reopened). Repeat it before measuring.');
  assert.equal(ladderStaleReason('sample rate changed'), 'Level ladder out of date (sample rate changed). Repeat it before measuring.');
});
