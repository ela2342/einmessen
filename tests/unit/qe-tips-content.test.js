// QE: minimum content of every glossary/tooltip entry (owner 2026-12-23 on "Spread band": "a less than ten word enigma").
// Binding rule: UX specialist 2026-12-23 (D-054), over every TIPS entry term./ctl./status./nav./metric./warn.:
//   short-start  short starts with the title (or the title's part before " ("), case-insensitive, then ":" or " ("
//   short-max    short ≤ 90 characters
//   short-words  short ≥ 8 words
//   short-min    short ≥ title length + 20 characters
//   why          why present, ≥ 40 characters
//   learn        learn present, 200–900 characters
//   abbr:<tok>   every ux-spec §3.8 token in title/short is expanded in that short, or its glossary key is in `related`
//   related:<k>  every related key exists
// (rule 1 "title exactly as shown in the UI" is checked by the D-054 E2E coverage test, not here.)
// KNOWN = today's failures per key and rule. Green while failures ⊆ KNOWN; RED on a new failure (regression / new key) AND
// when a KNOWN failure now passes (the list only shrinks: remove it; worker-ui prunes it at each group sync).
// `QE_TIPS_REPORT=1` prints the current failures in KNOWN format.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TIPS } from '../../src/ui/tips.js';

const PREFIX = /^(term|ctl|status|nav|metric|warn)\./;
// ux-spec §3.8: token (detection, on title + short) → glossary key(s) and the word-by-word expansion it must carry
const TOKENS = [
  { tok: 'SNR', re: /\bSNR\b/, keys: ['term.snr'], exp: /signal[- ]to[- ]noise/i },
  { tok: 'Q10', re: /\bQ10\b/, keys: ['term.q10'], exp: null },
  { tok: 'ppm', re: /\bppm\b/, keys: ['term.ppm'], exp: /parts per million/i },
  { tok: 'RMS', re: /\bRMS\b/, keys: ['term.rms', 'term.dbfs-rms'], exp: /root[- ]mean[- ]square/i },
  { tok: 'XO', re: /\bXO\d?\b/, keys: ['term.crossover'], exp: /crossover/i },
  { tok: 'LR2/4/8', re: /\bLR[248]\b/, keys: ['term.lr-order'], exp: /Linkwitz[- ]Riley/i },
  { tok: 'HP/LP', re: /\b(HP|LP)\b/, keys: ['term.hp-lp'], exp: /(high|low)[- ]?pass/i },
  { tok: 'ETC', re: /\bETC\b/, keys: ['term.etc'], exp: /energy[- ]time/i },
  { tok: 'GD', re: /\bGD\b/, keys: ['term.group-delay'], exp: /group delay/i },
  { tok: 'IR', re: /\bIR\b/, keys: ['term.ir'], exp: /impulse response/i },
  { tok: 'RTA', re: /\bRTA\b/, keys: ['term.rta'], exp: /real[- ]time analy/i },
  { tok: 'TF', re: /\bTF\b/, keys: ['term.tf', 'term.live-tf'], exp: /transfer function/i },
  { tok: 'τ', re: /τ/, keys: ['term.tau'], exp: /time constant/i },
  { tok: 'Slow/Fast', re: /\b(Slow|Fast)\b/, keys: ['term.time-weighting'], exp: /time[- ]weighting/i },
  { tok: 'oct', re: /\boct\b|\bVar\b/, keys: ['term.oct-fraction'], exp: /octave/i },
  { tok: 'MLP', re: /\bMLP\b|★/, keys: ['term.mlp'], exp: /main listening position/i },
  { tok: '◎', re: /◎/, keys: ['term.cluster'], exp: /cluster/i },
  { tok: 'Σ', re: /Σ/, keys: ['term.shared-driver'], exp: /shared|sum/i },
  { tok: '⇄', re: /⇄/, keys: ['term.crossover-edge'], exp: /crossover/i },
  { tok: '⛨', re: /⛨/, keys: ['term.protect-edge'], exp: /protection/i },
  { tok: 'Δ', re: /Δ/, keys: ['metric.block-delta'], exp: /difference|delta/i },
  { tok: 'γ²', re: /γ²/, keys: ['term.coherence', 'term.live-coherence'], exp: /coherence/i },
  { tok: 'σ', re: /σ/, keys: ['term.sigma'], exp: /standard deviation/i },
  { tok: 'dB SPL', unit: true, re: /dB SPL|dB\(A\)/, keys: ['term.db-spl', 'term.spl-estimate'], exp: /sound pressure/i },
  { tok: 'dBFS', unit: true, re: /dBFS/, keys: ['term.dbfs-rms', 'term.level-unit'], exp: /full[- ]scale/i },
  { tok: 'dB/oct', unit: true, re: /dB\/oct/, keys: ['term.db-per-oct'], exp: /per octave/i },
  { tok: 'dB', unit: true, re: /\bdB\b(?!FS| SPL|\/oct|\()/, keys: ['term.db'], exp: /decibel/i },
  { tok: 'Hz', unit: true, re: /\bk?Hz\b/, keys: ['term.hz'], exp: /hertz|cycles per second/i },
  { tok: 'ms', unit: true, re: /\bms\b/, keys: ['term.ms'], exp: /millisecond/i },
  { tok: 'smp', re: /\bsmp\b/, keys: ['term.sample'], exp: /sample/i },
  { tok: 're L', re: /\bre L\b/, keys: ['term.re-ref'], exp: /relative to/i },
  { tok: 'stim HP', re: /stim HP/, keys: ['term.stimulus-protection'], exp: /stimulus protection/i },
  { tok: 'b1–b3', re: /\bb[123]\b/, keys: ['term.block'], exp: /block/i },
  { tok: 'L·· SPL figure', re: /\bL[ACZ](S|F|eq|peak)\b/, keys: ['term.slm-figure'], exp: /sound level/i },
];

const KEYS = Object.keys(TIPS).filter((k) => PREFIX.test(k)).sort();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const words = (s) => s.trim().split(/\s+/).filter(Boolean).length;

function check(k, e) {
  const f = [];
  const title = String(e.title ?? ''), short = String(e.short ?? ''), why = String(e.why ?? ''), learn = String(e.learn ?? '');
  const head = title.split(' (')[0];
  if (!new RegExp(`^(${esc(title)}|${esc(head)})(:| \\()`, 'i').test(short)) f.push('short-start');
  if (short.length > 90) f.push('short-max');
  if (words(short) < 8) f.push('short-words');
  if (short.length < title.length + 20) f.push('short-min');
  if (why.trim().length < 40) f.push('why');
  if (learn.trim().length < 200 || learn.trim().length > 900) f.push('learn');
  const related = Array.isArray(e.related) ? e.related : [];
  for (const t of TOKENS) {
    if (t.keys.includes(k)) continue;                                   // the token's own entry: covered by short-start
    // ux-spec §3.8: "Units next to numbers are covered by the unit's key on the unit element" → a unit token directly after
    // a number ("50 ms", "−35 dBFS", "48 kHz", "0.6 dB/s") is exempt; a unit standing alone ("in ms", "in dB") is not
    const seen = (txt) => (t.unit ? txt.replace(new RegExp(`[−+-]?\\d[\\d.,]*\\s?(?=${t.re.source})(${t.re.source})`, 'g'), ' ') : txt);
    if (!t.re.test(seen(`${title} ${short}`))) continue;
    const expanded = t.exp && t.exp.test(short);
    const linked = t.keys.some((x) => related.includes(x));
    if (!expanded && !linked) f.push(`abbr:${t.tok}`);
  }
  for (const r of related) if (!TIPS[r]) f.push(`related:${r}`);
  return f;
}
function failures() {
  const out = {};
  for (const k of KEYS) { const f = check(k, TIPS[k]); if (f.length) out[k] = f; }
  return out;
}

/* known failures 2026-12-23 (QE baseline, UX binding rule) — may only shrink */
const KNOWN = {
  "ctl.allow-uncalibrated": ["short-start", "why", "learn"],
  "ctl.check-outputs": ["short-start", "learn"],
  "ctl.close-dialog": ["short-start", "short-words", "short-min", "why", "learn"],
  "ctl.close-session": ["short-start", "why", "learn"],
  "ctl.collapse-inspector": ["short-start", "short-words", "short-min", "why", "learn"],
  "ctl.collapse-rail": ["short-start", "short-words", "short-min", "why", "learn"],
  "ctl.continue": ["short-start", "short-words", "why", "learn"],
  "ctl.cut-floor": ["short-start", "short-words", "learn"],
  "ctl.delete-session": ["short-start", "learn"],
  "ctl.design-warning": ["short-start", "why", "learn"],
  "ctl.din-15905": ["short-start", "learn", "abbr:L\u00b7\u00b7 SPL figure"],
  "ctl.dismiss": ["short-start", "short-words", "short-min", "why", "learn"],
  "ctl.driver-out": ["short-start", "learn"],
  "ctl.edge-edit": ["short-start", "why", "learn"],
  "ctl.edge-protect": ["short-start", "why", "learn"],
  "ctl.export-filters": ["short-start", "why", "learn"],
  "ctl.export-layout": ["short-start", "why", "learn"],
  "ctl.export-session": ["short-start", "why", "learn"],
  "ctl.glossary-search": ["short-start", "why", "learn"],
  "ctl.guidance": ["short-start", "why", "learn"],
  "ctl.guide": ["short-start", "why", "learn"],
  "ctl.guide-dismiss": ["short-start", "short-words", "why", "learn"],
  "ctl.guide-me": ["short-start", "learn"],
  "ctl.heard-answer": ["short-start", "why", "learn"],
  "ctl.help": ["short-start", "why", "learn"],
  "ctl.help-tab": ["short-start", "why", "learn"],
  "ctl.identify-heard": ["short-start", "learn"],
  "ctl.import-session": ["short-start", "why", "learn"],
  "ctl.input-add": ["short-start", "why", "learn"],
  "ctl.input-name": ["short-start", "why", "learn"],
  "ctl.input-remove": ["short-start", "why", "learn"],
  "ctl.latency-budget": ["short-start", "why", "learn"],
  "ctl.manual-alignment": ["short-start", "learn"],
  "ctl.new-session": ["short-start", "why", "learn"],
  "ctl.open-session": ["short-start", "short-words", "why", "learn"],
  "ctl.out-floor": ["short-start"],
  "ctl.ready-to-measure": ["short-start", "short-words", "short-min", "why", "learn"],
  "ctl.reload": ["short-start", "why", "learn"],
  "ctl.rename-session": ["short-start", "why", "learn"],
  "ctl.reset-default": ["short-start", "why", "learn"],
  "ctl.route-cell": ["short-start", "why", "learn", "abbr:dB"],
  "ctl.route-gain": ["short-start", "learn", "abbr:dB"],
  "ctl.routing-undo": ["short-start", "why", "learn"],
  "ctl.session-menu": ["short-start", "why", "learn"],
  "ctl.session-name": ["short-start", "why", "learn"],
  "ctl.setup-jump": ["short-start", "short-words", "why", "learn"],
  "ctl.show-before": ["short-start", "why", "learn"],
  "ctl.speaker-add": ["short-start", "learn"],
  "ctl.speaker-delete": ["short-start", "why", "learn"],
  "ctl.speaker-name": ["short-start", "why", "learn"],
  "ctl.speaker-plays": ["short-start", "why", "learn"],
  "ctl.status-more": ["short-start", "why", "learn"],
  "ctl.stim-confirm": ["short-start", "learn"],
  "ctl.sub-feed": ["short-start", "learn"],
  "ctl.swap-outputs": ["short-start", "why", "learn"],
  "ctl.template": ["short-start", "learn"],
  "ctl.variant-delete": ["short-start", "why", "learn"],
  "ctl.variant-duplicate": ["short-start", "why", "learn"],
  "ctl.variant-new": ["short-start", "why", "learn"],
  "ctl.variant-template": ["short-start", "why", "learn"],
  "ctl.view-speakers-matrix": ["short-start", "why", "learn"],
  "ctl.xo-phase": ["short-start", "learn"],
  "ctl.y-window": ["short-start", "why", "learn"],
  "metric.cut-only-trim": ["short-start", "learn"],
  "metric.fit": ["short-start", "learn", "abbr:oct"],
  "metric.gd-low": ["short-start", "learn"],
  "metric.latency": ["short-start", "learn", "abbr:ms"],
  "metric.makeup": ["short-start", "learn"],
  "metric.max-cut": ["short-start", "learn"],
  "metric.max-gain": ["short-start", "learn"],
  "metric.pre-energy-30": ["short-start", "why", "learn", "abbr:dB"],
  "metric.pre-energy-5": ["short-start", "why", "learn", "abbr:dB"],
  "metric.pre-onset": ["short-start", "learn", "abbr:ms"],
  "metric.pre-peak": ["short-start", "learn", "abbr:dB"],
  "metric.pre-ringing": ["short-start", "learn"],
  "metric.preview-latency": ["short-start", "learn"],
  "metric.summation-loss": ["short-start", "why", "learn"],
  "nav.analyze": ["short-start", "why", "learn", "abbr:SNR"],
  "nav.dashboard": ["short-start", "learn"],
  "nav.design": ["short-start", "why", "learn"],
  "nav.export": ["short-start", "why", "learn"],
  "nav.measure": ["short-start", "why", "learn"],
  "nav.setup": ["short-start", "why", "learn"],
  "status.cal": ["short-start", "why", "learn"],
  "status.drift": ["short-start", "why", "learn", "abbr:ppm"],
  "status.dsp": ["short-start", "why", "learn"],
  "status.engine": ["short-start", "why", "learn"],
  "status.input": ["short-start", "short-words", "why", "learn"],
  "status.output": ["short-start", "why", "learn"],
  "status.routing": ["short-start", "why", "learn"],
  "status.sample-rate": ["short-start", "why", "learn"],
  "status.saved": ["short-start", "learn"],
  "status.storage": ["short-start", "why", "learn"],
  "term.assessment-band": ["short-start", "learn", "abbr:HP/LP"],
  "term.autosave": ["short-start", "learn"],
  "term.band": ["short-start", "learn"],
  "term.bass-shelf": ["short-start", "learn"],
  "term.convolution": ["short-start", "learn"],
  "term.correction-range": ["short-start", "learn", "abbr:HP/LP"],
  "term.crossover-edge": ["short-start", "learn"],
  "term.cut-only": ["short-start", "learn"],
  "term.db": ["short-start"],
  "term.db-rel": ["short-start", "learn"],
  "term.device-profile": ["short-start", "learn"],
  "term.dips-excluded": ["short-start", "learn", "abbr:oct"],
  "term.driver": ["short-start", "learn"],
  "term.driver-group": ["short-start", "learn"],
  "term.dsp": ["short-start", "learn"],
  "term.export-record": ["short-start", "learn"],
  "term.feed-sum": ["short-start", "learn"],
  "term.gains-statement": ["short-start", "learn"],
  "term.held": ["short-start", "learn"],
  "term.hz": ["short-start"],
  "term.input": ["short-start", "learn"],
  "term.invalid": ["short-start", "learn"],
  "term.learning-mode": ["short-start", "why", "learn"],
  "term.level-group": ["short-start", "learn"],
  "term.level-unit": ["short-start", "abbr:dB"],
  "term.lf-phase": ["short-start", "learn"],
  "term.linear-phase": ["short-start", "learn", "abbr:IR"],
  "term.local-only": ["short-start", "short-max", "why", "learn"],
  "term.log-axis": ["short-start", "learn"],
  "term.metadata": ["short-start", "learn"],
  "term.min-phase": ["short-start", "learn"],
  "term.ms": ["short-start", "why"],
  "term.oct-fraction": ["short-start"],
  "term.offline-render": ["short-start", "learn"],
  "term.output-name": ["short-start", "learn"],
  "term.peak-hold": ["short-start", "learn"],
  "term.pin-take": ["short-start", "learn"],
  "term.pink-noise": ["short-start", "learn"],
  "term.playback-must-provide": ["short-start", "learn"],
  "term.polarity": ["short-start", "short-words", "learn"],
  "term.pre-delay": ["short-start", "learn"],
  "term.prediction": ["short-start", "learn"],
  "term.preview": ["short-start", "learn"],
  "term.programme-input": ["short-start", "learn"],
  "term.protect-edge": ["short-start", "learn"],
  "term.ref-driver": ["short-start", "why", "learn"],
  "term.reference": ["short-start", "learn"],
  "term.resolution-limited": ["short-start", "learn"],
  "term.rolloff-model": ["short-start", "learn", "abbr:oct"],
  "term.route": ["short-start", "learn", "abbr:dB"],
  "term.rta-diff": ["short-start", "learn"],
  "term.session-file": ["short-start", "learn"],
  "term.slm-figure": ["short-start"],
  "term.speaker": ["short-start", "learn"],
  "term.spl": ["short-start"],
  "term.stale": ["short-start", "why", "learn"],
  "term.stimulus-protection": ["short-start", "learn"],
  "term.sub-align": ["short-start", "learn"],
  "term.sub-hp": ["short-start", "learn"],
  "term.take": ["short-start", "learn"],
  "term.taps": ["short-start", "learn"],
  "term.target": ["short-start", "short-words", "learn"],
  "term.target-level": ["short-start", "learn"],
  "term.tilt": ["short-start", "why", "learn", "abbr:oct", "abbr:dB/oct"],
  "term.timing-ref-driver": ["short-start", "learn"],
  "term.unverified-take": ["short-start", "learn"],
  "term.valid-band": ["short-start", "learn"],
  "term.variant": ["short-start", "learn"],
  "term.verify": ["short-start", "learn"],
  "term.wav-float": ["short-start", "learn"],
  "term.way": ["short-start", "learn"],
  "term.windowing": ["short-start", "learn"],
  "term.xo-high": ["short-start", "learn"],
  "term.xo-low": ["short-start", "learn"],
  "term.zero-phase": ["short-start", "why", "learn"],
  "warn.few-positions": ["short-start"],
  "warn.fir-truncation": ["short-start", "learn"],
  "warn.positions-recommended": ["short-start", "why", "learn"]
};
/* end known */

test('tips content: every TIPS entry meets the UX minimum, or is a known (shrinking) exception', () => {
  const f = failures();
  if (process.env.QE_TIPS_REPORT) console.log('QE_TIPS_REPORT ' + JSON.stringify(f));
  const newOnes = [], fixed = [];
  for (const [k, rules] of Object.entries(f)) for (const r of rules) if (!(KNOWN[k] ?? []).includes(r)) newOnes.push(`${k} ${r}`);
  for (const [k, rules] of Object.entries(KNOWN)) for (const r of rules) if (!(f[k] ?? []).includes(r)) fixed.push(`${k} ${r}`);
  assert.deepEqual(newOnes, [], `below the minimum and NOT in KNOWN (regression or new key):\n  ${newOnes.slice(0, 40).join('\n  ')}`);
  assert.deepEqual(fixed, [], `in KNOWN but passing now: remove them from KNOWN (the list only shrinks):\n  ${fixed.slice(0, 40).join('\n  ')}`);
});

test('tips content self-test: the owner\'s "enigma" fails, a complete entry passes, unexpanded / unlinked tokens are caught', () => {
  const enigma = check('term.spread-band-x', { title: 'Spread band', short: 'Shaded ±σ of the positions around each average.' });
  for (const r of ['short-start', 'why', 'learn', 'abbr:σ']) assert.ok(enigma.includes(r), `enigma fails ${r} (${enigma})`);
  const good = { title: 'Spread band', short: 'Spread band: the shaded area of ±1 standard deviation across all positions.',
    why: 'Wide band = the positions disagree there; trust the average less.', learn: 'x'.repeat(300), related: [] };
  assert.deepEqual(check('term.spread-band-x', good), []);
  assert.ok(check('ctl.x', { title: 'Mic meter', short: 'Mic meter: the live mic level as RMS and peak, in dBFS.', why: 'w'.repeat(40), learn: 'l'.repeat(200) })
    .includes('abbr:RMS'), 'unexpanded RMS without a related key is caught');
  assert.ok(!check('ctl.x', { title: 'Mic meter', short: 'Mic meter: the live mic level as RMS and peak, in dBFS.', why: 'w'.repeat(40), learn: 'l'.repeat(200),
    related: ['term.rms', 'term.dbfs-rms'] }).some((r) => r.startsWith('abbr')), 'linking the keys satisfies rule 5');
  assert.ok(check('ctl.x', { title: 'A', short: 'A: x', related: ['term.nope'] }).includes('related:term.nope'));
  // number + unit is exempt (§3.8), a bare unit is not
  const u = (short) => check('ctl.x', { title: 'Fade', short, why: 'w'.repeat(40), learn: 'l'.repeat(200) }).filter((r) => r.startsWith('abbr'));
  assert.deepEqual(u('Fade: every sound starts and stops with a 50 ms volume ramp, never abruptly.'), []);
  assert.deepEqual(u('Fade: a level step of −35 dBFS at 48 kHz rising by 0.6 dB/s to its target.'), []);
  assert.deepEqual(u('Fade: how much later a speaker arrives than the reference, in ms.'), ['abbr:ms']);
  assert.ok(KEYS.length > 300, `${KEYS.length} entries checked`);
});
