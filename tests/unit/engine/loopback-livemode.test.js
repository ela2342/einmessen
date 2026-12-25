// ?audio=live page (own process): the loopback test policy is refused like any non-deployable policy, before any device.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeWebAudio } from './_fake-webaudio.js';

const log = installFakeWebAudio({ search: '?audio=live', port: '8765' });
const { createAdapter } = await import('../../../src/engine/index.js');
const { SafetyGovernor } = await import('../../../src/engine/io/adapter.js');
const { LOOPBACK_POLICY, LOOPBACK_OUTPUT, LOOPBACK_INPUT } = await import('../../../src/engine/io/safety-policy.js');

test('live mode: the loopback policy → policy-not-deployable; the device list is the real one', async () => {
  const a = createAdapter('webaudio', { governor: new SafetyGovernor({ policy: LOOPBACK_POLICY }) });
  await assert.rejects(a.open({ outputId: LOOPBACK_OUTPUT.id, inputId: LOOPBACK_INPUT.id }), (e) => e.code === 'policy-not-deployable');
  assert.equal(log.contexts.length, 0);
  await a.listDevices();
  assert.equal(log.enumerate, 1, 'live mode enumerates the real devices');
  assert.equal(a.loopback, null);
});
