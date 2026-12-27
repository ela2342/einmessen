// BUG-095 (worker-live, ×4 on 3679c03: the Continuous start click was a 264.5 ms main-thread task, the gate tripped
// 'gate-heartbeat-missed' and the take wasn't stored): the start's heavy, pure part — the one sequence and its HP copies
// (contSequence: an irfft of L per copy, the window-RMS pass, a cold FFT plan) and the governor's E-12a shape check of
// every played copy — runs in the engine worker BEFORE the click's synchronous part (startContinuous), as the ladder's
// pink units do (engine-prime). The governor still builds its own layouts and scans every played sample on this thread.
// Bounded: a worker that doesn't answer only costs the wait; then this thread builds the sequence itself, as before.
import { contSizes, contSequence, contPeriod, buildContPlan, primeContSequence, hasContSequence } from './stimulus.js';
import { primeContShapePassed } from '../io/adapter.js';
import { signalShapeIssues } from '../io/signal-shape.js';
import { tEvent } from '../telemetry-bus.js';

/** The wall-clock bound on the worker's answer (a busy worker: the fallback is today's main-thread build). */
export const CONT_PREPARE_BOUND_MS = 2000;

const bounded = (p, ms) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(Object.assign(new Error(`the engine worker didn't prepare the continuous sequence within ${(ms / 1000).toFixed(1)} s`), { code: 'cont-prepare-timeout' })), ms);
  Promise.resolve(p).then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});

/**
 * Engine worker side (rpc-core op 'contPrepare'): the sequence for { L, fs, hps } and the shape verdict of each output's
 * played period ({ hpHz, levelDbfsRms }: contPeriod, exactly what the governor checks). COPIES of the cached arrays: the
 * reply transfers its typed arrays, and the cached ones must stay intact here (the engine-prime lesson).
 * → { seq: { seed, rotation, scale, x, shaped: [[hpHz, Float64Array]] }, shapes: [{ hpHz, issues }] }.
 */
export function contPrepareWork({ L, fs, hps = [], checks = [] }) {
  const seq = contSequence({ L, fs, hps });
  return {
    seq: { seed: seq.seed, rotation: seq.rotation, scale: seq.scale, x: seq.x.slice(), shaped: [...seq.shaped].map(([h, y]) => [h, y.slice()]) },
    shapes: checks.map(({ hpHz = null, levelDbfsRms }) => ({ hpHz, issues: signalShapeIssues(contPeriod(seq, hpHz, levelDbfsRms), fs, [16, 21000], hpHz) })),
  };
}

/**
 * The continuous plan, prepared off the main thread: buildContPlan's arguments plus the engine client (createEngineClient).
 * Awaits the worker (bounded), primes this thread's sequence cache and the passed shape verdicts, then returns
 * buildContPlan({ channels, sampleRate, tPreS }) — the same plan as without it — in a NEW task after the prime (yieldTask). Without a client, or on any failure,
 * buildContPlan builds the sequence here (as before). Never refuses anything buildContPlan wouldn't.
 */
// BUG-095 (worker-live, ×4 on 5b618ce: the worker's reply resumed the click's async chain, so the prime and its spot check
// (dftBin 12.7 ms) ran in ONE task with startContinuous and the governor's check, 167 ms): after the prime, the rest runs in
// a new task. A MessageChannel message, not setTimeout (a hidden tab clamps timers to ≥ 1 s).
const nextTask = () => new Promise((resolve) => {
  if (typeof MessageChannel !== 'function') { setTimeout(resolve, 0); return; }
  const c = new MessageChannel();
  c.port1.onmessage = () => { c.port1.close(); c.port2.close(); resolve(); };
  c.port2.postMessage(0);
});

export async function prepareContinuous({ client = null, channels, sampleRate = 48000, tPreS, boundMs = CONT_PREPARE_BOUND_MS, yieldTask = nextTask }) {
  const t0 = globalThis.performance?.now?.() ?? Date.now();
  let primed = false, shapesPassed = 0, why = null;
  try {
    const { L } = contSizes(Array.isArray(channels) ? channels.length : 0, sampleRate);
    const params = { L, fs: sampleRate, hps: channels.map((c) => c.stimulusHpHz ?? null) };
    if (!client?.contPrepare) why = 'no client';
    else {
      const checks = channels.map((c) => ({ hpHz: c.stimulusHpHz ?? null, levelDbfsRms: c.levelDbfsRms }));
      const have = hasContSequence(params);
      const r = await bounded(client.contPrepare({ ...params, checks }), boundMs);
      primed = have || primeContSequence(params, r?.seq);
      if (primed) {
        // the verdicts count only for the sequence this thread now holds (the same seed and rotation)
        const seq = contSequence(params);
        if (r?.seq?.seed === seq.seed && r?.seq?.rotation === seq.rotation)
          for (const v of r.shapes ?? []) if (primeContShapePassed({ seed: seq.seed, rotation: seq.rotation, L, fs: sampleRate, hpHz: v.hpHz ?? null }, v.issues)) shapesPassed++;
      } else why = 'not primed';
    }
  } catch (e) { why = e?.code ?? e?.message ?? 'error'; }
  try { tEvent('cont-prepare', { primed, shapesPassed, why, ms: (globalThis.performance?.now?.() ?? Date.now()) - t0 }); } catch { /* telemetry off */ }
  await yieldTask();                                                   // the plan and the caller's start: a task of their own
  return buildContPlan({ channels, sampleRate, ...(tPreS !== undefined ? { tPreS } : {}) });
}
