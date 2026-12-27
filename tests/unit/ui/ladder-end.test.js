// team-lead (ladder-end main thread, worker-live's traces): (1) applyLadderLevels writes ONE store set with exactly the
// final state of the old applySetup + per-channel setTrim sequence; (2) validateTopology is memoised per topology
// object, which needs topologies to be replaced, never mutated: every writer runs on deep-frozen input here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, initialState, setIn } from '../../../src/ui/state/store.js';
import { createAudioService } from '../../../src/ui/services/audio.js';
import { createMockAdapter } from '../../../src/ui/services/mock-adapter.js';
import { makeSession } from '../../../src/ui/services/session.js';
import { confirmedLevelProposal } from '../../../src/ui/services/ladder.js';
import { setupPatchFor } from '../../../src/ui/services/routing.js';
import * as T from '../../../src/ui/state/topology.js';
import { validateTopology } from '../../../src/contracts/session.js';
import { LRSUB } from './fixtures.js';

const STRICT = { allowed: [0, 1, 2], maxOut: 16 };
const deepFreeze = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; };

async function rig(session, confirmed) {
  const store = createStore({ ...initialState(), session });
  const svc = createAudioService({ store, toast: () => {} });
  svc.init(createMockAdapter(), 'mock');
  await svc.listDevices(); await svc.open({ outputId: 'mock-bh16', inputId: 'mock-umik' }); svc.arm();
  svc.setCeilingSource(() => ({ confirmed, block: null }));
  return { store, svc };
}
const strip = (st) => ({ setup: st.session.setup, flash: st.ui.levelFlash ? { ...st.ui.levelFlash, at: 0 } : null });

for (const [name, mk] of [
  ['channels only', () => makeSession('t', new Date('2026-01-01T00:00:00Z'), { channels: LRSUB })],
  ['with a topology', () => { const s = makeSession('t', new Date('2026-01-01T00:00:00Z')); const t = T.fromTemplate('2.1', STRICT); return { ...s, setup: { ...s.setup, ...setupPatchFor(t, s.setup) } }; }],
]) {
  test(`applyLadderLevels (${name}): one store set, the same final state as applySetup + one setTrim per channel`, async () => {
    const confirmed = { 0: -44.63, 1: -44.9, 2: -41.23 };
    const base = mk();
    const A = await rig(structuredClone(base), confirmed), B = await rig(structuredClone(base), confirmed);
    for (const r of [A, B]) r.store.set((st) => ({ ...st, session: { ...st.session, setup: { ...st.session.setup, levelDbfsRms: -36 } } }));
    const ch = (st) => st.session.setup.channels.map((c) => ({ out: c.out, name: c.name, trimDb: c.trimDb || 0 }));
    const p = confirmedLevelProposal({ levelDbfs: -36, channels: ch(A.store.get()), confirmed });
    assert.ok(p && Object.keys(p.trims).length >= 2, 'a proposal with trims');
    // the old sequence (as before this change): applySetup({ levelDbfsRms }) then setTrim(out, t) per channel
    A.store.set((st) => ({ ...st, session: { ...st.session, updatedAt: 'x', setup: { ...st.session.setup, levelDbfsRms: p.levelDbfs } } }));
    for (const [o, t] of Object.entries(p.trims)) A.svc.setTrim(Number(o), t);
    // the new one
    let sets = 0; const off = B.store.subscribe(() => { sets++; });
    assert.equal(B.svc.applyLadderLevels(p), true);
    off();
    assert.equal(sets, 1, 'one store set');
    assert.deepEqual(strip(B.store.get()), strip(A.store.get()));
    for (const c of B.store.get().session.setup.channels) assert.ok(p.levelDbfs + (c.trimDb || 0) <= confirmed[c.out] + 1e-9, `out ${c.out}`);
  });
}

test('validateTopologyCached: one result per topology object and options, frozen; a new object is validated anew', () => {
  const t = T.fromTemplate('2.1', STRICT);
  const a = T.validateTopologyCached(t), b = T.validateTopologyCached(t);
  assert.equal(a, b, 'memoised'); assert.ok(Object.isFrozen(a));
  assert.deepEqual([...a], validateTopology(t));
  assert.notEqual(T.validateTopologyCached(t, { maxOutChannels: 2 }), a, 'other options: their own entry');
  assert.deepEqual([...T.validateTopologyCached(t, { maxOutChannels: 2 })], validateTopology(t, { maxOutChannels: 2 }));
  const t2 = T.setDriver(t, t.drivers[0].id, { name: 'renamed' });
  assert.notEqual(t2, t); assert.deepEqual([...T.validateTopologyCached(t2)], validateTopology(t2));
});

test('the memo\'s premise: every topology writer leaves its (deep-frozen) input untouched and returns a new object', () => {
  const WIDE = { allowed: [0, 1, 2, 3, 4, 5, 6, 7], maxOut: 16 };
  const t = deepFreeze(T.fromTemplate('2way-sub', WIDE));
  const hi = t.drivers.find((d) => d.way === 'high') || t.drivers[0], sub = t.drivers.find((d) => d.way === 'sub') || t.drivers[t.drivers.length - 1];
  const sp = t.speakers[0];
  const edge = t.edges[0];
  const writers = {
    addSpeaker: () => T.addSpeaker(t, 'full', WIDE),
    addSub: () => T.addSpeaker(t, 'sub', WIDE),
    removeSpeaker: () => T.removeSpeaker(t, sp.id),
    setSpeakerInputs: () => T.setSpeakerInputs(t, sp.id, t.inputs.slice(0, 1).map((i) => i.id)),
    renameSpeaker: () => T.renameSpeaker(t, sp.id, 'X'),
    setDriver: () => T.setDriver(t, hi.id, { name: 'Y', trimDb: -1 }),
    assignOutput: () => T.assignOutput(t, hi.id, 5),
    swapOutputs: () => T.swapOutputs(t, 0, 1),
    setEdge: () => T.setEdge(t, edge.id, { fcHz: 120 }),
    setProtection: () => T.setProtection(t, hi.id, 'low', 900),
    fixRefs: () => T.fixRefs(structuredClone(t)),   // fixRefs edits its (already cloned) argument by design
    removeLowerEdgeKeepingLimit: () => T.removeLowerEdgeKeepingLimit(t, hi.id, 900),
    setProtectionHp: () => T.setProtectionHp(t, hi.id, 1000),
    setPowerData: () => T.setPowerData(t, hi.id, { peMaxW: 10, zMinOhm: 4 }),
    setChainGain: () => T.setChainGain(t, 0, 20),
    carryProtectionFloor: () => T.carryProtectionFloor(t, deepFreeze({ ...t, outProtection: { 0: 80 } }), [], []),
    setupPatchFor: () => setupPatchFor(t, deepFreeze({ channels: [], topology: t })),
  };
  const before = JSON.stringify(t);
  for (const [n, fn] of Object.entries(writers)) {
    let out;
    assert.doesNotThrow(() => { out = fn(); }, `${n} (a throw on frozen input means it writes into its input)`);
    assert.equal(JSON.stringify(t), before, `${n} left its input unchanged`);
    assert.ok(out && typeof out === 'object', n);
    void sub;
  }
});

test('team-lead (ladder-end chain): the top bar looks only in ResizeObserver callbacks (after layout); a structural change re-arms it; the search runs in its own task', async () => {
  const { readFileSync } = await import('node:fs');
  const tb = readFileSync(new URL('../../../src/ui/components/topbar.js', import.meta.url), 'utf8');
  assert.match(tb, /const ro = new ResizeObserver\(\(\) => look\(\)\);/);
  assert.match(tb, /const look = \(\) => \{ if \(!el\.isConnected\) return; const w = widths\(\); if \(w === sig\) return; sig = w; if \(!tmo\) tmo = setTimeout\(search, 0\); \};/, 'the search runs in a task of its own, coalesced');
  assert.match(tb, /const search = \(\) => \{ tmo = 0; if \(!el\.isConnected\) return; check\(\); \};/);
  assert.match(tb, /ro\.disconnect\(\); observeAll\(\);\n/, 're-arm: observed afresh, removed nodes drop out');
  assert.match(tb, /return \(\) => \{ ro\.disconnect\(\); mo\.disconnect\(\); if \(tmo\) clearTimeout\(tmo\); \};/);
  // text that grows inside a box that keeps its width: each direct part of the group and of the band is observed itself
  assert.match(tb, /for \(const c of band\.children\) ro\.observe\(c\);/);
  assert.match(tb, /for \(const c of el\.children\) ro\.observe\(c\);/);
  // nothing reads the layout from a timer or an animation-frame callback any more
  assert.doesNotMatch(tb, /setTimeout\(checkIfChanged|requestAnimationFrame\(checkIfChanged|checkIfChanged/);
});

