// Live pipeline client (architecture §13.1/§13.2): createLive({ mode }) → { subscribe, reset, setMicCal, captureAmbient,
// attach, close }. Worker mode (browser) runs the analysis in src/engine/live/worker.js; inline mode (Node/tests) in-process.
// attach(adapter) follows the adapter: mic stream on 'open' (adapter.livePort()), programme stream on 'programme-open'
// (adapter.programmePort(), §13.2 analysis only), both stop on close. Nothing here touches Worker at module load.

import { LiveCore, LIVE_LAYERS, PROGRAMME_LAYERS, ambientAgeFromSearch } from './live.js';
import { audioMode } from '../io/audio-mode.js';

// QE sim-only test lever, read once from the page URL (ignored unless audio=sim)
const AMBIENT_AGE_MS = ambientAgeFromSearch(globalThis.location?.search ?? '', audioMode());
import { ProgrammeCore } from './programme.js';
import { tEvent } from '../telemetry-bus.js';

const inputOf = (adapter) => ({ label: adapter.openInfo?.inputLabel ?? null, channel: adapter.openInfo?.micChannel ?? 0 });

export function createLive({ mode = 'worker' } = {}) {
  let nextId = 1;
  const cbs = new Map(), opts = new Map(), oneShots = new Map();
  let worker = null, core = null, prog = null, micCal = null, offState = null, fs = null, progInfo = null;
  let input = null;                                                    // E-80: { label, channel } of the attached mic (SPL verification binding)

  const deliver = (id, ev) => cbs.get(id)?.(ev);
  if (mode === 'worker') {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module', name: 'einmessen-live' });
    worker.onmessage = ({ data }) => {
      if (data.reply !== undefined) { const r = oneShots.get(data.reply); oneShots.delete(data.reply); r?.(data); return; }
      if (data.backlog) { try { tEvent('live-backlog-dropped', data.backlog); } catch { /* telemetry off */ } return; }   // display only (team-lead)
      if (data.event) deliver(data.id, data.event);
    };
  } else if (mode !== 'inline') throw new Error(`createLive: unknown mode ${mode}`);

  const isProg = (o) => PROGRAMME_LAYERS.includes(o.layer);
  function start(port, rate) {
    fs = rate;
    if (worker) { worker.postMessage({ op: 'start', fs: rate, port, ambientAgeOffsetMs: AMBIENT_AGE_MS }, [port]); if (micCal) worker.postMessage({ op: 'setMicCal', micCal, input }); return; }
    core = new LiveCore({ fs: rate, emit: deliver, ambientAgeOffsetMs: AMBIENT_AGE_MS });
    for (const [id, o] of opts) if (!isProg(o)) core.subscribe(id, o);
    core.setMicCal(micCal, input);
    core.link(prog);
    port.onmessage = ({ data }) => { if (data?.type === 'chunk') core.push(data.frame, data.data); };
    port.start?.();
    core.port = port;
  }
  function stop() {
    if (worker) worker.postMessage({ op: 'stop' });
    else if (core) { core.port?.close?.(); core = null; }
  }
  function startProgramme(port, info) {
    progInfo = info;
    if (worker) { worker.postMessage({ op: 'startProgramme', fs: info.sampleRate, channels: info.channels.length, ownOutput: info.ownOutput, sharedWithMic: !!info.sharedWithMic, port }, [port]); return; }
    prog = new ProgrammeCore({ fs: info.sampleRate, channels: info.channels.length, ownOutput: info.ownOutput, sharedWithMic: !!info.sharedWithMic, emit: deliver });
    for (const [id, o] of opts) if (isProg(o)) prog.subscribe(id, o);
    core?.link(prog);
    port.onmessage = ({ data }) => { if (data?.type === 'chunk') prog.push(data.frame, data.channels ?? [data.data]); };
    port.start?.();
    prog.port = port;
  }
  function stopProgramme() {
    progInfo = null;
    if (worker) worker.postMessage({ op: 'stopProgramme' });
    else if (prog) { prog.port?.close?.(); prog = null; core?.link(null); }
  }

  return {
    mode,
    /**
     * subscribe({ layer: 'rta'|'slm', … } | { layer: 'programme-rta', channel: 0|1|'sum', bands, weighting, averaging, peakHold }
     *          | { layer: 'programme-slm', timeWeighting } | { layer: 'programme-diff', tauS, ambient }
     *          | { layer: 'tf', reference: 'stimulus', stimulus, averaging, smoothing, etc, delayMs }
     *          | { layer: 'tf', reference: 'programme-input', tapPoint, averagingTauS, smoothing, compare } (US-024, plays nothing), cb) → unsubscribe
     * Programme layers emit only while a programme input is open (they resume when it is reopened).
     * The returned unsubscribe function has .update(opts).
     */
    subscribe(o, cb) {
      if (!LIVE_LAYERS.includes(o?.layer)) throw Object.assign(new Error(`unknown layer ${o?.layer}`), { code: 'layer-unknown' });
      const id = nextId++;
      cbs.set(id, cb); opts.set(id, { ...o });
      if (worker) worker.postMessage({ op: 'subscribe', id, opts: { ...o } });
      else if (isProg(o)) prog?.subscribe(id, o);
      else core?.subscribe(id, o);
      const off = () => { cbs.delete(id); opts.delete(id); if (worker) worker.postMessage({ op: 'unsubscribe', id }); else { core?.unsubscribe(id); prog?.unsubscribe(id); } };
      // update(o): change a running subscription without resetting it (tf: endFrame/seams, frozen delayMs, smoothing; diff: ambient)
      off.update = (u) => { if (!opts.has(id)) return; opts.set(id, { ...opts.get(id), ...u }); if (worker) worker.postMessage({ op: 'update', id, opts: { ...u } }); else core?.update(id, u); };
      // tf: user "Reset averaging" (AE E-51 v1.24) — H̄/P/N_eff restart, the drift model stays
      off.resetAveraging = () => { if (!opts.has(id)) return; if (worker) worker.postMessage({ op: 'resetAveraging', id }); else core?.resetAveraging(id); };
      return off;
    },
    reset(layer) { if (worker) worker.postMessage({ op: 'reset', layer }); else { core?.reset(layer); if (!layer || PROGRAMME_LAYERS.includes(layer)) prog?.reset(); } },
    /**
     * Mic cal: the RTA applies its curve per bin; the SLM gets the E-80 SPL offset (cal.js splCalibration: provisional from
     * the Sens Factor, or micCal.splVerified when it matches this cal AND the attached input). Display only.
     */
    setMicCal(m) { micCal = m ?? null; if (worker) worker.postMessage({ op: 'setMicCal', micCal, input }); else core?.setMicCal(micCal, input); },
    /** Room noise for programme-diff rule (b): AmbientCapture after `seconds` of mic stream (store it in the session). */
    /** opts.signal (AbortSignal): Esc/STOP → resolves promptly with { cancelled: true }; the held ambient stays as it was. */
    captureAmbient(seconds = 10, { signal } = {}) {
      if (signal?.aborted) return Promise.resolve(Object.freeze({ cancelled: true }));
      if (worker) {
        const id = nextId++;
        return new Promise((r) => {
          let done = false;
          const finish = (v) => { if (!done) { done = true; oneShots.delete(id); r(v); } };
          oneShots.set(id, (d) => finish(d.result));
          signal?.addEventListener?.('abort', () => { worker.postMessage({ op: 'cancelAmbient' }); finish(Object.freeze({ cancelled: true })); }, { once: true });
          worker.postMessage({ op: 'captureAmbient', reply: id, seconds });
        });
      }
      if (!core) return Promise.reject(Object.assign(new Error('no mic stream'), { code: 'not-open' }));
      return core.captureAmbient(seconds, { signal });
    },
    /** Follow an adapter: mic on open, programme on programme-open; stop on close. Returns detach(). */
    attach(adapter) {
      offState?.();
      const onState = (st) => {
        if (st === 'open') { input = inputOf(adapter); start(adapter.livePort(), adapter.openInfo.sampleRate); }
        else if (st === 'closed') { stopProgramme(); stop(); }
        else if (st === 'programme-open') startProgramme(adapter.programmePort(), adapter.programmeInfo);
        else if (st === 'programme-closed') stopProgramme();
      };
      offState = adapter.on('state', onState);
      if (adapter.openInfo) { input = inputOf(adapter); start(adapter.livePort(), adapter.openInfo.sampleRate); }
      if (adapter.programmeInfo) startProgramme(adapter.programmePort(), adapter.programmeInfo);
      return () => { offState?.(); offState = null; stopProgramme(); stop(); };
    },
    close() { offState?.(); stopProgramme(); stop(); worker?.terminate(); cbs.clear(); },
    get sampleRate() { return fs; },
    get programme() { return progInfo ? structuredClone(progInfo) : null; },
  };
}
