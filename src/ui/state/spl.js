// E-80 / D-052 display of sound level (ux-spec §10.2.1, §12.2): what the SPL block shows for the engine's 'slm' event.
// The calibration state is part of the number, never only colour: '≈ dB(A)' (from the cal file),
// 'dB(A)' (calibrator-checked), or dBFS only ('relative — no SPL calibration'). DISPLAY ONLY: every safety value stays dBFS.
// Pure (no DOM, no store): Node-testable.

const SLOT_SPL = { ls: 'levelDb', leq: 'leqDb', peak: 'lcpeakDb' };
/** dBFS / dB SPL of a slot; 'leq30' = the rolling LAeq,30 min (engine leqT[30]). */
const slotDbfs = (slm, slot) => (slot === 'leq30' ? slm?.leqT?.[30]?.dbfs : slm?.[slot]);
const slotSpl = (slm, slot) => (slot === 'leq30' ? slm?.spl?.leqT?.[30]?.db : slm?.spl?.[SLOT_SPL[slot]]);

/**
 * @param {object|null} slm  the live slm object (services/live.js): { ls, leq, peak, splStatus, spl, splWarnings }
 * @param {'ls'|'leq'|'peak'} slot
 * @param {{ weighting?: 'A'|'C'|'Z', verified?: object|null }} o  verified = micCal.splVerified (method, sigma/kDb, createdAt)
 * @returns {{ value: number|null, unit: string, approx: boolean, spl: boolean, dbfs: number|null, dbfsUnit: string,
 *             badge: { text: string, tip: string, state: 'provisional'|'verified'|'none' } }}
 */
export function splReading(slm, slot, { weighting = 'A', verified = null, gainDb = null } = {}) {
  const w = slot === 'peak' ? 'C' : weighting;   // the peak is always C-weighted (LCpeak)
  const dbfs = Number.isFinite(slotDbfs(slm, slot)) ? slotDbfs(slm, slot) : null;
  const status = slm ? slm.splStatus ?? null : null;
  const v = slotSpl(slm, slot) ?? null;
  const wl = w === 'Zwide' ? 'Z wide' : w;   // ux-spec v1.172: the Z variant in the unit
  const dbfsUnit = `dBFS(${wl})`;
  if (!status || !Number.isFinite(v)) {
    return { value: dbfs, unit: dbfsUnit, approx: false, spl: false, dbfs, dbfsUnit, badge: splBadge(null) };
  }
  const approx = status !== 'verified';
  return { value: v, unit: `${approx ? '≈ ' : ''}dB(${wl})`, approx, spl: true, dbfs, dbfsUnit, badge: splBadge(status, verified, { gainDb }) };
}

/** The calibration badge (ux-spec §10.2.1). `verified` = micCal.splVerified when the engine reports 'verified'. */
export function splBadge(status, verified = null, { gainDb = null } = {}) {
  if (status === 'verified') {
    const date = verified && verified.createdAt ? ` · ${String(verified.createdAt).slice(0, 10)}` : '';
    const how = `calibrator, ${(verified && verified.note) || '94 dB @ 1 kHz'}`;   // ux-spec v1.159: the calibrator is the only check (honouredCal)
    return { text: `dB SPL (${how})${date}`, tip: 'term.db-spl', state: 'verified' };
  }
  if (status === 'provisional') return { text: '≈ dB SPL (from the cal file)', tip: 'term.spl-estimate', state: 'provisional' };
  // ux-spec v1.154/v1.155 (E-80 v1.121): the cal file states a gain other than 18 dB → an estimate, display only
  if (status === 'provisional-gain') return { text: Number.isFinite(gainDb) ? `≈ dB SPL (estimated: the cal file was made at ${Math.round(gainDb)} dB mic gain, not the standard 18 dB)` : '≈ dB SPL (estimated: the cal file states a mic gain other than the standard 18 dB)', tip: 'term.spl-estimate', state: 'provisional',
    value: "The file states a mic gain other than the standard 18 dB. How that affects its sensitivity isn't documented, so this dB SPL is an estimate and is shown only: loudness targets and hearing limits measure relative to the room until it's checked with a calibrator." };
  return { text: 'relative — no SPL calibration', tip: 'term.db-rel', state: 'none' };
}

/** SPL warnings the dock shows as cal notes instead (ux-spec v1.158): never as a ! line. */
export const SPL_WARNINGS_AS_NOTES = Object.freeze(['mic-gain-unknown']);

/** The tooltip key of an SPL warning line (ux-spec v1.154: the gain mismatch explains the mic gain). */
export const splWarningTip = (code) => (code === 'mic-gain-mismatch' ? 'term.mic-gain' : 'term.spl-estimate');

/** Display lines for the engine's SPL warnings (SPL_WARNING_TEXTS from the engine; unknown codes as they are). */
export function splWarningLines(codes = [], texts = {}, { micGainDb = null, calGainDb = null } = {}) {
  return (codes || []).map((c) => {
    // ux-spec v1.154: the gain mismatch in the UI's own words (with the numbers), not the engine's fragment
    if (c === 'mic-gain-mismatch' && Number.isFinite(micGainDb) && Number.isFinite(calGainDb)) {
      const m = Math.round(micGainDb), k = Math.round(calGainDb);
      return `Your mic is set to ${m} dB gain, but its calibration file was made at ${k} dB, so the dB SPL is off by about ${Math.abs(m - k)} dB. Set the mic's gain to ${k} dB, or load the file made for ${m} dB.`;
    }
    const t = texts[c];
    return t ? `${t.charAt(0).toUpperCase()}${t.slice(1)}.` : String(c);
  });
}

/** DIN 15905-5 preset (ux-spec §10.2.1, D-039): the two limit lines. */
export const DIN_LIMITS = Object.freeze([
  Object.freeze({ id: 'laeq30', slot: 'leq30', label: 'LAeq,30', limit: 99, unit: 'dB(A)', weighting: 'A' }),
  Object.freeze({ id: 'lcpeak', slot: 'peak', label: 'LCpeak', limit: 135, unit: 'dB(C)', weighting: 'C' }),
]);
export const DIN_WARN_DB = 3;

/**
 * The DIN limit lines for the live slm. Limits compare in dB SPL only once SPL is calibrator-checked; before that each
 * line reads "limits need a calibrated SPL" with no margin. Within 3 dB → warn, above → error, always with text, never colour only.
 * → [{ id, label, limit, unit, state: 'ok'|'warn'|'error'|'needs-spl'|'none', text, partial }]
 */
export function dinLimitLines(slm) {
  return DIN_LIMITS.map((l) => {
    const base = { id: l.id, label: l.label, limit: l.limit, unit: l.unit, partial: l.slot === 'leq30' ? !!slm?.spl?.leqT?.[30]?.partial || !!slm?.leqT?.[30]?.partial : false };
    const lim = `≤ ${l.limit} ${l.unit} ${l.label}`;
    if (!slm || slm.splStatus !== 'verified') return { ...base, state: 'needs-spl', text: `${lim} · limits need a calibrated SPL` };
    const v = slotSpl(slm, l.slot);
    if (!Number.isFinite(v)) return { ...base, state: 'none', text: `${lim} · —` };
    const d = v - l.limit;
    const r = (x) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}`;
    if (d > 0) return { ...base, state: 'error', margin: d, text: `${lim} · ${l.label} ${r(d)} dB above limit` };
    return { ...base, state: d > -DIN_WARN_DB ? 'warn' : 'ok', margin: d, text: `${lim} · ${l.label} ${r(d)} dB to limit` };
  });
}

/** BUG-098 (ux-spec v1.139): the Safety & level gauge's main figure. rmsDbfs = the raw (Z) mic level; sp = the engine's
 * splCalibration() for this mic input. → { prefix, value, unit } or null (no cal / no sensitivity: dBFS only). */
export function gaugeSpl(rmsDbfs, sp, { meterZWide = false } = {}) {
  if (!sp || !Number.isFinite(sp.offsetDb) || !Number.isFinite(rmsDbfs) || rmsDbfs <= -120) return null;
  const verified = sp.status === 'verified';
  // ux-spec v1.211: while the sound level meter is on Z wide, this IEC Z figure says so (it stays IEC)
  return { prefix: verified ? '' : '≈ ', value: rmsDbfs + sp.offsetDb, unit: meterZWide ? 'dB SPL (Z, IEC)' : 'dB SPL (Z)' };
}
/** ux-spec v1.211: the sound level meter is on Z wide (Z chosen, the wide variant chosen and offered by the engine). */
export const meterOnZWide = (spl, zWideOffered) => !!zWideOffered && !!spl && spl.weighting === 'Z' && spl.zBand === 'wide';
export const GAUGE_SPL_TIP = "≈ dB SPL from your cal file's sensitivity, not yet checked; the limits use the dBFS input level.";

/**
 * ux-spec v1.152/v1.153 (E-80 v1.116/v1.117): plain notes at the SPL value about the cal file (no warning colour, no
 * block). micCal = the session's cal; sp = the engine's splCalibration() for this input (or null).
 * → [{ code, text, tip, value? }]
 */
export const CAL_NOTE_TEXT = Object.freeze({
  'gain-assumed-18': "ⓘ Your calibration file doesn't state the mic's gain, so einmessen assumes the standard 18 dB, as REW does. If your mic runs at another gain, the dB SPL is off by the difference.",
  'no-sensitivity': 'ⓘ This calibration file has no sensitivity value, so it corrects the frequency response only; levels are shown relative to the room.',
});
export function calNotes(micCal, sp) {
  if (!micCal) return [];
  const out = [];
  if (sp && Array.isArray(sp.infos) && sp.infos.includes('gain-assumed-18')) {
    out.push({ code: 'gain-assumed-18', text: CAL_NOTE_TEXT['gain-assumed-18'], tip: 'term.mic-gain', value: 'Gain from: assumed (18 dB); the cal file has no AGain line' });
  }
  // ux-spec v1.158: the cal file states its gain, the device name has none → an info, never next to gain-assumed-18
  const assumed = out.some((n) => n.code === 'gain-assumed-18');
  if (!assumed && sp && Array.isArray(sp.warnings) && sp.warnings.includes('mic-gain-unknown') && Number.isFinite(sp.gainDb)) {
    const g = Math.round(sp.gainDb);
    out.push({ code: 'mic-gain-unknown', text: `ⓘ Your mic doesn't report its gain setting, so einmessen can't check it against the ${g} dB the calibration file was made at. Make sure the mic is set to ${g} dB; the dB SPL stays an estimate until it's checked.`, tip: 'term.mic-gain' });
  }
  if (!Number.isFinite(micCal.sensFactorDb)) out.push({ code: 'no-sensitivity', text: CAL_NOTE_TEXT['no-sensitivity'], tip: 'term.sensitivity' });
  return out;
}
