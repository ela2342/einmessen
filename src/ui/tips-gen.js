// Generated tooltips for dynamic labels (ux-spec §3.8, D-054). A label that changes with settings (SPL figure, level unit,
// smoothing fraction, crossover chip) carries data-tip="gen:<family>|<label as shown>"; the tooltip is built from its parts.
// Title = the label exactly as shown; short = the label + ":" + the word-by-word expansion; why = how to read it; the learn
// text and "? Explain" come from the family's base glossary key. Pure (no DOM, no store): Node-testable.

import { TIPS } from './tips.js';

const W = {
  A: { word: 'A-weighted', why: 'A-weighting follows hearing at moderate levels (less bass).' },
  C: { word: 'C-weighted', why: 'C-weighting is nearly flat and keeps the bass.' },
  Z: { word: 'Z-weighted (unweighted)', why: 'Z means no weighting: every frequency counts the same.' },
  // ux-spec v1.172 (AE E-61d): the Z variant "wide, like REW"
  Zw: { word: 'Z-weighted, wide (unweighted from about 2 Hz, like REW)', why: 'Z wide means no weighting from about 2 Hz up, like REW; IEC Z starts at 10 Hz, so in rooms with strong infrasound Z wide reads higher.' },
};
const TIME = { F: 'Fast (125 ms) time weighting', S: 'Slow (1 s) time weighting' };

/** Builds a generated key for a label of a family ('slm' | 'unit' | 'oct' | 'xo'). */
export const genTip = (family, label) => `gen:${family}|${label}`;

/** SPL figure (`LAS`, `LAeq,10 s`, `LCpeak`, `LAeq since reset`) → { title, short, why, base } or null. */
export function slmFigureTip(label) {
  const m = /^L([ACZ]w?)(?:([FS])|eq(?:,\s*(.+?))?|(peak))(\s+since reset)?$/.exec(String(label).trim());
  if (!m) return null;
  const [, w, time, T, peak, reset] = m;
  const parts = ['sound Level', W[w].word];
  let why;
  if (time) { parts.push(TIME[time]); why = time === 'F' ? 'Follows quick changes; Slow (1 s) is calmer to read.' : 'Calmer to read than Fast (125 ms); good for watching a level.'; }
  else if (peak) { parts.push('highest instantaneous peak (no time weighting)'); why = 'Short peaks the averages hide; hearing-safety rules limit them (e.g. 135 dB(C) peak, DIN 15905-5).'; }
  else {
    parts.push(`equivalent continuous (energy average)${T ? ` over the last ${T}` : ''}${reset ? ' since the last reset' : ''}`);
    why = 'The average that venue and hearing-safety limits are written in (e.g. 99 dB(A) over 30 min, DIN 15905-5).';
  }
  return { title: label, short: `${label}: ${parts.join(', ')}.`, why: `${why} ${W[w].why}`, base: 'term.slm-figure' };
}

/** Level unit (`dBFS(A)`, `dB(A)`, `≈ dB(C)`, `dBFS RMS`, `dB SPL`, `≈ dB SPL`) → tip or null. */
export function levelUnitTip(label) {
  const m = /^(≈\s*)?(dBFS|dB)(?:\s*\(([ACZ])( wide)?\))?(\s+RMS)?(\s+SPL)?(\s+RMS)?$/.exec(String(label).trim());
  if (!m) return null;
  const [, approx, unit, w, wide, rms1, spl, rms2] = m;
  const parts = [unit === 'dBFS' ? 'decibels relative to digital Full Scale (0 = the maximum, values are negative)' : 'decibels of sound pressure, relative to 20 µPa'];
  if (w) parts.push(wide ? W.Zw.word : W[w].word);   // UX review: the same words as the figure tip
  if (rms1 || rms2) parts.push('RMS = root-mean-square (the average power)');
  if (approx) parts.push('≈ = estimated from the mic calibration file');
  const why = unit === 'dBFS'
    ? 'Closer to 0 is louder. A digital level: it says how loud in the room only with a calibration.'
    : 'Sound pressure in the room: about 30–40 in a quiet room, 85 loud music, 100+ in a club.';
  return { title: label, short: `${label}: ${parts.join(', ')}.`, why: w ? `${why} ${W[w].why}` : why, base: 'term.level-unit' };
}

/** Smoothing / band label (`1/3 oct`, `1/6`, `48`, `Var`, `None`) → tip or null. */
export function octFractionTip(label) {
  const s = String(label).trim();
  if (/^var$/i.test(s)) {
    return { title: s, short: `${s}: variable smoothing, 1/24 octave in the bass widening to 1/3 octave above 2 kHz.`, why: 'Fine where room modes are real and fixable, broad where only the tonal balance is audible.', base: 'term.oct-fraction' };
  }
  if (/^(none|—)$/i.test(s)) return { title: s, short: `${s}: no smoothing, every frequency point as measured.`, why: 'The rawest view: shows every ripple, also the meaningless ones.', base: 'term.oct-fraction' };
  const m = /^(?:1\/)?(\d+)(?:\s*oct)?$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  return { title: s, short: `${s}: 1/${n} octave, a band 1/${n} of an octave wide around each frequency.`, why: 'Wider bands (smaller n) give a smoother curve and hide narrow details.', base: 'term.oct-fraction' };
}

/** Crossover chip (`⇄ 200 Hz LR4 zero`, `⛨ HP 22 Hz LR8 min`) → tip or null. */
export function crossoverChipTip(label) {
  const m = /^(⇄|⛨)?\s*(?:(HP|LP)\s+)?([\d.,]+\s*k?Hz)\s+LR(\d+)(?:\s+(zero|min))?$/.exec(String(label).trim());
  if (!m) return null;
  const [, glyph, pass, f, order, phase] = m;
  const n = Number(order);
  const parts = [];
  if (glyph === '⇄') parts.push('shared crossover');
  if (glyph === '⛨') parts.push('protection filter');
  if (pass) parts.push(pass === 'HP' ? 'HP = high-pass (lets the highs through)' : 'LP = low-pass (lets the lows through)');
  parts.push(`at ${f}`, `LR${n} = Linkwitz-Riley ${ordinal(n)} order (${6 * n} dB per octave)`);
  if (phase === 'zero') parts.push('zero = zero-phase (linear phase, with pre-ringing)');
  if (phase === 'min') parts.push('min = minimum phase (no pre-ringing, like an analogue crossover)');
  return {
    title: label, short: `${label}: ${parts.join(', ')}.`,
    why: glyph === '⛨' ? 'A higher order cuts more steeply: less of the frequencies below reach the driver.'
      : 'A higher order means a steeper filter: the speakers overlap less around the crossover.',
    base: pass && !glyph ? 'term.hp-lp' : 'term.lr-order',
  };
}

function ordinal(n) { return `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`; }

const FAMILIES = { slm: slmFigureTip, unit: levelUnitTip, oct: octFractionTip, xo: crossoverChipTip };

/**
 * The tooltip entry for any key: a glossary/UI key from TIPS, or a generated `gen:<family>|<label>` key (learn text and
 * related keys from the family's base key). Unknown → undefined (the renderer shows the "missing" bug text).
 */
export function tipFor(key) {
  if (typeof key !== 'string') return undefined;
  if (!key.startsWith('gen:')) return TIPS[key];
  const bar = key.indexOf('|');
  const fam = FAMILIES[key.slice(4, bar)];
  const g = bar > 0 && fam ? fam(key.slice(bar + 1)) : null;
  if (!g) return undefined;
  const b = TIPS[g.base] || {};
  return { group: b.group, title: g.title, short: g.short, why: g.why, learn: b.learn, related: b.related, base: g.base };
}

/** The glossary key "? Explain" / the `?` key opens for a tooltip key (generated keys → their base key). */
export function explainKey(key) {
  const t = typeof key === 'string' && key.startsWith('gen:') ? tipFor(key) : null;
  return t ? t.base : key;
}
