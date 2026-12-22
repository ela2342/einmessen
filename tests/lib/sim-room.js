// Simulated room with known truth, for engine tests (L-P01). Independent of src/:
// The engine resamples with a 32-tap Kaiser sinc (D-015); this simulator uses a 129-tap Kaiser sinc
// (half-width 64, beta 12, engine-spec §8.1), verified against analytic sines in tests/unit/lib-harness.test.js.
//
// Model:  mic(i) = sum_c (x_c * h_c)(t_i) + noise(i),   t_i = i * (1 - ppm*1e-6) - offset
//   x_c  stimulus per output channel (what the adapter plays)
//   h_c  known impulse response per channel (truth; its DFT is the true transfer function)
//   ppm  mic clock drift relative to the output clock (positive: the lag grows over time,
//        same convention as spike/sim_t4.js)
//   offset  start offset of the capture in samples (may be fractional)
import { convolve, besselI0 } from './signal.js';
import { gaussian } from './rng.js';

// engine-spec §8.1 (E-43): higher-quality kernel than the engine (engine: Kaiser sinc 32 taps, D-015)
const HW = 64, PHASES = 4096, BETA = 12;
let table = null;
function kernelTable() {
  if (table) return table;
  // table[p * (2HW+1) + j] = kernel at distance (j - HW) - p/PHASES, p = 0..PHASES
  table = new Float64Array((PHASES + 1) * (2 * HW + 1));
  const i0b = besselI0(BETA);
  for (let p = 0; p <= PHASES; p++) for (let j = 0; j <= 2 * HW; j++) {
    const x = j - HW - p / PHASES, r = x / HW;
    const w = Math.abs(r) >= 1 ? 0 : besselI0(BETA * Math.sqrt(1 - r * r)) / i0b;
    const s = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    table[p * (2 * HW + 1) + j] = s * w;
  }
  return table;
}

// Band-limited fractional delay as an FIR (Kaiser-windowed sinc). This IS the truth:
// compare the engine's result against the DFT of this array, not against exp(-jwd).
export function fracDelayIR(delay, gain = 1, halfWidth = 32, beta = 9) {
  const n = Math.ceil(delay) + halfWidth + 1, h = new Float64Array(n), i0b = besselI0(beta);
  for (let k = Math.max(0, Math.floor(delay) - halfWidth + 1); k < n; k++) {
    const x = k - delay, r = x / halfWidth;
    if (Math.abs(r) >= 1) continue;
    const s = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    h[k] = gain * s * besselI0(beta * Math.sqrt(1 - r * r)) / i0b;
  }
  return h;
}

// Sum of IRs (e.g. direct sound + reflections), each [delay, gain].
export function multipathIR(paths, halfWidth = 32) {
  const parts = paths.map(([d, g]) => fracDelayIR(d, g, halfWidth));
  const h = new Float64Array(Math.max(...parts.map((p) => p.length)));
  for (const p of parts) for (let i = 0; i < p.length; i++) h[i] += p[i];
  return h;
}

// Exponentially decaying seeded noise tail (diffuse field), starting at `start`, RT60 in samples.
export function decayTail(length, start, rt60, level, seed) {
  const g = gaussian(seed), h = new Float64Array(length), k = Math.log(1000) / rt60;
  for (let i = start; i < length; i++) h[i] = level * g() * Math.exp(-k * (i - start));
  return h;
}

// Read signal a at fractional position t with the Kaiser-sinc kernel (0 outside a).
function interp(a, t) {
  const k0 = Math.floor(t), frac = t - k0, tab = kernelTable();
  const pf = frac * PHASES, p = Math.floor(pf), w = pf - p, row0 = p * (2 * HW + 1), row1 = row0 + 2 * HW + 1;
  let s = 0;
  for (let j = 0; j <= 2 * HW; j++) {
    const idx = k0 + j - HW;
    if (idx < 0 || idx >= a.length) continue;
    s += a[idx] * (tab[row0 + j] * (1 - w) + tab[row1 + j] * w);
  }
  return s;
}

// Kellet "economy" pink filter on seeded white noise, scaled to the requested RMS afterwards.
function pinkNoise(n, seed) {
  const g = gaussian(seed), y = new Float64Array(n);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < n; i++) {
    const w = g();
    b0 = 0.99765 * b0 + w * 0.0990460; b1 = 0.96300 * b1 + w * 0.2965164; b2 = 0.57000 * b2 + w * 1.0526913;
    y[i] = b0 + b1 + b2 + w * 0.1848;
  }
  return y;
}

/**
 * Render what the mic records.
 * @param {object} o
 * @param {Float64Array[]} o.stimuli  one signal per channel (same length)
 * @param {Float64Array[]} o.irs      one IR per channel (truth)
 * @param {number} [o.length]         mic samples to produce (default stimulus length + longest IR)
 * @param {number} [o.ppm=0]          mic clock drift
 * @param {number} [o.offset=0]       capture start offset in samples
 * @param {{rms:number, seed:number, color?:'white'|'pink'}} [o.noise]  additive noise (absolute RMS)
 * @param {number} [o.clip]           clip the mic signal at ±clip
 * @param {{at:number, len:number}[]} [o.dropouts]  zeroed sample ranges (lost render quanta)
 * @param {{at:number, samples:number}[]} [o.slips]  clock slips: samples lost (>0) or inserted (<0) from mic index `at`
 * @returns {{mic: Float64Array, clean: Float64Array, noise: Float64Array|null}}
 */
export function renderRoom(o) {
  const { stimuli, irs } = o;
  if (stimuli.length !== irs.length) throw new Error('renderRoom: one IR per stimulus channel');
  const n = stimuli[0].length, hmax = Math.max(...irs.map((h) => h.length));
  const acoustic = new Float64Array(n + hmax - 1);
  stimuli.forEach((x, c) => {
    if (x.length !== n) throw new Error('renderRoom: stimuli must have equal length');
    const y = convolve(x, irs[c]);
    for (let i = 0; i < y.length; i++) acoustic[i] += y[i];
  });
  const len = o.length ?? acoustic.length, ppm = o.ppm ?? 0, offset = o.offset ?? 0;
  // clock slips (engine-spec S11a, AD T-2): from mic sample `at` on, `samples` > 0 input samples are lost
  // (the signal jumps ahead), < 0 inserted (the signal repeats); applied on top of drift
  const slips = [...(o.slips ?? [])].sort((a, b) => a.at - b.at);
  const slipAt = (i) => { let s = 0; for (const x of slips) if (i >= x.at) s += x.samples; return s; };
  const clean = new Float64Array(len);
  const exact = ppm === 0 && Number.isInteger(offset) && slips.every((x) => Number.isInteger(x.samples));
  const r = 1 - ppm * 1e-6;
  for (let i = 0; i < len; i++) {
    const t = i * r - offset + slipAt(i);
    if (exact) clean[i] = t >= 0 && t < acoustic.length ? acoustic[t] : 0;
    else clean[i] = interp(acoustic, t);
  }
  let noise = null;
  const mic = Float64Array.from(clean);
  if (o.noise) {
    const raw = o.noise.color === 'pink' ? pinkNoise(len, o.noise.seed) : (() => {
      const g = gaussian(o.noise.seed), a = new Float64Array(len); for (let i = 0; i < len; i++) a[i] = g(); return a; })();
    let s = 0; for (let i = 0; i < len; i++) s += raw[i] * raw[i];
    const k = o.noise.rms / Math.sqrt(s / len);
    noise = raw.map((v) => v * k);
    for (let i = 0; i < len; i++) mic[i] += noise[i];
  }
  if (o.clip) for (let i = 0; i < len; i++) mic[i] = Math.max(-o.clip, Math.min(o.clip, mic[i]));
  for (const d of o.dropouts ?? []) mic.fill(0, d.at, Math.min(len, d.at + d.len));
  return { mic, clean, noise };
}
