import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../../src/ui/state/topology.js';
import { validateTopology, bindConfirmation } from '../../../src/contracts/session.js';

// IC-2/IC-4: confirmations are bound to an output identity (a specific device, not the system default)
const ID = { deviceId: 'example-out-16', label: 'Example Interface 16ch' };
const bind = (t, id, hz) => bindConfirmation({ identity: ID, driver: { ...t.drivers.find((d) => d.id === id), protectionHpHz: hz }, kind: 'protection' });
import { requiredStimulusHpHz } from '../../../src/engine/plan.js';

const errors = (t, o) => validateTopology(t, o).filter((i) => i.severity === 'error');
const STRICT = { allowed: [0, 1, 2], maxOut: 16 };

test('every template (§9.D) builds a topology without validation errors', () => {
  for (const tpl of T.TEMPLATES) {
    if (tpl.id === 'custom') continue;
    const t = T.fromTemplate(tpl.id, STRICT);
    assert.deepEqual(errors(t, { maxOutChannels: 16 }), [], tpl.id);
    assert.ok(t.timingRefDriver, tpl.id);
    assert.equal(new Set(t.drivers.map((d) => d.out)).size, t.drivers.length, `${tpl.id}: unique outputs`);
  }
});

test('2.1 template: mains full-range on outputs 1–2, shared sub on 3 fed by L + R at 0 dB, one shared 100 Hz crossover', () => {
  const t = T.fromTemplate('2.1', STRICT);
  const [l, r, sub] = ['Main L', 'Main R', 'Sub'].map((n) => t.drivers.find((d) => d.name === n));
  assert.deepEqual([l.out, r.out, sub.out], [0, 1, 2]);
  assert.equal(l.band.low, sub.band.high);
  assert.equal(r.band.low, sub.band.high);
  const xo = t.edges.find((e) => e.id === sub.band.high);
  assert.deepEqual([xo.kind, xo.fcHz, xo.order, xo.phase], ['crossover', 100, 4, 'zero']);
  const hp = t.edges.find((e) => e.id === sub.band.low);
  assert.deepEqual([hp.kind, hp.fcHz, hp.phase], ['protect-hp', 25, 'minimum']);
  assert.deepEqual(T.inputsOf(t, sub.id).sort(), ['in-L', 'in-R']);
  assert.ok(t.routes.every((x) => x.gainDb === 0));
  assert.equal(t.timingRefDriver, l.id);
  assert.equal(t.inputs.find((i) => i.name === 'L').refDriver, l.id);
});

test('2-way active stereo: one crossover per box (1.6 kHz), tweeters need their stimulus limit confirmed (XO/2 prefilled)', () => {
  const t = T.fromTemplate('2way', { allowed: [0, 1, 2], maxOut: 8 });
  assert.equal(t.drivers.length, 4);
  assert.deepEqual(t.drivers.map((d) => d.out), [0, 1, 2, 3]);   // strict allows 1–3; the 4th takes the next free output
  const highs = t.drivers.filter((d) => d.way === 'high');
  assert.equal(highs.length, 2);
  assert.notEqual(highs[0].band.low, highs[1].band.low);
  for (const h of highs) {
    assert.equal(T.stimulusConfirmNeeded(t, h), 800);
    assert.equal(requiredStimulusHpHz(h, t), 800);   // the engine's E-03b rule agrees
  }
});

test('3-way + sub: ways share their box crossovers, the low ways join the sub crossover', () => {
  const t = T.fromTemplate('3way-sub', { allowed: [0, 1, 2], maxOut: 16 });
  const sp = t.speakers.find((s) => s.name === 'Main L');
  const [lo, mid, hi] = sp.drivers.map((id) => t.drivers.find((d) => d.id === id));
  assert.deepEqual([lo.way, mid.way, hi.way], ['low', 'mid', 'high']);
  assert.equal(lo.band.high, mid.band.low);
  assert.equal(mid.band.high, hi.band.low);
  const sub = t.drivers.find((d) => d.way === 'sub');
  assert.equal(lo.band.low, sub.band.high);
  assert.equal(T.driverBand(t, mid).lo, 250);
  assert.equal(T.driverBand(t, hi).lo, 2500);
  assert.equal(requiredStimulusHpHz(mid, t), 125);
});

test('swap and assign outputs keep outputs unique', () => {
  let t = T.fromTemplate('2.1', STRICT);
  const l = t.drivers.find((d) => d.name === 'Main L'), sub = t.drivers.find((d) => d.name === 'Sub');
  t = T.swapOutputs(t, 0, 2);
  assert.equal(t.drivers.find((d) => d.id === l.id).out, 2);
  assert.equal(t.drivers.find((d) => d.id === sub.id).out, 0);
  t = T.assignOutput(t, l.id, 1);
  assert.equal(new Set(t.drivers.map((d) => d.out)).size, 3);
});

test('remove a speaker: its drivers, routes and unused edges go; refs stay valid', () => {
  let t = T.fromTemplate('2.1', STRICT);
  const sub = t.speakers.find((s) => s.kind === 'sub');
  t = T.removeSpeaker(t, sub.id);
  assert.equal(t.drivers.length, 2);
  assert.ok(!t.edges.some((e) => e.kind === 'protect-hp'));
  // the mains still reference the (now unshared) crossover → the validation reports it, the editor shows it
  assert.deepEqual(errors(t).filter((i) => i.code !== 'xo-mismatch'), []);
});

test('projection to setup.channels: owner-equivalent roles L/R/Sub, driverId, stimulus HP from the engine rule', () => {
  const t = T.fromTemplate('2.1', STRICT);
  const { channels, timingRefOut } = T.channelsFromTopology(t, requiredStimulusHpHz);
  assert.deepEqual(channels.map((c) => [c.out, c.role, c.kind]), [[0, 'L', 'main'], [1, 'R', 'main'], [2, 'Sub', 'sub']]);
  assert.ok(channels.every((c) => c.driverId && c.stimulusHpHz === undefined));
  assert.equal(timingRefOut, 0);
  const t2 = T.fromTemplate('2way', { allowed: [0, 1, 2], maxOut: 8 });
  const p2 = T.channelsFromTopology(t2, requiredStimulusHpHz).channels;
  assert.deepEqual(p2.map((c) => c.stimulusHpHz ?? null), [null, 800, null, 800]);
  assert.ok(p2.every((c) => c.role === c.name));   // non-legacy drivers keep their names as role
});

test('legacy channel map → black-box topology (D-065), validates clean; explicit edges give the 2.1 shape', () => {
  const ch = [{ out: 0, role: 'L', kind: 'main', name: 'L', group: 'Mains', trimDb: 0, chainGainDb: null },
    { out: 1, role: 'R', kind: 'main', name: 'R', group: 'Mains', trimDb: -1, chainGainDb: null },
    { out: 2, role: 'Sub', kind: 'sub', name: 'Sub', group: 'Sub', trimDb: 0, chainGainDb: -27 }];
  const t = T.topologyFromChannels(ch, 0);
  assert.deepEqual(errors(t), []);
  // D-065: no rig defaults: a plain channel list is a black box (full-range drivers, no edges, a sub included)
  assert.deepEqual(t.edges, []);
  assert.ok(t.drivers.every((d) => d.blackBox === true && !d.protectionHpHz));
  // only all four edge values give the crossover shape (e.g. from a design's params); no fallback for missing ones
  const xt = T.topologyFromChannels(ch, 0, { xoHz: 120, xoOrder: 4, hpHz: 22, hpOrder: 8 });
  assert.deepEqual(xt.edges.map((e) => [e.kind, e.fcHz, e.order]).sort(), [['crossover', 120, 4], ['protect-hp', 22, 8]]);
  assert.equal(t.drivers.find((d) => d.out === 1).trimDb, -1);
  assert.equal(t.drivers.find((d) => d.out === 2).chainGainDb, -27);
  const back = T.channelsFromTopology(t).channels;
  assert.deepEqual(back.map((c) => [c.out, c.role, c.trimDb]), ch.map((c) => [c.out, c.role, c.trimDb]));
});

test('D-065: a black-box sub keeps kind "sub" through the projection (ladder band, plan, export groups)', () => {
  const ch = [{ out: 0, role: 'L', kind: 'main', name: 'L', trimDb: 0 }, { out: 2, role: 'Sub', kind: 'sub', name: 'Sub', trimDb: 0 }];
  const back = T.channelsFromTopology(T.topologyFromChannels(ch, 0)).channels;
  assert.deepEqual(back.map((c) => c.kind), ['main', 'sub']);
});

test('issue texts (§9.4) are plain language and name the entities', () => {
  let t = T.fromTemplate('2.1', STRICT);
  t = T.setDriver(t, t.drivers[1].id, { out: 0 });
  const dup = validateTopology(t).find((i) => i.code === 'duplicate-output');
  assert.match(T.topologyIssueText(dup, t).text, /^Output 1 is already used by Main L\.$/);
  const t2 = T.setEdge(T.fromTemplate('2.0', STRICT), 'x', {});
  t2.drivers[0].band.high = null;
  t2.edges.push({ id: 'lp-9', kind: 'protect-lp', fcHz: 80, type: 'lr', order: 4, phase: 'zero' });
  t2.edges.push({ id: 'hp-9', kind: 'protect-hp', fcHz: 120, type: 'lr', order: 4, phase: 'zero' });
  const sub = T.addSpeaker(T.fromTemplate('2.0', STRICT), 'sub', STRICT);
  const subD = sub.drivers.find((d) => d.way === 'sub');
  const gapT = T.setEdge(sub, subD.band.high, { fcHz: 100 });
  // mains joined the sub crossover → no gap; make one: move the mains' low edge to a separate protection HP at 200 Hz
  const m = gapT.drivers.find((d) => d.name === 'Main L');
  m.band.low = 'hp-x'; gapT.edges.push({ id: 'hp-x', kind: 'protect-hp', fcHz: 200, type: 'lr', order: 4, phase: 'zero' });
  const gap = validateTopology(gapT).find((i) => i.code === 'band-gap' && i.id === 'in-L');
  assert.equal(T.topologyIssueText(gap, gapT).text, 'Gap 100 Hz–200 Hz between Sub and Main L for input L.');
  assert.deepEqual(T.issueSummary([]), { ok: true, text: '✓ valid' });
  assert.equal(T.issueSummary([{ severity: 'error' }, { severity: 'error' }, { severity: 'warning' }]).text, '2 errors · 1 warning — measurement blocked');
});

test('runs per position: ≤ 7 drivers one run; more need extra runs (each includes the timing reference)', () => {
  assert.equal(T.runsPerPosition(3), 1);
  assert.equal(T.runsPerPosition(7), 1);
  assert.equal(T.runsPerPosition(8), 2);
  assert.equal(T.runsPerPosition(13), 2);
  assert.equal(T.runsPerPosition(14), 3);
});

test('crossovers are numbered low → high (XO1 = the sub crossover in 2-way + sub)', () => {
  const t = T.fromTemplate('2way-sub', { allowed: [0, 1, 2], maxOut: 16 });
  const names = T.edgeNames(t);
  const sub = t.drivers.find((d) => d.way === 'sub');
  assert.equal(names[sub.band.high], 'XO1');
  assert.deepEqual(Object.values(names).sort(), ['HP', 'XO1', 'XO2', 'XO3']);
});

test('identify results survive only for drivers whose output, way and name are unchanged (§9.E)', () => {
  const a = T.fromTemplate('2.1', STRICT);
  const ids = Object.fromEntries(a.drivers.map((d) => [d.id, { result: 'expected', at: 'x', out: d.out }]));
  const swapped = T.swapOutputs(a, 0, 1);
  const kept = T.pruneIdentify(ids, a, swapped);
  assert.deepEqual(Object.keys(kept), [a.drivers.find((d) => d.way === 'sub').id]);
  const fresh = T.fromTemplate('2way', STRICT);   // same ids, different drivers
  assert.deepEqual(T.pruneIdentify(ids, a, fresh), {});
});

test('an input that feeds no driver: refDriver null, only the input-unrouted warning (worker-engine contract)', () => {
  let t = T.fromTemplate('2.0', STRICT);
  t = T.removeSpeaker(t, t.speakers.find((s) => s.name === 'Main R').id);
  assert.equal(t.inputs.find((i) => i.name === 'R').refDriver, null);
  const issues = validateTopology(t).filter((x) => x.id === 'in-R');
  assert.deepEqual(issues.map((x) => [x.code, x.severity]), [['input-unrouted', 'warning']]);
  assert.equal(T.topologyIssueText(issues[0], t).text, "R feeds no driver. Fine if it's an unused programme channel.");
});

test('outputGuard (RT-2): tweeters stay silent until confirmed, and the channel HP must be ≥ the required HP, not merely present', () => {
  let t = T.fromTemplate('2way', STRICT);
  const hi = t.drivers.find((d) => d.way === 'high');
  const proj = () => T.channelsFromTopology(t, requiredStimulusHpHz).channels.find((c) => c.out === hi.out);
  const g = (ch, rule = requiredStimulusHpHz) => T.outputGuard(t, hi.out, ch, rule);
  assert.equal(g(proj()), "Confirm the tweeter's protection filter first.");
  t = T.setDriver(t, hi.id, { protectionHpHz: 1000 });
  assert.equal(g(proj()), "Confirm the tweeter's protection filter first.");   // RT-1: set but not confirmed doesn't count
  T.setConfirmIdentity(() => ID);
  t = T.setDriver(t, hi.id, { protectionConfirmed: true });
  assert.equal(g(proj()), "Confirm the tweeter's protection filter first.", 'IC-3: a legacy unbound `true` counts as unconfirmed');
  t = T.setDriver(t, hi.id, { protectionConfirmed: bind(t, hi.id, 1000) });
  assert.equal(g(proj()), null);
  assert.equal(proj().stimulusHpHz, 1000);
  assert.match(g({ out: hi.out }), /high-passed at 1 kHz or above/);                     // no HP on the channel → silent
  assert.match(g({ out: hi.out, stimulusHpHz: 20 }), /high-passed at 1 kHz or above/);  // an imported 20 Hz doesn't pass
  assert.match(g(proj(), null), /^Not available yet: the engine is still loading/);                                   // rule not loaded → blocked
  const lo = t.drivers.find((d) => d.way === 'low');
  assert.equal(T.outputGuard(t, lo.out, { out: lo.out }, requiredStimulusHpHz), null);
  assert.match(T.outputGuard(t, 9, { out: 9 }, requiredStimulusHpHz), /isn't part of Speakers & routing/);
  t = T.setDriver(t, hi.id, { band: { low: null, high: null } });
  assert.match(g(proj()), /Set a lower edge/);
});

test('RT-3: removing a protection high-pass keeps the driver’s stimulus limit', () => {
  let t = T.fromTemplate('2.1', STRICT);
  const sub = t.drivers.find((d) => d.way === 'sub');
  t = T.removeLowerEdgeKeepingLimit(t, sub.id, 25);
  const s2 = t.drivers.find((d) => d.id === sub.id);
  assert.equal(s2.band.low, null);
  assert.equal(s2.protectionHpHz, 25);
  assert.equal(requiredStimulusHpHz(s2, t), 25);
});

test('RT-2: reprojectSetup recomputes channels from the topology (a stored projection is never trusted)', async () => {
  const R = await import('../../../src/ui/services/routing.js');
  R.setHpRule(requiredStimulusHpHz);
  let t = T.fromTemplate('2way', STRICT);
  t = T.setDriver(t, t.drivers.find((d) => d.way === 'high').id, { protectionHpHz: 900 });
  const forged = { topology: t, channels: t.drivers.map((d) => ({ out: d.out, role: d.name, kind: 'main', name: d.name, group: 'Mains', trimDb: 0, stimulusHpHz: 20 })), timingRefOut: 0 };
  const fixed = R.reprojectSetup(forged);
  assert.deepEqual(fixed.channels.map((c) => c.stimulusHpHz ?? null), [null, 900, null, 800]);
  assert.equal(R.reprojectSetup(fixed), fixed);   // unchanged → same object
  R.setHpRule(null);
});

test('RT-3b: a replaced template keeps the protection floor of a former tweeter output; only an explicit lowering removes it', async () => {
  const R = await import('../../../src/ui/services/routing.js');
  R.setHpRule(requiredStimulusHpHz);
  let t = T.fromTemplate('2way', STRICT);
  const hi = t.drivers.find((d) => d.name === 'Main L High');
  t = T.setDriver(t, hi.id, { protectionHpHz: 900, protectionConfirmed: true });
  const s1 = R.setupPatchFor(t, null);
  // replace with 2.1: out 2 (index 1) becomes Main R full-range — must keep the 900 Hz floor
  const s2 = R.setupPatchFor(T.fromTemplate('2.1', STRICT), s1);
  assert.equal(s2.topology.outProtection['1'], 900);
  assert.equal(s2.channels.find((c) => c.out === 1).stimulusHpHz, 900);
  assert.deepEqual(T.floorsAffected(s1.topology, s1.channels, T.fromTemplate('2.1', STRICT)).map((x) => [x.out, x.hz]), [[1, 900], [3, 800]]);
  assert.match(T.outputGuard(s2.topology, 1, { out: 1 }, requiredStimulusHpHz), /900 Hz or above/);
  const s3 = R.setupPatchFor(s2.topology, s2, { lowerOuts: [1] });
  assert.equal(s3.topology.outProtection?.['1'], undefined);
  R.setHpRule(null);
});

test('HP display rounds UP to 0.1 Hz (never shows less protection than applies)', () => {
  assert.equal(T.fmtHpHz(133.33), '133.4 Hz');
  assert.equal(T.fmtHpHz(1250), '1.25 kHz');
  assert.equal(T.fmtHpHz(25), '25 Hz');
});

test('UX G3: xo-mismatch names both drivers and frequencies; the one-click fix links them to one crossover', () => {
  let t = T.fromTemplate('2way-sub', STRICT);
  const sub = t.drivers.find((d) => d.way === 'sub');
  t = T.setEdge(t, sub.band.high, { fcHz: 80 });
  const lo = t.drivers.find((d) => d.name === 'Main L Low');
  t.edges.push({ id: 'hp-x', kind: 'protect-hp', fcHz: 120, type: 'lr', order: 4, phase: 'minimum' });
  lo.band.low = 'hp-x';
  const issue = validateTopology(t).find((i) => i.code === 'xo-mismatch');
  assert.equal(T.topologyIssueText(issue, t).text, 'Sub and Main L Low should share one crossover (80 Hz vs 120 Hz).');
  const fixed = T.mismatchFix(t, issue).apply(120);
  assert.deepEqual(validateTopology(fixed).filter((i) => i.code === 'xo-mismatch'), []);
  assert.equal(fixed.drivers.find((d) => d.name === 'Main L Low').band.low, sub.band.high);
  assert.equal(fixed.edges.find((e) => e.id === sub.band.high).fcHz, 120);
});

test('§9.F output names: label, rename (trim, ≤ 64, empty removes), editor list for many outputs', () => {
  assert.equal(T.outLabel(2, { 2: 'Amp 2 A' }), 'out 3 · Amp 2 A');
  assert.equal(T.outLabel(0, {}), 'out 1');
  const a = T.withOutputName({}, 2, '  Amp   2 A ');
  assert.deepEqual(a, { 2: 'Amp 2 A' });
  assert.deepEqual(T.withOutputName(a, 2, '   '), {}, 'empty removes');
  assert.equal(T.withOutputName({}, 0, 'x'.repeat(80))['0'].length, T.OUTPUT_NAME_MAX);
  assert.deepEqual(T.namesEditorOutputs(8, [0, 1]).outs, [0, 1, 2, 3, 4, 5, 6, 7]);
  const many = T.namesEditorOutputs(32, [0, 1, 20]);
  assert.deepEqual(many.outs, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 20]);
  assert.equal(many.more, 21);
  assert.equal(T.namesEditorOutputs(32, [0], true).outs.length, 32);
});

test('§9.E check-all: speaker order, checked = expected only ("several" is a fault, flagged like skipped; nothing stays "not yet"), skip, invalidation', () => {
  const t = T.topologyFromChannels([{ out: 0, role: 'L', kind: 'main', name: 'L' }, { out: 1, role: 'R', kind: 'main', name: 'R' }, { out: 2, role: 'Sub', kind: 'sub', name: 'Sub' }], 0);
  assert.deepEqual(T.checkOrder(t).map((d) => d.name), ['L', 'R', 'Sub']);
  const rec = (d, result, extra = {}) => ({ [d.id]: { result, at: 'x', out: d.out, way: d.way, name: d.name, device: null, ...extra } });
  const [L, R, S] = T.checkOrder(t);
  let p = T.checkProgress(t, { identify: {} });
  assert.equal(p.current.name, 'L'); assert.equal(p.checked, 0); assert.equal(p.total, 3);
  p = T.checkProgress(t, { identify: { ...rec(L, 'expected'), ...rec(R, 'nothing') } });
  assert.equal(p.checked, 1); assert.equal(p.current.name, 'R', '"nothing" keeps the row not yet');
  p = T.checkProgress(t, { identify: { ...rec(L, 'expected') } }, [R.id]);
  assert.equal(p.current.name, 'Sub'); assert.deepEqual(p.skippedLeft.map((d) => d.name), ['R']);
  p = T.checkProgress(t, { identify: { ...rec(L, 'expected'), ...rec(S, 'several') } }, [R.id]);
  assert.equal(p.checked, 1, 'ux-spec v1.68: several never counts as checked'); assert.equal(p.current.name, 'Sub');
  p = T.checkProgress(t, { identify: { ...rec(L, 'expected'), ...rec(S, 'several') } }, [R.id, S.id]);   // the walkthrough flags it
  assert.equal(p.current, null); assert.deepEqual(p.skippedLeft.map((d) => d.name), ['R', 'Sub']);
  // invalidated when the output or the device changes
  assert.equal(T.identifyValid({ identify: rec(L, 'expected', { out: 5 }) }, L), null);
  assert.equal(T.identifyValid({ identify: rec(L, 'expected'), outputLabel: 'Other device' }, L), null);
});

test('§9.C guided setup: programme, mains kind and count, subs, auto outputs (allowed first), overrides, valid', () => {
  let t = T.guidedTopology({});
  assert.deepEqual(t.inputs.map((i) => i.name), ['L', 'R']);
  assert.deepEqual(t.drivers.map((d) => [d.name, d.out]), [['Main L', 0], ['Main R', 1]]);
  t = T.guidedTopology({ mainKind: '2way', subs: 'shared' });
  assert.deepEqual(t.drivers.map((d) => [d.name, d.out]), [['Main L Low', 0], ['Main L High', 1], ['Main R Low', 2], ['Main R High', 3], ['Sub', 4]]);
  assert.equal(T.guideSummary(t), '2 inputs, 3 speakers, 5 drivers');
  assert.deepEqual(T.inputsOf(t, t.drivers.find((d) => d.name === 'Sub').id).length, 2, 'shared sub = sum of all inputs');
  t = T.guidedTopology({ programme: 'lcr', subs: 'perSide' });
  assert.deepEqual(t.speakers.map((s) => s.name), ['Main L', 'Main C', 'Main R', 'Sub L', 'Sub R'], 'no Sub C (UX + AE)');
  const subR = t.drivers.find((d) => d.name === 'Sub R').id;
  assert.deepEqual(t.routes.filter((r) => r.driver === subR).map((r) => [r.input, r.gainDb]), [['in-R', 0], ['in-C', -6]], 'C feeds each side sub at −6 dB');
  t = T.guidedTopology({ programme: 'mono', mainsPerInput: 2, subs: 'custom', customSubs: 2 });
  assert.deepEqual(t.speakers.map((s) => s.name), ['Main Mono 1', 'Main Mono 2', 'Sub 1', 'Sub 2']);
  // outputs the profile allows come first; an override swaps
  t = T.guidedTopology({ subs: 'shared' }, { allowed: [2, 3, 5], maxOut: 8 });
  assert.deepEqual(t.drivers.map((d) => d.out), [2, 3, 5]);
  t = T.guidedTopology({ subs: 'shared', outs: { Sub: 0 } });
  assert.deepEqual(t.drivers.map((d) => [d.name, d.out]), [['Main L', 2], ['Main R', 1], ['Sub', 0]]);
  for (const a of [{}, { mainKind: '3way', subs: 'shared' }, { programme: 'custom', customInputs: 3, subs: 'perSide' }]) {
    const issues = validateTopology(T.guidedTopology(a), { maxOutChannels: 16 }).filter((i) => i.severity === 'error' && i.code !== 'stimulus-limit-unconfirmed');
    assert.deepEqual(issues.map((i) => i.code), [], JSON.stringify(a));
  }
});

test('§9.F many channels: select lists used + current + next 8 (More…); bar filter used/unused/search', () => {
  assert.equal(T.outputsForSelect(8, [0], 0).outs.length, 8);
  const s = T.outputsForSelect(64, [0, 1, 40], 1);
  assert.deepEqual(s.outs, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 40]);
  assert.equal(s.more, 53);
  assert.equal(T.outputsForSelect(64, [0], 0, true).outs.length, 64);
  assert.ok(T.outputsForSelect(64, [0], 50).outs.includes(50), 'the current output is always listed');
  const names = { 11: 'Amp 2 A', 12: 'Amp 2 B' };
  assert.deepEqual(T.filterOutputs(32, [0, 1], names, 'used'), [0, 1]);
  assert.equal(T.filterOutputs(32, [0, 1], names, 'unused').length, 30);
  assert.deepEqual(T.filterOutputs(32, [0, 1], names, 'all', 'amp 2'), [11, 12]);
  assert.deepEqual(T.filterOutputs(32, [], names, 'all', '3'), [2, 29, 30, 31].filter((o) => String(o + 1).startsWith('3')));
});

test('D-058 SAFE-3: a protection high-pass on ANY driver kind plays only once confirmed', () => {
  let t = T.fromTemplate('2way', STRICT);
  const lo = t.drivers.find((d) => d.way === 'low');
  assert.equal(T.stimulusConfirmNeeded(t, lo), null, 'no value entered: nothing to confirm (optional for low/full/sub)');
  t = T.setDriver(t, lo.id, { protectionHpHz: 100 });   // entered (typed or imported), not confirmed
  assert.equal(T.stimulusConfirmNeeded(t, t.drivers.find((d) => d.id === lo.id)), 100);
  assert.deepEqual(T.unconfirmedProtection(t).map((d) => d.id), [lo.id]);
  assert.match(T.outputGuard(t, lo.out, { out: lo.out }, requiredStimulusHpHz), /Confirm .*protection high-pass \(100 Hz\) first/);
  assert.equal(T.setProtectionHp(t, lo.id, 100).drivers.find((x) => x.id === lo.id).protectionConfirmed, false, 'no binding → stored unconfirmed');
  T.setConfirmIdentity(() => ID);
  t = T.setProtectionHp(t, lo.id, 100, bind(t, lo.id, 100));
  const d = t.drivers.find((x) => x.id === lo.id);
  assert.equal(d.protectionConfirmed.value.protectionHpHz, 100); assert.equal(T.stimulusConfirmNeeded(t, d), null);
  assert.deepEqual(T.unconfirmedProtection(t), []);
  assert.equal(T.outputGuard(t, lo.out, T.channelsFromTopology(t, requiredStimulusHpHz).channels.find((c) => c.out === lo.out), requiredStimulusHpHz), null);
  t = T.setProtectionHp(t, lo.id, null);
  const r = t.drivers.find((x) => x.id === lo.id);
  assert.equal(r.protectionHpHz, null); assert.equal(r.protectionConfirmed, false);
});

test('IC-2/IC-4 (AD §54): a confirmation is valid only for this output, this driver position and this value; legacy and import need re-confirmation', async () => {
  const { stripConfirmations } = await import('../../../src/ui/services/session.js');
  let t = T.fromTemplate('2way', STRICT);
  const hi = t.drivers.find((d) => d.way === 'high');
  T.setConfirmIdentity(() => ID);
  t = T.setProtectionHp(t, hi.id, 1000, bind(t, hi.id, 1000));
  const st = () => T.protectionStatus(t.drivers.find((d) => d.id === hi.id));
  assert.equal(st().state, 'confirmed');
  T.setConfirmIdentity(() => ({ deviceId: 'dev-other', label: 'USB interface' }));
  assert.deepEqual(st(), { state: 'reconfirm', reason: 'device', device: 'Example Interface 16ch' }, 'another output device');
  T.setConfirmIdentity(() => null);
  assert.equal(st().state, 'confirmed', 'audio closed: the value still matches (the governor re-checks at every start)');
  T.setConfirmIdentity(() => ID);
  t = T.setDriver(t, hi.id, { protectionHpHz: 800 });
  assert.equal(st().state, 'unconfirmed', 'an edited value voids the confirmation');
  t = T.setDriver(t, hi.id, { protectionHpHz: 1000, protectionConfirmed: true });
  assert.deepEqual(st(), { state: 'reconfirm', reason: 'legacy' }, 'IC-3');
  assert.throws(() => bindConfirmation({ identity: { deviceId: 'default', label: 'x' }, driver: hi, kind: 'protection' }), (e) => e.code === 'confirmation-weak-output');
  // IC-1: an import clears every confirmation and the ladder reference, keeps the values and the floor
  t = T.setProtectionHp(t, hi.id, 1000, bind(t, hi.id, 1000));
  const data = { session: { setup: { topology: { ...t, outProtection: { [hi.out]: 1000 } }, levelLadder: { at: 'x' } } } };
  const s2 = stripConfirmations(data).session.setup;
  assert.equal(s2.topology.drivers.find((d) => d.id === hi.id).protectionConfirmed, false);
  assert.equal(s2.topology.drivers.find((d) => d.id === hi.id).protectionHpHz, 1000);
  assert.deepEqual(s2.topology.outProtection, { [hi.out]: 1000 }); assert.equal('levelLadder' in s2, false);
  T.setConfirmIdentity(() => null);
});

test('BUG-068: an imported session names the reason ("comes from a file") in the re-confirm prompt', async () => {
  const { stripConfirmations } = await import('../../../src/ui/services/session.js');
  let t = T.fromTemplate('2way', STRICT);
  const hi = t.drivers.find((d) => d.way === 'high');
  T.setConfirmIdentity(() => ID);
  t = T.setProtectionHp(t, hi.id, 1000, bind(t, hi.id, 1000));
  const s = stripConfirmations({ session: { id: 'S', setup: { topology: t } } }).session;
  assert.match(s.importedAt, /^\d{4}-/); assert.deepEqual(s.importedUnconfirmed, [hi.id]);
  T.setConfirmImported(() => s.importedUnconfirmed);
  const d = s.setup.topology.drivers.find((x) => x.id === hi.id);
  const st = T.protectionStatus(d);
  assert.deepEqual(st, { state: 'reconfirm', reason: 'file' });
  assert.equal(T.reconfirmText(st), "! Confirm the protection limits for this rig: this session comes from a file. The values are kept as proposals; check them against your speakers' data sheets, then confirm.");
  assert.match(T.reconfirmText({ state: 'reconfirm', reason: 'device', device: 'USB interface' }), /set up with another audio device \(USB interface\)/);
  assert.match(T.reconfirmText({ state: 'reconfirm', reason: 'legacy' }), /saved by an older einmessen version/);
  assert.equal(T.reconfirmText({ state: 'confirmed' }), null);
  // once confirmed again, the reason is gone
  const t2 = T.setProtectionHp(s.setup.topology, hi.id, 1000, bind(s.setup.topology, hi.id, 1000));
  assert.equal(T.protectionStatus(t2.drivers.find((x) => x.id === hi.id)).state, 'confirmed');
  T.setConfirmImported(() => []); T.setConfirmIdentity(() => null);
});

test('BUG-069 SAFE-2 power data: entered → confirmed (bound to the output and both values) → edited = unconfirmed; texts per §5.6', async () => {
  const { safetyCodeText } = await import('../../../src/ui/services/audio.js');
  let t = T.fromTemplate('2way', STRICT);
  const hi = t.drivers.find((d) => d.way === 'high');
  const dd = () => t.drivers.find((d) => d.id === hi.id);
  T.setConfirmIdentity(() => ID);
  assert.deepEqual(T.powerStatus(dd()), { state: 'none' });
  assert.equal(T.powerStateText({ state: 'none' }), 'ⓘ No power data: only the level cap limits this driver.');
  assert.equal(T.powerInputWhy(7, NaN), 'Enter both values first (rated power and minimum impedance).');
  assert.equal(T.powerInputWhy(0.4, 3.2), 'Rated power must be 0.5–5000 W.');
  assert.equal(T.powerInputWhy(7, 40), 'Minimum impedance must be 1–32 Ω.');
  assert.equal(T.powerInputWhy(7, 3.2), null);
  t = T.setPowerData(t, hi.id, { peMaxW: 7, zMinOhm: 3.2 });
  assert.equal(T.powerStatus(dd()).state, 'unconfirmed');
  assert.match(T.powerStateText(T.powerStatus(dd()), dd()), /^! Power data entered but not confirmed/);
  const p = 7, z = 3.2;
  const b = bindConfirmation({ identity: ID, driver: { ...dd(), peMaxW: p, zMinOhm: z }, kind: 'power' });
  t = T.setPowerData(t, hi.id, { peMaxW: p, zMinOhm: z }, b);
  assert.equal(T.powerStatus(dd()).state, 'confirmed');
  assert.equal(T.powerStateText(T.powerStatus(dd()), dd()), '✓ power data confirmed · 7 W, 3.2 Ω');
  // QE (2): editing either value voids it
  t = T.setDriver(t, hi.id, { zMinOhm: 4 });
  assert.equal(T.powerStatus(dd()).state, 'unconfirmed');
  t = T.setDriver(t, hi.id, { zMinOhm: 3.2 });
  assert.equal(T.powerStatus(dd()).state, 'confirmed', 'back to the bound value');
  T.setConfirmIdentity(() => ({ deviceId: 'dev-other', label: 'USB' }));
  assert.equal(T.powerStatus(dd()).reason, 'device');
  T.setConfirmIdentity(() => ID);
  // L_max only with a chain gain (AE: owner tops 7 W, 3.2 Ω, +22.6 dB → −15.1 dBFS); otherwise "not applied"
  assert.ok(Math.abs(T.powerLimitDbfs(dd(), 22.6) + 15.1) < 0.05);
  // ux-spec v1.166 (owner): one source (this output's entered chain gain); shown rounded down
  assert.equal(T.powerLimitText(-27.25, 'confirmed', { cap: -20 }), "Limit −27.3 dBFS (from your power data and this output's chain gain)");
  assert.equal(T.powerLimitText(T.powerLimitDbfs(dd(), 22.6), 'confirmed', { cap: -20 }), "Limit −20.0 dBFS (level cap; the power limit −15.2 dBFS isn't reached)", 'the cap binds (−15.12 rounded down)');
  assert.equal(T.powerLimitText(null, 'confirmed', { driver: 'Top L High', out: 1 }), '✕ Doesn\'t play: Top L High has confirmed power data, but no chain gain is entered for output 2 (how much your mixer, processor and amplifier raise it), so einmessen can\'t work out which test level stays within the driver\'s rating. Two ways out: enter this output\'s chain gain in Setup → Speakers & routing, next to the power data; or press "Remove power data" for Top L High, so it plays without a power limit and only the level cap applies.');
  assert.equal(T.POWER_CONFIRM_BLOCKS, 'Without a chain gain for this output, confirming blocks this driver. Enter it next to the power data.');
  assert.equal(T.CHAIN_GAIN_HINT, 'Optional. Only used for drivers with confirmed power data: einmessen then keeps them within a quarter of their rating.');
  assert.equal(T.powerLimitText(null, 'unconfirmed'), 'No power limit: the level cap applies.');
  assert.match(safetyCodeText('driver-limit-unknown-gain', { details: { out: 1 } }, () => 'Top L High'), /^✕ Doesn't play: Top L High has confirmed power data/);
  // plausibility warnings, never a refusal
  assert.equal(T.powerWarnings({ way: 'high', peMaxW: 2500, zMinOhm: 1.5 }).length, 2);
  assert.deepEqual(T.powerWarnings({ way: 'low', peMaxW: 2500, zMinOhm: 4 }), []);
  // engine refusals → §5.6 texts with the driver name
  assert.match(safetyCodeText('driver-limit-below-floor', { details: { out: 1 } }, () => 'Top L High'), /too much for Top L High\./);
  assert.equal(safetyCodeText('level-above-driver-limit', { details: { out: 1, levelDbfs: -20, limitDbfs: -27.25 } }, () => 'Top L High'), "✕ Not started: −20.0 dBFS is above Top L High's power limit (−27.3 dBFS, a quarter of its rated power). Lower the level or that driver's trim to −27.3 dBFS or below. Nothing was played.");
  assert.equal(T.driverLimitText('driver-limit-stop', { driver: 'Top L High', limitDbfs: -27.25 }), "ⓘ Limited to −27.3 dBFS by Top L High's power rating.");
  T.setConfirmIdentity(() => null);
});

test('owner 2026-12-25 (architecture §19.4): the chain gain is topology.outChainGainDb per output; no range check; clearing removes it', () => {
  const t0 = { drivers: [{ id: 'a', out: 0 }, { id: 'b', out: 0 }, { id: 'c', out: 1 }], outChainGainDb: { 1: 3 } };
  assert.equal(T.chainGainOf(t0, 0), null);
  const t1 = T.setChainGain(t0, 0, 31.5);
  assert.deepEqual(t1.outChainGainDb, { 0: 31.5, 1: 3 }, 'keyed by the output (a decimal string), shared by its drivers');
  assert.equal(t0.outChainGainDb[0], undefined, 'immutable');
  assert.ok(t1.drivers.every((d) => d.chainGainDb === undefined), 'drivers[].chainGainDb (measurement metadata) untouched');
  assert.equal(T.chainGainOf(t1, 0), 31.5); assert.equal(T.chainGainOf(t1, 1), 3);
  assert.equal(T.chainGainOf(T.setChainGain(t1, 0, -80), 0), -80, 'any number counts (no range warning)');
  const t2 = T.setChainGain(T.setChainGain(t1, 0, NaN), 1, null);
  assert.equal(T.chainGainOf(t2, 0), null, 'empty → not entered');
  assert.equal(t2.outChainGainDb, undefined, 'the last value cleared → no field');
});

test('owner 2026-12-25 (static): the output-profile file is gone from the UI; the chain gain field has no confirm button or dialog', async () => {
  const { readFileSync } = await import('node:fs');
  const sp = readFileSync(new URL('../../../src/ui/components/speakers.js', import.meta.url), 'utf8');
  const body = sp.slice(sp.indexOf('function ChainGainField('), sp.indexOf('function PowerData('));
  assert.ok(body.length > 0);
  assert.doesNotMatch(body, /Button|confirm|dialog|setUi\(\{ dialog/i, 'no confirm button or dialog on her value');
  for (const f of ['state/topology.js', 'services/ladder.js', 'services/audio.js', 'components/speakers.js'])
    assert.doesNotMatch(readFileSync(new URL(`../../../src/ui/${f}`, import.meta.url), 'utf8'), /output-profiles|outputProfile|approved reference chain/, f);
});

test('architect (BUG-112): a session import keeps outChainGainDb; the power confirmation is stripped, so the gain binds only after her own confirm', async () => {
  const { stripConfirmations } = await import('../../../src/ui/services/session.js');
  const t = { drivers: [{ id: 'd1', out: 0, peMaxW: 10, zMinOhm: 4, peMaxConfirmed: { confirmedAt: 'x', outputKey: 'k', value: {} } }], outChainGainDb: { 0: 30 } };
  const out = stripConfirmations({ session: { id: 'S', setup: { topology: t } } }).session.setup.topology;
  assert.deepEqual(out.outChainGainDb, { 0: 30 });
  assert.equal(out.drivers[0].peMaxConfirmed, false);
});
