// T1 tests for src/store/codec.js (A13 lossless session round trip, US-005).
import test from 'node:test';
import assert from 'node:assert/strict';
import { exportSession, importSession, CodecError, ID_REFERENCES, safeName } from '../../../src/store/codec.js';
import { readZip } from '../../../src/store/zip.js';
import { mulberry32 } from '../../lib/rng.js';

const f32 = (n, seed) => { const u = mulberry32(seed); return Float32Array.from({ length: n }, () => u() - 0.5); };
const f64 = (n, seed) => { const u = mulberry32(seed); return Float64Array.from({ length: n }, () => u() * 1e-3); };
const sameBits = (a, b, what) => {
  assert.equal(a.constructor, b.constructor, `${what}: type`);
  assert.deepEqual(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), new Uint8Array(b.buffer, b.byteOffset, b.byteLength), what);
};

function fixture() {
  const session = {
    schemaVersion: 1, id: 'S1', name: 'Venue 2026-12-22', createdAt: '2026-12-22T12:00:00.000Z', updatedAt: '2026-12-22T12:41:00.000Z',
    appVersion: '0.1.0',
    setup: { adapterKind: 'sim', outputLabel: 'Example Interface 16ch', inputLabel: 'Example Mic', sampleRate: 48000,
      channels: [{ out: 0, role: 'L', kind: 'main', name: 'L', group: 'tops', chainGainDb: -27, trimDb: 0 }],
      levelDbfsRms: -45, timingRefOut: 0, micCalId: 'C1', micOrientation: 0, blocks: 3 },
    safety: null,
    roomNoise: { dbfsRms: -79, spectrum: f32(31, 1), at: '2026-12-22T12:10:00.000Z' },
    positions: [{ id: 'P1', label: 'MLP', order: 0, weight: 1, bassCluster: true, isMlp: true, excluded: false, patternSlot: 0, note: '' }],
    measurementIds: ['M1', 'M2'], designIds: ['D1'], activeDesignId: 'D1',
  };
  const meas = (id, seed) => ({
    schemaVersion: 1, id, sessionId: 'S1', positionId: 'P1', createdAt: '2026-12-22T12:30:00.000Z', source: 'sim', status: 'ok',
    sampleRate: 48000, micCalId: 'C1', timeRefS: 1.2345678901234567, recording: f32(5000, seed),
    analysis: { driftPpm: 8.07, warnings: [], errors: [] },
    channels: [{ out: 0, role: 'L', kind: 'main', row: 1, ir: f32(4096, seed + 1), t0S: -0.2000000000000001, sigma2Raw: f32(2049, seed + 2),
      blocks: 3, noiseSource: 'blocks', ambientNoiseRaw: null, tPeakS: 0.0123, tOnsetS: NaN, polarity: -1, polarityConfidence: Infinity,
      lagPerBlockSamples: f32(3, seed + 3), quality: { usefulBandHz: [20, 20000], q10Db: -Infinity, grade: 'good' } }],
  });
  const design = {
    id: 'D1', sessionId: 'S1', label: 'DJ', template: 'dj', latencyBudgetMs: 20, inputsFingerprint: 'abc', note: '',
    params: { schemaVersion: 1, preset: 'dj', name: 'EA', measurementIds: ['M1', 'M2'], micCalId: 'C1',
      weighting: { positions: { P1: 1 }, bass: { enabled: false, positions: {} } } },
    result: { params: { measurementIds: ['M1', 'M2'], micCalId: 'C1' }, micCal: { id: 'C1', sha256: 'x', orientation: 0 },
      positions: ['P1'], grid: { f: f32(1070, 9) },
      filters: [{ out: 0, role: 'L', taps: f32(57600, 10), sampleRate: 48000, preDelaySamples: 24000, lengthSamples: 57600 }] },
  };
  return {
    session, measurements: [meas('M1', 20), meas('M2', 30)], designs: [design],
    micCals: [{ id: 'C1', name: 'Example Mic', serial: '0000001', sensFactorDb: -1.37, f: f64(600, 40), db: f64(600, 41), filename: 'example-mic.txt', text: '"Sens Factor =-1.37dB"', sha256: 'x' }],
    profiles: [{ id: 'R1', name: 'Tops roll-off', f: f32(100, 50), db: f32(100, 51), sourceDesignId: 'D1' }],
  };
}

test('session round trip is lossless: typed arrays bit-identical, float64 scalars, NaN/±Infinity', async () => {
  const data = fixture();
  const { blob, name, arrays } = await exportSession(data, { date: new Date('2026-12-22T13:00:00Z') });
  assert.equal(name, 'Venue_2026-12-22.einmessen.zip');
  assert.ok(arrays >= 13);
  const back = importSession(await blob.arrayBuffer(), { validate: false });
  assert.equal(back.exportedAt, '2026-12-22T13:00:00.000Z');
  assert.equal(back.idMap.size, 0);
  sameBits(back.session.roomNoise.spectrum, data.session.roomNoise.spectrum, 'roomNoise.spectrum');
  for (let i = 0; i < 2; i++) {
    const a = data.measurements[i], b = back.measurements[i];
    sameBits(b.recording, a.recording, 'recording');
    sameBits(b.channels[0].ir, a.channels[0].ir, 'ir');
    sameBits(b.channels[0].sigma2Raw, a.channels[0].sigma2Raw, 'sigma2Raw');
    assert.equal(b.timeRefS, a.timeRefS); assert.equal(b.channels[0].t0S, a.channels[0].t0S);
    assert.ok(Number.isNaN(b.channels[0].tOnsetS));
    assert.equal(b.channels[0].polarityConfidence, Infinity);
    assert.equal(b.channels[0].quality.q10Db, -Infinity);
    assert.equal(b.channels[0].ambientNoiseRaw, null);
  }
  sameBits(back.designs[0].result.filters[0].taps, data.designs[0].result.filters[0].taps, 'taps 57600');
  sameBits(back.micCals[0].f, data.micCals[0].f, 'micCal.f (f64)');
  sameBits(back.profiles[0].db, data.profiles[0].db, 'profile.db');
  // everything else structurally equal
  const strip = (d) => JSON.parse(JSON.stringify(d, (k, v) => (ArrayBuffer.isView(v) ? `${v.constructor.name}:${v.length}` : Number.isFinite(v) || typeof v !== 'number' ? v : String(v))));
  assert.deepEqual(strip(back.session), strip(data.session));
  assert.deepEqual(strip(back.measurements), strip(data.measurements));
  assert.deepEqual(strip(back.designs), strip(data.designs));
});

test('zip layout: session.json + arrays/<n>.f32|f64 with $array references', async () => {
  const { blob } = await exportSession(fixture());
  const files = readZip(await blob.arrayBuffer());
  const doc = JSON.parse(new TextDecoder().decode(files.get('session.json')));
  assert.equal(doc.format, 'einmessen-session'); assert.equal(doc.formatVersion, 1);
  assert.deepEqual(doc.measurements[0].recording, { $array: doc.measurements[0].recording.$array, length: 5000 });
  assert.match(doc.micCals[0].f.$array, /^arrays\/\d+\.f64$/);
  assert.equal(files.get(doc.measurements[0].recording.$array).length, 5000 * 4);
});

test('export without raw recordings drops only the recordings', async () => {
  const data = fixture();
  const back = importSession(await (await exportSession(data, { includeRecordings: false })).blob.arrayBuffer(), { validate: false });
  assert.equal(back.measurements[0].recording, null);
  sameBits(back.measurements[0].channels[0].ir, data.measurements[0].channels[0].ir, 'ir kept');
  assert.ok(data.measurements[0].recording instanceof Float32Array, 'input not mutated');
});

test('colliding ids get new ids and every ID_REFERENCES field is remapped', async () => {
  const data = fixture();
  const { blob } = await exportSession(data);
  let n = 0;
  const back = importSession(await blob.arrayBuffer(), { existingIds: new Set(['S1', 'M1', 'D1', 'C1', 'R1']), newId: () => `new${++n}`, validate: false });
  const m = Object.fromEntries(back.idMap);
  assert.deepEqual(Object.keys(m).sort(), ['C1', 'D1', 'M1', 'R1', 'S1']);
  const s = back.session;
  assert.equal(s.id, m.S1); assert.deepEqual(s.measurementIds, [m.M1, 'M2']); assert.deepEqual(s.designIds, [m.D1]);
  assert.equal(s.activeDesignId, m.D1); assert.equal(s.setup.micCalId, m.C1);
  for (const x of back.measurements) { assert.equal(x.sessionId, m.S1); assert.equal(x.micCalId, m.C1); }
  assert.equal(back.measurements[0].id, m.M1); assert.equal(back.measurements[1].id, 'M2');
  const d = back.designs[0];
  assert.equal(d.id, m.D1); assert.equal(d.sessionId, m.S1);
  assert.deepEqual(d.params.measurementIds, [m.M1, 'M2']); assert.equal(d.params.micCalId, m.C1);
  assert.deepEqual(d.result.params.measurementIds, [m.M1, 'M2']); assert.equal(d.result.params.micCalId, m.C1);
  assert.equal(d.result.micCal.id, m.C1);
  assert.equal(back.micCals[0].id, m.C1); assert.equal(back.profiles[0].id, m.R1); assert.equal(back.profiles[0].sourceDesignId, m.D1);
  // position ids are session-scoped: never remapped
  assert.equal(back.measurements[0].positionId, 'P1'); assert.deepEqual(d.result.positions, ['P1']);
  assert.deepEqual(Object.keys(d.params.weighting.positions), ['P1']);
  // no field outside ID_REFERENCES holds an old colliding id
  const json = JSON.stringify(back, (k, v) => (ArrayBuffer.isView(v) ? undefined : v));
  for (const old of ['"S1"', '"M1"', '"D1"', '"C1"', '"R1"']) assert.ok(!json.includes(old), `stale ${old}`);
  assert.ok(ID_REFERENCES.session.includes('setup.micCalId'));
});

test('refuses non-session files, newer formats, unsupported values', async () => {
  const { writeZip } = await import('../../../src/store/zip.js');
  const z = async (doc) => (await writeZip([{ name: 'session.json', data: JSON.stringify(doc) }])).arrayBuffer();
  assert.throws(() => importSession(new Uint8Array(50)), (e) => e instanceof CodecError && e.code === 'not-a-session');
  const other = await z({ format: 'other' });
  const newer = await z({ format: 'einmessen-session', formatVersion: 2 });
  const missing = await z({ format: 'einmessen-session', formatVersion: 1, session: { x: { $array: 'arrays/0.f32', length: 2 } } });
  assert.throws(() => importSession(other), (e) => e.code === 'not-a-session');
  assert.throws(() => importSession(newer), (e) => e.code === 'newer-format');
  assert.throws(() => importSession(missing), (e) => e.code === 'missing-array');
  const bad = fixture(); bad.measurements[0].channels[0].ir = new Int16Array(3);
  await assert.rejects(exportSession(bad), (e) => e.code === 'unsupported-array');
  await assert.rejects(exportSession({}), (e) => e.code === 'no-session');
});

test('safeName for file names', () => {
  assert.equal(safeName('Venue 2026-12-22'), 'Venue_2026-12-22');
  assert.equal(safeName('Köln / Bühne'), 'Koln_Buhne');
  assert.equal(safeName('///'), 'session');
});

test('import validates records against src/contracts and refuses damaged files', async () => {
  const data = fixture();
  data.session.setup.levelDbfsRms = -10;   // above the absolute ceiling: never accepted
  const buf = await (await exportSession(data)).blob.arrayBuffer();
  assert.throws(() => importSession(buf), (e) => e.code === 'invalid' && /levelDbfsRms/.test(e.message));
});

test('DesignResult.diagnostics is never exported (architecture §4.3), even with Uint8Array content', async () => {
  const data = fixture();
  data.designs[0].result.diagnostics = { mask: new Uint8Array([1, 0, 1]), taps64: new Float64Array(4) };
  const back = importSession(await (await exportSession(data)).blob.arrayBuffer(), { validate: false });
  assert.ok(!('diagnostics' in back.designs[0].result));
  assert.ok('diagnostics' in data.designs[0].result, 'input not mutated');
});

test('traces (§14 snapshots) are exported and imported; id/sessionId remapped on collision, driverId/positionId not', async () => {
  const data = fixture();
  const trace = { schemaVersion: 1, id: 'T1', sessionId: 'S1', kind: 'livetf', name: 'before EQ', at: '2026-12-23T12:00:00.000Z',
    source: { layer: 'tf', driverId: 'drv-1', out: 0, positionId: 'P1' }, fHz: f32(10, 70).map((v, i) => 20 * (i + 1)), db: f32(10, 71),
    phaseDeg: f32(10, 72), coherence: f32(10, 73), calibrated: false, micCalSha: null, hidden: false };
  data.traces = [trace];
  const { blob } = await exportSession(data);
  let n = 0;
  const back = importSession(await blob.arrayBuffer(), { existingIds: new Set(['S1', 'T1']), newId: () => `new${++n}`, validate: false });
  const m = Object.fromEntries(back.idMap);
  const t = back.traces[0];
  assert.equal(t.id, m.T1); assert.equal(t.sessionId, m.S1);
  assert.equal(t.source.driverId, 'drv-1'); assert.equal(t.source.positionId, 'P1');
  sameBits(t.db, trace.db, 'db'); sameBits(t.coherence, trace.coherence, 'coherence');
});

test('US-011 / D-047: positions[].activeTakeId and measurementOverrides KEYS are remapped on import', async () => {
  const data = fixture();
  data.session.positions[0].activeTakeId = 'M1';
  data.session.takeOverrides = { M1: { useUnverified: true } };
  data.designs[0].params.measurementOverrides = { M1: { useUnverified: true }, M2: { useUnverified: false } };
  data.designs[0].result.params.measurementOverrides = { M1: { useUnverified: true } };
  const { blob } = await exportSession(data);
  let n = 0;
  const back = importSession(await blob.arrayBuffer(), { existingIds: new Set(['M1']), newId: () => `new${++n}`, validate: false });
  const m = Object.fromEntries(back.idMap);
  assert.equal(back.session.positions[0].activeTakeId, m.M1);
  assert.deepEqual(back.session.takeOverrides, { [m.M1]: { useUnverified: true } }, 'session.takeOverrides keys follow the ids');
  assert.deepEqual(back.designs[0].params.measurementOverrides, { [m.M1]: { useUnverified: true }, M2: { useUnverified: false } });
  assert.deepEqual(back.designs[0].result.params.measurementOverrides, { [m.M1]: { useUnverified: true } });
});

test('architecture §6: session.json carries the generator block (versions over all designs and measurements)', async () => {
  const { readZip } = await import('../../../src/store/zip.js');
  const data = fixture();
  data.designs = (data.designs || []).map((d, i) => ({ ...d, result: { ...(d.result || {}), designVersion: `d${i}` } }));
  const { blob } = await exportSession(data, { appVersion: '0.1.0', gitCommit: 'abc1234' });
  const doc = JSON.parse(new TextDecoder().decode(readZip(await blob.arrayBuffer()).get('session.json')));
  assert.equal(doc.generator.app, 'einmessen'); assert.equal(doc.generator.appVersion, '0.1.0'); assert.equal(doc.generator.gitCommit, 'abc1234');
  assert.ok(Array.isArray(doc.generator.engineVersions) && Array.isArray(doc.generator.stimulusVersions));
  const { blob: b2 } = await exportSession(data);
  assert.equal(JSON.parse(new TextDecoder().decode(readZip(await b2.arrayBuffer()).get('session.json'))).generator.gitCommit, null);
});
