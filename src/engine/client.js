// Engine client (architecture §3.4): worker mode (browser module worker) or inline mode (Node, tests). Nothing here
// touches Worker at module load; the worker is created inside createEngineClient({ mode: 'worker' }).

import { createEngineCore, wireToError } from './rpc-core.js';

/**
 * @returns {{ mode, analyse(recording, plan, opts?) → Promise<Measurement>, capture(startFrame, nFrames, port) → Promise,
 *             cancel(id), terminate() }}
 * opts: { meta, onProgress, signal: AbortSignal, testHooks }. The recording is copied before transfer, so the
 * caller's array stays usable.
 */
export function createEngineClient({ mode = 'worker' } = {}) {
  let nextId = 1;
  const pending = new Map();
  let post;

  const onReply = (msg) => {
    const p = pending.get(msg.id);
    if (!p) return;
    if (msg.progress !== undefined) { p.onProgress?.(msg.progress); return; }
    pending.delete(msg.id);
    if (msg.ok) p.resolve(msg.result); else p.reject(wireToError(msg.error));
  };

  let worker = null;
  if (mode === 'worker') {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module', name: 'einmessen-engine' });
    worker.onmessage = ({ data }) => onReply(data);
    worker.onerror = (e) => { for (const [, p] of pending) p.reject(Object.assign(new Error(`engine worker error: ${e.message}`), { code: 'worker-error' })); pending.clear(); };
    post = (msg, transfer) => worker.postMessage(msg, transfer);
  } else if (mode === 'inline') {
    const core = createEngineCore();
    post = (msg) => { queueMicrotask(() => core.handle(msg, (reply) => onReply(reply))); };
  } else throw new Error(`createEngineClient: unknown mode ${mode}`);

  function call(op, args, transfer = [], { onProgress, signal } = {}) {
    const id = nextId++;
    const promise = new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject, onProgress });
      if (signal) {
        if (signal.aborted) { pending.delete(id); reject(Object.assign(new Error('aborted'), { code: 'aborted' })); return; }
        signal.addEventListener('abort', () => post({ id: nextId++, op: 'cancel', args: { target: id } }, []), { once: true });
      }
      post({ id, op, args }, transfer);
    });
    return { id, promise };
  }

  return {
    mode,
    analyse(recording, plan, opts = {}) {
      const copy = Float32Array.from(recording);
      return call('analyse', { recording: copy, plan, meta: opts.meta, testHooks: opts.testHooks }, [copy.buffer], opts).promise;
    },
    /** Start assembling capture chunks arriving on `port` (MessagePort from the capture worklet). */
    capture(startFrame, nFrames, port, opts = {}) {
      return call('capture', { startFrame, nFrames, port, interimPlan: opts.interimPlan ?? null, excise: opts.excise ?? null, tolerateRerun: opts.tolerateRerun === true }, mode === 'worker' ? [port] : [], opts).promise;
    },
    /**
     * BUG-121 (2a): a band-presence correlation in the engine worker (see rpc-core presence). y and x are TRANSFERRED
     * (no copy on the main thread): pass arrays the caller no longer needs.
     */
    presence(y, a, x, fs, bands, opts = {}) {
      return call('presence', { y, a, x, fs, bands, ...(opts.maxLagS ? { maxLagS: opts.maxLagS } : {}) }, mode === 'worker' ? [y.buffer, x.buffer] : [], opts).promise;
    },
    /** BUG-095: the ladder's DSP batch in the engine worker; args.x and every args.refs[i].ref are TRANSFERRED. */
    ladderDsp(args, opts = {}) {
      return call('ladderDsp', args, mode === 'worker' ? [args.x.buffer, ...(args.refs ?? []).map((r) => r.ref.buffer)] : [], opts).promise;
    },
    /** BUG-095: pre-warm the ladder's FFT plans in the engine worker. */
    warm(fs, opts = {}) { return call('warm', { fs }, [], opts).promise; },
    terminate() {
      worker?.terminate();
      for (const [, p] of pending) p.reject(Object.assign(new Error('engine terminated'), { code: 'aborted' }));
      pending.clear();
    },
  };
}
