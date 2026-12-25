// E-80 (engine-spec v1.41, D-052, architecture §13.1): dB SPL from the cal file — display only. Pure Node; no audio.
// v1.109/v1.121 (BUG-101): S_nom = −26.9897 for every gain (REW's dBFSAt94dBSPL convention; v1.121 dropped the v1.110
// 1:1 shift: the Sens Factor already contains the internal gain); G = the header AGain (or a user-entered gain) only sets
// the status; v1.116: no gain stated → 18 dB assumed as REW does ('gain-assumed-18'); G ≠ 18 → 'provisional-gain'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMicCal, splCalibration, calibratorK, calDbAt, sha256Hex, SPL_WARNING_TEXTS, micGainFromLabel, SPL_NOMINAL_SENS_DBFS, splNominalSensDbfs } from '../../../src/engine/cal.js';
import { SoundLevelMeter } from '../../../src/engine/live/slm.js';
import { LiveCore } from '../../../src/engine/live/live.js';
import { NoiseEstimator } from '../../../src/engine/roomnoise.js';
import { validateMicCal, validateSplVerification } from '../../../src/contracts/session.js';

const fs = 48000;
const calText = (sf, extra = '', at1k = 0.05) => `"Sens Factor =${sf}dB, SERNO: 7161942"\n${extra}` +
  [10, 20, 50, 100, 200, 500, 850, 1000, 2000, 5000, 10000, 20000].map((f) => `${f} ${f === 1000 ? at1k : f === 850 ? 0.05 : 0.1}`).join('\n');
const AG18 = '"AGain: 18dB"\n';
async function cal(sf = -1.378, extra = AG18, at1k = 0.05) {
  const text = calText(sf, extra, at1k), c = parseMicCal(text, '7161942.txt');
  return { ...c, id: 'c1', text, sha256: await sha256Hex(text) };
}
const IN = { label: 'Umik-1  Gain: 18dB', channel: 0 };
// v1.122: a calibrator is the only verification method; 'rew' records (older sessions) are built explicitly where needed
const ver = (c, o = {}) => ({ schemaVersion: 1, id: 'v1', calSerial: c.serial, calSha256: c.sha256, inputDeviceLabel: IN.label, inputChannel: 0, micGainDb: 18, method: 'calibrator', kDb: 120, createdAt: '2026-12-23T12:00:00Z', ...o });
const rewVer = (c, o = {}) => ver(c, { method: 'rew', kDb: undefined, sigma: 1, ...o });

test('E-80 v1.109 provisional (AGain 18): L_SPL = L_E01 + 3.01 + 94 − S_nom − σ·SensFactor − cal(1 kHz), S_nom = −26.9897', async () => {
  assert.ok(Math.abs(SPL_NOMINAL_SENS_DBFS - (-30 + 10 * Math.log10(2))) < 1e-12 && Math.abs(SPL_NOMINAL_SENS_DBFS + 26.9897) < 1e-4);
  const c = await cal();
  assert.equal(c.sensFactorDb, -1.378); assert.equal(c.againDb, 18);
  const s = splCalibration(c, { input: IN });
  assert.equal(s.status, 'provisional'); assert.equal(s.sigma, 1); assert.equal(s.gainDb, 18);
  assert.ok(Math.abs(s.offsetDb - (10 * Math.log10(2) + 94 + 26.9897 + 1.378 - calDbAt(c, 1000))) < 1e-4);
  assert.ok(Math.abs(s.offsetDb + calDbAt(c, 1000) - 125.378) < 1e-3, `${s.offsetDb}`);
  assert.ok(Math.abs(s.offsetCalibratedDb - s.offsetDb - calDbAt(c, 1000)) < 1e-12);
  // a non-normalised file: cal(1 kHz) = 2 dB is subtracted (AE: always)
  const c2 = await cal(-1.378, AG18, 2);
  assert.ok(Math.abs(splCalibration(c2).offsetDb - (s.offsetDb + calDbAt(c, 1000) - 2)) < 1e-9);
  // no Sens Factor / no cal → dBFS only
  const noSf = { ...c, sensFactorDb: null };
  assert.equal(splCalibration(noSf).offsetDb, null); assert.equal(splCalibration(noSf).status, 'no-sensitivity');
  assert.equal(splCalibration(null).offsetDb, null);
});

// the dBFS (sine reference, E-01 + 3.01) a 94 dB SPL 1 kHz tone reads with this calibration: REW's dBFSAt94dBSPL
const dbfsAt94 = (s, c) => 94 - s.offsetDb - calDbAt(c, 1000) + 10 * Math.log10(2);

test('E-80 v1.109/v1.121 synthetic headers: SensFactor −2.000 / AGain 18 → dBFSAt94 −28.9897 (REW); AGain 0 / 12 → NOT shifted (the same −26.99 as 18), provisional-gain', async () => {
  const c18 = await cal(-2, AG18), s18 = splCalibration(c18, { input: IN });
  assert.equal(s18.status, 'provisional');
  assert.ok(Math.abs(dbfsAt94(s18, c18) - (-28.9897)) < 1e-4, `${dbfsAt94(s18, c18)}`);
  // the sign: a less sensitive unit (more negative SensFactor) reads LOWER dBFS at 94 → a larger offset (σ = +1, as REW)
  const c05 = await cal(-0.5, AG18);
  assert.ok(Math.abs(dbfsAt94(splCalibration(c05, { input: IN }), c05) - (-27.4897)) < 1e-4);
  assert.ok(splCalibration(c18, { input: IN }).offsetDb > splCalibration(c05, { input: IN }).offsetDb);
  // v1.121: the Sens Factor already contains the mic's internal gain → S_nom = −26.9897 for every AGain; only the status differs
  const c0x18 = await cal(0, `"AGain: 18dB"\n`), s0x18 = splCalibration(c0x18, { input: IN });
  for (const G of [0, 12, 24]) {
    const c = await cal(0, `"AGain: ${G}dB"\n`), s = splCalibration(c, { input: { ...IN, label: `Umik-1  Gain: ${G}dB` } });
    assert.equal(s.status, 'provisional-gain', `AGain ${G}`); assert.equal(s.gainDb, G);
    assert.ok(Math.abs(dbfsAt94(s, c) - -26.9897) < 1e-4, `AGain ${G}: ${dbfsAt94(s, c)}`);
    assert.ok(Math.abs(s.offsetDb - s0x18.offsetDb) < 1e-12, `AGain ${G}: the same offset as AGain 18`);
    assert.ok(Math.abs(splNominalSensDbfs(G) - SPL_NOMINAL_SENS_DBFS) < 1e-12);
    assert.deepEqual([...s.warnings], []);
  }
  assert.equal(s0x18.status, 'provisional');
});

test("E-80 v1.116: no AGain in the header → the nominal 18 dB assumed as REW does: 'provisional' + info 'gain-assumed-18'; a user-entered gain overrides", async () => {
  const c = await cal(-1.378, '');
  assert.equal(c.againDb, null);
  const s = splCalibration(c, { input: IN }), ref = splCalibration(await cal(), { input: IN });
  assert.equal(s.status, 'provisional'); assert.equal(s.gainDb, 18);
  assert.deepEqual([...s.infos], ['gain-assumed-18']); assert.deepEqual([...s.warnings], []);
  assert.ok(SPL_WARNING_TEXTS['gain-assumed-18']);
  assert.ok(Math.abs(s.offsetDb - ref.offsetDb) < 1e-12, 'the same as AGain 18');
  assert.deepEqual([...ref.infos], [], 'a stated AGain 18: no info');
  const u18 = splCalibration(c, { input: IN, userGainDb: 18 });
  assert.equal(u18.status, 'provisional'); assert.deepEqual([...u18.infos], []);
  const u0 = splCalibration(c, { input: { ...IN, label: 'Umik-1  Gain: 0dB' }, userGainDb: 0 });
  assert.equal(u0.status, 'provisional-gain'); assert.ok(Math.abs(u0.offsetDb - ref.offsetDb) < 1e-12, 'v1.121: a user gain 0 dB → no shift either');
  assert.equal(splCalibration({ ...c, userGainDb: 0 }, { input: { ...IN, label: 'Umik-1  Gain: 0dB' } }).status, 'provisional-gain', 'stored on the cal');
  // the header wins over a user entry
  assert.equal(splCalibration(await cal(-1.378, '"AGain: 12dB"\n'), { input: IN, userGainDb: 18 }).gainDb, 12);
});

test('E-80 v1.116 acceptance: the committed fixture tests/fixtures/mic/7161942.txt (no AGain) → dBFS at 94 dB SPL = REW\'s dBFSAt94dBSPL −28.3677 within 0.001 dB', async () => {
  const text = readFileSync(new URL('../../../tests/fixtures/mic/7161942.txt', import.meta.url), 'utf8');
  const c = { ...parseMicCal(text, '7161942.txt'), id: 'f', text, sha256: await sha256Hex(text) };
  assert.equal(c.againDb, null);
  const s = splCalibration(c, { input: IN });
  assert.equal(s.status, 'provisional'); assert.deepEqual([...s.infos], ['gain-assumed-18']);
  const at94 = dbfsAt94(s, c);
  assert.ok(Math.abs(at94 - (-28.3677)) < 0.001, `${at94.toFixed(4)} vs REW −28.3677`);
});

test("E-80 v1.117: an AGain line present but unreadable (\"AGain =abc\", \"AGain =99dB\") → 'unsupported-gain' unless a user gain; no Sens Factor → 'no-sensitivity'", async () => {
  for (const hdr of ['"AGain =abc"\n', '"AGain =99dB"\n']) {
    const c = await cal(-1.378, hdr), s = splCalibration(c, { input: IN });
    assert.equal(s.status, 'unsupported-gain', hdr); assert.equal(s.offsetDb, null); assert.equal(s.offsetCalibratedDb, null);
    assert.deepEqual([...s.warnings], ['mic-gain-unsupported']); assert.deepEqual([...s.infos], []);
    const u = splCalibration(c, { input: IN, userGainDb: 18 });
    assert.equal(u.status, 'provisional', `${hdr}: a user gain overrides`); assert.ok(Number.isFinite(u.offsetDb));
  }
  assert.ok(SPL_WARNING_TEXTS['mic-gain-unsupported']);
  assert.equal((await cal(-1.378, '"AGain =abc"\n')).againUnreadable, true);
  assert.equal((await cal(-1.378, AG18)).againUnreadable, undefined);
  const noSf = splCalibration({ ...(await cal()), sensFactorDb: null }, { input: IN });
  assert.equal(noSf.status, 'no-sensitivity'); assert.equal(noSf.offsetDb, null);
  assert.equal(splCalibration(null).status, null, 'no cal at all: null');
});

test('E-80 v1.42 mic gain: G_dev from the label vs G_cal = the AGain — match → no warning; mismatch/unknown → warning, never compensated', async () => {
  assert.equal(micGainFromLabel('Umik-1  Gain: 18dB'), 18); assert.equal(micGainFromLabel('UMIK-2 Gain: -6.5 dB'), -6.5); assert.equal(micGainFromLabel('USB Audio'), null);
  const c = await cal(), base = splCalibration(c, { input: IN });
  assert.deepEqual([...base.warnings], [], 'Gain 18 dB, AGain 18 → normal');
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

test('E-80 v1.122: a stored REW verification (older sessions) no longer counts: provisional with the formula K, info rew-check-retired', async () => {
  const c = await cal(), none = splCalibration(c, { input: IN });
  for (const sigma of [1, -1]) {
    const r = splCalibration({ ...c, splVerified: rewVer(c, { sigma }) }, { input: IN });
    assert.equal(r.status, 'provisional', `σ ${sigma}`); assert.equal(r.sigma, none.sigma);
    assert.ok(Math.abs(r.offsetDb - none.offsetDb) < 1e-12, `σ ${sigma}: the formula K, the stored σ is not used`);
    assert.deepEqual([...r.infos], ['rew-check-retired']); assert.deepEqual([...r.warnings], []);
  }
  assert.ok(SPL_WARNING_TEXTS['rew-check-retired']);
  const g12 = await cal(-1.378, '"AGain: 12dB"\n');                           // at another gain: the gain status, not verified
  const r12 = splCalibration({ ...g12, splVerified: rewVer(g12, { micGainDb: 12 }) }, { input: { ...IN, label: 'Umik-1  Gain: 12dB' } });
  assert.equal(r12.status, 'provisional-gain'); assert.ok(r12.infos.includes('rew-check-retired'));
  assert.deepEqual(validateSplVerification(rewVer(c)).errors, [], 'older records still load');
  assert.equal(validateMicCal({ ...c, splVerified: rewVer(c) }).ok, true);
});

test('E-80 splVerified: calibrator K, bound to cal sha + serial AND input label + channel; any mismatch → ignored + warning', async () => {
  const c = await cal();
  assert.deepEqual(validateSplVerification(ver(c)).errors, []);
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
  assert.ok(validateSplVerification(rewVer(c, { sigma: 2 })).errors.length);           // a malformed old REW record is still refused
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
