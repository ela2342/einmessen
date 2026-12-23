// Live pipeline client (architecture §13.1): createLive({ mode }) → { subscribe, reset, setMicCal, attach, detach, close }.
// Worker mode (browser) runs the analysis in src/engine/live/worker.js; inline mode (Node/tests) in-process.
// attach(adapter) follows the adapter's open/close: on 'open' it asks the adapter for a live capture port
// (adapter.livePort()) and starts the analysis; on 'closed' it stops. Nothing here touches Worker at module load.

import { LiveCore, LIVE_LAYERS } from './live.js';

export function createLive({ mode = 'worker' } = {}) {
  let nextId = 1;
  const cbs = new Map(), opts = new Map();
  let worker = null, core = null, micCal = null, offState = null, fs = null;

  const deliver = (id, ev) => cbs.get(id)?.(ev);
  if (mode === 'worker') {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module', name: 'einmessen-live' });
    worker.onmessage = ({ data }) => { if (data.event) deliver(data.id, data.event); };
  } else if (mode !== 'inline') throw new Error(`createLive: unknown mode ${mode}`);

  function start(port, rate) {
    fs = rate;
    if (worker) { worker.postMessage({ op: 'start', fs: rate, port }, [port]); if (micCal) worker.postMessage({ op: 'setMicCal', micCal }); return; }
    core = new LiveCore({ fs: rate, emit: deliver });
    for (const [id, o] of opts) core.subscribe(id, o);
    core.setMicCal(micCal);
    port.onmessage = ({ data }) => { if (data?.type === 'chunk') core.push(data.frame, data.data); };
    port.start?.();
    core.port = port;
  }
  function stop() {
    if (worker) worker.postMessage({ op: 'stop' });
    else if (core) { core.port?.close?.(); core = null; }
  }

  return {
    mode,
    /**
     * subscribe({ layer: 'rta'|'slm'|'programme-rta', bands, weighting, timeWeighting, averaging, peakHold }, cb) → unsubscribe
     * subscribe({ layer: 'tf', reference: 'stimulus', stimulus (from liveTf session.reference), averaging, smoothing, etc, delayMs }, cb)
     * The returned unsubscribe function has .update(opts).
     */
    subscribe(o, cb) {
      if (!LIVE_LAYERS.includes(o?.layer)) throw Object.assign(new Error(`unknown layer ${o?.layer}`), { code: 'layer-unknown' });
      if (o.layer === 'programme-rta') throw Object.assign(new Error('programme input not available yet (§13.2)'), { code: 'layer-unavailable' });
      const id = nextId++;
      cbs.set(id, cb); opts.set(id, { ...o });
      if (worker) worker.postMessage({ op: 'subscribe', id, opts: { ...o } }); else core?.subscribe(id, o);
      const off = () => { cbs.delete(id); opts.delete(id); if (worker) worker.postMessage({ op: 'unsubscribe', id }); else core?.unsubscribe(id); };
      // update(o): change a running subscription without resetting it (tf: endFrame/seams, frozen delayMs, smoothing)
      off.update = (u) => { if (!opts.has(id)) return; opts.set(id, { ...opts.get(id), ...u }); if (worker) worker.postMessage({ op: 'update', id, opts: { ...u } }); else core?.update(id, u); };
      return off;
    },
    reset(layer) { if (worker) worker.postMessage({ op: 'reset', layer }); else core?.reset(layer); },
    /** Mic cal for SPL (splOffsetDb stays null until OI-1). RTA data stays raw (calibrated: false). */
    setMicCal(m) { micCal = m ?? null; if (worker) worker.postMessage({ op: 'setMicCal', micCal }); else core?.setMicCal(micCal); },
    /** Follow an adapter: start on open (adapter.livePort()), stop on close. Returns detach(). */
    attach(adapter) {
      offState?.();
      const onState = (st) => {
        if (st === 'open') start(adapter.livePort(), adapter.openInfo.sampleRate);
        else if (st === 'closed') stop();
      };
      offState = adapter.on('state', onState);
      if (adapter.openInfo) start(adapter.livePort(), adapter.openInfo.sampleRate);
      return () => { offState?.(); offState = null; stop(); };
    },
    close() { offState?.(); stop(); worker?.terminate(); cbs.clear(); },
    get sampleRate() { return fs; },
  };
}
