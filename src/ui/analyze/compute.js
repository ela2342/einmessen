// Analyze view data (ux-spec §1.6, §4): turns stored Measurements into plot curves on a log grid, using ONLY the engine's
// display helpers (architecture §3.4 `display`) for the DSP. Calibration: display.applyCal on measurement-derived
// magnitudes, exactly once (D-016); nothing here is written back. Pure; Node-testable.

export const SMOOTHING = { none: 0, '1/48': 1 / 48, '1/24': 1 / 24, '1/12': 1 / 12, '1/6': 1 / 6, '1/3': 1 / 3, var: 'var' };
export const SMOOTHING_LABELS = { none: 'None', '1/48': '1/48', '1/24': '1/24', '1/12': '1/12', '1/6': '1/6', '1/3': '1/3', var: 'Var' };
const GRID_PPO = 96;

/** Variable smoothing width (ux-spec term.var-smoothing): 1/24 below 150 Hz → 1/6 at 600 Hz → 1/3 from 2 kHz (log-f linear). */
export function varWidthOct(f) {
  const pts = [[150, 1 / 24], [600, 1 / 6], [2000, 1 / 3]];
  if (f <= pts[0][0]) return pts[0][1];
  if (f >= pts[2][0]) return pts[2][1];
  const [a, b] = f < pts[1][0] ? [pts[0], pts[1]] : [pts[1], pts[2]];
  const t = Math.log(f / a[0]) / Math.log(b[0] / a[0]);
  return a[1] + t * (b[1] - a[1]);
}

/** Smoothed power on fHz with a fixed or variable width; groups grid points by width (quantised to 1/96 oct). */
export function smoothedPower(display, power, df, fHz, mode) {
  if (mode === 'none' || mode === 0) return display.smoothPower(power, df, fHz, { oct: 1e-6, minBins: 1, kMin: 1 });
  if (mode !== 'var') return display.smoothPower(power, df, fHz, { oct: SMOOTHING[mode] ?? mode, minBins: 1, kMin: 1 });
  const out = new Float64Array(fHz.length), groups = new Map();
  fHz.forEach((f, i) => { const w = Math.round(varWidthOct(f) * 96) / 96; if (!groups.has(w)) groups.set(w, []); groups.get(w).push(i); });
  for (const [w, idx] of groups) {
    const sub = Float64Array.from(idx, (i) => fHz[i]);
    const r = display.smoothPower(power, df, sub, { oct: w, minBins: 1, kMin: 1 });
    idx.forEach((i, j) => { out[i] = r[j]; });
  }
  return out;
}

/**
 * Engine display.snr at the plot's own smoothing (E-36/E-37, ux-spec §4.5): fixed widths directly, `var` by grouping grid
 * points of equal width (as smoothedPower). `none` uses the engine's minimum (5 bins). Returns the snr() fields on fHz.
 */
function snrAtSmoothing(display, ch, fHz, mode, opts) {
  const one = (f, oct) => display.snr(ch, { ...opts, fHz: f, oct, minBins: 5 });
  if (mode !== 'var') return one(fHz, mode === 'none' ? 1e-6 : SMOOTHING[mode]);
  const groups = new Map();
  // widths quantised to 1/48 oct here (each group costs one engine binStats FFT); the magnitude uses 1/96 steps
  fHz.forEach((f, i) => { const w = Math.max(1 / 48, Math.round(varWidthOct(f) * 48) / 48); if (!groups.has(w)) groups.set(w, []); groups.get(w).push(i); });
  const out = { fHz, magDb: new Float64Array(fHz.length), noiseDb: new Float64Array(fHz.length), snrAvgDb: new Float64Array(fHz.length) };
  for (const [w, idx] of groups) {
    const r = one(Float64Array.from(idx, (i) => fHz[i]), w);
    if (!r) return null;
    idx.forEach((i, j) => { out.magDb[i] = r.magDb[j]; out.noiseDb[i] = r.noiseDb[j]; out.snrAvgDb[i] = r.snrAvgDb[j]; });
  }
  return out;
}

/**
 * Curves of one measurement channel (all Float64Array on `fHz`):
 * { magDb (calibrated if micCal), phaseDeg (arrival removed, wrapped), gdMs, snrDb | null, h2Sm, nbarSm | null }.
 */
export function channelCurves(display, m, ch, { fHz, smoothing = 'var', micCal = null }) {
  const fs = m.sampleRate || 48000;
  const nfft = 1 << Math.ceil(Math.log2(ch.ir.length));
  const tRel = ch.t0S - (m.timeRefS ?? 0);
  const tf = display.irToTf(ch.ir, tRel, nfft, fs);
  const n = tf.re.length;
  const p = new Float64Array(n);
  for (let k = 0; k < n; k++) p[k] = tf.re[k] * tf.re[k] + tf.im[k] * tf.im[k];
  const sm = smoothedPower(display, p, tf.df, fHz, smoothing);
  let magDb = Float64Array.from(sm, (v) => (v > 0 ? 10 * Math.log10(v) : NaN));
  if (micCal) magDb = display.applyCal({ db: magDb }, fHz, micCal).db;
  // phase with this channel's arrival removed (ux-spec §4.2), complex-smoothed (term.complex-smoothing)
  // tf is on the shared axis (t = 0 at timeRefS); this channel's own arrival re that axis:
  const dArr = (ch.tPeakS ?? m.timeRefS ?? 0) - (m.timeRefS ?? 0);
  const rr = new Float64Array(n), ri = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const ph = 2 * Math.PI * k * tf.df * dArr, c = Math.cos(ph), s = Math.sin(ph);
    rr[k] = tf.re[k] * c - tf.im[k] * s; ri[k] = tf.re[k] * s + tf.im[k] * c;
  }
  const oct = smoothing === 'var' ? 1 / 12 : Math.max(SMOOTHING[smoothing] || 1 / 48, 1 / 48);
  const cs = display.smoothComplex(rr, ri, tf.df, fHz, { oct, minBins: 1, kMin: 1 });
  const phaseDeg = Float64Array.from(fHz, (_, i) => (Math.atan2(cs.im[i], cs.re[i]) * 180) / Math.PI);
  const gdMs = display.groupDelayMs(rr, ri, tf.df, fHz, { oct: 1 / 12 });
  for (let i = 0; i < gdMs.length; i++) gdMs[i] += dArr * 1000;   // group delay re the shared timing reference
  let snrDb = null, h2Sm = null, nbarSm = null;
  const s = ch.sigma2Raw ? snrAtSmoothing(display, ch, fHz, smoothing, { sampleRate: fs, stimulusBandHz: m.plan?.stimulusBandHz, validBandHz: m.plan?.validBandHz }) : null;
  if (s) {
    snrDb = s.snrAvgDb;
    h2Sm = Float64Array.from(s.magDb, (v) => 10 ** (v / 10));
    nbarSm = Float64Array.from(s.noiseDb, (v) => 10 ** (v / 10));
  }
  return { magDb, phaseDeg, gdMs, snrDb, h2Sm, nbarSm, arrivalMs: dArr * 1000 };
}

/**
 * Spatial average (term.spatial-average): power mean over positions (phase not averaged). SNR of the average when
 * every position has noise data: Ŝ_avg/N̄_avg = P·ΣŜ/ΣN̄ (the mean of P independent results has 1/P² of the summed noise).
 */
export function spatialAverage(list) {
  const n = list[0].magDb.length, P = list.length;
  const magDb = new Float64Array(n);
  const withNoise = list.every((c) => c.h2Sm && c.nbarSm);
  const snrDb = withNoise ? new Float64Array(n) : null;
  for (let i = 0; i < n; i++) {
    let s = 0, cnt = 0;
    for (const c of list) { const v = c.magDb[i]; if (Number.isFinite(v)) { s += 10 ** (v / 10); cnt++; } }
    magDb[i] = cnt ? 10 * Math.log10(s / cnt) : NaN;
    if (withNoise) {
      let S = 0, N = 0;
      for (const c of list) { S += Math.max(c.h2Sm[i] - c.nbarSm[i], 0); N += c.nbarSm[i]; }
      snrDb[i] = N > 0 && S > 0 ? 10 * Math.log10((P * S) / N) : -Infinity;
    }
  }
  return { magDb, snrDb };
}

/**
 * "Weighted average (head)" (ux-spec §1.6/§1.7, US-003): below `belowHz` the average uses only MLP + cluster positions,
 * above it all positions; 1-octave raised-cosine crossfade in log f centred on belowHz (106–212 Hz at 150), power domain.
 * Per-position weights multiply both sets (Advanced). `entries` = [{ curves, isCluster, weight }].
 * Returns { magDb } or null if the cluster set is empty.
 */
export function headWeightedAverage(fHz, entries, belowHz = 150) {
  const cl = entries.filter((e) => e.isCluster);
  if (!cl.length || !entries.length) return null;
  const n = fHz.length, out = new Float64Array(n);
  const lo = belowHz / Math.SQRT2;
  const avg = (set, i) => {
    let s = 0, w = 0;
    for (const e of set) { const v = e.curves.magDb[i], we = e.weight ?? 1; if (Number.isFinite(v) && we > 0) { s += we * 10 ** (v / 10); w += we; } }
    return w > 0 ? s / w : NaN;
  };
  for (let i = 0; i < n; i++) {
    const x = Math.min(1, Math.max(0, Math.log2(fHz[i] / lo)));          // 0 below the band, 1 above, 1 octave wide
    const wb = 0.5 - 0.5 * Math.cos(Math.PI * x);                         // broad-set weight
    const pc = avg(cl, i), pb = avg(entries, i);
    const p = (1 - wb) * pc + wb * pb;
    out[i] = Number.isFinite(p) && p > 0 ? 10 * Math.log10(p) : NaN;
  }
  return { magDb: out };
}

/** Min/max/σ across positions at one grid index (term.position-spread). */
export function spreadAt(list, i) {
  const v = list.map((c) => c.magDb[i]).filter(Number.isFinite);
  if (!v.length) return null;
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length);
  return { min: Math.min(...v), max: Math.max(...v), sigma: sd, n: v.length };
}

/** Time-domain curves for the IR/ETC tab: t in ms on the shared timing reference, IR normalised to the peak, ETC dB. */
export function timeCurves(display, m, ch) {
  const fs = m.sampleRate || 48000, t0 = (ch.t0S - (m.timeRefS ?? 0)) * 1000;
  const n = ch.ir.length;
  const tMs = Float64Array.from({ length: n }, (_, i) => t0 + (i * 1000) / fs);
  let peak = 0; for (const v of ch.ir) if (Math.abs(v) > peak) peak = Math.abs(v);
  const ir = Float64Array.from(ch.ir, (v) => (peak > 0 ? v / peak : 0));
  const etcDb = display.etc(ch.ir);
  return { tMs, ir, etcDb };
}

export function analyzeGrid(display, fmin = 10, fmax = 24000) { return display.logGrid(fmin, fmax, GRID_PPO); }

/**
 * All Analyze curves for a set of measurements. The mic cal is the session's CURRENT one (calId), never the
 * measurement's own micCalId: calibration is a view (D-016), so a cal loaded later applies to every take (A21).
 * Returns { fHz, byRole: {key: {kind, out, role, positions[], avg}}, records, calId } or null if cancelled. key = the channel's
 * driverId (architecture §11.2; pre-RT-1 takes: its role), so two drivers with the same name never merge.
 */
export async function computeAnalyze({ display, ids, smoothing, calId, getMeasurement, getMicCal, isCancelled = () => false, yieldFn = async () => {} }) {
  const fHz = analyzeGrid(display, 10, 24000);
  const cal = calId ? await getMicCal(calId) : null;
  const out = { fHz, byRole: {}, records: {}, calId: cal ? cal.id : null };
  for (const id of ids) {
    const m = await getMeasurement(id);
    if (isCancelled()) return null;
    if (!m) continue;
    out.records[id] = { positionId: m.positionId, timeRefS: m.timeRefS, plan: m.plan, uncalibrated: !cal,
      channels: m.channels.map((c) => ({ out: c.out, role: c.role, driverId: c.driverId ?? null, kind: c.kind, tPeakS: c.tPeakS, polarity: c.polarity, polarityConfidence: c.polarityConfidence ?? null, quality: c.quality, validFromHz: c.validFromHz ?? null })) };
    for (const ch of m.channels) {
      const c = channelCurves(display, m, ch, { fHz, smoothing, micCal: cal });
      const r = (out.byRole[ch.driverId || ch.role] ||= { kind: ch.kind, out: ch.out, role: ch.role, positions: [], validFromHz: null });
      const vf = Number.isFinite(ch.validFromHz) ? ch.validFromHz : null;
      r.positions.push({ id, positionId: m.positionId, curves: c, time: timeCurves(display, m, ch), validFromHz: vf });
      if (vf !== null) r.validFromHz = Math.max(r.validFromHz ?? 0, vf);   // the average is valid where every position is
    }
    await yieldFn();
  }
  for (const r of Object.values(out.byRole)) r.avg = spatialAverage(r.positions.map((p) => p.curves));
  return out;
}
