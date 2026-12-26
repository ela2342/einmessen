// QE loopback mode (?audio=loopback, BUG-102): an in-browser simulated room between the WebAudio adapter's output gate
// and its capture worklet. The adapter stays the real one (gate worklet, heartbeat, scheduling, capture worklet,
// watchdog port, worker client); only the device ends are replaced: gate → room.input instead of ctx.destination,
// room.output → the mic splitter instead of a getUserMedia source. This module NEVER touches ctx.destination (static
// test loopback-static) and the context it runs in has sinkId { type: 'none' } (no output device at all).
//
// Room = a SIM_ROOMS preset (io/sim-room.js, the same objects as the sim adapter): per output channel a DelayNode
// (delayMs), a GainNode (gain · polarity), BiquadFilterNodes (filters: hp/lp/peak), plus a ConvolverNode for the
// decay tail (rt60S/levelDb/startMs, after the delay, not filtered, as channelIR); all summed to one mic channel; plus a
// noise AudioWorklet (noise: { rmsDbfs, color, seed, kind 'modulated', modHz, depthDb }) and the mic hook's
// attenuationDb. Not modelled (one clock, real time): driftPpm, insertions, clip, noiseBursts, standby, gainStep.

import { ROOMS } from './sim-room.js';
import { mulberry32 } from '../dsp/prng.js';

export const LOOPBACK_NOISE_PROCESSOR = 'einmessen-loopback-noise';
export const LOOPBACK_NOISE_WORKLET_URL = new URL('./loopback-noise-worklet.js', import.meta.url);
export const LOOPBACK_UNMODELLED = Object.freeze(['driftPpm', 'insertions', 'clip', 'noiseBursts', 'standby', 'gainStep']);

/** The room name from the page URL (`?room=<SIM_ROOMS key>`, default 'default'); unknown → null. */
export function loopbackRoomFromSearch(search) {
  let v = [];
  try { v = new URLSearchParams(String(search ?? '').split('#')[0].replace(/^\?/, '')).getAll('room'); } catch { return null; }
  if (v.length > 1) return null;
  const name = v[0] ?? 'default';
  return Object.prototype.hasOwnProperty.call(ROOMS, name) ? name : null;
}

/** The readable room name (ux-spec §3.9.1): the preset's label, else the key with hyphens as spaces. */
export const loopbackRoomLabel = (name) => ROOMS[name]?.label ?? String(name ?? '').replace(/-/g, ' ');

/** sim-room biquad types → WebAudio. Q: hp/lp in WebAudio are a resonance in dB (20·log10 q); peaking takes q itself. */
export function biquadOptions(f) {
  const q = f.q ?? Math.SQRT1_2;
  if (f.type === 'hp') return { type: 'highpass', frequency: f.fHz, Q: 20 * Math.log10(q) };
  if (f.type === 'lp') return { type: 'lowpass', frequency: f.fHz, Q: 20 * Math.log10(q) };
  if (f.type === 'peak') return { type: 'peaking', frequency: f.fHz, Q: q, gain: f.gainDb ?? 0 };
  throw new Error(`loopback room: unsupported filter type ${f.type}`);
}

/** The same Gaussian stream as sim-room.js's gaussian() (Box–Muller, the spare value kept), so a room has the same tail
 *  in sim and in loopback mode (AE 2026-12-26: dropping the spare gave 'default' a different Sub tail per mode). */
function gaussian(seed) {
  const u = mulberry32(seed);
  let spare = null;
  return () => {
    if (spare !== null) { const v = spare; spare = null; return v; }
    let a, b, s;
    do { a = 2 * u() - 1; b = 2 * u() - 1; s = a * a + b * b; } while (s >= 1 || s === 0);
    const m = Math.sqrt(-2 * Math.log(s) / s);
    spare = b * m; return a * m;
  };
}

/**
 * The tail IR as channelIR adds it, relative to the direct arrival. The channel's GainNode (gain · polarity) feeds the
 * convolver, but channelIR's tail carries the gain only, not the polarity: `polarity` here undoes it (±1 · ±1 = +1).
 */
export function tailIr(tail, fs, lengthS, seed, polarity = 1) {
  const n = Math.max(1, Math.round(lengthS * fs)), h = new Float32Array(n);
  const g = gaussian(seed);
  const start = Math.round((tail.startMs ?? 2) * fs / 1000), k = Math.log(1000) / (tail.rt60S * fs), lvl = Math.pow(10, tail.levelDb / 20) * polarity;
  for (let i = start; i < n; i++) h[i] = lvl * g() * Math.exp(-k * (i - start)) * 0.05;
  return h;
}

/**
 * Build the room in `ctx` for `nOut` output channels. → { input (nOut channels, discrete), output (1 channel), name,
 * info: { room, modelled outputs, unmodelled fields present }, disconnect() }. Loads the noise worklet module.
 */
export async function createLoopbackRoom(ctx, name, nOut) {
  const cfg = ROOMS[name];
  if (!cfg) throw new Error(`loopback room: unknown room ${name}`);
  const fs = ctx.sampleRate, nodes = [];
  const keep = (n) => { nodes.push(n); return n; };
  const disc = (c) => ({ channelCount: c, channelCountMode: 'explicit', channelInterpretation: 'discrete' });
  const input = keep(new GainNode(ctx, { gain: 1, ...disc(nOut) }));
  const split = keep(new ChannelSplitterNode(ctx, { numberOfOutputs: nOut }));
  const mic = keep(new GainNode(ctx, { gain: Math.pow(10, -(cfg.mic?.attenuationDb ?? 0) / 20), ...disc(1) }));
  input.connect(split);
  const outs = [];
  for (const [k, desc] of Object.entries(cfg.channels ?? {})) {
    const out = Number(k);
    if (!(out < nOut) || desc.ir) continue;                            // beyond the used channels / measured IRs: silent
    const d = (desc.delayMs ?? 0) / 1000;
    const delay = keep(new DelayNode(ctx, { delayTime: d, maxDelayTime: Math.max(1, d + 0.01), ...disc(1) }));
    const gain = keep(new GainNode(ctx, { gain: (desc.gain ?? 1) * (desc.polarity ?? 1), ...disc(1) }));
    split.connect(delay, out, 0); delay.connect(gain);
    let last = gain;
    for (const f of desc.filters ?? []) { const b = keep(new BiquadFilterNode(ctx, { ...biquadOptions(f), ...disc(1) })); last.connect(b); last = b; }
    last.connect(mic);
    if (desc.tail) {
      const lengthS = (desc.lengthS ?? Math.max(0.5, (desc.delayMs ?? 0) / 1000 + 0.25)) - d;
      const buf = new AudioBuffer({ length: Math.max(1, Math.round(lengthS * fs)), numberOfChannels: 1, sampleRate: fs });
      buf.copyToChannel(tailIr(desc.tail, fs, lengthS, (cfg.seed ?? 1) + out, desc.polarity ?? 1), 0);
      const conv = keep(new ConvolverNode(ctx, { disableNormalization: true, buffer: buf, ...disc(1) }));
      gain.connect(conv); conv.connect(mic);
    }
    outs.push(out);
  }
  if (cfg.noise) {
    await ctx.audioWorklet.addModule(LOOPBACK_NOISE_WORKLET_URL);
    const noise = keep(new AudioWorkletNode(ctx, LOOPBACK_NOISE_PROCESSOR, { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1],
      processorOptions: { rmsDbfs: cfg.noise.rmsDbfs, color: cfg.noise.color ?? 'white', seed: cfg.noise.seed ?? 11,
                          modulated: cfg.noise.kind === 'modulated', modHz: cfg.noise.modHz ?? 3, depthDb: cfg.noise.depthDb ?? 15 } }));
    noise.connect(mic);
  }
  const unmodelled = LOOPBACK_UNMODELLED.filter((f) => cfg[f] !== undefined && !(f === 'clip' && cfg.clip === false));
  return { input, output: mic, name, info: Object.freeze({ room: name, label: loopbackRoomLabel(name), outputs: outs, unmodelled }),
           disconnect() { for (const n of nodes) { try { n.disconnect(); } catch { /* gone */ } } } };
}
