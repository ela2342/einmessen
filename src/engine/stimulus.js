// Stimulus (engine-spec §1, stimulusVersion 1): periodic pink noise per channel, Sylvester-Hadamard sign pattern with
// row 0 unused, cyclic prefix per segment, cyclic suffix, and the program builder. Pure; Node and browser.
//
// THIS IS A FORMAT (architecture §3.2, AD A-6): stored raw recordings can only be re-analysed if this generator stays
// bit-identical. Never change stimulusVersion-1 behaviour; add a new version and keep the old one callable.

import { irfft, rfft } from './dsp/fft.js';
import { mulberry32 } from './dsp/prng.js';

export const STIMULUS_VERSIONS = [1];
export const CREST_MAX_DB = 14;

const pinkCache = new Map();

/**
 * Bin range of the stimulus band (E-03.2): k_lo = ceil(fLo/Δf), k_hi = floor(fHi/Δf), Δf = fs/L.
 */
export function stimulusBins(L, fs, bandHz) {
  const df = fs / L;
  return { kLo: Math.ceil(bandHz[0] / df - 1e-9), kHi: Math.min(L / 2 - 1, Math.floor(bandHz[1] / df + 1e-9)) };
}

/**
 * Unit-RMS periodic pink noise, float64, before scaling (E-03 steps 1–6, E-04).
 * Returns { x: Float64Array (rotated, RMS 1), seed (final, after the crest rule), seedRequested, rotation, crestDb }.
 */
/** LR4 high-pass magnitude x⁴/(1+x⁴), x = f/fc (E-03b; zero phase). */
export const lr4HpMag = (f, fc) => { const x4 = Math.pow(f / fc, 4); return x4 / (1 + x4); };

/** The cache key of a periodic pink unit (the same parameters always give the same unit, bit-exactly). */
export const pinkUnitKey = ({ seed, L, fs, bandHz, version = 1, hpHz = null }) => `${version}|${seed}|${L}|${fs}|${bandHz[0]}|${bandHz[1]}|${hpHz}`;

/**
 * BUG-095 (worker-live's 4× profile: the ladder's programme build on the main thread at each ramp start): put a unit computed
 * elsewhere (the engine worker, same code) into this thread's cache. The unit is pure and deterministic in its parameters.
 * NOTE (AD): once primed, every user of this cache — the programmes AND the governor's own period re-derivation in check()
 * / #withRamp — gets this same unit; there is no independent re-derivation. The governor's safety rests on what it measures
 * on the PLAYED content (scanBuffer peak/RMS/non-finite, signal shape, crest), never on that cross-check.
 */
export function primePinkUnit(params, unit) {
  if (!unit || !(unit.x instanceof Float64Array) || unit.x.length !== params.L) return false;
  const key = pinkUnitKey(params);
  // AD (engine-095): one key → one unit, forever — the first unit stays (the governor caches a PASSED shape verdict per key,
  // so a replaced unit would ride on a check it never had)
  if (pinkCache.has(key)) return false;
  pinkCache.set(key, unit);
  return true;
}

export function periodicPinkUnit({ seed, L, fs, bandHz, version = 1, hpHz = null }) {
  if (version !== 1 && version !== 2) throw new Error(`unknown stimulusVersion ${version}`);
  if (version === 1 && hpHz != null) throw new Error('stimulusVersion 1 has no protection high-pass');
  if (hpHz != null && !(hpHz > 0)) throw new Error('hpHz must be > 0');
  // v2 channels without an HP are generated exactly as v1 (only shaped channels differ)
  const key = pinkUnitKey({ seed, L, fs, bandHz, version, hpHz });
  const hit = pinkCache.get(key);
  if (hit) return hit;
  const { kLo, kHi } = stimulusBins(L, fs, bandHz);
  const df = fs / L;
  let s = seed;
  for (let attempt = 0; attempt < 1000; attempt++, s++) {
    const rnd = mulberry32(s);
    const re = new Float64Array(L / 2 + 1), im = new Float64Array(L / 2 + 1);
    for (let k = kLo; k <= kHi; k++) {
      const ph = 2 * Math.PI * rnd(), m = 1 / Math.sqrt(k * df);
      re[k] = m * Math.cos(ph); im[k] = m * Math.sin(ph);
    }
    const x = irfft(re, im, L);
    let ss = 0; for (let i = 0; i < L; i++) ss += x[i] * x[i];
    const g = 1 / Math.sqrt(ss / L);
    let peak = 0;
    for (let i = 0; i < L; i++) { x[i] *= g; const a = Math.abs(x[i]); if (a > peak) peak = a; }
    let crestDb = 20 * Math.log10(peak);
    // E-03b (v2): shape the spectrum with the LR4 HP magnitude, same phases, NO renormalisation (scale g of the unfiltered)
    let played = x, unfiltered = null;
    if (version === 2 && hpHz != null) {
      for (let k = kLo; k <= kHi; k++) { const h = lr4HpMag(k * df, hpHz); re[k] *= h; im[k] *= h; }
      played = irfft(re, im, L);
      let s2 = 0, pk = 0;
      for (let i = 0; i < L; i++) { played[i] *= g; s2 += played[i] * played[i]; const a = Math.abs(played[i]); if (a > pk) pk = a; }
      crestDb = 20 * Math.log10(pk / Math.sqrt(s2 / L));                   // crest of the PLAYED (filtered) signal
      unfiltered = x;
    }
    if (crestDb > CREST_MAX_DB) continue;                               // E-03.6
    // E-04: rotate so sample 0 is the zero crossing (sign change x[r−1] → x[r]) with the smallest |x[r]| + |x[r] − x[r−1]|
    let best = -1, bestV = Infinity;
    for (let r = 0; r < L; r++) {
      const a = played[r], b = played[(r - 1 + L) % L];
      if (!(a === 0 || (a > 0) !== (b > 0))) continue;
      const v = Math.abs(a) + Math.abs(a - b);
      if (v < bestV) { bestV = v; best = r; }
    }
    if (best < 0) best = 0;
    const xr = new Float64Array(L);
    for (let i = 0; i < L; i++) xr[i] = played[(i + best) % L];
    const out = { x: xr, seed: s, seedRequested: seed, rotation: best, crestDb, version, hpHz };
    if (unfiltered) { const ur = new Float64Array(L); for (let i = 0; i < L; i++) ur[i] = unfiltered[(i + best) % L]; out.xUnfiltered = ur; }
    pinkCache.set(key, out);
    return out;
  }
  throw new Error('periodicPinkUnit: no seed with acceptable crest factor');
}

/**
 * The Float32 period actually written for channel c (E-03.7) and its analysis reference X_c = FFT_L(float64 of that
 * Float32 period) (E-05). Returns { period: Float32Array, Xre, Xim (bins 0…L/2), seed, rotation, crestDb, levelDbfsRms }.
 */
export function channelStimulus({ seed, L, fs, bandHz, levelDbfsRms, version = 1, hpHz = null }) {
  const u = periodicPinkUnit({ seed, L, fs, bandHz, version, hpHz });
  const g = Math.pow(10, levelDbfsRms / 20);
  const period = new Float32Array(L);
  for (let i = 0; i < L; i++) period[i] = u.x[i] * g;
  const X = rfft(period, L);
  return { period, Xre: X.re, Xim: X.im, seed: u.seed, seedRequested: u.seedRequested, rotation: u.rotation,
           crestDb: u.crestDb, levelDbfsRms, hpHz: u.hpHz };
}

/** The Float32 period of channel c only (as channelStimulus, without the analysis FFT): for programs that only play it. */
export function channelPeriod({ seed, L, fs, bandHz, levelDbfsRms, version = 1, hpHz = null }) {
  const u = periodicPinkUnit({ seed, L, fs, bandHz, version, hpHz });
  const g = Math.pow(10, levelDbfsRms / 20);
  const period = new Float32Array(L);
  for (let i = 0; i < L; i++) period[i] = u.x[i] * g;
  return { period, seed: u.seed, rotation: u.rotation, crestDb: u.crestDb, levelDbfsRms, hpHz: u.hpHz };
}

/** Sylvester Hadamard entry H_M[i][j] = (−1)^popcount(i AND j) (E-07). */
export function hadamard(i, j) {
  let v = i & j, p = 0;
  while (v) { p ^= v & 1; v >>>= 1; }
  return p ? -1 : 1;
}

export function hadamardMatrix(M) {
  return Array.from({ length: M }, (_, i) => Array.from({ length: M }, (_, j) => hadamard(i, j)));
}

/** Smallest power of two ≥ C + 1 (row 0 unused, E-07/§1.2), at least 4 (engine-spec §0: M = 4 for C ≤ 3, S14). */
export function hadamardOrderFor(C) {
  let M = 4;
  while (M < C + 1) M *= 2;
  return M;
}

/** Hadamard rows per channel (E-07, v1.2): M = 4 → {1,2,3}; M = 8 → {1,2,4,7} (pairwise products avoid the used rows),
 *  then 3, 5, 6 for 5–7 channels; M = 16 → 1…C. Row 0 is never assigned. */
export function hadamardRowsFor(C) {
  const M = hadamardOrderFor(C);
  if (M === 4) return [1, 2, 3].slice(0, C);
  if (M === 8) return [1, 2, 4, 7, 3, 5, 6].slice(0, C);
  return Array.from({ length: C }, (_, i) => i + 1);
}

/** Sign σ_cs of the channel with Hadamard row `row` in segment s (E-07). */
export const segmentSign = (row, s, M) => hadamard(s % M, row);

/** Timeline in samples (engine-spec §1.3). r = 0 is the first stimulus sample. */
export function timeline(plan) {
  const fs = plan.sampleRate, L = plan.periodSamples, M = plan.hadamardOrder;
  const S = M * plan.blocks;
  const segSamples = plan.periodsPerSegment * L;
  const suffix = Math.round(plan.tSuffixS * fs);
  const playFrames = S * segSamples + suffix;
  const preroll = Math.round(plan.tPrerollS * fs), postroll = Math.round(plan.tPostrollS * fs);
  return { fs, L, M, S, segSamples, suffix, playFrames, preroll, postroll, fade: Math.round(plan.tFadeS * fs),
           recFrames: preroll + playFrames + postroll };
}

/**
 * Build the per-channel output buffers for a plan (E-08, E-09). Level is in the buffer (E-03.7, E-12 checks it);
 * fades are NOT in the buffer: they are a gain schedule on the master gain (E-10), returned as `fade`.
 * opts.fadesInBuffer (simulation only, S13) bakes the fade ramps into the buffers.
 * Returns { buffers: Map<out, Float32Array>, perChannel: [...stimulus metadata], playFrames, timeline, fade }.
 */
/**
 * BUG-095 (team-lead: written for any "known periodic sequence × known gain per segment", so §14's shifted copies use it
 * unchanged): the played layout of a plan channel — x[j] = gain_s · period[(j + phase) mod L] for j ∈ segment s. Hadamard:
 * phase 0, gain = the row's sign per segment, the suffix continuing the last segment's sign.
 */
export function planSegments(tl, row) {
  const { M, S, segSamples, suffix, playFrames } = tl, segs = [];
  for (let s = 0; s < S; s++) {
    const g = segmentSign(row, s, M), a = s * segSamples, b = a + segSamples;
    if (segs.length && segs[segs.length - 1].gain === g) segs[segs.length - 1].end = b; else segs.push({ start: a, end: b, gain: g });
  }
  if (suffix > 0) { const g = segmentSign(row, S - 1, M), a = S * segSamples; if (segs.length && segs[segs.length - 1].gain === g) segs[segs.length - 1].end = playFrames; else segs.push({ start: a, end: playFrames, gain: g }); }
  return { phase: 0, segments: segs };
}

export function buildProgram(plan, opts = {}) {
  const tl = timeline(plan);
  const { L, M, S, segSamples, suffix, playFrames } = tl;
  const buffers = new Map(), perChannel = [];
  const analysis = opts.analysis !== false;                            // BUG-095: a program that only PLAYS needs no X_c FFT
  for (const ch of plan.channels) {
    const sp = { seed: ch.seed, L, fs: plan.sampleRate, bandHz: plan.stimulusBandHz, hpHz: ch.stimulusHpHz ?? null,
                 levelDbfsRms: plan.levelDbfsRms + (ch.trimDb ?? 0), version: plan.stimulusVersion };
    const st = analysis ? channelStimulus(sp) : { ...channelPeriod(sp), Xre: null, Xim: null, seedRequested: ch.seed };
    const buf = new Float32Array(playFrames);
    const per = plan.periodsPerSegment;
    for (let s = 0; s < S; s++) {
      const sg = segmentSign(ch.row, s, M);
      for (let p = 0; p < per; p++) {
        const o = s * segSamples + p * L;
        if (sg > 0) buf.set(st.period, o);
        else for (let i = 0; i < L; i++) buf[o + i] = -st.period[i];
      }
    }
    const sgLast = segmentSign(ch.row, S - 1, M), o = S * segSamples;   // E-09 suffix continues segment S−1
    for (let i = 0; i < suffix; i++) buf[o + i] = sgLast * st.period[i % L];
    if (opts.fadesInBuffer) applyFade(buf, tl.fade);
    buffers.set(ch.out, buf);
    perChannel.push({ out: ch.out, seed: st.seed, seedRequested: st.seedRequested, rotation: st.rotation,
                      crestDb: st.crestDb, levelDbfsRms: st.levelDbfsRms, row: ch.row, X: analysis ? { re: st.Xre, im: st.Xim } : null,
                      period: st.period, layout: planSegments(tl, ch.row) });
  }
  return { buffers, perChannel, playFrames, timeline: tl,
           fade: { fadeFrames: tl.fade, fadeInEndFrame: tl.fade, fadeOutStartFrame: playFrames - tl.fade, endFrame: playFrames } };
}

/**
 * BUG-095 (B) (team-lead: "never materialise the plan"): the plan's played outputs as LAYOUTS — per output the scaled
 * period (channelPeriod, the same unit buildProgram writes) and planSegments' gain per segment — without building the
 * buffers. renderLayout(planLayouts(plan).get(out)) ≡ buildProgram(plan).buffers.get(out), bit for bit (tested).
 * → { layouts: Map<out, { period, phase, segments, frames }>, playFrames, timeline, fade }.
 */
export function planLayouts(plan) {
  const tl = timeline(plan), layouts = new Map();
  for (const ch of plan.channels) {
    const { period } = channelPeriod({ seed: ch.seed, L: tl.L, fs: plan.sampleRate, bandHz: plan.stimulusBandHz, hpHz: ch.stimulusHpHz ?? null,
                                       levelDbfsRms: plan.levelDbfsRms + (ch.trimDb ?? 0), version: plan.stimulusVersion });
    layouts.set(ch.out, { period, ...planSegments(tl, ch.row), frames: tl.playFrames });
  }
  return { layouts, playFrames: tl.playFrames, timeline: tl,
           fade: { fadeFrames: tl.fade, fadeInEndFrame: tl.fade, fadeOutStartFrame: tl.playFrames - tl.fade, endFrame: tl.playFrames } };
}

/** Linear fade-in over the first n samples and fade-out over the last n samples (gain 0 → 1 → 0). */
export function applyFade(buf, n) {
  const N = buf.length;
  for (let i = 0; i < n && i < N; i++) {
    const g = i / n;
    buf[i] *= g;
    buf[N - 1 - i] *= g;
  }
}

/** Master-gain value of the fade schedule at frame f (for sims and tests of E-10). */
export function fadeGainAt(fade, f) {
  if (f < 0 || f >= fade.endFrame) return 0;
  if (f < fade.fadeInEndFrame) return f / fade.fadeFrames;
  if (f >= fade.fadeOutStartFrame) return (fade.endFrame - 1 - f) / fade.fadeFrames;
  return 1;
}
