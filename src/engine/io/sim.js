// Simulated-room adapter (architecture §3.1): same interface as the WebAudio adapter, virtual clock faster than real
// time, output through a SimRoom. Pure JS (no DOM/WebAudio); works in Node and the browser. Capture chunks go to a
// MessagePort exactly like the capture worklet's, so the engine worker path is identical.

import { SafetyGovernor, programGainAt } from './adapter.js';
import { resolveLadderExpectation } from '../ladder.js';
import { micInputAllowed } from './safety-policy.js';
import { Watchdog } from './watchdog.js';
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
  let quiet = null;
  const quietRoom = () => (quiet ??= new SimRoom({ ...cfg, noise: undefined }, fs));
  const governor = opts.governor ?? new SafetyGovernor();
  const speed = opts.speed ?? 50;
  const listeners = { state: new Set(), error: new Set(), devicechange: new Set() };
  const emit = (ev, x) => { for (const cb of listeners[ev]) cb(x); };
  const devices = { inputs: [{ id: 'sim-in', label: opts.inputLabel ?? 'Sim mic (UMIK-1 model)' }],
                    outputs: [{ id: 'sim-out', label: opts.outputLabel ?? 'BlackHole 16ch' }] };   // passes the strict label rule (D-026)
  let open = null, t0Real = 0, playback = null, outputTap = null, playInfo = null, playSeq = 0;
  let token = null;                                                    // WD-1 session token: new per open(), renewed on trip
  const history = [];                                                   // recent playbacks (a capture renders the ones it belongs to)
  const liveTimers = new Set();

  /**
   * E-14b in the sim: the same Watchdog as the gate, fed in virtual time with an estimate of the mic for this playback
   * (128-frame quanta; indicative — no room convolution). cfg.loudStep = { atS, db } raises the mic by db from atS after the playback start (tests).
   * A trip stops the playback (50 ms ramp), disarms the governor and emits 'error' { code: 'watchdog-tripped', reason }.
   */
  function startWatchdog(pb, expected) {
    const wd = new Watchdog(fs), Q = 128, n = pb.durationFrames;
    wd.arm(pb.startFrame / fs); wd.expect(expected);
    // cheap mic estimate per quantum (no room convolution, so it never stalls the event loop like a full render would):
    // Σ_out buffer · channel gain · fade + room-noise power; loudStep multiplies it from atS on
    let q = 0;
    const bufs = [...pb.program.buffers].map(([out, b]) => [b, cfg.channels?.[out]?.gain ?? (cfg.channels?.[out] ? 1 : 0)]);
    const noiseMs = cfg.noise ? Math.pow(10, cfg.noise.rmsDbfs / 10) : 0;
    const step = cfg.loudStep ? { at: Math.round(cfg.loudStep.atS * fs), g: Math.pow(10, cfg.loudStep.db / 20) } : null;
    const tick = () => {
      if (pb.finished || !open) return;
      const upTo = Math.min(n, nowFrame() - pb.startFrame);
      while ((q + 1) * Q <= upTo) {
        let ss = 0, pk = 0;
        for (let i = q * Q; i < (q + 1) * Q; i++) {
          let v = 0; for (const [b, gc] of bufs) v += b[i] * gc;
          v *= programGainAt(pb.program, i) * (step && i >= step.at ? step.g : 1);
          ss += v * v; const a = Math.abs(v); if (a > pk) pk = a;
        }
        ss += noiseMs * Q;
        q++;
        const r = wd.quantum(ss, pk, Q, (pb.startFrame + q * Q) / fs);
        if (r) {
          const f = pb.startFrame + q * Q;
          playInfo.tripFrame = f; playInfo.tripReason = r;
          pb.stop(); pb.stopFrame = f;                                   // the trip frame on the virtual audio clock
          governor.disarm(`watchdog-${r}`);
          token = Object.freeze({ session: 'sim', after: r });            // a trip invalidates every ladder handle
          emit('error', { code: 'watchdog-tripped', reason: r, message: `acoustic watchdog tripped: ${r} (E-14b)` });
          return;
        }
      }
      if (q * Q < n) setTimeout(tick, Math.max(1, Math.min(50, 1024 / fs / speed * 1000)));
    };
    setTimeout(tick, 0);
  }
  const meters = new Set();

  const nowFrame = () => (open ? Math.floor((Date.now() - t0Real) / 1000 * speed * fs) : 0);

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
      const pb = history[history.length - 1];
      if (!pb) return 0;
      const i = f - pb.startFrame;
      let g = programGainAt(pb.program, i);
      if (pb.stopFrame != null && f >= pb.stopFrame) g *= Math.max(0, 1 - (f - pb.stopFrame) / Math.round(GATE_FADE_MS / 1000 * fs));
      return g;
    },
    get openInfo() { return open?.info ?? null; },
    nowFrame,
    async listDevices() { return structuredClone(devices); },
    async open({ outputId = 'sim-out', inputId = 'sim-in' } = {}) {
      const out = devices.outputs.find((d) => d.id === outputId), inp = devices.inputs.find((d) => d.id === inputId);
      if (!out) throw new SafetyError('sink-not-verified', `output ${outputId} not found (no fallback)`);
      if (!inp) throw new SafetyError('input-not-verified', `input ${inputId} not found`);
      const why = micInputAllowed(governor.policy, { id: inputId, label: inp.label }, { id: outputId, label: out.label });   // WD-2
      if (why) throw new SafetyError('input-not-allowed', why);
      t0Real = Date.now();
      token = Object.freeze({ session: 'sim' });
      open = { out, inp, deviceKey: `sim|${outputId}|${inputId}`, info: {
        sampleRate: fs, maxOutChannels: opts.maxOutChannels ?? 16, outputLabel: out.label, inputLabel: inp.label,
        inputSettings: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, sampleRate: opts.micSampleRate ?? fs, channelCount: 1 },
        baseLatencyS: 0, outputLatencyS: 0, rawInputOk: true, deviceKey: `sim|${outputId}|${inputId}` } };
      emit('state', 'open');
      return open.info;
    },
    async close() {
      adapter.stopAll(); governor.disarm('adapter-close'); token = null;
      for (const stop of liveTimers) stop(); liveTimers.clear();
      open = null; emit('state', 'closed');
    },
    deviceKey() { return open?.deviceKey ?? null; },

    play(program, { startFrame, ladder } = {}) {
      if (!open) throw new SafetyError('not-open', 'adapter not open');
      const checked = governor.check(program, { outputLabel: open.out.label, deviceKey: open.deviceKey, maxOutChannels: open.info.maxOutChannels });
      const expected = resolveLadderExpectation(ladder, checked, adapter);   // WD-1: computed here, never by the caller
      // SP-9/SP-11: schedule only private copies of the governor's regenerated buffers
      program = { ...checked, buffers: new Map([...checked.buffers].map(([k, v]) => [k, Float32Array.from(v)])) };
      if (playback && !playback.finished) throw new SafetyError('busy', 'already playing');
      outputTap = checked;
      const start = startFrame ?? nowFrame() + Math.round(0.3 * fs);
      let resolveDone;
      const pb = {
        seq: ++playSeq, startFrame: start, durationFrames: program.playFrames, program, stopFrame: null, finished: false,
        done: new Promise((r) => { resolveDone = r; }),
        stop() { if (!pb.finished && pb.stopFrame === null) { pb.stopFrame = Math.max(start, nowFrame()); finish('stopped'); } },
      };
      const finish = (how) => { if (!pb.finished) { pb.finished = true; clearTimeout(pb.timer); emit('state', 'idle'); resolveDone(how); } };
      const endFrame = start + program.playFrames;
      pb.timer = setTimeout(() => finish('ended'), Math.max(0, (endFrame - nowFrame()) / fs / speed * 1000));
      playback = pb;
      history.push(pb); if (history.length > 8) history.shift();
      outputTap = checked;                                             // QE Q-PROV: exactly the regenerated program
      playInfo = { startFrame: start, get stopFrame() { return pb.stopFrame; }, tripFrame: null, tripReason: null };
      startWatchdog(pb, expected);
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
      // BUG-013/BUG-008: a capture belongs to the playbacks that were running when it was created or started after it —
      // never to an earlier, already finished (e.g. Esc-stopped level check) playback.
      const seqAtCreate = playSeq, activeAtCreate = new Set(history.filter((p) => !p.finished).map((p) => p.seq));
      const mine = () => history.filter((p) => (p.seq > seqAtCreate || activeAtCreate.has(p.seq)) && p.startFrame < end && p.startFrame + p.durationFrames > startFrame);
      const done = new Promise((resolve) => {
        // BUG-016: stream in VIRTUAL real time. The mic signal is rendered once, on the first tick after creation (by then
        // the measurement's playback is scheduled), and posted chunk by chunk as the virtual clock passes each chunk end,
        // so interim events (D-040) arrive during the run. A stop of one of its playbacks → gap (abort), as before.
        let mic = null, next = 0, pbsAtRender = null;
        const render = () => {
          pbsAtRender = mine();
          return mixFor(pbsAtRender);
        };
        const mixFor = (pbs) => {
          let m = null;
          for (const pb of (pbs.length ? pbs : [null])) {
            const bufs = pb ? pb.program.buffers : new Map(), r0 = pb ? startFrame - pb.startFrame : 0;
            const gain = (i) => (pb ? programGainAt(pb.program, i) : 0);
            const part = (m ? quietRoom() : room).render(bufs, r0, nFrames, gain);
            if (!m) m = part; else for (let i = 0; i < nFrames; i++) m[i] += part[i];
          }
          return m;
        };
        const dropAt = opts.dropChunkAtS != null ? Math.round(opts.dropChunkAtS * fs) : null;
        const tick = () => {
          const pbs = mine();
          const stopped = pbs.find((p) => p.stopFrame != null && p.stopFrame < end);
          if (stopped && nowFrame() >= stopped.stopFrame) { port.postMessage({ type: 'gap', frame: nowFrame(), reason: 'stopped' }); resolve(); return; }
          if (!mic) mic = render();
          const pb0 = pbsAtRender[0] ?? null;
          while (next < nFrames && startFrame + Math.min(nFrames, next + CAPTURE_CHUNK_FRAMES) <= nowFrame()) {
            const d = mic.slice(next, Math.min(nFrames, next + CAPTURE_CHUNK_FRAMES));
            const skip = dropAt !== null && pb0 && startFrame + next - pb0.startFrame <= dropAt && dropAt < startFrame + next - pb0.startFrame + d.length;
            if (!skip) port.postMessage({ type: 'chunk', frame: startFrame + next, data: d }, [d.buffer]);
            next += CAPTURE_CHUNK_FRAMES;
          }
          if (next >= nFrames) { resolve(); return; }
          setTimeout(tick, Math.max(1, Math.min(50, CAPTURE_CHUNK_FRAMES / fs / speed * 1000)));
        };
        setTimeout(tick, 0);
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
