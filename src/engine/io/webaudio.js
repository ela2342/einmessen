// WebAudio adapter (architecture §3.1, engine-spec §1.4/§2.1). BROWSER ONLY, but Node-importable: nothing touches
// window/WebAudio until createWebAudioAdapter() / open() is called.
//
// Safety properties (D-007, D-011, D-014, AD A-1/A-2/A-12/A-13/A-14):
// - open() refuses unless ctx.sinkId === outputId AND the device label passes the policy; NEVER falls back to the
//   default output. Single-instance lock 'einmessen-audio' (a second tab can't open audio).
// - Graph: source → master gain → gate worklet → destination. The gate is the ONLY input of destination. The capture
//   worklet has numberOfOutputs 0 (no path to the destination at all).
// - Gate = dead-man switch on the audio thread: heartbeat every 50 ms; none for 200 ms → 50 ms fade, latched. A
//   heartbeat trip disarms the governor (the checklist must be completed again). stopAll() sends STOP (fade, latched);
//   the next explicit play() re-opens the gate only while the governor is still armed.
// - Every play() goes through governor.check() on the finished buffers; source.stop() is scheduled when it starts.
// - Hidden tab, pagehide, context state ≠ running (not initiated by us), mic track ended, device change → stopAll().

import { SafetyGovernor } from './adapter.js';
import { resolveLadderExpectation } from '../ladder.js';
import { SafetyError } from './safety-error.js';
import { outputLabelAllowed, isDeployablePolicy, micInputAllowed } from './safety-policy.js';
import { assertAdapterAllowed } from './audio-mode.js';
import { GATE_HEARTBEAT_MS, GATE_PROCESSOR_NAME, CAPTURE_PROCESSOR_NAME, GATE_FADE_MS } from './gate-constants.js';

const FS = 48000;
const T_STOP = GATE_FADE_MS / 1000;

async function acquireLock(name) {
  if (!navigator.locks?.request) throw new SafetyError('audio-lock', 'Web Locks API unavailable: cannot guarantee a single audio instance');
  let release;
  const acquired = await new Promise((resolveAcquired) => {
    navigator.locks.request(name, { ifAvailable: true }, (lock) => {
      if (!lock) { resolveAcquired(false); return undefined; }
      resolveAcquired(true);
      return new Promise((r) => { release = r; });
    }).catch(() => resolveAcquired(false));
  });
  if (!acquired) throw new SafetyError('audio-locked', 'audio is open in another tab (einmessen-audio lock)');
  return () => release?.();
}

/** opts: { governor } (required in practice: the UI's governor holding the active policy). */
export function createWebAudioAdapter(opts = {}) {
  assertAdapterAllowed('webaudio');                                    // ?audio=live only (AD §17), before anything else
  const governor = opts.governor ?? new SafetyGovernor();
  const listeners = { state: new Set(), error: new Set(), devicechange: new Set() };
  const emit = (ev, x) => { for (const cb of listeners[ev]) { try { cb(x); } catch (e) { console.error(e); } } };
  let s = null;                 // open state
  let playing = null;
  let suspendingByUs = false;

  function teardownGlobal() {
    if (!s) return;
    document.removeEventListener('visibilitychange', s.onVisibility);
    window.removeEventListener('pagehide', s.onPageHide);
    navigator.mediaDevices.removeEventListener('devicechange', s.onDeviceChange);
    clearInterval(s.heartbeat);
  }

  const adapter = {
    kind: 'webaudio', governor,
    get openInfo() { return s?.info ?? null; },
    get graph() { return s?.graphInfo ?? null; },
    deviceKey() { return s?.deviceKey ?? null; },
    /** WD-1: identity of this audio session (new per open(); renewed on device loss, context interruption, gate trips). */
    get sessionToken() { return s?.token ?? null; },
    nowFrame() { return s ? Math.round(s.ctx.currentTime * FS) : 0; },

    async listDevices() {
      const devs = await navigator.mediaDevices.enumerateDevices();
      return { inputs: devs.filter((d) => d.kind === 'audioinput').map((d) => ({ id: d.deviceId, label: d.label })),
               outputs: devs.filter((d) => d.kind === 'audiooutput').map((d) => ({ id: d.deviceId, label: d.label })) };
    },

    async open({ outputId, inputId } = {}) {
      assertAdapterAllowed('webaudio');                                // re-checked before any AudioContext/getUserMedia/enumerateDevices
      if (s) throw new Error('adapter already open');
      const policy = governor.policy;                                 // remembered: play() refuses if it changes (SP-1)
      if (!isDeployablePolicy(policy)) throw new SafetyError('policy-not-deployable', 'only the strict policy or the owner unlock file may drive real audio output');
      if (!outputId || outputId === 'default') throw new SafetyError('sink-not-verified', 'an explicit output device is required (no default output)');
      // WD-2: the measurement mic must be chosen explicitly (no default-input fallback)
      if (!inputId || inputId === 'default') throw new SafetyError('input-required', 'an explicit measurement-mic input is required (no default input)');
      const release = await acquireLock('einmessen-audio');
      let ctx = null, stream = null;
      try {
        const { outputs, inputs } = await adapter.listDevices();
        const out = outputs.find((d) => d.id === outputId);
        const inp = inputs.find((d) => d.id === inputId);
        if (!inp) throw new SafetyError('input-not-verified', 'measurement-mic input not found (no fallback)');
        const why = micInputAllowed(policy, { id: inputId, label: inp.label }, out ? { id: outputId, label: out.label } : null);
        if (why) throw new SafetyError('input-not-allowed', why);
        if (!out) throw new SafetyError('sink-not-verified', 'output device not found (no fallback)');
        if (!outputLabelAllowed(governor.policy, out.label)) throw new SafetyError('output-not-allowed', `output "${out.label}" not allowed by the ${governor.policy.kind} policy`);
        try { ctx = new AudioContext({ sampleRate: FS, latencyHint: 'playback', sinkId: outputId }); }
        catch (e) { throw new SafetyError('sink-not-verified', `AudioContext with sinkId failed (${e.message}); refusing (no fallback)`); }
        if (ctx.sinkId !== outputId) throw new SafetyError('sink-not-verified', `context plays to "${ctx.sinkId || 'default'}", not the selected output; refusing`);
        if (ctx.sampleRate !== FS) throw new SafetyError('sample-rate', `AudioContext runs at ${ctx.sampleRate} Hz, need 48000 (E-02)`);
        const maxOut = ctx.destination.maxChannelCount;
        if (policy.requiredMaxChannelCount != null && maxOut !== policy.requiredMaxChannelCount)
          throw new SafetyError('channel-count', `output reports ${maxOut} channels, the ${policy.kind} policy requires ${policy.requiredMaxChannelCount} (D-026)`);
        const nOut = Math.min(maxOut, Math.max(...governor.policy.channels) + 1);
        ctx.destination.channelCount = nOut;
        ctx.destination.channelCountMode = 'explicit';
        ctx.destination.channelInterpretation = 'discrete';
        // mic: raw (E-16)
        stream = await navigator.mediaDevices.getUserMedia({ audio: {
          deviceId: inputId ? { exact: inputId } : undefined, echoCancellation: false, noiseSuppression: false,
          autoGainControl: false, channelCount: { ideal: 1 }, sampleRate: FS } });
        const track = stream.getAudioTracks()[0], st = track.getSettings();
        // WD-2 (AD §22): under the policy's micInputRule an unreported deviceId counts as unverified
        if ((st.deviceId === undefined && policy.micInputRule.requireVerifiedDeviceId) || (st.deviceId !== undefined && st.deviceId !== inputId))
          throw new SafetyError('input-not-verified', `the opened mic (${st.deviceId ?? 'unreported'}) is not verifiably the selected input`);
        // SP-6: the three processing flags must be REPORTED as false (absent/unknown → refuse). E-16 v1.9: no mic rate
        // constraint (a differing rate → warning 'mic-resampled' on the measurement).
        const rawInputOk = st.echoCancellation === false && st.noiseSuppression === false && st.autoGainControl === false;
        if (!rawInputOk) throw new SafetyError('raw-input-not-confirmed', `input processing not off or rate ≠ 48 kHz: ${JSON.stringify(st)}`);
        await ctx.audioWorklet.addModule(new URL('./gate-worklet.js', import.meta.url));
        await ctx.audioWorklet.addModule(new URL('./capture-worklet.js', import.meta.url));
        const disc = { channelCount: nOut, channelCountMode: 'explicit', channelInterpretation: 'discrete' };
        const master = new GainNode(ctx, { gain: 0, ...disc });
        const gate = new AudioWorkletNode(ctx, GATE_PROCESSOR_NAME, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [nOut], ...disc });
        master.connect(gate);
        gate.connect(ctx.destination);                                // the ONLY input of destination
        const micSrc = new MediaStreamAudioSourceNode(ctx, { mediaStream: stream });
        const capture = new AudioWorkletNode(ctx, CAPTURE_PROCESSOR_NAME, { numberOfInputs: 1, numberOfOutputs: 0,
          channelCount: Math.max(1, st.channelCount ?? 1), channelCountMode: 'explicit', channelInterpretation: 'discrete' });
        micSrc.connect(capture);                                      // no output → no route to destination (E-15)
        { // E-14b: dedicated capture → gate channel for the acoustic watchdog (audio thread to audio thread)
          const { port1, port2 } = new MessageChannel();
          capture.port.postMessage({ type: 'watchdog-port', port: port1 }, [port1]);
          gate.port.postMessage({ type: 'watchdog-port', port: port2 }, [port2]);
        }
        const analyser = new AnalyserNode(ctx, { fftSize: 4096, channelCount: 1, channelCountMode: 'explicit' });
        micSrc.connect(analyser);                                     // analyser is a sink, not connected onwards
        const outLabel = out.label;
        const inLabel = (await adapter.listDevices()).inputs.find((d) => d.id === st.deviceId)?.label ?? track.label;
        const deviceKey = `${outputId}|${st.deviceId ?? inputId ?? ''}|${ctx.sinkId}`;
        const token = Object.freeze({ session: deviceKey, opened: Date.now() });
        s = { ctx, stream, track, master, gate, capture, analyser, release, nOut, deviceKey, policy, token,
              graphInfo: { destinationInputs: ['gate'], captureOutputs: capture.numberOfOutputs, gateOutputs: gate.numberOfOutputs },
              info: { sampleRate: ctx.sampleRate, maxOutChannels: maxOut, usedOutChannels: nOut, inputSettings: st,
                      baseLatencyS: ctx.baseLatency ?? 0, outputLatencyS: ctx.outputLatency ?? 0, rawInputOk,
                      outputLabel: outLabel, inputLabel: inLabel, deviceKey } };
        // heartbeat (main thread → audio thread)
        s.heartbeat = setInterval(() => s?.gate.port.postMessage({ type: 'heartbeat' }), GATE_HEARTBEAT_MS);
        gate.port.onmessage = ({ data }) => {
          if (data?.type !== 'tripped') return;
          if (data.reason === 'heartbeat-missed') {
            governor.disarm('gate-heartbeat-missed');
            adapter.stopAll();
            emit('error', { code: 'gate-tripped', message: 'output gate muted: main thread unresponsive (heartbeat missed)' });
          } else if (String(data.reason).startsWith('watchdog:')) {
            const reason = data.reason.slice(9);
            governor.disarm(`watchdog-${reason}`);                     // latched: the checklist must be completed again
            if (s) s.token = Object.freeze({ session: s.deviceKey, after: reason });   // every ladder handle is now stale
            adapter.stopAll();
            emit('error', { code: 'watchdog-tripped', reason, message: `acoustic watchdog tripped: ${reason} (E-14b)` });
          }
        };
        const offGov = governor.on((e) => { if (e.type === 'disarmed') { s?.gate.port.postMessage({ type: 'disarm' }); adapter.stopAll(); if (s) s.token = Object.freeze({ session: s.deviceKey, after: e.reason }); } });
        s.offGov = offGov;
        ctx.onstatechange = () => {
          emit('state', ctx.state);
          if (ctx.state !== 'running' && !suspendingByUs && ctx.state !== 'closed') {
            governor.disarm(`context-${ctx.state}`); adapter.stopAll();
            emit('error', { code: 'aborted', message: `audio context ${ctx.state}` });
          }
        };
        track.onended = () => { adapter.stopAll(); emit('error', { code: 'capture-gap', message: 'microphone track ended' }); };
        s.onVisibility = () => { if (document.visibilityState === 'hidden') { adapter.stopAll(); emit('error', { code: 'aborted', message: 'tab hidden' }); } };
        s.onPageHide = () => adapter.stopAll();
        s.onDeviceChange = async () => {
          const { outputs: o2 } = await adapter.listDevices();
          if (!o2.some((d) => d.id === outputId)) { governor.disarm('device-lost'); adapter.stopAll(); emit('error', { code: 'aborted', message: 'output device lost' }); }
          emit('devicechange', null);
        };
        document.addEventListener('visibilitychange', s.onVisibility);
        window.addEventListener('pagehide', s.onPageHide);
        navigator.mediaDevices.addEventListener('devicechange', s.onDeviceChange);
        if (ctx.state !== 'running') { suspendingByUs = true; await ctx.resume(); suspendingByUs = false; }
        emit('state', 'open');
        return s.info;
      } catch (e) {
        stream?.getTracks().forEach((t) => t.stop());
        try { await ctx?.close(); } catch { /* ignore */ }
        release();
        s = null;
        throw e;
      }
    },

    async close() {
      if (!s) return;
      adapter.stopAll();
      governor.disarm('adapter-close');
      teardownGlobal();
      s.offGov?.();
      s.capture.port.postMessage({ type: 'end', role: 'live' });
      s.stream.getTracks().forEach((t) => t.stop());
      const { ctx, release } = s;
      s = null;
      try { await ctx.close(); } finally { release(); }
      emit('state', 'closed');
    },

    play(program, { startFrame, ladder } = {}) {
      if (!s) throw new SafetyError('not-open', 'adapter not open');
      if (governor.policy !== s.policy || !isDeployablePolicy(governor.policy)) throw new SafetyError('policy-changed', 'safety policy changed since open(); refusing');
      program = governor.check(program, { outputLabel: s.info.outputLabel, deviceKey: s.deviceKey, maxOutChannels: s.info.maxOutChannels });   // SP-9: only the governor's program
      const expected = resolveLadderExpectation(ladder, program, adapter);   // WD-1: computed here from the regenerated plan
      if (playing) throw new SafetyError('busy', 'already playing');
      const { ctx, master, gate, nOut } = s;
      const n = program.playFrames;
      const buf = new AudioBuffer({ length: n, numberOfChannels: nOut, sampleRate: FS });   // zero-initialised: unselected channels stay exactly 0
      for (const [out, data] of program.buffers) buf.copyToChannel(data, out);
      const t0 = (startFrame ?? Math.round((ctx.currentTime + 0.3) * FS)) / FS;
      if (t0 < ctx.currentTime + 0.05) throw new SafetyError('late', 'start time is too close; refusing to start without the fade');
      const src = new AudioBufferSourceNode(ctx, { buffer: buf, channelCount: nOut, channelCountMode: 'explicit', channelInterpretation: 'discrete' });
      src.connect(master);
      const g = master.gain, fd = program.fade, end = t0 + n / FS;
      g.cancelScheduledValues(0);
      g.setValueAtTime(0, t0);
      g.linearRampToValueAtTime(1, t0 + fd.fadeInEndFrame / FS);
      g.setValueAtTime(1, t0 + fd.fadeOutStartFrame / FS);
      g.linearRampToValueAtTime(0, end);
      gate.port.postMessage({ type: 'arm' });                    // explicit play by an armed operator re-opens the gate
      gate.port.postMessage({ type: 'expect', dbfs: expected });  // watchdog rule (c) for this playback (after arm: arm resets)
      src.start(t0);
      src.stop(end + 0.01);                                      // scheduled at start (E-10): ends even if JS hangs
      let resolveDone, stopped = false;
      const done = new Promise((r) => { resolveDone = r; });
      src.onended = () => { playing = null; src.disconnect(); emit('state', 'idle'); resolveDone(stopped ? 'stopped' : 'ended'); };
      playing = { src, stop: () => { stopped = true; rampDown(); } };
      emit('state', 'playing');
      return { startFrame: Math.round(t0 * FS), durationFrames: n, stop: () => playing?.stop(), done };
    },

    /** Live-analysis port (architecture §13.1): continuous mic chunks from the capture worklet until close(). */
    livePort() {
      if (!s) throw new SafetyError('not-open', 'adapter not open');
      const { port1, port2 } = new MessageChannel();
      s.capture.port.postMessage({ type: 'port', role: 'live', port: port2 }, [port2]);
      return port1;
    },

    capture(startFrame, nFrames, port) {
      if (!s) throw new SafetyError('not-open', 'adapter not open');
      s.capture.port.postMessage({ type: 'port', port, startFrame, endFrame: startFrame + nFrames }, [port]);
      const ctx = s.ctx;
      const done = new Promise((resolve) => {
        const t = setInterval(() => { if (!s || ctx.currentTime * FS >= startFrame + nFrames + 4096) { clearInterval(t); resolve(); } }, 100);
      });
      return { done };
    },

    meter(cb) {
      if (!s) throw new SafetyError('not-open', 'adapter not open');
      const a = s.analyser, x = new Float32Array(a.fftSize);
      const t = setInterval(() => {
        if (!s) return;
        a.getFloatTimeDomainData(x);
        let ss = 0, pk = 0; for (const v of x) { ss += v * v; pk = Math.max(pk, Math.abs(v)); }
        cb({ rmsDbfs: 10 * Math.log10(Math.max(ss / x.length, 1e-20)), peakDbfs: 20 * Math.log10(Math.max(pk, 1e-10)) });
      }, 100);
      return () => clearInterval(t);
    },

    /** Emergency stop (E-14): synchronous, idempotent, ≤ 50 ms ramp on the master gain AND gate STOP (audio thread). */
    stopAll() {
      if (!s) return;
      s.gate.port.postMessage({ type: 'stop', reason: 'stopAll' });
      rampDown();
    },
    on(ev, cb) { listeners[ev].add(cb); return () => listeners[ev].delete(cb); },
  };

  function rampDown() {
    if (!s) return;
    const now = s.ctx.currentTime, g = s.master.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + T_STOP);
    if (playing) { try { playing.src.stop(now + T_STOP + 0.01); } catch { /* already stopped */ } }
  }

  return adapter;
}
