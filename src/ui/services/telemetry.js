// D-059 (AD §64 TL-1…TL-5): batched, one-way POST of the engine's read-only telemetry to the page's own test server.
// - TL-2: one fixed relative target ('/telemetry'), only when the page itself is served from localhost / 127.0.0.1 over
//   http; no other fetch target, redirects refused, no credentials.
// - TL-1/TL-5: one-way. Nothing here is ever read back; every exception is swallowed; with or without the endpoint the
//   app behaves the same. A failed probe or POST (any non-2xx, network error, 413, 507) turns it off for good: no retries.
// - Off unless the probe (an empty batch) answers 2xx: only tests/serve.py has the endpoint (D-059).
// Never imported by engine code; nothing reads its state for any decision (moved from the parked draft, 2026-12-24).

export const TELEMETRY_PATH = '/telemetry';
export const TELEMETRY_BATCH_MS = 1000;
export const TELEMETRY_MAX_RECORDS = 2000;        // serve.py: ≤ 2000 per POST
export const TELEMETRY_MAX_BYTES = 240 * 1024;    // serve.py: ≤ 256 KiB per POST (margin for the envelope)
export const TELEMETRY_MAX_QUEUE = 2000;          // while a POST is in flight; oldest dropped beyond this

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

/** true only for a page served over http from localhost / 127.0.0.1 (TL-2). */
export function telemetryOriginOk(loc) {
  try { return !!loc && loc.protocol === 'http:' && LOCAL_HOSTS.has(loc.hostname); } catch { return false; }
}

/**
 * deps: { location, fetch, page: () => ({ appVersion, sessionId }), setTimeout, clearTimeout, now }
 * Returns { push(record), close(), state() } — state() is for tests only ('off' | 'probing' | 'on').
 */
export function createTelemetryPoster(deps = {}) {
  const { location, fetch: fetchFn, page = () => ({}), setTimeout: setT = setTimeout, clearTimeout: clearT = clearTimeout, now = () => Date.now() } = deps;
  let state = 'off', queue = [], timer = null, inflight = false;
  const off = () => { state = 'off'; queue = []; if (timer !== null) { try { clearT(timer); } catch { /* ignore */ } timer = null; } };
  const pageInfo = () => {
    try { const p = page() || {}; return { appVersion: typeof p.appVersion === 'string' ? p.appVersion : null, sessionId: typeof p.sessionId === 'string' ? p.sessionId : null,
                                         ...(p.audioMode === 'loopback' ? { audioMode: 'loopback' } : {}) }; }   // QE loopback runs never mix with live
    catch { return { appVersion: null, sessionId: null }; }
  };
  const post = (records) => {
    let body;
    try { body = JSON.stringify({ v: 1, page: pageInfo(), sentAt: now(), records }); } catch { return Promise.resolve(false); }
    try {
      return Promise.resolve(fetchFn(TELEMETRY_PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
        credentials: 'omit', cache: 'no-store', redirect: 'error', mode: 'same-origin' }))
        .then((r) => !!r && r.ok === true, () => false);
    } catch { return Promise.resolve(false); }
  };
  // split the queue into POST-sized chunks (count and bytes); a single record above the byte limit is dropped
  const take = () => {
    const out = []; let bytes = 0;
    while (queue.length && out.length < TELEMETRY_MAX_RECORDS) {
      let n; try { n = JSON.stringify(queue[0]).length + 1; } catch { queue.shift(); continue; }
      if (n > TELEMETRY_MAX_BYTES) { queue.shift(); continue; }
      if (bytes + n > TELEMETRY_MAX_BYTES) break;
      bytes += n; out.push(queue.shift());
    }
    return out;
  };
  const flush = () => {
    timer = null;
    if (state !== 'on' || inflight) return;
    const batch = take();
    if (!batch.length) return;
    inflight = true;
    post(batch).then((ok) => {
      inflight = false;
      if (!ok) { off(); return; }
      if (state === 'on' && queue.length && timer === null) timer = setT(flush, TELEMETRY_BATCH_MS);
    });
  };
  const api = {
    push(rec) {
      try {
        if (state === 'off' || !rec || typeof rec !== 'object') return;
        queue.push(rec);
        if (queue.length > TELEMETRY_MAX_QUEUE) queue.splice(0, queue.length - TELEMETRY_MAX_QUEUE);
        if (state === 'on' && timer === null && !inflight) timer = setT(flush, TELEMETRY_BATCH_MS);
      } catch { /* never affects the caller */ }
    },
    close() { off(); },
    state: () => state,
  };
  try {
    if (!telemetryOriginOk(location) || typeof fetchFn !== 'function') return api;
    state = 'probing';
    post([]).then((ok) => {
      if (state !== 'probing') return;
      if (!ok) { off(); return; }
      state = 'on';
      if (queue.length && timer === null) timer = setT(flush, TELEMETRY_BATCH_MS);
    });
  } catch { off(); }
  return api;
}

/**
 * Page-level wiring (one per page): the engine's createTelemetry() follows the open adapter; its records go to the poster
 * untouched. attach(live) re-creates the engine source with the dock's live client (LAS/LAF/LCpeak), attach(null)
 * without it. UI stops (the STOP button, Esc, backstop, …) are added as { v:1, t, ui:{ stop, had } }. Observer only:
 * every call is wrapped, nothing here returns anything the app uses.
 */
export function createTelemetryService({ audio, poster }) {
  let tel = null, off = null, attachedFor = null;
  const closeTel = () => { try { if (off) off(); } catch { /* gone */ } try { if (tel) tel.close(); } catch { /* gone */ } tel = null; off = null; };
  const api = {
    attach(live = null) {
      try {
        if (poster.state() === 'off') { closeTel(); return; }
        const a = audio.adapter, eng = a && a.engine;
        if (!a || !a.raw || !eng || typeof eng.createTelemetry !== 'function') { closeTel(); return; }
        if (tel && attachedFor && attachedFor.raw === a.raw && attachedFor.live === live) return;
        closeTel();
        tel = eng.createTelemetry({ adapter: a.raw, live });
        attachedFor = { raw: a.raw, live };
        off = tel.subscribe((rec) => { if (poster.state() === 'off') { closeTel(); return; } poster.push(rec); });   // endpoint gone → stop sampling too
      } catch { closeTel(); }
    },
    close() { closeTel(); try { poster.close(); } catch { /* ignore */ } },
  };
  try { audio.onStop((reason, had) => { try { poster.push({ v: 1, t: Date.now(), ui: { stop: String(reason), had: !!had } }); } catch { /* observer */ } }); }
  catch { /* older audio service */ }
  return api;
}
