// ?audio=live guard (architecture §3.1/§11.3, AD §17): parser, decision table, Node behaviour, sim never opens an AudioContext.
import test from 'node:test';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { withLadder, confirmedPlan } from './_ladder.js';
import assert from 'node:assert/strict';
import { audioModeFromSearch, adapterAllowed, audioMode } from '../../../src/engine/io/audio-mode.js';

test('parser: only exactly one audio=live|sim counts; the hash is never read', () => {
  const cases = { '': 'off', '?': 'off', '?audio=': 'off', '?audio=LIVE': 'off', '?audio=live ': 'off', '?audio=live%20': 'off',
    '?audio=live&audio=sim': 'off', '?audio=sim&audio=live': 'off', '?audio=live%00': 'off', '?x=1&audio=live#audio=sim': 'live',
    '?audio=sim': 'sim', '?audio=sim&room=noisy': 'sim', '?#audio=live': 'off', '?audio=webaudio': 'off', '?Audio=live': 'off' };
  for (const [q, want] of Object.entries(cases)) assert.equal(audioModeFromSearch(q), want, JSON.stringify(q));
  assert.equal(audioModeFromSearch(undefined), 'off');
});

test('decision table: webaudio only in live, sim only in sim (or Node), nothing in off', () => {
  assert.deepEqual(['live', 'sim', 'off', 'node'].map((m) => [adapterAllowed('webaudio', m), adapterAllowed('sim', m)]),
    [[true, false], [false, true], [false, false], [false, true]]);
  assert.equal(adapterAllowed('mugge', 'live'), false);
});

test('Node: mode "node" → createAdapter("webaudio") refused before anything else; sim works and never creates an AudioContext', async () => {
  assert.equal(audioMode(), 'node');
  let contexts = 0;
  globalThis.AudioContext = class { constructor() { contexts++; throw new Error('must not be constructed'); } };
  try {
    const { createAdapter, createEngineClient, runMeasurement } = await import('../../../src/engine/index.js');
    assert.throws(() => createAdapter('webaudio'), (e) => e.code === 'audio-mode');
    const a = createAdapter('sim', { room: 'ideal', speed: 1000 });
    await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
    const ladder = await withLadder(a, [{ out: 0 }]);
    const m = await runMeasurement({ ladder, adapter: a, client: createEngineClient({ mode: 'inline' }), plan: confirmedPlan(ladder, { channels: [{ out: 0 }] }), interim: false });   // E-90: at the confirmed level
    assert.equal(m.status, 'ok');
    await a.close();
    assert.equal(contexts, 0, 'sim mode never constructs an AudioContext');
  } finally { delete globalThis.AudioContext; }
});

test('BUG-051: permission API — sim always granted; the WebAudio adapter asks via the adapter only (static)', async () => {
  const { createSimAdapter } = await import('../../../src/engine/io/sim.js');
  const a = createSimAdapter();
  assert.equal(await a.permissionState(), 'granted'); assert.equal(await a.requestPermission(), 'granted');
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../../src/engine/io/webaudio.js', import.meta.url), 'utf8');
  const req = src.slice(src.indexOf('async requestPermission()'), src.indexOf('async listDevices()'));
  assert.match(req, /assertAdapterAllowed\('webaudio'\)/); assert.match(req, /getTracks\(\)\.forEach\(\(t\) => t\.stop\(\)\)/);
  assert.doesNotMatch(req, /AudioContext/);
  assert.match(src, /addEventListener\?\.\('devicechange', \(\) => \{ if \(!s\) emit\('devicechange', null\); \}\)/);
  assert.match(src, /if \(ev === 'devicechange' && !closedDeviceWatch\)/, 'installed lazily on the first subscription');
});
