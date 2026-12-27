import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deepMerge, modifiedPaths, resolveParams, fingerprint, preRingSummary, fnv } from '../../../src/ui/services/design.js';
import { makeSession } from '../../../src/ui/services/session.js';
import { makePositions } from '../../../src/ui/services/measure.js';
import { LRSUB } from './fixtures.js';
import { topologyFromChannels } from '../../../src/contracts/session.js';

const presets = JSON.parse(readFileSync(new URL('../../../src/design/presets.json', import.meta.url)));

test('deepMerge replaces arrays, merges objects, does not mutate', () => {
  const a = { x: { y: 1, z: [1, 2] } }, b = { x: { z: [3] } };
  assert.deepEqual(deepMerge(a, b), { x: { y: 1, z: [3] } });
  assert.deepEqual(a, { x: { y: 1, z: [1, 2] } });
});

test('modified paths ignore session-derived fields', () => {
  const p = deepMerge(structuredClone(presets.dj), { target: { shelfDb: 8 }, measurementIds: ['x'] });
  assert.deepEqual(modifiedPaths(presets.dj, p), ['target.shelfDb']);
});

test('resolveParams: uncalibrated consent is dropped once a cal is set (QE pass 4)', () => {
  const s = { ...makeSession('t', undefined, { channels: LRSUB }), positions: makePositions() };
  const ms = { a: { id: 'a', positionId: 'P1', status: 'ok' } };
  const v = { template: 'dj', label: 'DJ', overrides: {}, allowUncalibrated: true };
  assert.equal(resolveParams(v, presets.dj, s, ms).allowUncalibrated, true);
  s.setup.micCalId = 'C1';
  assert.equal(resolveParams(v, presets.dj, s, ms).allowUncalibrated, false);
});

test('resolveParams: included ok measurements, channels, cal, cluster tags → bass positions', () => {
  const s = { ...makeSession('t', undefined, { channels: LRSUB }), positions: makePositions() };
  s.positions[6].excluded = true;
  s.setup.micCalId = 'C1';
  const ms = { a: { id: 'a', positionId: 'P1', status: 'ok' }, b: { id: 'b', positionId: 'P6', status: 'ok' }, c: { id: 'c', positionId: 'P7', status: 'ok' }, d: { id: 'd', positionId: 'P2', status: 'invalid' } };
  const p = resolveParams({ template: 'dj', label: 'DJ', overrides: { crossover: { fcHz: 180 } } }, presets.dj, s, ms);
  assert.deepEqual(p.measurementIds, ['a', 'b']);
  assert.equal(p.crossover.fcHz, 180);
  assert.equal(p.micCalId, 'C1'); assert.equal(p.allowUncalibrated, false);
  assert.deepEqual(p.channels.map((c) => c.role), ['L', 'R', 'Sub']);
  assert.deepEqual(Object.keys(p.weighting.bass.positions), ['P1']);
  assert.deepEqual(Object.keys(p.weighting.positions).sort(), ['P1', 'P6']);
  assert.equal(p.preset, 'dj');
  assert.equal(fingerprint(p, ms), fingerprint(structuredClone(p), ms));
  assert.notEqual(fingerprint(p, ms), fingerprint({ ...p, crossover: { ...p.crossover, fcHz: 200 } }, ms));
});

test('pre-ringing summary picks the worst channel; fnv is stable', () => {
  const s = preRingSummary({ preRinging: { L: { preEnergy30msDb: -40, onsetMs: -100 }, Sub: { preEnergy30msDb: -20, onsetMs: -180 }, system: {} } });
  assert.equal(s.role, 'Sub');
  assert.equal(preRingSummary({ preRinging: null }), null);
  assert.equal(fnv('abc'), fnv('abc'));
});

test('resolveParams writes the variant phases into topology edges, keeping fc/order (architecture §11.2)', () => {
  const s = { ...makeSession('t', undefined, { channels: LRSUB }), positions: makePositions() };
  s.setup.topology = { edges: [{ id: 'xo', kind: 'crossover', fcHz: 200, order: 4, phase: 'zero' }, { id: 'hp-22', kind: 'protect-hp', fcHz: 22, order: 8, phase: 'zero' }, { id: 'lp', kind: 'protect-lp', fcHz: 20000 }] };
  const p = resolveParams({ template: 'dj-lowlatency', label: 'x', overrides: {} }, presets['dj-lowlatency'], s, {});
  const e = Object.fromEntries(p.topology.edges.map((x) => [x.id, x]));
  assert.equal(e['hp-22'].phase, presets['dj-lowlatency'].subHighpass.phase);
  assert.equal(e.xo.phase, presets['dj-lowlatency'].crossover.phase);
  assert.equal(e.xo.fcHz, 200); assert.equal(e['hp-22'].order, 8); assert.equal(e.lp.phase, undefined);
  assert.equal(s.setup.topology.edges[1].phase, 'zero', 'session not mutated');
});

test('issueText maps design codes to plain text; unknown codes keep only the raw line', async () => {
  const { issueText } = await import('../../../src/ui/services/design.js');
  const a = issueText('alignment-band-empty: 2 at 200 Hz: only 0.31 oct of the alignment band', { nameOf: () => 'Sub' });
  assert.equal(a.code, 'alignment-band-empty'); assert.match(a.text, /manually/);
  assert.equal(issueText('ValueError: band-empty-stimulus-hp: driver 0 L band 20–60 Hz').code, 'band-empty-stimulus-hp');
  const u = issueText('some-future-code: x');
  assert.equal(u.code, 'some-future-code'); assert.equal(u.text, 'Design message (some-future-code). Details in the tooltip.');
});

test('alignableDrivers: topology → non-reference drivers by id; legacy → the sub by its projection id (B\')', async () => {
  const { alignableDrivers } = await import('../../../src/ui/services/design.js');
  const topo = { inputs: [{ id: 'iL', refDriver: 'dL' }, { id: 'iR', refDriver: 'dR' }], drivers: [{ id: 'dL', name: 'L', out: 0 }, { id: 'dR', name: 'R', out: 1 }, { id: 'dS', name: 'Sub', out: 2 }] };
  assert.deepEqual(alignableDrivers({ setup: { topology: topo } }).map((d) => d.key), ['dS']);
  assert.deepEqual(alignableDrivers({ setup: { channels: [{ role: 'L', kind: 'main', out: 0 }, { role: 'Sub', kind: 'sub', out: 2 }] } }).map((d) => d.key), ['drv-3']);
});

test('M3/M4: ap-validation-failed → plain template with rounded numbers; card subtitle says LF phase correction off', async () => {
  const { issueText, variantSubtitle } = await import('../../../src/ui/services/design.js');
  const raw = 'ap-validation-failed (error-too-large): component c0: self roll-off model not confirmed (GD error 30.7 % > 10 %, [18.20813719614425, 24.76306658675618] Hz); phase correction off (F-86a). Use an override/profile.';
  assert.match(issueText(raw).text.replace(/\u2009/g, ' '), /^LF phase correction is off for this variant: the sub's roll-off model couldn't be confirmed \(group-delay error 31 % at 18–25 Hz, limit 10 %\)\. Use a roll-off profile/);
  assert.deepEqual(variantSubtitle('dj', { warnings: [raw] }), { text: 'linear phase · LF phase correction off', warn: true });
  assert.deepEqual(variantSubtitle('dj', { warnings: [] }), { text: 'linear phase + LF phase correction', warn: false });
});

test('US-003: averaging summary shows the used positions, the head cluster and whether it is usable', async () => {
  const { averagingSummary } = await import('../../../src/ui/services/design.js');
  const s = { ...makeSession('t', undefined, { channels: LRSUB }), positions: makePositions() };
  const ms = Object.fromEntries(['P1', 'P2', 'P3', 'P6'].map((id) => [id, { id, positionId: id, status: 'ok' }]));
  const a = averagingSummary(s, ms);
  assert.deepEqual(a.used.map((p) => p.id), ['P1', 'P2', 'P3', 'P6']);
  assert.deepEqual(a.cluster.map((p) => p.id), ['P1', 'P2', 'P3']);
  assert.equal(a.hasMlp, true); assert.equal(a.clusterUsable, true);
  assert.equal(averagingSummary(s, { P1: ms.P1, P6: ms.P6 }).clusterUsable, false);
});

test('ap-validation-failed with reason stimulus-hp and no numbers: no "nan", no empty parenthesis', async () => {
  const { issueText } = await import('../../../src/ui/services/design.js');
  const t = issueText('ap-validation-failed (stimulus-hp): component c0: self roll-off model not confirmed (GD error nan % > 10 %, None Hz); phase correction off (F-86a).').text;
  assert.match(t, /valid band doesn.t reach low enough \(stimulus limit\)\. Use a roll-off profile/);
  assert.doesNotMatch(t, /nan|None|\(\)/);
});

test('§10.2.3: export state never / current / older than the design', async () => {
  const { exportState } = await import('../../../src/ui/services/design.js');
  const d = { id: 'D1', result: { createdAt: '2026-12-23T10:00:00Z' } };
  assert.equal(exportState(d, []).state, 'never');
  assert.equal(exportState(d, [{ designId: 'D1', createdAt: '2026-12-23T10:05:00Z' }]).state, 'current');
  assert.equal(exportState(d, [{ designId: 'D1', createdAt: '2026-12-23T09:00:00Z' }, { designId: 'D2', createdAt: '2026-12-23T11:00:00Z' }]).state, 'older');
});

test('BUG-042: manual-alignment keys that match no driver of the params topology are reported, matched ones are not', async () => {
  const { unmatchedAlignment } = await import('../../../src/ui/services/design.js');
  const { issueText } = await import('../../../src/ui/services/design.js');
  const p = { topology: { drivers: [{ id: 'drv-1' }, { id: 'drv-3' }] }, alignment: { manual: { 'drv-3': {}, Ghost: {} } } };
  const w = unmatchedAlignment(p);
  assert.deepEqual(w, ['alignment-manual-unmatched: Ghost matches no driver of the routing']);
  const it = issueText(w[0], { nameOf: (x) => x, fs: 48000 });
  assert.equal(it.code, 'alignment-manual-unmatched');
  assert.equal(it.sev, 'warning');
  assert.match(it.text, /“Ghost”.*ignores it/);
  assert.equal(it.action.kind, 'manual-alignment');
  assert.deepEqual(unmatchedAlignment(null), []);
});

test('resetParam prunes containers it leaves empty (no stray alignment.manual {} → not "modified", same fingerprint)', async () => {
  const { createDesignService } = await import('../../../src/ui/services/design.js');
  const { createStore, initialState } = await import('../../../src/ui/state/store.js');
  const st = createStore({ ...initialState(), designs: { D1: { id: 'D1', overrides: { target: { shelfDb: 6 } } } }, design: { ...initialState().design, history: {} } });
  const svc = createDesignService({ store: st, db: null, toast: () => {}, loadClient: async () => ({}) });
  svc.setParam('D1', 'alignment.manual.ghost', { delaySamples: 1, polarity: 1 });
  assert.deepEqual(st.get().designs.D1.overrides.alignment, { manual: { ghost: { delaySamples: 1, polarity: 1 } } });
  svc.resetParam('D1', 'alignment.manual.ghost');
  assert.deepEqual(st.get().designs.D1.overrides, { target: { shelfDb: 6 } });
});

test('§13.3 predictionKeyFor: topology results by the input routing to the driver; legacy results by role', async () => {
  const { predictionKeyFor } = await import('../../../src/ui/services/design.js');
  const r = { params: { topology: { routes: [{ input: 'in-L', driver: 'drv-1' }, { input: 'in-L', driver: 'drv-3' }, { input: 'in-R', driver: 'drv-3' }] } },
    curves: { predicted: { P1: { 'in-L': new Float32Array(1), 'in-R': new Float32Array(1) } } } };
  assert.equal(predictionKeyFor(r, 'P1', 'drv-1', 'L'), 'in-L');
  assert.equal(predictionKeyFor(r, 'P1', 'drv-3', 'Sub'), 'in-L');
  assert.equal(predictionKeyFor(r, 'P2', 'drv-1', 'L'), null);
  const legacy = { params: {}, curves: { predicted: { P1: { 'L+Sub': 1, 'R+Sub': 1 } } } };
  assert.equal(predictionKeyFor(legacy, 'P1', 'drv-2', 'R'), 'R+Sub');
});

test('US-011: fingerprint is the contracts inputsFingerprint incl. the setup hash; renames never make a design stale', async () => {
  const { inputsFingerprint, setupHash } = await import('../../../src/contracts/dependencies.js');
  const { sessionSetupHash } = await import('../../../src/ui/services/design.js');
  const s = { ...makeSession('t', undefined, { channels: LRSUB }), positions: makePositions() };
  s.setup.sampleRate = 48000; s.setup.micCalId = 'C1';
  const ms = { a: { id: 'a', positionId: 'P1', engineVersion: 'e1' } };
  const p = { measurementIds: ['a'], crossover: { fcHz: 100 } };
  const fp = fingerprint(p, ms, s);
  const topo = topologyFromChannels(s.setup.channels, s.setup.timingRefOut);
  assert.equal(fp, inputsFingerprint(p, { a: 'e1' }, setupHash({ topology: topo, sampleRate: 48000, micCalId: 'C1' })), 'one implementation');
  const renamed = structuredClone(s); renamed.setup.channels[0].name = 'Left top'; renamed.setup.outputNames = { 0: 'amp A' };
  assert.equal(fingerprint(p, ms, renamed), fp, 'a rename invalidates nothing');
  const trimmed = structuredClone(s); trimmed.setup.channels[0].trimDb = -3;
  assert.equal(fingerprint(p, ms, trimmed), fp, 'a trim change does not either (architect §13.4: the trim is divided out of H, so the ladder\'s own trims never make a design stale)');
  const rate = structuredClone(s); rate.setup.sampleRate = 96000;
  assert.notEqual(sessionSetupHash(rate), sessionSetupHash(s));
  assert.notEqual(fingerprint(p, { a: { ...ms.a, engineVersion: 'e2' } }, s), fp, 'a new engine version does');
});

test('US-011: renaming a driver never makes a design stale (names are stripped from params.topology for the fingerprint)', () => {
  const presets = JSON.parse(readFileSync(new URL('../../../src/design/presets.json', import.meta.url), 'utf8'));
  const s = { ...makeSession('t', undefined, { channels: structuredClone(LRSUB) }), positions: makePositions() };
  const v = { template: 'dj', label: 'DJ', overrides: {} };
  const p1 = resolveParams(v, presets.dj, s, {});
  const s2 = structuredClone(s); s2.setup.channels[0].name = 'Left top';
  const p2 = resolveParams(v, presets.dj, s2, {});
  assert.equal(fingerprint(p1, {}, s), fingerprint(p2, {}, s2));
  const s3 = structuredClone(s); s3.setup.channels[0].trimDb = -2;
  assert.equal(fingerprint(resolveParams(v, presets.dj, s3, {}), {}, s3), fingerprint(p1, {}, s), 'a trim change does not either (architect §13.4)');
});

test('§10.2.3 Status tile: statusLines texts, links, problems first; designChangeWhat', async () => {
  const { statusLines, designChangeWhat } = await import('../../../src/ui/state/selectors.js');
  const now = Date.parse('2026-12-23T10:00:00Z');
  const ok = statusLines({ sampleRate: 48000, cal: true, ladder: { state: 'ok', at: '2026-12-23T09:52:00Z' }, variant: { id: 'v1', label: 'DJ', latencyMs: 500 },
    design: { state: 'current' }, exportState: { state: 'current' }, roomNoise: { at: '2026-12-23T09:48:00Z' }, nowMs: now });
  assert.deepEqual(ok.map((l) => l.key), ['output', 'rate', 'ladder', 'variant', 'design', 'export', 'noise'], 'spec order when all is fine');
  assert.equal(ok[0].text, '○ Output off · strict · cap −35');
  assert.match(ok[1].text, /^48\s000 Hz · Cal ✓$/u);
  assert.equal(ok[2].text, 'Ladder ✓', 'no time limit on a ladder (owner, 2026-12-25)');
  assert.match(ok[3].text, /^Variant DJ · latency 500/);
  assert.equal(ok[6].text, 'Room noise ✓ 12 min ago');
  assert.deepEqual(ok[3].go, { route: 'design', designId: 'v1' });
  const bad = statusLines({ cal: false, ladder: { state: 'stale' }, design: { state: 'stale', what: 'crossover' }, exportState: { state: 'older' }, roomNoise: null, nowMs: now });
  assert.deepEqual(bad.slice(0, 5).map((l) => l.text), ['audio closed · Cal ! none', '↻ ladder out of date', 'Design ↻ out of date (crossover)', 'Export ↻ files older than design', 'Room noise ! not recorded']);
  assert.deepEqual(bad[0].go, { route: 'setup', section: 'mic' });
  const old = statusLines({ roomNoise: { at: '2026-12-23T09:00:00Z' }, nowMs: now }).find((l) => l.key === 'noise');
  assert.equal(old.text, 'Room noise ↻ older than 30 min');
  const playing = statusLines({ band: { label: 'Level ladder Main L', checked: true, levelDbfs: -50, perOut: [{}], stepText: 'step 1' }, playingKind: 'ladder', nowMs: now }).find((l) => l.key === 'output');
  assert.equal(playing.text, '● PLAYING · Level ladder Main L · −50.0 dBFS (step 1)');
  assert.deepEqual(playing.go, { route: 'setup', section: 'safety' });
  assert.equal(designChangeWhat({ crossover: { fcHz: 100 }, target: 1 }, { crossover: { fcHz: 120 }, target: 1 }), 'crossover');
  assert.equal(designChangeWhat({ a: 1 }, { a: 1 }), 'setup changed');
});
