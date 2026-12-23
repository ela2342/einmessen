// §13.5 verify ladder plausibility (architect; AE F-114 v1.25/1.26; QE conditions 1, 4, 5). Pure apart from the brand.
// The reference is NOT a free number (QE #1): only an engine-issued object made from a contract-valid PredictResult
// (validatePredictResult) is accepted; the thresholds are frozen engine constants (callers may only be stricter).

import { validatePredictResult } from '../contracts/design.js';
import { THIRDS } from './interim.js';
import { NoiseEstimator } from './roomnoise.js';
import { programSpectrum } from './interim.js';
import { SafetyError } from './io/safety-error.js';

export const PLAUSIBILITY = Object.freeze({ bandHz: Object.freeze([50, 10000]), maxDevDb: 6, adjacentBands: 3, alignBandHz: Object.freeze([500, 2000]), probeLowFactor: 1.5,
  // F-114 v1.27 (AE): room noise
  ambientS: 2, noiseMarginDb: 10, minEvaluable: 8, minAlignEvaluable: 3, probeMinFraction: 0.6, maxRetryLevelDbfs: -40 });

const brand = new WeakSet();
export const isVerifyReference = (r) => brand.has(r);

/** 1/3-oct reference per input from a PredictResult: inputs[id].magDb3 on grid.f, sampled log-linearly at THIRDS. */
export function verifyReference(predict) {
  const v = validatePredictResult(predict);
  if (!v.ok) throw new SafetyError('verify-reference-missing', `not a valid predict result: ${v.errors.slice(0, 3).join('; ')}`);
  const f = predict.grid.f, perInput = {};
  for (const [id, c] of Object.entries(predict.inputs)) {
    const m = c.magDb3;
    perInput[id] = Object.freeze({ fHz: Float32Array.from(THIRDS), db: Float32Array.from(THIRDS, (fc) => {
      if (fc <= f[0]) return m[0];
      if (fc >= f[f.length - 1]) return m[m.length - 1];
      let i = 1; while (f[i] < fc) i++;
      const t = (Math.log(fc) - Math.log(f[i - 1])) / (Math.log(f[i]) - Math.log(f[i - 1]));
      return m[i - 1] + t * (m[i] - m[i - 1]);
    }) });
  }
  const r = Object.freeze({ kind: 'einmessen-verify-reference', positionId: predict.positionId, perInput: Object.freeze(perInput) });
  brand.add(r);
  return r;
}

/** Options may only be stricter than the frozen constants (QE #1). Returns the effective thresholds or throws. */
export function plausibilityRules(opts = {}) {
  const P = PLAUSIBILITY;
  // strictly typed (QE): a present option must be a finite number (bands: two finite numbers); no JS coercion
  const bad = (why) => { throw new SafetyError('verify-options-invalid', `plausibility option ${why}`); };
  const num = (k) => { if (k in opts && opts[k] !== undefined && !(typeof opts[k] === 'number' && Number.isFinite(opts[k]))) bad(`${k} must be a finite number`); };
  num('maxDevDb'); num('adjacentBands');
  for (const k of ['bandHz', 'alignBandHz'])
    if (k in opts && opts[k] !== undefined && !(Array.isArray(opts[k]) && opts[k].length === 2 && opts[k].every((v) => typeof v === 'number' && Number.isFinite(v)))) bad(`${k} must be [finite number, finite number]`);
  const maxDevDb = opts.maxDevDb ?? P.maxDevDb, adjacentBands = opts.adjacentBands ?? P.adjacentBands;
  if (!(maxDevDb > 0 && maxDevDb <= P.maxDevDb) || !(Number.isInteger(adjacentBands) && adjacentBands >= 1 && adjacentBands <= P.adjacentBands))
    throw new SafetyError('verify-options-invalid', `plausibility thresholds may only be stricter than ${P.maxDevDb} dB / ${P.adjacentBands} bands`);
  if (opts.bandHz && !(opts.bandHz[0] <= P.bandHz[0] && opts.bandHz[1] >= P.bandHz[1])) throw new SafetyError('verify-options-invalid', 'the plausibility band may only be wider');
  if (opts.alignBandHz && !(opts.alignBandHz[0] === P.alignBandHz[0] && opts.alignBandHz[1] === P.alignBandHz[1])) throw new SafetyError('verify-options-invalid', 'the alignment band is fixed (500 Hz–2 kHz)');
  if (opts.retryInconclusive !== undefined && typeof opts.retryInconclusive !== 'boolean') throw new SafetyError('verify-options-invalid', 'retryInconclusive must be a boolean (explicit user consent)');
  return { maxDevDb, adjacentBands, bandHz: opts.bandHz ?? P.bandHz, alignBandHz: P.alignBandHz };
}

/**
 * Compare a step capture with the prediction: mic 1/3-oct (cal applied) − stimulus 1/3-oct − predicted |H|, level-
 * aligned by the median over 500 Hz–2 kHz; ≥ adjacentBands adjacent bands with |dev| > maxDevDb → implausible.
 * probeHpHz: evaluate only from 1.5·HP (F-114 probe). → { ok, offsetDb, rows: [{ fHz, devDb }], evaluated }
 */
export function checkPlausibility({ x, fs, program, ref, micCal = null, probeHpHz = null, ambient = null, rules = plausibilityRules() }) {
  const P = PLAUSIBILITY;
  const est = new NoiseEstimator({ fs, bands: 3, micCal }); est.push(x);
  const mic = est.result().spectrum, stim = programSpectrum(program)[String(program.provenance.out)].dbfs;
  const lo = Math.max(rules.bandHz[0], probeHpHz ? P.probeLowFactor * probeHpHz : 0), hi = rules.bandHz[1];
  const band = THIRDS.map((_, i) => i).filter((i) => THIRDS[i] >= lo && THIRDS[i] <= hi);
  // F-114 v1.27: a band within 10 dB of the room noise is 'inconclusive': counts neither way, breaks adjacency
  const inconc = new Set(band.filter((i) => !Number.isFinite(mic[i]) || !Number.isFinite(stim[i]) || (ambient && !(mic[i] - ambient[i] >= P.noiseMarginDb))));
  const idx = band.filter((i) => !inconc.has(i));
  const diff = new Map(idx.map((i) => [i, mic[i] - stim[i] - ref.db[i]]));
  const alignIdx = idx.filter((i) => THIRDS[i] >= rules.alignBandHz[0] && THIRDS[i] <= rules.alignBandHz[1]);
  let al = (alignIdx.length ? alignIdx : idx).map((i) => diff.get(i));
  al.sort((a, b) => a - b);
  const offsetDb = al.length ? (al.length % 2 ? al[(al.length - 1) / 2] : 0.5 * (al[al.length / 2 - 1] + al[al.length / 2])) : null;
  const enough = probeHpHz ? idx.length >= Math.ceil(P.probeMinFraction * band.length) && idx.length > 0
                           : idx.length >= P.minEvaluable && alignIdx.length >= P.minAlignEvaluable;
  const rows = [];
  let run = 0, worst = 0;
  for (const i of band) {
    if (inconc.has(i) || offsetDb === null) { run = 0; continue; }
    const dev = diff.get(i) - offsetDb;
    if (Math.abs(dev) > rules.maxDevDb) { rows.push({ fHz: THIRDS[i], devDb: dev }); run++; worst = Math.max(worst, run); } else run = 0;
  }
  // implausible wins (evidence of a problem); without enough evaluable bands never a pass
  const status = worst >= rules.adjacentBands ? 'implausible' : enough ? 'ok' : 'inconclusive';
  return { status, ok: status === 'ok', offsetDb, rows, evaluated: idx.length, inconclusive: [...inconc].map((i) => THIRDS[i]) };
}
