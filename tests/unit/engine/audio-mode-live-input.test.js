// WD-2 on a fake ?audio=live page (own process): measurement-mic input rules are enforced before any AudioContext.
import test from 'node:test';
import assert from 'node:assert/strict';

const touched = [];
globalThis.window = globalThis;
globalThis.document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
globalThis.location = { search: '?audio=live' };
globalThis.AudioContext = class { constructor() { touched.push('AudioContext'); throw new Error('AudioContext must not be reached'); } };
const devices = [
  { kind: 'audiooutput', deviceId: 'out-bh', label: 'Some Interface 8ch' },
  { kind: 'audioinput', deviceId: 'in-bh', label: 'Some Interface 8ch' },       // the output device's own input (same label)
  { kind: 'audioinput', deviceId: 'out-bh', label: 'Some Interface 8ch' },
  { kind: 'audioinput', deviceId: 'in-umik', label: 'Umik-1  Gain: 18dB' },
];
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
  locks: { request: async (_n, _o, cb) => cb({}) },
  mediaDevices: { enumerateDevices: async () => devices, getUserMedia: async () => { touched.push('getUserMedia'); throw new Error('getUserMedia must not be reached'); } },
} });

const { createAdapter } = await import('../../../src/engine/index.js');

test('WD-2 live page: no inputId → input-required; the output device (same id or label) as mic → input-not-allowed; before any AudioContext/getUserMedia (D-068: no device-name rule)', async () => {
  const a = createAdapter('webaudio');
  await assert.rejects(a.open({ outputId: 'out-bh' }), (e) => e.code === 'input-required');
  await assert.rejects(a.open({ outputId: 'out-bh', inputId: 'default' }), (e) => e.code === 'input-required');
  await assert.rejects(a.open({ outputId: 'out-bh', inputId: 'in-bh' }), (e) => e.code === 'input-not-allowed');
  await assert.rejects(a.open({ outputId: 'out-bh', inputId: 'out-bh' }), (e) => e.code === 'input-not-allowed');
  await assert.rejects(a.open({ outputId: 'out-bh', inputId: 'nope' }), (e) => e.code === 'input-not-verified');
  assert.deepEqual(touched, []);
  // a real mic gets past the input rule and reaches the AudioContext (which this fake page refuses)
  await assert.rejects(a.open({ outputId: 'out-bh', inputId: 'in-umik' }), (e) => e.code === 'sink-not-verified');
  assert.deepEqual(touched, ['AudioContext']);
});

test('AD §22: _setLadderClock throws on a browser page', async () => {
  const { _setLadderClock } = await import('../../../src/engine/ladder.js');
  assert.throws(() => _setLadderClock(() => 0), (e) => e.code === 'test-only');
});
