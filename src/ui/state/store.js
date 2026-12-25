// Observable app store (architecture §5.2): plain objects, immutable updates, selectors for everything derived.
// Pure: no DOM, no Preact (the hook lives in hooks.js), so it is unit-tested in Node.

export function createStore(initial) {
  let state = initial;
  const subs = new Set();
  return {
    get: () => state,
    /** `update` = partial object merged at top level, or a function state → new state. */
    set(update) {
      const next = typeof update === 'function' ? update(state) : { ...state, ...update };
      if (next === state) return;
      state = next;
      // one failing subscriber must never stop the others or the caller's state change (it would leave e.g. a deleted
      // session listed: close() never reached refreshList)
      for (const fn of [...subs]) { try { fn(state); } catch (e) { if (typeof console !== 'undefined') console.error('store subscriber failed', e); } }
    },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}

/** Immutable update of a nested path: setIn(obj, ['audio', 'playing'], v). */
export function setIn(obj, path, value) {
  if (!path.length) return value;
  const [k, ...rest] = path;
  const cur = obj == null ? {} : obj;
  const nextChild = setIn(cur[k], rest, typeof value === 'function' && !rest.length ? value(cur[k]) : value);
  if (cur[k] === nextChild) return cur;
  return Array.isArray(cur) ? Object.assign([...cur], { [k]: nextChild }) : { ...cur, [k]: nextChild };
}

export const ROUTES = ['setup', 'measure', 'analyze', 'design', 'export'];

/** '#/setup' → 'setup'; unknown/empty → '' (landing). */
export function parseRoute(hash) {
  const m = /^#\/?([a-z]*)/.exec(hash || '');
  const r = m ? m[1] : '';
  return ROUTES.includes(r) || r === 'dashboard' ? r : '';   // dashboard (ux-spec §10.2): '0', not a numbered step
}

export function initialState() {
  return {
    route: '',
    session: null,
    sessions: [],                      // recent sessions for the landing page (summaries)
    measurements: {},
    designs: {},
    traces: {},                        // §14 reference traces (snapshots) of the open session, keyed by id
    micCal: null,
    audio: {
      adapterKind: 'webaudio', status: 'closed', checked: null, devices: { inputs: [], outputs: [] }, openInfo: null, permission: 'unknown',
      governor: { capDbfs: -35, policy: 'strict', armed: false, gateOk: true },
      playing: null, countdown: null, stoppedAt: 0, meter: null, error: null, chainCheck: null, chainCheckNote: null, chainPause: null,
    },
    ladder: { phase: 'idle' },
    monitor: { phase: 'idle', compareWith: 'design' },   // US-024 live monitor (plays nothing)
    measure: { phase: 'idle', activePositionId: null, startDelayS: 0, countdownEndsAt: 0, progress: null, pendingResult: null, lastRun: null, errors: {} },
    analyze: {},
    design: { workerStatus: 'idle', presets: null, variants: {}, selectedId: null, compareId: null, history: {} },
    ui: { guideDismissed: false, disclosures: {}, railCollapsed: false, inspectorCollapsed: false, theme: 'default',
      overlay: null, dialog: null, toasts: [], banner: null, savedAt: null, storage: null },
  };
}
