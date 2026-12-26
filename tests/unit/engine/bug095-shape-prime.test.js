// BUG-095 (worker-live, 821c62c ×4: each ladder channel's first play paid ≈ 220 ms for the governor's E-12a shape FFT):
// the ladder has the engine worker run the SAME check (signalShapeIssues) on the SAME unit before it plays; only a pass is
// recorded for the governor (primeShapePassed). Claims (the AD checks the trust): worker verdict ≡ the main thread's;
// a non-empty or malformed verdict records nothing; the ladder asks for each channel at its top level.
// Plus (AE): the measurement summary carries the signs of both IR lobes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ladderShapeChecks } from '../../../src/engine/ladder-dsp.js';
import { signalShapeIssues } from '../../../src/engine/io/signal-shape.js';
import { channelPeriod } from '../../../src/engine/stimulus.js';
import { primeShapePassed, _clearShapePassed } from '../../../src/engine/io/adapter.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { measurementSummary } from '../../../src/engine/measurement-summary.js';

const fs = 48000, L = 65536;
const P = (o) => ({ seed: 4242 + 17 * o.out, L, fs, bandHz: [16, 21000], version: o.hp != null ? 2 : 1, hpHz: o.hp ?? null, levelDbfsRms: o.level ?? -35 });

test('the worker verdict is the main thread\'s own signalShapeIssues on the same unit (pass and HP variants)', async () => {
  const params = [P({ out: 0 }), P({ out: 2, hp: 60 })];
  const got = await createEngineClient({ mode: 'inline' }).shapeChecks(params);
  const local = ladderShapeChecks(params);
  params.forEach((p, i) => {
    const own = signalShapeIssues(channelPeriod(p).period, fs, [16, 21000], p.hpHz);
    assert.deepEqual(got[i].issues, own); assert.deepEqual(local[i].issues, own);
  });
  assert.deepEqual(got.map((v) => v.issues.length), [0, 0], 'the engine\'s own units pass');
});

test('primeShapePassed records only a pass; issues, a non-array or malformed params record nothing', () => {
  _clearShapePassed();
  assert.equal(primeShapePassed(P({ out: 0 }), []), true);
  assert.equal(primeShapePassed(P({ out: 1 }), ['not pink']), false);
  assert.equal(primeShapePassed(P({ out: 1 }), undefined), false);
  assert.equal(primeShapePassed({ ...P({ out: 1 }), seed: 'x' }, []), false);
  _clearShapePassed();
});

test('the ladder asks the worker for every channel at its top level, before the first play, bounded, failure-tolerant', () => {
  const src = readFileSync(new URL('../../../src/engine/ladder.js', import.meta.url), 'utf8');
  assert.match(src, /client\.shapeChecks\(params\.map\(\(p, i\) => \(\{ \.\.\.p, levelDbfsRms: topFor\(channels\[i\]\) \}\)\)\), LADDER_DSP_MIN_BOUND_MS \* 2\)/);
  assert.match(src, /verdicts\.forEach\(\(v, i\) => primeShapePassed\(params\[i\], v\?\.issues\)\)/);
});

test('measurement summary (AE): the signs of the IR peak and the second lobe', () => {
  const ir = new Float32Array(4800); ir[480] = -0.9; ir[1200] = 0.85;      // two lobes 0.5 dB apart, opposite signs
  const s = measurementSummary({ sampleRate: fs, analysis: {}, plan: {}, channels: [{ out: 0, ir }] });
  assert.equal(s.channels[0].ir.peakIdx, 480); assert.equal(s.channels[0].ir.peakSign, -1);
  assert.equal(s.channels[0].ir.secondIdx, 1200); assert.equal(s.channels[0].ir.secondSign, 1);
});

test('diagnostic (worker-live): the prime and the governor lookup log their key, the verdict and hit/miss (telemetry only)', async () => {
  const { tRead, tReset } = await import('../../../src/engine/telemetry-bus.js');
  const { SafetyGovernor, pinkProgram } = await import('../../../src/engine/io/adapter.js');
  const { simpleTopology } = await import('../../../src/engine/io/topology-guard.js');
  _clearShapePassed(); tReset();
  const p = P({ out: 0 });
  assert.equal(primeShapePassed(p, []), true);
  const g = new SafetyGovernor(); g.arm('k', { topology: simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }]) });
  const CTX = { outputLabel: 'Sim output', deviceKey: 'k', maxOutChannels: 8, sampleRate: fs };
  g.check(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2 }), CTX);
  g.check(pinkProgram({ out: 1, levelDbfsRms: -50, durationS: 2 }), CTX);
  const ev = tRead().events;
  const prime = ev.find((e) => e.kind === 'shape-prime'), checks = ev.filter((e) => e.kind === 'shape-check');
  assert.equal(prime.pass, true);
  assert.equal(checks[0].key, prime.key); assert.equal(checks[0].hit, true, 'the primed key is the key check() looks up');
  assert.equal(checks[1].hit, false); assert.ok(checks[1].ms >= 0);
  _clearShapePassed();
});

test('worker-live (×4 telemetry, crest NaN): the rpc pinkUnits reply is transferred, yet the worker\'s own units stay intact — its next shapeChecks passes', async () => {
  const { createEngineCore, transferablesOf } = await import('../../../src/engine/rpc-core.js');
  const core = createEngineCore(), params = [P({ out: 5 }), P({ out: 6, hp: 80 })], msgs = [];
  await core.handle({ id: 1, op: 'pinkUnits', args: { params } }, (m) => msgs.push(m));
  const res = msgs.find((m) => m.id === 1 && m.ok).result;
  for (const buf of transferablesOf(res)) structuredClone(buf, { transfer: [buf] });   // detach, as postMessage does
  await core.handle({ id: 2, op: 'shapeChecks', args: { params } }, (m) => msgs.push(m));
  const v = msgs.find((m) => m.id === 2 && m.ok).result;
  assert.deepEqual(v.map((x) => x.issues), [[], []], JSON.stringify(v));
});
