// ?audio=live page (own test process): the boot mode is captured at module load from a fake browser location.
import test from 'node:test';
import assert from 'node:assert/strict';

const calls = [];
const trap = (name) => new Proxy({}, { get: (_, k) => { calls.push(`${name}.${String(k)}`); throw new Error(`${name}.${String(k)} touched`); } });
globalThis.window = globalThis;
globalThis.document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
globalThis.location = { search: '?audio=live#audio=sim' };
Object.defineProperty(globalThis, 'navigator', { value: trap('navigator'), configurable: true });
globalThis.AudioContext = class { constructor() { calls.push('AudioContext'); throw new Error('AudioContext touched'); } };

const { audioMode } = await import('../../../src/engine/io/audio-mode.js');
const { createAdapter } = await import('../../../src/engine/index.js');
const { SafetyGovernor } = await import('../../../src/engine/io/adapter.js');
const { createSafetyPolicy } = await import('../../../src/engine/io/safety-policy.js');

test('live page: webaudio adapter allowed, sim refused; a test-only policy is refused before any device/API access', async () => {
  assert.equal(audioMode(), 'live');
  assert.throws(() => createAdapter('sim'), (e) => e.code === 'audio-mode');
  const wa = createAdapter('webaudio', { governor: new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -30 }) }) });
  await assert.rejects(wa.open({ outputId: 'x' }), (e) => e.code === 'policy-not-deployable');
  assert.deepEqual(calls, [], 'no AudioContext/navigator access before the refusal');
  // changing the URL at runtime doesn't switch the mode (captured at module load)
  globalThis.location.search = '?audio=sim';
  assert.equal(audioMode(), 'live');
  assert.throws(() => createAdapter('sim'), (e) => e.code === 'audio-mode');
});
