// Simulated-room adapter (architecture §3.1): same interface as the WebAudio adapter, virtual clock faster than real
// time, output through a SimRoom. Pure JS (no DOM/WebAudio); works in Node and the browser. Capture chunks go to a
// MessagePort exactly like the capture worklet's, so the engine worker path is identical.

import { SafetyGovernor, programGainAt } from './adapter.js';
import { SafetyError } from './safety-error.js';
import { SimRoom, ROOMS } from './sim-room.js';
import { CAPTURE_CHUNK_FRAMES, GATE_FADE_MS } from './gate-constants.js';
import { assertAdapterAllowed } from './audio-mode.js';

/**
 * opts: { room: name | SimRoom config, governor, speed (virtual s per real s, default 50), outputLabel ('BlackHole 16ch'),
 *         inputLabel, dropChunkAtS (capture-gap injection, S11b), maxOutChannels (16), sampleRate (48000) }
 */
export function createSimAdapter(opts = {}) {
  assertAdapterAllowed('sim');                                         // ?audio=sim (or Node); refused on a live page
  const fs = opts.sampleRate ?? 48000;                                   // D-035: 44100 | 48000 | 96000
  const cfg = typeof opts.room === 'string' || opts.room === undefined ? ROOMS[opts.room ?? 'default'] : opts.room;
  if (!cfg) throw new Error(`unknown sim room ${opts.room}`);
  const room = new SimRoom(cfg, fs);
  const governor = opts.governor ?? new SafetyGovernor();
  const speed = opts.speed ?? 50;
  const listeners = { state: new Set(), error: new Set(), devicechange: new Set() };
  const emit = (ev, x) => { for (const cb of listeners[ev]) cb(x); };
  const devices = { inputs: [{ id: 'sim-in', label: opts.inputLabel ?? 'Sim mic (UMIK-1 model)' }],
                    outputs: [{ id: 'sim-out', label: opts.outputLabel ?? 'BlackHole 16ch' }] };   // passes the strict label rule (D-026)
  let open = null, t0Real = 0, playback = null, outputTap = null;
  const liveTimers = new Set();
  const meters = new Set();

  const nowFrame = () => (open ? Math.floor((Date.now() - t0Real) / 1000 * speed * fs) : 0);

  const adapter = {
    kind: 'sim', governor,
    /** Test hook (QE Q-PROV): the program actually scheduled by the last play(). */
    get outputTap() { return outputTap; },
    get openInfo() { return open?.info ?? null; },
    nowFrame,
    async listDevices() { return structuredClone(devices); },
    async open({ outputId = 'sim-out', inputId = 'sim-in' } = {}) {
      const out = devices.outputs.find((d) => d.id === outputId), inp = devices.inputs.find((d) => d.id === inputId);
      if (!out) throw new SafetyError('sink-not-verified', `output ${outputId} not found (no fallback)`);
      if (!inp) throw new Error(`input ${inputId} not found`);
      t0Real = Date.now();
      open = { out, inp, deviceKey: `sim|${outputId}|${inputId}`, info: {
        sampleRate: fs, maxOutChannels: opts.maxOutChannels ?? 16, outputLabel: out.label, inputLabel: inp.label,
        inputSettings: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, sampleRate: opts.micSampleRate ?? fs, channelCount: 1 },
        baseLatencyS: 0, outputLatencyS: 0, rawInputOk: true, deviceKey: `sim|${outputId}|${inputId}` } };
      emit('state', 'open');
      return open.info;
    },
    async close() {
      adapter.stopAll(); governor.disarm('adapter-close');
      for (const stop of liveTimers) stop(); liveTimers.clear();
      open = null; emit('state', 'closed');
    },
    deviceKey() { return open?.deviceKey ?? null; },

    play(program, { startFrame } = {}) {
      if (!open) throw new SafetyError('not-open', 'adapter not open');
      const checked = governor.check(program, { outputLabel: open.out.label, deviceKey: open.deviceKey, maxOutChannels: open.info.maxOutChannels });
      program = checked;                                              // SP-9: schedule only the governor's program
      if (playback && !playback.finished) throw new SafetyError('busy', 'already playing');
      outputTap = checked;
      const start = startFrame ?? nowFrame() + Math.round(0.3 * fs);
      let resolveDone;
      const pb = {
        startFrame: start, durationFrames: program.playFrames, program, stopFrame: null, finished: false,
        done: new Promise((r) => { resolveDone = r; }),
        stop() { if (!pb.finished && pb.stopFrame === null) { pb.stopFrame = Math.max(start, nowFrame()); finish('stopped'); } },
      };
      const finish = (how) => { if (!pb.finished) { pb.finished = true; clearTimeout(pb.timer); emit('state', 'idle'); resolveDone(how); } };
      const endFrame = start + program.playFrames;
      pb.timer = setTimeout(() => finish('ended'), Math.max(0, (endFrame - nowFrame()) / fs / speed * 1000));
      playback = pb;
      emit('state', 'playing');
      return { startFrame: pb.startFrame, durationFrames: pb.durationFrames, stop: pb.stop, done: pb.done };
    },

    /**
     * Render the mic signal for [startFrame, startFrame + nFrames) and post it as frame-stamped chunks on `port`
     * once the virtual clock has passed the end. Returns { done: Promise<void> }.
     */
    capture(startFrame, nFrames, port) {
      if (!open) throw new SafetyError('not-open', 'adapter not open');
      const end = startFrame + nFrames;
      const done = new Promise((resolve) => {
        const deliver = () => {
          const pb = playback;
          const bufs = pb ? pb.program.buffers : new Map();
          const r0 = pb ? startFrame - pb.startFrame : 0;
          const stopRel = pb?.stopFrame != null ? pb.stopFrame - pb.startFrame : null;
          const stopFade = Math.round(GATE_FADE_MS / 1000 * fs);
          const gain = (i) => {
            let g = pb ? programGainAt(pb.program, i) : 0;
            if (stopRel !== null && i >= stopRel) g *= Math.max(0, 1 - (i - stopRel) / stopFade);
            return g;
          };
          const mic = room.render(bufs, r0, nFrames, gain);
          const dropAt = opts.dropChunkAtS != null ? Math.round(opts.dropChunkAtS * fs) : null;
          for (let o = 0; o < nFrames; o += CAPTURE_CHUNK_FRAMES) {
            const d = mic.slice(o, Math.min(nFrames, o + CAPTURE_CHUNK_FRAMES));
            if (dropAt !== null && pb && startFrame + o - pb.startFrame <= dropAt && dropAt < startFrame + o - pb.startFrame + d.length) continue;
            port.postMessage({ type: 'chunk', frame: startFrame + o, data: d }, [d.buffer]);
          }
          resolve();
        };
        const wait = () => {
          const pb = playback;
          const stoppedEarly = pb?.stopFrame != null;
          if (nowFrame() >= end || stoppedEarly && nowFrame() >= pb.stopFrame) {
            if (stoppedEarly && nowFrame() < end) { port.postMessage({ type: 'gap', frame: nowFrame(), reason: 'stopped' }); resolve(); return; }
            deliver();
          } else setTimeout(wait, Math.min(200, Math.max(1, (end - nowFrame()) / fs / speed * 1000)));
        };
        wait();
      });
      return { done };
    },

    /**
     * Live-analysis port: real-time-rate simulated mic (room noise + the playing buffers scaled by each channel's gain,
     * no room convolution — indicative only), chunks of 4096 frames on the sim's own continuous live clock.
     */
    livePort() {
      if (!open) throw new SafetyError('not-open', 'adapter not open');
      const { port1, port2 } = new MessageChannel();
      let frame = 0, closed = false;
      const nz = cfg.noise ? Math.pow(10, cfg.noise.rmsDbfs / 20) : 0;
      let seed = 12345;
      const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff - 0.5; };
      const timer = setInterval(() => {
        if (closed || !open) { clearInterval(timer); return; }
        const n = CAPTURE_CHUNK_FRAMES, d = new Float32Array(n), pb = playback && !playback.finished ? playback : null;
        const r0 = pb ? nowFrame() - pb.startFrame : 0;
        for (let i = 0; i < n; i++) {
          let v = nz * rnd() * 3.46;                                    // uniform → RMS ≈ nz
          if (pb) for (const [out, b] of pb.program.buffers) {
            const j = r0 + i;
            if (j >= 0 && j < b.length) v += b[j] * (cfg.channels?.[out]?.gain ?? 1) * programGainAt(pb.program, j);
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

    meter(cb) {
      meters.add(cb);
      const t = setInterval(() => cb({ rmsDbfs: cfg.noise ? cfg.noise.rmsDbfs : -120, peakDbfs: cfg.noise ? cfg.noise.rmsDbfs + 10 : -120 }), 100);
      return () => { clearInterval(t); meters.delete(cb); };
    },
    stopAll() { if (playback && !playback.finished) playback.stop(); },
    on(ev, cb) { listeners[ev].add(cb); return () => listeners[ev].delete(cb); },
  };
  return adapter;
}
