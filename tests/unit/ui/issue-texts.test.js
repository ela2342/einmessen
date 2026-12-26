// ux-spec §6.2 v1.22: design issue templates with numbers from the raw string, names instead of ids, actions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { designIssue, ISSUE_CODES } from '../../../src/ui/issue-texts.js';

const ctx = { nameOf: (d) => ({ 0: 'L', 1: 'R', 2: 'Sub', Sub: 'Sub' })[d], fs: 48000 };
const T = (raw) => designIssue(raw, ctx);

test('every §6.2 code has a template; unknown codes fall back', () => {
  for (const c of ['ap-validation-failed', 'rolloff-self-with-cluster', 'alignment-at-range-limit', 'alignment-band-narrow', 'alignment-low-snr', 'alignment-manual',
    'alignment-band-empty', 'band-clipped-stimulus-hp', 'band-empty-stimulus-hp', 'cut-only-trim', 'cut-only-trim-large', 'cut-only-trim-excessive', 'cut-only-violated',
    'fir-truncation-large', 'legacy-xo-ignored', 'level-outlier', 'phase-mismatch', 'cal-not-increasing', 'cal-too-few-points', 'calibration', 'topology', 'predict']) assert.ok(ISSUE_CODES.includes(c), c);
  assert.equal(T('brand-new-code: x').text, 'Design message (brand-new-code). Details in the tooltip.');
});

test('templates carry names, rounded numbers and the action', () => {
  const a = T('ap-validation-failed (error-too-large): component c0: self roll-off model not confirmed (GD error 30.7 % > 10 %, [18.20813719614425, 24.76306658675618] Hz); phase correction off (F-86a). Use an override/profile.');
  assert.equal(a.sev, 'warning'); assert.match(a.text, /group-delay error 31 % at 18–25 Hz, limit 10 %/); assert.equal(a.action.label, 'Choose roll-off profile');
  const e = T("alignment-skipped: 2 at 200 Hz: too little valid band near the crossover; only 0.31 oct are usable, so it plays with delay 0 and normal polarity.");
  assert.equal(e.sev, 'warning'); assert.match(e.text, /^Sub at 200\s?Hz isn't aligned automatically \(too little valid band near the crossover\), so it plays with no extra delay/u); assert.equal(e.action.kind, 'manual-alignment');
  const old = T("ValueError: alignment-band-empty: 2 at 200 Hz: only 0.31 oct of the alignment band lie above the valid band (from 133 Hz, E-03b)");
  assert.equal(old.sev, 'warning', 'a stored older result reads as the new note'); assert.match(old.text, /^Sub at 200\s?Hz isn't aligned automatically/u);
  const b = T('band-empty-stimulus-hp: driver 0 correction band 20–60 Hz lies below its valid band (from 133 Hz, E-03b)');
  assert.match(b.text, /No correction for L: its band 20–60 Hz/); assert.equal(b.action.label, 'Open L in Setup');
  assert.match(T('alignment-manual: 2 delay 48 samples, polarity -1 set by the user (not scanned)').text, /Delay \(1\.0 ms\) and polarity \(inverted\) of Sub/);
  assert.match(T('cut-only-trim: all channels -0.350 dB (max gain was +0.3500 dB)').text, /turned down by 0\.35 dB .* was \+0\.35 dB/);
  assert.match(T('level-outlier: driver 1 level 9.4 dB is > 6 dB from the component median 1.2 dB (F-82)').text, /^R is 8\.2 dB away/);
  assert.match(T("legacy-xo-ignored: edge xo1 uses 200 Hz / order 4 from the topology; the variant's 180 Hz / order 8 is ignored").text, /Setup says 200 Hz \/ order 4, this variant says 180 Hz \/ order 8/);
  assert.match(T('predict: measurement M3 is a verify measurement, not a design input').text, /this is a verify measurement/);
  for (const raw of ['ap-validation-failed (stimulus-hp): component c0: self roll-off model not confirmed (GD error nan % > 10 %, None Hz); x']) assert.doesNotMatch(T(raw).text, /nan|None|NaN/);
});

test('UX §14 P1-8: short card form for the LF phase warning only', () => {
  const a = designIssue('ap-validation-failed (stimulus-hp): component c0: self roll-off model not confirmed; phase correction off.');
  assert.equal(a.short, 'LF phase correction off');
  assert.match(a.text, /^LF phase correction is off/);
  assert.equal(designIssue('rolloff-self-with-cluster: x').short, null);
  assert.equal(designIssue('totally-unknown: x').short, null);
});

test('D-047/D-048 issue templates parse the design strings (no raw codes, positions and counts filled in)', () => {
  const f = designIssue('few-positions: 2 position(s). With fewer than 3 positions the correction follows position-specific interference');
  assert.equal(f.sev, 'warning'); assert.match(f.text, /^Fewer than 3 measurement positions \(2\)/); assert.equal(f.short, 'few positions'); assert.equal(f.action.kind, 'measure');
  const r = designIssue('positions-recommended: 4 positions; 5–7 positions recommended.');
  assert.equal(r.sev, 'info'); assert.equal(r.text, '5–7 positions recommended (this design has 4).');
  // hotfix-unverified (owner, 2026-12-26): unverified takes are used; the note is information, nothing is excluded
  const u = designIssue('design-uses-unverified-take: This design uses 2 take(s) whose clock-slip check was inconclusive (P2, P4). They are used as measured. For your information: if a sample slip did happen');
  assert.equal(u.sev, 'info');
  assert.equal(u.text, 'This design uses 2 unverified takes (P2, P4). They are used as measured; measuring those positions again would confirm them.');
  const n = designIssue('ValueError: no-usable-take: every measurement is invalid (P1, P3); re-measure these positions');
  assert.equal(n.sev, 'error'); assert.equal(n.text, 'No usable take: every take is invalid (P1, P3). Measure again.');
  for (const t of [u, n]) assert.doesNotMatch(t.text, /anyway|left out|excluded/);
});

test('music-unprotected (v1.45 §6.2, F-81b): driver name and limit from the engine message, Setup action', () => {
  const r = T("music-unprotected: Main L: the filter passes frequencies below its protection limit (100 Hz). Give it a lower edge (crossover or protective high-pass) at least this high in Speakers & routing, or make sure your playback system provides one.");
  assert.match(r.text, /^Main L: the filter passes frequencies below its protection limit \(100\s?Hz\)\. Give it a lower edge/u);
  assert.equal(r.sev, 'warning');
  assert.equal(r.action.kind, 'setup-speakers');
});

test('AE Q1: confirmed-level proposal via trims (common = max confirmed, floored at min + 20; a lower user level stays)', async () => {
  const { confirmedLevelProposal } = await import('../../../src/ui/services/ladder.js');
  const ch = [{ out: 0, name: 'L', trimDb: 0 }, { out: 1, name: 'R', trimDb: 0 }, { out: 2, name: 'Sub', trimDb: -6 }];
  const p = confirmedLevelProposal({ levelDbfs: -35, channels: ch, confirmed: { 0: -44.6, 1: -44.9, 2: -41.2 } });
  assert.equal(p.levelDbfs, -41.2);
  assert.deepEqual(p.trims, { 0: -3.4, 1: -3.7, 2: 0 });
  assert.deepEqual(p.lines.map((l) => l.levelDbfs), [-44.6, -44.9, -41.2]);
  assert.deepEqual([p.below, p.kept], [[], []]);
  assert.equal(p.blocked, undefined, 'ux-spec v1.191: a spread never blocks');
  const q = confirmedLevelProposal({ levelDbfs: -35, channels: [{ out: 0, name: 'L', trimDb: -12 }, { out: 1, name: 'R', trimDb: 0 }], confirmed: { 0: -40, 1: -40 } });
  assert.deepEqual(q.lines.map((l) => l.levelDbfs), [-47, -40]); assert.deepEqual(q.kept, ['L']);
  // > 20 dB spread: the common level drops to min + 20; the loudest plays below its confirmed level
  const r = confirmedLevelProposal({ levelDbfs: -35, channels: ch, confirmed: { 0: -70, 1: -44, 2: -44 }, margin: { 0: 30, 1: 30, 2: 35 } });
  assert.equal(r.levelDbfs, -50); assert.deepEqual(r.lines.map((l) => l.levelDbfs), [-70, -50, -50]);
  assert.deepEqual(r.below.map((b) => [b.name, b.db]), [['R', 6], ['Sub', 6]]);
  assert.equal(confirmedLevelProposal({ levelDbfs: -35, channels: ch, confirmed: {} }), null);
});

test('ux-spec v1.191 §5.6: the 20 dB trim limit is a note, never a block', async () => {
  const { confirmedLevelProposal, confirmedLevelNotes } = await import('../../../src/ui/services/ladder.js');
  const channels = [{ out: 0, name: 'L', trimDb: 0 }, { out: 1, name: 'R', trimDb: 0 }, { out: 2, name: 'Sub', trimDb: 0 }];
  const confirmed = { 0: -70, 1: -44, 2: -44 };
  const r = confirmedLevelProposal({ levelDbfs: -35, channels, confirmed, margin: { 0: 30, 1: 30, 2: 35 } });
  const n = confirmedLevelNotes(r, { channels, confirmed, margin: { 0: 30, 1: 30, 2: 35 } });
  assert.deepEqual(n.notes, ['ⓘ The speakers differ by more than 20 dB at the mic (L −70.0, R −44.0, Sub −44.0 dBFS); R plays 6.0 dB below its confirmed level, still 24 dB above the room noise.',
    'ⓘ The speakers differ by more than 20 dB at the mic (L −70.0, R −44.0, Sub −44.0 dBFS); Sub plays 6.0 dB below its confirmed level, still 29 dB above the room noise.']);
  assert.equal(n.block, undefined, 'no block');
  // formerly blocked (R would be < 10 dB above the room noise): still only a note
  const b = confirmedLevelProposal({ levelDbfs: -35, channels, confirmed, margin: { 0: 30, 1: 14, 2: 35 } });
  const nb = confirmedLevelNotes(b, { channels, confirmed, margin: { 0: 30, 1: 14, 2: 35 } });
  assert.equal(nb.block, undefined); assert.match(nb.notes[0], /R plays 6\.0 dB below its confirmed level, still 8 dB above the room noise\.$/);
  const neg = confirmedLevelNotes(b, { channels, confirmed, margin: { 0: 30, 1: 4, 2: 35 } });
  assert.match(neg.notes[0], /R plays 6\.0 dB below its confirmed level, now 2 dB below the room noise\.$/, 'v1.195: m < 0');
  assert.match(confirmedLevelNotes(r, { channels, confirmed }).notes[0], /below its confirmed level\.$/, 'no margin → the room-noise clause is dropped');
});

test('confirmedLevelProposal never plays a channel above its confirmed level (rounding floors, worker-engine)', async () => {
  const { confirmedLevelProposal } = await import('../../../src/ui/services/ladder.js');
  const eff = (p, c) => p.levelDbfs + p.trims[c];
  const a = confirmedLevelProposal({ levelDbfs: -35, channels: [{ out: 0, name: 'L', trimDb: 0 }, { out: 1, name: 'Sub', trimDb: 0 }], confirmed: { 0: -35.04, 1: -41.23 } });
  assert.ok(a.levelDbfs <= -35.04 && eff(a, 0) <= -35.04 + 1e-9 && eff(a, 1) <= -41.23 + 1e-9, JSON.stringify(a));
  for (let i = 0; i < 500; i++) {   // random decimals: nothing ever above its confirmed level, the trims ≤ 0 and ≥ −20
    const conf = { 0: -30 - Math.random() * 30, 1: -30 - Math.random() * 30, 2: -30 - Math.random() * 30 };
    const ch = [0, 1, 2].map((o) => ({ out: o, name: `c${o}`, trimDb: -Math.floor(Math.random() * 100) / 10 }));
    const p = confirmedLevelProposal({ levelDbfs: -20 - Math.random() * 20, channels: ch, confirmed: conf });
    for (const o of [0, 1, 2]) { assert.ok(eff(p, o) <= conf[o] + 1e-9, `out ${o}: ${eff(p, o)} > ${conf[o]}`); assert.ok(p.trims[o] <= 0 && p.trims[o] >= -20); }
  }
});

test('SAFE-2 (architecture §3.1): ladder refusals for power data map to the ux-spec §5.6 texts', async () => {
  const { ladderAbortText } = await import('../../../src/ui/services/ladder.js');
  const nameOf = () => 'Top L High';
  assert.match(ladderAbortText({ code: 'driver-limit-unknown-gain', channel: 1 }, nameOf).text, /^✕ Doesn't play: Top L High has confirmed power data, but no chain gain is entered for output 2 \(how much your mixer, processor and amplifier raise it\), .* Two ways out: enter this output's chain gain in Setup → Speakers & routing, next to the power data; or press "Remove power data" for Top L High, /);
  assert.match(ladderAbortText({ code: 'driver-limit-below-floor', channel: 1 }, nameOf).text, /too much for Top L High\./);
});

test('ux-spec v1.84 §5.6: a ladder top lowered by the power limit says so per driver (rounded down)', async () => {
  const { ladderLimitedText } = await import('../../../src/ui/services/ladder.js');
  assert.equal(ladderLimitedText({ limitedBy: { code: 'driver-limit-estimate', limitDbfs: -27.25 } }, 'Top L High'),
    'ⓘ Top L High went only up to −27.3 dBFS: its power limit (a quarter of its rated power, from your power data and this output\'s chain gain).');
  assert.equal(ladderLimitedText({}, 'x'), null);
});

test('F-87a makeup-implausible: the card text with the dB from the engine message; Open Analyze', async () => {
  const { designIssue } = await import('../../../src/ui/issue-texts.js');
  const t = designIssue('makeup-implausible: the make-up would be +14.3 dB; the levels of the outputs differ too much', { nameOf: (d) => d });
  assert.match(t.text, /^No make-up gain proposed: the filters would make the system about 14 dB quieter in the midrange/);
  assert.equal(t.action.kind, 'analyze');
});
