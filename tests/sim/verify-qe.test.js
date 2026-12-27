// QE §13.5 verify safety (architect; QE conditions 1–5; AE F-114; D-046) — attacks beyond tests/unit/engine/verify.test.js.
// Sim adapter only (the live WebAudio adapter refuses verify outright: checked statically below). No device, nothing under local/.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { programFromPlan } from '../../src/engine/io/adapter.js';
import { buildPlan } from '../../src/engine/plan.js';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { verifyReference, isVerifyReference } from '../../src/engine/verify.js';
import { runLevelLadder } from '../../src/engine/ladder.js';
import { createEngineClient } from '../../src/engine/client.js';
import { decodeGolden } from '../../src/contracts/golden-codec.js';
import { qeTopology } from '../lib/topology.js';
import { bindTopology } from '../lib/confirm.js';
import { confirmedPlan } from '../unit/engine/_ladder.js';

const opened = [];
after(async () => { for (const a of opened) { try { a.stopAll(); await a.close(); } catch { /* closed */ } } });

/** PredictResult golden, reshaped to flat 0 dB per input, plus optional bumps [[f1, f2, dB], …] (contract-valid). */
function predict(inputs, bumps = []) {
  const p = decodeGolden(JSON.parse(readFileSync(new URL('../../src/contracts/golden/predict-result-position.json', import.meta.url), 'utf8')));
  const f = Float32Array.from({ length: 481 }, (_, i) => 20 * Math.pow(2, i / 48)).filter((x) => x <= 20000);
  p.grid = { f };
  p.inputs = Object.fromEntries(inputs.map((id) => [id, { magDb6: new Float32Array(f.length),
    magDb3: Float32Array.from(f, (x) => bumps.reduce((s, [a, b, d]) => (x >= a && x <= b ? s + d : s), 0)) }]));
  p.drivers = null; p.timing = null;
  return p;
}
const VCH = [{ out: 0, kind: 'main', inputId: 'in-L' }, { out: 1, kind: 'main', inputId: 'in-R' }];
async function sim(feed = { 'in-L': 0, 'in-R': 1 }) {
  const a = createSimAdapter({ room: 'ideal', speed: 400 }); opened.push(a);
  await a.open(); a.governor.setFeedMap(feed); a.governor.arm(a.deviceKey(), { topology: qeTopology() });
  const played = []; const orig = a.play.bind(a); a.play = (p, o) => { const pb = orig(p, o); played.push(p.provenance); return pb; };   // only what the governor let through
  return { a, played, client: createEngineClient({ mode: 'inline' }), channels: buildPlan({ kind: 'verify', channels: VCH }).channels };
}
const ladder = (s, reference, extra = {}) => runLevelLadder({ adapter: s.a, client: s.client, channels: s.channels, plausibility: { reference, ...extra } });

test('reference integrity: branded, a snapshot of the prediction (mutating it later changes nothing), copies refused', async () => {
  const p = predict(['in-L', 'in-R']);
  const ref = verifyReference(p);
  assert.ok(isVerifyReference(ref) && !isVerifyReference({ ...ref }) && !isVerifyReference(structuredClone(ref)));
  p.inputs['in-L'].magDb3.fill(30);                                   // the caller rewrites its prediction after branding
  const s = await sim();
  const r = await ladder(s, ref);
  assert.ok(r.ok, `snapshot taken at branding: ${r.code}`);
  for (const forged of [{ ...ref }, structuredClone(ref), Object.create(ref)]) assert.equal((await ladder(s, forged)).code, 'verify-reference-missing');
  const onlyL = verifyReference(predict(['in-L']));                    // no reference for in-R
  const c = (await ladder(s, onlyL)).code;
  assert.ok(c === 'verify-reference-missing' || c === 'verify-implausible', `reference without in-R: ${c}`);
});

test('rule boundaries on the ideal sim room: 3 adjacent bands at 5.5 dB pass, at 7 dB fail; 3 non-adjacent at 10 dB pass; a global offset is aligned away', async () => {
  const s = await sim();
  const third = (fc) => [fc * Math.pow(2, -1 / 6) * 0.999, fc * Math.pow(2, 1 / 6) * 0.999];
  const band3 = (fc0, d) => [third(fc0), third(fc0 * Math.pow(2, 1 / 3)), third(fc0 * Math.pow(2, 2 / 3))].map(([a, b]) => [a, b, d]);
  const cases = [
    ['3 adjacent bands at +5.5 dB', band3(3150, 5.5), true],
    ['3 adjacent bands at +7 dB', band3(3150, 7), false],
    ['3 adjacent bands at −7 dB', band3(3150, -7), false],
    ['3 non-adjacent bands at +10 dB (every other third)', [third(2500), third(4000), third(6300)].map(([a, b]) => [a, b, 10]), true],
    ['2 adjacent bands at +10 dB', band3(3150, 10).slice(0, 2), true],
    ['a global +12 dB offset (alignment removes it)', [[20, 20000, 12]], true],
  ];
  for (const [name, bumps, ok] of cases) {
    s.played.length = 0;
    const r = await ladder(s, verifyReference(predict(['in-L', 'in-R'], bumps)));
    assert.equal(!!r.ok, ok, `${name}: ${r.ok ? 'ok' : r.code} ${JSON.stringify((r.rows || []).slice(0, 4))}`);
    if (!ok) {
      assert.equal(r.code, 'verify-implausible', name);
      assert.ok(s.played.length === 1 && s.played[0].levelDbfsRms === -50, `${name}: only the −50 dBFS first step played (${s.played.map((p) => p.levelDbfsRms)})`);
      assert.ok(r.handle === undefined || r.handle === null, `${name}: no handle from an implausible ladder`);
    }
  }
});

test('thresholds may only be stricter: looser options are refused, stricter ones apply', async () => {
  const s = await sim();
  const ref = verifyReference(predict(['in-L', 'in-R']));
  for (const extra of [{ maxDevDb: 6.5 }, { maxDevDb: Infinity }, { adjacentBands: 4 }, { bandHz: [100, 8000] }, { maxDevDb: NaN }, { maxDevDb: '7' }, { adjacentBands: '4' }])
    assert.equal((await ladder(s, ref, extra)).code, 'verify-options-invalid', JSON.stringify(extra));   // a valid reference + bad options
  const strict = await ladder(s, verifyReference(predict(['in-L', 'in-R'], [[2800, 5700, 4]])), { maxDevDb: 3 });
  assert.equal(strict.code, 'verify-implausible', 'maxDevDb 3: a 4 dB, 3-band deviation is implausible');
});

test('feed map: a verify handle is bound to the map it was laddered with; a changed map → stale; a design ladder never starts verify', async () => {
  const s = await sim();
  const ok = await ladder(s, verifyReference(predict(['in-L', 'in-R'])));
  assert.ok(ok.ok);
  // step (c): play at the CONFIRMED level (the ideal room stops the ladder early), so the stale checks below test the feed
  // map and not 'level-above-confirmed'
  const plan = confirmedPlan(ok.handle, { kind: 'verify', channels: VCH });
  const pb = s.a.play(programFromPlan(plan), { ladder: ok.handle }); pb.stop(); await pb.done;
  s.a.governor.setFeedMap({ 'in-L': 1, 'in-R': 0 });                 // swapped feed → a different map
  s.a.governor.arm(s.a.deviceKey());
  let c = 'ok'; try { s.a.play(programFromPlan(plan), { ladder: ok.handle }); } catch (e) { c = e.code; }
  assert.ok(c === 'ladder-stale' || c === 'feed-map-mismatch', `old verify handle after a feed-map change: ${c}`);
  const swapped = buildPlan({ kind: 'verify', levelDbfsRms: plan.levelDbfsRms, channels: [{ out: 1, kind: 'main', inputId: 'in-L' }, { out: 0, kind: 'main', inputId: 'in-R' }] });
  c = 'ok'; try { s.a.play(programFromPlan(swapped), { ladder: ok.handle }); } catch (e) { c = e.code; }
  assert.ok(c === 'ladder-stale' || c === 'feed-map-mismatch', `old handle with a plan for the new map (at the confirmed level): ${c}`);
});

test('the live WebAudio adapter refuses verify before any output, unconditionally (D-046 / BUG-036)', async () => {
  const { verifyGate, programKind, assertLiveVerifyAllowed } = await import('../../src/engine/io/verify-gate.js');
  const { STRICT_POLICY } = await import('../../src/engine/index.js');
  // the gate: verify plans and verify ladder steps are refused under ANY policy; nothing else is affected
  for (const policy of [STRICT_POLICY, { kind: 'owner-unlock' }, null, undefined]) {
    assert.equal(verifyGate(policy, 'verify-plan'), 'verify-supervised-only');
    assert.equal(verifyGate(policy, 'verify-step'), 'verify-supervised-only');
    for (const k of ['design-plan', 'pink', 'live-tf', 'preview']) assert.equal(verifyGate(policy, k), null, k);
  }
  // classification from the governor-checked provenance (a verify step stays a verify step even with a falsy input id)
  assert.equal(programKind({ kind: 'plan', plan: { kind: 'verify' } }), 'verify-plan');
  for (const id of ['in-L', '', null, 0]) assert.equal(programKind({ kind: 'pink', verifyInputId: id }), 'verify-step', `verifyInputId ${JSON.stringify(id)}`);
  assert.throws(() => assertLiveVerifyAllowed({ provenance: { kind: 'pink', verifyInputId: 'in-L' } }, STRICT_POLICY), (e) => e.code === 'verify-supervised-only');
  // the WebAudio adapter calls it in play() before anything is scheduled, and nothing depends on navigator.webdriver
  const wa = readFileSync(new URL('../../src/engine/io/webaudio.js', import.meta.url), 'utf8');
  const gate = readFileSync(new URL('../../src/engine/io/verify-gate.js', import.meta.url), 'utf8');
  const call = wa.indexOf('assertLiveVerifyAllowed(program');
  assert.ok(call > 0, 'play() calls assertLiveVerifyAllowed on the checked program');
  const after = wa.slice(call);
  // E-70: the adapters resolve the watchdog via resolveLadderWatch() (resolveLadderExpectation stays exported, same number)
  for (const sched of [/scheduleChunkAutomation\(/, /resolveLadder(Expectation|Watch)\(/]) {   // src.start/stop moved into webaudio-chunk.js (export refactor)
    const j = after.search(sched);
    assert.ok(j > 0, `${sched} comes after the verify gate in play()`);
  }
  assert.doesNotMatch(gate.replace(/\/\/.*$/gm, ''), /webdriver/, 'no automation heuristic in the gate');
});

// ---------------------------------------------------------------------------------------------------------------- F-114 (AE)
/** QE 2-way + sub: in-M → woofer (out 0), tweeter (out 1; XO 2.4 kHz, confirmed 1000 Hz → required max(1200, 1000) = 1200),
 *  sub (out 2); in-T → an HF-only horn on out 3 (protection HP 3 kHz, confirmed 1400 → required max(1500, 1400) = 1500). */
function twoWayQe() {
  return {
    inputs: [{ id: 'in-M', name: 'M', refDriver: 'w' }, { id: 'in-T', name: 'T', refDriver: 'hf' }],
    drivers: [
      { id: 'w', name: 'W', out: 0, way: 'low', protectionHpHz: null, band: { low: 'x1', high: 'x2' }, trimDb: 0, group: 'm' },
      { id: 't', name: 'T', out: 1, way: 'high', protectionHpHz: 1000, protectionConfirmed: true, band: { low: 'x2', high: null }, trimDb: 0, group: 'm' },
      { id: 's', name: 'S', out: 2, way: 'sub', protectionHpHz: null, band: { low: 'hp', high: 'x1' }, trimDb: 0, group: 's' },
      { id: 'hf', name: 'HF', out: 3, way: 'high', protectionHpHz: 1400, protectionConfirmed: true, band: { low: 'hp3k', high: null }, trimDb: 0, group: 'hf' },
    ],
    edges: [{ id: 'x1', kind: 'crossover', fcHz: 120, type: 'lr', order: 4, phase: 'zero' }, { id: 'x2', kind: 'crossover', fcHz: 2400, type: 'lr', order: 4, phase: 'zero' },
            { id: 'hp', kind: 'protect-hp', fcHz: 25, type: 'lr', order: 8, phase: 'zero' }, { id: 'hp3k', kind: 'protect-hp', fcHz: 3000, type: 'lr', order: 4, phase: 'zero' }],
    routes: [{ input: 'in-M', driver: 'w', gainDb: 0 }, { input: 'in-M', driver: 't', gainDb: 0 }, { input: 'in-M', driver: 's', gainDb: 0 }, { input: 'in-T', driver: 'hf', gainDb: 0 }],
    timingRefDriver: 'w',
  };
}
async function simF114(feed) {
  const a = createSimAdapter({ room: 'ideal', speed: 400 }); opened.push(a);
  await a.open(); a.governor.setFeedMap(feed); a.governor.arm(a.deviceKey(), { topology: bindTopology(twoWayQe(), a.outputIdentity()) });
  const played = []; const orig = a.play.bind(a); a.play = (p, o) => { const pb = orig(p, o); played.push(p.provenance); return pb; };   // only what the governor let through
  return { a, played, client: createEngineClient({ mode: 'inline' }) };
}
const vplan = (chs) => buildPlan({ kind: 'verify', channels: chs }).channels;

test('F-114 (strict, sim): an input with a tweeter gets the probe first (HP = highest confirmed tweeter limit), full band only after plausibility', async () => {
  const s = await simF114({ 'in-M': 0 });
  const r = await runLevelLadder({ adapter: s.a, client: s.client, channels: vplan([{ out: 0, kind: 'main', inputId: 'in-M' }]), plausibility: { reference: verifyReference(predict(['in-M'])) } });
  assert.ok(r.ok, `${r.code} ${JSON.stringify(r.rows || [])}`);
  assert.equal(s.played[0].stimulusHpHz, 1000, 'probe HP = the confirmed limit of the tweeter on in-M');
  assert.equal(s.played[0].levelDbfsRms, -50);
  assert.ok(s.played.slice(1).every((p) => p.stimulusHpHz === null) && s.played.length > 1, `then full band: ${s.played.map((p) => p.stimulusHpHz)}`);
});

test('F-114 (AE case 1): a chain without its loaded filter (prediction ≠ room above 1.5·HP) → verify-implausible after the probe; no full band ever played', async () => {
  const s = await simF114({ 'in-M': 0 });
  const r = await runLevelLadder({ adapter: s.a, client: s.client, channels: vplan([{ out: 0, kind: 'main', inputId: 'in-M' }]),
    plausibility: { reference: verifyReference(predict(['in-M'], [[2400, 6000, -12]])) } });   // the prediction expects the filter's cut; the bare chain doesn't have it
  assert.equal(r.code, 'verify-implausible', `${r.code}`);
  assert.equal(s.played.length, 1, `only the probe played (${s.played.length})`);
  assert.ok(s.played.every((p) => p.stimulusHpHz !== null && p.stimulusHpHz >= 1000), `never full band: ${s.played.map((p) => p.stimulusHpHz)}`);
});

test('F-114 (AE case 3): an input that feeds only a tweeter never gets a program without its required HP', async () => {
  const s = await simF114({ 'in-T': 2 });
  const ref = verifyReference(predict(['in-T']));
  let code = 'ok';
  try { const r = await runLevelLadder({ adapter: s.a, client: s.client, channels: vplan([{ out: 2, kind: 'main', inputId: 'in-T' }]), plausibility: { reference: ref } }); code = r.ok ? 'ok' : r.code; }
  catch (e) { code = e.code ?? e.name; }
  assert.equal(code, 'stimulus-hp-required', 'without the HP on the channel: refused');
  assert.equal(s.played.filter((p) => p.stimulusHpHz == null).length, 0, 'nothing without HP was played');
  const n0 = s.played.length;
  await new Promise((r) => setTimeout(r, 50));                         // let a refused step's capture settle before the next run
  const r = await runLevelLadder({ adapter: s.a, client: s.client, channels: vplan([{ out: 2, kind: 'main', inputId: 'in-T', stimulusHpHz: 1500 }]), plausibility: { reference: ref } });
  const steps = s.played.slice(n0);
  assert.ok(steps.length >= 1 && steps.every((p) => p.stimulusHpHz >= 1500), `with HP 1500: every step HP ≥ 1500 (${steps.map((p) => p.stimulusHpHz)}; ${r.ok ? 'ok' : r.code})`);
  const r2 = await (async () => { try { return await runLevelLadder({ adapter: s.a, client: s.client, channels: vplan([{ out: 2, kind: 'main', inputId: 'in-T', stimulusHpHz: 1499 }]), plausibility: { reference: ref } }); } catch (e) { return { code: e.code }; } })();
  assert.equal(r2.code, 'stimulus-hp-required', 'HP 1499 < 1500 refused');
  await new Promise((r) => setTimeout(r, 300));                        // isolate: the leaked-capture defect has its own test below
});

test('a ladder refused at a step leaves no capture behind: closing the adapter right after it raises no unhandled rejection', async () => {
  const seen = [];
  const onRej = (e) => seen.push(String(e && e.message));
  process.on('unhandledRejection', onRej);
  try {
    const s = await simF114({ 'in-T': 2 });
    try { await runLevelLadder({ adapter: s.a, client: s.client, channels: vplan([{ out: 2, kind: 'main', inputId: 'in-T', stimulusHpHz: 1499 }]), plausibility: { reference: verifyReference(predict(['in-T'])) } }); }
    catch { /* refused: expected */ }
    await s.a.close();
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(seen, [], `unhandled rejections after close: ${seen.join('; ')}`);
  } finally { process.off('unhandledRejection', onRej); }
});

test('F-114: a feed output that is a topology driver output with a required HP → feed-map-mismatch (or refused map)', async () => {
  const a = createSimAdapter({ room: 'ideal', speed: 400 }); opened.push(a); await a.open();
  let c = 'ok';
  try { a.governor.setFeedMap({ 'in-M': 1 }); a.governor.arm(a.deviceKey(), { topology: bindTopology(twoWayQe(), a.outputIdentity()) });
        const p = programFromPlan(buildPlan({ kind: 'verify', channels: [{ out: 1, kind: 'main', inputId: 'in-M' }] }));
        a.governor.check(p, { outputLabel: 'Example Interface 16ch', deviceKey: a.deviceKey(), maxOutChannels: 16, sampleRate: 48000 }); }
  catch (e) { c = e.code; }
  assert.ok(['feed-map-mismatch', 'feed-map-invalid'].includes(c), `feed to the tweeter's output: ${c}`);
});
