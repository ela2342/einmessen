// E-80 / D-052: the calibration state is part of the number (ux-spec §10.2.1); safety stays dBFS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { splReading, splBadge, splWarningLines } from '../../../src/ui/state/spl.js';

const slm = (o = {}) => ({ ls: -41.6, leq: -43.0, peak: -20.2, splStatus: null, spl: null, splWarnings: [], ...o });

test('no cal: dBFS only, badge "relative — no SPL calibration"', () => {
  const r = splReading(slm(), 'ls', { weighting: 'A' });
  assert.deepEqual([r.value, r.unit, r.spl, r.approx], [-41.6, 'dBFS(A)', false, false]);
  assert.equal(r.badge.text, 'relative — no SPL calibration');
  assert.equal(splReading(null, 'ls').value, null);
});

test('provisional (cal file): ≈ dB(A) primary, dBFS kept as secondary, honest badge', () => {
  const r = splReading(slm({ splStatus: 'provisional', spl: { levelDb: 78.4, leqDb: 77.0, lcpeakDb: 99.8 } }), 'ls', { weighting: 'A' });
  assert.deepEqual([r.value, r.unit, r.approx, r.dbfs, r.dbfsUnit], [78.4, '≈ dB(A)', true, -41.6, 'dBFS(A)']);
  assert.equal(r.badge.text, '≈ dB SPL (from the cal file)');
  assert.equal(r.badge.tip, 'term.spl-estimate');
  const p = splReading(slm({ splStatus: 'provisional', spl: { levelDb: 78.4, leqDb: 77, lcpeakDb: 99.8 } }), 'peak', { weighting: 'A' });
  assert.equal(p.unit, '≈ dB(C)', 'LCpeak is always C-weighted');
});

test('calibrator-checked: no ≈, badge names the calibrator and date; no REW wording anywhere (ux-spec v1.159)', () => {
  const s = slm({ splStatus: 'verified', spl: { levelDb: 80.1, leqDb: 79, lcpeakDb: 101 } });
  const r = splReading(s, 'leq', { weighting: 'C', verified: { method: 'calibrator', kDb: 113, createdAt: '2026-12-23T20:00:00Z' } });
  assert.deepEqual([r.value, r.unit, r.approx], [79, 'dB(C)', false]);
  assert.equal(r.badge.text, 'dB SPL (calibrator, 94 dB @ 1 kHz) · 2026-12-23');
  assert.equal(splBadge('provisional').text, '≈ dB SPL (from the cal file)');
  assert.ok(!/REW|verified/.test(splBadge('provisional-gain', null, { gainDb: 12 }).value), 'the provisional-gain value line says "checked with a calibrator"');
  assert.equal(splBadge('verified', { method: 'calibrator', kDb: 1.2, createdAt: '2026-12-24', note: '114 dB @ 1 kHz' }).text, 'dB SPL (calibrator, 114 dB @ 1 kHz) · 2026-12-24');
});

test('a status without a number falls back to dBFS (never a made-up SPL)', () => {
  const r = splReading(slm({ splStatus: 'provisional', spl: null }), 'ls');
  assert.equal(r.spl, false); assert.equal(r.unit, 'dBFS(A)');
});

test('SPL warnings: engine texts, sentence-cased', () => {
  assert.deepEqual(splWarningLines(['mic-gain-unknown', 'x'], { 'mic-gain-unknown': "the mic's gain setting is not in the device label" }),
    ["The mic's gain setting is not in the device label.", 'x']);
});

test('calibrator check record (§10.2.1 v1.159): validates; method calibrator, kDb and note', async () => {
  const V = await import('../../../src/ui/state/splverify.js');
  assert.equal(V.rewVerdict, undefined, 'the REW comparison is gone');
  const micCal = { serial: '0000001', sha256: 'a'.repeat(64) };
  const cal = V.buildSplVerification({ micCal, input: { label: 'x', channel: 1 }, kDb: 113.2, id: 'v2', note: '94 dB @ 1 kHz', now: new Date('2026-12-23T21:00:00Z') });
  assert.deepEqual([cal.method, cal.kDb, cal.note, cal.calSha256, cal.inputChannel, cal.createdAt], ['calibrator', 113.2, '94 dB @ 1 kHz', 'a'.repeat(64), 1, '2026-12-23T21:00:00.000Z']);
  assert.throws(() => V.buildSplVerification({ micCal: { serial: null, sha256: 'nothex' }, input: { label: 'x', channel: 0 }, kDb: 1, id: 'v' }), /invalid SPL verification/);
});

test('calibrator check (AE): tone frequency and stability', async () => {
  const V = await import('../../../src/ui/state/splverify.js');
  const f = [200, 250, 315, 400, 500, 630, 800, 1000, 1250];
  assert.equal(V.calibratorToneHz(f, [-90, -90, -90, -90, -90, -90, -60, -20, -55]), 1000);
  assert.equal(V.calibratorToneHz(f, [-90, -25, -60, -90, -90, -90, -90, -90, -90]), 250);
  assert.equal(V.calibratorToneHz(f, [-90, -90, -90, -90, -30, -90, -90, -90, -90]), null, '500 Hz is no calibrator tone');
  assert.equal(V.toneStable([-20.1, -20.0, -19.95, -20.05]), true);
  assert.equal(V.toneStable([-20.5, -20.0, -19.6]), false);
  assert.equal(V.toneStable([-20]), false, 'too few samples');
});

test('DIN 15905-5 preset (§10.2.1): limits only against verified SPL; margin, warn within 3 dB, above limit with text', async () => {
  const { dinLimitLines, splReading } = await import('../../../src/ui/state/spl.js');
  const slm = (status, laeq30, lcpeak, partial = false) => ({ splStatus: status, leqT: { 30: { dbfs: -40, partial } }, peak: -10,
    spl: { levelDb: 90, leqDb: 90, lcpeakDb: lcpeak, leqT: { 30: { db: laeq30, partial } } } });
  const prov = dinLimitLines(slm('provisional', 92.6, 120));
  assert.deepEqual(prov.map((l) => l.state), ['needs-spl', 'needs-spl']);
  assert.equal(prov[0].text, '≤ 99 dB(A) LAeq,30 · limits need a calibrated SPL');
  const ok = dinLimitLines(slm('verified', 92.6, 120));
  assert.equal(ok[0].text, '≤ 99 dB(A) LAeq,30 · LAeq,30 −6.4 dB to limit'); assert.equal(ok[0].state, 'ok');
  assert.equal(dinLimitLines(slm('verified', 97.5, 120))[0].state, 'warn');
  const over = dinLimitLines(slm('verified', 100.2, 136));
  assert.equal(over[0].text, '≤ 99 dB(A) LAeq,30 · LAeq,30 +1.2 dB above limit'); assert.equal(over[1].state, 'error');
  assert.equal(dinLimitLines(slm('verified', 90, 120, true))[0].partial, true);
  const r = splReading(slm('provisional', 92.6, 120), 'leq30', { weighting: 'A' });
  assert.deepEqual([r.value, r.unit, r.dbfs], [92.6, '≈ dB(A)', -40]);
});

test('ux-spec v1.159: a record from the removed REW flow is not honoured (≈ from the cal file); a calibrator record is', async () => {
  const { honouredCal } = await import('../../../src/ui/state/splverify.js');
  const { loudnessState } = await import('../../../src/ui/state/loudness.js');
  const base = { id: 'c', sha256: 'a'.repeat(64), sensFactorDb: -1.4 };
  const rew = { ...base, splVerified: { method: 'rew', sigma: 1, createdAt: '2026-12-23' } };
  const cal = { ...base, splVerified: { method: 'calibrator', kDb: 113, createdAt: '2026-12-24' } };
  assert.equal(honouredCal(rew).splVerified, undefined);
  assert.equal(rew.splVerified.method, 'rew', 'the stored record itself is left as it is');
  assert.equal(honouredCal(cal), cal); assert.equal(honouredCal(null), null);
  assert.equal(loudnessState({ micCal: rew }).chip, '≈ from your cal file');
  assert.equal(loudnessState({ micCal: cal }).chip, 'checked with a calibrator');
});

test('ux-spec v1.172: Z wide shows as (Z wide) in the unit; the peak stays C', () => {
  const s = { ls: -40, leq: -41, peak: -20, splStatus: 'provisional', spl: { levelDb: 60, leqDb: 59, lcpeakDb: 80 } };
  assert.equal(splReading(s, 'ls', { weighting: 'Zwide' }).unit, '≈ dB(Z wide)');
  assert.equal(splReading({ ...s, splStatus: null, spl: null }, 'ls', { weighting: 'Zwide' }).unit, 'dBFS(Z wide)');
  assert.equal(splReading(s, 'peak', { weighting: 'Zwide' }).unit, '≈ dB(C)');
});
