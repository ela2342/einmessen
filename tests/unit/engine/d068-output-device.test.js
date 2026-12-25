// D-068 / BUG-112 on a fake ?audio=live page (own process): any explicitly chosen output device opens, the OS default
// included (Chrome's 'default' alias resolves to its concrete device); the context must really play to it, otherwise
// 'output-not-the-chosen-device'. No device-name rule.
import test from 'node:test';
import assert from 'node:assert/strict';

const made = [];
let sinkReported = null;                                              // what the fake context reports as its sinkId
globalThis.window = globalThis;
globalThis.document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
globalThis.location = { search: '?audio=live' };
globalThis.AudioContext = class {
  constructor(o) { made.push(o.sinkId); this.sinkId = sinkReported ?? o.sinkId; this.sampleRate = 48000; this.destination = { maxChannelCount: 2 }; }
  close() { return Promise.resolve(); }
};
const devices = [
  { kind: 'audiooutput', deviceId: 'default', groupId: 'g-mbp', label: 'Default - MacBook Pro Speakers' },
  { kind: 'audiooutput', deviceId: 'mbp', groupId: 'g-mbp', label: 'MacBook Pro Speakers' },
  { kind: 'audiooutput', deviceId: 'iface', groupId: 'g-if', label: 'Example Interface 8ch' },
  { kind: 'audioinput', deviceId: 'mic', groupId: 'g-mic', label: 'Measurement Mic' },
];
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
  locks: { request: async (_n, _o, cb) => cb({}) },
  mediaDevices: { enumerateDevices: async () => devices, getUserMedia: async () => { throw Object.assign(new Error('stop here'), { name: 'StopHere' }); }, addEventListener() {}, removeEventListener() {} },
} });

const { createAdapter } = await import('../../../src/engine/index.js');
const { resolveAlias } = await import('../../../src/engine/io/webaudio.js');

test("D-068: the OS-default alias resolves to its concrete device (same group); an unresolvable alias finds no device", () => {
  const outs = devices.filter((d) => d.kind === 'audiooutput').map((d) => ({ id: d.deviceId, label: d.label, groupId: d.groupId }));
  assert.equal(resolveAlias(outs, 'default').id, 'mbp');
  assert.equal(resolveAlias(outs, 'iface').id, 'iface');
  assert.equal(resolveAlias([{ id: 'default', label: 'Default', groupId: 'x' }], 'default'), undefined, 'no fallback');
  assert.equal(resolveAlias([{ id: 'default', label: 'D', groupId: 'g' }, { id: 'a', groupId: 'g' }, { id: 'b', groupId: 'g' }], 'default'), undefined, 'ambiguous → none');
});

test('D-068: choosing the OS-default device opens it (the concrete sinkId); any label; a context on another sink → output-not-the-chosen-device', async () => {
  const a = createAdapter('webaudio');
  // the open proceeds past the sink check to the mic (the fake stops it there): the chosen device was accepted
  await assert.rejects(a.open({ outputId: 'default', inputId: 'mic' }), (e) => e.name === 'StopHere' || /stop here/.test(e.message));
  assert.equal(made.at(-1), 'mbp', 'the context was created on the concrete device behind the default alias');
  await assert.rejects(a.open({ outputId: 'iface', inputId: 'mic' }), (e) => /stop here/.test(e.message), 'any label opens');
  sinkReported = 'mbp';                                                   // the browser silently plays elsewhere
  await assert.rejects(a.open({ outputId: 'iface', inputId: 'mic' }), (e) => e.code === 'output-not-the-chosen-device');
  sinkReported = null;
  await assert.rejects(a.open({ outputId: '', inputId: 'mic' }), (e) => e.code === 'sink-not-verified', 'a device must be chosen');
});
