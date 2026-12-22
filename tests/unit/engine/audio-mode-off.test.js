// Page without an audio parameter (own test process): no audio adapter at all.
import test from 'node:test';
import assert from 'node:assert/strict';

let touched = 0;
globalThis.window = globalThis;
globalThis.document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
globalThis.location = { search: '?room=noisy' };
globalThis.AudioContext = class { constructor() { touched++; } };

const { audioMode } = await import('../../../src/engine/io/audio-mode.js');
const { createAdapter } = await import('../../../src/engine/index.js');
const { createWebAudioAdapter } = await import('../../../src/engine/io/webaudio.js');
const { createSimAdapter } = await import('../../../src/engine/io/sim.js');

test('no ?audio → "off": createAdapter and the direct factories refuse both kinds; nothing constructed', () => {
  assert.equal(audioMode(), 'off');
  for (const k of ['webaudio', 'sim']) assert.throws(() => createAdapter(k), (e) => e.code === 'audio-mode', k);
  assert.throws(() => createWebAudioAdapter(), (e) => e.code === 'audio-mode');
  assert.throws(() => createSimAdapter(), (e) => e.code === 'audio-mode');
  assert.equal(touched, 0);
});
