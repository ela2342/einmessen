// D-064 §18.5: the UI registry interface (model.js) over worker-engine's governor registry. The UI keeps NO override
// state of its own: list() reads governor.activeOverrides() every time, grants and ends go straight to the governor
// (which checks "only while silent", ?agent=1, the bounds, and lasts the session). Prepared ahead of the engine API;
// method names per architecture §18.5: grantOverride(code, { value }), endOverride(code), endAll(),
// activeOverrides() → [{ rule|code, kind, value?, grantedAt }]. Events 'override-granted' / 'override-ended' come from
// the adapter (onEvent) when it has them; our own calls notify the UI as well, so nothing depends on them.

import { OVERRIDE_TEXT } from './model.js';

const norm = (e) => ({ rule: e.rule ?? e.code, kind: e.kind, ...(e.value !== undefined ? { value: e.value } : {}), grantedAt: e.grantedAt });

/** getGovernor() → the adapter's governor or null; onEvent(name, cb) → off (optional); isAgent() → bool. */
export function createEngineRegistry({ getGovernor, onEvent = null, isAgent = () => false }) {
  const subs = new Set();
  const emit = (ev) => subs.forEach((cb) => { try { cb(ev); } catch { /* a listener never breaks a grant */ } });
  const gov = () => { const g = getGovernor && getGovernor(); return g && typeof g.grantOverride === 'function' ? g : null; };
  const offs = [];
  if (typeof onEvent === 'function') for (const name of ['override-granted', 'override-ended']) {
    try { const off = onEvent(name, (e) => emit({ type: name, ...(e || {}) })); if (typeof off === 'function') offs.push(off); } catch { /* no events: our own calls still notify */ }
  }
  return {
    list() { const g = gov(); try { return g ? (g.activeOverrides() || []).map(norm) : []; } catch { return []; } },
    all: () => false,                                                  // 'override all' stays paused (§18.5)
    available() {
      if (isAgent()) return { ok: false, reason: OVERRIDE_TEXT.agent };
      return gov() ? { ok: true } : { ok: false, reason: 'Open audio first: overrides belong to the audio session.' };
    },
    grant(rule, params) {
      const g = gov(); if (!g) throw Object.assign(new Error('no audio session'), { code: 'override-unavailable' });
      g.grantOverride(rule, params && params.kind === 'raise-to' ? { value: params.value } : {});   // the engine refuses or grants
      emit({ type: 'override-granted', rule });
    },
    grantAll() { throw Object.assign(new Error('override all is not available yet'), { code: 'override-unavailable' }); },
    end(rule) { const g = gov(); if (g) g.endOverride(rule); emit({ type: 'override-ended', rule }); },
    endAll(why = 'user') { const g = gov(); if (g) g.endAll(); emit({ type: 'override-ended', rule: '*', why }); },
    on(cb) { subs.add(cb); return () => subs.delete(cb); },
    destroy() { offs.forEach((f) => { try { f(); } catch { /* gone */ } }); subs.clear(); },
  };
}
