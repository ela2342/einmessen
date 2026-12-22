// Minimal in-memory IndexedDB fake for unit tests of src/store/db.js (Node has no IndexedDB).
// Covers only what db.js uses: open + upgradeneeded, object stores with keyPath, non-unique indexes, get/put/delete/getAll,
// index.getAll, multi-store transactions with auto-commit, structured clone of values, injectable quota failure.
// The real IndexedDB is exercised by the E2E test P-IDB (QE).

const later = (fn) => setTimeout(fn, 0);

class Request {
  constructor() { this.result = undefined; this.error = null; this.onsuccess = null; this.onerror = null; }
}

class Store {
  constructor(keyPath) { this.keyPath = keyPath; this.rows = new Map(); this.indexes = new Map(); }
}

class ObjectStoreHandle {
  constructor(tx, store) { this.tx = tx; this.store = store; }
  createIndex(name, path) { this.store.indexes.set(name, path); return {}; }
  _req(fn, write) {
    const r = new Request();
    this.tx._pending++;
    later(() => {
      try {
        if (write && this.tx.factory.failWrites) { const e = new Error('quota'); e.name = this.tx.factory.failWrites; throw e; }
        r.result = fn();
        this.tx._pending--;
        r.onsuccess && r.onsuccess({ target: r });
      } catch (e) {
        r.error = e; this.tx._pending--; this.tx.error = e;
        r.onerror && r.onerror({ target: r });
        this.tx._abort(e);
      }
      this.tx._maybeComplete();
    });
    return r;
  }
  get(key) { return this._req(() => (this.store.rows.has(key) ? structuredClone(this.store.rows.get(key)) : undefined)); }
  getAll() { return this._req(() => [...this.store.rows.values()].map((v) => structuredClone(v))); }
  put(value) {
    if (this.tx.mode !== 'readwrite') throw Object.assign(new Error('read-only transaction'), { name: 'ReadOnlyError' });
    const copy = structuredClone(value);
    return this._req(() => { this.tx._writes.push(() => this.store.rows.set(copy[this.store.keyPath], copy)); return copy[this.store.keyPath]; }, true);
  }
  delete(key) {
    if (this.tx.mode !== 'readwrite') throw Object.assign(new Error('read-only transaction'), { name: 'ReadOnlyError' });
    return this._req(() => { this.tx._writes.push(() => this.store.rows.delete(key)); }, true);
  }
  index(name) {
    const path = this.store.indexes.get(name);
    if (!path) throw Object.assign(new Error(`no index ${name}`), { name: 'NotFoundError' });
    return { getAll: (value) => this._req(() => [...this.store.rows.values()].filter((v) => v[path] === value).map((v) => structuredClone(v))) };
  }
}

class Transaction {
  constructor(factory, db, names, mode) {
    this.factory = factory; this.db = db; this.names = names; this.mode = mode;
    this._pending = 0; this._writes = []; this._finished = false; this.error = null;
    this.oncomplete = null; this.onabort = null; this.onerror = null;
    later(() => this._maybeComplete());
  }
  objectStore(name) {
    if (!this.names.includes(name)) throw Object.assign(new Error(`${name} not in transaction`), { name: 'NotFoundError' });
    return new ObjectStoreHandle(this, this.db.stores.get(name));
  }
  _maybeComplete() {
    later(() => {
      if (this._finished || this._pending > 0) return;
      this._finished = true;
      for (const w of this._writes) w();   // atomic commit
      this.oncomplete && this.oncomplete({ target: this });
    });
  }
  abort() { this._abort(Object.assign(new Error('aborted'), { name: 'AbortError' })); }
  _abort(e) {
    if (this._finished) return;
    this._finished = true; this._writes = [];
    this.error = e;
    this.onabort && this.onabort({ target: this });
  }
}

class Database {
  constructor(factory, name, version) { this.factory = factory; this.name = name; this.version = version; this.stores = new Map(); this.closed = false; }
  createObjectStore(name, { keyPath }) {
    const s = new Store(keyPath); this.stores.set(name, s);
    return new ObjectStoreHandle({ _pending: 0, _maybeComplete() {}, factory: this.factory, mode: 'versionchange' }, s);
  }
  get objectStoreNames() { return [...this.stores.keys()]; }
  transaction(names, mode = 'readonly') {
    const list = Array.isArray(names) ? names : [names];
    for (const n of list) if (!this.stores.has(n)) throw Object.assign(new Error(`no store ${n}`), { name: 'NotFoundError' });
    return new Transaction(this.factory, this, list, mode);
  }
  close() { this.closed = true; }
}

export class FakeIndexedDB {
  constructor() { this.dbs = new Map(); this.failWrites = null; }
  open(name, version) {
    const r = new Request();
    later(() => {
      let db = this.dbs.get(name);
      if (db && version < db.version) {
        r.error = Object.assign(new Error('version'), { name: 'VersionError' });
        r.onerror && r.onerror({ target: r }); return;
      }
      const old = db ? db.version : 0;
      if (!db) { db = new Database(this, name, version); this.dbs.set(name, db); }
      r.result = db;
      if (version > old) { db.version = version; r.onupgradeneeded && r.onupgradeneeded({ oldVersion: old, newVersion: version, target: r }); }
      r.onsuccess && r.onsuccess({ target: r });
    });
    return r;
  }
}
