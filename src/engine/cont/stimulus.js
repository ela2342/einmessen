// engine-spec §14 (v1.136) E-100/E-101: the continuous measurement's stimulus and plan. ONE periodic pink sequence x of
// length L (E-03 steps with seed₀ = 4242); output c plays its own copy, circularly delayed by c·Δ:
//   x_c[n] = g_c · (HP_c ∗ x)[(n − c·Δ) mod L]
// g_c = the output's confirmed level, HP_c its E-03b stimulus protection high-pass (zero phase, in the spectrum, as the v2
// generator: same phases, no renormalisation). Pure; Node and browser. No rig values: everything comes from the plan.

import { irfft, rfft } from '../dsp/fft.js';
import { mulberry32 } from '../dsp/prng.js';
import { stimulusBins, lr4HpMag, CREST_MAX_DB } from '../stimulus.js';
import { SAMPLE_RATES } from '../../contracts/constants.js';

export const CONT_SEED = 4242;
export const CONT_DELTA_MIN_S = 0.9;              // E-101: Δ ≥ 0.9 s
export const CONT_T_PRE_S = 0.1;                  // E-101: default pre-guard
export const CONT_BAND_HZ = Object.freeze([16, 21000]);
export const CONT_AVERAGING = Object.freeze([1, 2, 4, 8, 16, 'inf']);   // E-107 τ in periods
export const CONT_DEFAULT_AVERAGING = 2;
/** The governor's SP-3 RMS window (adapter.js RMS_WINDOW; equality is tested): the declared level bounds every such window. */
export const CONT_RMS_WINDOW = 65536;

/** The largest RMS (linear) of any circular window of length W over one period v (exact, every start). */
function maxWindowRms(v, W) {
  const L = v.length, pre = new Float64Array(2 * L + 1);
  for (let i = 0; i < 2 * L; i++) pre[i + 1] = pre[i] + v[i % L] * v[i % L];
  let m = 0; for (let o = 0; o < L; o++) m = Math.max(m, pre[o + W] - pre[o]);
  return Math.sqrt(m / W);
}

/** E-101: L = the smallest power of two with floor(L/C)/fs ≥ Δ_min; Δ = floor(L/C). */
export function contSizes(C, fs) {
  if (!Number.isInteger(C) || C < 1) throw Object.assign(new Error('cont: at least one output'), { code: 'cont-plan' });
  if (!SAMPLE_RATES.includes(fs)) throw Object.assign(new Error(`cont: rate ${fs} not one of ${SAMPLE_RATES.join('/')}`), { code: 'cont-plan' });
  let L = 1024;
  while (Math.floor(L / C) / fs < CONT_DELTA_MIN_S) L *= 2;
  return { L, delta: Math.floor(L / C) };
}

/** E-103: hop = max(1024, L/128) at 44.1/48 kHz, twice that at 96 kHz. */
export const contHop = (L, fs) => Math.max(1024, L / 128) * (fs === 96000 ? 2 : 1);

const seqCache = new Map();

/**
 * The ONE sequence (E-100): pink, RMS 1, rotated (E-04) so sample 0 is the best zero crossing, and its HP-shaped copies
 * for every HP the plan uses. E-03.6 (crest ≤ 14 dB) must hold for EVERY played copy, so the seed advances from 4242
 * until all of them pass (deterministic). → { seed, rotation, x: Float64Array, shaped: Map<hpHz, Float64Array> }.
 */
const hpListOf = (hps) => [...new Set((hps ?? []).filter((h) => h != null))].sort((a, b) => a - b);
/** The cache key of contSequence (the same parameters always give the same sequence, bit-exactly). */
export const contSeqKey = ({ L, fs, hps = [], seed0 = CONT_SEED, bandHz = CONT_BAND_HZ }) => `${seed0}|${L}|${fs}|${bandHz[0]}|${bandHz[1]}|${hpListOf(hps).join(',')}`;
/** The governor's E-12a shape-verdict key of output copy hpHz of a plan's sequence (level-free, as the pink units'). */
export const contShapeKey = ({ seed, rotation, L, fs, hpHz }) => `cont|${seed}|${rotation}|${L}|${fs}|${hpHz}`;

/**
 * BUG-095 (worker-live, ×4: the Continuous start click, a 264 ms main-thread task, contSequence's FFTs and window-RMS pass
 * the largest part): put a sequence computed in the engine worker (contSequence there, the same code) into this thread's
 * cache. The trust model of primePinkUnit (AD): once primed, every reader — the plan, the governor's layouts, the stored
 * take — gets this same sequence, in full (every copy the key names, length L); the governor's safety rests on what it
 * scans on the PLAYED content. One key → one sequence, forever (a passed shape verdict is cached per seed/rotation).
 * value: { seed, rotation, scale, x: Float64Array(L), shaped: [[hpHz, Float64Array(L)], …] } → true when primed.
 */
// The spot check of a primed sequence (no FFT: ≤ 6 bins × (1 + the HP copies) × L multiply-adds — measured in Node at L = 131072: primeContSequence 2.4 ms warm / 4.1 ms first with no copy, 5.5 / 5.9 ms with two; ×4 throttled ≈ 4× that, in prepareContinuous's async step, never in the click): a few DFT bins of each array against the sequence its seed and
// rotation define — X_rot[k] / (S_seed[k] · HP(k) · e^{+j2πk·rotation/L}) is one real positive constant for every bin and
// copy (the scale g·norm, the same for the base and every copy). A wrong seed, rotation, HP shaping or scale fails it.
const SPOT_HZ = [500, 1000, 3000, 7000, 13000, 20000], SPOT_TOL = 1e-6;
function dftBin(v, k) {                                                 // Σ v[i] e^{−j2πki/L}, by a renormalised recurrence
  const L = v.length, a = -2 * Math.PI * k / L, cr = Math.cos(a), ci = Math.sin(a);
  let wr = 1, wi = 0, sr = 0, si = 0;
  for (let i = 0; i < L; i++) {
    sr += v[i] * wr; si += v[i] * wi;
    const t = wr * cr - wi * ci; wi = wr * ci + wi * cr; wr = t;
    if ((i & 1023) === 1023) { const m = Math.hypot(wr, wi); wr /= m; wi /= m; }
  }
  return [sr, si];
}
function spotMatches({ L, fs, seed0 = CONT_SEED, bandHz = CONT_BAND_HZ }, seed, rotation, x, shaped) {
  if (!(Number.isInteger(seed) && seed >= seed0 && seed < seed0 + 1000 && Number.isInteger(rotation) && rotation >= 0 && rotation < L)) return false;
  const { kLo, kHi } = stimulusBins(L, fs, bandHz), df = fs / L, rnd = mulberry32(seed), ph = new Float64Array(kHi + 1);
  for (let k = kLo; k <= kHi; k++) ph[k] = 2 * Math.PI * rnd();
  const bins = SPOT_HZ.map((f) => Math.round(f / df)).filter((k) => k >= kLo && k <= kHi);
  let c0 = null;
  const ok = (v, hp) => {
    let n = 0;
    for (const k of bins) {
      const h = hp == null ? 1 : lr4HpMag(k * df, hp);
      if (h < 0.5) continue;
      const [yr, yi] = dftBin(v, k), m = h / Math.sqrt(k * df), th = ph[k] + 2 * Math.PI * ((k * rotation) % L) / L;
      const er = m * Math.cos(th), ei = m * Math.sin(th), d = er * er + ei * ei;
      const qr = (yr * er + yi * ei) / d, qi = (yi * er - yr * ei) / d;   // y / expected
      if (!(qr > 0)) return false;
      c0 ??= qr;
      if (Math.abs(qr - c0) > SPOT_TOL * c0 || Math.abs(qi) > SPOT_TOL * c0) return false;
      n++;
    }
    return n >= 2;
  };
  return ok(x, null) && [...shaped].every(([h, y]) => ok(y, h));
}

export function primeContSequence(params, value) {
  const key = contSeqKey(params), L = params.L, hpList = hpListOf(params.hps);
  if (seqCache.has(key) || !value || !Number.isInteger(value.seed) || !Number.isInteger(value.rotation) || !(value.scale > 0 && value.scale <= 1)) return false;
  const full = (a) => a instanceof Float64Array && a.length === L && a.every(Number.isFinite);
  const shaped = new Map(Array.isArray(value.shaped) ? value.shaped : []);
  if (!full(value.x) || shaped.size !== hpList.length || !hpList.every((h) => full(shaped.get(h)))) return false;
  if (!spotMatches(params, value.seed, value.rotation, value.x, shaped)) return false;
  seqCache.set(key, Object.freeze({ seed: value.seed, rotation: value.rotation, scale: value.scale, x: value.x, shaped }));
  if (seqCache.size > 16) seqCache.delete(seqCache.keys().next().value);
  return true;
}

/** Tests only: forget the cached sequences (so a test sees a cache miss and the prime path). */
export function _clearContSequences() { seqCache.clear(); }
/** Whether this thread's cache already holds the sequence (no FFT needed for it). */
export const hasContSequence = (params) => seqCache.has(contSeqKey(params));

export function contSequence({ L, fs, hps = [], seed0 = CONT_SEED, bandHz = CONT_BAND_HZ }) {
  const hpList = hpListOf(hps);
  const key = contSeqKey({ L, fs, hps, seed0, bandHz });
  const hit = seqCache.get(key);
  if (hit) return hit;
  const { kLo, kHi } = stimulusBins(L, fs, bandHz), df = fs / L;
  for (let attempt = 0, s = seed0; attempt < 1000; attempt++, s++) {
    const rnd = mulberry32(s);
    const re = new Float64Array(L / 2 + 1), im = new Float64Array(L / 2 + 1);
    for (let k = kLo; k <= kHi; k++) { const ph = 2 * Math.PI * rnd(), m = 1 / Math.sqrt(k * df); re[k] = m * Math.cos(ph); im[k] = m * Math.sin(ph); }
    const x = irfft(re, im, L);
    let ss = 0; for (let i = 0; i < L; i++) ss += x[i] * x[i];
    const g = 1 / Math.sqrt(ss / L);
    for (let i = 0; i < L; i++) x[i] *= g;
    const crest = (v) => { let s2 = 0, pk = 0; for (let i = 0; i < L; i++) { s2 += v[i] * v[i]; const a = Math.abs(v[i]); if (a > pk) pk = a; } return 20 * Math.log10(pk / Math.sqrt(s2 / L)); };
    if (crest(x) > CREST_MAX_DB) continue;
    const shaped = new Map();
    let ok = true;
    for (const hp of hpList) {
      const r2 = Float64Array.from(re), i2 = Float64Array.from(im);
      for (let k = kLo; k <= kHi; k++) { const h = lr4HpMag(k * df, hp); r2[k] *= h; i2[k] *= h; }
      const y = irfft(r2, i2, L);
      for (let i = 0; i < L; i++) y[i] *= g;                            // the scale of the unfiltered (as the v2 generator)
      if (crest(y) > CREST_MAX_DB) { ok = false; break; }
      shaped.set(hp, y);
    }
    if (!ok) continue;
    // E-04 on the base sequence: one rotation for all copies (they are one sequence)
    let best = 0, bestV = Infinity;
    for (let r = 0; r < L; r++) {
      const a = x[r], b = x[(r - 1 + L) % L];
      if (!(a === 0 || (a > 0) !== (b > 0))) continue;
      const v = Math.abs(a) + Math.abs(a - b);
      if (v < bestV) { bestV = v; best = r; }
    }
    // SP-3: with L > the governor's RMS window, a window of the period can be a little louder than the period's mean. The
    // copies are scaled so that NO window of any copy exceeds RMS 1, i.e. the declared level is an upper bound of every
    // window (they play ≈ 0.1 dB below it on average; the ladder confirmed the level for the louder of the two)
    const W = Math.min(CONT_RMS_WINDOW, L);
    const worst = Math.max(maxWindowRms(x, W), ...[...shaped.values()].map((y) => maxWindowRms(y, W)));
    const norm = worst > 1 ? 1 / worst : 1;
    const rot = (v) => { const o = new Float64Array(L); for (let i = 0; i < L; i++) o[i] = v[(i + best) % L] * norm; return o; };
    const out = Object.freeze({ seed: s, rotation: best, scale: norm, x: rot(x), shaped: new Map([...shaped].map(([h, y]) => [h, rot(y)])) });
    seqCache.set(key, out);
    if (seqCache.size > 16) seqCache.delete(seqCache.keys().next().value);
    return out;
  }
  throw new Error('contSequence: no seed with acceptable crest factor');
}

/** The Float32 period output c writes: g_c · (HP_c ∗ x), unrotated by c·Δ (the delay is the layout's phase). */
export function contPeriod(seq, hpHz, levelDbfsRms) {
  const src = hpHz == null ? seq.x : seq.shaped.get(hpHz);
  if (!src) throw new Error(`contPeriod: no copy for HP ${hpHz}`);
  const g = Math.pow(10, levelDbfsRms / 20), L = src.length, p = new Float32Array(L);
  for (let i = 0; i < L; i++) p[i] = src[i] * g;
  return p;
}

/**
 * E-05 for §14: the reference X = FFT_L of the BASE sequence as written (Float32, unit level), and per output the
 * magnitude correction g_c·|HP_c(f)| the slot is divided by (E-103).
 */
export function contReference(seq, fs) {
  const L = seq.x.length, x32 = Float32Array.from(seq.x), X = rfft(x32, L);
  return { Xre: X.re, Xim: X.im, L, fs };
}

/**
 * The continuous plan (E-100/E-101). channels: [{ out, kind, levelDbfsRms (the CONFIRMED level), stimulusHpHz, driverId? }]
 * in measurement order (slot c = index). → { kind: 'cont', sampleRate, L, delta, hop, tPreS, seed, rotation, channels }.
 */
export function buildContPlan({ channels, sampleRate = 48000, tPreS = CONT_T_PRE_S }) {
  if (!Array.isArray(channels) || !channels.length) throw Object.assign(new Error('cont: no channels'), { code: 'cont-plan' });
  const outs = channels.map((c) => c.out);
  if (new Set(outs).size !== outs.length || !outs.every((o) => Number.isInteger(o) && o >= 0)) throw Object.assign(new Error('cont: outputs must be distinct integers ≥ 0'), { code: 'cont-plan' });
  for (const c of channels) {
    if (!(typeof c.levelDbfsRms === 'number' && Number.isFinite(c.levelDbfsRms))) throw Object.assign(new Error(`cont: output ${c.out + 1} needs its confirmed level`), { code: 'cont-plan' });
    if (c.stimulusHpHz != null && !(c.stimulusHpHz >= 20 && c.stimulusHpHz <= 10000)) throw Object.assign(new Error(`cont: output ${c.out + 1}: stimulus HP 20…10000 Hz`), { code: 'cont-plan' });
  }
  if (!(tPreS >= 0.02 && tPreS <= 1)) throw Object.assign(new Error('cont: tPreS 0.02…1 s'), { code: 'cont-plan' });
  const { L, delta } = contSizes(channels.length, sampleRate);
  const seq = contSequence({ L, fs: sampleRate, hps: channels.map((c) => c.stimulusHpHz ?? null) });
  return Object.freeze({ kind: 'cont', sampleRate, L, delta, hop: contHop(L, sampleRate), tPreS, seed: seq.seed, rotation: seq.rotation,
    channels: Object.freeze(channels.map((c, i) => Object.freeze({ out: c.out, kind: c.kind ?? 'main', levelDbfsRms: c.levelDbfsRms, stimulusHpHz: c.stimulusHpHz ?? null,
      slot: i, ...(c.driverId ? { driverId: c.driverId } : {}) }))) });
}

/**
 * The played layouts of a continuous plan over `frames` frames (layout-player-core.js form): output c = its period with
 * phase (−c·Δ) mod L, one segment of gain 1. → Map<out, { period, phase, segments, frames }>.
 */
export function contLayouts(plan, frames) {
  const seq = contSequence({ L: plan.L, fs: plan.sampleRate, hps: plan.channels.map((c) => c.stimulusHpHz) });
  if (seq.seed !== plan.seed || seq.rotation !== plan.rotation) throw Object.assign(new Error('cont: the plan\'s sequence does not regenerate'), { code: 'cont-plan' });
  const L = plan.L;
  return new Map(plan.channels.map((c) => [c.out, { period: contPeriod(seq, c.stimulusHpHz, c.levelDbfsRms), phase: (((-c.slot * plan.delta) % L) + L) % L,
                                                    segments: [{ start: 0, end: frames, gain: 1 }], frames }]));
}
