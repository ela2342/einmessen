// Design client (architecture §4.1): lazy design worker (Pyodide), RPC, status, hard cancel.
// Top level is DOM/Worker-free; the Worker is created on first use only (never while audio plays: the UI gates calls).
import { decode, encode, cloneArrays } from './marshal.js';
import {
  FS_ROOT, PRESETS_URL, PY_FILES, PYODIDE_CDN_URL, PYODIDE_LOCAL_URL, PYODIDE_PACKAGES, WORKER_URL,
} from './config.js';

const BASE_URL = new URL('./', import.meta.url).href;

/**
 * Snapshot of the operator overrides active right now (D-064, architecture §16.3): a deep copy of
 * [{ rule, kind, value?, grantedAt }]. Fails closed: a design whose override state can't be read is not run (its
 * result would otherwise claim "no overrides").
 */
export function overridesSnapshot(getOverrides) {
  if (!getOverrides) return [];
  let list;
  try { list = getOverrides(); } catch (e) { throw new Error(`design: the active overrides can't be read (${e.message}); not designing`); }
  if (!Array.isArray(list)) throw new Error('design: getOverrides() must return an array (D-064)');
  return list.map((o, i) => {
    if (!o || typeof o.rule !== 'string' || !o.rule || typeof o.kind !== 'string' || !o.kind || typeof o.grantedAt !== 'string'
        || !Number.isFinite(Date.parse(o.grantedAt))) {
      throw new Error(`design: override ${i} is malformed (needs rule, kind, grantedAt as an ISO time; architecture §16.3)`);
    }
    const out = { rule: o.rule, kind: o.kind, grantedAt: o.grantedAt };
    if (o.value !== undefined) out.value = structuredClone(o.value);
    return out;
  });
}

/**
 * @param {{ workerUrl?: string, localUrl?: string, cdnUrl?: string, fetchImpl?: typeof fetch,
 *           getOverrides?: () => Array<{ rule: string, kind: string, value?: any, grantedAt: string }> }} [opts]
 *   getOverrides: the engine's activeOverrides (D-064); every DesignResult records the overrides active when it was
 *   requested (architecture §16.3). Without it, results carry overrides: [].
 */
export function createDesignClient(opts = {}) {
  const listeners = new Set();
  let worker = null, ready = null, seq = 0;
  const pending = new Map();
  const state = { status: 'idle', source: null, version: null, pyodideVersion: null, error: null };

  const emit = (patch) => {
    Object.assign(state, patch);
    for (const cb of listeners) { try { cb({ ...state }); } catch { /* listener errors don't break the client */ } }
  };

  function spawn() {
    worker = new Worker(opts.workerUrl ?? WORKER_URL);                    // classic worker (importScripts)
    worker.onmessage = (ev) => {
      const m = ev.data;
      if (m.type === 'status') {
        const patch = { status: m.status };
        if (m.source) patch.source = m.source;
        if (m.version) patch.version = m.version;
        if (m.pyodideVersion) patch.pyodideVersion = m.pyodideVersion;
        if (m.status === 'error') patch.error = m.detail ?? 'error';
        emit(patch);
        return;
      }
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.ok) {
        try { p.resolve(decode(m.json, m.arrays)); } catch (e) { p.reject(e); }
      } else p.reject(new Error(m.error));
    };
    worker.onerror = (ev) => {
      const err = new Error(`design worker error: ${ev.message ?? ev}`);
      emit({ status: 'error', error: err.message });
      failAll(err);
    };
  }

  function failAll(err) {
    for (const p of pending.values()) p.reject(err);
    pending.clear();
  }

  function post(msg, transfer = []) {
    const id = ++seq;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, ...msg }, transfer);
    });
  }

  function ensure() {
    if (ready) return ready;
    spawn();
    emit({ status: 'loading-runtime', error: null });
    ready = post({
      op: 'init',
      config: {
        localUrl: opts.localUrl ?? PYODIDE_LOCAL_URL, cdnUrl: opts.cdnUrl ?? PYODIDE_CDN_URL,
        packages: PYODIDE_PACKAGES, fsRoot: FS_ROOT, files: PY_FILES, baseUrl: BASE_URL,
      },
    }).catch((e) => { terminate('error', e); throw e; });
    return ready;
  }

  /** One Python op. Arrays are copied before transfer (the caller keeps its own), unless opts.transfer. */
  async function call(meta, { signal, transfer = false } = {}) {
    await ensure();
    if (signal?.aborted) throw abortError();
    const { json, arrays } = encode(meta);
    const send = transfer ? arrays : cloneArrays(arrays);
    const p = post({ op: 'call', json, arrays: send }, send.map((a) => a.buffer));
    if (!signal) return p;
    return new Promise((resolve, reject) => {
      const onAbort = () => { terminate('idle', abortError()); reject(abortError()); };   // hard cancel
      signal.addEventListener('abort', onAbort, { once: true });
      p.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
    });
  }

  function terminate(status = 'idle', err = new Error('design worker terminated')) {
    if (worker) worker.terminate();
    worker = null; ready = null;
    loaded.clear();                                    // the Python sessions died with the worker; replayed on demand
    failAll(err);
    emit({ status, source: status === 'error' ? state.source : null });
  }

  // sessionKey → { measurements, micCal }; `loaded` = sessions present in the CURRENT worker instance.
  const sessions = new Map(), loaded = new Map();
  let current = null, presets = null;

  async function useSession(sessionKey, o = {}) {
    if (sessionKey == null || !sessions.has(sessionKey)) throw new Error(`design session ${sessionKey} not loaded`);
    if (!loaded.has(sessionKey)) {
      const { measurements, micCal } = sessions.get(sessionKey);
      loaded.set(sessionKey, call({ op: 'loadMeasurements', sessionKey, measurements, micCal }, o)
        .catch((e) => { loaded.delete(sessionKey); throw e; }));
    }
    return loaded.get(sessionKey);
  }

  return {
    get status() { return state.status; },
    get info() { return { ...state }; },
    on(event, cb) {
      if (event !== 'status') throw new Error(`unknown event ${event}`);
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    /** Presets from src/design/presets.json, WITHOUT loading Pyodide. */
    async getPresets() {
      if (!presets) {
        const r = await (opts.fetchImpl ?? fetch)(PRESETS_URL);
        if (!r.ok) throw new Error(`presets.json: HTTP ${r.status}`);
        const { schemaVersion, ...ps } = await r.json();
        if (schemaVersion !== 1) throw new Error(`presets.json: schemaVersion ${schemaVersion}`);
        presets = ps;
      }
      return structuredClone(presets);
    },
    /** Starts Pyodide (lazy otherwise). Resolves to { source: 'local'|'cdn', version, pyodideVersion }. */
    load: () => ensure(),
    /** Sends the IRs once per session; the worker caches the windowed spectra. The client keeps a reference (no
     *  copy) so it can replay the load after a hard cancel/respawn. */
    async loadMeasurements(sessionKey, measurements, micCal = null, o) {
      sessions.set(sessionKey, { measurements, micCal });
      current = sessionKey;
      loaded.delete(sessionKey);
      return useSession(sessionKey, o);
    },
    /** DesignParams → DesignResult on the current session (o.sessionKey to pick another one). */
    async run(params, o = {}) {
      const overrides = overridesSnapshot(opts.getOverrides);            // D-064: active at request time, before any work
      const sessionKey = o.sessionKey ?? current;
      await useSession(sessionKey, o);
      const result = await call({ op: 'run', sessionKey, params, diagnostics: !!o.diagnostics }, o);   // diagnostics: + float64 taps
      result.overrides = overrides;
      return result;
    },
    /** Roll-off model {f, db} of a loaded session (e.g. another seat), for phaseCorrection.modelOverride. */
    async rolloffModel(sessionKey, params, shelfDb = 5, o = {}) {
      await useSession(sessionKey, o);
      return call({ op: 'rolloffModel', sessionKey, params, shelfDb }, o);
    },
    /** US-012: predicted response at a measured position for a design (DesignResult), from the session's take at that
     *  position (or o.measurementId); without a take: the design's predicted average + note. The UI resolves
     *  designId → DesignResult (this client has no store access). */
    async predict(design, { positionId, measurementId = null, sessionKey, ...o } = {}) {
      const key = sessionKey ?? current;
      await useSession(key, o);
      const slim = { params: design.params, filters: design.filters, micCal: design.micCal ?? null,
        curves: { predictedAverage: design.curves?.predictedAverage ?? null }, grid: { f: design.grid?.f ?? null } };
      return call({ op: 'predict', sessionKey: key, design: slim, positionId, measurementId }, o);
    },
    /** US-012: verified vs predicted for one verify measurement (kind 'verify', passed directly — it never enters the
     *  design session). Returns per input the 1/3-oct deviation, exclusions with reasons, pass/fail, timing, polarity. */
    /*  o.inputMap: { [session inputId]: design input id } for designs whose input ids differ from the session's
     *  (e.g. pre-topology designs with inputs 'L'/'R', built from topologyFromChannels); without it, ids must match.
     *  Unmatched verify channels → note 'input-unmatched'. */
    async compareVerify(design, verifyMeasurement, { positionId, measurementId = null, micAtPosition = true, inputMap = null, sessionKey, ...o } = {}) {
      const key = sessionKey ?? current;
      await useSession(key, o);
      const slim = { params: design.params, filters: design.filters, level: design.level, bands: design.bands ?? null,
        validFromHz: design.validFromHz ?? null,
        curves: { predictedAverage: design.curves?.predictedAverage ?? null }, grid: { f: design.grid?.f ?? null } };
      return call({ op: 'compareVerify', sessionKey: key, design: slim, verifyMeasurement, positionId, measurementId,
        micAtPosition, inputMap }, o);
    },
    /** US-024 live monitor: the static half of compareVerify (design-spec F-111), once per design × position:
     *  { grid: {f}, average: { bandHz, excluded: [{loHz, hiHz, reason}], predictedDb }, inputs: { [id]: same },
     *  atMeasuredPosition, positionId, measurementId, notes }. predictedDb: 1/6 oct on grid.f. Without a design take at
     *  positionId (or positionId null): the design's predicted average, no position nulls. Low SNR is the caller's. */
    async predictionMask(design, { positionId = null, measurementId = null, sessionKey, ...o } = {}) {
      const key = sessionKey ?? current;
      await useSession(key, o);
      const slim = { params: design.params, filters: design.filters, level: design.level, bands: design.bands ?? null,
        validFromHz: design.validFromHz ?? null,
        curves: { predictedAverage: design.curves?.predictedAverage ?? null }, grid: { f: design.grid?.f ?? null } };
      return call({ op: 'predictionMask', sessionKey: key, design: slim, positionId, measurementId }, o);
    },
    async importNpz(bytes, { sessionId = 'rew-import', micCalId = null, ...o } = {}) {
      const u8 = bytes instanceof ArrayBuffer ? new Uint8Array(bytes)
        : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      return (await call({ op: 'importNpz', npz: u8, sessionId, micCalId }, o)).measurements;
    },
    async dropSession(sessionKey) {
      sessions.delete(sessionKey);
      if (current === sessionKey) current = null;
      if (loaded.delete(sessionKey) && worker) await call({ op: 'dropSession', sessionKey });
    },
    version: () => call({ op: 'version' }),
    terminate: () => terminate('idle'),
  };
}

function abortError() {
  const e = new Error('design run aborted'); e.name = 'AbortError'; return e;
}
