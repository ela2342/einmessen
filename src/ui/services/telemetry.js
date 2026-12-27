// D-059 (AD §64 TL-1…TL-5): batched, one-way POST of the engine's read-only telemetry to the page's own test server.
// - TL-2: one fixed relative target ('/telemetry'), only when the page itself is served from localhost / 127.0.0.1 over
//   http; no other fetch target, redirects refused, no credentials.
// - TL-1/TL-5: one-way. Nothing here is ever read back; every exception is swallowed; with or without the endpoint the
//   app behaves the same. A failed probe (any non-2xx, network error) turns it off for good.
// - BUG-133 (ux-spec v1.209): once on, a POST that can pass later (5xx incl. 507, 429, network error) keeps its batch
//   and retries it after 2 s, doubling up to 60 s; any other refusal (400, 413, other 4xx) drops that batch and counts it
//   (AD). onStatus(failing) drives the status bar item only (display, never a decision).
// - Off unless the probe (an empty batch) answers 2xx: only tests/serve.py has the endpoint (D-059).
// Never imported by engine code; nothing reads its state for any decision (moved from the parked draft, 2026-12-24).

export const TELEMETRY_PATH = '/telemetry';
export const TELEMETRY_BATCH_MS = 1000;
export const TELEMETRY_MAX_RECORDS = 2000;        // serve.py: ≤ 2000 per POST
export const TELEMETRY_MAX_BYTES = 240 * 1024;    // serve.py: ≤ 256 KiB per POST (margin for the envelope)
export const TELEMETRY_MAX_QUEUE = 2000;          // while a POST is in flight or retrying; oldest dropped beyond this
export const TELEMETRY_RETRY_FIRST_MS = 2000;     // BUG-133: first retry after a failed POST …
export const TELEMETRY_RETRY_MAX_MS = 60000;      // … doubling up to a minute

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
const AUDIO_MODES = Object.freeze(['live', 'sim', 'loopback']);
/** The page's audio path for the telemetry envelope: 'loopback' | 'live' (WebAudio) | 'sim'; null when not known (mock, off, engine error). */
export function pageAudioMode(audio) {
  if (!audio) return null;
  if (audio.loopback) return 'loopback';
  return audio.adapterKind === 'webaudio' ? 'live' : audio.adapterKind === 'sim' ? 'sim' : null;
}
/** BUG-133 + AD: what can pass later (the server full or busy, rate-limited) is retried; any other refusal is not. */
const RETRYABLE = (status) => Number.isInteger(status) && (status >= 500 || status === 429);

/** true only for a page served over http from localhost / 127.0.0.1 (TL-2). */
export function telemetryOriginOk(loc) {
  try { return !!loc && loc.protocol === 'http:' && LOCAL_HOSTS.has(loc.hostname); } catch { return false; }
}

/**
 * deps: { location, fetch, page: () => ({ appVersion, sessionId, agent?, audioMode? }), setTimeout, clearTimeout, now, onStatus(failing) }
 * Returns { push(record), close(), state(), failing() } — state() is for tests only ('off' | 'probing' | 'on').
 */
export function createTelemetryPoster(deps = {}) {
  const { location, fetch: fetchFn, page = () => ({}), setTimeout: setT = setTimeout, clearTimeout: clearT = clearTimeout, now = () => Date.now(), onStatus = null } = deps;
  let state = 'off', queue = [], timer = null, inflight = false, retryMs = 0, dropped = 0;   // retryMs > 0: the last POST failed
  const status = (failing) => { if ((retryMs > 0) === failing) return; if (!failing) retryMs = 0; try { if (onStatus) onStatus(failing); } catch { /* display only */ } };
  const off = () => { state = 'off'; queue = []; status(false); if (timer !== null) { try { clearT(timer); } catch { /* ignore */ } timer = null; } };
  const pageInfo = () => {
    try { const p = page() || {}; return { appVersion: typeof p.appVersion === 'string' ? p.appVersion : null, sessionId: typeof p.sessionId === 'string' ? p.sessionId : null,
                                         ...(typeof p.agent === 'boolean' ? { agent: p.agent } : {}),                     // worker-live: boolean only
                                         ...(AUDIO_MODES.includes(p.audioMode) ? { audioMode: p.audioMode } : {}) }; }   // one of the three, else absent
    catch { return { appVersion: null, sessionId: null }; }
  };
  const post = (records) => {
    let body;
    try { body = JSON.stringify({ v: 1, page: pageInfo(), sentAt: now(), records }); } catch { return Promise.resolve('drop'); }
    try {
      return Promise.resolve(fetchFn(TELEMETRY_PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
        credentials: 'omit', cache: 'no-store', redirect: 'error', mode: 'same-origin' }))
        .then((r) => (!!r && r.ok === true ? 'ok' : r && RETRYABLE(r.status) ? 'retry' : 'drop'), () => 'retry');   // a network error may pass later
    } catch { return Promise.resolve('drop'); }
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
    post(batch).then((res) => {
      inflight = false;
      if (state !== 'on') return;
      // AD (set3 review): a batch the server rejects for its content (400, 413, other 4xx) fails the same way every time:
      // dropped and counted, never retried in front of every later record
      if (res === 'drop') { dropped += batch.length; if (queue.length && timer === null) timer = setT(flush, TELEMETRY_BATCH_MS); return; }
      if (res !== 'ok') {   // BUG-133: keep the batch (oldest first, the queue cap still applies) and retry later
        queue = batch.concat(queue);
        if (queue.length > TELEMETRY_MAX_QUEUE) queue.splice(0, queue.length - TELEMETRY_MAX_QUEUE);
        const wait = retryMs > 0 ? Math.min(TELEMETRY_RETRY_MAX_MS, retryMs * 2) : TELEMETRY_RETRY_FIRST_MS;
        status(true); retryMs = wait;
        if (timer === null) timer = setT(flush, wait);
        return;
      }
      status(false);
      if (queue.length && timer === null) timer = setT(flush, TELEMETRY_BATCH_MS);
    });
  };
  const api = {
    push(rec) {
      try {
        if (state === 'off' || !rec || typeof rec !== 'object') return;
        queue.push(rec);
        if (queue.length > TELEMETRY_MAX_QUEUE) queue.splice(0, queue.length - TELEMETRY_MAX_QUEUE);
        if (state === 'on' && timer === null && !inflight) timer = setT(flush, TELEMETRY_BATCH_MS);   // while retrying, the retry timer is pending
      } catch { /* never affects the caller */ }
    },
    close() { off(); },
    state: () => state,
    failing: () => retryMs > 0,
    dropped: () => dropped,   // records in batches the server refused for their content (tests, diagnostics)
  };
  try {
    if (!telemetryOriginOk(location) || typeof fetchFn !== 'function') return api;
    state = 'probing';
    post([]).then((res) => {
      if (state !== 'probing') return;
      if (res !== 'ok') { off(); return; }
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
 * BUG-099: the input as opened and the SPL state, { v:1, t, ui:{ input: inputRecord(…) } }, once when known and again
 * on every change (store: audio.openInfo; onSlm: the dock's live SLM feed with splStatus / splWarnings).
 */
const bool = (x) => (typeof x === 'boolean' ? x : null);
const fin = (x) => (Number.isFinite(x) ? x : null);
/** Flat and stable (BUG-099): every field always present, null when unknown. */
export function inputRecord(info, slm) {
  const st = (info && info.inputSettings) || {};
  return {
    open: !!info, label: info && typeof info.inputLabel === 'string' ? info.inputLabel : null, micChannel: fin(info?.micChannel),
    rawInputOk: bool(info?.rawInputOk), echoCancellation: bool(st.echoCancellation), noiseSuppression: bool(st.noiseSuppression),
    autoGainControl: bool(st.autoGainControl), channelCount: fin(st.channelCount), inputSampleRate: fin(st.sampleRate),
    splStatus: slm && typeof slm.splStatus === 'string' ? slm.splStatus : null,
    splWarnings: slm && Array.isArray(slm.splWarnings) ? slm.splWarnings.filter((w) => typeof w === 'string').slice(0, 16) : [],
  };
}

export function createTelemetryService({ audio, poster, store = null, onSlm = null }) {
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
  // BUG-099: input settings and SPL state, at the start and on any change (deduplicated; display data only)
  let info = null, slm = null, last = null;
  const note = () => {
    try {
      if (poster.state() === 'off') return;
      const rec = inputRecord(info, slm), key = JSON.stringify(rec);
      if (key === last) return;
      last = key; poster.push({ v: 1, t: Date.now(), ui: { input: rec } });
    } catch { /* observer */ }
  };
  try {
    if (store) {
      info = store.get().audio?.openInfo || null; note();
      store.subscribe((st) => { const i = st.audio?.openInfo || null; if (i !== info) { info = i; if (!i) slm = null; note(); } });
    }
    if (typeof onSlm === 'function') onSlm((x) => { slm = x && typeof x === 'object' ? { splStatus: x.splStatus, splWarnings: x.splWarnings } : null; note(); });
  } catch { /* observer */ }
  return api;
}
