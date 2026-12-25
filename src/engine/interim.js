// Interim results during a run (D-040, engine-spec v1.12 E-44, architecture §3.4). Display only, never stored, never
// replaces the final analysis. Runs in the engine worker on the recording captured so far:
//   provisional ε from the segment lags so far (block 1: segment IR peaks, no iteration; block ≥ 2: block-lag fit),
//   applied as a per-segment phase correction Y_s·e^(+j2πk·ε·t_s/L) (NO resampling, < 1 s target), Hadamard separation
//   of the complete blocks, running average H̄^(b); magnitude only, 1/6-oct smoothed on the 1/48-oct display grid;
//   SNR from room noise (b = 1) or block variation (b ≥ 2); Q10 (E-37a); Δ vs the previous update; labels.
// Pure; reads the recording, never writes it (the final Measurement is bit-identical with interim on/off).

import { rfft } from './dsp/fft.js';
import { logGrid, smoothPowers } from './dsp/smoothing.js';
import { median } from './dsp/stats.js';
import { channelStimulus, segmentSign, stimulusBins, timeline } from './stimulus.js';
import { pass0, bandQuality, USEFUL_BAND_BY_KIND, _internal } from './analysis.js';
import { bandCentres, BAND_FRACTIONS } from './live/rta.js';

const { windowStarts, segmentSpectra, blockDrift, peakDrift } = _internal;
const db10 = (x) => 10 * Math.log10(Math.max(x, 1e-300));

export const INTERIM_GRID_PPO = 48;
export const INTERIM_SMOOTH_OCT = 1 / 6;

export const THIRDS = (() => { const c = []; for (let i = -17; i <= 13; i++) c.push(1000 * Math.pow(2, i / 3)); return c; })();   // 20 Hz … 20 kHz

/** 1/3-oct mean square (dBFS, E-01) of an rfft spectrum of an L-sample frame. */
function thirdsDbfs(re, im, L, fs) {
  const df = fs / L;
  return Float32Array.from(THIRDS, (fc) => {
    let s = 0;
    for (let k = Math.ceil(fc * Math.pow(2, -1 / 6) / df); k <= Math.floor(fc * Math.pow(2, 1 / 6) / df); k++) s += re[k] ** 2 + im[k] ** 2;
    return db10(2 * s / (L * L));                                      // one-sided power → mean square (E-01 convention)
  });
}

/** Band powers (dBFS, one-sided → mean square, Σ bands = mean square in range) of a period spectrum on 1/b-oct centres. */
function bandsDbfs(re, im, L, fs, fc, b) {
  const df = fs / L, half = Math.pow(2, 1 / (2 * b));
  return Float32Array.from(fc, (f) => {
    let s = 0;
    for (let k = Math.max(1, Math.ceil(f / half / df)); k <= Math.min(L / 2 - 1, Math.floor(f * half / df)); k++) s += re[k] ** 2 + im[k] ** 2;
    return db10(2 * s / (L * L));
  });
}

/**
 * US-023 (read-only tap, display only): the spectrum of the signal einmessen SENDS to an output, on the same band centres
 * as the live mic RTA (live/rta.js bandCentres; default 1/24 oct, 20 Hz–20 kHz, worker-ui; 1/3 for the Plot look).
 * Exact for the periodic stimulus (its period's spectrum: seed, band, protection HP, trim, the plan level); nothing is
 * captured or played. Digital dBFS RMS per band at the output, before the amplifier chain, never SPL.
 * source: a plan (MeasurementPlan) or an engine program (programFromPlan / pinkProgram: its provenance).
 * → { [out]: { fHz, dbfs, levelDbfsRms, out, hpHz, bands, source: 'stimulus', calibrated: false } }
 * While a ramp plays, shift by adapter.outputLevelNow() − levelDbfsRms (the governor's envelope).
 */
export function stimulusBandSpectrum(source, { bands = 24, rangeHz = [20, 20000] } = {}) {
  if (!BAND_FRACTIONS.includes(bands)) throw new Error(`bands must be one of ${BAND_FRACTIONS}`);
  const plan = source?.provenance?.kind === 'plan' ? source.provenance.plan : source?.channels && source?.periodSamples ? source : null;
  const out = {};
  if (plan) {
    const L = plan.periodSamples, fs = plan.sampleRate, fc = bandCentres(bands, rangeHz[0], rangeHz[1]);
    for (const ch of plan.channels) {
      const lv = plan.levelDbfsRms + (ch.trimDb ?? 0);
      const st = channelStimulus({ seed: ch.seed, L, fs, bandHz: plan.stimulusBandHz, hpHz: ch.stimulusHpHz ?? null, levelDbfsRms: lv, version: plan.stimulusVersion });
      out[String(ch.out)] = Object.freeze({ fHz: Float32Array.from(fc), dbfs: bandsDbfs(st.Xre, st.Xim, L, fs, fc, bands), levelDbfsRms: lv, out: ch.out,
                                            hpHz: ch.stimulusHpHz ?? null, bands, source: 'stimulus', calibrated: false });
    }
    return out;
  }
  const pv = source?.provenance;
  if (pv?.kind === 'pink' || pv?.kind === 'pink-set') {
    const L = source.periodSamples, fs = source.sampleRate, fc = bandCentres(bands, rangeHz[0], rangeHz[1]);
    for (const [o, b] of source.buffers) {
      const n = Math.min(L, b.length), X = rfft(b, L, 0);              // one period (or the zero-padded excerpt), level as written
      out[String(o)] = Object.freeze({ fHz: Float32Array.from(fc), dbfs: bandsDbfs(X.re, X.im, L, fs, fc, bands).map((v) => v - 10 * Math.log10(n / L)),
                                       levelDbfsRms: source.levelDbfsRms[o], out: o, hpHz: pv.stimulusHpHz ?? null, bands, source: 'stimulus', calibrated: false });
    }
  }
  return out;
}

/** 1/3-octave stimulus spectrum per channel in dBFS (power of the written period per band), for the 'prepare' event. */
export function stimulusSpectrum(plan) {
  const L = plan.periodSamples, fs = plan.sampleRate, out = {};
  for (const ch of plan.channels) {
    const st = channelStimulus({ seed: ch.seed, L, fs, bandHz: plan.stimulusBandHz, hpHz: ch.stimulusHpHz ?? null, levelDbfsRms: plan.levelDbfsRms + (ch.trimDb ?? 0), version: plan.stimulusVersion });
    out[String(ch.out)] = { fHz: Float32Array.from(THIRDS), dbfs: thirdsDbfs(st.Xre, st.Xim, L, fs) };
  }
  return out;
}

/**
 * 1/3-oct output spectrum (dBFS per band) of an engine program for the dock's "output (digital)" line (R4): multinoise
 * plans and pink programs (level check, identify, ladder steps). Same shape as prepare.stimulusSpectrum: { [out]: { fHz, dbfs } }.
 */
export function programSpectrum(program) {
  const pv = program?.provenance;
  if (pv?.kind === 'plan') return stimulusSpectrum(pv.plan);
  if (pv?.kind === 'pink') {
    const L = program.periodSamples, fs = program.sampleRate, b = program.buffers.get(pv.out);
    const n = Math.min(L, b.length), X = rfft(b, L, 0);                // one period (or the zero-padded excerpt), level as written
    return { [String(pv.out)]: { fHz: Float32Array.from(THIRDS), dbfs: thirdsDbfs(X.re, X.im, L, fs).map((v) => v - 10 * Math.log10(n / L)) } };
  }
  return {};
}

export class InterimAnalyser {
  constructor(plan) {
    this.plan = plan;
    this.tl = timeline(plan);
    const { kLo, kHi } = stimulusBins(this.tl.L, plan.sampleRate, plan.stimulusBandHz);
    this.kLo = kLo; this.kHi = kHi;
    this.stim = plan.channels.map((ch) => channelStimulus({ seed: ch.seed, L: this.tl.L, fs: plan.sampleRate, bandHz: plan.stimulusBandHz, hpHz: ch.stimulusHpHz ?? null,
      levelDbfsRms: plan.levelDbfsRms + (ch.trimDb ?? 0), version: plan.stimulusVersion }));
    this.grid = logGrid(20, 20000, INTERIM_GRID_PPO);
    this.dShift = null; this.ambient = null; this.Ys = []; this.done = 0; this.prevMag = null; this.prevEps = null; this.gridSent = false;
  }

  /**
   * Called with the recording buffer and the number of valid frames so far (index 0 = r = −preroll).
   * Returns the interim events for every block completed since the last call ([] if none).
   */
  update(rec, frames) {
    const { plan, tl } = this, P = tl.preroll, L = tl.L, M = tl.M, B = plan.blocks, fs = plan.sampleRate;
    if (this.dShift === null) {
      if (frames < P + Math.round(0.05 * fs)) return [];
      const p0 = pass0(rec.subarray(0, frames), P, fs, frames - P, plan);
      if (p0.dEnvSamples == null) return [];
      this.dShift = Math.round(p0.dEnvSamples - plan.tPreS * fs);
      this.starts = windowStarts(plan, tl, P, this.dShift, {});
      this.tCentres = this.starts.map((st) => st - P + L / 2);
      this.ambient = P >= L ? rfft(rec, L, P - L) : null;
    }
    const events = [];
    while (this.done < B && this.starts[(this.done + 1) * M - 1] + L <= frames) {
      const b = this.done + 1;
      for (let s = this.Ys.length; s < b * M; s++) this.Ys.push(segmentSpectra(rec, [this.starts[s]], L)[0]);
      events.push(this.#block(b));
      this.done = b;
    }
    return events;
  }

  #block(b) {
    const { plan, tl, kLo, kHi, stim } = this, L = tl.L, M = tl.M, fs = plan.sampleRate, S = b * M, h = L / 2;
    const Ys = this.Ys.slice(0, S), t = this.tCentres.slice(0, S);
    // provisional ε (median over channels)
    const eps = median(plan.channels.map((ch, c) => {
      const X = { re: stim[c].Xre, im: stim[c].Xim };
      return (b === 1 ? peakDrift(Ys, ch, X, M, kLo, kHi, L, t) : blockDrift(Ys, ch, X, M, b, kLo, kHi, L, t)).eps;
    }));
    // per-segment phase correction instead of resampling
    const Yc = Ys.map((Y, s) => {
      const re = new Float64Array(h + 1), im = new Float64Array(h + 1), d = eps * t[s];
      for (let k = kLo; k <= kHi; k++) {
        const ph = 2 * Math.PI * k * d / L, c = Math.cos(ph), sn = Math.sin(ph);
        re[k] = Y.re[k] * c - Y.im[k] * sn; im[k] = Y.re[k] * sn + Y.im[k] * c;
      }
      return { re, im };
    });
    const warnings = [];
    if (this.prevEps !== null && Math.abs(eps - this.prevEps) > 0.5e-6) warnings.push('drift-provisional');
    const hf = Math.abs(eps) > 20e-6;
    if (hf) warnings.push('hf-preliminary');
    const df = fs / L, perDriver = {}, mags = {};
    plan.channels.forEach((ch, c) => {
      const X = stim[c];
      // separation per completed block → running average and block variance
      const blocks = [];
      for (let bb = 0; bb < b; bb++) {
        const re = new Float64Array(h + 1), im = new Float64Array(h + 1);
        for (let j = 0; j < M; j++) { const s = bb * M + j, sg = segmentSign(ch.row, s, M) / M, Y = Yc[s];
          for (let k = kLo; k <= kHi; k++) { re[k] += sg * Y.re[k]; im[k] += sg * Y.im[k]; } }
        for (let k = kLo; k <= kHi; k++) {
          const xr = X.Xre[k], xi = X.Xim[k], m = xr * xr + xi * xi, zr = re[k], zi = im[k];
          re[k] = (zr * xr + zi * xi) / m; im[k] = (zi * xr - zr * xi) / m;
        }
        blocks.push({ re, im });
      }
      const H2 = new Float64Array(h + 1), Nbar = new Float64Array(h + 1);
      const mr = new Float64Array(h + 1), mi = new Float64Array(h + 1);
      for (const bl of blocks) for (let k = kLo; k <= kHi; k++) { mr[k] += bl.re[k] / b; mi[k] += bl.im[k] / b; }
      let snrSource;
      if (b >= 2) {
        snrSource = 'blocks';
        for (const bl of blocks) for (let k = kLo; k <= kHi; k++) Nbar[k] += ((bl.re[k] - mr[k]) ** 2 + (bl.im[k] - mi[k]) ** 2) / ((b - 1) * b);
      } else {
        snrSource = 'ambient';
        if (this.ambient) for (let k = kLo; k <= kHi; k++)
          Nbar[k] = (this.ambient.re[k] ** 2 + this.ambient.im[k] ** 2) / (M * b * (X.Xre[k] ** 2 + X.Xim[k] ** 2));
      }
      for (let k = kLo; k <= kHi; k++) H2[k] = mr[k] ** 2 + mi[k] ** 2;
      const [sH, sN] = smoothPowers([H2, Nbar], df, this.grid, { oct: INTERIM_SMOOTH_OCT, minBins: 5, kMin: kLo, kMax: kHi });
      const magDb = Float32Array.from(sH, (v) => db10(v));
      const snrDb = Float32Array.from(sH, (v, i) => db10(Math.max(v - sN[i], 0) / Math.max(sN[i], 1e-300)));
      const band = USEFUL_BAND_BY_KIND[ch.kind] ?? [150, 12000];
      const q = bandQuality(H2, Nbar, band, L, fs);
      // Δ: RMS over 1/6-oct bands of the correction band (≤ 10 kHz when hf-preliminary) vs the previous update
      const key = String(ch.out);
      let deltaDb;
      const prev = this.prevMag?.[key];
      if (prev) {
        const hi = hf ? Math.min(band[1], 10000) : band[1];
        let s = 0, n = 0;
        for (let f = band[0]; f * Math.pow(2, 1 / 6) <= hi * (1 + 1e-9); f *= Math.pow(2, 1 / 6)) {
          const i = this.grid.findIndex((g) => g >= f * Math.pow(2, 1 / 12));
          if (i < 0 || i >= prev.length) continue;
          const d = magDb[i] - prev[i];
          if (!Number.isFinite(d)) continue;                            // bins without signal (−∞ dB) never enter Δ
          s += d * d; n++;
        }
        deltaDb = n ? Math.sqrt(s / n) : undefined;
      }
      const w = [...warnings];
      if (deltaDb !== undefined && deltaDb > 1) w.push('unsettled');
      perDriver[key] = { magDb, snrDb, snrSource, q10Db: q.q10Db, ...(deltaDb !== undefined ? { deltaDb } : {}), warnings: w };
      // BUG-015: keep a PRIVATE copy — the event's magDb is transferred to the main thread (worker mode) and detached here
      mags[key] = Float32Array.from(magDb);
    });
    // status (E-44 labels): preliminary (b = 1) | stable ≤ 0.2 | converging ≤ 1 | unsettled > 1 (worst driver)
    let status = 'preliminary';
    if (b >= 2) {
      const worst = Math.max(0, ...Object.values(perDriver).map((d) => d.deltaDb).filter(Number.isFinite));
      status = worst <= 0.2 ? 'stable' : worst <= 1 ? 'converging' : 'unsettled';
    }
    this.prevMag = mags; this.prevEps = eps;
    const ev = { type: 'block', block: b, blocks: plan.blocks, status, driftPpm: eps * 1e6, perDriver };
    if (!this.gridSent) {
      ev.grid = { fHz: Float32Array.from(this.grid) }; this.gridSent = true;
      // R4: the pre-roll ambient (mic, uncalibrated) as the dock's reference line, 1/3 oct dBFS — first block event only
      if (this.ambient) ev.ambientSpectrum = { fHz: Float32Array.from(THIRDS), dbfs: thirdsDbfs(this.ambient.re, this.ambient.im, tl.L, fs), calibrated: false };
    }
    return ev;
  }
}
