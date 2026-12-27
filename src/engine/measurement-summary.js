// Measurement-summary telemetry (worker-live, team-lead OK, 2026-12-26): diagnostics the owner doesn't see, needed for
// defect reports — her takes ended "ok" while the sub "didn't work" and Main R "had timing issues", and nothing that
// explains it left the browser. One small JSON-safe object per finished analysis (no arrays above ~64 entries, no IR or
// σ² arrays). Pure; Node and browser. Names follow src/contracts/measurement.js.
import { rfft } from './dsp/fft.js';

const db10 = (x) => (x > 0 ? 10 * Math.log10(x) : null);
const db20 = (x) => (x > 0 ? 20 * Math.log10(x) : null);
const fin = (v) => (Number.isFinite(v) ? v : null);
export const SUMMARY_BANDS_HZ = Object.freeze([[20, 40], [40, 120], [120, 500], [500, 2000], [2000, 8000]]);
// worker-live (×4: median 25.5 ms of a 134 ms finish task): a selection (quickselect), not a full sort — the same values
function select(a, k) {
  let lo = 0, hi = a.length - 1;
  while (lo < hi) {
    const pivot = a[(lo + hi) >> 1]; let i = lo, j = hi;
    while (i <= j) { while (a[i] < pivot) i++; while (a[j] > pivot) j--; if (i <= j) { const t = a[i]; a[i] = a[j]; a[j] = t; i++; j--; } }
    if (k <= j) hi = j; else if (k >= i) lo = i; else return a[k];
  }
  return a[k];
}
const median = (v) => {
  if (!v.length) return null;
  const a = Float64Array.from(v), m = a.length >> 1;
  if (a.length % 2) return select(a, m);
  const hiV = select(a, m); let loV = -Infinity; for (let i = 0; i < m; i++) if (a[i] > loV) loV = a[i];   // after select: a[0..m) ≤ a[m]
  return (loV + hiV) / 2;
};
/** Tests only: the median (selection). */
export const _median = median;

/** IR peak (index, dB re full scale of |ir|, sign) and the second-highest peak more than 2 ms away from it (a double arrival), with its sign. */
function irPeaks(ir, fs) {
  let pi = 0, pv = 0;
  for (let i = 0; i < ir.length; i++) { const a = Math.abs(ir[i]); if (a > pv) { pv = a; pi = i; } }
  const gap = Math.round(0.002 * fs);
  let si = null, sv = 0;
  for (let i = 1; i < ir.length - 1; i++) {
    if (Math.abs(i - pi) <= gap) continue;
    const a = Math.abs(ir[i]);
    if (a > sv && a >= Math.abs(ir[i - 1]) && a >= Math.abs(ir[i + 1])) { sv = a; si = i; }
  }
  // AE (via worker-live): the SIGNS of both lobes — two lobes within ~0.5 dB make the reported polarity a coin flip
  const sign = (i) => (i === null || !ir[i] ? null : ir[i] > 0 ? 1 : -1);
  return { peakIdx: pi, peakDb: fin(db20(pv)), peakSign: sign(pi), secondIdx: si, secondDb: si === null ? null : fin(db20(sv)), secondSign: sign(si),
           secondRelDb: si === null || !pv ? null : fin(db20(sv / pv)) };
}

/** Median per-bin SNR (dB) of |H|² over the block-noise estimate σ²/B in each summary band (from the IR's spectrum). */
function bandSnr(ch, fs) {
  const ir = ch.ir, s2 = ch.sigma2Raw, B = Math.max(1, ch.blocks ?? 1);
  if (!(ir instanceof Float32Array) || !(s2 instanceof Float32Array) || !ir.length) return null;
  const L = ir.length, X = rfft(ir, L), df = fs / L, out = {};
  for (const [f1, f2] of SUMMARY_BANDS_HZ) {
    const v = [];
    for (let k = Math.max(1, Math.ceil(f1 / df)); k <= Math.min(L / 2, Math.floor(f2 / df)) && k < s2.length; k++) {
      const h2 = X.re[k] * X.re[k] + X.im[k] * X.im[k], n = s2[k] / B;
      if (n > 0 && h2 > 0) v.push(10 * Math.log10(h2 / n));
    }
    out[`${f1}-${f2}`] = v.length ? fin(median(v)) : null;
  }
  return out;
}

/**
 * worker-live (×4: a 134 ms main-thread task at a take's finish): the IR-derived parts of the summary (the per-band SNR's
 * FFT and medians, the IR peaks), computed where the Measurement is made (the engine worker's analyse op) and sent
 * with it. → { [out]: { ir, bandSnrDb } }.
 */
export function summaryParts(m) {
  const fs = m.sampleRate, out = {};
  for (const ch of m.channels ?? []) out[ch.out] = { ir: ch.ir instanceof Float32Array ? irPeaks(ch.ir, fs) : null, bandSnrDb: bandSnr(ch, fs) };
  return out;
}

/** → the 'measurement-summary' telemetry payload of a Measurement (status ok or not). opts.parts: summaryParts(m), precomputed. */
export function measurementSummary(m, { take = null, parts = null } = {}) {
  const fs = m.sampleRate, a = m.analysis ?? {}, plan = m.plan ?? {};
  const small = (x) => (Array.isArray(x) ? x.slice(0, 64) : x ?? null);
  return {
    positionId: m.positionId ?? null, take, status: m.status ?? null, sampleRate: fs,
    plan: { periodSamples: plan.periodSamples ?? null, hadamardOrder: plan.hadamardOrder ?? null, blocks: plan.blocks ?? null, stimulusVersion: plan.stimulusVersion ?? null },
    analysis: {
      engineVersion: a.engineVersion ?? null, driftPpm: fin(a.driftPpm), residualDriftPpm: fin(a.residualDriftPpm),
      driftPerChannel: small(a.driftPerChannel?.map?.((d) => (typeof d === 'object' && d ? { out: d.out ?? null, ppm: fin(d.eps !== undefined ? d.eps * 1e6 : d.ppm ?? d.driftPpm), valid: d.valid ?? null } : fin(d)))),
      dEnvSamples: fin(a.dEnvSamples), dShiftSamples: fin(a.dShiftSamples), ambientDbfs: fin(a.ambientDbfs), peakDbfs: fin(a.peakDbfs),
      warnings: small(a.warnings ?? []), errors: small(a.errors ?? []),
    },
    timeRefS: fin(m.timeRefS),
    capture: m.capture ? { peakDbfs: fin(m.capture.peakDbfs), clipped: m.capture.clipped ?? null, replayedQuantaDropped: m.capture.replayedQuantaDropped ?? null } : null,
    channels: (m.channels ?? []).map((ch) => ({
      out: ch.out, role: ch.role ?? null, kind: ch.kind ?? null, row: ch.row ?? null, blocks: ch.blocks ?? null, noiseSource: ch.noiseSource ?? null, validFromHz: fin(ch.validFromHz),
      tPeakS: fin(ch.tPeakS), tOnsetS: fin(ch.tOnsetS), t0S: fin(ch.t0S), polarity: ch.polarity ?? null, polarityConfidence: fin(ch.polarityConfidence),
      lagSpreadSamples: ch.lagSpreadSamples === undefined ? undefined : fin(ch.lagSpreadSamples),
      lagPerBlockSamples: ch.lagPerBlockSamples ? [...ch.lagPerBlockSamples].slice(0, 64).map(fin) : null,
      ir: parts?.[ch.out] ? parts[ch.out].ir : ch.ir instanceof Float32Array ? irPeaks(ch.ir, fs) : null,
      quality: ch.quality ? { usefulBandLoHz: fin(ch.quality.usefulBandHz?.[0]), usefulBandHiHz: fin(ch.quality.usefulBandHz?.[1]), q10Db: fin(ch.quality.q10Db), q50Db: fin(ch.quality.q50Db), coverage: fin(ch.quality.coverage),
        irPeakToNoiseDb: fin(ch.quality.irPeakToNoiseDb), grade: ch.quality.grade ?? null, arrival: ch.quality.arrival ?? null, arrivalPeakToRmsDb: fin(ch.quality.arrivalPeakToRmsDb) } : null,
      bandSnrDb: parts?.[ch.out] ? parts[ch.out].bandSnrDb : bandSnr(ch, fs),
    })),
  };
}
