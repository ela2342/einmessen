// T1 tests for src/store/export-filters.js (architecture §6 v1.1: group/per-driver layouts, generic gains, tap check,
// export record; US-005, A9, A11, A12).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFilterZip, planFiles, gainsStatement, validateTaps, sharedDrivers, PLAYBACK_CONDITIONS, ExportError, namedWarning } from '../../../src/store/export-filters.js';
import { readZip } from '../../../src/store/zip.js';
import { decodeWav } from '../../../src/store/wav.js';
import { mulberry32 } from '../../lib/rng.js';

// small, cut-only taps: a delayed half-amplitude impulse with a little noise (max gain < 0 dB)
const taps = (n, seed) => { const u = mulberry32(seed); const t = Float32Array.from({ length: n }, () => (u() - 0.5) * 1e-5); t[Math.floor(n / 2)] = 0.5; return t; };
const filt = (out, role, seed, n = 57600, rate = 48000) => ({ out, role, taps: taps(n, seed), sampleRate: rate, preDelaySamples: n / 2, extraDelaySamples: role === 'Sub' ? 44 : 0, lengthSamples: n });

function design({ pass = true, filters, label = 'DJ' } = {}) {
  const fs = filters || [filt(0, 'L', 1), filt(1, 'R', 2), filt(2, 'Sub', 3)];
  return {
    id: 'D1', sessionId: 'S1', label, template: 'dj',
    params: { preset: 'dj', measurementIds: ['M1', 'M2'], channels: [{ out: 0, role: 'L', kind: 'main' }, { out: 1, role: 'R', kind: 'main' }, { out: 2, role: 'Sub', kind: 'sub' }, { out: 3, role: 'C', kind: 'main' }] },
    result: {
      params: { preset: 'dj', measurementIds: ['M1', 'M2'], allowUncalibrated: true, weighting: { positions: { P1: 1, P2: 1 } } },
      createdAt: '2026-12-22T13:00:00Z', positions: ['P1', 'P2'], micCal: null, filters: fs,
      latencyMs: { L: 600, R: 600, Sub: 600.917 }, latencyMaxMs: 600.917, makeupDb: 4.5,
      alignment: { subDelaySamples: 44, subDelayMs: 0.9166, polarity: -1, lossDb: 0.4, worstDb: 1.2, lossNoAlignDb: 3.1 },
      checks: { cutOnlyPass: pass, cutOnlyTrimDb: 0, maxGainDb: { L: -6, R: -6, Sub: -6 } }, warnings: [],
    },
  };
}
const session = { id: 'S1', name: 'Club Köln', setup: { channels: [
  { out: 0, role: 'L', kind: 'main', name: 'L', group: 'Mains', chainGainDb: -27, trimDb: 0 },
  { out: 1, role: 'R', kind: 'main', name: 'R', group: 'Mains', chainGainDb: -27, trimDb: 0 },
  { out: 2, role: 'Sub', kind: 'sub', name: 'Sub', group: 'Sub', chainGainDb: -25, trimDb: -2 },
  { out: 3, role: 'C', kind: 'main', name: 'C', group: 'Mains', chainGainDb: null, trimDb: 0 }] } };
const measurements = [{ id: 'M1', positionId: 'P1', take: 1, createdAt: 'a' }, { id: 'M2', positionId: 'P2', take: 2, createdAt: 'b' }, { id: 'M9', positionId: 'P9', createdAt: 'c' }];

test('group layout: one WAV per Setup group (output order), bit-identical taps, meta per §6, export record', async () => {
  const d = design();
  const { blob, name, files, meta, record } = await buildFilterZip(d, { session, measurements, appVersion: '0.1.0', subFeed: 'average', date: new Date('2026-12-22T14:00:00Z'), newId: () => 'E1' });
  assert.equal(name, 'einmessen_Club_Koln_DJ.zip');
  assert.deepEqual(files, ['FIR_DJ_Mains.wav', 'FIR_DJ_Sub.wav', 'meta.json', 'README.txt']);
  const z = readZip(await blob.arrayBuffer());
  const mains = decodeWav(z.get('FIR_DJ_Mains.wav')), sub = decodeWav(z.get('FIR_DJ_Sub.wav'));
  assert.equal(mains.channels.length, 2); assert.equal(sub.channels.length, 1); assert.equal(mains.sampleRate, 48000);
  const bits = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  assert.deepEqual(bits(mains.channels[0]), bits(d.result.filters[0].taps), 'ch1 = L');
  assert.deepEqual(bits(mains.channels[1]), bits(d.result.filters[1].taps), 'ch2 = R');
  const m = JSON.parse(new TextDecoder().decode(z.get('meta.json')));
  assert.equal(m.template, 'dj'); assert.equal(m.sampleRate, 48000); assert.match(m.designFingerprint, /^[0-9a-f]{64}$/);
  assert.deepEqual(m.generator, { app: 'einmessen', appVersion: '0.1.0', gitCommit: null, gitDirty: null, designVersion: d.result.designVersion ?? null, engineVersions: [], stimulusVersions: [] }, 'architecture §6, replaces appVersion');
  assert.equal(m.appVersion, undefined);
  assert.match(new TextDecoder().decode(z.get('README.txt')), /Made with einmessen 0\.1\.0;/);
  assert.match(new TextDecoder().decode(z.get('README.txt')), /Measured at trim Sub −2\.0 dB \(for information; the filters don't assume it\)\./);
  assert.deepEqual(m.latencyMs, { 0: 600, 1: 600, 2: 600.917 });
  assert.equal(m.files[0].group, 'Mains'); assert.match(m.files[0].sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(m.files[0].channels.map((c) => [c.index, c.driverId, c.driverName, c.out]), [[1, '0', 'L', 0], [2, '1', 'R', 1]]);
  assert.equal(m.files[1].channels[0].extraDelaySamples, 44);
  assert.deepEqual(m.measurements.map((x) => [x.id, x.take]), [['M1', 1], ['M2', 2]]);
  assert.equal(m.allowUncalibrated, true); assert.equal(m.gains.carriedByFiles.makeupApplied, false);
  assert.deepEqual(m.conditions, PLAYBACK_CONDITIONS);
  assert.deepEqual(record, { schemaVersion: 1, id: 'E1', sessionId: 'S1', designId: 'D1', designFingerprint: m.designFingerprint, createdAt: '2026-12-22T14:00:00.000Z',
    files: m.files.map((f) => ({ name: f.name, sha256: f.sha256 })) });
  const readme = new TextDecoder().decode(z.get('README.txt'));
  assert.match(readme, /SAFETY:/); assert.match(readme, /Feed Sub with the sum L \+ R/);
});

test('generic gains: routing (shared driver: sum vs average, +6.02 dB), makeup, chain + trim, rate, latency', () => {
  const g = gainsStatement(design(), session, { subFeed: 'average', files: [{ name: 'F.wav', channels: [{ latencyMs: 600 }] }] });
  const kinds = g.playbackMustProvide.map((x) => x.kind);
  assert.deepEqual(kinds, ['routing', 'routing', 'routing', 'makeup', 'chain', 'chain', 'chain', 'rate', 'latency']);
  const subR = g.playbackMustProvide.find((x) => x.kind === 'routing' && x.driverId === '2');
  assert.ok(Math.abs(subR.gainDb - 6.0206) < 1e-3); assert.match(subR.text, /averages its 2 inputs.*\+6\.02 dB/);
  assert.equal(gainsStatement(design(), session, { subFeed: 'sum' }).playbackMustProvide.find((x) => x.driverId === '2').gainDb, 0);
  const chainSub = g.playbackMustProvide.find((x) => x.kind === 'chain' && x.driverId === '2');
  assert.equal(chainSub.gainDb, -25); assert.equal(chainSub.trimDb, undefined, 'architect §13.4: the trim is no filter assumption'); assert.doesNotMatch(chainSub.text, /trim/);
  assert.equal(g.playbackMustProvide.find((x) => x.kind === 'chain' && x.driverId === '3'), undefined, 'no chain gain → no chain entry');
  assert.throws(() => gainsStatement(design(), session), (e) => e.code === 'sub-feed-required', 'no silent default');
  const mainsOnly = design({ filters: [filt(0, 'L', 1, 100), filt(1, 'R', 2, 100)] });
  assert.equal(sharedDrivers(mainsOnly, session).length, 0);
  assert.doesNotThrow(() => gainsStatement(mainsOnly, session));
  assert.ok(!JSON.stringify(g).includes('REAPER'));
});

test('routing statements come from design.result.routing.summing when present (single source)', () => {
  const d = design(); d.result.routing = { summing: [{ driverId: '0', inputs: [{ input: 'L', gainDb: 0 }] }, { driverId: '1', inputs: [{ input: 'R', gainDb: 0 }] },
    { driverId: '2', inputs: [{ input: 'L', gainDb: -3 }, { input: 'R', gainDb: -3 }, { input: 'C', gainDb: -3 }] }] };
  const r = gainsStatement(d, session, { subFeed: 'average' }).playbackMustProvide.find((x) => x.driverId === '2');
  assert.match(r.text, /L × 10\^\(-3\/20\) \+ R × 10\^\(-3\/20\) \+ C × 10\^\(-3\/20\)/);
  assert.ok(Math.abs(r.gainDb - 20 * Math.log10(3)) < 1e-9);
});

test('blocked unless cut-only AND the tap re-validation pass', async () => {
  await assert.rejects(buildFilterZip(design({ pass: false }), { session, subFeed: 'sum' }), (e) => e instanceof ExportError && e.code === 'cut-only');
  const boost = design(); boost.result.filters[0].taps[28800] = 1.5;   // +3.5 dB: the checks say pass, the taps don't
  await assert.rejects(buildFilterZip(boost, { session, subFeed: 'sum' }), (e) => e.code === 'cut-only' && /max gain .* > 0\.0 dB/.test(e.message));
  const nan = design(); nan.result.filters[1].taps[5] = NaN;
  await assert.rejects(buildFilterZip(nan, { session, subFeed: 'sum' }), (e) => /non-finite/.test(e.message));
  assert.equal(validateTaps(new Float32Array(48000 * 2 + 1), 48000).ok, false, '> 2.0 s refused');
  const t = new Float32Array(64); t[3] = 1; assert.ok(Math.abs(validateTaps(t, 48000).maxGainDb) < 1e-9, 'unit impulse = 0 dB passes');
});

test('per-driver layout, name clashes refused, session rate', async () => {
  const p = planFiles(design(), { layout: 'per-driver', session });
  assert.deepEqual(p.files.map((f) => f.name), ['FIR_DJ_L.wav', 'FIR_DJ_R.wav', 'FIR_DJ_Sub.wav']);
  const clash = { ...session, setup: { channels: session.setup.channels.map((c) => (c.out === 1 ? { ...c, name: 'L' } : c)) } };
  assert.throws(() => planFiles(design(), { layout: 'per-driver', session: clash }), (e) => e.code === 'name-clash' && /FIR_DJ_L\.wav/.test(e.message));
  const gclash = { ...session, setup: { channels: session.setup.channels.map((c) => (c.out === 2 ? { ...c, group: 'Mains!' } : c.out < 2 ? { ...c, group: 'Mains?' } : c)) } };
  assert.throws(() => planFiles(design(), { layout: 'group', session: gclash }), (e) => e.code === 'name-clash');
  const d96 = design({ filters: [filt(0, 'L', 1, 1000, 96000), filt(1, 'R', 2, 1000, 96000)] });
  const { blob } = await buildFilterZip(d96, { session });
  assert.equal(decodeWav(readZip(await blob.arrayBuffer()).get('FIR_DJ_Mains.wav')).sampleRate, 96000);
  const mixed = design({ filters: [filt(0, 'L', 1, 1000, 96000), filt(1, 'R', 2, 1000, 48000)] });
  await assert.rejects(buildFilterZip(mixed, { session }), (e) => e.code === 'bad-filter');
  assert.throws(() => planFiles(design(), { layout: 'tops-sub', session }), (e) => e.code === 'bad-layout');
});

test('filter export ignores DesignResult.diagnostics', async () => {
  const d = design(); d.result.diagnostics = { mask: new Uint8Array(2) };
  const { blob } = await buildFilterZip(d, { session, subFeed: 'sum' });
  assert.ok(!new TextDecoder().decode(readZip(await blob.arrayBuffer()).get('meta.json')).includes('diagnostics'));
});

test('legacy groups tops/sub keep the old file names (FIR_EA_Tops.wav); missing group → Mains/Sub', async () => {
  const { groupName } = await import('../../../src/store/export-filters.js');
  assert.equal(groupName('tops', 'main'), 'Tops'); assert.equal(groupName('sub', 'sub'), 'Sub');   // BUG-079: generic title-case, no list of rig names
  assert.equal(groupName('fills', 'main'), 'Fills'); assert.equal(groupName('Delay line', 'main'), 'Delay line');
  assert.equal(groupName(undefined, 'main'), 'Mains'); assert.equal(groupName('', 'sub'), 'Sub'); assert.equal(groupName(' Fills ', 'main'), 'Fills');
  const legacy = { ...session, setup: { channels: session.setup.channels.map((c) => ({ ...c, group: c.kind === 'sub' ? 'sub' : 'tops' })) } };
  assert.deepEqual(planFiles(design({ label: 'EA' }), { session: legacy }).files.map((f) => f.name), ['FIR_EA_Tops.wav', 'FIR_EA_Sub.wav']);
});

test('meta.allowUncalibrated is the design-time state: false once the design used a cal (QE pass 4)', async () => {
  const d = design(); d.result.micCal = { sha256: 'ab'.repeat(32) };
  const { meta } = await buildFilterZip(d, { session, subFeed: 'sum' });
  assert.equal(meta.allowUncalibrated, false);
});

test('meta.micCal names the cal the design used (result.micCal), even when no cal record is passed', async () => {
  const d = design(); d.result.micCal = { id: 'C1', sha256: 'cd'.repeat(32) };
  const a = (await buildFilterZip(d, { session, subFeed: 'sum' })).meta.micCal;
  assert.deepEqual(a, { name: null, serial: null, sha256: 'cd'.repeat(32) });
  const b = (await buildFilterZip(d, { session, subFeed: 'sum', micCal: { id: 'C1', name: 'UMIK-1', serial: '700', sha256: 'cd'.repeat(32) } })).meta.micCal;
  assert.deepEqual(b, { name: 'UMIK-1', serial: '700', sha256: 'cd'.repeat(32) });
});

test('BUG-043: a pre-topology design without routing is marked routingSource assumed-legacy in meta and README; topology designs are not', async () => {
  const d = design();
  const { blob, meta } = await buildFilterZip(d, { session, measurements, appVersion: '0.1.0', subFeed: 'average', date: new Date('2026-12-22T14:00:00Z'), newId: () => 'E1' });
  assert.equal(meta.routingSource, 'assumed-legacy');
  const readme = new TextDecoder().decode(readZip(await blob.arrayBuffer()).get('README.txt'));
  assert.match(readme, /routingSource: assumed-legacy.*ASSUMED/);
  assert.match(readme, /Latency: L 600 ms, R 600 ms/, 'README names drivers, not ids');
  const t = { inputs: [{ id: 'in-L', name: 'L' }, { id: 'in-R', name: 'R' }], drivers: [], edges: [], speakers: [],
    routes: [{ input: 'in-L', driver: '0', gainDb: 0 }, { input: 'in-R', driver: '1', gainDb: 0 }, { input: 'in-L', driver: '2', gainDb: 0 }, { input: 'in-R', driver: '2', gainDb: 0 }] };
  const d2 = design(); d2.result.params.topology = t;
  const r2 = await buildFilterZip(d2, { session, measurements, appVersion: '0.1.0', subFeed: 'average', date: new Date('2026-12-22T14:00:00Z'), newId: () => 'E2' });
  assert.equal(r2.meta.routingSource, 'topology');
  assert.doesNotMatch(new TextDecoder().decode(readZip(await r2.blob.arrayBuffer()).get('README.txt')), /assumed-legacy/);
});

test('architect §6: the export fingerprint ignores the generator block (a new release or commit never makes an unchanged design look stale)', async () => {
  const opts = { session, measurements, subFeed: 'average', date: new Date('2026-12-22T14:00:00Z'), newId: () => 'E1' };
  const a = await buildFilterZip(design(), { ...opts, appVersion: '0.1.0', gitCommit: 'aaa', gitDirty: false });
  const b = await buildFilterZip(design(), { ...opts, appVersion: '0.2.0', gitCommit: 'bbb', gitDirty: true });
  assert.equal(a.meta.designFingerprint, b.meta.designFingerprint);
  assert.notDeepEqual(a.meta.generator, b.meta.generator);
});

test('BUG-110: the README names drivers in the design warnings too, never drv-N; meta.json keeps the warnings raw', async () => {
  const filt = (out, driver, n = 4800) => { const t = new Float32Array(n); t[n / 2] = 0.5; return { out, role: driver, driver, taps: t, sampleRate: 48000, preDelaySamples: n / 2, extraDelaySamples: 0, lengthSamples: n }; };
  const topology = { inputs: [{ id: 'in-1', name: 'L', refDriver: 'drv-1' }, { id: 'in-2', name: 'R', refDriver: 'drv-2' }],
    drivers: [{ id: 'drv-1', name: 'Main L', out: 0 }, { id: 'drv-2', name: 'Main R', out: 1 }, { id: 'drv-3', name: 'Sub', out: 2 }],
    routes: [{ input: 'in-1', driver: 'drv-1' }, { input: 'in-2', driver: 'drv-2' }, { input: 'in-1', driver: 'drv-3' }, { input: 'in-2', driver: 'drv-3' }] };
  const warnings = ['alignment-low-snr: drv-3 at 200 Hz: SNR_β(1/12 oct) < 20 dB over 47 % of the alignment band',
    'level-outlier: driver drv-3 level -44.7 dB is > 6 dB from the component median -38.5 dB (F-82)', 'positions-recommended: 3 positions'];
  const d = { id: 'D1', label: 'DJ', template: 'dj', params: { preset: 'dj', topology },
    result: { params: { preset: 'dj', topology, allowUncalibrated: true }, filters: [filt(0, 'drv-1'), filt(1, 'drv-2'), filt(2, 'drv-3')],
      latencyMs: { 'drv-1': 50, 'drv-2': 50, 'drv-3': 50 }, latencyMaxMs: 50, makeupDb: 2,
      checks: { cutOnlyPass: true, cutOnlyTrimDb: 0, maxGainDb: { 'drv-1': -6, 'drv-2': -6, 'drv-3': -6 } }, warnings } };
  const s = { id: 'S1', name: 'S', setup: { channels: [{ out: 0, name: 'Main L' }, { out: 1, name: 'Main R' }, { out: 2, name: 'Sub' }], topology } };
  const z = await buildFilterZip(d, { session: s, subFeed: 'sum', layout: 'per-driver', date: new Date('2026-12-25T12:00:00Z'), newId: () => 'E1' });
  const files = readZip(await z.blob.arrayBuffer()), td = new TextDecoder();
  const readme = td.decode(files.get('README.txt'));
  assert.ok(!/\bdrv-\d+\b/.test(readme), readme.split('\n').filter((l) => /drv-\d/.test(l)).join('\n'));
  const wl = readme.split('\n'), at = wl.indexOf('Warnings:');                    // UX: a heading, then one warning per line
  assert.ok(at >= 0, 'a Warnings: heading');
  assert.deepEqual(wl.slice(at + 1, at + 4), ['- alignment-low-snr: "Sub" at 200 Hz: SNR_β(1/12 oct) < 20 dB over 47 % of the alignment band',
    '- level-outlier: driver "Sub" level -44.7 dB is > 6 dB from the component median -38.5 dB (F-82)', '- positions-recommended: 3 positions']);
  const none = await buildFilterZip({ ...d, result: { ...d.result, warnings: [] } }, { session: s, subFeed: 'sum', layout: 'per-driver', date: new Date('2026-12-25T12:00:00Z'), newId: () => 'E2' });
  assert.ok(!td.decode(readZip(await none.blob.arrayBuffer()).get('README.txt')).includes('Warnings'), 'no Warnings section without warnings');
  assert.deepEqual(JSON.parse(td.decode(files.get('meta.json'))).warnings, warnings, 'meta.json: raw, as the design wrote them');
});

test('BUG-110: namedWarning replaces whole ids only (quoted names), longer ids first, in one pass', () => {
  const drivers = [{ driverId: 'drv-tops', name: 'Tops' }, { driverId: 'drv-tops-l', name: 'Left top' }, { driverId: 'drv-1', name: 'Main (L)' }];
  assert.equal(namedWarning('drv-tops-l and drv-tops; drv-10 stays; xdrv-1 and drv-1x stay; drv-1.', drivers),
    '"Left top" and "Tops"; drv-10 stays; xdrv-1 and drv-1x stay; "Main (L)".');
  assert.equal(namedWarning({ code: 'x', message: 'driver drv-1 low' }, drivers), 'driver "Main (L)" low');
  assert.equal(namedWarning('drv-9 unknown', drivers), 'drv-9 unknown');
  assert.equal(namedWarning('$& drv-1', [{ driverId: 'drv-1', name: '$1 odd' }]), '$& "$1 odd"', 'no replacement patterns in names');
  // UX code note: a name that contains another driver's id is not rewritten again (one pass)
  assert.equal(namedWarning('drv-1 then drv-2', [{ driverId: 'drv-1', name: 'drv-2 copy' }, { driverId: 'drv-2', name: 'Sub' }]), '"drv-2 copy" then "Sub"');
});

test('D-065 black box: the feed lines name outputs/channels, never driver ids; F-87a make-up "not proposed"', () => {
  const design = { result: { filters: [{ role: 'drv-1', driver: 'drv-1', out: 0, sampleRate: 48000 }, { role: 'drv-2', driver: 'drv-2', out: 1, sampleRate: 48000 }], routing: { summing: [] },
    makeupDb: null, warnings: [{ code: 'makeup-implausible', message: 'x' }] } };
  const lines = gainsStatement(design, { setup: { channels: [] } }).playbackMustProvide;
  const feeds = lines.filter((l) => l.kind === 'routing').map((l) => l.text);
  assert.deepEqual(feeds, ['Feed Output 1 with its own channel from your playback system.', 'Feed Output 2 with its own channel from your playback system.']);
  assert.ok(feeds.every((t) => !/drv-/.test(t)));
  const named = gainsStatement(design, { setup: { channels: [{ out: 0, name: 'Main L' }], outputNames: { 1: 'Main R amp' } } }).playbackMustProvide.filter((l) => l.kind === 'routing').map((l) => l.text);
  assert.deepEqual(named, ['Feed Main L with its own channel from your playback system.', 'Feed Main R amp with its own channel from your playback system.']);
  const mk = lines.find((l) => l.kind === 'makeup');
  assert.equal(mk.gainDb, null); assert.equal(mk.text, 'Make-up gain: none proposed. The filters would lower the midrange by more than 12 dB; check the levels of the outputs before adding gain by hand.');
});
