// Engine RPC handlers, shared by the module worker (worker.js) and the inline client (Node, tests). Pure: no Worker,
// DOM or WebAudio. Protocol (architecture §3.4): { id, op, args } → { id, ok, result | error }, plus { id, progress }.

import { analyse as analyseHadamard, AnalysisError } from './analysis.js';
import { analyseCont } from './cont/take.js';
import { contPrepareWork } from './cont/prepare.js';
// §3.3a: the plan's method picks the analysis (absent ⇒ 'hadamard'); both return the same internal result shape
const analyse = (rec, plan, opts) => (plan?.method === 'cont' ? analyseCont(rec, plan, opts) : analyseHadamard(rec, plan, opts));
import { toMeasurement } from './result.js';
import { summaryParts } from './measurement-summary.js';
import { CaptureAssembler } from './io/capture-assembler.js';
import { InterimAnalyser, stimulusSpectrum, programSpectrum } from './interim.js';
import { pinkProgram } from './io/adapter.js';
import { runLadderDsp, warmLadderDsp, ladderPinkUnits, ladderShapeChecks, fftPlans } from './ladder-dsp.js';

/** Collect the ArrayBuffers of all typed arrays in a value (for postMessage transfer lists), deduplicated. */
export function transferablesOf(value, out = new Set()) {
  if (value && typeof value === 'object') {
    if (ArrayBuffer.isView(value)) { out.add(value.buffer); return out; }
    if (value instanceof ArrayBuffer) { out.add(value); return out; }
    for (const v of Array.isArray(value) ? value : Object.values(value)) transferablesOf(v, out);
  }
  return out;
}

export function errorToWire(e) {
  return { name: e?.name ?? 'Error', code: e?.code ?? 'internal', message: String(e?.message ?? e) };
}

export function wireToError(w) {
  const e = new Error(w.message);
  e.name = w.name; e.code = w.code;
  return e;
}

/** Engine core: one instance per worker (or per inline client). */
export function createEngineCore() {
  const cancels = new Map();      // id → { aborted }
  const captures = new Map();     // id → { asm, port, resolve, reject }

  const ops = {
    /** BUG-095: a batch of the ladder's DSP tasks (ladder-dsp.js runLadderDsp) off the main thread. */
    ladderDsp(_id, args) { return runLadderDsp(args); },
    /** BUG-095: build the ladder's FFT plans before its first check (here, in the thread that runs them). */
    warm(_id, { fs }) { return warmLadderDsp(fs); },
    /** BUG-095: the ladder's periodic pink units (pure, deterministic), so the main thread doesn't build them during a ramp. */
    pinkUnits(_id, { params }) { return ladderPinkUnits(params); },
    /** BUG-095: the governor's E-12a shape check of the ladder's pink units, run here (ladder-dsp.js ladderShapeChecks). */
    shapeChecks(_id, { params }) { return ladderShapeChecks(params); },
    /** BUG-095 (the Continuous start click at ×4): the continuous sequence and its shape verdicts, built here (cont/prepare.js). */
    contPrepare(_id, args) { return contPrepareWork(args); },
    /** BUG-095: FFT plan tables built here and handed to the main thread (fft.js primeFftPlan), so it builds none at the ladder start. */
    fftPlans(_id, { sizes }) { return fftPlans(sizes); },
    /** BUG-095 (worker-live, 974c842: ≈ 50 ms unthrottled at the measurement start): the interim display's stimulus spectrum. */
    stimulusSpectrum(_id, { plan }) { return stimulusSpectrum(plan); },
    /**
     * BUG-095 (worker-live, ×4: the dock's pink-line shape, a 245 ms main-thread task): the 1/3-octave spectrum of a pink
     * program, exactly programSpectrum(pinkProgram(…)), computed here. Display only: the program is built only to measure
     * it, never played. → { [out]: { fHz, dbfs } } (fresh arrays; transferring them detaches no cache).
     */
    pinkSpectrum(_id, { out, levelDbfsRms, stimulusHpHz = null, durationS = 2, sampleRate = 48000 }) {
      return programSpectrum(pinkProgram({ out, levelDbfsRms, durationS, stimulusHpHz, sampleRate }));
    },
    /** args: { recording: Float32Array, plan, meta } → Measurement without ids (status 'ok' | 'invalid'). */
    async analyse(id, { recording, plan, meta = {}, testHooks }, progress) {
      const signal = { aborted: false };
      cancels.set(id, signal);
      try {
        let res = null, err = null;
        try { res = analyse(recording, plan, { signal, testHooks, onProgress: progress }); }
        catch (e) { if (e instanceof AnalysisError && e.code !== 'aborted') err = e; else throw e; }
        const m = toMeasurement({ result: res, error: err, plan, recording, meta });
        // worker-live (×4): the summary's IR-derived parts are computed here, off the main thread, and sent just before the
        // result (telemetry only: a failure here never touches the Measurement)
        try { progress?.({ type: 'measurement-summary-parts', parts: summaryParts(m) }); } catch { /* telemetry only */ }
        return m;
      } finally { cancels.delete(id); }
    },

    /**
     * args: { startFrame, nFrames, port, interimPlan?, excise? } — assembles worklet chunks from `port` ({ frame, data }) until complete.
     * Rejects with code 'capture-gap' on any gap/overlap (E-17), 'capture-late' if its start had passed (D1). Resolves { samples, frameGaps, peakDbfs }.
     */
    capture(id, { startFrame, nFrames, port, interimPlan, excise = null, tolerateRerun = false }, progress) {
      return new Promise((resolve, reject) => {
        const asm = new CaptureAssembler(startFrame, nFrames, { excise, tolerateRerun });   // E-70: the measurement preamble is cut out; BUG-115: ladder windows only
        // D-040: interim pass on the frames captured so far (read-only; chunks queue on the port meanwhile)
        const interim = interimPlan ? new InterimAnalyser(interimPlan) : null;
        const finish = (fn, v) => { port.onmessage = null; try { port.close?.(); } catch { /* ignore */ } captures.delete(id); fn(v); };
        captures.set(id, { cancel: () => finish(reject, Object.assign(new Error('capture cancelled'), { code: 'aborted' })) });
        port.onmessage = ({ data }) => {
          try {
            if (data?.type === 'chunk') {
              asm.push(data.frame, data.data);
              if (interim && !asm.done) {
                let evs = [];
                try { evs = interim.update(asm.samples, asm.filled); } catch (e) { evs = []; }   // interim never breaks capture
                for (const ev of evs) progress({ ...ev, type: 'interimUpdate' });
              }
            }
            else if (data?.type === 'gap') throw (data.reason === 'registered-late'
              ? Object.assign(new Error(`capture started late: the recording start had passed (${data.lateFrames ?? '?'} frames) when the audio thread got it; the start was too close to now`), { code: 'capture-late' })
              : Object.assign(new Error(`capture gap at frame ${data.frame} (${data.reason ?? 'missing input'})`), { code: 'capture-gap' }));
            if (asm.done) {
              const r = asm.result();
              finish(resolve, { ...r, peakDbfs: 20 * Math.log10(Math.max(asm.peak, 1e-12)), rerunFrames: asm.rerunFrames });
            }
          } catch (e) { finish(reject, e); }
        };
        port.start?.();
      });
    },

    cancel(_id, { target }) {
      const c = cancels.get(target); if (c) c.aborted = true;
      const k = captures.get(target); if (k) k.cancel();
      return true;
    },
  };

  /** Dispatch one request. send(msg, transfer) posts replies. */
  async function handle({ id, op, args }, send) {
    const fn = ops[op];
    if (!fn) { send({ id, ok: false, error: { code: 'unknown-op', message: `unknown op ${op}` } }); return; }
    try {
      const result = await fn(id, args ?? {}, (p) => send({ id, progress: p }, [...transferablesOf(p)]));
      send({ id, ok: true, result }, [...transferablesOf(result)]);
    } catch (e) {
      send({ id, ok: false, error: errorToWire(e) });
    }
  }
  return { handle, ops };
}
