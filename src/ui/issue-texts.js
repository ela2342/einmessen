// Design issue templates (ux-spec §6.2 v1.22): every einmessen_design code → plain-language text with its numbers
// (2–3 significant digits), severity and an optional action that only navigates or opens an inspector group.
// The raw string always stays available for the tooltip's value line. Pure: no DOM, no store (Node-testable).

import { freq, freqRange, num } from './format.js';

/** 2–3 significant digits: ≥ 10 → integer, ≥ 1 → one decimal, else two. */
const sig = (x) => {
  const v = Number(x);
  if (!Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  return num(v, a >= 10 ? 0 : a >= 1 ? 1 : 2);
};
const rnd = (x) => Number(Number(x).toPrecision(2));
const hz = (x) => (Number.isFinite(Number(x)) ? freq(Number(Number(x).toPrecision(3))) : '—');
const pick = (re, s, i = 1) => { const m = re.exec(s); return m ? m[i] : null; };
/** ux-spec v1.194 §5.4: the line under the design heading without a mic cal. */
export const DESIGNED_UNCALIBRATED_TEXT = "ⓘ Designed without a mic calibration file: the curves include the mic's own response (for measurement mics usually small, mostly at the highest and lowest frequencies). Load the mic's cal file in Setup to correct for it.";
/** ux-spec v1.193: the design note and the variant card's tooltip when no mic cal is loaded. */
export const UNCALIBRATED_TEXT = 'No mic calibration loaded: the curves include the mic\'s own response (for measurement mics usually small, mostly at the highest and lowest frequencies). Load the mic\'s calibration file for a more accurate result.';

/** code → { sev, text(p, ctx), action? } ; p = parsed params, ctx = { nameOf(driverId), fs } */
const T = {
  'ap-validation-failed': {
    sev: 'warning',
    parse: (s) => ({ reason: pick(/^ap-validation-failed \(([^)]*)\)/, s), err: pick(/GD error ([\d.]+) %/, s), lim: pick(/% > (\d+) %/, s),
      f1: pick(/\[\s*([\d.]+)\s*,/, s), f2: pick(/,\s*([\d.]+)\s*\]\s*Hz/, s) }),
    text: (p) => {
      const why = p.err ? `group-delay error ${Math.round(Number(p.err))} %${p.f1 && p.f2 ? ` at ${freqRange(rnd(p.f1), rnd(p.f2))}` : ''}, limit ${p.lim || 10} %`
        : p.reason === 'stimulus-hp' ? 'the valid band doesn’t reach low enough because of the stimulus limit'
          : p.reason === 'slope-at-range-limit' ? 'the slope is at its range limit' : '';
      if (p.reason === 'stimulus-hp' && !p.err) return 'LF phase correction is off for this variant: the sub\'s roll-off model couldn\'t be confirmed: the sub\'s valid band doesn\u2019t reach low enough (stimulus limit). Use a roll-off profile from another measurement, or leave it off.';
      return `LF phase correction is off for this variant: the sub's roll-off model couldn't be confirmed${why ? ` (${why})` : ''}. Use a roll-off profile from another measurement, or leave it off.`;
    },
    action: { label: 'Choose roll-off profile', kind: 'rolloff' },
    short: 'LF phase correction off',   // UX §14 P1-8: the variant card's form; the toolbar row shows the full text
  },
  // D-048 / D-047 (ux-spec §6.2 v1.33): position count and unverified takes; all navigate to Measure
  'few-positions': {
    sev: 'warning', parse: (s) => ({ n: pick(/few-positions:\s*(\d+)/, s) }),
    text: (p) => `Fewer than 3 measurement positions${p.n ? ` (${p.n})` : ''}. The correction may follow interference that only exists at those points. Measure 5–7 positions within about 50 cm of the head.`,
    short: 'few positions', action: { label: 'Go to Measure', kind: 'measure' },
  },
  'positions-recommended': {
    sev: 'info', parse: (s) => ({ n: pick(/positions-recommended:\s*(\d+)/, s) }),
    text: (p) => `5–7 positions recommended${p.n ? ` (this design has ${p.n})` : ''}.`,
    short: '5–7 positions recommended', action: { label: 'Go to Measure', kind: 'measure' },
  },
  'design-uses-unverified-take': {   // hotfix-unverified: information only; the takes are used
    sev: 'info', parse: (s) => ({ n: pick(/uses (\d+) take/, s), pos: pick(/inconclusive \(([^)]*)\)/, s) }),
    text: (p) => `This design uses ${p.n || 'an'} unverified take${p.n && p.n !== '1' ? 's' : ''}${p.pos ? ` (${p.pos})` : ''}. They are used as measured; measuring those positions again would confirm them.`,
    short: 'uses unverified takes', action: { label: 'Go to Measure', kind: 'measure' },
  },
  'no-usable-take': {   // only when every take is invalid (design.py _select)
    sev: 'error', parse: (s) => ({ status: pick(/every measurement is ([^\s(]+)/, s), pos: pick(/every measurement is [^(]*\(([^)]*)\)/, s) }),
    text: (p) => `No usable take: every take is ${p.status || 'invalid'}${p.pos ? ` (${p.pos})` : ''}. Measure again.`,
    short: 'no usable take', action: { label: 'Go to Measure', kind: 'measure' },
  },
  'rolloff-self-with-cluster': {
    sev: 'warning',
    text: () => 'The roll-off model comes from the bass-weighted head-cluster average. A profile from a broad, clean measurement is usually more reliable.',
    action: { label: 'Choose roll-off profile', kind: 'rolloff' },
  },
  'alignment-at-range-limit': {
    sev: 'warning',
    parse: (s) => ({ d: pick(/^alignment-at-range-limit: (\S+) delay/, s), n: pick(/delay (-?\d+) samples/, s) }),
    text: (p, c) => `${c.nameOf(p.d)}'s best delay (${p.n !== null && c.fs ? `${sig((Number(p.n) / c.fs) * 1000, 3)} ms` : '—'}) is at the edge of the scan range, so the real optimum may lie outside. Check the routing and speaker placement (in Live: the latency budget limits it).`,
  },
  'alignment-band-narrow': {
    sev: 'warning',
    parse: (s) => ({ d: pick(/^alignment-band-narrow: (\S+) at/, s), fc: pick(/ at ([\d.]+) Hz:/, s), lo: pick(/over ([\d.]+)–/, s), hi: pick(/–([\d.]+) Hz only/, s) }),
    text: (p, c) => `Alignment of ${c.nameOf(p.d)} at ${hz(p.fc)} used only ${p.lo && p.hi ? freqRange(Number(p.lo), Number(p.hi)) : '—'} of valid band, so the delay is less certain. Check it with a verify measurement.`,
  },
  'alignment-low-snr': {
    sev: 'warning',
    parse: (s) => ({ d: pick(/^alignment-low-snr: (\S+) at/, s), fc: pick(/ at ([\d.]+) Hz:/, s), pct: pick(/over ([\d.]+) %/, s) }),
    text: (p, c) => `The alignment band of ${c.nameOf(p.d)} at ${hz(p.fc)} is noisy (SNR below 20 dB over ${p.pct ? Math.round(Number(p.pct)) : '—'} % of it), so the delay may be off. Measure with more blocks or a higher level.`,
  },
  'alignment-manual': {
    sev: 'info',
    parse: (s) => ({ d: pick(/^alignment-manual: (\S+) delay/, s), n: pick(/delay (-?\d+) samples/, s), pol: pick(/polarity ([+-]1)/, s) }),
    text: (p, c) => `Delay (${p.n !== null && c.fs ? `${sig((Number(p.n) / c.fs) * 1000, 3)} ms` : '—'}) and polarity (${p.pol === '-1' ? 'inverted' : 'normal'}) of ${c.nameOf(p.d)} are set manually (no scan).`,
  },
  // BUG-042 (architect F2): a manual-alignment key that matches no driver of the routing is ignored by the design → say so
  'alignment-manual-unmatched': {
    sev: 'warning',
    parse: (s) => ({ d: pick(/^alignment-manual-unmatched: (\S+)/, s) }),
    text: (p) => `A manual delay/polarity is stored for “${p.d ?? '—'}”, but no driver in Speakers & routing has that name or id, so the design ignores it. Remove it, or set it again on the right driver.`,
    action: { label: 'Open manual alignment', kind: 'manual-alignment' },
  },
  'alignment-band-empty': {
    sev: 'error',
    parse: (s) => ({ d: pick(/alignment-band-empty: (\S+) at/, s), fc: pick(/ at ([\d.]+) Hz:/, s) }),
    text: (p, c) => `Automatic alignment of ${c.nameOf(p.d)} at ${hz(p.fc)} isn't possible: too little valid band near the crossover. Set delay and polarity manually.`,
    action: { label: 'Set alignment manually', kind: 'manual-alignment' },
  },
  'band-clipped-stimulus-hp': {
    sev: 'warning',
    parse: (s) => ({ d: pick(/driver (\S+) /, s), f: pick(/starts at ([\d.]+) Hz/, s) }),
    text: (p, c) => `Correction for ${c.nameOf(p.d)} starts at ${hz(p.f)}: below that the measurement had no usable signal (stimulus limit).`,
  },
  'band-empty-stimulus-hp': {   // ux-spec v1.192: a warning, the export isn't blocked
    sev: 'warning',
    parse: (s) => ({ d: pick(/driver (\S+) /, s), lo: pick(/band ([\d.]+)–/, s), hi: pick(/–([\d.]+) Hz lies/, s) }),
    text: (p, c) => `No correction for ${c.nameOf(p.d)}: its band ${p.lo && p.hi ? freqRange(Number(p.lo), Number(p.hi)) : '—'} lies below the valid measured range (stimulus limit), so it plays uncorrected there (and doesn't count toward the common level if its level band is affected). Check the stimulus limit and the crossover.`,
    action: { label: (p, c) => `Open ${c.nameOf(p.d)} in Setup`, kind: 'setup-driver' },
  },
  'cut-only-trim': {
    sev: 'info',
    parse: (s) => ({ trim: pick(/channels ([+-][\d.]+) dB/, s), worst: pick(/was ([+-][\d.]+) dB/, s) }),
    text: (p) => `All filters were turned down by ${p.trim ? sig(Math.abs(Number(p.trim))) : '—'} dB so none goes above 0 dB (max gain before was ${p.worst ? num(Number(p.worst), 2, { sign: true }) : '—'} dB).`,
  },
  'cut-only-trim-large': {
    sev: 'warning',
    text: (p, c) => `The cut-only trim is unusually large (${c.trimDb !== undefined ? sig(Math.abs(c.trimDb)) : '—'} dB). Usually the latency (pre-delay) is too short for the phase correction: increase it, or turn the phase correction off.`,
    action: { label: 'Open Filter settings', kind: 'filter-settings' },
  },
  'cut-only-trim-excessive': {   // ux-spec v1.193: a warning; the export is fine (every filter is still cut-only)
    sev: 'warning', parse: (s) => ({ trim: pick(/cut-only-trim-excessive:\D*?([\d.]+)\s*dB/, s) }),
    text: (p, c) => { const t = p.trim !== null && p.trim !== undefined ? num(Math.abs(Number(p.trim)), 1) : Number.isFinite(c.trimDb) ? num(Math.abs(c.trimDb), 1) : '—'; return `The filters needed ${t} dB of trim to stay cut-only, more than 3 dB, which is unusual. Everything plays ${t} dB quieter as a result. The export is fine, because every filter is still cut-only; a longer latency (pre-delay) or turning the phase correction off usually makes the trim smaller.`; },
  },
  'alignment-skipped': {   // ux-spec v1.192 (replaces alignment-band-empty once design.py emits it)
    sev: 'warning',
    parse: (s) => ({ d: pick(/alignment-skipped: (\S+) at/, s), fc: pick(/ at ([\d.]+) Hz/, s), reason: pick(/ Hz:\s*([^;.]+)/, s) }),
    text: (p, c) => `${c.nameOf(p.d)} at ${hz(p.fc)} isn't aligned automatically (${p.reason || 'too little valid band near the crossover'}), so it plays with no extra delay and normal polarity. Set delay and polarity manually if you want them.`,
    action: { label: 'Set alignment manually', kind: 'manual-alignment' },
  },
  'invalid-take-used': {   // ux-spec v1.192: an old-rule invalid take is used (those checks are notes now)
    sev: 'warning', parse: (s) => ({ pos: pick(/invalid-take-used:\s*([^(:;]+?)\s*[(:]/, s), codes: pick(/\(([^)]*)\)/, s) }),
    text: (p) => `${p.pos || 'A position'}: a take marked invalid by an older einmessen rule${p.codes ? ` (${p.codes})` : ''} is used, because those checks are notes now. Look at its curves in Analyze.`,
    action: { label: 'Open Analyze', kind: 'analyze' },
  },
  'invalid-takes-excluded': {   // ux-spec v1.192: takes without any recorded curves are skipped
    sev: 'info', parse: (s) => ({ n: pick(/invalid-takes-excluded:\s*(\d+)/, s), pos: pick(/left out \(([^)]*)\)/, s) || pick(/skipped \(([^)]*)\)/, s) }),
    text: (p) => `${p.pos || 'Some positions'}: ${p.n === '1' ? 'a take' : 'takes'} without any recorded curves ${p.n === '1' ? 'is' : 'are'} skipped; there's nothing in them to use.`,
    action: { label: 'Go to Measure', kind: 'measure' },
  },
  uncalibrated: {   // ux-spec v1.193/v1.199 (#30: no confirmation); reason tags per design.py (design-notes 7007648)
    sev: 'warning',
    parse: (s) => ({ why: pick(/uncalibrated:\s*(cal-not-loaded|cal-mismatch):/, s), id: pick(/uncalibrated:\s*cal-(?:not-loaded|mismatch):\s*([^:\s]+)\s*:/, s), id2: pick(/this design asks for ([^)\s]+)\)/, s) }),
    text: (p, c) => {
      const nm = (id) => (id && c.calName ? c.calName(id) : null) || id || 'the calibration';
      const mid = "the curves include the mic's own response (for measurement mics usually small, mostly at the highest and lowest frequencies). Load the right mic's calibration file in Setup.";
      if (p.why === 'cal-not-loaded') return `The calibration file ${nm(p.id)} that these measurements used isn't loaded, so the design runs without it: ${mid}`;
      if (p.why === 'cal-mismatch') return `The loaded calibration ${nm(p.id)} belongs to another mic than these measurements (they used ${nm(p.id2)}), so the design runs without it: ${mid}`;
      return UNCALIBRATED_TEXT;
    },
    action: { label: 'Load calibration', kind: 'load-cal' },
  },
  'level-unmatched': {   // ux-spec v1.198; design.py: "level-unmatched: c<k> (<driver ids>): …" (design-notes 6fe9708)
    sev: 'warning', parse: (s) => ({ drivers: (pick(/level-unmatched:\s*\S+\s*\(([^)]*)\)/, s) || '').split(',').map((x) => x.trim()).filter(Boolean) }),
    text: (p, c) => `${(p.drivers.length && c.speakerName && c.speakerName(p.drivers)) || (p.drivers.length ? [...new Set(p.drivers.map((d) => c.nameOf(d)))].join(' + ') : 'A speaker')}: none of its drivers could be heard in its level band (all of them lie below their protection high-pass), so its level is set from the quietest of the other speakers (or left at 0 dB if there are none), not from its own measurement. Check the protection high-pass and the crossover in Speakers & routing.`,
    action: { label: 'Open Setup → Speakers', kind: 'setup-speakers' },
  },
  'chain-gain-changed-since-take': {   // #27 (ux-spec v1.194): built by the UI from takeState notes ("<code>: <pos>: <text>")
    sev: 'info', parse: (s) => ({ pos: pick(/chain-gain-changed-since-take:\s*([^:]+):/, s), t: pick(/chain-gain-changed-since-take:\s*[^:]+:\s*(.*)$/, s) }),
    text: (p) => `${p.pos ? `${p.pos}: ` : ''}${p.t || ''}`,
  },
  'bass-weighting-skipped': {   // ux-spec v1.192
    sev: 'warning', text: () => 'Bass from head cluster is on, but there are fewer than 3 cluster positions including the main listening position, so the bass uses the plain average of all positions.',
    action: { label: 'Go to Measure', kind: 'measure' },
  },
  'cut-only-violated': {
    sev: 'error',
    text: (p, c) => `Internal error: the cut-only check failed (${c.maxGain ? `${num(c.maxGain.db, 2, { sign: true })} dB at ${hz(c.maxGain.f)}` : '—'}). Export is blocked. This is a bug, not a setting; please keep the session file.`,
  },
  'fir-truncation-large': {
    sev: 'warning',
    parse: (s) => { const m = /FIR vs ideal \S+ ([\d.]+) dB\/([\d.]+)°/.exec(s); return { err: m && m[1], deg: m && m[2] }; },
    text: (p) => `Filter is truncated (${p.err ? sig(p.err) : '—'} dB / ${p.deg ? sig(p.deg) : '—'}° from the ideal). Increase the latency (pre-delay) or turn the phase correction off.`,
    action: { label: 'Open Filter settings', kind: 'filter-settings' },
  },
  'legacy-xo-ignored': {
    sev: 'warning',
    parse: (s) => ({ edge: pick(/edge (\S+) uses/, s), fc: pick(/uses ([\d.]+) Hz/, s), n: pick(/order (\d+) from/, s), fc2: pick(/variant's (?:[^,]*?)([\d.]+) Hz/, s), n2: pick(/variant's .*?order (\d+)/, s) }),
    text: (p) => `Crossover ${p.edge || ''}: Setup says ${hz(p.fc)} / order ${p.n || '—'}, this variant says ${p.fc2 ? hz(p.fc2) : '—'} / order ${p.n2 || '—'}. The Setup value is used.`,
    action: { label: 'Open Setup → Speakers', kind: 'setup-speakers' },
  },
  'music-unprotected': {   // ux-spec v1.45 §6.2, design-spec F-81b; the engine message carries the driver NAME
    sev: 'warning',
    parse: (s) => ({ name: pick(/^(?:music-unprotected:\s*)?(.+?): the filter passes/, s), f: pick(/protection limit \(([\d.]+) Hz\)/, s) }),
    text: (p) => `${p.name || 'A driver'}: the filter passes frequencies below its protection limit (${p.f ? hz(p.f) : '—'}). Give it a lower edge (crossover or protective high-pass) at least this high in Speakers & routing, or make sure your playback system provides one.`,
    action: { label: 'Open Setup → Speakers', kind: 'setup-speakers' },
  },
  // F-87a (design-spec v1.37; ux-spec v1.121 §6.2): no make-up proposed above +12 dB
  'makeup-implausible': {
    sev: 'warning',
    parse: (s) => ({ x: pick(/make-up would be ([+-]?[\d.]+) dB/, s) }),
    text: (p) => `No make-up gain proposed: the filters would make the system about ${p.x ? sig(Math.abs(Number(p.x))) : 'more than 12'} dB quieter in the midrange, more than einmessen considers plausible (12 dB). That usually means one output is much quieter than the others where it plays (its amplifier is turned down, it isn't really part of this system, or the speaker setup doesn't match it), one speaker is much louder than the rest (e.g. a position very close to it), or the speaker setup doesn't match the wiring. Check the level-outlier warning and Identify before adding gain by hand.`,   // ux-spec v1.121
    action: { label: 'Open Analyze', kind: 'analyze' },
  },
  'level-outlier': {
    sev: 'warning',
    parse: (s) => ({ d: pick(/driver (\S+) level/, s), lv: pick(/level (-?[\d.]+) dB/, s), med: pick(/median (-?[\d.]+) dB/, s) }),
    text: (p, c) => `${c.nameOf(p.d)} is ${p.lv && p.med ? sig(Math.abs(Number(p.lv) - Number(p.med))) : '—'} dB away from the other drivers' level. Check its trim, amplifier gain and routing; the design keeps one common target level.`,
  },
  'phase-mismatch': {
    sev: 'warning',
    parse: (s) => ({ edge: pick(/edge (\S+) is/, s), phase: pick(/is (\w+)-phase/, s), phase2: pick(/variant says (\w+)/, s) }),
    text: (p) => `Crossover ${p.edge || ''} is ${p.phase || '—'} phase in Setup, but this variant says ${p.phase2 || '—'}. The Setup setting is used. (Usually only with old or hand-edited settings.)`,
    action: { label: 'Open Setup → Speakers', kind: 'setup-speakers' },
  },
  'cal-not-increasing': {
    sev: 'error',
    text: () => 'The calibration file can\'t be used: its frequencies aren\'t in increasing order. Check that it\'s the right file (REW/miniDSP text).',
    action: { label: 'Load another file', kind: 'load-cal' },
  },
  'cal-too-few-points': {
    sev: 'error',
    parse: (s) => ({ n: pick(/: (\d+) data rows/, s), min: pick(/need ≥ (\d+)/, s) }),
    text: (p) => `The calibration file has only ${p.n || '—'} rows (${p.min || '—'} needed). Check that the file is complete.`,
    action: { label: 'Load another file', kind: 'load-cal' },
  },
  calibration: {
    sev: 'error',
    parse: (s) => ({ detail: pick(/^calibration: (.*)$/, s) }),
    text: (p) => `The calibration file can't be read (${p.detail || 'unknown format'}). Check the file format.`,
    action: { label: 'Load another file', kind: 'load-cal' },
  },
  topology: {
    sev: 'error',
    parse: (s) => ({ kind: pick(/\(([a-z-]+)\)\s*$/, s), detail: pick(/^topology: (.*)$/, s) }),
    text: (p) => `The routing has an error: ${TOPOLOGY_KIND_TEXT[p.kind] || p.detail || 'see the tooltip'}. Fix it in Setup.`,
    action: { label: 'Open Setup → Speakers', kind: 'setup-speakers' },
  },
  predict: {
    sev: 'error',
    text: (p, c, s) => `Can't compare: ${/verify measurement/.test(s) ? 'this is a verify measurement, not a design input'
      : /no design measurement/.test(s) ? 'no design measurement at this position'
        : /Hz, the take at/.test(s) ? 'the sample rates differ'
          : /match no driver/.test(s) ? 'the filters match no driver' : 'see the tooltip'}.`,
  },
};

/** Topology issue kinds (ux-spec §9.4 short forms). */
const TOPOLOGY_KIND_TEXT = {
  'unknown-ref': 'a route or band points to something that doesn’t exist',
  'input-unrouted': 'an input feeds no driver',
  'duplicate-route': 'the same route is listed twice',
  'ref-driver-not-routed': 'an input’s reference driver isn’t routed from it',
};

/** Code at the start of a raw design string ("code: …", "code (x): …", optional "ValueError: " prefix). */
export function issueCode(raw) {
  const m = /^\s*(?:[A-Za-z]*Error:\s*)?([a-z0-9]+(?:-[a-z0-9]+)*)\b/.exec(String(raw ?? ''));
  return m ? m[1] : null;
}

/**
 * Plain-language issue for a raw design string. ctx: { nameOf(driverId) → name, fs, trimDb, maxGain }.
 * → { code, sev, text, short, raw, action: { label, kind, driver? } | null }  (short: compact form for cards, else null)
 */
export function designIssue(raw, ctx = {}) {
  const s0 = String(raw ?? '').replace(/^\s*[A-Za-z]*Error:\s*/, '');
  const code = issueCode(s0);
  const c = { nameOf: (d) => (d === null || d === undefined ? 'a driver' : (ctx.nameOf ? ctx.nameOf(d) : null) || String(d).replace(/^'|'$/g, '')), ...ctx };
  if (ctx.nameOf) c.nameOf = (d) => (d === null || d === undefined ? 'a driver' : ctx.nameOf(String(d).replace(/^'|'$/g, '')) || String(d));
  const t = code ? T[code] : null;
  if (!t) return { code, sev: 'warning', text: `Design message (${code || 'unknown'}). Details in the tooltip.`, short: null, raw: String(raw ?? ''), action: null };
  const p = t.parse ? t.parse(s0) : {};
  const action = t.action ? { kind: t.action.kind, label: typeof t.action.label === 'function' ? t.action.label(p, c) : t.action.label, driver: p.d ?? null } : null;
  return { code, sev: t.sev, text: t.text(p, c, s0), short: t.short || null, raw: String(raw ?? ''), action };
}

export const ISSUE_CODES = Object.keys(T);
