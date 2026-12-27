// Live analysis core (architecture §13.1): consumes frame-stamped mic chunks, computes only what subscribers need
// (per-layer: 'slm' | 'rta'), emits ≤ 20 Hz per subscription with latest-value semantics. Never writes anywhere but
// its own state; never slows the capture worklet (gaps/falling behind → `dropped` frames reported). Pure; Node-testable.

import { SoundLevelMeter } from './slm.js';
import { splCalibration } from '../cal.js';
import { aWeightedFromBands, splForDbaFs } from '../roomnoise.js';
import { Rta, rtaSizes, frameSpectrum } from './rta.js';
import { THIRDS } from '../interim.js';
import { AMBIENT_MAX_AGE_MS } from './programme.js';
import { LiveTf, TF_HOP_S } from './tf.js';
import { ContEstimator } from '../cont/estimator.js';
import { ProgrammeDiff } from './programme.js';
import { ProgrammeTf } from './progtf.js';

export const LIVE_MAX_RATE_HZ = 20;
export const LIVE_LAYERS = Object.freeze(['slm', 'rta', 'programme-rta', 'programme-slm', 'programme-diff', 'tf', 'cont']);
export const PROGRAMME_LAYERS = Object.freeze(['programme-rta', 'programme-slm']);
const DIFF_MAX_RATE_HZ = 5;
export const TF_MAX_RATE_HZ = 10;
const wallNow = () => globalThis.performance?.now?.() ?? Date.now();

export class LiveCore {
  /** emit(subId, event) is called with transferable-friendly plain objects. */
  /** ambientAgeOffsetMs: QE test lever (sim only, see ambientAgeFromSearch): the held ambient is dated this far back. */
  constructor({ fs, emit, ambientAgeOffsetMs = 0 }) {
    this.fs = fs; this.emit = emit; this.ambientAgeOffsetMs = Math.max(0, ambientAgeOffsetMs || 0);
    const { nLF } = rtaSizes(fs);
    this.ring = new Float64Array(nLF + 8192); this.head = 0; this.filled = 0;
    this.subs = new Map(); this.nextFrame = null; this.dropped = 0; this.sinceHop = 0; this.hop = Math.round(fs / 15);
    this.splOffsetDb = null;
  }

  subscribe(id, o) {
    if (o?.layer === 'tf' && o.reference === 'programme-input') {
      // US-024 (E-96): the programme as the reference; fed by the linked ProgrammeCore (link()); plays nothing
      const inst = new ProgrammeTf({ fs: this.fs, averagingTauS: o.averagingTauS, smoothing: o.smoothing, tapPoint: o.tapPoint, compare: o.compare ?? null,
        sameDevice: this.programme ? !!this.programme.sharedWithMic : true, ambient: () => this.ambientThirdsRaw() });
      if (this.micCal) inst.setMicCal(this.micCal);
      this.subs.set(id, { layer: 'tf', programme: true, inst, lastEmit: -Infinity, lastWall: -Infinity });
      this.programme?.progTfs.add(inst);
      return;
    }
    if (o?.layer === 'tf') {
      // US-007 (architecture §14): reference 'stimulus' (E-50…E-54a) or 'programme-input' (above)
      if (o.reference !== 'stimulus') throw Object.assign(new Error(`tf: unknown reference '${o.reference}' ('stimulus' or 'programme-input')`), { code: 'layer-unavailable' });
      const inst = new LiveTf({ fs: this.fs, stimulus: o.stimulus, averaging: o.averaging, smoothing: o.smoothing, etc: o.etc, delayMs: o.delayMs ?? null });
      this.subs.set(id, { layer: 'tf', inst, lastEmit: -Infinity, lastWall: -Infinity });
      return;
    }
    if (o?.layer === 'cont') {
      // engine-spec §14 (E-107): the continuous estimator of a running continuous measurement (its session's reference:
      // { plan, startFrame, latencyFrames, endFrame }); a fresh result per hop, emitted ≤ 10 Hz
      const r = o.reference ?? {};
      const inst = new ContEstimator({ plan: r.plan, startFrame: r.startFrame, latencyFrames: r.latencyFrames ?? 0, endFrame: r.endFrame ?? Infinity,
                                       averaging: o.averaging ?? undefined, smoothing: o.smoothing ?? 'live' });
      this.subs.set(id, { layer: 'cont', inst, lastEmit: -Infinity, lastWall: -Infinity });
      return;
    }
    if (o?.layer === 'programme-diff') {
      // P1 (AE): mic − programme; the programme side is fed by the linked ProgrammeCore (link()), possibly later
      const inst = new ProgrammeDiff({ fs: this.fs, tauS: o.tauS, ambient: o.ambient ?? null, micCal: this.micCal ?? null,
        live: (rta) => ({ status: this.ambientStatus(), db: this.ambientBands(rta) }) });   // BUG-044: in-memory per-bin ambient
      this.subs.set(id, { layer: 'programme-diff', inst, lastEmit: -Infinity });
      this.programme?.diffs.add(inst);
      return;
    }
    return this.subscribeMeter(id, o);
  }
  /** Link the programme core (§13.2) so programme-diff subscriptions get the programme side; null unlinks. */
  link(programme) {
    if (this.programme && this.programme !== programme) for (const s of this.subs.values()) if (s.programme) { this.programme.progTfs.delete(s.inst); s.inst.programmeClosed(); }
    this.programme = programme;
    if (programme) for (const s of this.subs.values()) {
      if (s.layer === 'programme-diff') programme.diffs.add(s.inst);
      if (s.programme) { s.inst.sameDevice = !!programme.sharedWithMic; programme.progTfs.add(s.inst); }
    }
  }
  /** US-024: the held room noise on 1/3 octaves, RAW dBFS (no mic cal, Z), for the E-96 room gate; null if none/stale. */
  ambientThirdsRaw() {
    if (!this.ambient || this.ambientStatus() !== 'ok') return null;
    if (!this.ambientRawThirds || this.ambientRawThirds.src !== this.ambient) {
      const r = new Rta({ fs: this.fs, bands: 3, weighting: 'Z', averaging: 'inf' });
      this.ambientRawThirds = { src: this.ambient, fHz: Float64Array.from(r.fc), dbfs: Float64Array.from(r.bandsFromSpectra(this.ambient.PL, this.ambient.PH), (v) => (v > 0 ? 10 * Math.log10(v) : -Infinity)) };
    }
    return this.ambientRawThirds;
  }
  /**
   * BUG-044 (architecture §13.2): room noise as an averaged RAW per-bin power spectrum (both RTA FFT sizes), held in this
   * live session's memory only (a reopen / device / channel / rate change = a new LiveCore = 'missing'; > 30 min =
   * 'stale', AE). Bands and the CURRENT cal are applied at use (SNR baseline on any RTA's bands; programme-diff 1/6 oct).
   * Resolves the small 1/3-oct summary { fHz, db, at, micCalSha, calibrated } (+ compatibility fields).
   */
  captureAmbient(seconds = 10, { signal } = {}) {
    return new Promise((resolve) => {
      if (signal?.aborted) { resolve(Object.freeze({ cancelled: true })); return; }
      this.ambientJobs = this.ambientJobs ?? new Set();
      const { nLF, nHF } = rtaSizes(this.fs);
      const job = { PL: new Float64Array(nLF / 2 + 1), PH: new Float64Array(nHF / 2 + 1), frames: 0, n: 0, ss: 0, need: Math.round(seconds * this.fs), seconds, resolve };
      this.ambientJobs.add(job);
      // Esc/STOP (QE): cancel at once; the previously held ambient stays untouched
      signal?.addEventListener?.('abort', () => this.cancelAmbient(job), { once: true });
      job.cancel = () => this.cancelAmbient(job);
    });
  }
  /** Cancel a running capture (one job, or all): resolves it with { cancelled: true }; the held ambient is unchanged. */
  cancelAmbient(job = null) {
    for (const j of [...(this.ambientJobs ?? [])]) if (!job || j === job) { this.ambientJobs.delete(j); j.resolve(Object.freeze({ cancelled: true })); }
  }
  /** 'missing' | 'stale' | 'ok' for the held ambient. */
  ambientStatus(nowMs = Date.now()) { return !this.ambient ? 'missing' : nowMs - this.ambient.atMs > AMBIENT_MAX_AGE_MS ? 'stale' : 'ok'; }
  /** The held ambient on an RTA's bands (dBFS, its weighting, the current cal), or null. */
  ambientBands(rta) {
    if (!this.ambient) return null;
    return Float32Array.from(rta.bandsFromSpectra(this.ambient.PL, this.ambient.PH), (v) => (v > 0 ? 10 * Math.log10(v) : -Infinity));
  }
  #ambientSummary() {
    const r = new Rta({ fs: this.fs, bands: 3, weighting: 'Z', averaging: 'inf', rangeHz: [THIRDS[0] * 0.999, THIRDS[THIRDS.length - 1] * 1.001] });
    if (this.micCal) r.setMicCal(this.micCal);
    const db = this.ambientBands(r);
    // E-80 (worker-ui): the same broadband ≈ dB(A) figure as recordRoomNoise, in dB(A) SPL with a cal
    const dbaFs = aWeightedFromBands(db, r.fc);
    return { fHz: Float32Array.from(r.fc), db, at: new Date(this.ambient.atMs).toISOString(), micCalSha: this.micCal?.sha256 ?? null, calibrated: !!this.micCal,
             spectrum: db, dbfsRms: this.ambient.dbfsRms, bands: 3, durationS: this.ambient.seconds,
             dbaFs, spl: splForDbaFs(dbaFs, !!this.micCal, this.spl ?? splCalibration(this.micCal)) };
  }
  /** tf: user "Reset averaging" (drift model kept). */
  resetAveraging(id) { const s = this.subs.get(id); if (s?.layer === 'tf' || s?.layer === 'cont') s.inst.resetAveraging(); }
  /** Change a running subscription without resetting it (tf: endFrame/seams after Extend/STOP, frozen delayMs, smoothing, etc). */
  update(id, o) {
    const s = this.subs.get(id);
    if (s?.layer === 'tf' || s?.layer === 'cont') s.inst.update(o);
    if (s?.layer === 'programme-diff' && o && 'ambient' in o) s.inst.setAmbient(o.ambient);
  }
  subscribeMeter(id, { layer, bands = 3, weighting, timeWeighting = 'F', averaging = 'F', peakHold = false }) {
    if (layer === 'slm') {
      const inst = new SoundLevelMeter({ fs: this.fs, weighting: weighting ?? 'A', timeWeighting });
      if (this.micCal) inst.setMicCal(this.micCal);                        // E-61a: the cal shape before the weighting
      this.subs.set(id, { layer, inst, lastEmit: -Infinity });
    }
    else if (layer === 'rta') {
      if (weighting === 'Zwide') throw Object.assign(new Error("rta: weighting 'Zwide' is for the SPL meter only (E-61d); use 'Z'"), { code: 'layer-unavailable' });
      const inst = new Rta({ fs: this.fs, bands, weighting: weighting ?? 'Z', averaging, peakHold });
      if (this.micCal) inst.setMicCal(this.micCal);
      this.subs.set(id, { layer, inst, lastEmit: -Infinity });
    }
    else if (PROGRAMME_LAYERS.includes(layer)) throw Object.assign(new Error('programme layers run on the programme core (open a programme input, §13.2)'), { code: 'layer-unavailable' });
    else throw Object.assign(new Error(`unknown layer ${layer}`), { code: 'layer-unknown' });
  }
  unsubscribe(id) {
    const s = this.subs.get(id);
    if (s?.layer === 'programme-diff') this.programme?.diffs.delete(s.inst);
    if (s?.programme) this.programme?.progTfs.delete(s.inst);
    this.subs.delete(id);
  }
  reset(layer) { for (const s of this.subs.values()) if (!layer || s.layer === layer) (s.layer === 'tf' || s.layer === 'cont' ? s.inst.resetAveraging() : s.inst.reset()); }
  /**
   * Mic cal: the RTA applies it per bin before banding (calibrated: true, micCalSha). The SLM ignores the cal curve shape
   * in v1 (AE) and gets the E-80 SPL offset (cal.js splCalibration; input = { label, channel } binds a verification).
   */
  setMicCal(micCal, input = null) {
    this.micCal = micCal ?? null; this.ambientCache = new Map();         // ambient bands re-formed with the new cal
    this.spl = splCalibration(this.micCal, { input }); this.splOffsetDb = this.spl.offsetDb;
    for (const s of this.subs.values()) if (s.layer === 'rta' || s.layer === 'programme-diff' || s.layer === 'slm') s.inst.setMicCal(this.micCal);   // E-61a: the SLM too
    for (const s of this.subs.values()) if (s.programme) s.inst.setMicCal(this.micCal);   // US-024 programme-input TF (display + quality in the cal'd domain)
  }

  /**
   * Feed one chunk { frame, data }. Gaps (missed chunks, worker behind) are counted, never filled. opts.behind (the worker's
   * queue holds more audio): the 'cont' layer stores the samples and skips its due hops (v1.141 E-103: newest window only).
   */
  push(frame, data, { behind = false } = {}) {
    if (this.nextFrame !== null && frame !== this.nextFrame) {
      if (frame > this.nextFrame) this.dropped += frame - this.nextFrame;
      else return;                                                      // overlap/old chunk: ignore
    }
    for (const s of this.subs.values()) if (s.layer === 'tf' || s.layer === 'cont') (s.programme ? s.inst.pushMic(frame, data) : s.layer === 'cont' ? s.inst.push(frame, data, { behind }) : s.inst.push(frame, data));   // own ring, own gap handling
    this.nextFrame = frame + data.length;
    const R = this.ring, N = R.length;
    for (let i = 0; i < data.length; i++) { R[this.head] = data[i]; this.head = (this.head + 1) % N; }
    this.filled = Math.min(N, this.filled + data.length);
    const tS = this.nextFrame / this.fs;
    for (const s of this.subs.values()) if (s.layer === 'slm') s.inst.push(data);
    this.sinceHop += data.length;
    let rtaDue = false;
    if (this.sinceHop >= this.hop) { this.sinceHop %= this.hop; rtaDue = true; }
    for (const job of this.ambientJobs ?? []) {
      for (let i = 0; i < data.length; i++) job.ss += data[i] * data[i];
      job.n += data.length;
      if (rtaDue && this.filled >= R.length - 8192) {
        const { nLF, nHF } = rtaSizes(this.fs), PL = frameSpectrum(R, this.head, nLF), PH = frameSpectrum(R, this.head, nHF);
        for (let k = 0; k < PL.length; k++) job.PL[k] += PL[k];
        for (let k = 0; k < PH.length; k++) job.PH[k] += PH[k];
        job.frames++;
      }
      if (job.n >= job.need && job.frames > 0) {
        this.ambientJobs.delete(job);
        this.ambient = { PL: job.PL.map((v) => v / job.frames), PH: job.PH.map((v) => v / job.frames), atMs: Date.now() - this.ambientAgeOffsetMs, seconds: job.seconds,
                         dbfsRms: 10 * Math.log10(Math.max(job.ss / job.n, 1e-300)), fs: this.fs };
        this.ambientCache = new Map();
        job.resolve(this.#ambientSummary());
      }
    }
    for (const [id, s] of this.subs) {
      if (s.layer === 'programme-diff') {
        if (rtaDue && this.filled >= R.length - 8192) s.inst.micFrame(R, this.head, tS);
        if (tS - s.lastEmit >= 1 / DIFF_MAX_RATE_HZ) { s.lastEmit = tS; this.emit(id, { ...s.inst.read(), at: tS, dropped: this.dropped }); }
        continue;
      }
      if (s.layer === 'cont') {                                         // §14 E-107 (owner: 60 Hz refresh): one event per hop, no throttle
        for (const t of s.inst.takeHops()) this.emit(id, { ...s.inst.read(), at: (t + s.inst.L) / this.fs, hopFrame: t, dropped: this.dropped });
        continue;
      }
      if (s.layer === 'tf') {
        // ≤ 10 Hz in audio time, and never faster than 10 Hz on the wall clock (the sim streams faster than real time)
        const w = wallNow();
        if (tS - s.lastEmit >= TF_HOP_S - 1e-9 && w - s.lastWall >= 1000 / TF_MAX_RATE_HZ) { s.lastEmit = tS; s.lastWall = w; this.emit(id, { ...s.inst.read(s.programme ? tS : undefined), at: tS, dropped: this.dropped }); }
        continue;
      }
      if (s.layer === 'rta') {
        if (!rtaDue || this.filled < s.inst.nLF) continue;
        s.inst.frame(R, this.head);
      }
      if (tS - s.lastEmit >= 1 / LIVE_MAX_RATE_HZ) {
        s.lastEmit = tS;
        const ev = s.layer === 'slm' ? s.inst.read({ splOffsetDb: this.spl?.offsetDb ?? null, splStatus: this.spl?.status ?? null, splWarnings: this.spl?.warnings ?? [] }) : s.inst.read();
        if (s.layer === 'rta') {                                          // BUG-044: SNR baseline on this RTA's bands
          const st = this.ambientStatus();
          let db = null;
          if (st !== 'missing') { const key = s.inst; db = this.ambientCache?.get(key) ?? this.ambientBands(s.inst); this.ambientCache?.set(key, db); }
          ev.ambient = { status: st, dbfs: db ? Float32Array.from(db) : null };
        }
        this.emit(id, { layer: s.layer, ...ev, at: tS, dropped: this.dropped });
      }
    }
    this.dropped = 0;
  }
}

/**
 * QE test lever (BUG-044 E2E): `?ambientAgeS=<0…86400>` dates the captured ambient that many seconds back, ONLY when the
 * page runs with audio=sim (ignored in live/off/node), like ?liveIdleS. Pure: → milliseconds or 0.
 */
export function ambientAgeFromSearch(search, mode) {
  if (mode !== 'sim' || typeof search !== 'string') return 0;
  let v;
  try { v = new URLSearchParams(search.split('#')[0].replace(/^\?/, '')).getAll('ambientAgeS'); } catch { return 0; }
  if (v.length !== 1 || !/^\d+$/.test(v[0])) return 0;
  const sec = Number(v[0]);
  return sec <= 86400 ? sec * 1000 : 0;
}
