// Simulated-room adapter (architecture §3.1): same interface as the WebAudio adapter, virtual clock faster than real
// time, output through a SimRoom. Pure JS (no DOM/WebAudio); works in Node and the browser. Capture chunks go to a
// MessagePort exactly like the capture worklet's, so the engine worker path is identical.

import { SafetyGovernor, programGainAt, envelopeGainAt, holdFor, holdExpectDelayS, continuationProgram, CONTINUED_KINDS, MAX_DURATION_S, LIVE_TF_MIN_S, levelNowOf, loopBuffer } from './adapter.js';
import { interpAt, kernelForRate } from '../dsp/resample.js';
import { fftConvolve, MicStream, LazyConv, burstGainAt, lazyLayoutBuffer, needFrames } from './sim-room.js';
import { resolveLadderWatch, ladderConfirmation, ladderStepInfo } from '../ladder.js';
import { micInputAllowed, programmeInputAllowed } from './safety-policy.js';
import { Watchdog, watchSpec } from './watchdog.js';
import { SafetyError } from './safety-error.js';
import { SimRoom, ROOMS } from './sim-room.js';
import { CAPTURE_CHUNK_FRAMES, GATE_FADE_MS, COHERENT_TRIP_REASONS } from './gate-constants.js';
import { assertAdapterAllowed } from './audio-mode.js';
import { playingEvent, notPlayingEvent } from './playing-event.js';

/** Continuous unit-RMS noise generator: white, or pink (Kellet's refined filter, normalised by a 1 s calibration run). */
function pinkGen(seed, color = 'pink') {
  let st = seed >>> 0 || 1;
  const rnd = () => { st ^= st << 13; st >>>= 0; st ^= st >> 17; st ^= st << 5; st >>>= 0; return st / 4294967296 * 2 - 1; };
  if (color === 'white') return () => rnd() * Math.sqrt(3);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  const raw = () => { const w = rnd(); b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856; b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980; const v = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926; return v; };
  let ss = 0; for (let i = 0; i < 48000; i++) { const v = raw(); ss += v * v; }
  const g = 1 / Math.sqrt(ss / 48000);
  return () => raw() * g;
}

/**
 * opts: { room: name | SimRoom config, governor, speed (virtual s per real s, default 50), outputLabel ('Sim output'),
 *         inputLabel, dropChunkAtS (capture-gap injection, S11b), captureLatencyS (D1: late worklet registration), maxOutChannels (16), sampleRate (48000),
 *         liveStream: 'real' (default: indicative mic at real-time rate on its own clock) | 'audio' (US-007: every frame,
 *           stamped on the adapter's audio clock, through the room IRs with global mic drift/insertions),
 *         liveDropAtS (live-stream gap injection, relative to livePort() creation),
 *         programme: { levelDbfs, color, seed } (§13.2 generated programme on any input's non-mic channels),
 *         inputChannels (2: channels every sim input delivers, like Chrome on macOS) }
 */
export function createSimAdapter(opts = {}) {
  assertAdapterAllowed('sim');                                         // ?audio=sim (or Node); refused on a live page
  const fs = opts.sampleRate ?? 48000;                                   // D-035: 44100 | 48000 | 96000
  const cfg = typeof opts.room === 'string' || opts.room === undefined ? ROOMS[opts.room ?? 'default'] : opts.room;
  if (!cfg) throw new Error(`unknown sim room ${opts.room}`);
  const room = new SimRoom(cfg, fs);
  const governor = opts.governor ?? new SafetyGovernor();
  // test hook (AD TG-4, load-independent): opts.taskProbe(ms) gets the CPU time of every sim task (process.cpuUsage),
  // so the "never blocks the main thread" test measures work, not wall-clock gaps under parallel load
  const timed = (fn) => (opts.taskProbe && globalThis.process?.cpuUsage)
    ? () => { const c0 = globalThis.process.cpuUsage(); try { fn(); } finally { const d = globalThis.process.cpuUsage(c0); opts.taskProbe((d.user + d.system) / 1000); } }
    : fn;
  const speed = opts.speed ?? 50;
  const listeners = { state: new Set(), error: new Set(), devicechange: new Set(), playing: new Set(), permissionchange: new Set(), held: new Set() };
  const emit = (ev, x) => { for (const cb of listeners[ev]) cb(x); };
  const devices = { inputs: [{ id: 'sim-in', label: opts.inputLabel ?? 'Sim mic' },
                             { id: 'sim-loop', label: opts.outputLabel ?? 'Sim output' },              // the output device as an input (loopback)
                             { id: 'sim-line', label: 'Sim line input' }],
                    outputs: [{ id: 'sim-out', label: opts.outputLabel ?? 'Sim output' }] };   // a neutral label (D-068: no device-name rule)
  let open = null, t0Real = 0, playback = null, outputTap = null, playInfo = null, playSeq = 0;
  let token = null;                                                    // WD-1 session token: new per open(), renewed on trip
  const history = [];                                                   // recent playbacks (a capture renders the ones it belongs to)
  const liveTimers = new Set();
  let prog = null;                                                     // §13.2 programme input (analysis only)
  const continuations = new WeakMap();                                 // CC-2: handle → { pb, used } (adapter-private)
  const activeCaptures = new Set();                                   // CL-1 (test hook)

  /**
   * E-14b in the sim: the same Watchdog as the gate, fed in virtual time with an estimate of the mic for this playback
   * (128-frame quanta; indicative — no room convolution). cfg.loudStep = { atS, db } raises the mic by db from atS after the playback start (tests).
   * A trip stops the playback (50 ms ramp), disarms the governor and emits 'error' { code: 'watchdog-tripped', reason }.
   */
  function startWatchdog(chain, spec) {
    // WD-4: ONE watchdog per chain — a continuation neither re-arms it nor resets its window; it keeps the expectation
    // E-70: the expectation follows the first chunk's gain envelope (spec from watchSpec, on the virtual audio clock)
    const wd = new Watchdog(fs), Q = 128;
    chain.wd = wd;                                                     // HOLD-1: the hold lowers its expectation
    wd.arm(chain.startFrame / fs);
    chain.wdFrame = chain.startFrame;
    if (spec.mode === 'const') wd.expect(spec.dbfs); else wd.expectEnvelope(spec);
    if (chain.ladderStep) wd.suspendRelative(true);                       // EE-1
    wd.setTightening(governor.micTighteningDb ?? 0);                      // E-93 MP-2: the session's (a)/(b) tightening
    if (Number.isFinite(governor.micRmsAbsLimitDbfs)) wd.setRmsAbsLimit(governor.micRmsAbsLimitDbfs);   // E-93 v1.111 BS-1
    // cheap mic estimate per quantum (no room convolution, so it never stalls the event loop like a full render would):
    // Σ_pb Σ_out buffer · channel gain · gain(pb) + room-noise power; loudStep multiplies it from atS on
    let q = 0;
    const noiseMs = cfg.noise ? Math.pow(10, cfg.noise.rmsDbfs / 10) : 0;
    const step = cfg.loudStep ? { at: chain.startFrame + Math.round(cfg.loudStep.atS * fs), g: Math.pow(10, cfg.loudStep.db / 20) } : null;
    const peakLimit = chain.pbs[0]?.checked?.expectedPeak ?? Math.pow(10, -3 / 20);   // E90-1: the gate's per-program output-peak limit
    const tripOut = (f, v) => {
      playInfo.tripFrame = f; playInfo.tripReason = 'output-peak';
      stopChain(chain, f); governor.disarm('gate-output-peak');
      const lim = chain.peakHold && f >= chain.peakHold.frame ? chain.peakHold.limit : peakLimit;
      const peakDbfs = 20 * Math.log10(v), allowedDbfs = 20 * Math.log10(lim);
      emit('error', { code: 'output-peak-tripped', peakDbfs, allowedDbfs, message: `output gate muted: the output reached ${peakDbfs.toFixed(1)} dBFS, allowed ${allowedDbfs.toFixed(1)} dBFS (wrong audio graph?)` });
    };
    const tick = () => {
      if (chain.stopped || chain.finished || !open) return;
      const upTo = Math.min(chain.endFrame, nowFrame()) - chain.startFrame;
      const deadline = (globalThis.performance?.now?.() ?? Date.now()) + 8;   // ≤ ~8 ms per task (main-thread budget); the rest next tick
      while ((q + 1) * Q <= upTo && (globalThis.performance?.now?.() ?? Date.now()) < deadline) {
        let ss = 0, pk = 0;
        for (const pb of chain.pbs) { const e = chain.startFrame + (q + 1) * Q - pb.startFrame; if (e > 0) for (const b of pb.program.buffers.values()) needFrames(b, e); }   // lazy layout buffers: this quantum
        for (let k = q * Q; k < (q + 1) * Q; k++) {
          const f = chain.startFrame + k;
          let v = 0;
          for (const pb of chain.pbs) {
            const i = f - pb.startFrame;
            if (i < 0 || i >= pb.durationFrames) continue;
            const go = pbGainAt(pb, i);
            const lim = chain.peakHold && f >= chain.peakHold.frame ? chain.peakHold.limit : peakLimit;   // HOLD-1: the limit follows the hold
            for (const b of pb.program.buffers.values()) { const o = b[i] * go; if (o > lim || -o > lim) { tripOut(f, Math.abs(o)); return; } }
            const g = pathGainAt(pb, i);
            for (const [out, b] of pb.program.buffers) v += b[i] * (cfg.channels?.[out]?.gain ?? (cfg.channels?.[out] ? 1 : 0)) * g;
          }
          v *= step && f >= step.at ? step.g : 1;
          ss += v * v; const a = Math.abs(v); if (a > pk) pk = a;
        }
        ss += noiseMs * Q * (cfg.noiseBursts ? burstGainAt(cfg, q * Q, fs) ** 2 : 1);   // QE burst hook (program-relative)
        if (cfg.mic) { const at = Math.pow(10, -(cfg.mic.attenuationDb ?? 0) / 10); ss = (ss + (Number.isFinite(cfg.mic.selfNoiseHfDbfs) ? Math.pow(10, (cfg.mic.selfNoiseHfDbfs + 6) / 10) * Q : 0)) * at; pk *= Math.sqrt(at); }   // E-93 mic hook
        q++;
        chain.wdFrame = chain.startFrame + q * Q;                       // AD WD-FL-1: how far the watchdog has judged the output
        const r = wd.quantum(ss, pk, Q, (chain.startFrame + q * Q) / fs);
        if (r) {
          const f = chain.startFrame + q * Q;
          playInfo.tripFrame = f; playInfo.tripReason = r;
          stopChain(chain, f);                                           // the trip frame on the virtual audio clock
          governor.disarm(`watchdog-${r}`);
          token = Object.freeze({ session: 'sim', after: r });            // a trip invalidates every ladder handle
          emit('error', { code: 'watchdog-tripped', reason: r, message: `acoustic watchdog tripped: ${r} (E-14b)` });
          return;
        }
      }
      if (q * Q < chain.endFrame - chain.startFrame) setTimeout(timed(tick), Math.max(1, Math.min(50, 1024 / fs / speed * 1000)));
    };
    setTimeout(timed(tick), 0);
  }

  /** Output gain of chunk pb at frame i relative to its start: own fades (CC-1; fade-out cancelled by a continuation) × STOP ramp. */
  // E90-1 test hook (QE): opts.brokenGraphGainDb corrupts the OUTPUT after the governor's check (a wrong graph / a doubled
  // buffer): every rendered output sample (outputSample, mic paths) is that much louder than the checked program
  const broken = Number.isFinite(opts.brokenGraphGainDb) ? Math.pow(10, opts.brokenGraphGainDb / 20) : 1;
  function pbGainAt(pb, i) {
    const fd = pb.program.fade;
    if (i < 0 || i >= fd.endFrame || pb.cancelled) return 0;
    return broken * pbGainCore(pb, i);
  }
  function pbGainCore(pb, i) {
    const fd = pb.program.fade;
    let g = pb.noFadeOut && i >= fd.fadeOutStartFrame ? envelopeGainAt(pb.program, i) : programGainAt(pb.program, i);
    if (pb.hold && i >= pb.hold.i) { const e = envelopeGainAt(pb.program, i); if (e > pb.hold.g) g *= pb.hold.g / e; }   // HOLD-1: min(envelope, hold)
    const f = pb.startFrame + i;
    if (pb.stopFrame != null && f >= pb.stopFrame) g *= Math.max(0, 1 - (f - pb.stopFrame) / Math.round(GATE_FADE_MS / 1000 * fs));
    return g;
  }
  /**
   * Test hook (E-70 slope check): cfg.expander = { aboveDbfs, dbPerDb } — above aboveDbfs of output level the acoustic path
   * gains dbPerDb dB per dB of drive (a non-linear / wrong path). Applied to the captured mic and the watchdog estimate.
   */
  // Test hooks (D-060, AD §68 L3a/L3b; sim only, never on the WebAudio path), per output of the program (single-output
  // programs: the ladder's per-channel steps): channels[out].standby = { belowDbfs } — the speaker produces NOTHING while
  // the program level is below it (an amp in auto-standby), then the normal gain; channels[out].gainStep = { atS, db } —
  // the acoustic path is db louder from atS after the program start. Applied to the captured mic and the watchdog estimate.
  const pathGainAt = (pb, i) => {
    let g = pbGainAt(pb, i);
    if (g <= 0) return g;
    const lv = Math.max(...Object.values(pb.program.levelDbfsRms)) + 20 * Math.log10(g), ex = cfg.expander;
    if (ex && lv > ex.aboveDbfs) g *= Math.pow(10, (lv - ex.aboveDbfs) * (ex.dbPerDb - 1) / 20);
    for (const out of pb.program.buffers.keys()) {
      const c = cfg.channels?.[out];
      if (c?.standby && lv < c.standby.belowDbfs) return 0;
      if (c?.gainStep && (!c.gainStep.kind || c.gainStep.kind === pb.program.provenance?.kind) && i >= Math.round(c.gainStep.atS * fs)) g *= Math.pow(10, c.gainStep.db / 20);   // kind: only programs of that provenance kind (e.g. 'pink-set', the joint step)
    }
    return g;
  };
  /**
   * gate 52118299337 / the render tick (worker-live: pbGainAt/pbGainCore 67 + 36 ms of a 216 ms tick): the gain of chunk pb
   * over frames [o, o + m) when it is provably ONE constant — inside the fade-in/ramp … fade-out plateau, no STOP reaching
   * it, no hold, not cancelled, an envelope that ends at exactly 0 dB (and for the mic path: no expander / standby /
   * gain-step test hook) — else null (the caller then evaluates per sample, as before). There pbGainAt is exactly broken × 1
   * (programGainAt and envelopeGainAt are 1 on the plateau), so the products are bit-identical to the per-sample path.
   */
  function steadyGain(pb, o, m, path) {
    if (pb.cancelled || pb.hold) return null;
    const prog = pb.program, fd = prog.fade, knots = prog.envelope?.knots;
    // the AD: after the last knot the envelope holds THAT knot's dB (envelopeDbAt), and an envelope may end below 0 dB
    // (envelopeIssue allows it) — only an envelope that ends at exactly 0 dB is 1 on the plateau
    if (knots?.length && knots[knots.length - 1][1] !== 0) return null;
    const from = Math.max(fd.fadeInEndFrame, knots?.length ? knots[knots.length - 1][0] : 0), to = pb.noFadeOut ? fd.endFrame : fd.fadeOutStartFrame;
    if (o < from || o + m > to) return null;
    if (pb.stopFrame != null && pb.startFrame + o + m > pb.stopFrame) return null;
    if (path && (cfg.expander || [...prog.buffers.keys()].some((out) => cfg.channels?.[out]?.standby || cfg.channels?.[out]?.gainStep))) return null;
    return broken;
  }
  /** STOP of a whole chain (CC-1: master ramp): every chunk, also a scheduled continuation that hasn't started yet. */
  function stopChain(chain, atFrame = null) {
    if (chain.stopped) return;
    chain.stopped = true;
    const f = atFrame ?? nowFrame();
    for (const pb of chain.pbs) if (!pb.finished && pb.stopFrame === null) {
      if (pb.startFrame >= f) pb.cancelled = true;                      // QE #2: a scheduled continuation never starts
      pb.stopFrame = Math.max(pb.startFrame, f); pb.finish('stopped');
    }
  }

  /** Schedule one chunk (governor-checked program) at `start` in `chain`; returns the public Playback. */
  function schedule(checked, start, chain, prev = null, ladder = null) {
    // SP-9/SP-11: schedule only private copies of the governor's regenerated buffers
    // (BUG-095: a looped program — one period + its phase — is materialised here; the sim is a test adapter; a layout
    // program's buffers view renders its layouts with the player's own code, layout-player-core.js)
    // BUG-095/147 (team-lead: the sim's Continuous start, ≈ 100–125 ms materialising a 120 s chunk in the sim gates): a
    // LAYOUT program's outputs are filled on demand from its layouts (sim-room.js lazyLayoutBuffer; every reader below calls
    // needFrames first), never all at once here. opts.materialiseLayouts (tests only): the old whole render, for the check.
    const lazy = checked.layouts && !checked.periodLoop && !opts.materialiseLayouts;
    // AD (SP-9/SP-11, private copies): the layout's period is copied here — one period per output, not the chunk — so a
    // later write into checked.layouts' periods never changes what the sim renders, captures or judges
    const program = { ...checked, buffers: new Map(lazy ? [...checked.layouts].map(([k, lay]) => [k, lazyLayoutBuffer({ ...lay, period: lay.period.slice() })])
      : [...checked.buffers].map(([k, v]) => [k, checked.periodLoop ? loopBuffer(v, checked.periodLoop.phase, checked.playFrames) : Float32Array.from(v)])) };
    let resolveDone;
    const pb = {
      seq: ++playSeq, startFrame: start, durationFrames: program.playFrames, program, checked, chain, stopFrame: null, finished: false,
      noFadeOut: false, continuedBy: null, handle: null,
      done: new Promise((r) => { resolveDone = r; }),
      stop() { stopChain(chain); },
      hold: null,
    };
    // HOLD-1 (AE E-90 v1.58, architect §3.1): lower to `levelDbfs` and hold it — from the next quantum the output is
    // min(envelope, hold); a decrease, so instant; the watchdog expectation and the peak limit follow at the same frame.
    // The scheduled end (fade-out, stop) is unchanged. Only once per program, only while it plays.
    pb.holdAt = (levelDbfs, { chainDelayS } = {}) => {
      if (pb.finished || chain.stopped || pb.stopFrame !== null) throw new SafetyError('hold-not-now', 'the program is not playing');
      if (pb.hold) throw new SafetyError('hold-not-now', 'already holding');
      if (CONTINUED_KINDS.has(pb.program.provenance?.kind)) throw new SafetyError('hold-not-now', 'no hold on continued chunks (live TF, continuous: continuations own their fades)');
      const f = Math.max(nowFrame(), chain.wdFrame ?? 0) + 128, i = f - pb.startFrame;   // the next quantum not yet judged/rendered
      const { holdDb } = holdFor(pb.program, i, levelDbfs);
      pb.hold = { i, g: Math.pow(10, holdDb / 20), db: holdDb, levelDbfs, atFrame: f };
      chain.wd?.hold(f / fs + holdExpectDelayS(chainDelayS), holdDb);   // the mic hears the hold D (+ the RMS window) later
      const pl = pb.checked?.expectedPeak ?? Math.pow(10, -3 / 20);
      chain.peakHold = { frame: f, limit: pl * Math.pow(10, holdDb / 20) };
      playInfo.hold = Object.freeze({ levelDbfs, atFrame: f });
      emit('held', Object.freeze({ levelDbfs, atFrame: f, outs: [...pb.program.buffers.keys()] }));
      return Object.freeze({ levelDbfs, atFrame: f });
    };
    pb.finish = (how) => {
      if (pb.finished) return;
      pb.finished = true; clearTimeout(pb.timer);
      if (chain.pbs.every((x) => x.finished)) { chain.finished = true; emit('playing', notPlayingEvent(chain.stopped ? 'stopped' : 'ended')); emit('state', 'idle'); }
      resolveDone(how === 'ended' && pb.continuedBy ? 'continued' : how);
    };
    const endFrame = start + program.playFrames;
    // AD WD-FL-1: like the gate on the audio thread, the sim watchdog judges EVERY quantum before the output counts as
    // ended — under load its (budgeted) ticks may lag the virtual clock, and a program must not "end" unjudged
    const endWhenJudged = () => {
      if (pb.finished) return;
      if (chain.stopped || !open || chain.wdFrame === undefined || chain.wdFrame > endFrame - 128) pb.finish('ended');   // the last partial quantum isn't judged
      else pb.timer = setTimeout(endWhenJudged, 2);
    };
    pb.timer = setTimeout(endWhenJudged, Math.max(0, (endFrame - nowFrame()) / fs / speed * 1000));
    chain.pbs.push(pb); chain.endFrame = endFrame;
    if (prev) { prev.noFadeOut = true; prev.continuedBy = pb; }
    playback = pb;
    history.push(pb); if (history.length > 8) history.shift();
    outputTap = checked;                                               // QE Q-PROV: exactly the regenerated program
    if (CONTINUED_KINDS.has(checked.provenance.kind)) {                  // CC-2: adapter-issued, frozen, single use
      pb.handle = Object.freeze({ kind: 'einmessen-continuation', endFrame });
      continuations.set(pb.handle, { pb, used: false });
    }
    emit('playing', playingEvent(checked, { startFrame: start, endFrame, chunk: chain.pbs.length - 1, ladder }));
    // E-70: preambleFrames before the program's own content; programStartFrame = where the requested program begins
    // EE-1: only a ladder program's playback can switch rule (c) (active = our speaker dominates); others have no such method
    const setRelativeWatch = chain.ladderStep ? (active) => { chain.wd?.suspendRelative(!active); } : undefined;
    // E-94 PC-1: a measurement (plan) program may only TIGHTEN its (c) signal expectation (quieter position)
    const lowerSignalExpectation = checked.provenance?.kind === 'plan' ? (db) => chain.wd?.lowerSignalExpectation(db) ?? 0 : undefined;
    return Object.freeze({ startFrame: pb.startFrame, durationFrames: pb.durationFrames, stop: pb.stop, done: pb.done, holdAt: pb.holdAt, setRelativeWatch, lowerSignalExpectation,
                           continuation: pb.handle, fadeOutStartFrame: start + program.fade.fadeOutStartFrame,
                           preambleFrames: checked.preambleFrames ?? 0, programStartFrame: start + (checked.preambleFrames ?? 0),
                           envelope: checked.envelope ?? null, rampMode: checked.rampMode, layouts: checked.layouts ?? null });   // BUG-095 (B)
  }

  /**
   * US-007 live stream on the AUDIO clock (opts.liveStream 'audio'): every frame from creation on, chunks of
   * CAPTURE_CHUNK_FRAMES stamped like the capture worklet's (adapter frames), posted as the virtual clock passes them.
   * Mic = Σ chunks (buffer × gain) through the room IRs, read at the drifted mic time t = F0 + (r − F0)/(1 + ε) with
   * cfg.insertions (atS relative to F0) + white room noise at cfg.noise.rmsDbfs. One acoustic render per chunk, cached
   * and redone when its gain schedule changes (continuation, STOP).
   */
  /** BUG-137: the sim's one mic clock — the drift of a playback counts from its chain's first sample. */
  const driftOrigin = (pb) => pb.chain?.pbs?.[0]?.startFrame ?? pb.startFrame;

  function audioClockLivePort() {   // (the drift origin: driftOrigin(pb), shared with capture())
    const { port1, port2 } = new MessageChannel();
    const F0 = nowFrame(), CH = CAPTURE_CHUNK_FRAMES, eps = (cfg.driftPpm ?? 0) * 1e-6, kernel = kernelForRate(fs);
    const ins = [...(cfg.insertions ?? [])].sort((a, b) => a.atS - b.atS).map((x) => ({ at: F0 + Math.round(x.atS * fs), samples: x.samples }));
    const dropAt = opts.liveDropAtS != null ? F0 + Math.round(opts.liveDropAtS * fs) : null;
    const nz = cfg.noise ? Math.pow(10, cfg.noise.rmsDbfs / 20) * Math.sqrt(12) : 0;
    let seed = 987654321, next = F0, closed = false;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff - 0.5; };
    // team-lead 2026-12-23: lazy per-chunk convolution (LazyConv) within a time budget, never a whole-program render;
    // a gain change after rendering (STOP ramp, cancelled continuation, cancelled fade-out) is PATCHED linearly
    const cache = new Map(), HW = 40;
    const stateOf = (pb) => ({ noFadeOut: pb.noFadeOut, stopFrame: pb.stopFrame, cancelled: !!pb.cancelled });
    const entry = (pb) => {
      let c = cache.get(pb);
      if (!c) {
        const convs = [];
        for (const [out, b] of pb.program.buffers) {
          const h = room.irs.get(out);
          if (!h) continue;
          convs.push({ b, conv: new LazyConv((o, m) => { needFrames(b, o + m); const x = new Float64Array(m), g = steadyGain(pb, o, m, false); if (g !== null) { for (let i = 0; i < m; i++) { const k = o + i; x[i] = k < b.length ? b[k] * g : 0; } } else for (let i = 0; i < m; i++) { const k = o + i; x[i] = k < b.length ? b[k] * pbGainAt(pb, k) : 0; } return x; }, b.length, h) });
        }
        const len = convs.length ? Math.max(...convs.map((x) => x.conv.out.length)) : 0;
        c = { convs, acc: new Float64Array(len), accDone: 0, state: stateOf(pb) };
        cache.set(pb, c);
      }
      const st = stateOf(pb);
      if (st.noFadeOut !== c.state.noFadeOut || st.stopFrame !== c.state.stopFrame || st.cancelled !== c.state.cancelled) {
        const old = { ...pb, ...c.state };                               // pbGainAt with the state the blocks were made with
        // the render tick (216 ms, entry's own 57 ms): a changed state can only change frames from where it acts — the
        // fade-out start (noFadeOut), the earlier stop frame, or everything (cancelled); before that the difference is 0,
        // so the patch starts there (the same nonzero differences, bit-identical)
        const fd = pb.program.fade, inf = Number.POSITIVE_INFINITY;
        let lo = inf;
        if (st.cancelled !== c.state.cancelled) lo = 0;
        if (st.noFadeOut !== c.state.noFadeOut) lo = Math.min(lo, fd.fadeOutStartFrame);
        if (st.stopFrame !== c.state.stopFrame) lo = Math.min(lo, Math.min(st.stopFrame ?? inf, c.state.stopFrame ?? inf) - pb.startFrame);
        lo = Number.isFinite(lo) ? Math.max(0, Math.floor(lo)) : 0;
        for (const { b, conv } of c.convs) {
          if (!conv.done) continue;
          const dx = new Float64Array(conv.done);
          let first = -1;
          for (let i = lo; i < conv.done; i++) { const d = b[i] * (pbGainAt(pb, i) - pbGainAt(old, i)); dx[i] = d; if (d !== 0 && first < 0) first = i; }
          if (first < 0) continue;
          const y = fftConvolve(dx.subarray(first), conv.h);
          for (let k = 0; k < y.length; k++) { const i = first + k; if (i < conv.out.length) conv.out[i] += y[k]; if (i < c.accDone) c.acc[i] += y[k]; }
        }
        c.state = st;
      }
      return c;
    };
    const ready = (c, idx, deadline) => {
      if (!c.convs.length || idx < c.accDone) return true;
      const want = Math.min(c.acc.length - 1, idx);
      for (const { conv } of c.convs) if (!conv.ensure(want, deadline)) return false;
      const fin = Math.min(c.acc.length, ...c.convs.map(({ conv }) => conv.final));
      for (let i = c.accDone; i < fin; i++) { let v = 0; for (const { conv } of c.convs) if (i < conv.out.length) v += conv.out[i]; c.acc[i] = v; }
      c.accDone = Math.max(c.accDone, fin);
      return true;
    };
    const tick = () => {
      if (closed || !open) return;
      const pbs = history.filter((p) => p.startFrame + p.durationFrames + 48000 > next && p.startFrame < nowFrame());
      for (const k of cache.keys()) if (!history.includes(k)) cache.delete(k);
      const deadline = (globalThis.performance?.now?.() ?? Date.now()) + 8;
      chunks: while (next + CH <= nowFrame()) {
        // make every needed acoustic sample final first (budgeted); resume next tick if the budget runs out
        for (const pb of pbs) { const O = driftOrigin(pb), tEnd = O + (next + CH - O) / (1 + eps) + 2, c = entry(pb); if (!ready(c, Math.ceil(tEnd - pb.startFrame) + HW, deadline)) break chunks; }
        const d = new Float32Array(CH);
        for (let j = 0; j < CH; j++) {
          const r = next + j;
          let shift = 0; for (const x of ins) if (r >= x.at) shift += x.samples;
          let v = nz * rnd();
          for (const pb of pbs) {
            const O = driftOrigin(pb), t = O + (r - shift - O) / (1 + eps);   // BUG-137: the capture's drift origin (the chain's start)
            const a = cache.get(pb).acc, u = t - pb.startFrame;
            if (u < -64 || u > a.length + 64) continue;
            v += eps === 0 && Number.isInteger(u) ? (u >= 0 && u < a.length ? a[u] : 0) : interpAt(a, u, kernel);
          }
          d[j] = v;
        }
        const skip = dropAt !== null && next <= dropAt && dropAt < next + CH;
        if (!skip) port2.postMessage({ type: 'chunk', frame: next, data: d }, [d.buffer]);
        next += CH;
        if ((globalThis.performance?.now?.() ?? Date.now()) > deadline) break;
      }
      setTimeout(timed(tick), Math.max(1, Math.min(50, CH / fs / speed * 1000)));
    };
    setTimeout(timed(tick), 0);
    liveTimers.add(() => { closed = true; port2.close(); });
    return port1;
  }

  const meters = new Set();

  // AD §41 CL-2: the virtual clock is STABLE within one task, like AudioContext.currentTime seen from the main thread
  // (it only moves between tasks). So "now + lead" computed and registered in the same task keeps exactly its lead,
  // whatever the load (the sim's speed× virtual time no longer turns main-thread work into lost lead).
  let clockCache = null;
  const nextTask = globalThis.setImmediate ?? ((f) => setTimeout(f, 0));
  // AD HD-2 (sim only): a streaming consumer (the ladder's checks) may PACE the virtual clock — it never runs more than
  // the consumer's lead ahead of what it has processed. A real AudioContext doesn't wait, but there the checks keep up
  // (≈ 15 ms per 0.5 s); the sim's speed× clock under CPU load otherwise outran them by tens of virtual seconds (the
  // early-stop decision arrived after the program had ended). Frozen, the clock re-bases so it never jumps afterwards.
  let vBase = 0, wBase = 0, vLast = 0, frozenSince = null, frozenCap = null;
  // BUG-114 (gate under load 16–19): 2 s released the pace while a busy machine was merely slow, so the virtual clock ran
  // ahead of the checks and the E-70e stall stop fired in the sim only; 10 s still ends a real deadlock (a dead stream)
  const PACE_MAX_FREEZE_MS = 10000;
  const pacers = new Set();
  const nowFrame = () => {
    if (!open) return 0;
    if (clockCache === null) {
      let v = vBase + (Date.now() - wBase) / 1000 * speed * fs;
      if (pacers.size) {
        let cap = Infinity; for (const p of pacers) { try { cap = Math.min(cap, p()); } catch { /* a broken pacer never stops the clock */ } }
        // a pace is never a deadlock: frozen for > PACE_MAX_FREEZE_MS of real time without the consumer moving its cap → the clock runs on
        if (v > cap && !(frozenSince !== null && Date.now() - frozenSince > PACE_MAX_FREEZE_MS && cap === frozenCap)) {
          if (cap !== frozenCap) { frozenCap = cap; frozenSince = Date.now(); }
          v = Math.max(cap, vLast); vBase = v; wBase = Date.now();
        } else if (v <= cap) frozenSince = null;
      }
      vLast = Math.max(vLast, v);
      clockCache = Math.floor(vLast); nextTask(() => { clockCache = null; });
    }
    return clockCache;
  };

  const adapter = {
    kind: 'sim', governor,
    /** WD-1: identity of this audio session (ladder handles are bound to it). */
    get sessionToken() { return token; },
    /** Test hook (QE Q-PROV): the program actually scheduled by the last play(). */
    get outputTap() { return outputTap; },
    /** Test hook (E-14b): { startFrame, stopFrame, tripFrame, tripReason } of the last play(). */
    get lastPlayback() { return playInfo; },
    /** Output gain at absolute frame f of the last playback (program fades × the 50 ms stop/trip ramp). Test hook. */
    outputGainAt(f) {
      const last = history[history.length - 1];
      if (!last) return 0;
      const pbs = last.chain.pbs.filter((p) => f >= p.startFrame && f < p.startFrame + p.durationFrames);
      if (!pbs.length) return last.chain.pbs.length > 1 ? 0 : pbGainAt(last, f - last.startFrame);
      return Math.max(...pbs.map((p) => pbGainAt(p, f - p.startFrame)));
    },
    /** Test hook (E-54 seam): the output sample of `out` at absolute frame f over the last chain (Σ chunks × gains). */
    outputSample(out, f) {
      const last = history[history.length - 1];
      if (!last) return 0;
      let v = 0;
      for (const p of last.chain.pbs) { const i = f - p.startFrame, b = p.program.buffers.get(out); if (b && i >= 0 && i < b.length) { needFrames(b, i + 1); v += b[i] * pbGainAt(p, i); } }
      return v;
    },
    get openInfo() { return open?.info ?? null; },
    /** true while any chunk is scheduled or sounding (Setup's room-noise capture refuses then). */
    get isPlaying() { return !!playback && !playback.chain.finished; },
    /** Tests only: the sim's gain functions (steadyGain's invariant against the per-sample gain). */
    _gainHooks() { return { steadyGain, pbGainAt, pathGainAt }; },
    /** Tests only (BUG-095/147): the latest scheduled chunk's played buffers, its start and how far the watchdog has judged its chain. */
    _lastPlayed() { const pb = history[history.length - 1]; return pb ? { buffers: pb.program.buffers, startFrame: pb.startFrame, judgedFrame: pb.chain.wdFrame ?? null } : null; },
    /** US-023 (display only): { [out]: dBFS } played now (declared level + the governor's envelope), or null. */
    outputLevelNow() { return playback && !playback.chain.finished && !playback.chain.stopped ? levelNowOf(playback.program, playback.startFrame, nowFrame()) : null; },
    /**
     * Sim-only test hook H-1 (QE S2, E-94 multi-position): move the mic to another position inside ONE audio session.
     * `channels` replaces the room's per-output acoustic paths ({ [out]: channelIR desc }, the room cfg's `channels`
     * shape; the room cfg object is updated, so test hooks set on cfg.channels[out] afterwards apply), and the IRs are
     * rebuilt. Noise, drift and bursts are unchanged. Only while nothing is scheduled or sounding (a real mic is moved
     * in silence); otherwise it throws 'sim-position-busy'. Never on the WebAudio path.
     */
    simSetPosition(channels) {
      if (!channels || typeof channels !== 'object') throw new TypeError('simSetPosition(channels): { [out]: path desc }');
      if (adapter.isPlaying) throw new SafetyError('sim-position-busy', 'the mic can only be moved while nothing plays');
      cfg.channels = channels; room.buildIrs();
    },
    nowFrame,
    async listDevices() { return structuredClone(devices); },
    /** BUG-051 (sim): permission is always granted; no listeners needed. */
    async permissionState() { return 'granted'; },
    async requestPermission() { return 'granted'; },
    async open({ outputId = 'sim-out', inputId = 'sim-in', micChannel = 0 } = {}) {
      if (!(Number.isInteger(micChannel) && micChannel >= 0 && micChannel < (opts.inputChannels ?? 2))) throw new SafetyError('input-channels-unavailable', `mic channel ${micChannel + 1} not available`);
      const out = devices.outputs.find((d) => d.id === outputId), inp = devices.inputs.find((d) => d.id === inputId);
      if (!out) throw new SafetyError('sink-not-verified', `output ${outputId} not found (no fallback)`);
      if (!inp) throw new SafetyError('input-not-verified', `input ${inputId} not found`);
      const why = micInputAllowed(governor.policy, { id: inputId, label: inp.label }, { id: outputId, label: out.label });   // WD-2
      if (why) throw new SafetyError('input-not-allowed', why);
      t0Real = Date.now(); vBase = 0; wBase = t0Real; vLast = 0; frozenSince = null; frozenCap = null; pacers.clear();
      token = Object.freeze({ session: 'sim' });
      open = { out, inp, micChannel, deviceKey: `sim|${outputId}|${inputId}`, info: {
        sampleRate: fs, maxOutChannels: opts.maxOutChannels ?? 16, outputLabel: out.label, inputLabel: inp.label,
        inputSettings: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, sampleRate: opts.micSampleRate ?? fs, channelCount: 1 },
        baseLatencyS: 0, outputLatencyS: 0, rawInputOk: true, deviceKey: `sim|${outputId}|${inputId}`,
        // E-93 test hook: the sim mic's own HF self-noise (unit data); cfg.mic.unknownHiss → unknown, like an unmeasured unit
        ...(cfg.mic?.unknownHiss ? {} : { micSelfNoiseHfDbfs: cfg.mic?.selfNoiseHfDbfs ?? -300 }) } };
      governor.attachOutputIdentity(() => adapter.outputIdentity());     // IC-2/IC-4: confirmations are bound to this output
      governor.resetMicTightening?.();                                    // E-93: a new session starts untightened
      emit('state', 'open');
      return open.info;
    },
    async close() {
      adapter.closeProgrammeInput();
      adapter.stopAll(); governor.disarm('adapter-close'); token = null;
      governor.endAllOverrides?.('close');                               // D-064 §16.1: an override ends with the audio session
      for (const stop of liveTimers) stop(); liveTimers.clear(); pacers.clear();
      open = null; emit('state', 'closed');
    },
    deviceKey() { return open?.deviceKey ?? null; },
    /** D-059 telemetry (read-only): the current chain's watchdog (expected vs measured at the judged frame) and gate state. */
    telemetryProbe() {
      if (!open) return null;
      const ch = playback?.chain, wd = ch?.wd, t = (ch?.wdFrame ?? nowFrame()) / fs;
      const fin = (x) => (Number.isFinite(x) ? x : null);
      const exp = wd && !ch.stopped && !ch.finished ? fin(wd.expectedAt(t, 0, 0)) : null, meas = wd ? fin(wd.rms300Dbfs()) : null;
      const lim = ch ? (ch.peakHold && (ch.wdFrame ?? 0) >= ch.peakHold.frame ? ch.peakHold.limit : (ch.pbs[0]?.checked?.expectedPeak ?? null)) : null;
      return { watchdog: wd ? { expectedDbfs: exp, measuredDbfs: meas, marginDb: exp !== null && meas !== null ? exp + 10 - meas : null, relativeActive: !wd.relSuspended } : null,
               gate: { armed: governor.armed, tripped: playInfo?.tripReason ?? null, peakLimitDbfs: lim ? 20 * Math.log10(lim) : null } };
    },
    /** IC-2/IC-4: the open output's identity { deviceId, label } (confirmations bind to it; null when closed). */
    outputIdentity() { return open ? Object.freeze({ deviceId: open.out.id, label: open.out.label }) : null; },
    /** Sim only (AD HD-2): pace the virtual clock — fn() → the frame it may reach at most; returns the unregister function. */
    pace(fn) { pacers.add(fn); return () => pacers.delete(fn); },

    play(program, { startFrame, ladder } = {}) {
      if (!open) throw new SafetyError('not-open', 'adapter not open');
      // E-70a RA-2: the confirmed levels come only from the engine-held handle (the governor uses them only when armed atRig)
      const checked = governor.check(program, { outputLabel: open.out.label, deviceKey: open.deviceKey, maxOutChannels: open.info.maxOutChannels, sampleRate: fs,
                                                confirmed: ladderConfirmation(ladder, adapter) });
      const watch = resolveLadderWatch(ladder, checked, adapter);       // WD-1: computed here, never by the caller
      const expected = watch.expected;
      if (playback && !playback.finished) throw new SafetyError('busy', 'already playing');
      const start = startFrame ?? nowFrame() + Math.round(0.3 * fs);
      // E-70e EE-1: a LADDER program (its engine-issued step handle) starts with rule (c) suspended; the ladder re-enables it
      // once our speaker dominates (present and m ≥ +10). Every other program keeps (c) unconditionally.
      const chain = { startFrame: start, endFrame: start, pbs: [], ladder, expected, stopped: false, finished: false, ladderStep: !!ladderStepInfo(ladder) };
      const pub = schedule(checked, start, chain, null, ladder);
      playInfo = { startFrame: start, get stopFrame() { return chain.pbs[0].stopFrame; }, tripFrame: null, tripReason: null, hold: null,
                   preambleFrames: checked.preambleFrames ?? 0, envelope: checked.envelope ?? null, rampMode: checked.rampMode };
      startWatchdog(chain, watchSpec(checked, watch, start / fs, fs));
      emit('state', 'playing');
      return pub;
    },

    /**
     * E-54 / CC-1…CC-4: continue the playing live-TF chunk A seamlessly with chunk B at A's end frame (no fade-in), on one
     * user action. opts: { durationS } (default: the longest allowed by CC-4, whole seconds) | { program } (tests: the
     * governor must accept it as the exact continuation). Returns B's Playback (with B's own continuation handle).
     */
    extend(handle, { durationS, program } = {}) {
      if (!open) throw new SafetyError('not-open', 'adapter not open');
      const st = handle !== null && typeof handle === 'object' ? continuations.get(handle) : undefined;
      if (!st) throw new SafetyError('continuation-untrusted', 'not an adapter-issued continuation handle (CC-2)');
      if (st.used) throw new SafetyError('continuation-used', 'continuation handle already used (CC-2)');
      const A = st.pb, chain = A.chain;
      if (A !== playback || A.finished || chain.stopped || A.stopFrame !== null) throw new SafetyError('continuation-stale', 'its chunk is not the playing one, or STOP/stopAll/trip since issue (CC-2)');
      const now = nowFrame(), endA = A.startFrame + A.durationFrames;
      // E-70a RA-3: only at a constant target — never while A's ramp is still rising
      if (A.checked.envelope && now < A.startFrame + A.checked.envelope.rampEndFrame) throw new SafetyError('extend-during-ramp', 'Extend only once the ramp has reached the level (E-70a RA-3)');
      if (now > A.startFrame + A.program.fade.fadeOutStartFrame - fs) throw new SafetyError('extend-too-late', 'Extend ≥ 1 s before the fade-out (CC-2)');
      const maxFrames = MAX_DURATION_S * fs - (endA - now);                 // CC-4: the scheduled stop ≤ 120 s ahead
      if (durationS !== undefined && !(Math.round(durationS * fs) <= maxFrames)) throw new SafetyError('duration', `continuation of ${durationS} s would schedule the stop > ${MAX_DURATION_S} s ahead (CC-4)`);
      if (!program) {
        const d = durationS ?? Math.floor((maxFrames - Math.round(0.5 * fs)) / fs);
        if (!(d >= LIVE_TF_MIN_S)) throw new SafetyError('duration', `Extend: at most ${(maxFrames / fs).toFixed(1)} s possible now (CC-4)`);
        program = continuationProgram(A.checked, d);                    // E-54: live TF or §14 continuous, same phase rule
      }
      const checked = governor.check(program, { outputLabel: open.out.label, deviceKey: open.deviceKey, maxOutChannels: open.info.maxOutChannels, sampleRate: fs,
                                                continuation: { prev: A.checked } });
      if (checked.playFrames > maxFrames) throw new SafetyError('duration', `continuation of ${(checked.playFrames / fs).toFixed(1)} s would schedule the stop > ${MAX_DURATION_S} s ahead (CC-4)`);
      const expected = resolveLadderWatch(chain.ladder, checked, adapter).expected;   // QE #3: age + token again on every Extend
      if (expected !== chain.expected) throw new SafetyError('ladder-stale', 'the continuation changes the watchdog expectation (WD-4)');
      st.used = true;
      return schedule(checked, endA, chain, A);
    },

    /**
     * Render the mic signal for [startFrame, startFrame + nFrames) and post it as frame-stamped chunks on `port`
     * once the virtual clock has passed the end. Returns { done: Promise<void> }.
     */
    capture(startFrame, nFrames, port, copts = {}) {   // copts.throughStop (§14 recorder): a stop of its playback is no gap (the worklet records on)
      if (!open) throw new SafetyError('not-open', 'adapter not open');
      const end = startFrame + nFrames;
      // BUG-013/BUG-008: a capture belongs to the playbacks that were running when it was created or started after it —
      // never to an earlier, already finished (e.g. Esc-stopped level check) playback.
      const seqAtCreate = playSeq, activeAtCreate = new Set(history.filter((p) => !p.finished).map((p) => p.seq));
      const mine = () => history.filter((p) => (p.seq > seqAtCreate || activeAtCreate.has(p.seq)) && p.startFrame < end && p.startFrame + p.durationFrames > startFrame);
      // D1 test hook: opts.captureLatencyS models the live worklet getting the registration that much later (audio thread
      // ahead of the main thread + message delay); a start it has already passed → 'registered-late', like capture-worklet.js
      const servable = nowFrame() + Math.round((opts.captureLatencyS ?? 0) * fs);
      if (opts.captureLatencyS && startFrame < servable) {
        setTimeout(() => port.postMessage({ type: 'gap', frame: servable, reason: 'registered-late', lateFrames: servable - startFrame }), 0);
        return { done: Promise.resolve(), end() {} };
      }
      let ended = false, resolveOuter = null;
      const rec = {};
      activeCaptures.add(rec);
      const done = new Promise((resolve0) => {
        const resolve = () => { activeCaptures.delete(rec); resolve0(); };
        resolveOuter = resolve;
        // BUG-016: stream in VIRTUAL real time. The mic signal is rendered once, on the first tick after creation (by then
        // the measurement's playback is scheduled), and posted chunk by chunk as the virtual clock passes each chunk end,
        // so interim events (D-040) arrive during the run. A stop of one of its playbacks → gap (abort), as before.
        // team-lead 2026-12-23: the mic is produced INCREMENTALLY (MicStream: lazy overlap-add, ≤ ~15 ms per task) so the
        // main thread stays responsive (Esc/STOP); the playbacks it belongs to are fixed on the first tick, as before.
        let stream = null, next = 0, pbsAtRender = null, buf = new Float32Array(nFrames), have = 0;
        const dropAt = opts.dropChunkAtS != null ? Math.round(opts.dropChunkAtS * fs) : null;
        const tick = () => {
          if (ended) { resolve(); return; }                                // CL-1: ended by its owner (abort)
          if (!open) { port.postMessage({ type: 'gap', frame: 0, reason: 'closed' }); resolve(); return; }   // adapter closed mid-capture
          const pbs = mine();
          const stopped = copts.throughStop ? null : pbs.find((p) => p.stopFrame != null && p.stopFrame < end);
          if (stopped && nowFrame() >= stopped.stopFrame) {
            // flush the mic up to the stop frame first (like the worklet, which has delivered it by then): a consumer that
            // classifies why it stopped (E-70c sudden-onset) must see the audio before the stop, whatever the sim's load
            const upto = Math.max(0, Math.min(nFrames, stopped.stopFrame - startFrame));
            if (stream && have < upto) {
              const d = stream.produce(upto, (globalThis.performance?.now?.() ?? Date.now()) + 8); buf.set(d, have); have += d.length;
              if (have < upto) { setTimeout(timed(tick), 1); return; }
            }
            while (stream && next < upto) {
              const e = Math.min(upto, next + CAPTURE_CHUNK_FRAMES), d = buf.slice(next, e);
              port.postMessage({ type: 'chunk', frame: startFrame + next, data: d }, [d.buffer]);
              next = e;
            }
            port.postMessage({ type: 'gap', frame: nowFrame(), reason: 'stopped' }); resolve(); return;
          }
          if (!stream) {
            pbsAtRender = mine();
            // BUG-137 (the page: live − stored = +0.349 ms): ONE mic clock. The drift counts from the playback CHAIN's first
            // sample — for the capture here and for the live stream (audioClockLivePort) alike; a continuation sits at its
            // offset inside the chain (before, each capture counted from its own playback, the live stream from the port's creation)
            const parts = pbsAtRender.length ? pbsAtRender.map((pb, i) => { const O = driftOrigin(pb); return { buffers: pb.program.buffers, r0: startFrame - O, off: pb.startFrame - O, gainAt: (k) => pathGainAt(pb, k), gainConst: (o, m) => steadyGain(pb, o, m, true) }; })
                                              : [{ buffers: new Map(), r0: 0, gainAt: () => 0 }];
            stream = new MicStream(room, parts, nFrames);
          }
          const deadline = (globalThis.performance?.now?.() ?? Date.now()) + 8;
          const target = Math.min(nFrames, nowFrame() - startFrame);
          if (have < target) { const d = stream.produce(target, deadline); buf.set(d, have); have += d.length; }
          const pb0 = pbsAtRender[0] ?? null;
          while (next < nFrames && Math.min(nFrames, next + CAPTURE_CHUNK_FRAMES) <= have) {
            const d = buf.slice(next, Math.min(nFrames, next + CAPTURE_CHUNK_FRAMES));
            const skip = dropAt !== null && pb0 && startFrame + next - pb0.startFrame <= dropAt && dropAt < startFrame + next - pb0.startFrame + d.length;
            // test hook (live 2026-12-24): opts.replayQuantum — like the live audio thread, every chunk after the first
            // re-delivers the previous 128-frame quantum first (same samples, same frame stamp)
            const rq = opts.replayQuantum && next >= 128 ? 128 : 0;
            const dd = rq ? buf.slice(next - rq, Math.min(nFrames, next + CAPTURE_CHUNK_FRAMES)) : d;
            if (!skip) port.postMessage({ type: 'chunk', frame: startFrame + next - rq, data: dd }, [dd.buffer]);
            next += CAPTURE_CHUNK_FRAMES;
          }
          if (next >= nFrames) { resolve(); return; }
          setTimeout(timed(tick), Math.max(1, Math.min(50, CAPTURE_CHUNK_FRAMES / fs / speed * 1000)));
        };
        setTimeout(timed(tick), 0);
      });
      // CL-1: end() stops this capture now (abort paths), nothing more is posted
      return { done, end() { if (!ended) { ended = true; try { port.close?.(); } catch { /* closed */ } resolveOuter?.(); } } };
    },
    /** CL-1: end a capture early (same as capture(...).end()). */
    endCapture(cap) { cap?.end?.(); },
    /** Test hook (CL-1): number of captures still running. */
    get activeCaptureCount() { return activeCaptures.size; },

    /**
     * Live-analysis port: real-time-rate simulated mic (room noise + the playing buffers scaled by each channel's gain,
     * no room convolution — indicative only), chunks of 4096 frames on the sim's own continuous live clock.
     */
    livePort() {
      if (!open) throw new SafetyError('not-open', 'adapter not open');
      if (opts.liveStream === 'audio') return audioClockLivePort();
      const { port1, port2 } = new MessageChannel();
      let frame = 0, closed = false;
      const nz = cfg.noise ? Math.pow(10, cfg.noise.rmsDbfs / 20) : 0;
      let seed = 12345;
      const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff - 0.5; };
      const timer = setInterval(() => {
        if (closed || !open) { clearInterval(timer); return; }
        const n = CAPTURE_CHUNK_FRAMES, d = new Float32Array(n), pb = playback && !playback.finished ? playback : null;
        const r0 = pb ? nowFrame() - pb.startFrame : 0;
        if (pb && r0 + n > 0) for (const b of pb.program.buffers.values()) needFrames(b, r0 + n);   // lazy layout buffers
        for (let i = 0; i < n; i++) {
          let v = nz * rnd() * 3.46;                                    // uniform → RMS ≈ nz
          if (pb) for (const [out, b] of pb.program.buffers) {
            const j = r0 + i;
            if (j >= 0 && j < b.length) v += b[j] * (cfg.channels?.[out]?.gain ?? 1) * pbGainAt(pb, j);
          }
          d[i] = v;
        }
        port2.postMessage({ type: 'chunk', frame, data: d }, [d.buffer]);
        frame += n;
      }, Math.round(CAPTURE_CHUNK_FRAMES / fs * 1000));
      port1.addEventListener?.('close', () => { closed = true; });
      liveTimers.add(() => { closed = true; clearInterval(timer); port2.close(); });
      return port1;
    },

    /**
     * §13.2 programme input (analysis only) in the sim: a generated stereo programme (opts.programme = { levelDbfs (−20),
     * color 'pink'|'white', seed }) per selected channel, chunks at real-time rate on the adapter clock. Never feeds the
     * ladder or the watchdog; nothing of it reaches the output.
     */
    async openProgrammeInput({ inputId, channels = [0] } = {}) {
      if (!open) throw new SafetyError('not-open', 'adapter not open');
      if (prog) throw new Error('programme input already open');
      const inp = devices.inputs.find((d) => d.id === inputId);
      if (!inp) throw new SafetyError('input-not-verified', 'programme input not found (no fallback)');
      const r = programmeInputAllowed(governor.policy, { id: inputId, label: inp.label }, channels, { id: open.inp.id, label: open.inp.label, channel: open.micChannel }, { id: open.out.id, label: open.out.label });
      if (r.why) throw new SafetyError(r.code, r.why);
      const shared = inputId === open.inp.id, need = Math.max(...channels, shared ? open.micChannel : 0) + 1, have = opts.inputChannels ?? 2;
      if (need > have) throw new SafetyError('input-channels-unavailable', `the device delivers ${have} channel(s), the selection needs ${need}`);
      prog = { channels: [...channels], ports: new Set(), info: { label: inp.label, deviceId: inputId, channels: [...channels], ownOutput: r.ownOutput, sharedWithMic: shared,
               sampleRate: fs, settings: { channelCount: have }, graph: { outputs: 0 } } };
      emit('state', 'programme-open');
      return structuredClone(prog.info);
    },
    get programmeInfo() { return prog ? structuredClone(prog.info) : null; },
    programmePort() {
      if (!prog) throw new SafetyError('programme-not-open', 'no programme input open');
      const { port1, port2 } = new MessageChannel();
      const pc = opts.programme ?? {}, amp = Math.pow(10, (pc.levelDbfs ?? -20) / 20), chans = prog.channels;
      const gens = chans.map((c) => pinkGen((pc.seed ?? 31) + 7 * c, pc.color ?? 'pink'));
      let frame = nowFrame(), closed = false;
      const timer = setInterval(() => {
        if (closed || !open || !prog) { clearInterval(timer); return; }
        const n = CAPTURE_CHUNK_FRAMES, data = gens.map((g) => { const d = new Float32Array(n); for (let i = 0; i < n; i++) d[i] = amp * g(); return d; });
        port2.postMessage({ type: 'chunk', frame, data: data[0], channels: data }, data.map((d) => d.buffer));
        frame += n;
      }, Math.round(CAPTURE_CHUNK_FRAMES / fs * 1000));
      const stop = () => { closed = true; clearInterval(timer); port2.close(); };
      prog.ports.add(stop); liveTimers.add(stop);
      return port1;
    },
    closeProgrammeInput() {
      if (!prog) return;
      for (const stop of prog.ports) stop();
      prog = null; emit('state', 'programme-closed');
    },
    /** Test hook: the programme device disappears → 'programme-input-lost', NO stopAll (nothing of it plays). */
    simulateProgrammeLoss() { adapter.closeProgrammeInput(); emit('error', { code: 'programme-input-lost', message: 'programme input device lost' }); },

    meter(cb) {
      meters.add(cb);
      const t = setInterval(() => cb({ rmsDbfs: cfg.noise ? cfg.noise.rmsDbfs : -120, peakDbfs: cfg.noise ? cfg.noise.rmsDbfs + 10 : -120 }), 100);
      return () => { clearInterval(t); meters.delete(cb); };
    },
    /**
     * E-94 v1.95 (AD §91): a COHERENT rule-(c) stop decided by the engine's position check / PS-1 (position-watch.js) —
     * the same latched path as a watchdog trip: stop now, disarm, every ladder handle stale, 'watchdog-tripped' error.
     * Only stops, never starts or raises anything; unknown reasons are refused. → true if a running program was stopped.
     */
    tripCoherent(reason, message) {
      if (!COHERENT_TRIP_REASONS.includes(reason)) throw new SafetyError('trip-reason', `unknown coherent trip reason ${reason}`);
      const ch = playback?.chain;
      if (!ch || ch.finished || ch.stopped) return false;
      const f = nowFrame();
      playInfo.tripFrame = f; playInfo.tripReason = reason;
      stopChain(ch, f);
      governor.disarm(`watchdog-${reason}`);                             // AD EF-1/KS-1: the governor keeps the attestation for checks-stalled
      token = Object.freeze({ session: 'sim', after: reason });
      emit('error', { code: 'watchdog-tripped', reason, message: message ?? `acoustic watchdog tripped: ${reason} (E-94)` });
      return true;
    },
    stopAll() { governor.clearChainAttestation('stop'); if (playback && !playback.chain.finished) stopChain(playback.chain); },   // D-056: STOP resets attestations
    on(ev, cb) { listeners[ev].add(cb); return () => listeners[ev].delete(cb); },
  };
  governor.bindActivity(() => adapter.isPlaying);
  // like the WebAudio adapter: a disarm (topology change, watchdog, checklist) stops everything and renews the session
  // token, so ladder and continuation handles of the old state are stale
  governor.on((e) => {
    if (e.type === 'disarmed' && open) { adapter.stopAll(); if (!String(e.reason).startsWith('watchdog-')) token = Object.freeze({ session: 'sim', after: e.reason }); } });
  return adapter;
}
