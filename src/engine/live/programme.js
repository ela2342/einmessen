// Programme-input analysis (architecture §13.2, AE ruling 2026-12-23). ANALYSIS ONLY: nothing here plays, and nothing
// feeds the level ladder or the acoustic watchdog. Pure; Node-testable.
//  - 'programme-rta': the same multi-resolution RTA as the mic (bands, averaging, peak hold, resolution-limited rule), no
//    mic cal, default Z, unit "dBFS (electrical)". channel = index into the selected channels, or 'sum' = POWER sum
//    P_L + P_R ("L+R (power)"; the mic sees ≈ |H_L|²P_L + |H_R|²P_R).
//  - 'programme-slm': unweighted RMS (F/S exponential, Leq since reset), sample peak, true peak (4× oversampling with a
//    Kaiser-windowed sinc, BS.1770 style, dBTP). No A/C weighting on an electrical signal.
//  - ProgrammeDiff (P1, 'programme-diff'): mic − programme power ratio per 1/6 oct, exponential τ ≥ 10 s (default 15 s)
//    on both; hidden: programme < strongest band − 50 dB, or mic < ambient + 10 dB (ambient from captureAmbient, stale
//    after 30 min → 'ambient-stale', rule dropped); normalised to the median over 200 Hz–2 kHz; "approximate (power ratio)".

import { Rta, rtaSizes, bandCentres } from './rta.js';
import { SoundLevelMeter } from './slm.js';
import { kaiserSinc } from '../dsp/resample.js';

export const PROGRAMME_UNIT = 'dBFS (electrical)';
export const PROGRAMME_SUM_LABEL = 'L+R (power)';
export const DIFF_MIN_TAU_S = 10, DIFF_DEFAULT_TAU_S = 15, DIFF_PROG_RANGE_DB = 50, DIFF_AMBIENT_MARGIN_DB = 10, AMBIENT_MAX_AGE_MS = 30 * 60 * 1000;
export const DIFF_NORM_BAND_HZ = Object.freeze([200, 2000]);
export const DIFF_LABEL = 'approximate (power ratio)';
const MAX_RATE_HZ = 20;
const db10 = (x) => (x > 0 ? 10 * Math.log10(x) : -Infinity);
const db20 = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);

/** 4× true-peak detector (polyphase Kaiser sinc, 12 taps per phase), state carried across chunks. */
export class TruePeak {
  constructor(hw = 6, beta = 7) {
    this.hw = hw; this.hist = new Float64Array(2 * hw); this.peak = 0;
    this.ph = [0.25, 0.5, 0.75].map((f) => Float64Array.from({ length: 2 * hw }, (_, j) => kaiserSinc(f + (hw - 1) - j, hw, beta)));
  }
  reset() { this.peak = 0; }
  /** Returns the max |x| over the chunk incl. the inter-sample values (the inter-sample ones lag by hw samples). */
  push(x) {
    const T = 2 * this.hw, h = this.hist;
    let pk = this.peak;
    for (let i = 0; i < x.length; i++) {
      for (let j = 0; j < T - 1; j++) h[j] = h[j + 1];
      h[T - 1] = x[i];
      const a = Math.abs(x[i]); if (a > pk) pk = a;
      for (const c of this.ph) { let s = 0; for (let j = 0; j < T; j++) s += h[j] * c[j]; const b = Math.abs(s); if (b > pk) pk = b; }
    }
    this.peak = pk;
  }
}

class ProgrammeRta {
  constructor(fs, { channel = 0, bands = 3, weighting = 'Z', averaging = 'F', peakHold = false }, nCh) {
    if (!(channel === 'sum' || (Number.isInteger(channel) && channel >= 0 && channel < nCh)))
      throw Object.assign(new Error(`programme-rta: channel must be 0…${nCh - 1} or 'sum'`), { code: 'programme-channels' });
    this.channel = channel; this.peakHold = peakHold;
    this.idx = channel === 'sum' ? [...Array(nCh).keys()] : [channel];
    this.rtas = this.idx.map(() => new Rta({ fs, bands, weighting, averaging, peakHold: false }));
    this.nLF = this.rtas[0].nLF; this.reset();
  }
  reset() { for (const r of this.rtas) r.reset(); this.hold = null; this.sum = null; }
  frame(rings, head) {
    const avgs = this.rtas.map((r, j) => r.frame(rings[this.idx[j]], head));
    this.sum = Float64Array.from(avgs[0], (_, i) => avgs.reduce((s, a) => s + a[i], 0));
    if (this.peakHold) { if (!this.hold) this.hold = Float64Array.from(this.sum); else for (let i = 0; i < this.sum.length; i++) this.hold[i] = Math.max(this.hold[i], this.sum[i]); }
  }
  read() {
    const base = this.rtas[0].read();
    return { ...base, source: 'programme', channel: this.channel, calibrated: false, micCalSha: null, unitLabel: PROGRAMME_UNIT,
             channelLabel: this.channel === 'sum' ? PROGRAMME_SUM_LABEL : null,
             dbfs: this.sum ? Float32Array.from(this.sum, db10) : null, peakDbfs: this.hold ? Float32Array.from(this.hold, db10) : null };
  }
}

class ProgrammeLevel {
  constructor(fs, { timeWeighting = 'F' }, nCh, ownOutput) {
    this.ownOutput = ownOutput;
    this.m = [...Array(nCh).keys()].map(() => ({ slm: new SoundLevelMeter({ fs, weighting: 'Z', timeWeighting }), tp: new TruePeak(), sp: 0 }));
    this.timeWeighting = timeWeighting;
  }
  reset() { for (const c of this.m) { c.slm.reset(); c.tp.reset(); c.sp = 0; } }
  push(chans) {
    this.m.forEach((c, j) => { const x = chans[j]; c.slm.push(x); c.tp.push(x); for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > c.sp) c.sp = a; } });
  }
  read() {
    const perChannel = this.m.map((c, j) => { const r = c.slm.read();
      return { channel: j, levelDbfs: r.levelDbfs, leqDbfs: r.leqDbfs, samplePeakDbfs: db20(c.sp), truePeakDbtp: db20(c.tp.peak), peakRecentDbfs: r.peakRecentDbfs, ownOutput: !!this.ownOutput?.[j] }; });
    return { source: 'programme', timeWeighting: this.timeWeighting, perChannel, truePeakDbtp: Math.max(...perChannel.map((p) => p.truePeakDbtp)), unitLabel: PROGRAMME_UNIT };
  }
}

/**
 * Programme stream core: frame-stamped multi-channel chunks { frame, channels: [Float32Array…] }; subscriptions
 * 'programme-rta' / 'programme-slm'; feeds every linked ProgrammeDiff. Gaps are counted, never filled.
 */
export class ProgrammeCore {
  constructor({ fs, channels = 1, ownOutput = null, sharedWithMic = false, emit }) {
    this.fs = fs; this.nCh = channels; this.ownOutput = ownOutput; this.emit = emit; this.sharedWithMic = !!sharedWithMic;
    this.progTfs = new Set();                                           // US-024 ProgrammeTf instances (linked by the LiveCore)
    const { nLF } = rtaSizes(fs);
    this.rings = [...Array(channels).keys()].map(() => new Float64Array(nLF + 8192)); this.head = 0; this.filled = 0;
    this.subs = new Map(); this.diffs = new Set(); this.nextFrame = null; this.dropped = 0; this.sinceHop = 0; this.hop = Math.round(fs / 15);
  }
  subscribe(id, o) {
    if (o.layer === 'programme-rta') this.subs.set(id, { layer: o.layer, inst: new ProgrammeRta(this.fs, o, this.nCh), lastEmit: -Infinity });
    else if (o.layer === 'programme-slm') this.subs.set(id, { layer: o.layer, inst: new ProgrammeLevel(this.fs, o, this.nCh, this.ownOutput), lastEmit: -Infinity });
    else throw Object.assign(new Error(`programme core: unknown layer ${o.layer}`), { code: 'layer-unknown' });
  }
  unsubscribe(id) { this.subs.delete(id); }
  reset() { for (const s of this.subs.values()) s.inst.reset(); }
  push(frame, chans) {
    if (this.nextFrame !== null && frame !== this.nextFrame) {
      if (frame > this.nextFrame) { this.dropped += frame - this.nextFrame; for (const d of this.diffs) d.gap('programme'); }
      else return;
    }
    const n = chans[0].length;
    for (const t of this.progTfs) t.pushProgramme(frame, chans.length >= this.nCh ? chans.slice(0, this.nCh) : chans);   // raw chunks, own ring and gap handling
    this.nextFrame = frame + n;
    const N = this.rings[0].length;
    for (let i = 0; i < n; i++) { for (let c = 0; c < this.nCh; c++) this.rings[c][this.head] = (chans[c] ?? chans[0])[i]; this.head = (this.head + 1) % N; }
    this.filled = Math.min(N, this.filled + n);
    const tS = this.nextFrame / this.fs;
    for (const s of this.subs.values()) if (s.layer === 'programme-slm') s.inst.push(chans);
    this.sinceHop += n;
    let due = false;
    if (this.sinceHop >= this.hop) { this.sinceHop %= this.hop; due = true; }
    if (due && this.filled >= this.rings[0].length - 8192) for (const d of this.diffs) d.progFrame(this.rings, this.head, tS);
    for (const [id, s] of this.subs) {
      if (s.layer === 'programme-rta') { if (!due || this.filled < s.inst.nLF) continue; s.inst.frame(this.rings, this.head); if (!s.inst.sum) continue; }
      if (tS - s.lastEmit >= 1 / MAX_RATE_HZ) { s.lastEmit = tS; this.emit(id, { layer: s.layer, ...s.inst.read(), at: tS, dropped: this.dropped }); }
    }
    this.dropped = 0;
  }
}

/** P1 'programme-diff' (AE): fed by the mic core (micFrame) and the programme core (progFrame); read() any time. */
export class ProgrammeDiff {
  constructor({ fs, tauS = DIFF_DEFAULT_TAU_S, ambient = null, micCal = null, nowMs = () => Date.now(), live = null }) {
    if (!(tauS >= DIFF_MIN_TAU_S)) throw Object.assign(new Error(`programme-diff: tauS ≥ ${DIFF_MIN_TAU_S} s`), { code: 'tf-options' });
    this.fs = fs; this.tauS = tauS; this.nowMs = nowMs; this.live = live;
    this.mic = new Rta({ fs, bands: 6, weighting: 'Z', averaging: tauS });
    if (micCal) this.mic.setMicCal(micCal);
    this.prog = null; this.progN = 0; this.micT0 = null; this.progT0 = null; this.micT = null; this.progT = null;
    this.warnings = new Set(); this.setAmbient(ambient);
    this.fc = bandCentres(6);
  }
  setAmbient(a) { this.ambient = a ?? null; }
  setMicCal(m) { this.mic.setMicCal(m); this.micT0 = null; }
  gap(which) { this.warnings.add('capture-gap'); }
  micFrame(ring, head, tS) { if (this.micT0 === null) this.micT0 = tS; this.micT = tS; this.mic.frame(ring, head); }
  progFrame(rings, head, tS) {
    if (!this.prog) { this.prog = rings.map(() => new Rta({ fs: this.fs, bands: 6, weighting: 'Z', averaging: this.tauS })); }
    if (this.progT0 === null) this.progT0 = tS; this.progT = tS;
    this.prog.forEach((r, c) => r.frame(rings[c], head));
  }
  read() {
    const G = this.fc.length, diffDb = new Float32Array(G).fill(NaN), hidden = new Uint8Array(G), warnings = new Set(this.warnings);
    const base = { layer: 'programme-diff', fHz: Float32Array.from(this.fc), tauS: this.tauS, calibrated: !!this.mic.micCal, label: DIFF_LABEL };
    const m = this.mic.avg, p = this.prog?.map((r) => r.avg);
    if (!m || !p || p.some((x) => !x)) return { ...base, diffDb, hidden, offsetDb: null, settled: false, warnings: [...warnings], status: 'waiting' };
    const P = Float64Array.from(m, (_, i) => p.reduce((s, a) => s + a[i], 0));
    let pmax = 0; for (const v of P) pmax = Math.max(pmax, v);
    let amb = null, ambientState;
    if (!this.ambient && this.live) {                                   // BUG-044: the live session's per-bin ambient, 1/6 oct, current cal
      const a = this.live(this.mic); ambientState = a.status;
      if (a.status === 'missing') warnings.add('ambient-missing'); else if (a.status === 'stale') warnings.add('ambient-stale'); else amb = { spectrum: a.db };
    } else if (!this.ambient) warnings.add('ambient-missing');
    else if (ambientState === undefined && this.nowMs() - Date.parse(this.ambient.at) > AMBIENT_MAX_AGE_MS) warnings.add('ambient-stale');
    else if (ambientState === undefined && ((this.ambient.bands ?? 6) !== 6 || this.ambient.spectrum?.length !== G)) warnings.add('ambient-mismatch');   // not on the 1/6 grid
    else if (ambientState === undefined) amb = this.ambient;
    const raw = new Float64Array(G).fill(NaN);
    for (let i = 0; i < G; i++) {
      if (!(P[i] > pmax * Math.pow(10, -DIFF_PROG_RANGE_DB / 10))) hidden[i] |= 1;
      if (amb) { const a = amb.spectrum[i]; if (!(db10(m[i]) >= a + DIFF_AMBIENT_MARGIN_DB)) hidden[i] |= 2; }
      if (!hidden[i]) raw[i] = db10(m[i] / P[i]);
    }
    const norm = []; for (let i = 0; i < G; i++) if (this.fc[i] >= DIFF_NORM_BAND_HZ[0] && this.fc[i] <= DIFF_NORM_BAND_HZ[1] && Number.isFinite(raw[i])) norm.push(raw[i]);
    norm.sort((a, b) => a - b);
    const offsetDb = norm.length ? (norm.length % 2 ? norm[(norm.length - 1) / 2] : 0.5 * (norm[norm.length / 2 - 1] + norm[norm.length / 2])) : null;
    for (let i = 0; i < G; i++) diffDb[i] = Number.isFinite(raw[i]) && offsetDb !== null ? raw[i] - offsetDb : NaN;
    const settled = this.micT - this.micT0 >= this.tauS && this.progT - this.progT0 >= this.tauS;
    return { ...base, diffDb, hidden, offsetDb, settled, warnings: [...warnings], status: settled ? 'running' : 'collecting',
             ambient: ambientState ?? (this.ambient ? (warnings.has('ambient-stale') ? 'stale' : 'ok') : 'missing') };
  }
}
