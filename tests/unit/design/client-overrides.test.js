// D-064 recording, design side (architecture §16.3, §18.4 task 5): every DesignResult carries the operator overrides
// active when it was requested, as a deep copy; an unreadable override state fails closed. The Pyodide worker is a stub.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDesignClient, overridesSnapshot } from '../../../src/design/client.js';
import { validateDesignResult } from '../../../src/contracts/design.js';
import { decodeGolden } from '../../../src/contracts/golden-codec.js';
import { readFileSync } from 'node:fs';

class StubWorker {
  static ops = [];
  constructor() { this.onmessage = null; }
  postMessage(msg) {
    let reply;
    if (msg.op === 'init') reply = { source: 'local', version: 'stub', pyodideVersion: 'stub' };
    else {
      const meta = JSON.parse(msg.json);
      StubWorker.ops.push(meta.op);
      reply = meta.op === 'run' ? { schemaVersion: 1, designVersion: 'stub' } : {};
    }
    queueMicrotask(() => this.onmessage({ data: { id: msg.id, ok: true, json: JSON.stringify(reply), arrays: [] } }));
  }
  terminate() {}
}

const withStub = async (fn) => {
  const prev = globalThis.Worker;
  globalThis.Worker = StubWorker; StubWorker.ops = [];
  try { await fn(); } finally { globalThis.Worker = prev; }
};

const OV = [{ rule: 'level-above-cap', kind: 'raise-to', value: -10, grantedAt: '2026-12-25T06:00:00.000Z' },
  { rule: 'unexpected-speaker', kind: 'disable', grantedAt: '2026-12-25T06:01:00.000Z' }];

test('run() records the overrides active at request time (deep copy, value only when given)', () => withStub(async () => {
  const live = structuredClone(OV);
  const client = createDesignClient({ workerUrl: 'stub', getOverrides: () => live });
  await client.loadMeasurements('s', []);
  const r = await client.run({});
  assert.deepEqual(r.overrides, OV);
  assert.ok(!('value' in r.overrides[1]));
  live[0].value = 0; live.push({ rule: 'x', kind: 'disable', grantedAt: 't' });         // later changes don't leak in
  assert.equal(r.overrides[0].value, -10);
  assert.equal(r.overrides.length, 2);
}));

test('without a source: overrides is [] (never absent on a new result)', () => withStub(async () => {
  const client = createDesignClient({ workerUrl: 'stub' });
  await client.loadMeasurements('s', []);
  assert.deepEqual((await client.run({})).overrides, []);
}));

test('fails closed before any work: unreadable or malformed override state → the run is refused', () => withStub(async () => {
  const boom = createDesignClient({ workerUrl: 'stub', getOverrides: () => { throw new Error('registry gone'); } });
  await boom.loadMeasurements('s', []);
  StubWorker.ops = [];
  await assert.rejects(boom.run({}), /overrides can't be read.*registry gone/);
  assert.ok(!StubWorker.ops.includes('run'), 'no design op was sent');
  assert.throws(() => overridesSnapshot(() => 'nope'), /must return an array/);
  assert.throws(() => overridesSnapshot(() => [{ rule: 'a', kind: 'disable' }]), /override 0 is malformed/);
  assert.throws(() => overridesSnapshot(() => [{ rule: '', kind: 'disable', grantedAt: 't' }]), /malformed/);
  assert.throws(() => overridesSnapshot(() => [{ rule: 'a', kind: 'disable', grantedAt: 'yesterday' }]), /ISO time/);
}));

test('contract: DesignResult.overrides optional, checked when present', () => {
  const r = decodeGolden(JSON.parse(readFileSync(new URL('../../../src/contracts/golden/design-result.json', import.meta.url), 'utf8')));
  assert.ok(validateDesignResult(r).ok, validateDesignResult(r).errors.join('; '));             // older results: absent
  assert.ok(validateDesignResult({ ...r, overrides: [] }).ok);
  assert.ok(validateDesignResult({ ...r, overrides: OV }).ok);
  assert.match(validateDesignResult({ ...r, overrides: {} }).errors.join(), /overrides: expected an array/);
  assert.match(validateDesignResult({ ...r, overrides: [{ rule: 'a', kind: 'disable' }] }).errors.join(), /overrides\[0\]\.grantedAt/);
  assert.match(validateDesignResult({ ...r, overrides: [{ ...OV[1], grantedAt: 'later' }] }).errors.join(), /overrides\[0\]\.grantedAt: expected an ISO time/);
  const io = [{ measurementId: 'm1', ...OV[1] }];
  assert.ok(validateDesignResult({ ...r, inputOverrides: io }).ok);
  assert.match(validateDesignResult({ ...r, inputOverrides: [{ ...OV[1] }] }).errors.join(), /inputOverrides\[0\]\.measurementId/);
});
