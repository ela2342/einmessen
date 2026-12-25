// US-024 live quality indicator (engine-spec E-96) as a pure function: Good / Off / Far off / Can't judge with reasons,
// alignment on the 500 Hz–2 kHz median, status band, coherence / N_eff / programme / room gates, 10 s persistence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { liveQuality, QualityHold, compareOnBand, Q_HOLD_S } from '../../../src/engine/live/quality.js';
import { bandCentres } from '../../../src/engine/live/rta.js';

const fHz = bandCentres(3);
const G = fHz.length;
const flat = (v) => new Float64Array(G).fill(v);
const compare = { kind: 'design', fHz: Float32Array.from(fHz), db: new Float32Array(G).fill(-3) };

/** A healthy snapshot: |H| = compare + offset + dev(f), γ² 0.95, N_eff 40, programme pink, mic 30 dB above the room. */
function snap({ dev = () => 0, offset = 7, coh = () => 0.95, nEff = 40, prog = () => -40, mic = () => -50, amb = () => -80, ambient = true } = {}) {
  return { fHz, magDb: Float64Array.from(fHz, (f) => -3 + offset + dev(f)), coherence: Float64Array.from(fHz, coh), nEff,
           progDb: Float64Array.from(fHz, prog), micDb: Float64Array.from(fHz, mic), ambientDb: ambient ? Float64Array.from(fHz, amb) : null, compare, state: 'ok' };
}

test('good: within ±3 dB; the level offset is removed by the 500 Hz–2 kHz median', () => {
  const q = liveQuality(snap({ dev: (f) => (f > 4000 ? 2 : 0), offset: 11 }));
  assert.equal(q.status, 'good');
  assert.ok(Math.abs(q.alignDb - 11) < 1e-9);
  assert.deepEqual(q.compare, { kind: 'design', label: null, atMeasuredPosition: false });
  assert.ok(q.p90Db <= 3);
  assert.equal(q.judgedFraction, 1);
  assert.ok(q.judgedHz[0] >= 199 && q.judgedHz[1] <= 12600, `${q.judgedHz}`);
});

test('off: p90 between 3 and 6 dB, the worst band named', () => {
  const q = liveQuality(snap({ dev: (f) => (f > 5000 ? -4.5 : f > 3000 ? -5 : 0) }));
  assert.equal(q.status, 'off');
  assert.ok(q.worst.fHz > 3000 && q.worst.deltaDb < -4);
  assert.equal(q.worst.band, 'treble');
});

test('far off: three adjacent bands beyond ±6 dB even if p90 alone would be smaller', () => {
  const q = liveQuality(snap({ dev: (f) => (f > 2400 && f < 5000 ? 8 : 0) }));   // 2.5, 3.15, 4 kHz
  assert.ok(q.p90Db < 8.1);
  assert.equal(q.status, 'far-off');
  const two = liveQuality(snap({ dev: (f) => (f > 2400 && f < 3300 ? 8 : 0) }));
  assert.notEqual(two.status, 'far-off', 'two adjacent bands alone are not far-off');
});

test('below 200 Hz is information only (a big bass deviation does not change the status)', () => {
  const q = liveQuality(snap({ dev: (f) => (f < 180 ? 12 : 0) }));
  assert.equal(q.status, 'good');
  const i = fHz.findIndex((f) => f > 60);
  assert.equal(q.bands.infoOnly[i], 1);
  assert.ok(Math.abs(q.bands.deltaDb[i] - 12) < 1e-6);
});

test('at a measured position the status band starts at 35 Hz', () => {
  const q = liveQuality({ ...snap({ dev: (f) => (f < 180 && f > 35 ? 9 : 0) }), compare: { ...compare, atMeasuredPosition: true } });
  assert.equal(q.status, 'far-off');
});

test("coherence gate: < 50 % judged → can't judge; crowd-like residual → room-louder, music-shaped residual → low-coherence-loud", () => {
  // physically consistent fixtures: mic = coherent PA part C + incoherent part N (powers), γ² = C / (C + N)
  const pw = (d) => Math.pow(10, d / 10), dB = (p) => 10 * Math.log10(p);
  const mk = (Cdb, Ndb) => snap({ coh: (f) => pw(Cdb(f)) / (pw(Cdb(f)) + pw(Ndb(f))), mic: (f) => dB(pw(Cdb(f)) + pw(Ndb(f))) });
  const music = (f) => -40 - 3 * Math.log2(f / 1000);
  // crowd: its own (voice-band) spectrum, louder than the PA from 300 Hz to 4 kHz
  const crowd = liveQuality(mk(music, (f) => -30 - 4 * Math.log2(f / 1000) ** 2));
  assert.equal(crowd.status, 'cant-judge');
  assert.equal(crowd.reasons[0].code, 'room-louder');
  // processing: the incoherent part is the music changed in time → it follows the music's shape
  const proc = liveQuality(mk(music, (f) => music(f) + 1));
  assert.equal(proc.status, 'cant-judge');
  assert.equal(proc.reasons[0].code, 'low-coherence-loud');
});

test('room gate (E-62): mic within 10 dB of the held room noise → room-louder, around that band', () => {
  const q = liveQuality(snap({ amb: (f) => (f < 3000 ? -55 : -80) }));
  assert.equal(q.status, 'cant-judge');
  assert.equal(q.reasons[0].code, 'room-louder');
  assert.ok(q.reasons[0].fHz < 3000);
  assert.ok(['bass', 'mids', 'treble'].includes(q.reasons[0].band));
  const noAmb = liveQuality(snap({ ambient: false }));
  assert.equal(noAmb.status, 'good');
  assert.ok(noAmb.warnings.includes('ambient-missing'));
});

test('programme gate: thin bass in the music → music-thin-below {f}; a nearly silent programme → music-too-quiet', () => {
  const thin = liveQuality(snap({ prog: (f) => (f < 1700 ? -100 : -40) }));
  assert.equal(thin.status, 'cant-judge');
  const r = thin.reasons.find((x) => x.code === 'music-thin-below');
  assert.ok(r && r.fHz >= 1700 && r.fHz <= 1900, JSON.stringify(thin.reasons));
  assert.equal(r.band, 'mids');
  const some = liveQuality(snap({ prog: (f) => (f < 700 ? -100 : -40) }));       // < 50 % unjudged: still rated, reason listed
  assert.equal(some.status, 'good');
  assert.equal(some.reasons[0].code, 'music-thin-below');
  const top = liveQuality(snap({ prog: (f) => (f > 2000 ? -100 : -40) }));
  assert.ok(top.reasons.some((x) => x.code === 'music-thin-above' && x.fHz > 1900 && x.fHz < 2600), JSON.stringify(top.reasons));
  const quiet = liveQuality(snap({ prog: () => -120, coh: () => 0 }));
  assert.equal(quiet.status, 'cant-judge');
  assert.ok(quiet.reasons.some((x) => x.code === 'music-too-quiet'), JSON.stringify(quiet.reasons));
});

test('collecting (N_eff < 10), state reasons, no compare, no programme', () => {
  assert.equal(liveQuality(snap({ nEff: 5 })).status, 'collecting');
  assert.equal(liveQuality({ ...snap(), state: 'searching' }).status, 'collecting');
  assert.equal(liveQuality({ ...snap(), state: 're-syncing' }).reasons[0].code, 're-syncing');
  assert.equal(liveQuality({ ...snap(), state: 'no-correlation' }).reasons[0].code, 'no-correlation');
  assert.equal(liveQuality({ ...snap(), compare: null }).reasons[0].code, 'no-compare');
  assert.equal(liveQuality({ ...snap(), programmeOpen: false }).reasons[0].code, 'no-programme');
});

test('compare.rangeHz and excludeHz shrink the status band', () => {
  const q = liveQuality({ ...snap({ dev: (f) => (f > 6000 ? 9 : 0) }), compare: { ...compare, rangeHz: [200, 5000] } });
  assert.equal(q.status, 'good');
  const x = liveQuality({ ...snap({ dev: (f) => (f > 2400 && f < 4000 ? 9 : 0) }), compare: { ...compare, excludeHz: [[2200, 4200]] } });
  assert.equal(x.status, 'good');
});

test('compareOnBand: power mean inside the band, log interpolation between sparse points', () => {
  const c = { fHz: [100, 1000, 10000], db: [0, 10, 0] };
  assert.ok(Math.abs(compareOnBand(c, 1000) - 10) < 1e-9);
  const v = compareOnBand(c, Math.sqrt(100 * 1000) * 1.3);
  assert.ok(v > 5 && v < 10);
});

test('QualityHold: a change shows only after 10 s; collecting and re-syncing at once; the first status at once', () => {
  const h = new QualityHold();
  const s = (status, code) => ({ status, reasons: code ? [{ code }] : [] });
  assert.equal(h.update(s('collecting', 'collecting'), 0).status, 'collecting');
  assert.equal(h.update(s('good'), 1).status, 'good');                       // first status after collecting: at once
  assert.equal(h.update(s('off'), 2).status, 'good');
  assert.equal(h.update(s('off'), 2 + Q_HOLD_S - 0.1).status, 'good');
  assert.equal(h.update(s('off'), 2 + Q_HOLD_S).status, 'off');
  assert.equal(h.update(s('good'), 13).status, 'off');
  assert.equal(h.update(s('off'), 14).status, 'off');                         // flicker back: the candidate is dropped
  assert.equal(h.update(s('good'), 15).status, 'off');
  assert.equal(h.update(s('good'), 24).status, 'off');
  assert.equal(h.update(s('good'), 25).status, 'good');
  assert.equal(h.update(s('cant-judge', 're-syncing'), 26).status, 'cant-judge');   // re-syncing: at once
});
