// US-024 live quality indicator (engine-spec E-96). Display only, never a stop. Pure; Node-testable.
//
// liveQuality(input) judges one snapshot of the programme-reference live TF on 1/3-octave bands against a comparison
// curve the UI supplies (the design's predictedAverage, the measured response or the target, per the tap point):
//   Δ(f) = |H|²(f) − compare(f) in dB, level-aligned on the median of the judged bands centred in 500 Hz–2 kHz.
//   Status band 200 Hz–12.5 kHz (35 Hz–12.5 kHz when the mic is at a measured position) ∩ compare.rangeHz, minus
//   compare.excludeHz (design dips, position nulls). Below the status band: Δ shown as information only.
//   Gate per band: γ² ≥ 0.7 (bias-corrected), N_eff ≥ 10, programme band > its strongest band − 50 dB, mic band > the
//   held room noise + 10 dB (E-62; dropped with a warning when no room noise is held).
//   < 50 % of the status band judged → 'cant-judge' with reasons; else p90(|Δ|) ≤ 3 dB 'good', ≤ 6 dB 'off', above 6 dB
//   or ≥ 3 adjacent judged bands beyond ±6 dB 'far-off'; the worst band is named.
// QualityHold adds the 10 s persistence (status changes only after the new status held for 10 s; 'collecting' and
// 're-syncing' show at once; the first status after 'collecting' shows at once).

export const Q_GOOD_DB = 3, Q_FAR_DB = 6, Q_FAR_ADJACENT = 3;
export const Q_GAMMA2_MIN = 0.7, Q_NEFF_MIN = 10, Q_PROG_RANGE_DB = 50, Q_ROOM_MARGIN_DB = 10;
export const Q_STATUS_HZ = Object.freeze([200, 12500]), Q_STATUS_AT_POSITION_HZ = Object.freeze([35, 12500]);
export const Q_ALIGN_HZ = Object.freeze([500, 2000]);
export const Q_MIN_JUDGED_FRACTION = 0.5, Q_HOLD_S = 10, Q_TAU_S = 30;
export const Q_PROG_MIN_DBFS = -60;                                     // the programme itself (sum of bands) below → 'music-too-quiet'
export const Q_SHAPE_CORR_MIN = 0.8;                                    // residual follows the coherent part → processing, not room
export const Q_REASONS = Object.freeze(['collecting', 'music-too-quiet', 'music-thin-below', 'music-thin-above', 'room-louder',
  'low-coherence-loud', 'no-correlation', 're-syncing', 'no-compare', 'no-programme']);

/** The plain-words region of a frequency (the ux-spec "{bass|mids|treble}" wording; the TF's window split). */
export const bandName = (f) => (f < 200 ? 'bass' : f <= 2000 ? 'mids' : 'treble');
const db10 = (x) => (x > 0 ? 10 * Math.log10(x) : -Infinity);
const third = Math.pow(2, 1 / 6);

function medianOf(v) {
  const s = [...v].sort((a, b) => a - b), n = s.length;
  return n ? (n % 2 ? s[(n - 1) / 2] : 0.5 * (s[n / 2 - 1] + s[n / 2])) : null;
}
function percentileOf(v, p) {
  const s = [...v].sort((a, b) => a - b);
  if (!s.length) return null;
  const r = (p / 100) * (s.length - 1), i = Math.floor(r), f = r - i;
  return i + 1 < s.length ? s[i] + f * (s[i + 1] - s[i]) : s[i];
}
function pearson(a, b) {
  const n = a.length; if (n < 3) return null;
  let ma = 0, mb = 0; for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; } ma /= n; mb /= n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { const da = a[i] - ma, dbb = b[i] - mb; sab += da * dbb; saa += da * da; sbb += dbb * dbb; }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : null;
}

/** The comparison curve on one 1/3-octave band: power mean of its points inside the band, else log-f interpolation (dB). */
export function compareOnBand(compare, fc) {
  const F = compare.fHz, D = compare.db, lo = fc / third, hi = fc * third;
  let s = 0, n = 0;
  for (let i = 0; i < F.length; i++) if (F[i] >= lo && F[i] < hi && Number.isFinite(D[i])) { s += Math.pow(10, D[i] / 10); n++; }
  if (n) return db10(s / n);
  if (!(fc >= F[0] && fc <= F[F.length - 1])) return NaN;
  let j = 0; while (j < F.length - 2 && F[j + 1] < fc) j++;
  const u = Math.log(fc / F[j]) / Math.log(F[j + 1] / F[j]);
  return D[j] + u * (D[j + 1] - D[j]);
}

/**
 * input: { fHz: 1/3-oct centres, magDb (|H|², dB), coherence (γ², bias-corrected; NaN = none), nEff (number or per band),
 *          progDb (programme band power, dBFS), micDb (mic band power, dBFS, same cal state as ambientDb),
 *          ambientDb (held room noise per band, dBFS) | null, compare: { kind, fHz, db, atMeasuredPosition, rangeHz, excludeHz } | null,
 *          state: the TF state ('waiting'|'searching'|'collecting'|'ok'|'re-syncing'|'no-correlation'), programmeOpen = true }
 * → { status, p90Db, worst: { fHz, deltaDb, band }, judgedHz, judgedFraction, alignDb (dB subtracted from magDb before Δ; the UI draws
 *     the compare curve + alignDb), reasons: [{ code, fHz?, band?, bands }], bands: { fHz, deltaDb, judged, infoOnly },
 *     compareKind, compare: { kind, label, atMeasuredPosition } (what it was judged against), warnings }
 */
export function liveQuality({ fHz, magDb, coherence, nEff, progDb, micDb, ambientDb = null, compare = null, state = 'ok', programmeOpen = true }) {
  const G = fHz.length, deltaDb = new Float32Array(G).fill(NaN), judged = new Uint8Array(G), infoOnly = new Uint8Array(G);
  const warnings = [];
  const echo = compare ? { kind: compare.kind ?? null, label: compare.label ?? null, atMeasuredPosition: !!compare.atMeasuredPosition } : null;
  const out = (status, reasons, extra = {}) => ({ status, p90Db: null, worst: null, judgedHz: null, judgedFraction: 0, alignDb: null,
    reasons: reasons.map((r) => (r.fHz !== undefined ? { ...r, band: bandName(r.fHz) } : r)),
    bands: { fHz: Float32Array.from(fHz), deltaDb, judged, infoOnly }, compareKind: compare?.kind ?? null, compare: echo, warnings, ...extra });
  if (!programmeOpen) return out('cant-judge', [{ code: 'no-programme' }]);
  if (state === 're-syncing') return out('cant-judge', [{ code: 're-syncing' }]);
  if (state === 'no-correlation') return out('cant-judge', [{ code: 'no-correlation' }]);
  if (state === 'waiting' || state === 'searching') return out('collecting', [{ code: 'collecting' }]);
  if (!compare) return out('cant-judge', [{ code: 'no-compare' }]);
  const nE = (i) => (typeof nEff === 'number' ? nEff : nEff[i]);
  // status band
  let [lo, hi] = compare.atMeasuredPosition ? Q_STATUS_AT_POSITION_HZ : Q_STATUS_HZ;
  if (compare.rangeHz) { lo = Math.max(lo, compare.rangeHz[0]); hi = Math.min(hi, compare.rangeHz[1]); }
  const excluded = (f) => (compare.excludeHz ?? []).some(([a, b]) => f >= a && f <= b);
  const cmp = Float64Array.from(fHz, (f) => compareOnBand(compare, f));
  // programme range: strongest band − 50 dB over the analysed range
  let pMax = -Infinity, pSum = 0;
  for (let i = 0; i < G; i++) if (Number.isFinite(progDb[i])) { pMax = Math.max(pMax, progDb[i]); pSum += Math.pow(10, progDb[i] / 10); }
  if (!ambientDb) warnings.push('ambient-missing');
  // per band: why it is not judged (null = passes the gate)
  const why = new Array(G).fill(null), inStatus = new Uint8Array(G);
  for (let i = 0; i < G; i++) {
    const f = fHz[i];
    if (f >= lo && f <= hi && !excluded(f) && Number.isFinite(cmp[i])) inStatus[i] = 1;
    else if (f < lo) infoOnly[i] = 1;
    if (!Number.isFinite(magDb[i])) { why[i] = 'none'; continue; }
    if (!(nE(i) >= Q_NEFF_MIN)) why[i] = 'collecting';
    else if (!(progDb[i] > pMax - Q_PROG_RANGE_DB)) why[i] = 'prog';
    else if (ambientDb && Number.isFinite(ambientDb[i]) && !(micDb[i] > ambientDb[i] + Q_ROOM_MARGIN_DB)) why[i] = 'room';
    else if (!(coherence[i] >= Q_GAMMA2_MIN)) why[i] = 'coherence';
  }
  // alignment on the median of the judged-passing bands centred in 500 Hz–2 kHz
  const al = [];
  for (let i = 0; i < G; i++) if (!why[i] && Number.isFinite(cmp[i]) && fHz[i] >= Q_ALIGN_HZ[0] && fHz[i] <= Q_ALIGN_HZ[1]) al.push(magDb[i] - cmp[i]);
  const offset = medianOf(al);
  if (offset !== null) for (let i = 0; i < G; i++) if (Number.isFinite(magDb[i]) && Number.isFinite(cmp[i])) deltaDb[i] = magDb[i] - cmp[i] - offset;
  // reasons over the status bands that fail the gate
  const nStatus = inStatus.reduce((s, v) => s + v, 0);
  const fail = { collecting: [], prog: [], room: [], coherence: [], none: [] };
  for (let i = 0; i < G; i++) if (inStatus[i]) { if (why[i]) fail[why[i]].push(i); else if (offset !== null) judged[i] = 1; }
  const reasons = [];
  if (fail.collecting.length) reasons.push({ code: 'collecting', bands: fail.collecting.length });
  const progQuiet = db10(pSum) < Q_PROG_MIN_DBFS;                        // the programme itself is (nearly) silent
  if (progQuiet) {
    const n = fail.prog.length + fail.none.length + fail.room.length + fail.coherence.length;
    if (n) reasons.push({ code: 'music-too-quiet', bands: n });
    fail.room = []; fail.coherence = [];
  } else if (fail.prog.length) {
    // contiguous runs from the bottom / the top of the status band; holes in between join the nearer run
    const st = []; for (let i = 0; i < G; i++) if (inStatus[i]) st.push(i);
    const weak = new Set(fail.prog), below = [], above = [];
    let a = 0; while (a < st.length && weak.has(st[a])) below.push(st[a++]);
    let b = st.length - 1; while (b >= a && weak.has(st[b])) above.push(st[b--]);
    for (let j = a; j <= b; j++) if (weak.has(st[j])) (j - a <= b - j ? below : above).push(st[j]);
    if (below.length) reasons.push({ code: 'music-thin-below', fHz: Math.round(Math.max(...below.map((i) => fHz[i])) * third), bands: below.length });
    if (above.length) reasons.push({ code: 'music-thin-above', fHz: Math.round(Math.min(...above.map((i) => fHz[i])) / third), bands: above.length });
  }
  // γ²-limited bands: a residual that follows the coherent part's shape is the music changed in time (processing);
  // a residual with its own spectrum is the room / crowd (AE question 6; default until answered)
  let roomBands = [...fail.room];
  if (fail.coherence.length) {
    const C = [], I = [];
    for (const i of fail.coherence) { const g = Math.max(1e-6, Math.min(1 - 1e-6, coherence[i])); C.push(micDb[i] + db10(g)); I.push(micDb[i] + db10(1 - g)); }
    const r = pearson(C, I);
    if (r !== null && r >= Q_SHAPE_CORR_MIN) reasons.push({ code: 'low-coherence-loud', bands: fail.coherence.length });
    else roomBands = roomBands.concat(fail.coherence);
  }
  if (roomBands.length) {
    roomBands.sort((a, b) => (micDb[a] - (ambientDb?.[a] ?? -Infinity)) - (micDb[b] - (ambientDb?.[b] ?? -Infinity)) || coherence[a] - coherence[b]);
    reasons.push({ code: 'room-louder', fHz: Math.round(fHz[roomBands[0]]), bands: roomBands.length });
  }
  reasons.sort((a, b) => b.bands - a.bands);
  const nJudged = judged.reduce((s, v) => s + v, 0), judgedFraction = nStatus ? nJudged / nStatus : 0;
  if (nStatus === 0 || judgedFraction < Q_MIN_JUDGED_FRACTION || offset === null) {
    const onlyCollecting = reasons.length && reasons[0].code === 'collecting';
    return out(onlyCollecting ? 'collecting' : 'cant-judge', reasons.length ? reasons : [{ code: 'collecting' }], { judgedFraction, alignDb: offset });
  }
  const abs = [], idx = [];
  for (let i = 0; i < G; i++) if (judged[i]) { abs.push(Math.abs(deltaDb[i])); idx.push(i); }
  const p90 = percentileOf(abs, 90);
  let wi = idx[0]; for (const i of idx) if (Math.abs(deltaDb[i]) > Math.abs(deltaDb[wi])) wi = i;
  let run = 0, adjacent = false;
  for (let i = 0; i < G; i++) { if (judged[i] && Math.abs(deltaDb[i]) > Q_FAR_DB) { if (++run >= Q_FAR_ADJACENT) adjacent = true; } else run = 0; }
  const status = p90 > Q_FAR_DB || adjacent ? 'far-off' : p90 > Q_GOOD_DB ? 'off' : 'good';
  return out(status, reasons, { p90Db: p90, worst: { fHz: fHz[wi], deltaDb: deltaDb[wi], band: bandName(fHz[wi]) }, judgedHz: [fHz[idx[0]], fHz[idx[idx.length - 1]]], judgedFraction, alignDb: offset });
}

/** 10 s persistence on the shown status (E-96). update(q, tS) → the quality to show (q itself, or the held one). */
export class QualityHold {
  constructor(holdS = Q_HOLD_S) { this.holdS = holdS; this.reset(); }
  reset() { this.shown = null; this.cand = null; this.candSince = null; }
  update(q, tS) {
    const immediate = q.status === 'collecting' || q.reasons?.[0]?.code === 're-syncing';
    if (!this.shown || immediate || this.shown.status === 'collecting' || q.status === this.shown.status) {
      this.shown = q; this.cand = null; this.candSince = null; return q;
    }
    if (this.cand !== q.status) { this.cand = q.status; this.candSince = tS; }
    if (tS - this.candSince >= this.holdS) { this.shown = q; this.cand = null; this.candSince = null; return q; }
    return { ...this.shown, pending: { status: q.status, sinceS: this.candSince } };
  }
}
