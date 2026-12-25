// ?audio=loopback on the LIVE page port 8765 (own process): the mode is 'off' — no adapter at all, strict policy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeWebAudio } from './_fake-webaudio.js';

const log = installFakeWebAudio({ search: '?audio=loopback&room=ideal', port: '8765' });
const { audioMode } = await import('../../../src/engine/io/audio-mode.js');
const { createAdapter, loadSafetyPolicy, STRICT_POLICY } = await import('../../../src/engine/index.js');

test('loopback on port 8765 reads as audio off: no adapter, the strict policy', async () => {
  assert.equal(audioMode(), 'off');
  assert.throws(() => createAdapter('webaudio'), (e) => e.code === 'audio-mode');
  assert.equal((await loadSafetyPolicy()).policy, STRICT_POLICY);
  assert.equal(log.contexts.length, 0);
});
