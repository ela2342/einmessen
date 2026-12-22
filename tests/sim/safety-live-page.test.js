// QE: SP-1 policy-not-deployable on a (fake) ?audio=live page, in its own test process (AD challenges.md §20).
// Every browser audio API is a trap: touching it fails the test, so the refusal is proven to come before any device access.
import test from 'node:test';
import assert from 'node:assert/strict';

const touched = [];
const trap = (name) => new Proxy({}, { get: (_, k) => { touched.push(`${name}.${String(k)}`); throw new Error(`${name}.${String(k)} touched`); } });
globalThis.window = globalThis;
globalThis.document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
globalThis.location = { search: '?audio=live', origin: 'http://localhost:8765' };
Object.defineProperty(globalThis, 'navigator', { value: trap('navigator'), configurable: true });
for (const k of ['AudioContext', 'OfflineAudioContext', 'AudioWorkletNode', 'MediaStream']) {
  globalThis[k] = class { constructor() { touched.push(k); throw new Error(`${k} constructed`); } };
}

const { createAdapter, SafetyGovernor } = await import('../../src/engine/index.js');
const { createSafetyPolicy } = await import('../../src/engine/io/safety-policy.js');

test('live page: a test-only policy is refused (policy-not-deployable) before any AudioContext/navigator access', async () => {
  const g = new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -32 }) });
  let code = 'no error';
  try { const a = createAdapter('webaudio', { governor: g }); await a.open({ outputId: 'x', inputId: 'y' }); } catch (e) { code = e.code ?? e.message; }
  assert.equal(code, 'policy-not-deployable');
  assert.deepEqual(touched, [], `audio APIs touched before the refusal: ${touched.join(', ')}`);
});

test('live page: the sim adapter is refused (a live page never measures a simulated room)', () => {
  assert.throws(() => createAdapter('sim', { governor: new SafetyGovernor() }), (e) => e.code === 'audio-mode');
  assert.deepEqual(touched, []);
});
