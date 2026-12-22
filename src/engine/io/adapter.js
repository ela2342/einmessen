// AudioAdapter interface (JSDoc) + SafetyGovernor + program builders (architecture §3.1, engine-spec §1.4,
// D-007/D-011/D-014). Pure: no WebAudio here; every adapter calls governor.check() before it schedules anything.
//
// @interface AudioAdapter
// { kind: 'webaudio'|'sim', listDevices(), open({ outputId, inputId }), close(), play(program, { startFrame }) → Playback,
//   capture(startFrame, nFrames, port) → Capture, meter(cb) → unsubscribe, stopAll(), on(event, cb) → unsubscribe,
//   nowFrame() → current output frame, governor, openInfo }
// Program  = { signalType: 'pink'|'multinoise', buffers: Map<out, Float32Array> (level IN the buffer, E-03.7),
//              levelDbfsRms: { [out]: dB } (declared), periodSamples, fade, loop: false, maxDurationS }
// Playback = { startFrame, durationFrames, stop(), done: Promise<'ended'|'stopped'|'error'> }

import { SafetyError } from './safety-error.js';
import { STRICT_POLICY, isPolicy, outputLabelAllowed } from './safety-policy.js';
import { buildProgram, channelStimulus } from '../stimulus.js';

export { SafetyError };

export const MAX_DURATION_S = 120;
export const PEAK_LIMIT_DBFS = -12;
const TOL_DB = 0.01;
const db10 = (x) => 10 * Math.log10(Math.max(x, 1e-300));

/** Multinoise program for a plan: exactly buildProgram()'s buffers, nothing regenerated elsewhere (QE request a). */
export function programFromPlan(plan) {
  const p = buildProgram(plan);
  const levelDbfsRms = {};
  for (const ch of plan.channels) levelDbfsRms[ch.out] = plan.levelDbfsRms + (ch.trimDb ?? 0);
  return { signalType: 'multinoise', buffers: p.buffers, levelDbfsRms, periodSamples: plan.periodSamples, fade: p.fade,
           playFrames: p.playFrames, loop: false, maxDurationS: Math.ceil(p.playFrames / plan.sampleRate) + 1, timeline: p.timeline,
           sampleRate: plan.sampleRate };
}

/**
 * Plain periodic pink noise on ONE output (level check / identify, D-007). durationS ≤ 30. The period is the stimulus
 * generator's (E-03), so the same governor checks apply. Fades 50 ms on the master gain.
 */
export function pinkProgram({ out, levelDbfsRms, durationS, seed = 4242 + 17 * out, sampleRate = 48000, periodSamples = 65536 }) {
  if (!(durationS > 0 && durationS <= 30)) throw new SafetyError('duration', 'pink program: durationS must be in (0, 30]');
  const st = channelStimulus({ seed, L: periodSamples, fs: sampleRate, bandHz: [16, 21000], levelDbfsRms });
  const n = Math.round(durationS * sampleRate), buf = new Float32Array(n);
  for (let i = 0; i < n; i++) buf[i] = st.period[i % periodSamples];
  const fadeFrames = Math.round(0.05 * sampleRate);
  return { signalType: 'pink', buffers: new Map([[out, buf]]), levelDbfsRms: { [out]: levelDbfsRms }, periodSamples,
           fade: { fadeFrames, fadeInEndFrame: fadeFrames, fadeOutStartFrame: n - fadeFrames, endFrame: n },
           playFrames: n, loop: false, maxDurationS: Math.ceil(durationS) + 1, sampleRate };
}

/**
 * SafetyGovernor: arming (operator ack) + the policy guard (D-007). check() throws SafetyError and never modifies the
 * program. Every adapter calls it immediately before scheduling.
 */
export class SafetyGovernor {
  constructor({ policy = STRICT_POLICY } = {}) {
    if (!isPolicy(policy)) throw new SafetyError('invalid-policy', 'SafetyGovernor: policy must come from safety-policy.js');
    this.policy = policy;
    this.armedKey = null;
    this.listeners = new Set();
    this.log = [];
  }
  get armed() { return this.armedKey !== null; }
  get capDbfsRms() { return this.policy.capDbfsRms; }
  on(cb) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
  emit(e) { this.log.push({ ...e, at: Date.now() }); for (const cb of this.listeners) cb(e); }

  /** Called by the UI after the before-any-sound checklist; deviceKey = hash(outputId, inputId, sinkId). */
  arm(deviceKey) {
    if (typeof deviceKey !== 'string' || !deviceKey) throw new SafetyError('arm', 'arm(deviceKey) needs the device key');
    this.armedKey = deviceKey; this.emit({ type: 'armed', deviceKey });
  }
  disarm(reason = 'disarm') { if (this.armedKey !== null) { this.armedKey = null; this.emit({ type: 'disarmed', reason }); } }

  /**
   * @param {object} program  see header
   * @param {{ outputLabel: string, deviceKey: string, maxOutChannels?: number }} ctx  the OPEN device, as verified by the adapter
   */
  check(program, ctx) {
    const P = this.policy, fail = (code, msg, details) => { this.emit({ type: 'refused', code, msg }); throw new SafetyError(code, msg, details); };
    if (!this.armed) fail('not-armed', 'not armed: complete the before-any-sound checklist');
    if (ctx?.deviceKey !== this.armedKey) fail('device-changed', 'armed for a different device; re-arm');
    if (!outputLabelAllowed(P, ctx?.outputLabel)) fail('output-not-allowed', `output "${ctx?.outputLabel}" not allowed by the ${P.kind} policy`);
    if (!P.signalTypes.includes(program?.signalType)) fail('signal-not-allowed', `signal type ${program?.signalType} not allowed`);
    if (program.loop !== false) fail('loop', 'looping playback is not allowed in v1');
    const fs = program.sampleRate ?? 48000;
    if (!(program.maxDurationS > 0 && program.maxDurationS <= MAX_DURATION_S)) fail('duration', `maxDurationS must be in (0, ${MAX_DURATION_S}]`);
    if (!(program.buffers instanceof Map) || !program.buffers.size) fail('program', 'no buffers');
    const L = program.periodSamples;
    for (const [out, buf] of program.buffers) {
      if (!(buf instanceof Float32Array)) fail('program', `buffer ${out} is not a Float32Array`);
      if (buf.length / fs > program.maxDurationS) fail('duration', `buffer ${out} longer than maxDurationS`);
      if (!P.channels.includes(out)) fail('channel-not-allowed', `output channel ${out + 1} not allowed by the ${P.kind} policy`);
      if (ctx.maxOutChannels !== undefined && out >= ctx.maxOutChannels) fail('channel-missing', `device has no output ${out + 1}`);
      const declared = program.levelDbfsRms?.[out];
      if (typeof declared !== 'number' || !Number.isFinite(declared)) fail('level-missing', `no declared level for output ${out + 1}`);
      if (declared > P.capDbfsRms + 1e-9) fail('level-above-cap', `declared ${declared} dBFS RMS > cap ${P.capDbfsRms}`, { requested: declared, cap: P.capDbfsRms });
      // E-12: measured on the finished buffer, every full period (fades are on the master gain, not in the buffer)
      let peak = 0;
      for (let i = 0; i < buf.length; i++) { const a = Math.abs(buf[i]); if (a > peak) peak = a; if (!(a === a)) fail('program', 'NaN in buffer'); }
      if (20 * Math.log10(Math.max(peak, 1e-300)) > PEAK_LIMIT_DBFS) fail('peak', `buffer ${out}: peak ${(20 * Math.log10(peak)).toFixed(2)} dBFS > ${PEAK_LIMIT_DBFS}`);
      const nPer = Math.max(1, Math.floor(buf.length / L));
      let worst = -Infinity;
      for (let p = 0; p < nPer; p++) {
        let s = 0; const o = p * L, e = Math.min(buf.length, o + L);
        for (let i = o; i < e; i++) s += buf[i] * buf[i];
        worst = Math.max(worst, db10(s / (e - o)));
      }
      if (worst > declared + TOL_DB || worst > P.capDbfsRms + TOL_DB)
        fail('level-above-cap', `buffer ${out}: RMS ${worst.toFixed(3)} dBFS > declared ${declared} / cap ${P.capDbfsRms}`, { requested: worst, cap: P.capDbfsRms });
    }
    this.emit({ type: 'checked', signalType: program.signalType, outs: [...program.buffers.keys()] });
    return true;
  }
}

/** Master-gain value for a program at frame f relative to its start (fade in/out, E-10). */
export function programGainAt(program, f) {
  const fd = program.fade;
  if (f < 0 || f >= fd.endFrame) return 0;
  if (f < fd.fadeInEndFrame) return f / fd.fadeFrames;
  if (f >= fd.fadeOutStartFrame) return (fd.endFrame - 1 - f) / fd.fadeFrames;
  return 1;
}
