// T1 tests for src/store/export-filters.js (US-005, A9 export block, A11 long filters, A12 latency in meta).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFilterZip, planFiles, gainsStatement, passbandGainDb, PLAYBACK_CONDITIONS, ExportError } from '../../../src/store/export-filters.js';
import { readZip } from '../../../src/store/zip.js';
import { decodeWav } from '../../../src/store/wav.js';
import { mulberry32 } from '../../lib/rng.js';

const taps = (n, seed) => { const u = mulberry32(seed); return Float32Array.from({ length: n }, () => (u() - 0.5) * 0.1); };
const filt = (out, role, seed, n = 57600) => ({ out, role, taps: taps(n, seed), sampleRate: 48000, preDelaySamples: 24000, extraDelaySamples: role === 'Sub' ? 44 : 0, lengthSamples: n });

function design({ pass = true, filters, label = 'DJ' } = {}) {
  return {
    id: 'D1', sessionId: 'S1', label, template: 'dj',
    params: { preset: 'dj', name: 'EA', measurementIds: ['M1', 'M2'],
      channels: [{ out: 0, role: 'L', kind: 'main' }, { out: 1, role: 'R', kind: 'main' }, { out: 2, role: 'Sub', kind: 'sub' }, { out: 3, role: 'C', kind: 'main' }],
      weighting: { positions: { P1: 1, P2: 1 } }, phaseCorrection: { modelOverride: { f: new Float32Array([20, 40]), db: new Float32Array([-3, 0]) } } },
    result: {
      params: { preset: 'dj', measurementIds: ['M1', 'M2'], weighting: { positions: { P1: 1, P2: 1 } },
        phaseCorrection: { modelOverride: { f: new Float32Array([20, 40]), db: new Float32Array([-3, 0]) } } },
      createdAt: '2026-12-22T13:00:00Z', positions: ['P1', 'P2'], micCal: { id: 'C1', sha256: 'abc', orientation: 0 },
      filters: filters || [filt(0, 'L', 1), filt(1, 'R', 2), filt(2, 'Sub', 3)],
      latencyMs: { L: 500, R: 500, Sub: 500.917 }, latencyMaxMs: 500.917, makeupDb: 4.5,
      alignment: { subDelaySamples: 44, subDelayMs: 0.9166, polarity: -1, lossDb: 0.4, worstDb: 1.2, lossNoAlignDb: 3.1 },
      checks: { cutOnlyPass: pass, cutOnlyTrimDb: 0, maxGainDb: { L: -0.04, R: -0.05, Sub: -0.2 } },
      preRinging: { L: { preEnergy5msDb: -30, preEnergy30msDb: -40, prePeakDb: -50, onsetMs: -12 } },
      warnings: [],
    },
  };
}
const session = { id: 'S1', name: 'Club Köln', setup: { micOrientation: 0, channels: [
  { out: 0, role: 'L', chainGainDb: -27 }, { out: 1, role: 'R', chainGainDb: -27 }, { out: 2, role: 'Sub', chainGainDb: -25 }] } };
const measurements = [{ id: 'M1', positionId: 'P1', createdAt: 'a' }, { id: 'M2', positionId: 'P2', createdAt: 'b' }, { id: 'M9', positionId: 'P9', createdAt: 'c' }];

test('tops-sub zip: names, stereo L/R + mono sub, bit-identical 57 600 taps, meta + README', async () => {
  const d = design();
  const { blob, name, files, meta } = await buildFilterZip(d, { session, measurements, micCal: { name: 'UMIK-1', serial: '7161942' }, appVersion: '0.1.0', subFeed: 'average',
    date: new Date('2026-12-22T14:00:00Z') });
  assert.equal(name, 'einmessen_Club_Koln_DJ.zip');
  assert.deepEqual(files, ['FIR_DJ_Tops.wav', 'FIR_DJ_Sub.wav', 'meta.json', 'README.txt']);
  const z = readZip(await blob.arrayBuffer());
  const tops = decodeWav(z.get('FIR_DJ_Tops.wav')), sub = decodeWav(z.get('FIR_DJ_Sub.wav'));
  assert.equal(tops.sampleRate, 48000); assert.equal(tops.format, 'float'); assert.equal(tops.bitsPerSample, 32);
  assert.equal(tops.channels.length, 2); assert.equal(sub.channels.length, 1);
  const bits = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  assert.deepEqual(bits(tops.channels[0]), bits(d.result.filters[0].taps), 'ch1 = L');
  assert.deepEqual(bits(tops.channels[1]), bits(d.result.filters[1].taps), 'ch2 = R');
  assert.deepEqual(bits(sub.channels[0]), bits(d.result.filters[2].taps));
  const m = JSON.parse(new TextDecoder().decode(z.get('meta.json')));
  assert.deepEqual(m, JSON.parse(JSON.stringify(meta, (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v))));
  assert.equal(m.format, 'einmessen-filters'); assert.equal(m.formatVersion, 1);
  assert.deepEqual(m.latencyMs, { L: 500, R: 500, Sub: 500.917 }); assert.equal(m.latencyMaxMs, 500.917); assert.equal(m.sampleRate, 48000);
  assert.deepEqual(m.files[0].channels, [{ role: 'L', out: 0, preDelaySamples: 24000, extraDelaySamples: 0 }, { role: 'R', out: 1, preDelaySamples: 24000, extraDelaySamples: 0 }]);
  assert.equal(m.files[1].channels[0].extraDelaySamples, 44);
  assert.deepEqual(m.conditions, PLAYBACK_CONDITIONS); assert.match(m.safetyNote, /POSITIVE gains/);
  assert.equal(m.gains.subFeed, 'average');
  assert.equal(m.files[0].lengthSamples, 57600);
  assert.deepEqual(m.measurements.map((x) => x.id), ['M1', 'M2']);
  assert.deepEqual(m.micCal, { name: 'UMIK-1', serial: '7161942', sha256: 'abc', orientation: 0 });
  assert.deepEqual(m.params.phaseCorrection.modelOverride.f, [20, 40], 'typed arrays as lists');
  assert.deepEqual(m.weighting, { positions: { P1: 1, P2: 1 } });
  assert.equal(m.alignment.polarity, -1);
  const readme = new TextDecoder().decode(z.get('README.txt'));
  assert.match(readme, /Latency: L 500 ms, R 500 ms, Sub 500.917 ms \(max 500.917 ms\)/);
  assert.match(readme, /SAFETY:/); assert.match(readme, /Sub: \+6.02 dB/);
  assert.match(readme, /Cut-only check: PASS/);
  assert.match(readme, /polarity inverted/);
});

test('gains statement (AE ruling): files carry nothing positive; chain gains, make-up and sub feed for the playback side', () => {
  const g = gainsStatement(design(), session, 'average');
  assert.equal(g.carriedByFiles.makeupDb, 0);
  assert.equal(g.carriedByFiles.subPolarity, -1); assert.equal(g.carriedByFiles.subDelaySamples, 44);
  assert.deepEqual(Object.keys(g.carriedByFiles.passbandGainDb), ['L', 'R', 'Sub']);
  assert.deepEqual(g.playbackMustProvide.map((x) => [x.role, x.kind, +x.gainDb.toFixed(2)]),
    [['L', 'chain-gain', -27], ['R', 'chain-gain', -27], ['Sub', 'chain-gain', -25], ['all', 'makeup', 4.5], ['Sub', 'sub-feed', 6.02]]);
  assert.equal(gainsStatement(design(), session, 'sum').playbackMustProvide.at(-1).gainDb, 0, 'sum: explicit 0 dB entry');
  assert.throws(() => gainsStatement(design(), session), (e) => e.code === 'sub-feed-required', 'no silent default');
  const mainsOnly = design({ filters: [filt(0, 'L', 1, 100), filt(1, 'R', 2, 100)] });
  assert.equal(gainsStatement(mainsOnly, session).subFeed, null, 'no sub → no choice needed');
});

test('passband gain: impulse 0 dB, half-amplitude −6.02 dB, delayed impulse unchanged', () => {
  const imp = new Float32Array(57600); imp[24000] = 1;
  assert.ok(Math.abs(passbandGainDb(imp, 48000, [500, 2000])) < 1e-6);
  imp[24000] = 0.5;
  assert.ok(Math.abs(passbandGainDb(imp, 48000, [50, 100]) + 6.0206) < 1e-4);
});

test('export is blocked unless the cut-only check passed (D-002)', async () => {
  await assert.rejects(buildFilterZip(design({ pass: false }), { session, subFeed: 'sum' }), (e) => e instanceof ExportError && e.code === 'cut-only');
  const d = design(); delete d.result.checks;
  await assert.rejects(buildFilterZip(d, { session, subFeed: 'sum' }), (e) => e.code === 'cut-only');
  await assert.rejects(buildFilterZip({ label: 'x' }, { session }), (e) => e.code === 'no-result');
});

test('tops-sub refuses other channel sets (no silent fallback); per-channel works', async () => {
  const withC = design({ filters: [filt(0, 'L', 1, 100), filt(1, 'R', 2, 100), filt(3, 'C', 4, 100), filt(2, 'Sub', 3, 100)] });
  assert.throws(() => planFiles(withC, { layout: 'tops-sub' }), (e) => e.code === 'layout-mismatch' && /One file per channel/.test(e.message));
  const p = planFiles(withC, { layout: 'per-channel' });
  assert.deepEqual(p.files.map((f) => f.name), ['FIR_DJ_L.wav', 'FIR_DJ_R.wav', 'FIR_DJ_C.wav', 'FIR_DJ_Sub.wav']);
  const { files } = await buildFilterZip(withC, { session, layout: 'per-channel', subFeed: 'sum' });
  assert.equal(files.length, 6);
  const mainsOnly = design({ filters: [filt(0, 'L', 1, 100), filt(1, 'R', 2, 100)] });
  assert.deepEqual(planFiles(mainsOnly).files.map((f) => f.name), ['FIR_DJ_Tops.wav']);
  const uneven = design({ filters: [filt(0, 'L', 1, 100), filt(1, 'R', 2, 101), filt(2, 'Sub', 3, 100)] });
  assert.throws(() => planFiles(uneven), (e) => e.code === 'length-mismatch');
});

test('variant names are sanitised; bad filters refused', async () => {
  assert.match(planFiles(design({ label: 'Live / min φ' })).files[0].name, /^FIR_Live_min[A-Za-z0-9._-]*_Tops\.wav$/);
  assert.equal(planFiles(design({ label: '***' })).variant, 'variant');
  const bad = design(); bad.result.filters[0].lengthSamples = 1;
  await assert.rejects(buildFilterZip(bad, { session, subFeed: 'sum' }), (e) => e.code === 'bad-filter');
});

test('filter export ignores DesignResult.diagnostics', async () => {
  const d = design(); d.result.diagnostics = { mask: new Uint8Array(2) };
  const { meta, blob } = await buildFilterZip(d, { session, subFeed: 'sum' });
  const z = readZip(await blob.arrayBuffer());
  assert.ok(!new TextDecoder().decode(z.get('meta.json')).includes('diagnostics'));
  assert.ok(meta);
});
