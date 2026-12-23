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
  assert.equal(r.badge.text, '≈ dB SPL (from the cal file, not yet verified)');
  assert.equal(r.badge.tip, 'term.spl-estimate');
  const p = splReading(slm({ splStatus: 'provisional', spl: { levelDb: 78.4, leqDb: 77, lcpeakDb: 99.8 } }), 'peak', { weighting: 'A' });
  assert.equal(p.unit, '≈ dB(C)', 'LCpeak is always C-weighted');
});

test('verified: no ≈, badge names the method and date', () => {
  const s = slm({ splStatus: 'verified', spl: { levelDb: 80.1, leqDb: 79, lcpeakDb: 101 } });
  const r = splReading(s, 'leq', { weighting: 'C', verified: { method: 'rew', sigma: 1, createdAt: '2026-12-23T20:00:00Z' } });
  assert.deepEqual([r.value, r.unit, r.approx], [79, 'dB(C)', false]);
  assert.equal(r.badge.text, 'dB SPL (verified against REW, ±1 dB) · 2026-12-23');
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

test('SPL verification logic (§10.2.1): pass / sign flip / deviation; second round ≥ 5 dB lower; record validates', async () => {
  const V = await import('../../../src/ui/state/splverify.js');
  const sf = -1.378;   // the UMIK-1 fixture's Sens Factor
  assert.equal(V.rewVerdict({ einDb: 80.3, rewDb: 80.0, sigma: 1, sensFactorDb: sf }).kind, 'pass');
  const flip = V.rewVerdict({ einDb: 82.75, rewDb: 80.0, sigma: 1, sensFactorDb: sf });   // Δ = +2.75 ≈ −2σ·sf (spec: "Δ ≈ +2.8")
  assert.deepEqual([flip.kind, flip.sigma], ['flip', -1]);
  assert.ok(Math.abs(V.einForSigma(82.75, { provisionalSigma: 1, sigma: -1, sensFactorDb: sf }) - 79.994) < 0.01, 'the flipped σ explains Δ');
  assert.equal(V.rewVerdict({ einDb: 77.25, rewDb: 80.0, sigma: 1, sensFactorDb: sf }).kind, 'deviation', 'the other direction is not a sign error');
  assert.equal(V.rewVerdict({ einDb: 84, rewDb: 80, sigma: 1, sensFactorDb: sf }).kind, 'deviation');
  assert.match(V.rewVerdictText({ kind: 'pass', delta: 0.2 }), /^✓ verified \(Δ \+0\.2 dB\)$/);
  assert.match(V.rewVerdictText({ kind: 'deviation', delta: -4 }), /^Deviation −4\.0 dB — please report it/);
  assert.equal(V.secondRoundLevelOk(-35, -40), true); assert.equal(V.secondRoundLevelOk(-35, -38), false);
  const micCal = { serial: '7161942', sha256: 'a'.repeat(64) };
  const rec = V.buildSplVerification({ micCal, input: { label: 'Umik-1  Gain: 18dB', channel: 0 }, micGainDb: 18, method: 'rew', sigma: -1, id: 'v1', now: new Date('2026-12-23T21:00:00Z') });
  assert.deepEqual([rec.method, rec.sigma, rec.calSha256, rec.inputChannel, rec.createdAt], ['rew', -1, 'a'.repeat(64), 0, '2026-12-23T21:00:00.000Z']);
  assert.throws(() => V.buildSplVerification({ micCal: { serial: null, sha256: 'nothex' }, input: { label: 'x', channel: 0 }, method: 'rew', sigma: 1, id: 'v' }), /invalid SPL verification/);
  const cal = V.buildSplVerification({ micCal, input: { label: 'x', channel: 1 }, method: 'calibrator', kDb: 113.2, id: 'v2', note: '94 dB @ 1 kHz' });
  assert.equal(cal.kDb, 113.2); assert.equal(cal.note, '94 dB @ 1 kHz');
});

test('SPL verification (AE additions): linearity 0.3 dB between rounds; calibrator tone frequency and stability', async () => {
  const V = await import('../../../src/ui/state/splverify.js');
  assert.deepEqual(V.linearityCheck(0.2, -0.05).ok, true);
  const bad = V.linearityCheck(0.4, -0.2);
  assert.equal(bad.ok, false); assert.ok(Math.abs(bad.d - 0.6) < 1e-9);
  assert.match(V.linearityText(0.6), /^The two checks differ by 0\.6 dB \(more than 0\.3 dB\)\. Most likely the two 10 s readings/);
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
  assert.equal(prov[0].text, '≤ 99 dB(A) LAeq,30 · limits need verified SPL');
  const ok = dinLimitLines(slm('verified', 92.6, 120));
  assert.equal(ok[0].text, '≤ 99 dB(A) LAeq,30 · LAeq,30 −6.4 dB to limit'); assert.equal(ok[0].state, 'ok');
  assert.equal(dinLimitLines(slm('verified', 97.5, 120))[0].state, 'warn');
  const over = dinLimitLines(slm('verified', 100.2, 136));
  assert.equal(over[0].text, '≤ 99 dB(A) LAeq,30 · LAeq,30 +1.2 dB above limit'); assert.equal(over[1].state, 'error');
  assert.equal(dinLimitLines(slm('verified', 90, 120, true))[0].partial, true);
  const r = splReading(slm('provisional', 92.6, 120), 'leq30', { weighting: 'A' });
  assert.deepEqual([r.value, r.unit, r.dbfs], [92.6, '≈ dB(A)', -40]);
});
