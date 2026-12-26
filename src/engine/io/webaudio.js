// WebAudio adapter (architecture §3.1, engine-spec §1.4/§2.1). BROWSER ONLY, but Node-importable: nothing touches
// window/WebAudio until createWebAudioAdapter() / open() is called.
//
// Safety properties (D-007, D-011, D-014, AD A-1/A-2/A-12/A-13/A-14):
// - open() refuses unless ctx.sinkId === the chosen output's id (an OS-default alias resolved to its device, D-068); NEVER falls back to the
//   default output. Single-instance lock 'einmessen-audio' (a second tab can't open audio).
// - Graph (CC-1): src_i → g_i → master → gate worklet → destination. Each chunk pre-schedules its OWN fades and stop on
//   g_i; master stays at 1 and is used only for STOP/ramp-down. The gate is the ONLY input of destination. The capture
//   worklet has numberOfOutputs 0 (no path to the destination at all).
// - US-007 Extend (E-54, CC-2…CC-4): adapter-issued single-use continuation handles; one user action (transient user
//   activation) per Extend; the scheduled stop is never > 120 s ahead; the watchdog is not re-armed (WD-4).
// - Gate = dead-man switch on the audio thread: heartbeat every 50 ms; none for 200 ms → 50 ms fade, latched. A
//   heartbeat trip disarms the governor (the checklist must be completed again). stopAll() sends STOP (fade, latched);
//   the next explicit play() re-opens the gate only while the governor is still armed.
// - Every play() goes through governor.check() on the finished buffers; source.stop() is scheduled when it starts.
// - Hidden tab, pagehide, context state ≠ running (not initiated by us), mic track ended, device change → stopAll().
// - QE loopback mode (?audio=loopback, BUG-102): the SAME adapter with only its device ends replaced — the context has
//   sinkId { type: 'none' } (no output device), the gate feeds the simulated room (io/loopback-room.js) instead of
//   ctx.destination, and the room's output is the mic (no getUserMedia). Only the loopback test policy and the loopback
//   identities are accepted there; in live mode that policy is refused as non-deployable.

import { SafetyGovernor, liveTfProgram, MAX_DURATION_S, LIVE_TF_MIN_S, levelNowOf } from './adapter.js';
import { resolveLadderWatch, ladderConfirmation, ladderStepInfo } from '../ladder.js';
import { watchSpec } from './watchdog.js';
import { SafetyError } from './safety-error.js';
import { isDeployablePolicy, micInputAllowed, programmeInputAllowed, sampleRateAllowed, KNOWN_SAMPLE_RATES,
         isLoopbackPolicy, LOOPBACK_OUTPUT, LOOPBACK_INPUT, LOOPBACK_SAMPLE_RATE } from './safety-policy.js';
import { assertAdapterAllowed, audioMode } from './audio-mode.js';
import { createLoopbackRoom, loopbackRoomFromSearch, loopbackRoomLabel } from './loopback-room.js';
import { assertLiveVerifyAllowed } from './verify-gate.js';
import { GATE_WORKLET_URL, LAYOUT_PLAYER_WORKLET_URL, createGateNode, createChunkNodes, scheduleChunkAutomation, applyHold, holdMessage } from './webaudio-chunk.js';
import { playingEvent, notPlayingEvent } from './playing-event.js';
import { tEvent } from '../telemetry-bus.js';
import { GATE_HEARTBEAT_MS, CAPTURE_PROCESSOR_NAME, GATE_FADE_MS, CAPTURE_MIN_LEAD_S, COHERENT_TRIP_REASONS, WATCHDOG_IDLE_TAIL_S, MAX_STALE_QUANTA } from './gate-constants.js';

const T_STOP = GATE_FADE_MS / 1000;
const ALIASES = new Set(['default', 'communications']);
/** The chosen output entry; an alias ('default'/'communications') resolves to the concrete device of the same group. */
export function resolveAlias(outputs, id) {
  const chosen = outputs.find((d) => d.id === id);
  if (!chosen || !ALIASES.has(id)) return chosen;
  const real = outputs.filter((d) => !ALIASES.has(d.id) && chosen.groupId && d.groupId === chosen.groupId);
  return real.length === 1 ? real[0] : undefined;                      // not resolvable → 'output device not found' (no fallback)
}
/** Loopback mode (captured at module load like the audio mode itself). */
const LOOPBACK = audioMode() === 'loopback';
/** The policy may drive this adapter: live → deployable only; loopback → the loopback test policy only. */
const policyOk = (p) => (LOOPBACK ? isLoopbackPolicy(p) : isDeployablePolicy(p));
const continuations = new WeakMap();                                   // CC-2: handle → { chunk, used } (module-private)
let captureSeq = 0;                                                    // CL-1: measurement-stream ids (worklet 'end' by id)

/** Loopback: a stand-in for the mic MediaStream (the room is the mic): raw settings, the loopback input id, stop() a no-op. */
function loopbackStream(sampleRate) {
  const settings = Object.freeze({ deviceId: LOOPBACK_INPUT.id, channelCount: 1, sampleRate, echoCancellation: false, noiseSuppression: false, autoGainControl: false });
  const track = { kind: 'audio', label: LOOPBACK_INPUT.label, onended: null, getSettings: () => settings, stop() {} };
  return { getTracks: () => [track], getAudioTracks: () => [track] };
}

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
  // BUG-055 (D-035, architect §11.2): the session rate = the AudioContext's, set in open() (the device's own rate by
  // default), allowed by the policy's sampleRates; every program must match it (governor)
  let FS = 0;
  const listeners = { state: new Set(), error: new Set(), devicechange: new Set(), playing: new Set(), permissionchange: new Set(), held: new Set() };
  const emit = (ev, x) => { for (const cb of listeners[ev]) { try { cb(x); } catch (e) { console.error(e); } } };
  let s = null;                 // open state
  let playing = null;
  let suspendingByUs = false;
  let closedDeviceWatch = false, permissionWatch = false;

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
    /** true while any chunk is scheduled or sounding (Setup's room-noise capture refuses then). */
    get isPlaying() { return !!playing; },
    get graph() { return s?.graphInfo ?? null; },
    deviceKey() { return s?.deviceKey ?? null; },
    /**
     * D-059 telemetry (read-only): asks the gate for its state (answered on the next quantum) and returns the LAST answer —
     * { watchdog: { expectedDbfs, measuredDbfs, marginDb }, gate: { armed, tripped, peakLimitDbfs, atS } } | null.
     */
    telemetryProbe() {
      if (!s) return null;
      try { s.gate.port.postMessage({ type: 'probe' }); } catch { /* closed */ }
      const p = s.lastProbe; if (!p) return null;
      const db = (x) => (x > 0 ? 20 * Math.log10(x) : null), fin = (x) => (Number.isFinite(x) ? x : null);
      return { watchdog: { expectedDbfs: fin(p.expectDb), measuredDbfs: fin(p.measuredDb), marginDb: Number.isFinite(p.expectDb) && Number.isFinite(p.measuredDb) ? p.expectDb + 10 - p.measuredDb : null, relativeActive: p.relativeActive !== false },
               gate: { armed: !!p.armed, tripped: p.tripped || null, peakLimitDbfs: db(p.peakLimit), atS: fin(p.atS) } };
    },
    /** IC-2/IC-4: the output in use { deviceId: the context's current sinkId, label } (null when closed). */
    outputIdentity() {
      if (!s) return null;
      if (LOOPBACK) return Object.freeze({ deviceId: LOOPBACK_OUTPUT.id, label: s.info.outputLabel });
      const sk = s.ctx.sinkId; return Object.freeze({ deviceId: typeof sk === 'string' ? sk : '', label: s.info.outputLabel });
    },
    /** Loopback mode only: { room, outputs, unmodelled } of the simulated room; null in live mode or when closed. */
    // sinkNone: the OPEN context verifiably has no output device (ctx.sinkId.type === 'none', read now) — for the §109
    // agent-tick guard (AD PL-1): tickable in loopback only with this true, never in live mode (loopback is null there)
    get loopback() {
      if (!LOOPBACK) return null;
      if (!s) { const room = loopbackRoomFromSearch(globalThis.location?.search); return { room, label: room ? loopbackRoomLabel(room) : null, sinkNone: false }; }
      return { ...s.room.info, sinkNone: s.ctx.sinkId?.type === 'none' };
    },
    /** WD-1: identity of this audio session (new per open(); renewed on device loss, context interruption, gate trips). */
    get sessionToken() { return s?.token ?? null; },
    nowFrame() { return s ? Math.round(s.ctx.currentTime * FS) : 0; },

    /**
     * BUG-051: microphone permission without opening audio (no AudioContext, no output). The UI never calls getUserMedia
     * itself. → 'granted' | 'prompt' | 'denied' | 'unknown' (no Permissions API).
     */
    async permissionState() {
      if (LOOPBACK) return 'granted';                                     // no microphone in loopback mode
      try { const st = await navigator.permissions?.query?.({ name: 'microphone' }); return st?.state ?? 'unknown'; } catch { return 'unknown'; }
    },
    /** A short getUserMedia({ audio: true }); every track is stopped at once. → 'granted' | 'denied'. */
    async requestPermission() {
      assertAdapterAllowed('webaudio');
      if (LOOPBACK) return 'granted';
      try {
        const st = await navigator.mediaDevices.getUserMedia({ audio: true });
        st.getTracks().forEach((t) => t.stop());
        return 'granted';
      } catch (e) {
        if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') return 'denied';
        throw new SafetyError('input-not-verified', `microphone request failed: ${e?.name ?? ''} ${e?.message ?? e}`);
      }
    },

    async listDevices() {
      if (LOOPBACK) return { inputs: [{ ...LOOPBACK_INPUT }], outputs: [{ ...LOOPBACK_OUTPUT }] };   // the test identities only, no device access
      const devs = await navigator.mediaDevices.enumerateDevices();
      return { inputs: devs.filter((d) => d.kind === 'audioinput').map((d) => ({ id: d.deviceId, label: d.label })),
               outputs: devs.filter((d) => d.kind === 'audiooutput').map((d) => ({ id: d.deviceId, label: d.label, groupId: d.groupId ?? null })) };
    },

    /**
     * open({ outputId, inputId, micChannel, sampleRate: 'device' (default: the output device's own rate) | number (tests:
     * request exactly that rate) }). The rate must be one of the policy's sampleRates (strict: 48 kHz), else 'sample-rate'.
     */
    async open({ outputId, inputId, micChannel = 0, sampleRate = 'device' } = {}) {
      if (sampleRate !== 'device' && !KNOWN_SAMPLE_RATES.includes(sampleRate)) throw new SafetyError('sample-rate', `sampleRate must be 'device' or one of ${KNOWN_SAMPLE_RATES.join('/')}`);
      if (!(Number.isInteger(micChannel) && micChannel >= 0)) throw new SafetyError('input-channels-unavailable', 'micChannel must be an integer ≥ 0');
      assertAdapterAllowed('webaudio');                                // re-checked before any AudioContext/getUserMedia/enumerateDevices
      if (s) throw new Error('adapter already open');
      const policy = governor.policy;                                 // remembered: play() refuses if it changes (SP-1)
      if (LOOPBACK && !isLoopbackPolicy(policy)) throw new SafetyError('policy-not-loopback', 'loopback mode runs only with the loopback test policy');
      if (!LOOPBACK && !isDeployablePolicy(policy)) throw new SafetyError('policy-not-deployable', 'only the strict policy may drive real audio output');
      const roomName = LOOPBACK ? loopbackRoomFromSearch(globalThis.location?.search) : null;
      if (LOOPBACK && !roomName) throw new SafetyError('loopback-room', 'loopback: unknown ?room= (use a SIM_ROOMS name)');
      if (LOOPBACK && (outputId !== LOOPBACK_OUTPUT.id || inputId !== LOOPBACK_INPUT.id)) throw new SafetyError('sink-not-verified', 'loopback mode opens only the loopback test identities');
      // D-068 (owner: the OS default device is a valid choice): any device the user explicitly chooses, the system default
      // included; no silent fallback — the context must really play to the chosen device (checked after open)
      if (!outputId) throw new SafetyError('sink-not-verified', 'an output device must be chosen (no silent fallback)');
      // WD-2: the measurement mic must be chosen explicitly (no default-input fallback)
      if (!inputId || inputId === 'default') throw new SafetyError('input-required', 'an explicit measurement-mic input is required (no default input)');
      const release = await acquireLock('einmessen-audio');
      let ctx = null, stream = null, room = null;
      try {
        const { outputs, inputs } = await adapter.listDevices();
        // Chrome's 'default' / 'communications' alias → the concrete device behind it (same groupId), resolved now
        const out = resolveAlias(outputs, outputId);
        const inp = inputs.find((d) => d.id === inputId);
        if (!inp) throw new SafetyError('input-not-verified', 'measurement-mic input not found (no fallback)');
        const why = micInputAllowed(policy, { id: inputId, label: inp.label }, out ? { id: out.id, label: out.label } : null);
        if (why) throw new SafetyError('input-not-allowed', why);
        if (!out) throw new SafetyError('sink-not-verified', 'output device not found (no fallback)');
        // D-068: any output device the browser offers (no name rule); it must be chosen explicitly and verified as the sink
        // loopback: no device rate exists → the policy's first rate unless a rate was requested
        if (LOOPBACK && sampleRate === 'device') sampleRate = policy.sampleRates.includes(LOOPBACK_SAMPLE_RATE) ? LOOPBACK_SAMPLE_RATE : policy.sampleRates[0];
        try { ctx = new AudioContext({ ...(sampleRate === 'device' ? {} : { sampleRate }), latencyHint: 'playback', sinkId: LOOPBACK ? { type: 'none' } : out.id }); }
        catch (e) { throw new SafetyError('sink-not-verified', `AudioContext with sinkId failed (${e.message}); refusing (no fallback)`); }
        if (LOOPBACK && ctx.sinkId?.type !== 'none') throw new SafetyError('sink-not-verified', 'loopback: the context does not report sinkId { type: "none" }; refusing');
        if (!LOOPBACK && ctx.sinkId !== out.id) throw new SafetyError('output-not-the-chosen-device', `the audio context plays to "${ctx.sinkId || 'default'}", not the chosen output "${out.label}"; refusing`);
        if (sampleRate !== 'device' && ctx.sampleRate !== sampleRate) throw new SafetyError('sample-rate', `AudioContext runs at ${ctx.sampleRate} Hz, requested ${sampleRate}`);
        if (!KNOWN_SAMPLE_RATES.includes(ctx.sampleRate) || !sampleRateAllowed(policy, ctx.sampleRate))
          throw new SafetyError('sample-rate', `the device runs at ${ctx.sampleRate} Hz; the ${policy.kind} policy allows ${policy.sampleRates.map((r) => `${r / 1000} kHz`).join(', ')} (set the device's rate in the OS audio settings)`);
        FS = ctx.sampleRate;
        // loopback: no device, so the room takes exactly the policy's channels (destination stays untouched)
        const maxOut = LOOPBACK ? Math.max(...governor.policy.channels) + 1 : ctx.destination.maxChannelCount;
        const nOut = Math.min(maxOut, Math.max(...governor.policy.channels) + 1);
        if (!LOOPBACK) {
          ctx.destination.channelCount = nOut;
          ctx.destination.channelCountMode = 'explicit';
          ctx.destination.channelInterpretation = 'discrete';
          // mic: raw (E-16)
          stream = await navigator.mediaDevices.getUserMedia({ audio: {
            deviceId: inputId ? { exact: inputId } : undefined, echoCancellation: false, noiseSuppression: false,
            autoGainControl: false, channelCount: { ideal: micChannel + 1 } } });   // no rate constraint: the browser resamples to the context (E-16 'mic-resampled')
        } else {
          room = await createLoopbackRoom(ctx, roomName, nOut);
          stream = loopbackStream(ctx.sampleRate);                       // a stand-in track: raw settings, the loopback mic id
        }
        const track = stream.getAudioTracks()[0], st = track.getSettings();
        if ((st.channelCount ?? 1) <= micChannel) throw new SafetyError('input-channels-unavailable', `the mic device delivers ${st.channelCount ?? 1} channel(s); mic channel ${micChannel + 1} is not available`);
        // WD-2 (AD §22): under the policy's micInputRule an unreported deviceId counts as unverified
        if ((st.deviceId === undefined && policy.micInputRule.requireVerifiedDeviceId) || (st.deviceId !== undefined && st.deviceId !== inputId))
          throw new SafetyError('input-not-verified', `the opened mic (${st.deviceId ?? 'unreported'}) is not verifiably the selected input`);
        // SP-6: the three processing flags must be REPORTED as false (absent/unknown → refuse). E-16 v1.9: no mic rate
        // constraint (a differing rate → warning 'mic-resampled' on the measurement).
        const rawInputOk = st.echoCancellation === false && st.noiseSuppression === false && st.autoGainControl === false;
        if (!rawInputOk) throw new SafetyError('raw-input-not-confirmed', `input processing (echo cancellation, noise suppression, auto gain) not reported off: ${JSON.stringify(st)}`);
        await ctx.audioWorklet.addModule(GATE_WORKLET_URL);
        await ctx.audioWorklet.addModule(new URL('./capture-worklet.js', import.meta.url));
        await ctx.audioWorklet.addModule(LAYOUT_PLAYER_WORKLET_URL);          // BUG-095 (B): a failed load fails open() — no fallback
        const disc = { channelCount: nOut, channelCountMode: 'explicit', channelInterpretation: 'discrete' };
        const master = new GainNode(ctx, { gain: 0, ...disc });
        const gate = createGateNode(ctx, nOut);
        master.connect(gate);
        if (LOOPBACK) gate.connect(room.input);                        // loopback: the room hears what the device would get
        else gate.connect(ctx.destination);                           // the ONLY input of destination
        const micSrc = LOOPBACK ? room.output : new MediaStreamAudioSourceNode(ctx, { mediaStream: stream });
        const capture = new AudioWorkletNode(ctx, CAPTURE_PROCESSOR_NAME, { numberOfInputs: 1, numberOfOutputs: 0,
          channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'discrete' });
        // §13.2 (architect): the mic channel is split out, so the same device can also carry programme channels
        const micSplit = new ChannelSplitterNode(ctx, { numberOfOutputs: Math.max(1, st.channelCount ?? 1) });
        micSrc.connect(micSplit);
        micSplit.connect(capture, micChannel, 0);                     // no output → no route to destination (E-15)
        // BUG-123: the worklet stamps from its own frame clock while currentFrame lags; each stale run is counted here
        capture.port.onmessage = ({ data }) => {
          if (data?.type === 'stale-stamp') { try { tEvent('capture-stale-stamp', { frame: data.frame, quanta: data.quanta, total: data.total, longest: data.longest, limit: MAX_STALE_QUANTA }); } catch { /* telemetry off */ } }
          else if (data?.type === 'clock-mismatch') {
            try { console.error('einmessen capture: currentFrame stayed behind the worklet clock; the recordings were stopped (capture-gap)', data); } catch { /* no console */ }
            try { tEvent('capture-clock-mismatch', { frame: data.frame, clockFrame: data.clockFrame }); } catch { /* telemetry off */ }
          }
        };
        { // E-14b: dedicated capture → gate channel for the acoustic watchdog (audio thread to audio thread)
          const { port1, port2 } = new MessageChannel();
          capture.port.postMessage({ type: 'watchdog-port', port: port1 }, [port1]);
          gate.port.postMessage({ type: 'watchdog-port', port: port2 }, [port2]);
        }
        const analyser = new AnalyserNode(ctx, { fftSize: 4096, channelCount: 1, channelCountMode: 'explicit' });
        micSplit.connect(analyser, micChannel, 0);                    // analyser is a sink, not connected onwards
        const outLabel = out.label;
        const inLabel = (await adapter.listDevices()).inputs.find((d) => d.id === st.deviceId)?.label ?? track.label;
        const deviceKey = `${out.id}|${st.deviceId ?? inputId ?? ''}|${LOOPBACK ? 'loopback' : ctx.sinkId}`;
        const token = Object.freeze({ session: deviceKey, opened: Date.now() });
        s = { ctx, stream, track, master, gate, capture, analyser, release, nOut, deviceKey, policy, token, micSrc, micSplit, micChannel, inputId, outputId: out.id, room,
              graphInfo: { destinationInputs: LOOPBACK ? [] : ['gate'], loopback: LOOPBACK ? room.info : null, captureOutputs: capture.numberOfOutputs, gateOutputs: gate.numberOfOutputs },
              info: { sampleRate: ctx.sampleRate, maxOutChannels: maxOut, usedOutChannels: nOut, inputSettings: st,
                      baseLatencyS: ctx.baseLatency ?? 0, outputLatencyS: ctx.outputLatency ?? 0, rawInputOk,
                      outputLabel: outLabel, inputLabel: inLabel, deviceKey, micChannel } };
        // IC-2/IC-4: confirmations bind to the output ACTUALLY in use — the context's current sink (a setSinkId or a
        // device change shows here) and its label; '' / 'default' / 'communications' never confirm anything
        governor.attachOutputIdentity(() => adapter.outputIdentity());
        governor.resetMicTightening?.();                                  // E-93: a new session starts untightened
        // heartbeat (main thread → audio thread)
        s.heartbeat = setInterval(() => s?.gate.port.postMessage({ type: 'heartbeat', sentMs: performance.now() }), GATE_HEARTBEAT_MS);   // sentMs: trip trace only
        gate.port.onmessage = ({ data }) => {
          if (data?.type === 'probe') { if (s) s.lastProbe = data; return; }   // D-059 telemetry: read-only gate state
          if (data?.type !== 'tripped') return;
          if (data.reason === 'heartbeat-missed') {
            governor.disarm('gate-heartbeat-missed');
            adapter.stopAll();
            // diagnostic (QE/BUG-095): which clock stalled — main-thread send gaps (sentMs) vs the gate's audio time (audioS)
            const trace = { beats: (data.trace ?? []).map(([audioS, sentMs]) => ({ audioS, sentMs })), tripAtS: data.tripAtS ?? null, receivedMs: performance.now() };
            console.warn('einmessen gate heartbeat-missed trace', JSON.stringify(trace));
            emit('error', { code: 'gate-tripped', message: 'output gate muted: main thread unresponsive (heartbeat missed)', trace });
          } else if (data.reason === 'output-peak') {
            governor.disarm('gate-output-peak');                       // E90-1: the output exceeded its checked peak (+1 dB): a wrong graph
            adapter.stopAll();
            const db = (v) => (v > 0 ? 20 * Math.log10(v) : -Infinity);
            emit('error', { code: 'output-peak-tripped', peakDbfs: db(data.peak), allowedDbfs: db(data.limit), message: `output gate muted: the output reached ${db(data.peak).toFixed(1)} dBFS, allowed ${db(data.limit).toFixed(1)} dBFS (wrong audio graph?)` });
          } else if (String(data.reason).startsWith('watchdog:')) {
            const reason = data.reason.slice(9);
            governor.disarm(`watchdog-${reason}`);                     // latched (AD EF-1/KS-1: the governor keeps the attestation for checks-stalled)
            if (s) s.token = Object.freeze({ session: s.deviceKey, after: reason });   // every ladder handle is now stale
            adapter.stopAll();
            const diag = Number.isFinite(data.measuredDbfs) ? { expectedDbfs: data.expectedDbfs ?? null, measuredDbfs: data.measuredDbfs, tripAtS: data.atS ?? null, relativeFromS: data.relativeFromS ?? null } : {};
            emit('error', { code: 'watchdog-tripped', reason, message: `acoustic watchdog tripped: ${reason} (E-14b)`, ...diag });
          }
        };
        const offGov = governor.on((e) => {
          if (e.type === 'disarmed') { s?.gate.port.postMessage({ type: 'disarm' }); adapter.stopAll(); if (s) s.token = Object.freeze({ session: s.deviceKey, after: e.reason }); } });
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
          const { outputs: o2, inputs: i2 } = await adapter.listDevices();
          if (s?.prog && !i2.some((d) => d.id === s.prog.info.deviceId)) { adapter.closeProgrammeInput(); emit('error', { code: 'programme-input-lost', message: 'programme input device lost' }); }
          if (!o2.some((d) => d.id === s?.outputId)) { governor.disarm('device-lost'); adapter.stopAll(); emit('error', { code: 'aborted', message: 'output device lost' }); }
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
        room?.disconnect();
        try { await ctx?.close(); } catch { /* ignore */ }
        release();
        s = null;
        throw e;
      }
    },

    async close() {
      if (!s) return;
      adapter.closeProgrammeInput();
      adapter.stopAll();
      governor.disarm('adapter-close');
      teardownGlobal();
      s.offGov?.();
      s.capture.port.postMessage({ type: 'end', role: 'live' });
      s.stream.getTracks().forEach((t) => t.stop());
      s.room?.disconnect();
      const { ctx, release } = s;
      s = null;
      try { await ctx.close(); } finally { release(); }
      emit('state', 'closed');
    },

    play(program, { startFrame, ladder } = {}) {
      if (!s) throw new SafetyError('not-open', 'adapter not open');
      if (governor.policy !== s.policy || !policyOk(governor.policy)) throw new SafetyError('policy-changed', 'safety policy changed since open(); refusing');
      // SP-9: only the governor's program; E-70a RA-2: confirmed levels only from the engine-held handle (used only atRig)
      program = governor.check(program, { outputLabel: s.info.outputLabel, deviceKey: s.deviceKey, maxOutChannels: s.info.maxOutChannels, sampleRate: FS,
                                          confirmed: ladderConfirmation(ladder, adapter) });
      assertLiveVerifyAllowed(program, governor.policy);               // D-046 / BUG-036: no live verify, any policy
      const watch = resolveLadderWatch(ladder, program, adapter);      // WD-1: computed here from the regenerated plan
      const expected = watch.expected;
      if (playing) throw new SafetyError('busy', 'already playing');
      const { ctx, master, gate } = s;
      const t0 = (startFrame ?? Math.round((ctx.currentTime + 0.3) * FS)) / FS;
      if (t0 < ctx.currentTime + 0.05) throw new SafetyError('late', 'start time is too close; refusing to start without the fade');
      master.gain.cancelScheduledValues(0);
      master.gain.setValueAtTime(1, ctx.currentTime);                    // CC-1: master only for STOP; fades live on g_i
      let resolveDone;
      playing = { chunks: [], stopped: false, ladder, expected, done: new Promise((r) => { resolveDone = r; }), resolveDone };
      gate.port.postMessage({ type: 'arm' });                    // explicit play by an armed operator re-opens the gate
      const spec = watchSpec(program, watch, t0, FS);                   // E-70: rule (c) follows the gain envelope
      gate.port.postMessage({ type: 'expect-peak', peak: program.expectedPeak });   // E90-1: this program's output-peak limit
      if (spec.mode === 'const') gate.port.postMessage({ type: 'expect', dbfs: spec.dbfs });   // watchdog rule (c) for this playback (after arm: arm resets)
      else gate.port.postMessage({ type: 'expect-env', spec });
      // audit set (live 10:11:17; AD, team-lead): rule (c) judges from when this programme's sound can first reach the mic:
      // its first sample + the ladder's measured output → mic lag (output latency + air path + input latency, the earliest
      // among the playing outputs); without a measured lag, + the output latency (base + output). arm resets it, so it is
      // always THIS programme's start, never a previous one's
      const lat = (Number.isFinite(ctx.outputLatency) ? ctx.outputLatency : 0) + (Number.isFinite(ctx.baseLatency) ? ctx.baseLatency : 0);
      gate.port.postMessage({ type: 'relative-from', atS: t0 + (Number.isFinite(watch?.arrivalS) ? watch.arrivalS : lat) });
      s.lastProbe = null;                                              // telemetry: never report the previous programme's expectation
      // E-70e EE-1: a LADDER program (engine-issued step handle) starts with rule (c) suspended; the ladder re-enables it
      if (ladderStepInfo(ladder)) gate.port.postMessage({ type: 'relative', suspended: true });
      gate.port.postMessage({ type: 'tighten', db: governor.micTighteningDb ?? 0 });   // E-93 MP-2: the session's (a)/(b) tightening
      if (Number.isFinite(governor.micRmsAbsLimitDbfs)) gate.port.postMessage({ type: 'rms-abs-limit', dbfs: governor.micRmsAbsLimitDbfs });   // BS-1
      const pub = scheduleChunk(program, t0, null, ladder);
      emit('state', 'playing');
      return pub;
    },

    /**
     * E-54 / CC-1…CC-4: continue the playing live-TF chunk A with chunk B at A's exact end frame (no fade-in). Needs a
     * transient user activation (CC-3). opts: { durationS } (default: the longest CC-4 allows, whole seconds).
     * Order (CC-1): build B completely (own fade-out + stop), then cancel g_A's fade-out; an exception there → B.stop(now).
     */
    extend(handle, { durationS } = {}) {
      if (!s) throw new SafetyError('not-open', 'adapter not open');
      const st = handle !== null && typeof handle === 'object' ? continuations.get(handle) : undefined;
      if (!st) throw new SafetyError('continuation-untrusted', 'not an adapter-issued continuation handle (CC-2)');
      if (st.used) throw new SafetyError('continuation-used', 'continuation handle already used (CC-2)');
      const A = st.chunk;
      if (!playing || playing.stopped || A.session !== playing || playing.chunks[playing.chunks.length - 1] !== A || A.ended)
        throw new SafetyError('continuation-stale', 'its chunk is not the playing one, or STOP/stopAll/trip since issue (CC-2)');
      if (governor.policy !== s.policy || !policyOk(governor.policy)) throw new SafetyError('policy-changed', 'safety policy changed since open(); refusing');
      const { ctx } = s, nowF = Math.round(ctx.currentTime * FS), endA = A.startFrame + A.frames;
      // E-70a RA-3: only at a constant target — never while A's ramp is still rising
      if (A.program.envelope && nowF < A.startFrame + A.program.envelope.rampEndFrame) throw new SafetyError('extend-during-ramp', 'Extend only once the ramp has reached the level (E-70a RA-3)');
      if (nowF > A.startFrame + A.program.fade.fadeOutStartFrame - FS) throw new SafetyError('extend-too-late', 'Extend ≥ 1 s before the fade-out (CC-2)');
      const maxFrames = MAX_DURATION_S * FS - (endA - nowF);                // CC-4
      if (durationS !== undefined && !(Math.round(durationS * FS) <= maxFrames)) throw new SafetyError('duration', 'the continuation would schedule the stop > 120 s ahead (CC-4)');
      const d = durationS ?? Math.floor((maxFrames - Math.round(0.5 * FS)) / FS);
      if (!(d >= LIVE_TF_MIN_S)) throw new SafetyError('duration', `Extend: at most ${(maxFrames / FS).toFixed(1)} s possible now (CC-4)`);
      const pv = A.program.provenance;
      const programB = liveTfProgram({ out: pv.out, levelDbfsRms: pv.levelDbfsRms, durationS: d, seed: pv.seed, sampleRate: pv.sampleRate, stimulusHpHz: pv.stimulusHpHz,
                                       phaseOffset: (pv.phaseOffset + A.frames - (A.program.preambleFrames ?? 0)) % A.program.periodSamples }, { continuation: true });
      const checked = governor.check(programB, { outputLabel: s.info.outputLabel, deviceKey: s.deviceKey, maxOutChannels: s.info.maxOutChannels, sampleRate: FS,
                                                 continuation: { prev: A.program } });
      if (checked.playFrames > maxFrames) throw new SafetyError('duration', 'the continuation would schedule the stop > 120 s ahead (CC-4)');
      const expected = resolveLadderWatch(playing.ladder, checked, adapter).expected;   // QE #3: age + token on every Extend
      if (expected !== playing.expected) throw new SafetyError('ladder-stale', 'the continuation changes the watchdog expectation (WD-4)');
      st.used = true;
      const pub = scheduleChunk(checked, endA / FS, A);                 // (1) B complete, incl. its own fade-out and stop
      try {                                                              // (2) cancel A's fade-out (g_A stays at 1 to its end)
        const tFo = (A.startFrame + A.program.fade.fadeOutStartFrame) / FS;
        A.g.gain.cancelScheduledValues(tFo);
        A.g.gain.setValueAtTime(1, tFo);
        A.continued = true;
      } catch (e) {
        try { pub.chunk.src.stop(ctx.currentTime); } catch { /* not started */ }   // A fades out as scheduled
        throw e;
      }
      return pub.public;
    },

    /**
     * §13.2 programme input (ANALYSIS ONLY): a second raw getUserMedia stream in the same context → its own capture-
     * worklet instance (0 outputs; never connected to master/gate/destination) → programmePort(). Never feeds the
     * ladder or the acoustic watchdog. Loss → 'error' { code: 'programme-input-lost' }, no stopAll (nothing plays).
     */
    async openProgrammeInput({ inputId, channels = [0] } = {}) {
      if (!s) throw new SafetyError('not-open', 'adapter not open');
      if (LOOPBACK) throw new SafetyError('programme-not-available', 'loopback mode has no programme input (yet)');
      if (s.prog) throw new Error('programme input already open');
      const { inputs, outputs } = await adapter.listDevices();
      const inp = inputs.find((d) => d.id === inputId);
      if (!inp) throw new SafetyError('input-not-verified', 'programme input not found (no fallback)');
      const out = outputs.find((d) => d.id === s.ctx.sinkId) ?? { id: s.ctx.sinkId, label: s.info.outputLabel };
      const r = programmeInputAllowed(governor.policy, { id: inputId, label: inp.label }, channels,
        { id: s.inputId, label: s.info.inputLabel, channel: s.micChannel }, out);
      if (r.why) throw new SafetyError(r.code, r.why);
      const shared = inputId === s.inputId;                              // architect: same device = ONE stream, split
      if (shared && playing) throw new SafetyError('busy', 'the mic stream is re-opened with more channels: not while playing');
      const need = Math.max(...channels, shared ? s.micChannel : 0) + 1;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: inputId }, echoCancellation: false, noiseSuppression: false,
        autoGainControl: false, channelCount: { ideal: Math.max(2, need) } } });
      try {
        const track = stream.getAudioTracks()[0], st = track.getSettings();
        if (st.deviceId !== undefined && st.deviceId !== inputId) throw new SafetyError('input-not-verified', 'the opened programme input is not the selected device');
        if ((st.channelCount ?? 1) < need) throw new SafetyError('input-channels-unavailable', `the device delivers ${st.channelCount ?? 1} channel(s), the selection needs ${need}`);
        if (shared && !(st.echoCancellation === false && st.noiseSuppression === false && st.autoGainControl === false))
          throw new SafetyError('raw-input-not-confirmed', 'the re-opened mic stream does not report raw input (E-16)');
        const src = new MediaStreamAudioSourceNode(s.ctx, { mediaStream: stream });
        const split = new ChannelSplitterNode(s.ctx, { numberOfOutputs: st.channelCount ?? need });
        const merge = new ChannelMergerNode(s.ctx, { numberOfInputs: channels.length });
        const node = new AudioWorkletNode(s.ctx, CAPTURE_PROCESSOR_NAME, { numberOfInputs: 1, numberOfOutputs: 0,
          channelCount: channels.length, channelCountMode: 'explicit', channelInterpretation: 'discrete' });
        src.connect(split);
        channels.forEach((c, j) => split.connect(merge, c, j));
        merge.connect(node);                                             // 0 outputs: no route to the destination at all
        if (shared) {                                                    // move the mic onto the new stream (same channel)
          split.connect(s.capture, s.micChannel, 0); split.connect(s.analyser, s.micChannel, 0);
          s.micSplit.disconnect(); s.micSrc.disconnect();
          s.track.onended = null; s.stream.getTracks().forEach((t) => t.stop());
          s.stream = stream; s.track = track; s.micSrc = src; s.micSplit = split;
          track.onended = () => { adapter.stopAll(); emit('error', { code: 'capture-gap', message: 'microphone track ended' }); };
        } else track.onended = () => { adapter.closeProgrammeInput(); emit('error', { code: 'programme-input-lost', message: 'programme input ended' }); };
        s.prog = { stream, track, src, split, merge, node, shared, channels: channels.map((_, j) => j),
                   info: { label: inp.label, deviceId: st.deviceId ?? inputId, channels: [...channels], ownOutput: r.ownOutput, sharedWithMic: shared,
                           sampleRate: s.ctx.sampleRate, settings: st, graph: { outputs: node.numberOfOutputs } } };
        emit('state', 'programme-open');
        return structuredClone(s.prog.info);
      } catch (e) { if (s?.stream !== stream) stream.getTracks().forEach((t) => t.stop()); throw e; }
    },
    get programmeInfo() { return s?.prog ? structuredClone(s.prog.info) : null; },
    /** Continuous programme chunks { frame, data, channels: [Float32Array…] } until closeProgrammeInput(). */
    programmePort() {
      if (!s?.prog) throw new SafetyError('programme-not-open', 'no programme input open');
      const { port1, port2 } = new MessageChannel();
      s.prog.node.port.postMessage({ type: 'port', role: 'programme', port: port2, channels: s.prog.channels }, [port2]);
      return port1;
    },
    closeProgrammeInput() {
      if (!s?.prog) return;
      const p = s.prog; s.prog = null;
      p.node.port.postMessage({ type: 'end', role: 'programme' });
      try { p.merge.disconnect(); } catch { /* gone */ }
      if (!p.shared) { try { p.src.disconnect(); } catch { /* gone */ } p.track.onended = null; p.stream.getTracks().forEach((t) => t.stop()); }
      // shared: the stream stays — it carries the mic; only the programme branch is cut
      emit('state', 'programme-closed');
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
      // D1: the worklet runs ahead of ctx.currentTime as seen here; a start inside that lead can't be served → refuse now
      const lead = startFrame - Math.round(s.ctx.currentTime * FS);
      if (lead < Math.round(CAPTURE_MIN_LEAD_S * FS)) {
        try { port.postMessage({ type: 'gap', frame: startFrame, reason: 'registered-late', lateFrames: -lead }); port.close?.(); } catch { /* consumer gone */ }
        throw Object.assign(new Error(`capture start only ${(lead / FS * 1000).toFixed(0)} ms ahead (< ${CAPTURE_MIN_LEAD_S * 1000} ms): the audio thread may already be past it`), { code: 'capture-late' });
      }
      const id = ++captureSeq;
      s.capture.port.postMessage({ type: 'port', id, port, startFrame, endFrame: startFrame + nFrames }, [port]);
      const ctx = s.ctx, sess = s;
      let t = null, resolveDone;
      const done = new Promise((resolve) => {
        resolveDone = resolve;
        t = setInterval(() => { if (!s || ctx.currentTime * FS >= startFrame + nFrames + 4096) { clearInterval(t); resolve(); } }, 100);
      });
      // CL-1 (AD §41): end() closes exactly this worklet stream now (abort paths); a later capture is never touched
      return { done, end() { clearInterval(t); if (s === sess) s.capture.port.postMessage({ type: 'end', id }); resolveDone(); } };
    },
    /** CL-1: end a capture early (same as capture(...).end()). */
    endCapture(cap) { cap?.end?.(); },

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
    /**
     * E-94 v1.95 (AD §91): a COHERENT rule-(c) stop from the engine's position check / PS-1 (position-watch.js). The gate
     * trips with 'watchdog:<reason>', so its own 'tripped' event takes the normal latched path (disarm, stale handles,
     * stopAll, 'watchdog-tripped'). Only stops; unknown reasons are refused. → true if posted.
     */
    /** US-023 (display only): { [out]: dBFS } played now (declared level + the governor's envelope), or null. */
    outputLevelNow() {
      if (!s || !playing || playing.stopped) return null;
      const f = Math.round(s.ctx.currentTime * FS);
      const c = [...playing.chunks].reverse().find((x) => !x.ended && f >= x.startFrame);
      return c ? levelNowOf(c.program, c.startFrame, f) : null;
    },
    tripCoherent(reason) {
      if (!COHERENT_TRIP_REASONS.includes(reason)) throw new SafetyError('trip-reason', `unknown coherent trip reason ${reason}`);
      if (!s) return false;
      s.gate.port.postMessage({ type: 'stop', reason: `watchdog:${reason}` });
      return true;
    },
    stopAll() {
      governor.clearChainAttestation('stop');                           // D-056: STOP resets every pending attestation (the governor keeps it on checks-stalled, EF-1)
      if (!s) return;
      s.gate.port.postMessage({ type: 'stop', reason: 'stopAll' });
      rampDown();
    },
    on(ev, cb) {
      // BUG-051: device and permission changes are reported also while audio is CLOSED; installed lazily on the first
      // subscription, so creating the adapter still touches no browser API (AD §17)
      if (ev === 'devicechange' && !closedDeviceWatch) {
        closedDeviceWatch = true;
        try { navigator.mediaDevices?.addEventListener?.('devicechange', () => { if (!s) emit('devicechange', null); }); } catch { /* no mediaDevices */ }
      }
      if (ev === 'permissionchange' && !permissionWatch) {
        permissionWatch = true;
        Promise.resolve().then(() => navigator.permissions?.query?.({ name: 'microphone' })).then((st) => { if (st) st.onchange = () => emit('permissionchange', st.state); }).catch(() => {});
      }
      listeners[ev].add(cb); return () => listeners[ev].delete(cb);
    },
  };

  /** One chunk: src_i → g_i → master, its own fades and stop pre-scheduled (CC-1). prev = the chunk it continues. */
  function scheduleChunk(program, t0, prev, ladder = null) {
    const { ctx, master, nOut } = s, session = playing;
    const n = program.playFrames;
    // E-70 (RA-4) envelope on its own stage e_i (src → e → g → master), the fades on g_i, src.start/stop at once (E-10):
    // webaudio-chunk.js (the same code runs in the QE's OfflineAudioContext check)
    const { src, e, g } = createChunkNodes(ctx, program, nOut, FS, t0);   // a layout program: the player, its start fixed at t0
    g.connect(master);
    const fd = program.fade;
    const { end, fadeOutStartS } = scheduleChunkAutomation({ src, e, g }, program, t0, FS);
    const chunk = { src, g, program, startFrame: Math.round(t0 * FS), frames: n, session, ended: false, continued: false };
    let resolveChunk;
    const done = new Promise((r) => { resolveChunk = r; });
    // BUG-095 (B, AD): a player fault is never silent — stop everything and fail the run with its own code (the measurement
    // aborts; nothing silent is stored as a take). onended follows (LayoutPlayerSource).
    if (program.layouts) src.onerror = () => {
      try { console.error('einmessen layout player: process() failed; playback stopped'); } catch { /* no console */ }
      adapter.stopAll();
      emit('error', { code: 'aborted', message: 'the measurement player on the audio thread failed; playback was stopped (player-failed)' });
    };
    src.onended = () => {
      chunk.ended = true; src.disconnect(); e?.disconnect(); g.disconnect();
      resolveChunk(session.stopped ? 'stopped' : chunk.continued ? 'continued' : 'ended');
      if (session.chunks.every((c) => c.ended)) { if (playing === session) playing = null; emit('playing', notPlayingEvent(session.stopped ? 'stopped' : 'ended')); emit('state', 'idle'); session.resolveDone(session.stopped ? 'stopped' : 'ended'); }
    };
    session.chunks.push(chunk);
    // hotfix 3 (D-062, AD pre-criteria): the gate's mic rules judge until this chunk's scheduled end + fade + the max chain
    // latency (1.5 s, E-19/E-70c); a continuation extends it; idle room noise never trips
    s.gate.port.postMessage({ type: 'active-until', atS: t0 + n / FS + GATE_FADE_MS / 1000 + WATCHDOG_IDLE_TAIL_S });
    emit('playing', playingEvent(program, { startFrame: chunk.startFrame, endFrame: chunk.startFrame + n, chunk: session.chunks.length - 1, ladder }));
    // HOLD-1 (AE E-90 v1.58, architect §3.1): lower to `levelDbfs` and hold it from the next quantum — a decrease, so
    // instant. On the envelope stage e_i (its remaining automation is replaced by the constant); without one on g_i, and
    // then the original end fade-out is re-scheduled in the same call (CC-1/CC-4: a fade-out + stop stay scheduled;
    // src.stop is untouched). The gate's watchdog expectation and peak limit follow from the same audio time.
    let held = null;
    const holdAt = (levelDbfs, { chainDelayS } = {}) => {
      if (!s || playing !== session || session.stopped || chunk.ended) throw new SafetyError('hold-not-now', 'the program is not playing');
      if (held) throw new SafetyError('hold-not-now', 'already holding');
      if (program.provenance.kind === 'live-tf') throw new SafetyError('hold-not-now', 'no hold on live-TF chunks (continuations own their fades)');
      const t = s.ctx.currentTime + 128 / FS;
      const { holdDb, atFrame: f } = applyHold({ e, g }, program, chunk.startFrame, t, levelDbfs, { fs: FS, fadeOutStartS, end });
      s.gate.port.postMessage(holdMessage(t, holdDb, chainDelayS));
      held = Object.freeze({ levelDbfs, atFrame: f });
      emit('held', Object.freeze({ ...held, outs: [...program.buffers.keys()] }));
      return held;
    };
    let handle = null;
    if (program.provenance.kind === 'live-tf') { handle = Object.freeze({ kind: 'einmessen-continuation', endFrame: chunk.startFrame + n }); continuations.set(handle, { chunk, used: false }); }
    // EE-1: only a ladder program's playback can switch rule (c) (active = our speaker dominates)
    const setRelativeWatch = ladderStepInfo(ladder) ? (active) => { if (s && playing === session) s.gate.port.postMessage({ type: 'relative', suspended: !active }); } : undefined;
    // E-94 PC-1: a measurement (plan) program may only TIGHTEN its (c) signal expectation (quieter position)
    const lowerSignalExpectation = program.provenance?.kind === 'plan' ? (db) => { if (s && playing === session && Number.isFinite(db) && db > 0) s.gate.port.postMessage({ type: 'lower-signal', db }); return db; } : undefined;
    const pub = Object.freeze({ startFrame: chunk.startFrame, durationFrames: n, stop: () => { if (playing === session) playing.stop(); }, done, holdAt, setRelativeWatch, lowerSignalExpectation,
                                continuation: handle, fadeOutStartFrame: chunk.startFrame + fd.fadeOutStartFrame,
                                preambleFrames: program.preambleFrames ?? 0, programStartFrame: chunk.startFrame + (program.preambleFrames ?? 0),
                                envelope: program.envelope ?? null, rampMode: program.rampMode,
                                layouts: program.layouts ?? null });   // BUG-095 (B): the checked layouts as played (position/chain checks)
    session.stop = () => { session.stopped = true; rampDown(); };
    return prev ? { public: pub, chunk } : pub;
  }

  function rampDown() {
    if (!s) return;
    const now = s.ctx.currentTime, g = s.master.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + T_STOP);
    if (playing) {
      playing.stopped = true;                                            // invalidates every continuation handle (CC-2)
      for (const c of playing.chunks) {
        // QE #2: a continuation that hasn't started yet never starts (stop ≤ its start time); running chunks end after the ramp
        try { c.src.stop(c.startFrame / FS > now ? now : now + T_STOP + 0.01); } catch { /* already stopped */ }
      }
    }
  }

  governor.bindActivity(() => !!playing);
  return adapter;
}
