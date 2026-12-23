// Live analysis core (architecture §13.1): consumes frame-stamped mic chunks, computes only what subscribers need
// (per-layer: 'slm' | 'rta'), emits ≤ 20 Hz per subscription with latest-value semantics. Never writes anywhere but
// its own state; never slows the capture worklet (gaps/falling behind → `dropped` frames reported). Pure; Node-testable.

import { SoundLevelMeter } from './slm.js';
import { Rta, rtaSizes } from './rta.js';
import { LiveTf, TF_HOP_S } from './tf.js';
import { ProgrammeDiff } from './programme.js';

export const LIVE_MAX_RATE_HZ = 20;
export const LIVE_LAYERS = Object.freeze(['slm', 'rta', 'programme-rta', 'programme-slm', 'programme-diff', 'tf']);
export const PROGRAMME_LAYERS = Object.freeze(['programme-rta', 'programme-slm']);
const DIFF_MAX_RATE_HZ = 5;
export const TF_MAX_RATE_HZ = 10;
const wallNow = () => globalThis.performance?.now?.() ?? Date.now();

export class LiveCore {
  /** emit(subId, event) is called with transferable-friendly plain objects. */
  constructor({ fs, emit }) {
    this.fs = fs; this.emit = emit;
    const { nLF } = rtaSizes(fs);
    this.ring = new Float64Array(nLF + 8192); this.head = 0; this.filled = 0;
    this.subs = new Map(); this.nextFrame = null; this.dropped = 0; this.sinceHop = 0; this.hop = Math.round(fs / 15);
    this.splOffsetDb = null;
  }

  subscribe(id, o) {
    if (o?.layer === 'tf') {
      // US-007 (architecture §14): reference 'stimulus' only in v1; 'programme-input' (E-55…E-57) is specified, not built
      if (o.reference !== 'stimulus') throw Object.assign(new Error("tf: only reference 'stimulus' in v1 (programme-input comes later, D-036)"), { code: 'layer-unavailable' });
      const inst = new LiveTf({ fs: this.fs, stimulus: o.stimulus, averaging: o.averaging, smoothing: o.smoothing, etc: o.etc, delayMs: o.delayMs ?? null });
      this.subs.set(id, { layer: 'tf', inst, lastEmit: -Infinity, lastWall: -Infinity });
      return;
    }
    if (o?.layer === 'programme-diff') {
      // P1 (AE): mic − programme; the programme side is fed by the linked ProgrammeCore (link()), possibly later
      const inst = new ProgrammeDiff({ fs: this.fs, tauS: o.tauS, ambient: o.ambient ?? null, micCal: this.micCal ?? null });
      this.subs.set(id, { layer: 'programme-diff', inst, lastEmit: -Infinity });
      this.programme?.diffs.add(inst);
      return;
    }
    return this.subscribeMeter(id, o);
  }
  /** Link the programme core (§13.2) so programme-diff subscriptions get the programme side; null unlinks. */
  link(programme) {
    this.programme = programme;
    if (programme) for (const s of this.subs.values()) if (s.layer === 'programme-diff') programme.diffs.add(s.inst);
  }
  /** Room noise for the diff rule (b) (AE): 1/6-oct 'inf' average over `seconds` of mic stream → AmbientCapture. */
  captureAmbient(seconds = 10) {
    return new Promise((resolve) => {
      const r = new Rta({ fs: this.fs, bands: 6, weighting: 'Z', averaging: 'inf' });
      if (this.micCal) r.setMicCal(this.micCal);
      this.ambientJobs = this.ambientJobs ?? new Set();
      this.ambientJobs.add({ r, seconds, t0: null, resolve });
    });
  }
  /** Change a running subscription without resetting it (tf: endFrame/seams after Extend/STOP, frozen delayMs, smoothing, etc). */
  update(id, o) {
    const s = this.subs.get(id);
    if (s?.layer === 'tf') s.inst.update(o);
    if (s?.layer === 'programme-diff' && o && 'ambient' in o) s.inst.setAmbient(o.ambient);
  }
  subscribeMeter(id, { layer, bands = 3, weighting, timeWeighting = 'F', averaging = 'F', peakHold = false }) {
    if (layer === 'slm') this.subs.set(id, { layer, inst: new SoundLevelMeter({ fs: this.fs, weighting: weighting ?? 'A', timeWeighting }), lastEmit: -Infinity });
    else if (layer === 'rta') {
      const inst = new Rta({ fs: this.fs, bands, weighting: weighting ?? 'Z', averaging, peakHold });
      if (this.micCal) inst.setMicCal(this.micCal);
      this.subs.set(id, { layer, inst, lastEmit: -Infinity });
    }
    else if (PROGRAMME_LAYERS.includes(layer)) throw Object.assign(new Error('programme layers run on the programme core (open a programme input, §13.2)'), { code: 'layer-unavailable' });
    else throw Object.assign(new Error(`unknown layer ${layer}`), { code: 'layer-unknown' });
  }
  unsubscribe(id) { const s = this.subs.get(id); if (s?.layer === 'programme-diff') this.programme?.diffs.delete(s.inst); this.subs.delete(id); }
  reset(layer) { for (const s of this.subs.values()) if (!layer || s.layer === layer) (s.layer === 'tf' ? s.inst.resetAverage() : s.inst.reset()); }
  /**
   * Mic cal: the RTA applies it per bin before banding (calibrated: true, micCalSha). The SLM ignores the cal curve in v1
   * (AE). splOffsetDb stays null until the Sens Factor → SPL rule is released (engine-spec OI-1, owner D-039).
   */
  setMicCal(micCal) {
    this.micCal = micCal ?? null; this.splOffsetDb = null;
    for (const s of this.subs.values()) if (s.layer === 'rta' || s.layer === 'programme-diff') s.inst.setMicCal(this.micCal);
  }

  /** Feed one chunk { frame, data }. Gaps (missed chunks, worker behind) are counted, never filled. */
  push(frame, data) {
    if (this.nextFrame !== null && frame !== this.nextFrame) {
      if (frame > this.nextFrame) this.dropped += frame - this.nextFrame;
      else return;                                                      // overlap/old chunk: ignore
    }
    for (const s of this.subs.values()) if (s.layer === 'tf') s.inst.push(frame, data);   // own ring, own gap handling
    this.nextFrame = frame + data.length;
    const R = this.ring, N = R.length;
    for (let i = 0; i < data.length; i++) { R[this.head] = data[i]; this.head = (this.head + 1) % N; }
    this.filled = Math.min(N, this.filled + data.length);
    const tS = this.nextFrame / this.fs;
    for (const s of this.subs.values()) if (s.layer === 'slm') s.inst.push(data);
    this.sinceHop += data.length;
    let rtaDue = false;
    if (this.sinceHop >= this.hop) { this.sinceHop %= this.hop; rtaDue = true; }
    if (rtaDue && this.filled >= R.length - 8192) {
      for (const job of this.ambientJobs ?? []) {
        job.r.frame(R, this.head); job.t0 ??= tS;
        if (tS - job.t0 >= job.seconds) {
          this.ambientJobs.delete(job);
          const e = job.r.read();
          job.resolve({ at: new Date().toISOString(), seconds: job.seconds, fHz: e.fHz, dbfs: e.dbfs, calibrated: e.calibrated, micCalSha: e.micCalSha });
        }
      }
    }
    for (const [id, s] of this.subs) {
      if (s.layer === 'programme-diff') {
        if (rtaDue && this.filled >= R.length - 8192) s.inst.micFrame(R, this.head, tS);
        if (tS - s.lastEmit >= 1 / DIFF_MAX_RATE_HZ) { s.lastEmit = tS; this.emit(id, { ...s.inst.read(), at: tS, dropped: this.dropped }); }
        continue;
      }
      if (s.layer === 'tf') {
        // ≤ 10 Hz in audio time, and never faster than 10 Hz on the wall clock (the sim streams faster than real time)
        const w = wallNow();
        if (tS - s.lastEmit >= TF_HOP_S - 1e-9 && w - s.lastWall >= 1000 / TF_MAX_RATE_HZ) { s.lastEmit = tS; s.lastWall = w; this.emit(id, { ...s.inst.read(), at: tS, dropped: this.dropped }); }
        continue;
      }
      if (s.layer === 'rta') {
        if (!rtaDue || this.filled < s.inst.nLF) continue;
        s.inst.frame(R, this.head);
      }
      if (tS - s.lastEmit >= 1 / LIVE_MAX_RATE_HZ) {
        s.lastEmit = tS;
        const ev = s.inst.read();
        if (s.layer === 'slm') ev.splOffsetDb = this.splOffsetDb;
        this.emit(id, { layer: s.layer, ...ev, at: tS, dropped: this.dropped });
      }
    }
    this.dropped = 0;
  }
}
