// BUG-095 (worker-live, ×4 on 3679c03: the Continuous start click, a 264.5 ms main-thread task — contSequence's FFTs and
// window-RMS pass, a cold FFT plan, the shape check — tripped the gate and the take wasn't stored): prepareContinuous builds
// the sequence and the shape verdicts in the engine worker before startContinuous. Claims (the AD checks): the same plan
// as buildContPlan; the primed sequence is the full one, bit-exactly, for every reader; the worker's reply is a copy (its
// cache survives the transfer); a hung, missing or broken worker only falls back to building here; only passes are primed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContPlan, contSequence, contSizes, _clearContSequences, hasContSequence, primeContSequence, contShapeKey } from '../../../src/engine/cont/stimulus.js';
import { prepareContinuous, contPrepareWork } from '../../../src/engine/cont/prepare.js';
import { contProgram, SafetyGovernor, _clearShapePassed, _shapePassedCount } from '../../../src/engine/io/adapter.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { tRead } from '../../../src/engine/telemetry-bus.js';

const fs = 48000;
const chans = [{ out: 0, kind: 'main', levelDbfsRms: -35, stimulusHpHz: null }, { out: 1, kind: 'main', levelDbfsRms: -36 }, { out: 2, kind: 'sub', levelDbfsRms: -38, stimulusHpHz: 25 }];
const paramsOf = (cs) => ({ L: contSizes(cs.length, fs).L, fs, hps: cs.map((c) => c.stimulusHpHz ?? null) });
// a "worker" with its own copy of the work, computed BEFORE the main cache is cleared (as another thread's cache would be)
const fakeClient = (mutate = (r) => r) => {
  const p = paramsOf(chans), r = contPrepareWork({ ...p, checks: chans.map((c) => ({ hpHz: c.stimulusHpHz ?? null, levelDbfsRms: c.levelDbfsRms })) });
  return { calls: 0, contPrepare(args) { this.calls++; assert.deepEqual(args.hps, p.hps); return Promise.resolve(mutate(structuredClone(r))); } };
};
const sameSeq = (a, b) => {
  assert.equal(a.seed, b.seed); assert.equal(a.rotation, b.rotation); assert.equal(a.scale, b.scale);
  assert.deepEqual(Buffer.from(a.x.buffer), Buffer.from(b.x.buffer), 'x bit-exact');
  assert.deepEqual([...a.shaped.keys()], [...b.shaped.keys()]);
  for (const [h, y] of a.shaped) assert.deepEqual(Buffer.from(y.buffer), Buffer.from(b.shaped.get(h).buffer), `HP ${h} copy bit-exact`);
};

test('prepareContinuous: the same plan as buildContPlan; the primed sequence is the full one, bit-exactly; the shape passes are primed', async () => {
  const reference = (() => { _clearContSequences(); const s = contSequence(paramsOf(chans)); return { ...s, x: s.x.slice(), shaped: new Map([...s.shaped].map(([h, y]) => [h, y.slice()])) }; })();
  const plan0 = buildContPlan({ channels: chans, sampleRate: fs });
  const client = fakeClient();
  _clearContSequences(); _clearShapePassed();
  const seq0 = tRead().seq;
  const plan = await prepareContinuous({ client, channels: chans, sampleRate: fs });
  const prep = tRead(seq0).events.filter((e) => e.kind === 'cont-prepare');
  assert.equal(prep.length, 1); assert.equal(prep[0].primed, true, JSON.stringify(prep[0])); assert.equal(prep[0].shapesPassed, chans.length);
  assert.equal(client.calls, 1);
  assert.deepEqual(plan, plan0, 'the same plan');
  assert.ok(hasContSequence(paramsOf(chans)), 'primed');
  sameSeq(contSequence(paramsOf(chans)), reference);                     // every reader (plan, governor layouts, stored take) gets this
  assert.equal(_shapePassedCount(), new Set(chans.map((c) => c.stimulusHpHz ?? null)).size, 'one passed verdict per played copy key');
  // the governor's check of the start chunk then finds every output's verdict (no FFT on this thread)
  const g = new SafetyGovernor(); g.arm('k', { topology: simpleTopology(chans.map((c) => ({ out: c.out, kind: c.kind }))) });
  const seq1 = tRead().seq;
  g.check(contProgram({ plan, durationS: 10 }), { outputLabel: 'Sim output', deviceKey: 'k', maxOutChannels: 8, sampleRate: fs });
  const hits = tRead(seq1).events.filter((e) => e.kind === 'shape-check');
  assert.ok(hits.length === chans.length && hits.every((h) => h.hit === true), JSON.stringify(hits));
});

test('prepareContinuous: the worker\'s reply is a COPY — transferring it leaves the worker\'s cache intact (the engine-prime lesson)', () => {
  const p = paramsOf(chans);
  const r = contPrepareWork({ ...p, checks: [] });
  structuredClone(r, { transfer: [r.seq.x.buffer, ...r.seq.shaped.map(([, y]) => y.buffer)] });
  assert.equal(r.seq.x.length, 0, 'the reply\'s arrays were transferred');
  const cached = contSequence(p);
  assert.equal(cached.x.length, p.L); for (const y of cached.shaped.values()) assert.equal(y.length, p.L);
});

test('prepareContinuous: a hung, missing or broken worker falls back to building here — the same plan, the cache never poisoned, only passes primed', async () => {
  const plan0 = buildContPlan({ channels: chans, sampleRate: fs });
  _clearContSequences(); const ref = contSequence(paramsOf(chans));
  const refCopy = { ...ref, x: ref.x.slice(), shaped: new Map([...ref.shaped].map(([h, y]) => [h, y.slice()])) };
  const cases = {
    hung: { contPrepare: () => new Promise(() => {}) },
    none: null,
    rejects: { contPrepare: () => Promise.reject(new Error('worker gone')) },
    short: fakeClient((r) => { r.seq.x = r.seq.x.slice(0, 1000); return r; }),
    missingCopy: fakeClient((r) => { r.seq.shaped = []; return r; }),
    nan: fakeClient((r) => { r.seq.x[77] = NaN; return r; }),
    failedShape: fakeClient((r) => { r.shapes = r.shapes.map((s) => ({ ...s, issues: ['crest 15 dB'] })); return r; }),
    otherSeed: fakeClient((r) => { r.seq.seed += 1; return r; }),
    otherRotation: fakeClient((r) => { r.seq.rotation = (r.seq.rotation + 1) % r.seq.x.length; return r; }),
    rotatedData: fakeClient((r) => { const x = r.seq.x, y = new Float64Array(x.length); for (let i = 0; i < x.length; i++) y[i] = x[(i + 1) % x.length]; r.seq.x = y; return r; }),
    scaledCopy: fakeClient((r) => { r.seq.shaped = r.seq.shaped.map(([h, y]) => [h, y.map((v) => v * 1.001)]); return r; }),
    wrongHp: fakeClient((r) => { r.seq.shaped = r.seq.shaped.map(([h]) => [h, r.seq.x.slice()]); return r; }),
  };
  for (const [name, client] of Object.entries(cases)) {
    _clearContSequences(); _clearShapePassed();
    const t0 = Date.now();
    const plan = await prepareContinuous({ client, channels: chans, sampleRate: fs, boundMs: 100 });
    assert.ok(Date.now() - t0 < 5000, `${name}: bounded`);
    assert.deepEqual(plan, plan0, `${name}: the same plan`);
    sameSeq(contSequence(paramsOf(chans)), refCopy);
    if (name === 'failedShape') assert.equal(_shapePassedCount(), 0, 'a failed verdict is never primed');
    if (name !== 'failedShape' && name !== 'hung' && name !== 'none' && name !== 'rejects') assert.equal(_shapePassedCount(), 0, `${name}: a sequence that fails the spot check is not primed, nor its verdicts`);
  }
  // one key → one sequence: a second prime under a cached key is refused
  assert.equal(primeContSequence(paramsOf(chans), { ...refCopy, shaped: [...refCopy.shaped] }), false);
  assert.ok(contShapeKey({ seed: 1, rotation: 2, L: 4, fs, hpHz: null }).startsWith('cont|'));
});

test('prepareContinuous through the real inline engine client: the op answers, the same plan', async () => {
  const client = createEngineClient({ mode: 'inline' });
  _clearContSequences();
  const plan = await prepareContinuous({ client, channels: chans, sampleRate: fs });
  assert.deepEqual(plan, buildContPlan({ channels: chans, sampleRate: fs }));
  client.close?.();
});

test('prepareContinuous: after the prime the plan and the caller\'s start run in a NEW task (worker-live, ×4: one 167 ms task); the default yield is a MessageChannel message', async () => {
  const client = fakeClient();
  _clearContSequences();
  const order = [];
  const plan = await prepareContinuous({ client, channels: chans, sampleRate: fs, yieldTask: async () => { order.push(hasContSequence(paramsOf(chans)) ? 'yield after the prime' : 'yield before the prime'); } });
  assert.deepEqual(order, ['yield after the prime']);
  assert.deepEqual(plan, buildContPlan({ channels: chans, sampleRate: fs }));
  // the default: a real macrotask — a microtask queued before it runs first; the ports are closed (nothing keeps the process alive)
  _clearContSequences();
  let micro = false; const p = prepareContinuous({ client: fakeClient(), channels: chans, sampleRate: fs });
  queueMicrotask(() => { micro = true; });
  await p; assert.equal(micro, true);
});

test('team-lead (QE shot on 74f8206): for the SAME session channels the UI builds (cont.js planFor: out, kind, level, HP, driverId; an S1-like and a black-box-like setup, outs out of order), prepareContinuous through the real engine client returns exactly buildContPlan\'s plan — every channel field, order and slot', async () => {
  const client = createEngineClient({ mode: 'inline' });
  const sessions = {
    's1-like': [{ out: 0, kind: 'main', levelDbfsRms: -31.2, stimulusHpHz: 70, driverId: 'drv-a' }, { out: 1, kind: 'main', levelDbfsRms: -31.9, stimulusHpHz: 70, driverId: 'drv-b' },
                { out: 2, kind: 'sub', levelDbfsRms: -33.4, stimulusHpHz: 25, driverId: 'drv-c' }],
    'black-box-like': [{ out: 0, kind: 'main', levelDbfsRms: -35, stimulusHpHz: null }, { out: 1, kind: 'main', levelDbfsRms: -35, stimulusHpHz: null }, { out: 2, kind: 'sub', levelDbfsRms: -35, stimulusHpHz: null }],
    'outs out of order': [{ out: 5, kind: 'main', levelDbfsRms: -40, stimulusHpHz: 80, driverId: 'x' }, { out: 1, kind: 'sub', levelDbfsRms: -38, stimulusHpHz: 25, driverId: 'y' }],
  };
  try {
    for (const [name, channels] of Object.entries(sessions)) {
      for (const cold of [true, false]) {
        if (cold) _clearContSequences();
        const a = await prepareContinuous({ client, channels, sampleRate: fs });
        const b = buildContPlan({ channels, sampleRate: fs });
        assert.deepEqual(a, b, `${name} (${cold ? 'cold' : 'cached'}): the same plan`);
        assert.deepEqual(a.channels.map((c) => [c.out, c.slot, c.kind, c.levelDbfsRms, c.stimulusHpHz, c.driverId ?? null]),
          channels.map((c, i) => [c.out, i, c.kind, c.levelDbfsRms, c.stimulusHpHz ?? null, c.driverId ?? null]), `${name}: every channel's fields, in the UI's order`);
      }
    }
  } finally { client.close?.(); }
});
