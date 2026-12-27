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
    /** BUG-095: the ladder's DSP batch in the engine worker; args.x and every args.refs[i].ref are TRANSFERRED. */
    ladderDsp(args, opts = {}) {
      return call('ladderDsp', args, mode === 'worker' ? [args.x.buffer, ...(args.refs ?? []).map((r) => r.ref.buffer)] : [], opts).promise;
    },
    /** BUG-095: pre-warm the ladder's FFT plans in the engine worker. */
    warm(fs, opts = {}) { return call('warm', { fs }, [], opts).promise; },
    /** BUG-095: the ladder's periodic pink units, built in the engine worker. */
    pinkUnits(params, opts = {}) { return call('pinkUnits', { params }, [], opts).promise; },
    /** BUG-095: E-12a shape verdicts of the ladder's pink units, computed in the engine worker. */
    shapeChecks(params, opts = {}) { return call('shapeChecks', { params }, [], opts).promise; },
    /** BUG-095: the continuous sequence (copies) and its shape verdicts, built in the engine worker (cont/prepare.js prepareContinuous). */
    contPrepare(args, opts = {}) { return call('contPrepare', args, [], opts).promise; },
    /** BUG-095: FFT plan tables of the given sizes, built in the engine worker (copies; install with fft.js primeFftPlan). */
    fftPlans(sizes, opts = {}) { return call('fftPlans', { sizes }, [], opts).promise; },
    /** BUG-095: the plan's 1/3-octave stimulus spectrum (interim.js stimulusSpectrum), computed in the engine worker. */
    stimulusSpectrum(plan, opts = {}) { return call('stimulusSpectrum', { plan }, [], opts).promise; },
    /** BUG-095: programSpectrum(pinkProgram({ out, levelDbfsRms, stimulusHpHz, durationS, sampleRate })) in the engine worker (the dock's pink line). */
    pinkSpectrum(args, opts = {}) { return call('pinkSpectrum', { ...args }, [], opts).promise; },
    terminate() {
      worker?.terminate();
      for (const [, p] of pending) p.reject(Object.assign(new Error('engine terminated'), { code: 'aborted' }));
      pending.clear();
    },
  };
}
