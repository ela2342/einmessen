// Simulated rooms for the sim adapter (architecture §3.1): per channel an IR (delay, gain, simple filters, decay tail),
// mic clock drift, additive noise, clipping, sample insertions/losses in the captured signal (AD A-4). Pure,
// deterministic (seeded). This is the ENGINE's simulator for development and E2E; the QE's acceptance truth comes from
// the independent tests/lib/sim-room.js (E-43), so a bug here cannot hide the same bug in the engine.
//
// Clock convention: r = frames since playback start on the output clock. The mic sample at r records the acoustic
// signal at output time r/(1 + ε) (lag grows by ε per sample; ε = ppm·1e-6), i.e. the engine should estimate ε.

import { fft, nextPow2 } from '../dsp/fft.js';
import { mulberry32 } from '../dsp/prng.js';
import { interpAt, kaiserSinc, kernelForRate } from '../dsp/resample.js';
import { fillLayout } from './layout-player-core.js';

/**
 * BUG-095/147 (team-lead: the sim's Continuous start materialised the whole 120 s chunk, ≈ 100–125 ms of main thread in
 * the sim gates): a played LAYOUT output as a buffer that is filled on demand, front to back, in blocks of ≥ LAZY_FILL_FRAMES.
 * The array has the full length from the start (zero-filled pages, committed as they are written); needFrames(b, end)
 * makes b[0 … end) valid. fillLayout writes each sample from its own frame index alone, so the filled values are the
 * whole render's, bit-identically. Every reader of the sim's played buffers calls needFrames for the range it reads
 * before reading it; a plain (materialised) buffer is a no-op.
 */
export const LAZY_FILL_FRAMES = 65536;
const lazyFill = new WeakMap();                                         // buffer → { lay, done }
export function lazyLayoutBuffer(lay) {
  const b = new Float32Array(lay.frames);
  if (lay.frames > 0) lazyFill.set(b, { lay, done: 0 });
  return b;
}
/** b[0 … end) valid (a lazy layout buffer is filled up to there; anything else is already complete). */
export function needFrames(b, end) {
  const st = lazyFill.get(b);
  if (!st || end <= st.done) return;
  const e = Math.min(st.lay.frames, Math.max(end, st.done + LAZY_FILL_FRAMES));
  fillLayout(st.lay, st.done, b.subarray(st.done, e));
  st.done = e;
  if (e >= st.lay.frames) lazyFill.delete(b);
}
/** Tests: how far b is valid (a plain buffer: its length). */
export function filledFrames(b) { return lazyFill.get(b)?.done ?? b.length; }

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

/** Fractional delay (Kaiser sinc, half-width 32) of `gain`, length ⌈delay⌉ + 33. */
export function delayIR(delay, gain = 1, length = Math.ceil(delay) + 33) {
  const h = new Float64Array(length);
  for (let k = Math.max(0, Math.floor(delay) - 31); k < length && k <= delay + 32; k++) h[k] = gain * kaiserSinc(k - delay, 32, 9);
  return h;
}

/** RBJ biquad coefficients. type: 'lp' | 'hp' | 'peak'. */
export function biquad(type, f0, q, fs, gainDb = 0) {
  const w = 2 * Math.PI * f0 / fs, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), A = Math.pow(10, gainDb / 40);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'peak') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
  else throw new Error(`biquad type ${type}`);
  return { b: [b0 / a0, b1 / a0, b2 / a0], a: [1, a1 / a0, a2 / a0] };
}

export function applyBiquad(x, { b, a }) {
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b[0] * x[i] + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

/**
 * Build a channel IR from a description:
 * { delayMs, gain = 1, polarity = 1, filters: [{ type, fHz, q, gainDb }], tail: { rt60S, levelDb, startMs }, lengthS = 0.5 }
 * or { ir: Float64Array|Float32Array } (e.g. converted irs.npz IRs).
 */
export function channelIR(desc, fs = 48000, seed = 1) {
  if (desc.ir) return Float64Array.from(desc.ir);
  const n = Math.round((desc.lengthS ?? Math.max(0.5, (desc.delayMs ?? 0) / 1000 + 0.25)) * fs);   // a long chain delay (E-70c v1.51) fits
  let h = delayIR(desc.delayMs * fs / 1000, (desc.gain ?? 1) * (desc.polarity ?? 1), n);
  for (const f of desc.filters ?? []) h = applyBiquad(h, biquad(f.type, f.fHz, f.q ?? Math.SQRT1_2, fs, f.gainDb ?? 0));
  if (desc.tail) {
    const g = gaussian(seed), start = Math.round((desc.delayMs + (desc.tail.startMs ?? 2)) * fs / 1000);
    const k = Math.log(1000) / (desc.tail.rt60S * fs), lvl = Math.pow(10, desc.tail.levelDb / 20) * (desc.gain ?? 1);
    for (let i = start; i < n; i++) h[i] += lvl * g() * Math.exp(-k * (i - start)) * 0.05;
  }
  return h;
}

/** Linear convolution via FFT overlap-add. x: input (any array), h: IR. Returns Float64Array of length x.length + h.length − 1. */
export function fftConvolve(x, h) {
  const n = x.length + h.length - 1, out = new Float64Array(n);
  const N = Math.max(nextPow2(2 * h.length), 1 << 16), blk = N - h.length + 1;
  const Hr = new Float64Array(N), Hi = new Float64Array(N);
  Hr.set(h); fft(Hr, Hi);
  for (let o = 0; o < x.length; o += blk) {
    const re = new Float64Array(N), im = new Float64Array(N), m = Math.min(blk, x.length - o);
    let any = false;
    for (let i = 0; i < m; i++) { re[i] = x[o + i]; if (re[i] !== 0) any = true; }
    if (!any) continue;
    fft(re, im);
    for (let k = 0; k < N; k++) { const r = re[k] * Hr[k] - im[k] * Hi[k]; im[k] = re[k] * Hi[k] + im[k] * Hr[k]; re[k] = r; }
    fft(re, im, true);
    const lim = Math.min(N, n - o);
    for (let i = 0; i < lim; i++) out[o + i] += re[i];
  }
  return out;
}

/**
 * E-70c (QE): non-stationary room noise. noise.kind 'modulated' { modHz, depthDb } multiplies the noise by
 * 10^(depthDb/20 · sin(2π·modHz·t)), normalised so the long-term RMS stays rmsDbfs (music/speech-like level swings).
 */
/**
 * Test hook (QE L2a/L2b, D-060; sim only): uncorrelated room bursts. cfg.noiseBursts = [{ atS: s | [s…], durS, gainDb | rmsDbfs }]
 * — at program-relative times (every program's start, e.g. each ladder step), the room noise is gainDb louder (or reaches
 * rmsDbfs absolute) for durS. → amplitude factor at program-relative frame r (1 outside a burst).
 */
export function burstGainAt(cfg, r, fs) {
  let g = 1;
  for (const b of cfg?.noiseBursts ?? []) {
    for (const t of [].concat(b.atS)) {
      if (r >= t * fs && r < (t + (b.durS ?? 0.3)) * fs) {
        const f = Number.isFinite(b.rmsDbfs) ? Math.pow(10, (b.rmsDbfs - (cfg.noise?.rmsDbfs ?? -100)) / 20) : Math.pow(10, (b.gainDb ?? 20) / 20);
        g = Math.max(g, f);
      }
    }
  }
  return g;
}
export function noiseModulation(cfg, fs) {
  if (cfg?.kind !== 'modulated') return null;
  const d = (cfg.depthDb ?? 15) / 20, w = 2 * Math.PI * (cfg.modHz ?? 3) / fs;
  let s = 0; const K = 4096; for (let i = 0; i < K; i++) s += Math.pow(10, 2 * d * Math.sin(2 * Math.PI * i / K));
  const norm = 1 / Math.sqrt(s / K);
  return (j) => norm * Math.pow(10, d * Math.sin(w * j));
}
/** Seeded noise of length n with RMS `rms`; color 'white' | 'pink' (spectral 1/f shaping) | 'red' (1/f²). */
export function coloredNoise(n, rms, color = 'white', seed = 7) {
  const g = gaussian(seed), N = nextPow2(n), re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[i] = g();
  if (color !== 'white') {
    fft(re, im);
    const p = color === 'pink' ? 0.5 : 1;
    for (let k = 1; k < N; k++) { const kk = Math.min(k, N - k), s = Math.pow(kk, -p); re[k] *= s; im[k] *= s; }
    re[0] = 0; im[0] = 0;
    fft(re, im, true);
  }
  let s = 0; for (let i = 0; i < n; i++) s += re[i] * re[i];
  const k = rms / Math.sqrt(s / n), out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = re[i] * k;
  return out;
}

/**
 * SimRoom: { channels: { [out]: channelIR desc }, driftPpm, noise: { rmsDbfs, color, seed }, clip: boolean,
 *            insertions: [{ atS, samples }] (+ = samples inserted (repeat), − = lost), seed }
 */
export class SimRoom {
  constructor(cfg = {}, fs = 48000) {
    this.cfg = cfg; this.fs = fs;
    this.buildIrs();
  }

  /** (Re)build the per-output IRs from cfg.channels (H-1: a mic position change rebuilds them). */
  buildIrs() {
    const cfg = this.cfg;
    this.irs = new Map();
    for (const [out, desc] of Object.entries(cfg.channels ?? {})) this.irs.set(Number(out), channelIR(desc, this.fs, (cfg.seed ?? 1) + Number(out)));
  }

  /**
   * Mic signal for frames r ∈ [rStart, rStart + n) relative to playback start (r = 0), given the played buffers
   * (Map<out, Float32Array>, starting at r = 0) and the master gain per frame (function r → gain).
   */
  render(buffers, rStart, n, gainAt = () => 1) {
    const total = Math.max(0, ...[...buffers.values()].map((b) => b.length));
    let acoustic = null;
    for (const [out, buf] of buffers) {
      const h = this.irs.get(out);
      if (!h) continue;                                                 // unconnected output: silent
      const x = new Float64Array(total);
      needFrames(buf, buf.length);
      for (let i = 0; i < buf.length; i++) x[i] = buf[i] * gainAt(i);
      const y = fftConvolve(x, h);
      if (!acoustic) acoustic = y;
      else { if (y.length > acoustic.length) { const t = new Float64Array(y.length); t.set(acoustic); acoustic = t; } for (let i = 0; i < y.length; i++) acoustic[i] += y[i]; }
    }
    acoustic ??= new Float64Array(1);
    const eps = (this.cfg.driftPpm ?? 0) * 1e-6, fs = this.fs;
    const ins = [...(this.cfg.insertions ?? [])].sort((a, b) => a.atS - b.atS);
    const mic = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      const r = rStart + j;
      let shift = 0; for (const s of ins) if (r >= s.atS * fs) shift += s.samples;
      const t = (r - shift) / (1 + eps);
      mic[j] = eps === 0 && Number.isInteger(t) ? (t >= 0 && t < acoustic.length ? acoustic[t] : 0) : interpAt(acoustic, t, kernelForRate(fs));
    }
    if (this.cfg.noise) {
      const nz = coloredNoise(n, Math.pow(10, this.cfg.noise.rmsDbfs / 20), this.cfg.noise.color ?? 'white', this.cfg.noise.seed ?? 11);
      const mod = noiseModulation(this.cfg.noise, fs);
      for (let j = 0; j < n; j++) mic[j] += mod ? nz[j] * mod(rStart + j) : nz[j];
    }
    const out = new Float32Array(n);
    for (let j = 0; j < n; j++) out[j] = this.cfg.clip === false ? mic[j] : Math.max(-1, Math.min(1, mic[j]));
    return out;
  }
}

/** Named rooms for `?audio=sim&room=<name>` and tests. Gains keep the mic well below clipping at −35 dBFS. */
// output 2 is the SUB in every built-in room, so it plays like one (2nd-order low-passes at 120 Hz)
const SUB = Object.freeze([{ type: 'lp', fHz: 120 }, { type: 'lp', fHz: 120 }]);
export const ROOMS = {
  ideal: { noise: { rmsDbfs: -100, color: 'white', seed: 1 }, channels: { 0: { delayMs: 10 }, 1: { delayMs: 12.5, gain: 0.8 }, 2: { delayMs: 13.37, gain: 1.5, filters: SUB } } },   // −100 dBFS: passes the WD-2 ambient floor
  default: {
    driftPpm: 8,
    noise: { rmsDbfs: -80, color: 'pink', seed: 3 },
    channels: {
      0: { delayMs: 10, gain: 1, filters: [{ type: 'hp', fHz: 60 }, { type: 'peak', fHz: 2000, q: 2, gainDb: 6 }], tail: { rt60S: 0.5, levelDb: -10 } },
      1: { delayMs: 10.6, gain: 0.9, filters: [{ type: 'hp', fHz: 60 }], tail: { rt60S: 0.5, levelDb: -10 } },
      2: { delayMs: 11.5, gain: 2, filters: [{ type: 'lp', fHz: 120 }, { type: 'lp', fHz: 120 }, { type: 'hp', fHz: 25 }], tail: { rt60S: 0.6, levelDb: -12 } },
    },
  },
  noisy: { driftPpm: 8, noise: { rmsDbfs: -50, color: 'pink', seed: 4 }, channels: { 0: { delayMs: 10 }, 1: { delayMs: 12.5 }, 2: { delayMs: 13.37, filters: SUB } } },
  slip: { driftPpm: 8, insertions: [{ atS: 17, samples: -1 }], channels: { 0: { delayMs: 10 }, 1: { delayMs: 12.5 }, 2: { delayMs: 13.37, filters: SUB } } },
  clip: { channels: { 0: { delayMs: 10, gain: 200 }, 1: { delayMs: 12.5 }, 2: { delayMs: 13.37, filters: SUB } } },
  silent: { channels: {} },
  // QE (loopback + sim, BUG-102 repro): a noisy home room like the D-060 cases — pink room noise −72 dBFS breathing at
  // 1 Hz by ±9 dB, speaker→mic coupling −46 dB (the mic reads low), so holds see 'noisy' and the margin is small
  'living-room-noisy': {
    label: 'living room, noisy',                                       // shown in the loopback banner (ux-spec §3.9.1)
    noise: { kind: 'modulated', rmsDbfs: -72, color: 'pink', modHz: 1, depthDb: 9, seed: 5 },
    channels: {
      0: { delayMs: 10, gain: 0.005, filters: [{ type: 'hp', fHz: 60 }, { type: 'peak', fHz: 2000, q: 2, gainDb: 6 }], tail: { rt60S: 0.5, levelDb: -10 } },
      1: { delayMs: 10.6, gain: 0.0045, filters: [{ type: 'hp', fHz: 60 }], tail: { rt60S: 0.5, levelDb: -10 } },
      2: { delayMs: 11.5, gain: 0.01, filters: [{ type: 'lp', fHz: 120 }, { type: 'lp', fHz: 120 }, { type: 'hp', fHz: 25 }], tail: { rt60S: 0.6, levelDb: -12 } },
    },
  },
  // QE (verify E2E): a chain WITHOUT its filters — like ideal, plus a deterministic +10 dB presence bump over ≥ 4 adjacent
  // thirds (≈ 3–6 kHz) on outs 0/1, so a verify run against a prediction from ideal/default is 'verify-implausible'
  unfiltered: { noise: { rmsDbfs: -100, color: 'white', seed: 1 }, channels: {
    0: { delayMs: 10, filters: [{ type: 'peak', fHz: 3300, q: 1.6, gainDb: 8 }, { type: 'peak', fHz: 5400, q: 1.6, gainDb: 8 }] },
    1: { delayMs: 12.5, gain: 0.8, filters: [{ type: 'peak', fHz: 3300, q: 1.6, gainDb: 8 }, { type: 'peak', fHz: 5400, q: 1.6, gainDb: 8 }] },
    2: { delayMs: 13.37, gain: 1.5, filters: SUB } } },
};

// ---- incremental rendering (team-lead 2026-12-23: the sim must not block the main thread; < 50 ms per task) ----
const nowMs = () => globalThis.performance?.now?.() ?? Date.now();

/**
 * Lazy overlap-add convolution y = x ∗ h: blocks are computed on demand (ensure), so the work spreads over many short
 * tasks. Same block scheme as fftConvolve. out[i] is final once done > i (y[i] depends on x[≤ i] only).
 * xAt(o, m) → Float64Array of x[o … o + m).
 */
export class LazyConv {
  /**
   * opts.window = [from, to] (the sim recorder's capture windows, gate 52118299337): only the outputs [from, to) are needed —
   * the convolution starts at the first BLOCK that reaches `from` (blocks stay on the same multiples of blk from 0, so the
   * values are bit-identical to the full convolution's) and stores out from that block (`base`). Without it: everything
   * from 0 (the live port, which also patches `out` in place).
   */
  constructor(xAt, len, h, { window = null } = {}) {
    this.xAt = xAt; this.len = len; this.h = h; this.hl = h.length;
    this.N = Math.max(nextPow2(2 * h.length), 1 << 16); this.blk = this.N - this.hl + 1;
    this.Hr = new Float64Array(this.N); this.Hi = new Float64Array(this.N); this.Hr.set(h); fft(this.Hr, this.Hi);
    const full = len + this.hl - 1;
    if (window) {
      const from = Math.max(0, Math.floor(window[0])), to = Math.min(full, Math.max(from, Math.ceil(window[1])));
      // a block starting at o adds into out[o, o + N): the first block that matters ends at ≥ from
      this.base = Math.min(len, Math.floor(Math.max(0, from - this.N + 1) / this.blk) * this.blk);
      this.end = to;
    } else { this.base = 0; this.end = full; }
    this.out = new Float64Array(Math.max(0, this.end - this.base)); this.done = this.base;
  }
  /** Highest index + 1 that is final (absolute). */
  get final() { return this.done >= this.len ? this.end : Math.min(this.done, this.end); }
  /** out[i] for an absolute index i (0 outside the stored span). */
  at(i) { const j = i - this.base; return j >= 0 && j < this.out.length ? this.out[j] : 0; }
  step() {
    const o = this.done, m = Math.min(this.blk, this.len - o), x = this.xAt(o, m), N = this.N;
    let any = false; for (let i = 0; i < m; i++) if (x[i] !== 0) { any = true; break; }
    if (any) {
      const re = new Float64Array(N), im = new Float64Array(N); re.set(x);
      fft(re, im);
      for (let k = 0; k < N; k++) { const r = re[k] * this.Hr[k] - im[k] * this.Hi[k]; im[k] = re[k] * this.Hi[k] + im[k] * this.Hr[k]; re[k] = r; }
      fft(re, im, true);
      const ob = o - this.base, lim = Math.min(N, this.out.length - ob);
      for (let i = 0; i < lim; i++) this.out[ob + i] += re[i];
    }
    this.done += m;
  }
  /** Make out[i] final; false if the deadline (performance.now ms) passed first. */
  ensure(i, deadline) {
    while (this.done < this.len && this.done <= i && this.done < this.end) { if (deadline !== undefined && nowMs() > deadline) return false; this.step(); }
    return true;
  }
}

/**
 * Incremental version of SimRoom.render for the sim capture: the same mic signal (drift, insertions, clip), produced
 * chunk by chunk within a time budget. parts: [{ buffers, r0, off?, gainAt, gainConst? }] (one per playback; the first carries the room
 * noise, generated per 65536-sample block). produce(upTo, deadline) appends samples up to index upTo (exclusive).
 */
export class MicStream {
  constructor(room, parts, n, kernel, { legacy = false } = {}) {   // legacy: tests only — the old full path (from 0, per-sample gain), for the bit-identity check
    this.room = room; this.n = n; this.pos = 0; this.kernel = kernel ?? kernelForRate(room.fs);
    this.hw = (this.kernel.halfWidth ?? 16) + 1;
    // gate 52118299337 (the sim recorder's windows fell 20–36 s behind on long takes): every 2 s window convolved its
    // playback from sample 0 (quadratic in the take) into full-length buffers. Now each part computes only the acoustic
    // range this window reads — t over j ∈ [0, n), the insertions and drift bounded, ± the interpolation half-width — and
    // stores only that (LazyConv window, acc from `base`): the same values, bit-identically, in linear total work
    const eps = (room.cfg.driftPpm ?? 0) * 1e-6, ins = room.cfg.insertions ?? [];
    const sPos = ins.reduce((a, x) => a + Math.max(0, x.samples), 0), sNeg = ins.reduce((a, x) => a + Math.min(0, x.samples), 0);
    this.parts = parts.map((p, pi) => {
      const total = Math.max(0, ...[...p.buffers.values()].map((b) => b.length));
      const off = p.off ?? 0, tMin = (p.r0 - sPos) / (1 + eps) - off, tMax = (p.r0 + n - sNeg) / (1 + eps) - off;
      const from = Math.floor(tMin) - this.hw - 1, to = Math.ceil(tMax) + this.hw + 2;
      const convs = [];
      for (const [out, buf] of p.buffers) {
        const h = room.irs.get(out);
        if (!h || !total) continue;
        // p.gainConst(o, m) (sim.js steadyGain): the block's gain when provably constant — the same products, without the
        // per-sample gain evaluation (the render tick's hotspot); null → per sample, as before
        convs.push(new LazyConv((o, m) => { needFrames(buf, o + m); const x = new Float64Array(m), g = legacy ? null : p.gainConst?.(o, m) ?? null;
          if (g !== null) { for (let i = 0; i < m; i++) { const k = o + i; x[i] = k < buf.length ? buf[k] * g : 0; } }
          else for (let i = 0; i < m; i++) { const k = o + i; x[i] = k < buf.length ? buf[k] * p.gainAt(k) : 0; }
          return x; }, total, h, legacy ? {} : { window: [from, to] }));
      }
      const full = convs.length ? Math.max(...convs.map((c) => c.len + c.hl - 1)) : 1;
      const base = legacy || !convs.length ? 0 : Math.max(0, Math.min(full, from)), end = !convs.length ? 1 : legacy ? full : Math.max(base, Math.min(full, to));
      return { r0: p.r0, off, convs, base, full, acc: new Float64Array(Math.max(1, end - base)), accDone: base, noise: pi === 0, prog: p.buffers.size > 0 };
    });
    this.nz = null; this.nzBlock = -1;
  }
  #accReady(part, idx, deadline) {
    for (const c of part.convs) if (!c.ensure(idx, deadline)) return false;
    const fin = Math.min(part.base + part.acc.length, ...part.convs.map((c) => c.final));
    for (let i = part.accDone; i < fin; i++) { let s = 0; for (const c of part.convs) if (i < c.len + c.hl - 1) s += c.at(i); part.acc[i - part.base] = s; }
    part.accDone = Math.max(part.accDone, fin);
    return true;
  }
  #noiseAt(j) {
    const cfg = this.room.cfg.noise; if (!cfg) return 0;
    const B = 65536, b = Math.floor(j / B);
    if (b !== this.nzBlock) { this.nz = coloredNoise(B, Math.pow(10, cfg.rmsDbfs / 20), cfg.color ?? 'white', (cfg.seed ?? 11) + 7919 * b); this.nzBlock = b; }
    this.mod ??= noiseModulation(cfg, this.room.fs) ?? false;
    return this.mod ? this.nz[j - b * B] * this.mod(j) : this.nz[j - b * B];
  }
  produce(upTo, deadline) {
    const end = Math.min(this.n, upTo), out = [];
    const eps = (this.room.cfg.driftPpm ?? 0) * 1e-6, fs = this.room.fs;
    const ins = [...(this.room.cfg.insertions ?? [])].sort((a, b) => a.atS - b.atS);
    while (this.pos < end) {
      const j = this.pos;
      let v = 0, ok = true;
      for (const p of this.parts) {
        // r: frames since the drift ORIGIN (the playback chain's first sample, sim.js); off: this playback's own start re
        // that origin (0 for a single program; a continuation's offset) — one continuous mic clock across a chain
        const r = p.r0 + j;
        let shift = 0; for (const s of ins) if (r >= s.atS * fs) shift += s.samples;
        const t = (r - shift) / (1 + eps) - p.off;
        if (!p.convs.length) continue;
        const need = Math.min(p.full - 1, p.base + p.acc.length - 1, Math.ceil(t) + this.hw);
        if (need >= 0 && need >= p.accDone && !this.#accReady(p, need, deadline)) { ok = false; break; }
        // acc holds [base, base + length) of the full acoustic signal (indices beyond the full length read 0, as before)
        const tl = t - p.base;                                            // exact: an integer shift to a smaller magnitude
        v += eps === 0 && Number.isInteger(t) ? (t >= 0 && t < p.full ? p.acc[t - p.base] ?? 0 : 0) : interpAt(p.acc, tl, this.kernel);
      }
      if (!ok) break;
      v += this.parts.length && this.parts[0].noise ? this.#noiseAt(j) * (this.room.cfg.noiseBursts && this.parts[0].prog ? burstGainAt(this.room.cfg, this.parts[0].r0 + j, fs) : 1) : 0;
      const mic = this.room.cfg.mic;                                       // E-93 test hook: self-noise BEFORE the input attenuation
      if (mic) {
        if (Number.isFinite(mic.selfNoiseHfDbfs)) { this.micRnd ??= (() => { let x = 0x9e3779b9; return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) / 4294967296) - 0.5; }; })(); v += this.micRnd() * Math.sqrt(12) * Math.pow(10, (mic.selfNoiseHfDbfs + 6) / 20); }
        v *= Math.pow(10, -(mic.attenuationDb ?? 0) / 20);
      }
      out.push(this.room.cfg.clip === false ? v : Math.max(-1, Math.min(1, v)));
      this.pos++;
      if ((this.pos & 1023) === 0 && deadline !== undefined && nowMs() > deadline) break;
    }
    return Float32Array.from(out);
  }
}
