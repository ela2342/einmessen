// IndexedDB persistence (architecture §6): database 'einmessen', version 1.
// Records carry `schemaVersion`; older ones are upgraded on read via MIGRATIONS, newer ones are refused.
// The IndexedDB factory is injected (tests use a fake); no DOM access at module top level.

import { stripDiagnostics } from './strip.js';

export const DB_NAME = 'einmessen';
export const DB_VERSION = 3;   // v2: `exports` store (architecture §13.4); v3: `traces` store (§14 reference traces)
export const SCHEMA_VERSION = 1;

/** Object stores and indexes, exactly per architecture §6. */
export const STORES = {
  sessions: { keyPath: 'id', indexes: { updatedAt: 'updatedAt' } },
  measurements: { keyPath: 'id', indexes: { sessionId: 'sessionId', positionId: 'positionId' } },
  designs: { keyPath: 'id', indexes: { sessionId: 'sessionId' } },
  micCals: { keyPath: 'id', indexes: {} },
  profiles: { keyPath: 'id', indexes: {} },
  settings: { keyPath: 'key', indexes: {} },
  exports: { keyPath: 'id', indexes: { sessionId: 'sessionId', designId: 'designId' } },
  traces: { keyPath: 'id', indexes: { sessionId: 'sessionId' } },   // §14: RTA / live-TF snapshots, own store (principle 8)
};

/**
 * Record migrations: MIGRATIONS[store][n] upgrades a record from schemaVersion n to n + 1 (pure function).
 * v1 has none. Add an entry per store when a record schema changes, and bump SCHEMA_VERSION.
 */
export const MIGRATIONS = { sessions: {}, measurements: {}, designs: {}, micCals: {}, profiles: {}, settings: {}, exports: {}, traces: {} };

export class StoreError extends Error {
  constructor(code, message, cause) { super(message || code); this.name = 'StoreError'; this.code = code; if (cause) this.cause = cause; }
}

/** Upgrade a record read from `store` to SCHEMA_VERSION; refuse newer ones. */
export function upgradeRecord(store, rec, migrations = MIGRATIONS, current = SCHEMA_VERSION) {
  if (rec === undefined || rec === null) return rec;
  let v = rec.schemaVersion;
  if (!Number.isInteger(v) || v < 1) throw new StoreError('bad-record', `${store} record without a valid schemaVersion`);
  if (v > current) {
    throw new StoreError('newer-schema', `This ${store.replace(/s$/, '')} was saved by a newer einmessen (schema ${v}, this app reads ≤ ${current}). Update the app to open it.`);
  }
  let r = rec;
  while (v < current) {
    const m = migrations[store] && migrations[store][v];
    if (!m) throw new StoreError('no-migration', `no migration for ${store} schema ${v} → ${v + 1}`);
    r = m(r); v += 1;
    if (r.schemaVersion !== v) r = { ...r, schemaVersion: v };
  }
  return r;
}

const req = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
const done = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onabort = () => reject(tx.error || new StoreError('aborted', 'transaction aborted'));
  tx.onerror = () => reject(tx.error);
});

function mapError(e) {
  if (e instanceof StoreError) return e;
  if (e && (e.name === 'QuotaExceededError' || e.code === 22)) {
    return new StoreError('storage-full', 'Storage full. Export the session file, then delete old sessions.', e);
  }
  if (e && e.name === 'VersionError') {
    return new StoreError('newer-schema', 'The stored data was created by a newer einmessen. Update the app to open it.', e);
  }
  return new StoreError('idb', `storage error: ${e && e.message ? e.message : e}`, e);
}

/** Create stores/indexes for a fresh database (called from onupgradeneeded). */
export function upgradeDatabase(db, oldVersion) {
  const create = (name) => {
    const spec = STORES[name];
    const os = db.createObjectStore(name, { keyPath: spec.keyPath });
    for (const [iname, path] of Object.entries(spec.indexes)) os.createIndex(iname, path, { unique: false });
  };
  if (oldVersion < 1) for (const name of Object.keys(STORES)) if (name !== 'exports' && name !== 'traces') create(name);
  if (oldVersion < 2) create('exports');
  if (oldVersion < 3) create('traces');
}

/**
 * Open the database.
 * @param {{ indexedDB?: IDBFactory, storage?: StorageManager|null }} [deps]
 */
export async function openDb({ indexedDB = globalThis.indexedDB, storage = globalThis.navigator?.storage ?? null } = {}) {
  if (!indexedDB) throw new StoreError('no-idb', 'This browser has no IndexedDB; sessions can\'t be saved.');
  const open = indexedDB.open(DB_NAME, DB_VERSION);
  open.onupgradeneeded = (ev) => upgradeDatabase(open.result, ev.oldVersion);
  let db;
  try { db = await req(open); } catch (e) { throw mapError(e); }
  db.onversionchange = () => db.close();   // another tab upgrades: let it
  return new Db(db, storage);
}

class Collection {
  constructor(owner, name) { this.owner = owner; this.name = name; }
  async get(id) {
    const r = await this.owner._run(this.name, 'readonly', (s) => req(s.get(id)));
    return upgradeRecord(this.name, r);
  }
  async put(rec) {
    if (!rec || typeof rec.id !== 'string' || !rec.id) throw new StoreError('bad-record', `${this.name}: record needs a string id`);
    if (rec.schemaVersion !== SCHEMA_VERSION) throw new StoreError('bad-record', `${this.name}: record must have schemaVersion ${SCHEMA_VERSION}`);
    const r = this.name === 'designs' ? stripDiagnostics(rec) : rec;
    await this.owner._run(this.name, 'readwrite', (s) => req(s.put(r)));
    this.owner._firstSave();
    return r;
  }
  async delete(id) { await this.owner._run(this.name, 'readwrite', (s) => req(s.delete(id))); }
  async list() {
    const all = await this.owner._run(this.name, 'readonly', (s) => req(s.getAll()));
    return all.map((r) => upgradeRecord(this.name, r));
  }
  async listBy(index, value) {
    const all = await this.owner._run(this.name, 'readonly', (s) => req(s.index(index).getAll(value)));
    return all.map((r) => upgradeRecord(this.name, r));
  }
}

class Db {
  constructor(db, storage) {
    this.db = db; this.storage = storage; this._persistAsked = null;
    this.sessions = new Collection(this, 'sessions');
    this.measurements = new Collection(this, 'measurements');
    this.designs = new Collection(this, 'designs');
    this.micCals = new Collection(this, 'micCals');
    this.profiles = new Collection(this, 'profiles');
    this.exports = new Collection(this, 'exports');
    this.traces = new Collection(this, 'traces');
  }

  async _run(store, mode, fn) {
    try {
      const tx = this.db.transaction(store, mode);
      const result = await fn(tx.objectStore(store));
      await done(tx);
      return result;
    } catch (e) { throw mapError(e); }
  }

  /** Sessions newest first (by updatedAt). */
  async listSessions() {
    const all = await this.sessions.list();
    return all.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }
  listMeasurements(sessionId) { return this.measurements.listBy('sessionId', sessionId); }
  listDesigns(sessionId) { return this.designs.listBy('sessionId', sessionId); }
  listExports(sessionId) { return this.exports.listBy('sessionId', sessionId); }
  listTraces(sessionId) { return this.traces.listBy('sessionId', sessionId); }

  async getSetting(key, fallback = undefined) {
    const r = await this._run('settings', 'readonly', (s) => req(s.get(key)));
    return r === undefined ? fallback : upgradeRecord('settings', r).value;
  }
  async setSetting(key, value) {
    await this._run('settings', 'readwrite', (s) => req(s.put({ key, schemaVersion: SCHEMA_VERSION, value })));
  }

  /** Save a session with its measurements/designs atomically (one transaction). */
  async saveAll({ session, measurements = [], designs = [], micCals = [], profiles = [], exports: exportsList = [], traces = [] }) {
    const batch = [['sessions', session ? [session] : []], ['measurements', measurements], ['designs', designs.map(stripDiagnostics)],
      ['micCals', micCals], ['profiles', profiles], ['exports', exportsList], ['traces', traces]];
    for (const [n, list] of batch) {   // validate everything before the transaction: a half-written batch can't happen
      for (const r of list) {
        if (!r || typeof r.id !== 'string' || !r.id || r.schemaVersion !== SCHEMA_VERSION) throw new StoreError('bad-record', `${n}: bad record`);
      }
    }
    let tx;
    try {
      tx = this.db.transaction(batch.map(([n]) => n), 'readwrite');
      for (const [n, list] of batch) for (const r of list) tx.objectStore(n).put(r);
      await done(tx);
    } catch (e) {
      try { tx && tx.abort(); } catch { /* already finished */ }
      throw mapError(e);
    }
    this._firstSave();
  }

  /** Load one session with everything that belongs to it. */
  async loadSession(id) {
    const session = await this.sessions.get(id);
    if (!session) return null;
    const [measurements, designs, exportsList, traces] = await Promise.all([this.listMeasurements(id), this.listDesigns(id), this.listExports(id), this.listTraces(id)]);
    const calIds = new Set([session.setup?.micCalId, ...measurements.map((m) => m.micCalId)].filter(Boolean));
    const micCals = (await Promise.all([...calIds].map((c) => this.micCals.get(c)))).filter(Boolean);
    // profiles are reusable across sessions; the ones made from this session's designs belong to its export
    const designIds = new Set(designs.map((d) => d.id));
    const profiles = (await this.profiles.list()).filter((p) => designIds.has(p.sourceDesignId));
    return { session, measurements, designs, micCals, profiles, exports: exportsList, traces };
  }

  /** Delete a session and its measurements, designs, exports and traces (mic cals and profiles are shared, kept). */
  async deleteSession(id) {
    const [ms, ds, es, ts] = await Promise.all([this.listMeasurements(id), this.listDesigns(id), this.listExports(id), this.listTraces(id)]);
    try {
      const tx = this.db.transaction(['sessions', 'measurements', 'designs', 'exports', 'traces'], 'readwrite');
      tx.objectStore('sessions').delete(id);
      ms.forEach((m) => tx.objectStore('measurements').delete(m.id));
      ds.forEach((d) => tx.objectStore('designs').delete(d.id));
      es.forEach((e) => tx.objectStore('exports').delete(e.id));
      ts.forEach((t) => tx.objectStore('traces').delete(t.id));
      await done(tx);
    } catch (e) { throw mapError(e); }
  }

  /** Ask for persistent storage once (AD A-7). Resolves { supported, persisted }. */
  persist() {
    if (!this._persistAsked) {
      const s = this.storage;
      this._persistAsked = (async () => {
        if (!s || typeof s.persist !== 'function') return { supported: false, persisted: false };
        try {
          const already = typeof s.persisted === 'function' ? await s.persisted() : false;
          return { supported: true, persisted: already || await s.persist() };
        } catch { return { supported: true, persisted: false }; }
      })();
    }
    return this._persistAsked;
  }
  _firstSave() { if (!this._persistAsked) this.persist(); }

  close() { this.db.close(); }
}
