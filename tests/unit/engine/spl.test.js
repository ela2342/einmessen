// E-80 (engine-spec v1.41, D-052, architecture §13.1): dB SPL from the cal file — display only. Pure Node; no audio.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMicCal, splCalibration, calibratorK, calDbAt, sha256Hex, SPL_WARNING_TEXTS, micGainFromLabel } from '../../../src/engine/cal.js';
import { SoundLevelMeter } from '../../../src/engine/live/slm.js';
import { LiveCore } from '../../../src/engine/live/live.js';
import { NoiseEstimator } from '../../../src/engine/roomnoise.js';
import { validateMicCal, validateSplVerification } from '../../../src/contracts/session.js';

const fs = 48000;
const calText = (sf, extra = '', at1k = 0.05) => `"Sens Factor =${sf}dB, SERNO: 7161942"\n${extra}` +
  [10, 20, 50, 100, 200, 500, 850, 1000, 2000, 5000, 10000, 20000].map((f) => `${f} ${f === 1000 ? at1k : f === 850 ? 0.05 : 0.1}`).join('\n');
async function cal(sf = -1.378, extra = '', at1k = 0.05) {
  const text = calText(sf, extra, at1k), c = parseMicCal(text, '7161942.txt');
  return { ...c, id: 'c1', text, sha256: await sha256Hex(text) };
}
const IN = { label: 'Umik-1  Gain: 18dB', channel: 0 };
const ver = (c, o = {}) => ({ schemaVersion: 1, id: 'v1', calSerial: c.serial, calSha256: c.sha256, inputDeviceLabel: IN.label, inputChannel: 0, micGainDb: 18, method: 'rew', sigma: 1, createdAt: '2026-12-23T12:00:00Z', ...o });

test('E-80 provisional: L_SPL = L_E01 + 3.01 + 94 + 18 − σ·SensFactor − cal(1 kHz), σ = +1 (7161942: + 116.39 − cal(1k))', async () => {
  const c = await cal();
  assert.equal(c.sensFactorDb, -1.378); assert.equal(c.againDb, null);
  const s = splCalibration(c, { input: IN });
  assert.equal(s.status, 'provisional'); assert.equal(s.sigma, 1);
  assert.ok(Math.abs(s.offsetDb - (10 * Math.log10(2) + 94 + 18 + 1.378 - calDbAt(c, 1000))) < 1e-12);
  assert.ok(Math.abs(s.offsetDb + calDbAt(c, 1000) - 116.39) < 0.005, `${s.offsetDb}`);
  assert.ok(Math.abs(s.offsetCalibratedDb - s.offsetDb - calDbAt(c, 1000)) < 1e-12);
  // a non-normalised file: cal(1 kHz) = 2 dB is subtracted (AE: always)
  const c2 = await cal(-1.378, '', 2);
  assert.ok(Math.abs(splCalibration(c2).offsetDb - (s.offsetDb + calDbAt(c, 1000) - 2)) < 1e-9);
  // no Sens Factor / no cal → dBFS only
  const noSf = { ...c, sensFactorDb: null };
  assert.equal(splCalibration(noSf).offsetDb, null); assert.equal(splCalibration(noSf).status, null);
  assert.equal(splCalibration(null).offsetDb, null);
});

test('E-80 v1.42 mic gain: G_dev from the label vs G_cal = AGain ?? 18 dB — match → no warning; mismatch/unknown → warning, never compensated', async () => {
  assert.equal(micGainFromLabel('Umik-1  Gain: 18dB'), 18); assert.equal(micGainFromLabel('UMIK-2 Gain: -6.5 dB'), -6.5); assert.equal(micGainFromLabel('USB Audio'), null);
  const c = await cal(), base = splCalibration(c, { input: IN });
  assert.deepEqual([...base.warnings], [], 'owner mic: Gain 18 dB, no AGain → normal');
  const mis = splCalibration(c, { input: { ...IN, label: 'Umik-1  Gain: 0dB' } });
  assert.equal(mis.status, 'provisional'); assert.deepEqual([...mis.warnings], ['mic-gain-mismatch']); assert.equal(mis.offsetDb, base.offsetDb, 'no compensation');
  const unk = splCalibration(c, { input: { ...IN, label: 'USB Audio' } });
  assert.deepEqual([...unk.warnings], ['mic-gain-unknown']);
  const ag = await cal(-1.378, '"AGain: 12dB"\n');
  assert.equal(ag.againDb, 12);
  assert.deepEqual([...splCalibration(ag, { input: IN }).warnings], ['mic-gain-mismatch']);
  assert.deepEqual([...splCalibration(ag, { input: { ...IN, label: 'UMIK-2 Gain: 12dB' } }).warnings], []);
  for (const k of ['mic-gain-mismatch', 'mic-gain-unknown']) assert.ok(SPL_WARNING_TEXTS[k]);
  // a verification holds only at its G_dev
  const v = splCalibration({ ...c, splVerified: ver(c, { micGainDb: 12 }) }, { input: IN });
  assert.equal(v.status, 'provisional'); assert.ok(v.warnings.includes('spl-verification-other-input'));
});

test('E-80 splVerified: rew σ / calibrator K, bound to cal sha + serial AND input label + channel; any mismatch → ignored + warning', async () => {
  const c = await cal();
  assert.deepEqual(validateSplVerification(ver(c)).errors, []);
  const rew = splCalibration({ ...c, splVerified: ver(c, { sigma: -1 }) }, { input: IN });
  assert.equal(rew.status, 'verified'); assert.equal(rew.sigma, -1);
  assert.ok(Math.abs(rew.offsetDb - (splCalibration(c, { input: IN }).offsetDb - 2 * 1.378)) < 1e-9, 'the other sign: 2.76 dB less');
  const K = calibratorK({ micCal: c, calibratorDbSpl: 94, toneLevelDbfs: -21.5 });
  assert.ok(Math.abs(K - (94 - (-21.5 + 10 * Math.log10(2) - calDbAt(c, 1000)))) < 1e-12);
  const cb = splCalibration({ ...c, splVerified: ver(c, { method: 'calibrator', sigma: undefined, kDb: K }) }, { input: IN });
  assert.equal(cb.status, 'verified');
  // the tone itself reads 94 dB SPL with the verified offset (L_E01 + offset)
  assert.ok(Math.abs(-21.5 + cb.offsetDb - 94) < 1e-9, `${-21.5 + cb.offsetDb}`);
  for (const [v, input, w] of [[ver(c, { calSha256: 'f'.repeat(64) }), IN, 'spl-verification-other-cal'], [ver(c, { calSerial: 'x' }), IN, 'spl-verification-other-cal'],
                               [ver(c), { ...IN, label: 'Other' }, 'spl-verification-other-input'], [ver(c), { ...IN, channel: 1 }, 'spl-verification-other-input'], [ver(c), null, 'spl-verification-other-input']]) {
    const r = splCalibration({ ...c, splVerified: v }, { input });
    assert.equal(r.status, 'provisional'); assert.ok(r.warnings.includes(w), `${w}: ${r.warnings}`);
  }
  assert.ok(validateSplVerification(ver(c, { sigma: 2 })).errors.length);
  assert.ok(validateSplVerification(ver(c, { method: 'calibrator', kDb: NaN })).errors.length);
  assert.ok(validateMicCal({ ...c, splVerified: ver(c, { inputChannel: -1 }) }).errors.some((e) => /splVerified\.inputChannel/.test(e)));
  assert.equal(validateMicCal({ ...c, splVerified: ver(c) }).ok, true);
});

test('E-80 SLM: spl values = the dBFS values + the offset; leq10s for the LCeq readout; dBFS unchanged; no cal → spl null', () => {
  const m = new SoundLevelMeter({ fs, weighting: 'C', timeWeighting: 'S' });
  const x = new Float32Array(fs * 12); let st = 7; for (let i = 0; i < x.length; i++) { st = (st * 1103515245 + 12345) & 0x7fffffff; x[i] = 0.01 * (st / 0x7fffffff - 0.5); }
  m.push(x);
  const a = m.read(), b = m.read({ splOffsetDb: 116.3, splStatus: 'provisional', splWarnings: [] });
  for (const k of ['levelDbfs', 'leqDbfs', 'lcpeakDbfs', 'leq10sDbfs']) assert.equal(a[k], b[k], k);
  assert.equal(a.spl, null); assert.equal(a.splStatus, null);
  assert.equal(b.spl.leqDb, b.leqDbfs + 116.3); assert.equal(b.spl.leq10sDb, b.leq10sDbfs + 116.3); assert.equal(b.spl.leqT[1].db, b.leqT[1].dbfs + 116.3);
  assert.equal(b.leq10sPartial, false);
  assert.ok(Math.abs(b.leq10sDbfs - b.leqDbfs) < 0.3, 'stationary noise: Leq10s ≈ Leq');
  assert.equal(b.splStatus, 'provisional');
});

test('E-80 live core: setMicCal(cal, input) → every slm event carries spl + status; the RTA stays dBFS', async () => {
  const c = await cal(), evs = [];
  const core = new LiveCore({ fs, emit: (id, e) => evs.push(e) });
  core.subscribe(1, { layer: 'slm', weighting: 'C' });
  core.setMicCal(c, IN);
  const x = new Float32Array(4096).fill(0.001);
  for (let f = 0; f < fs; f += 4096) core.push(f, x);
  const e = evs.at(-1);
  assert.equal(e.splStatus, 'provisional'); assert.ok(Math.abs(e.splOffsetDb - splCalibration(c, { input: IN }).offsetDb) < 1e-12);
  assert.ok(Math.abs(e.spl.levelDb - e.levelDbfs - e.splOffsetDb) < 1e-9);
  core.setMicCal(null);
  for (let f = fs; f < 2 * fs; f += 4096) core.push(f, x);
  assert.equal(evs.at(-1).spl, null); assert.equal(evs.at(-1).splOffsetDb, null);
});

test('E-80 room noise: a broadband A-weighted figure from the bands; with a cal ≈ dB(A) SPL (cal applied per bin → offsetCalibrated)', async () => {
  const c = await cal();
  const x = new Float32Array(fs * 3); let st = 3; for (let i = 0; i < x.length; i++) { st = (st * 1103515245 + 12345) & 0x7fffffff; x[i] = 0.003 * (st / 0x7fffffff - 0.5); }
  const raw = new NoiseEstimator({ fs, bands: 3 }); raw.push(x); const r = raw.result();
  assert.ok(Number.isFinite(r.dbaFs) && r.dbaFs < r.dbfsRms + 0.5, `${r.dbaFs} vs ${r.dbfsRms}`);
  assert.equal(r.spl, null);
  const withCal = new NoiseEstimator({ fs, bands: 3, micCal: c, input: IN }); withCal.push(x); const w = withCal.result();
  const s = splCalibration(c, { input: IN });
  assert.ok(Math.abs(w.spl.dbA - (w.dbaFs + s.offsetCalibratedDb)) < 1e-9); assert.equal(w.spl.status, 'provisional');
});
