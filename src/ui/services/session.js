// Session lifecycle: create/open/rename/delete, autosave, import/export (ux-spec §1.2, §0.6; architecture §6).
// Saves are deferred while output plays (architecture §1 principle 8: nothing heavy on the main thread during output).

import { LEVEL_DEFAULT } from './level.js';   // "Highest digital level" default (−35, AE)
import { exportSession, importSession } from '../../store/index.js';
import { setIn } from '../state/store.js';
import { hhmm } from '../format.js';
import { summarize } from './measure.js';
import { channelProblems } from '../state/selectors.js';

import { APP_VERSION, gitInfo } from '../version.js';   // architecture §6: the one definition
export { APP_VERSION };

/**
 * AD §54 IC-1: confirmations are a person's statement about this rig on this machine, so an imported session carries none.
 * Cleared: every protection / power confirmation, the speaker-description markers (topology.described and a driver's own
 * described: owner statements that lift the black-box −35 dBFS cap, BB-3) and the last ladder's acoustic reference. Kept: the values as proposals;
 * the outProtection floor (it can only make things safer); outChainGainDb (it only lowers a power limit, and a power limit
 * needs a confirmation, which is cleared).
 */
export function stripConfirmations(data) {
  const setup0 = data?.session?.setup;
  if (!setup0) return data;
  // the per-output acoustic reference of the last ladder (how loud each speaker was at the mic HERE) belongs to that rig too
  const { levelLadder, ...setupNoRef } = setup0; void levelLadder;
  const t0 = setup0.topology;
  // worker-live / AD on 49ad795: a file's `described` marker lifted the black-box cap; every output starts undescribed
  const t = t0 && typeof t0 === 'object' ? (() => { const { described, ...rest } = t0; void described; return rest; })() : t0;
  if (t !== t0) setupNoRef.topology = t;
  if (!t || !Array.isArray(t.drivers)) return { ...data, session: { ...data.session, setup: setupNoRef } };
  const stripped = t.drivers.filter((d) => d.protectionConfirmed || d.peMaxConfirmed).map((d) => d.id);
  const drivers = t.drivers.map((d) => {
    const x = { ...d };
    if ('protectionConfirmed' in x) x.protectionConfirmed = false;
    if ('peMaxConfirmed' in x) x.peMaxConfirmed = false;
    delete x.described;                         // AD §108 BB3-4/BB3-5 (cf3838f): an imported marker never lifts the black-box cap
    return x;
  });
  // BUG-068: remember which drivers lost a confirmation through this import, so the re-confirm prompt can say why
  return { ...data, session: { ...data.session, importedAt: new Date().toISOString(), importedUnconfirmed: [...new Set([...(data.session.importedUnconfirmed || []), ...stripped])], setup: { ...setupNoRef, topology: { ...t, drivers } } } };
}
const SAVE_DEBOUNCE_MS = 400;

export function newId() { return globalThis.crypto.randomUUID(); }

export function defaultSessionName(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `Venue ${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/** A fresh Session record (architecture §6). Channels 1/2/3 proposed as L/R/Sub (ux-spec §1.3). */
/**
 * A new session. UX P0-1 (ux-spec §14, D-032/D-044): it starts with NO routing (Speakers & routing "not started": the user
 * picks a template or lets Guide me build it); nothing of any particular rig is pre-filled. `opts.channels` is for tests
 * and imports of a known legacy channel map only.
 */
export function makeSession(name, now = new Date(), { channels = [] } = {}) {
  const iso = now.toISOString();
  return {
    schemaVersion: 1, id: newId(), name: name || defaultSessionName(now), createdAt: iso, updatedAt: iso, appVersion: APP_VERSION,
    setup: {
      adapterKind: 'webaudio', outputLabel: null, inputLabel: null, sampleRate: 48000,
      channels: channels.map((c) => ({ ...c })),
      levelDbfsRms: LEVEL_DEFAULT, timingRefOut: channels.find((c) => c.kind === 'main')?.out ?? null, micCalId: null, micOrientation: 0, blocks: 3,
    },
    safety: null,
    roomNoise: null,
    positions: [],
    measurementIds: [], designIds: [], activeDesignId: null,
  };
}

/** Landing-page summary line: "7 positions · 3 channels · 2 variants". */
export function sessionSummary(s) {
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  return [n(s.positions?.length || 0, 'position', 'positions'), n(s.setup?.channels?.length || 0, 'channel', 'channels'),
    n(s.designIds?.length || 0, 'variant', 'variants')].join(' · ');
}

/** §10.2: routing set up without problems and at least one kept measurement. */
export function setupComplete(session, measurements = {}) {
  if (!session || !(session.setup?.channels || []).length) return false;
  let problems = [];
  try { problems = channelProblems(session); } catch { return false; }
  return problems.length === 0 && Object.keys(measurements || {}).length > 0;
}

export function createSessionService({ store, db, toast, download, onOpened = () => {} }) {
  let saveTimer = 0, pending = false;

  const isPlaying = () => !!(store.get().audio.playing || store.get().audio.countdown);

  async function refreshList() {
    if (!db) return;
    const list = await db.listSessions();
    store.set((s) => ({ ...s, sessions: list.slice(0, 8) }));
  }

  async function saveNow() {
    const s = store.get().session;
    if (!s || !db) return;
    if (isPlaying()) { pending = true; return; }
    pending = false;
    try {
      await db.sessions.put(s);
      await db.setSetting('lastSessionId', s.id);
      const storage = await db.persist();
      store.set((st) => setIn(setIn(st, ['ui', 'savedAt'], new Date().toISOString()), ['ui', 'storage'], storage));
    } catch (e) {
      store.set((st) => setIn(st, ['ui', 'banner'], { kind: 'error', text: e.message }));
    }
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DEBOUNCE_MS);
  }

  // autosave on every session change; flush deferred saves when output ends
  let lastSession = store.get().session, lastPlaying = isPlaying();
  store.subscribe((st) => {
    if (st.session !== lastSession) {
      const prev = lastSession; lastSession = st.session;
      if (st.session && prev && prev.id === st.session.id) scheduleSave();
    }
    const p = !!(st.audio.playing || st.audio.countdown);
    if (lastPlaying && !p && pending) scheduleSave();
    lastPlaying = p;
  });

  /** Update the open session immutably and stamp updatedAt. */
  function update(fn) {
    store.set((st) => {
      if (!st.session) return st;
      const next = fn(st.session);
      if (next === st.session) return st;
      return { ...st, session: { ...next, updatedAt: new Date().toISOString() } };
    });
  }

  async function create(name) {
    const s = makeSession(name.trim() || defaultSessionName());
    store.set((st) => ({ ...st, session: s, measurements: {}, designs: {}, traces: {}, route: 'setup', ladder: { phase: 'idle' }, analyze: { ...st.analyze, compare: null } }));   // the ladder grid belongs to the session it ran in
    onOpened();
    await saveNow();
    await refreshList();
    location.hash = '#/setup';
  }

  async function open(id) {
    const loaded = await db.loadSession(id);
    if (!loaded) { toast('Session not found.'); return; }
    const measurements = Object.fromEntries(loaded.measurements.filter((m) => loaded.session.measurementIds.includes(m.id)).map((m) => [m.id, summarize(m)]));
    const designs = Object.fromEntries(loaded.designs.filter((d) => (loaded.session.designIds || []).includes(d.id)).map((d) => [d.id, d]));
    const traces = Object.fromEntries((loaded.traces || []).map((t) => [t.id, t]));
    store.set((st) => ({ ...st, session: loaded.session, measurements, designs, traces, analyze: { ...st.analyze, compare: null }, ladder: st.ladder && st.ladder.phase === 'running' ? st.ladder : { phase: 'idle' }, design: { ...st.design, selectedId: loaded.session.activeDesignId || loaded.session.designIds?.[0] || null, compareId: null, variants: {} }, measure: { ...st.measure, phase: 'idle', pendingResult: null, lastRun: null, activePositionId: null }, ui: { ...st.ui, savedAt: loaded.session.updatedAt } }));
    onOpened();
    await db.setSetting('lastSessionId', id);
    // ux-spec §10.2: the dashboard is the default view when a session with a complete setup opens (routing without
    // problems and at least one kept measurement), otherwise Setup; an explicit route in the URL always wins
    if (!location.hash || location.hash === '#/' || location.hash === '#') location.hash = setupComplete(loaded.session, measurements) ? '#/dashboard' : '#/setup';
  }

  function close() {
    store.set((st) => ({ ...st, session: null, traces: {} }));
    location.hash = '#/';
    refreshList();
  }

  async function remove(id) {
    await db.deleteSession(id);
    if (store.get().session?.id === id) close();
    await refreshList();
  }

  async function exportFile({ includeRecordings = true } = {}) {
    if (isPlaying()) { toast('Stop the output first: exports never run while sound is playing.'); return; }
    const s = store.get().session;
    if (!s) return;
    await saveNow();
    const all = await db.loadSession(s.id);
    const { blob, name } = await exportSession(all, { includeRecordings, appVersion: APP_VERSION, ...(await gitInfo()) });
    download(blob, name);
    toast(`Saved ${name}`);
  }

  async function importFile(file) {
    if (isPlaying()) { toast('Stop the output first: imports never run while sound is playing.'); return; }
    const buf = await file.arrayBuffer();
    const existing = new Set([...(await db.sessions.list()).map((x) => x.id), ...(await db.measurements.list()).map((x) => x.id),
      ...(await db.designs.list()).map((x) => x.id), ...(await db.micCals.list()).map((x) => x.id), ...(await db.profiles.list()).map((x) => x.id),
      ...(db.traces ? (await db.traces.list()).map((x) => x.id) : []), ...(db.exports ? (await db.exports.list()).map((x) => x.id) : [])]);   // US-011: export records too
    const data = stripConfirmations(importSession(buf, { existingIds: existing }));   // AD §54 IC-1: a file never carries a confirmation
    await db.saveAll(data);
    await refreshList();
    toast(`Imported ${data.session.name} (${data.measurements.length} measurements, ${data.designs.length} variants)`);
    await open(data.session.id);
  }

  return { refreshList, saveNow, update, create, open, close, remove, exportFile, importFile, savedLabel: (iso) => (iso ? `Saved ${hhmm(iso)}` : 'Not saved yet') };
}
