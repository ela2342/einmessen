// The WebAudio adapter's per-chunk scheduling and HOLD-1, as plain functions over a BaseAudioContext (QE request for the
// AD §52 T4-W offline check): the adapter calls exactly these, and an OfflineAudioContext can run the same code. No
// getUserMedia / setSinkId / AudioContext construction in here — only nodes on the context it is given.
import { holdFor, holdExpectDelayS } from './adapter.js';
import { GATE_PROCESSOR_NAME } from './gate-constants.js';

/** per rotated so that its sample 0 is per[phase] (the looped program's first played sample). */
function rotated(per, phase) {
  const L = per.length, r = new Float32Array(L);
  r.set(per.subarray(phase), 0); r.set(per.subarray(0, phase), L - phase);
  return r;
}

/** The gate worklet module (load with ctx.audioWorklet.addModule(GATE_WORKLET_URL)). */
export const GATE_WORKLET_URL = new URL('./gate-worklet.js', import.meta.url);

/** The output gate node, with the adapter's exact options (nOut discrete channels in, nOut out). */
export function createGateNode(ctx, nOut) {
  return new AudioWorkletNode(ctx, GATE_PROCESSOR_NAME, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [nOut],
                                                         channelCount: nOut, channelCountMode: 'explicit', channelInterpretation: 'discrete' });
}

/**
 * One chunk's nodes: src (its buffer: the program's outputs on their channels, the rest exactly 0) → e (the governor's
 * envelope stage, only if the program has an envelope) → g (its own fades). g is NOT connected (the caller connects it).
 */
export function createChunkNodes(ctx, program, nOut, fs = ctx.sampleRate) {
  // BUG-095 option 1: a looped program (the governor's periodic program with its preamble, program.loop) is ONE period on
  // loop, started at its phase — the played stream x[j] = per[(j + phase) mod L] without materialising preamble + buffer
  // AD (engine-loop): no fractional positions — the period is ROTATED by its phase here, and the source loops the WHOLE
  // buffer (loopStart = loopEnd = 0 → the buffer's integer length) from offset 0, so every played sample is exactly
  // per[(j + phase) mod L]; a seconds-valued offset or loopEnd (L/fs is not exact in binary) could make Chrome interpolate
  const n = program.periodLoop ? program.periodLoop.periodFrames : program.playFrames;
  const buf = new AudioBuffer({ length: n, numberOfChannels: nOut, sampleRate: fs });   // zero-initialised
  for (const [out, data] of program.buffers) buf.copyToChannel(program.periodLoop ? rotated(data, program.periodLoop.phase) : data, out);
  const disc = { channelCount: nOut, channelCountMode: 'explicit', channelInterpretation: 'discrete' };
  const src = new AudioBufferSourceNode(ctx, { buffer: buf, ...disc, ...(program.periodLoop ? { loop: true } : {}) });
  const g = new GainNode(ctx, { gain: 0, ...disc });
  let e = null;
  if (program.envelope) { e = new GainNode(ctx, { gain: 0, ...disc }); src.connect(e); e.connect(g); } else src.connect(g);
  return { src, e, g };
}

/**
 * The chunk's automation, exactly as the adapter schedules it: E-70 (RA-4) the envelope knots on e (setValueAtTime at
 * the first knot, exponentialRampToValueAtTime between knots), E-10 the fades on g, and src.start(t0) / src.stop(end +
 * 0.01) scheduled at once (ends even if JS hangs). → { t0, end, fadeOutStartS }.
 */
export function scheduleChunkAutomation({ src, e, g }, program, t0, fs) {
  if (program.envelope && e) {
    const k = program.envelope.knots, lin = (db) => Math.pow(10, db / 20);
    e.gain.setValueAtTime(lin(k[0][1]), t0);
    e.gain.setValueAtTime(lin(k[0][1]), t0 + k[0][0] / fs);
    for (let j = 1; j < k.length; j++) {
      if (k[j][1] === k[j - 1][1]) e.gain.setValueAtTime(lin(k[j][1]), t0 + k[j][0] / fs);
      else e.gain.exponentialRampToValueAtTime(lin(k[j][1]), t0 + k[j][0] / fs);
    }
  }
  const fd = program.fade, end = t0 + program.playFrames / fs, fadeOutStartS = t0 + fd.fadeOutStartFrame / fs;
  if (fd.fadeInEndFrame > 0) { g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(1, t0 + fd.fadeInEndFrame / fs); }
  else g.gain.setValueAtTime(1, t0);                                  // continuation: constant 1.0 from its first sample
  g.gain.setValueAtTime(1, fadeOutStartS);
  g.gain.linearRampToValueAtTime(0, end);
  src.start(t0);                                                      // (a looped program: its phase is in the rotated buffer)
  src.stop(end + 0.01);
  return { t0, end, fadeOutStartS };
}

/**
 * HOLD-1 on a chunk's nodes at audio time t: holdFor (only lower, not in the fades) → on e its remaining automation is
 * replaced by the constant (cancelAndHoldAtTime where available); without e on g, and then the original end fade-out
 * is re-scheduled in the same call (CC-1/CC-4). src.stop is never touched. → { holdDb, atFrame }.
 */
export function applyHold({ e, g }, program, chunkStartFrame, t, levelDbfs, { fs, fadeOutStartS, end }) {
  const f = Math.round(t * fs);
  const { holdDb } = holdFor(program, f - chunkStartFrame, levelDbfs), lin = Math.pow(10, holdDb / 20);
  if (e) {
    if (typeof e.gain.cancelAndHoldAtTime === 'function') e.gain.cancelAndHoldAtTime(t); else e.gain.cancelScheduledValues(t);
    e.gain.setValueAtTime(lin, t);
  } else {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(lin, t);
    g.gain.setValueAtTime(lin, fadeOutStartS);
    g.gain.linearRampToValueAtTime(0, end);
  }
  return { holdDb, atFrame: f };
}

/** The gate's 'hold' message: the peak limit from atS, the watchdog expectation from atS + D + 300 ms + 50 ms. */
export function holdMessage(atS, holdDb, chainDelayS) {
  return { type: 'hold', atS, db: holdDb, expectAtS: atS + holdExpectDelayS(chainDelayS) };
}
