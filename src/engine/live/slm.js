// Sound level meter (architecture §13.1, AE ruling): weighted per-sample signal, exponential time weighting F (125 ms)
// / S (1 s), Leq since reset, rolling Leq_T (T = 1/5/15/30/60 min) from a ring of 1 s Leq values, LCpeak (C-weighted
// SAMPLE peak since reset). Levels in dBFS (E-01: sample RMS); E-80: read({ splOffsetDb }) adds the SPL values (display
// only; the offset comes from cal.js splCalibration, ONE rule). E-61a (v1.103): with a mic cal the signal first passes the
// cal SHAPE filter G (calshape.js: relative to 1 kHz, ±12 dB, Z band) — the 1 kHz value stays in the offset. Pure.

import { WeightingFilter } from './weighting.js';
import { CalShapeFilter } from './calshape.js';

export const TIME_CONSTANTS_S = Object.freeze({ F: 0.125, S: 1 });
/** E-61d v1.127: the SLM's weightings. 'Zwide' = Z with the REW-compatible wide cal-shape band (only with a mic cal it
 *  differs from 'Z'); every reading carries its weighting and the band text. */
export const SLM_WEIGHTINGS = Object.freeze(['A', 'C', 'Z', 'Zwide']);
export const SLM_BAND_TEXT = Object.freeze({ A: '10 Hz–20 kHz', C: '10 Hz–20 kHz', Z: '10 Hz–20 kHz', Zwide: '≈ 2 Hz–20 kHz' });
export const LEQ_T_MIN = Object.freeze([1, 5, 15, 30, 60]);
const db10 = (x) => (x > 0 ? 10 * Math.log10(x) : -Infinity);

export class SoundLevelMeter {
  /** weighting 'A'|'C'|'Z', timeWeighting 'F'|'S' */
  constructor({ fs, weighting = 'A', timeWeighting = 'F' }) {
    if (!SLM_WEIGHTINGS.includes(weighting)) throw new Error(`SLM weighting ${weighting} (${SLM_WEIGHTINGS.join(' | ')})`);
    this.fs = fs; this.weighting = weighting; this.timeWeighting = timeWeighting;
    this.w = new WeightingFilter(weighting === 'Zwide' ? 'Z' : weighting, fs);   // Zwide: flat; the band is in the cal shape
    this.c = new WeightingFilter('C', fs);                              // LCpeak is always C-weighted
    this.alpha = 1 - Math.exp(-1 / (TIME_CONSTANTS_S[timeWeighting] * fs));
    this.sec = new Float64Array(3600);                                  // ring of 1 s mean squares (60 min)
    this.ms = 0;
    this.seg = new Float64Array(10); this.segHead = 0; this.segN = 0; this.segLen = Math.round(0.01 * fs); this.segPeak = 0;   // 10 × 10 ms
    this.reset();
  }
  /** Reset Leq, Leq_T and LCpeak (the running filters and the F/S level keep running, like a real SLM). */
  reset() {
    this.sum = 0; this.n = 0; this.peak = 0;
    this.secAcc = 0; this.secN = 0; this.secCount = 0; this.secHead = 0; this.sec.fill(0);
  }
  /** E-61a: the cal shape G before the weighting (null → off). Restarts the filters' state; Leq etc. keep running. */
  setMicCal(micCal) { this.g = micCal ? new CalShapeFilter(micCal, this.fs, this.weighting === 'Zwide' ? 'wide' : 'iec') : null; }
  push(xRaw) {
    for (let i = 0; i < xRaw.length; i++) {                              // unweighted RAW sample peak, rolling ~100 ms (R4)
      const ax = Math.abs(xRaw[i]); if (ax > this.segPeak) this.segPeak = ax;
      if (++this.segN >= this.segLen) { this.seg[this.segHead] = this.segPeak; this.segHead = (this.segHead + 1) % 10; this.segPeak = 0; this.segN = 0; }
    }
    const x = this.g ? this.g.process(xRaw) : xRaw;                      // E-61a (delayed by the FIR; display only)
    if (!x.length) return;
    const y = this.w.process(x), yc = this.c.process(x), a = this.alpha, spS = this.fs;
    let ms = this.ms;
    for (let i = 0; i < y.length; i++) {
      const v = y[i] * y[i];
      ms += a * (v - ms);
      this.sum += v; this.n++;
      this.secAcc += v; this.secN++;
      if (this.secN === spS) {
        this.sec[this.secHead] = this.secAcc / spS; this.secHead = (this.secHead + 1) % this.sec.length;
        this.secCount = Math.min(this.secCount + 1, this.sec.length); this.secAcc = 0; this.secN = 0;
      }
      const p = Math.abs(yc[i]); if (p > this.peak) this.peak = p;
    }
    this.ms = ms;
  }
  /** Rolling Leq over the last T minutes (partial: fewer seconds available so far). */
  leqT(minutes) { return this.leqS(minutes * 60); }
  /** Rolling Leq over the last S whole seconds (E-80: the 10 s LCeq readout for the SPL verification). */
  leqS(seconds) {
    const want = seconds, have = Math.min(want, this.secCount);
    if (!have) return { dbfs: -Infinity, partial: true };
    let s = 0;
    for (let i = 1; i <= have; i++) s += this.sec[(this.secHead - i + this.sec.length) % this.sec.length];
    return { dbfs: db10(s / have), partial: have < want };
  }
  read({ splOffsetDb = null, splStatus = null, splWarnings = [] } = {}) {
    const leqT = {};
    for (const m of LEQ_T_MIN) leqT[m] = this.leqT(m);
    const leq10s = this.leqS(10), level = db10(this.ms), leq = db10(this.n ? this.sum / this.n : 0), lcpeak = this.peak > 0 ? 20 * Math.log10(this.peak) : -Infinity;
    const o = Number.isFinite(splOffsetDb) ? splOffsetDb : null;
    const spl = o === null ? null : { levelDb: level + o, leqDb: leq + o, leq10sDb: leq10s.dbfs + o, leq10sPartial: leq10s.partial, lcpeakDb: lcpeak + o,
                                      leqT: Object.fromEntries(Object.entries(leqT).map(([k, v]) => [k, { db: v.dbfs + o, partial: v.partial }])) };
    return { leq10sDbfs: leq10s.dbfs, leq10sPartial: leq10s.partial, splStatus: o === null ? null : splStatus, splWarnings: [...splWarnings], spl,
             weighting: this.weighting, band: SLM_BAND_TEXT[this.weighting], timeWeighting: this.timeWeighting, levelDbfs: db10(this.ms),
             leqDbfs: db10(this.n ? this.sum / this.n : 0), leqT, lcpeakDbfs: this.peak > 0 ? 20 * Math.log10(this.peak) : -Infinity,
             peakRecentDbfs: (() => { let m = this.segPeak; for (const v of this.seg) if (v > m) m = v; return m > 0 ? 20 * Math.log10(m) : -Infinity; })(),
             peakKind: 'sample', splOffsetDb: o, calibrated: !!this.g, calShape: !!this.g };
  }
}
