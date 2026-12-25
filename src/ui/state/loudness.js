// D-063 / ux-spec v1.103 §10.2.1a: measurement loudness (target dB SPL at the mic) and the venue profile, display + the
// value handed to runLevelLadder({ targetSplDb }). Pure. The engine enforces every limit (E-80 one rule, hearing max,
// electrical cap); this module only decides what the control shows and which target it passes.

export const LOUDNESS_DEFAULT_SPL = 75;
export const VENUES = Object.freeze({
  room: { name: 'Room', text: "Room: living room, studio, small club. Aims up to 85 dB SPL at the mic (81 while the calibration isn't checked) and never goes above it.", maxDb: 85 },   // ux-spec v1.114
  hall: { name: 'Hall', text: 'Hall: hall, big club. Up to 95, stops at 105.', maxDb: 95 },
  large: { name: 'Large venue', text: 'Large venue: arena, open air. Up to 100, stops at 110.', maxDb: 100 },
});
export const UNCHECKED_MARGIN_DB = 4;
export const LOUDNESS_TEXT = Object.freeze({
  label: 'Measurement loudness', unit: 'dB SPL at the mic',
  below: 'einmessen raises the level slowly until the speaker reaches this at the mic, or until a safety limit stops it.',
  relative: 'Measurement loudness: 30 dB above the room noise',
  relativeHint: 'Measuring relative to the room. For real loudness numbers, add a calibration file with a sensitivity value, or calibrate this mic against a calibrated one.',
  chipUnchecked: '≈ from your cal file',
  venueTip: 'With an unchecked calibration, einmessen keeps a safety margin: it aims and stops 4 dB lower.',
  louderUnavailable: (reason) => `Louder venues aren't available yet: ${reason}.`,
});

/**
 * { mode: 'spl' | 'relative', targetDb, maxDb, chip } from the session's cal and the last mic check. A plausible cal =
 * a cal file with a sensitivity value whose mic check didn't flag the mic as reading too low (E-93).
 */
export function loudnessState({ micCal = null, micCheck = null, setup = {}, venue = 'room' } = {}) {
  const hasSens = !!micCal && Number.isFinite(micCal.sensFactorDb);
  const flagged = !!micCheck && micCheck.plausible === false;
  if (!hasSens || flagged) return { mode: 'relative', targetDb: null, maxDb: null, chip: null };
  const checked = !!micCal.splVerified && micCal.splVerified.method === 'calibrator';   // ux-spec v1.159: an old REW record isn't a check
  const maxDb = (VENUES[venue] || VENUES.room).maxDb - (checked ? 0 : UNCHECKED_MARGIN_DB);
  const want = Number.isFinite(setup.loudnessTargetSplDb) ? setup.loudnessTargetSplDb : LOUDNESS_DEFAULT_SPL;
  const chip = checked ? 'checked with a calibrator' : LOUDNESS_TEXT.chipUnchecked;
  return { mode: 'spl', targetDb: Math.min(want, maxDb), maxDb, chip };
}

/** A user entry → the stored target (rounded to 1 dB, clamped to the current maximum); null for an empty/invalid entry. */
export function parseLoudness(text, maxDb) {
  const v = Number(String(text).replace(',', '.').trim());
  if (!String(text).trim() || !Number.isFinite(v) || v <= 0) return null;
  return Math.min(Math.round(v), Number.isFinite(maxDb) ? maxDb : v);
}

/** v1 (§10.2.1a availability): Hall and Large are disabled with the first missing condition. */
export function louderVenueReason({ micCal = null } = {}) {
  if (!micCal || !Number.isFinite(micCal.sensFactorDb)) return 'your mic has no calibration file for its current gain';
  return "einmessen can't yet tell how loud your weakest speaker may play at the mic";
}

/** The ladder start label's target part (§10.2.1a): "to ≈ 75 dB SPL (or the safe limit)". */
export const ladderTargetLabel = (st) => (st && st.mode === 'spl' ? `to ≈ ${st.targetDb} dB SPL (or the safe limit)` : null);
