// Setup §5 room noise (worker-ui request): capture only, refused while playing, 31 × 1/3-oct dBFS like programSpectrum.
import test from 'node:test';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import assert from 'node:assert/strict';
import { recordRoomNoise, NoiseEstimator } from '../../../src/engine/roomnoise.js';
import { programSpectrum } from '../../../src/engine/interim.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { pinkProgram } from '../../../src/engine/io/adapter.js';
import { mulberry32 } from '../../../src/engine/dsp/prng.js';

test('NoiseEstimator (shared Setup/diff): 1/3 oct = programSpectrum\'s 31 centres; white noise sums to the mean square; 1/6 oct = 59 RTA bands', () => {
  const r = mulberry32(3), x = Float32Array.from({ length: 48000 * 4 }, () => (r() - 0.5) * Math.sqrt(12) * 0.01);
  const e3 = new NoiseEstimator({ fs: 48000, bands: 3 }); e3.push(x);
  const res = e3.result();
  const ref = programSpectrum({ provenance: { kind: 'pink', out: 0 }, periodSamples: 65536, sampleRate: 48000, buffers: new Map([[0, new Float32Array(65536)]]) })['0'].fHz;
  assert.equal(res.spectrum.length, 31); assert.deepEqual([...res.fHz].map(Math.round), [...ref].map(Math.round));
  assert.ok(Math.abs(res.dbfsRms + 40) < 0.1);
  const tot = [...res.spectrum].reduce((s, v) => s + Math.pow(10, v / 10), 0);    // bands cover ≈ 17.5 Hz–22.6 kHz of 24 kHz
  assert.ok(Math.abs(10 * Math.log10(tot) + 40 - 10 * Math.log10(22.6e3 / 24e3)) < 0.3, `${10 * Math.log10(tot)}`);
  assert.ok(Math.abs(res.spectrum[30] - res.spectrum[20] - 10) < 0.5, 'white: +10 dB per decade of bandwidth');
  const e6 = new NoiseEstimator({ fs: 48000, bands: 6 }); e6.push(x);
  assert.equal(e6.result().spectrum.length, 59);
});

test('recordRoomNoise on the sim (noisy room, −50 dBFS pink): ok, shape, no output; refused while playing; abort', async () => {
  const a = createSimAdapter({ room: 'noisy', speed: 50 }), client = createEngineClient({ mode: 'inline' });
  assert.equal((await recordRoomNoise({ adapter: a, client })).code, 'not-open');
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  const r = await recordRoomNoise({ adapter: a, client, durationS: 3 });
  assert.ok(r.ok, JSON.stringify(r));
  assert.ok(Math.abs(r.dbfsRms + 50) < 1, `room noise ${r.dbfsRms}`);
  assert.equal(r.spectrum.length, 31); assert.equal(r.fHz.length, 31); assert.ok(Date.parse(r.at) > 0); assert.equal(r.calibrated, false);
  assert.equal(a.lastPlayback, null, 'nothing was played');
  const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: -55, durationS: 1 }));
  assert.equal((await recordRoomNoise({ adapter: a, client })).code, 'busy');
  await pb.done;
  const ac = new AbortController(); const p = recordRoomNoise({ adapter: a, client, signal: ac.signal }); ac.abort();
  assert.equal((await p).code, 'aborted');
  await a.close();
});

test('a playback that starts during the room-noise capture → discarded (busy)', async () => {
  const a = createSimAdapter({ room: 'noisy', speed: 50 }), client = createEngineClient({ mode: 'inline' });
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  const p = recordRoomNoise({ adapter: a, client, durationS: 3 });
  const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: -55, durationS: 1 }));
  assert.equal((await p).code, 'busy');
  await pb.done; await a.close();
});
