// Owner rule (2026-12-26, engine-spec v1.137 §0a, ux-spec v1.191–v1.193): a warning never stops the next step.
// #12 a pending take never blocks the next measurement (starting keeps it); #25 an invalid take can be kept, as a record;
// unverified takes are auto-kept like good ones; #30 no uncalibrated-design confirmation; #39 session download always on.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore, initialState } from '../../../src/ui/state/store.js';
import { createMeasureService, makePositions, keptToastText } from '../../../src/ui/services/measure.js';
import { makeSession } from '../../../src/ui/services/session.js';
import { resolveParams } from '../../../src/ui/services/design.js';
import { invalidTakeText } from '../../../src/ui/measurement-texts.js';
import { LRSUB } from './fixtures.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

function rig({ measurements = {}, positions = makePositions() } = {}) {
  const session = { ...makeSession('t', undefined, { channels: LRSUB }), positions, measurementIds: Object.keys(measurements) };
  const store = createStore({ ...initialState(), session, measurements });
  const rows = new Map(Object.values(measurements).map((m) => [m.id, { ...m, recording: m.hasRecording ? { x: 1 } : null }]));
  const db = { measurements: { put: async (m) => { rows.set(m.id, m); }, get: async (id) => rows.get(id), delete: async (id) => { rows.delete(id); } } };
  const toasts = [];
  const audio = { blockReason: () => null, adapter: { raw: null }, onStop: () => () => {} };
  const measure = createMeasureService({ store, audio, db, toast: (t) => toasts.push(t), getEngine: async () => null, newId: () => 'new' });
  return { store, measure, rows, toasts };
}
const pending = (store, m) => store.set((s) => ({ ...s, measure: { ...s.measure, phase: 'review', pendingResult: { measurement: m, autoKeepAt: null } } }));
const run = (over = {}) => ({ id: 'new', positionId: 'P1', status: 'ok', sampleRate: 48000, channels: [], analysis: {}, ...over });

test('#12: starting the next measurement keeps the pending take (toast), it never blocks', async () => {
  const { store, measure, toasts } = rig();
  pending(store, run());
  await measure.start('P2');   // the engine is missing here, so the start itself fails afterwards: the keep came first
  assert.equal(store.get().measure.pendingResult, null);
  assert.ok(store.get().session.measurementIds.includes('new'));
  assert.equal(toasts[0], "Kept P1. Delete it in its ⋯ menu if you don't want it.");
  assert.equal(keptToastText('P3', { take: 2, pendingHint: true }), "Kept P3 (take 2, now active). Delete it in its ⋯ menu if you don't want it.");
  assert.equal(keptToastText('P3', { record: true }), 'Kept P3 as a record (invalid, no curves).');
  assert.equal(keptToastText('P3'), 'Kept P3');
});

test('#25: an invalid take is kept as a record: stored, not the active take, no older raw data dropped', async () => {
  const old = { id: 'old', positionId: 'P1', status: 'ok', take: 1, hasRecording: true, createdAt: '2026-12-26T08:00:00Z' };
  const { store, measure, rows } = rig({ measurements: { old } });
  pending(store, run({ status: 'invalid', analysis: { errors: ['aborted'] }, createdAt: '2026-12-26T09:00:00Z' }));
  await measure.keep();
  const st = store.get();
  assert.ok(st.session.measurementIds.includes('new'), 'stored');
  assert.equal(st.session.positions.find((p) => p.id === 'P1').activeTakeId, 'old', 'the valid take stays active');
  assert.ok(rows.get('old').recording, 'the older take keeps its raw recording');
  assert.match(invalidTakeText({ analysis: { errors: ['aborted'] } }), /^✕ Measurement invalid \(.+\): it has no curves, so designs can't use it\. Redo it, or keep it as a record\.$/);
});

test('a valid take still becomes the active take when kept', async () => {
  const old = { id: 'old', positionId: 'P1', status: 'ok', take: 1, hasRecording: false };
  const { store, measure } = rig({ measurements: { old } });
  pending(store, run());
  await measure.keep();
  assert.equal(store.get().session.positions.find((p) => p.id === 'P1').activeTakeId, 'new');
});

test('static: unverified takes auto-keep; no review/spread/keep blocks; no uncalibrated confirm; session download always on', () => {
  const ms = read('src/ui/services/measure.js');
  assert.match(ms, /const allGood = m\.status === 'ok' && m\.channels\.every/, 'auto-keep does not look at "unverified"');
  const au = read('src/ui/services/audio.js');
  assert.doesNotMatch(au, /Keep or discard the last result first/);
  assert.doesNotMatch(au, /cb\.block/);
  const mv = read('src/ui/views/measure.js');
  assert.doesNotMatch(mv, /can't be kept|aria-disabled=\$\{invalid/);
  const dv = read('src/ui/views/design.js'), ds = read('src/ui/services/design.js');
  assert.doesNotMatch(dv, /allow-uncalibrated|refuses uncalibrated/);
  assert.doesNotMatch(ds, /needs-confirm/);
  const ex = read('src/ui/views/export.js');
  const dl = ex.split('\n').find((l) => l.includes('testid="download-session"'));
  assert.ok(dl && !/disabled=/.test(dl), '#39: the session download has no disabled state');
});

test('#30: without a mic cal the design params always allow an uncalibrated run', () => {
  const presets = JSON.parse(read('src/design/presets.json'));
  const s = { ...makeSession('t', undefined, { channels: LRSUB }), positions: makePositions() };
  s.setup = { ...s.setup, micCalId: null };
  const p = resolveParams({ template: 'dj', label: 'DJ', overrides: {} }, presets.dj, s, {});
  assert.equal(p.allowUncalibrated, true);
  const c = resolveParams({ template: 'dj', label: 'DJ', overrides: {} }, presets.dj, { ...s, setup: { ...s.setup, micCalId: 'cal-1' } }, {});
  assert.equal(c.allowUncalibrated, false);
});

test('ux-spec v1.192/v1.193 note texts: take warnings, ladder low confidence, design issues as warnings', async () => {
  const { measurementCodeText: T } = await import('../../../src/ui/measurement-texts.js');
  assert.match(T('input-clipping', { capture: { peakDbfs: -0.04 } }), /^! The mic input clipped \(peak \S+ dBFS\): the result has extra distortion\. Keep it if it looks fine, or lower the output level or the mic gain by about 6 dB and measure again\.$/);
  assert.match(T('drift-uncertain'), /^! einmessen couldn't measure the clock drift .* Above 10 kHz it's marked preliminary\.$/);
  assert.match(T('arrival-spread'), /^! The speakers' arrival times differ by more than 0\.5 s/);
  const cl = T('chain-louder-than-ladder', { positionId: 'P2', channels: [{ out: 0, name: 'Main L' }], analysis: { chainCheck: { 0: { deltaDb: 6.2, toleranceDb: 4 } } } });
  assert.equal(cl, "! Main L played 6.2 dB louder than the level check predicted for this level: the chain changed since the level check. Run the level check again if that wasn't intended.");
  assert.match(T('position-check-missing', { positionId: 'P3', analysis: { positionCheckMissing: [] } }), /\)\. The take is used as measured; measuring P3 again would confirm it\.$/);
  const { lowConfidenceText, LOW_CONFIDENCE_CHIP } = await import('../../../src/ui/services/ladder.js');
  assert.equal(LOW_CONFIDENCE_CHIP, '✓ confirmed · low confidence');
  assert.match(lowConfidenceText('Sub', -38.2, 'detect'), /^ⓘ Sub is confirmed at −38\.2 dBFS, with low confidence: its test signal was only weakly detected\. Measuring works/);
  assert.match(lowConfidenceText('Sub', -38.2, 'rise'), /its signal stayed too weak to check that it rises properly with the level\./);
  const { designIssue } = await import('../../../src/ui/issue-texts.js');
  const u = designIssue('uncalibrated: no mic calibration');
  assert.equal(u.sev, 'warning'); assert.match(u.text, /^No mic calibration loaded: the curves include the mic's own response/);
  const t = designIssue('cut-only-trim-excessive: 4.2 dB of trim');
  assert.equal(t.sev, 'warning'); assert.match(t.text, /^The filters needed 4\.2 dB of trim to stay cut-only, more than 3 dB/); assert.doesNotMatch(t.text, /blocked|Internal error/);
  assert.equal(designIssue('band-empty-stimulus-hp: driver drv-1 band 20–40 Hz lies below').sev, 'warning');
  assert.equal(designIssue('bass-weighting-skipped: fewer than 3').sev, 'warning');
});

test('ux-spec v1.198/v1.199: uncalibrated reason variants, level-unmatched names the drivers, trim one decimal', async () => {
  const { designIssue, UNCALIBRATED_TEXT } = await import('../../../src/ui/issue-texts.js');
  assert.equal(designIssue("uncalibrated: No mic calibration loaded: the curves include …").text, UNCALIBRATED_TEXT);
  const nl = designIssue("uncalibrated: cal-not-loaded: cal-7: No mic calibration applied: the calibration file cal-7 isn't loaded: the curves …", { calName: (id) => (id === 'cal-7' ? 'UMIK 7000001' : null) });
  assert.equal(nl.text, "The calibration file UMIK 7000001 that these measurements used isn't loaded, so the design runs without it: the curves include the mic's own response (for measurement mics usually small, mostly at the highest and lowest frequencies). Load the right mic's calibration file in Setup.");
  const mm = designIssue("uncalibrated: cal-mismatch: cal-2: No mic calibration applied: the loaded calibration cal-2 belongs to another mic (this design asks for cal-7): the curves …");
  assert.match(mm.text, /^The loaded calibration cal-2 belongs to another mic than these measurements \(they used cal-7\), so the design runs without it: /);
  const lu = designIssue('level-unmatched: c0 (drv-sub, drv-top): no driver of it has a level band the measurement could hear, …', { nameOf: (d) => ({ 'drv-sub': 'Sub', 'drv-top': 'Top' }[d]) });
  assert.match(lu.text, /^Sub \+ Top: none of its drivers could be heard in its level band .* Check the protection high-pass and the crossover in Speakers & routing\.$/);
  assert.equal(lu.sev, 'warning'); assert.equal(lu.action.kind, 'setup-speakers');
  assert.match(designIssue('cut-only-trim-excessive: -4.10 dB of trim on all channels').text, /^The filters needed 4\.1 dB of trim/);
});

test('#27 (ux-spec v1.194): a chain-gain change is a note on the take, the take stays valid and used', async () => {
  const { takeNotes, chainGainNoteText, takeValidity } = await import('../../../src/ui/state/takes.js');
  const { designIssue } = await import('../../../src/ui/issue-texts.js');
  const session = { ...makeSession('t', undefined, { channels: LRSUB }), positions: makePositions() };
  const drv = session.setup.topology ? session.setup.topology.drivers[0] : null;
  const n = { code: 'chain-gain-changed', driverId: drv ? drv.id : 'drv-1', fromDb: -27, toDb: -24.5 };
  const t = chainGainNoteText(n, session);
  assert.match(t, /^ⓘ The chain gain entered for .+ changed since this take \(−27\.0 → −24\.5 dB\)\. The take is still used as measured\. If the amplifier chain itself changed, measure again: the take's levels reflect the old setting\.$/);
  assert.match(chainGainNoteText({ ...n, fromDb: null }, session), /\(none → −24\.5 dB\)/);
  assert.equal(chainGainNoteText({ code: 'other' }, session), null);
  assert.deepEqual(takeNotes(session, null), []);
  void takeValidity;
  const it = designIssue(`chain-gain-changed-since-take: P2: ${t}`);
  assert.equal(it.sev, 'info'); assert.equal(it.text, `P2: ${t}`);
});

test('UX v1.199 nit: level-unmatched names the speaker card when one holds all the drivers', async () => {
  const { designIssue } = await import('../../../src/ui/issue-texts.js');
  const msg = 'level-unmatched: c0 (drv-w, drv-t): no driver of it has a level band the measurement could hear, …';
  const sp = (ids) => (ids.every((id) => ['drv-w', 'drv-t'].includes(id)) ? 'Main L' : null);
  assert.match(designIssue(msg, { nameOf: (d) => d, speakerName: sp }).text, /^Main L: none of its drivers/);
  assert.match(designIssue(msg, { nameOf: (d) => ({ 'drv-w': 'Woofer', 'drv-t': 'Tweeter' }[d]), speakerName: () => null }).text, /^Woofer \+ Tweeter: /);
});
