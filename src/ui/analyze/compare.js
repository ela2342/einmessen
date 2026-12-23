// Compare takes (U6, ux-spec §10.3.1/§10.3.2, design-spec F-115): the new take of a position against an older one,
// level-aligned on the median 500 Hz–2 kHz of the timing-reference driver, with the AE's per-band redesign rules and a
// one-line verdict. Uses ONLY the engine's display helpers for the DSP (display.irToTf). Pure; Node-testable.
// The mic cal cancels in every difference (both takes are shown with the same cal), so none is applied here.

export const F115 = Object.freeze({
  alignBandsHz: [500, 630, 800, 1000, 1250, 1600, 2000],   // 1/3 oct, 500 Hz–2 kHz (as take-level-diff)
  splitHz: 300,          // below: 1/6-oct bands, the 2-adjacent rule; from here to topHz: 1/3-oct bands, any one
  topHz: 10000,
  lowDb: 3,              // > 3 dB in ≥ 2 adjacent 1/6-oct bands
  lowAdjacent: 2,
  highDb: 1.5,           // > 1.5 dB in any 1/3-oct band
  arrivalMs: 0.25,       // relative arrival sub vs timing-reference main changed by more than this
  levelShiftDb: 1,       // |alignment offset| above this = a level shift (take-level-diff): check the chain gain
});

const takeNo = (m) => (Number.isInteger(m?.take) && m.take >= 1 ? m.take : 1);
const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return !n ? NaN : n % 2 ? s[(n - 1) / 2] : 0.5 * (s[n / 2 - 1] + s[n / 2]); };

/** Takes of a position that can be compared (status ok, design takes only), oldest first. */
export function comparableTakes(measurements, positionId) {
  return Object.values(measurements || {}).filter((m) => m && m.kind !== 'verify' && m.positionId === positionId && m.status === 'ok')
    .sort((a, b) => takeNo(a) - takeNo(b) || String(a.createdAt).localeCompare(String(b.createdAt)));
}

/** The take to compare the active one with: the newest comparable take older than it (else the newest other one), or null. */
export function previousTakeId(measurements, positionId, activeId) {
  const list = comparableTakes(measurements, positionId);
  const act = list.find((m) => m.id === activeId);
  const others = list.filter((m) => m.id !== activeId);
  if (!act || !others.length) return null;
  const older = others.filter((m) => takeNo(m) < takeNo(act));
  return (older.length ? older[older.length - 1] : others[others.length - 1]).id;
}

/** Band centres: fraction-of-octave series around 1 kHz with centre in [lo, hi). */
export function bandCentres(widthOct, lo, hi) {
  const out = [];
  const k0 = Math.ceil(Math.log2(lo / 1000) / widthOct - 1e-9), k1 = Math.floor(Math.log2(hi / 1000) / widthOct + 1e-9);
  for (let k = k0; k <= k1; k++) { const f = 1000 * Math.pow(2, k * widthOct); if (f >= lo - 1e-6 && f < hi - 1e-6) out.push(f); }
  return out;
}

/** Mean |H|² in dB over [fc·2^(−w/2), fc·2^(w/2)] of a spectrum { re, im, df } (nearest bin when the band holds none). */
export function bandDb(tf, fc, widthOct) {
  const lo = fc * Math.pow(2, -widthOct / 2), hi = fc * Math.pow(2, widthOct / 2);
  const k0 = Math.ceil(lo / tf.df), k1 = Math.min(tf.re.length - 1, Math.floor(hi / tf.df));
  let p = 0, n = 0;
  for (let k = k0; k <= k1; k++) { p += tf.re[k] * tf.re[k] + tf.im[k] * tf.im[k]; n++; }
  if (!n) { const k = Math.min(tf.re.length - 1, Math.round(fc / tf.df)); p = tf.re[k] * tf.re[k] + tf.im[k] * tf.im[k]; n = 1; }
  return 10 * Math.log10(Math.max(p / n, 1e-300));
}

const chanKey = (c) => c.driverId || `out-${c.out}`;
function matchChannel(m, c) { return (m.channels || []).find((d) => (c.driverId && d.driverId ? d.driverId === c.driverId : d.out === c.out)) || null; }

/**
 * Compares take `next` with take `prev` (full Measurements with IRs). rangeFor(channel) → [lo, hi] Hz correction range or null
 * (then the channel's valid band is used and `rangeSource` says so). Returns
 * { offsetDb, levelShift, drivers: [{ key, role, kind, out, rangeHz, low: [{fc, dDb, over}], high: [...], lowFired, highFired }],
 *   arrivals: [{ key, role, refKey, prevMs, newMs, dMs, over }], verdict: { kind, reasons }, notes } or null if not comparable.
 * Differences dDb = next − prev − offsetDb (positive = the new take is louder in that band after the alignment).
 */
export function compareTakes(display, next, prev, { rangeFor = () => null } = {}) {
  if (!next || !prev || !next.channels?.length || !prev.channels?.length) return null;
  const notes = [];
  const tfs = new Map();
  const tfOf = (m, c) => { const k = `${m.id}|${c.out}|${c.driverId || ''}`; if (!tfs.has(k)) tfs.set(k, display.irToTf(c.ir, 0, 1 << Math.ceil(Math.log2(c.ir.length)), m.sampleRate || 48000)); return tfs.get(k); };
  const pairs = [];
  for (const c of next.channels) { const p = matchChannel(prev, c); if (c.ir && p?.ir) pairs.push([c, p]); }
  const unmatched = [...next.channels.filter((c) => !matchChannel(prev, c)).map((c) => ({ key: chanKey(c), role: c.role, only: 'new' })),
    ...prev.channels.filter((c) => !matchChannel(next, c)).map((c) => ({ key: chanKey(c), role: c.role, only: 'previous' }))];

  // 1. alignment offset: median over 1/3-oct 500 Hz–2 kHz of the timing-reference driver's difference (else the first main)
  const refOut = next.plan?.timingRef?.out;
  const refPair = pairs.find(([c]) => c.out === refOut) || pairs.find(([c]) => c.kind === 'main') || null;
  let offsetDb = 0;
  if (refPair) offsetDb = median(F115.alignBandsHz.map((fc) => bandDb(tfOf(next, refPair[0]), fc, 1 / 3) - bandDb(tfOf(prev, refPair[1]), fc, 1 / 3)));
  else notes.push('no-alignment-reference');
  if (!Number.isFinite(offsetDb)) offsetDb = 0;

  // 2. per driver: bands inside its correction range ∩ the valid/useful band of both takes
  const drivers = [];
  for (const [c, p] of pairs) {
    const own = rangeFor(c);
    const useful = [c.quality?.usefulBandHz, p.quality?.usefulBandHz].filter(Array.isArray);
    let lo = Math.max(own ? own[0] : 20, c.validFromHz ?? 0, p.validFromHz ?? 0, ...useful.map((u) => u[0]));
    let hi = Math.min(own ? own[1] : 20000, F115.topHz, ...useful.map((u) => u[1]));
    const d = { key: chanKey(c), role: c.role, kind: c.kind, out: c.out, rangeHz: [lo, hi], rangeSource: own ? 'design' : 'valid-band', low: [], high: [], lowFired: [], highFired: [] };
    if (hi > lo) {
      const diff = (fc, w) => bandDb(tfOf(next, c), fc, w) - bandDb(tfOf(prev, p), fc, w) - offsetDb;
      d.low = bandCentres(1 / 6, lo, Math.min(hi, F115.splitHz)).map((fc) => ({ fc, dDb: diff(fc, 1 / 6) }));
      d.high = bandCentres(1 / 3, Math.max(lo, F115.splitHz), hi).map((fc) => ({ fc, dDb: diff(fc, 1 / 3) }));
      d.low.forEach((b) => { b.over = Math.abs(b.dDb) > F115.lowDb; });
      d.high.forEach((b) => { b.over = Math.abs(b.dDb) > F115.highDb; });
      // ≥ 2 ADJACENT low bands over the limit: every band of such a run is reported
      let run = [];
      const flush = () => { if (run.length >= F115.lowAdjacent) d.lowFired.push(...run); run = []; };
      for (const b of d.low) { if (b.over) run.push(b.fc); else flush(); }
      flush();
      d.highFired = d.high.filter((b) => b.over).map((b) => b.fc);
    }
    drivers.push(d);
  }

  // 3. relative arrival sub vs the timing-reference main (tPeak, as F-83a), new vs previous
  const arrivals = [];
  if (refPair && Number.isFinite(refPair[0].tPeakS) && Number.isFinite(refPair[1].tPeakS)) {
    for (const [c, p] of pairs) {
      if (c.kind !== 'sub' || !Number.isFinite(c.tPeakS) || !Number.isFinite(p.tPeakS)) continue;
      const newMs = (c.tPeakS - refPair[0].tPeakS) * 1000, prevMs = (p.tPeakS - refPair[1].tPeakS) * 1000;
      const dMs = newMs - prevMs;
      arrivals.push({ key: chanKey(c), role: c.role, refKey: chanKey(refPair[0]), refRole: refPair[0].role, prevMs, newMs, dMs, over: Math.abs(dMs) > F115.arrivalMs });
    }
  }

  // 4. verdict
  const reasons = [];
  for (const d of drivers) {
    if (d.lowFired.length) reasons.push({ code: 'low', key: d.key, role: d.role, bandsHz: d.lowFired, maxDb: Math.max(...d.low.filter((b) => d.lowFired.includes(b.fc)).map((b) => Math.abs(b.dDb))) });
    if (d.highFired.length) reasons.push({ code: 'high', key: d.key, role: d.role, bandsHz: d.highFired, maxDb: Math.max(...d.high.filter((b) => b.over).map((b) => Math.abs(b.dDb))) });
  }
  for (const a of arrivals) if (a.over) reasons.push({ code: 'arrival', key: a.key, role: a.role, refRole: a.refRole, dMs: a.dMs });
  const levelShift = Math.abs(offsetDb) > F115.levelShiftDb;
  const anyBands = drivers.some((d) => d.low.length || d.high.length);
  const kind = unmatched.length || !pairs.length ? 'incomparable' : reasons.length ? 'redesign' : !anyBands && !arrivals.length ? 'incomparable' : levelShift ? 'level-only' : 'fits';
  return { offsetDb, levelShift, drivers, arrivals, unmatched, verdict: { kind, reasons }, notes };
}

// ------------------------------------------------------------------------------------------------ texts (ux-spec v1.58 §10.3.2)

const hzText = (f) => (f >= 1000 ? `${(Math.round(f / 100) / 10).toString()} kHz` : `${Math.round(f)} Hz`);
const sgn = (v, d = 1) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(d)}`;
const nameOf = (name, k, role) => (name ? name(k, role) : role || k);

/** One reason clause (§10.3.2): signed difference at the band of the largest |Δ| (bass: the span of the run). */
export function reasonText(r, cmp, name) {
  if (r.code === 'arrival') return `sub timing changed by ${sgn(r.dMs, 2)} ms (limit 0.25 ms)`;
  const d = cmp.drivers.find((x) => x.key === r.key);
  const bands = (r.code === 'low' ? d.low : d.high).filter((b) => r.bandsHz.includes(b.fc));
  const worst = bands.reduce((m, b) => (Math.abs(b.dDb) > Math.abs(m.dDb) ? b : m), bands[0]);
  if (r.code === 'low') return `${nameOf(name, r.key, r.role)} ${sgn(worst.dDb)} dB at ${Math.round(r.bandsHz[0])}–${Math.round(r.bandsHz[r.bandsHz.length - 1])} Hz (bass limit 3 dB over two neighbouring bands)`;
  return `${nameOf(name, r.key, r.role)} ${sgn(worst.dDb)} dB at ${hzText(worst.fc)} (limit 1.5 dB above 300 Hz)`;
}

export const UNVERIFIED_NOTE = 'One take is unverified: differences above 1 kHz may come from a hidden clock slip rather than a real change.';
export const CANT_JUDGE_ACTION = 'Compare with another take, or measure again.';

/**
 * The one-line verdict (§10.3.2): { kind, glyph, text, note? }. opts: { pos, name(key, role), invalid: { takeNo, why } | null,
 * unverified: boolean }.
 */
export function verdictText(cmp, { pos = '', name = null, invalid = null, unverified = false } = {}) {
  if (invalid) return { kind: 'incomparable', glyph: '?', text: `Can't judge: take ${invalid.takeNo} is invalid (${invalid.why}).`, action: CANT_JUDGE_ACTION };
  if (!cmp || cmp.unmatched?.length || cmp.verdict.kind === 'incomparable') {
    const what = (cmp?.unmatched || []).map((u) => `${nameOf(name, u.key, u.role)} only in the ${u.only} take`).join(', ');
    return { kind: 'incomparable', glyph: '?', text: `Can't judge: the two takes don't measure the same speakers${what ? ` (${what})` : ''}.`, action: CANT_JUDGE_ACTION };
  }
  const v = cmp.verdict;
  if (v.kind === 'redesign') {
    const note = unverified && v.reasons.some((r) => r.code === 'high') ? UNVERIFIED_NOTE : null;
    return { kind: 'redesign', glyph: '↻', text: `Redesign recommended: ${v.reasons.map((r) => reasonText(r, cmp, name)).join('; ')}. Something in the room or setup changed. Re-measure the other positions too, then let the design recompute.`, note };
  }
  if (v.kind === 'level-only') return { kind: 'level-only', glyph: '!', text: `Level shift only (${sgn(cmp.offsetDb)} dB): a gain in the chain changed. Check faders and amplifiers; this alone is no reason to redesign.` };
  return { kind: 'fits', glyph: '✓', text: `Still fits: no difference beyond the limits at ${pos}. The filters very likely still fit (other seats aren't re-checked).` };
}

/** Timing line (§10.3.2): `Sub vs mains arrival: {a} ms → {b} ms (change {d} ms, limit 0.25 ms)`; one per sub. */
export function arrivalText(a, name = null, multi = false) {
  return `${multi ? nameOf(name, a.key, a.role) : 'Sub'} vs mains arrival: ${sgn(a.prevMs, 2)} ms → ${sgn(a.newMs, 2)} ms (change ${sgn(a.dMs, 2)} ms, limit 0.25 ms)`;
}

/** Alignment note (§10.3.2). */
export const alignText = (cmp) => `Previous take shifted ${sgn(cmp.offsetDb)} dB so both have the same median level 500 Hz–2 kHz.`;
