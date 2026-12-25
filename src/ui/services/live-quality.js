// US-024 / ux-spec v1.137 §12.8: the live quality indicator line (glyph + words, never colour only) from the engine's
// quality object (src/engine/live/quality.js, AE E-96). Pure, display only.

/** Hz whole below 1 kHz; kHz from 1 kHz with at most one decimal ("2.5 kHz", "4 kHz", "12.5 kHz"). */
export const fmtHz = (f) => (f >= 1000 ? `${String(Math.round(f / 100) / 10)} kHz` : `${Math.round(f)} Hz`);
/** dB with one decimal and a sign, real minus (U+2212). */
export const signedDb = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} dB`;
const around = (w) => (w && Number.isFinite(w.deltaDb) && Number.isFinite(w.fHz) ? `${signedDb(w.deltaDb)} around ${fmtHz(w.fHz)}` : null);

export const QUALITY_REASON_TEXT = Object.freeze({
  collecting: () => 'collecting: not enough music analysed yet',
  'music-too-quiet': () => 'the music is too quiet',
  'music-thin-below': (r) => `the music has too little bass below ${fmtHz(r.fHz)} to judge that range: that's the music, not your system`,
  'music-thin-above': (r) => `the music has too little treble above ${fmtHz(r.fHz)} to judge that range: that's the music, not your system`,
  'room-louder': () => 'the room is louder than the PA at the mic',
  'low-coherence-loud': () => "the music and the mic don't match well, even though it's loud: something between the programme tap and the PA changes the sound over time (a limiter, effects, a DJ's EQ)",
  'no-correlation': () => 'no match: the programme input may not be what the PA is playing',
  're-syncing': () => 're-syncing to the programme',
});
export const QUALITY_TEXT = Object.freeze({
  noCompare: "… Can't judge yet: there's nothing to compare with. Make a design in Design, or choose Compare with: Target.",
  noProgramme: 'To compare what goes out with what the mic hears, einmessen needs a copy of the signal going to your PA as an input.',
  chooseProgramme: 'Choose programme input',
});

// v1.138: with a status shown, the thin-music bands are only left out → a second line each (largest first) + value line
const THIN_NOTE = Object.freeze({
  'music-thin-above': (r) => `Not judged above ${fmtHz(r.fHz)}: the music has too little treble there. That's the music, not your system.`,
  'music-thin-below': (r) => `Not judged below ${fmtHz(r.fHz)}: the music has too little bass there. That's the music, not your system.`,
});
function thinNotes(q) {
  const [a, b] = q.judgedHz || [];
  return (q.reasons || []).filter((r) => THIN_NOTE[r.code] && Number.isFinite(r.fHz)).sort((x, y) => (y.bands ?? 0) - (x.bands ?? 0))
    .map((r) => ({ code: r.code, text: THIN_NOTE[r.code](r),
      value: `Judged ${fmtHz(a)} to ${fmtHz(b)}; ${r.code === 'music-thin-above' ? 'above' : 'below'} ${fmtHz(r.fHz)} the programme is more than 50 dB below its loudest band.` }));
}

/**
 * → { state, text, notes: [{ code, text, value }], action? } for quality = { status, worst, judgedHz, reasons }; compareWith 'design' | 'target'.
 * state 'no-programme' carries action 'choose-programme' (the indicator is replaced by the hint + button).
 */
export function qualityLine(q, { compareWith = 'design' } = {}) {
  if (!q) return null;
  const what = compareWith === 'target' ? 'target' : 'design';
  const w = around(q.worst);
  if (q.status === 'good') {
    const [a, b] = q.judgedHz || [];
    return { state: 'good', text: `● Good: within ±3 dB of the ${what} from ${fmtHz(a)} to ${fmtHz(b)}${w ? ` · worst ${w}` : ''}`, notes: thinNotes(q) };
  }
  if (q.status === 'off') return { state: 'off', text: `◐ Off from the ${what}: ${w ?? '—'}`, notes: thinNotes(q) };
  if (q.status === 'far-off') return { state: 'far-off', text: `○ Far off from the ${what}: ${w ?? '—'}. Check the system.`, notes: thinNotes(q) };
  const codes = (q.reasons || []).map((x) => x.code);
  if (codes.includes('no-programme')) return { state: 'no-programme', text: QUALITY_TEXT.noProgramme, action: 'choose-programme', notes: [] };
  if (codes.includes('no-compare')) return { state: 'no-compare', text: QUALITY_TEXT.noCompare, notes: [] };
  const r = [...(q.reasons || [])].sort((x, y) => (y.bands ?? 0) - (x.bands ?? 0)).find((x) => QUALITY_REASON_TEXT[x.code]);
  return { state: q.status === 'collecting' ? 'collecting' : 'cant-judge', code: r ? r.code : null,
    text: `… Can't judge right now: ${r ? QUALITY_REASON_TEXT[r.code](r) : QUALITY_REASON_TEXT.collecting()}`, notes: [] };
}
