// AD (engine-095, BUG-095): the ladder's DSP runs in the engine worker; a worker that never answers must not hang the
// ladder after the sound (UI stuck "running", the next ladder refused 'ladder-busy'). Every batch is bounded: the ladder
// RETURNS ('ladder-checks-failed', or 'checks-stalled' from the liveness timer while a programme plays) with nothing playing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan, SafetyGovernor, STRICT_POLICY, SIM_ROOMS } from '../../../src/engine/index.js';
import { armQe } from '../../lib/topology.js';
import { quietRoom } from './_ladder.js';

/** A real inline client whose ladderDsp stops answering after `answered` batches. */
function hangingClient(answered) {
  const c = createEngineClient({ mode: 'inline' });
  let n = 0;
  return { ...c, ladderDsp: (args, opts) => (n++ < answered ? c.ladderDsp(args, opts) : new Promise(() => {})) };
}

async function ladderWith(client) {
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null });
  const a = createSimAdapter({ room: quietRoom(SIM_ROOMS.default), speed: 20, governor });
  await a.open(); armQe(governor, a.deviceKey());
  try {
    const r = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }] }).channels });
    return { r, playing: a.isPlaying };
  } finally { await a.close(); }
}

test('AD: the worker never answers (from the ambient on) → the ladder returns ladder-checks-failed, nothing plays', { timeout: 60000 }, async () => {
  const { r, playing } = await ladderWith(hangingClient(0));
  assert.equal(r.ok, false);
  assert.equal(r.code, 'ladder-checks-failed', `${r.code}: ${r.message}`);
  assert.equal(playing, false);
});

test('AD: the worker stops answering during the ramp → the ladder returns (checks-stalled or ladder-checks-failed), nothing plays', { timeout: 60000 }, async () => {
  const { r, playing } = await ladderWith(hangingClient(12));   // the ambient + hiss batches and a few checks, then silence
  assert.equal(r.ok, false);
  assert.ok(['checks-stalled', 'ladder-checks-failed'].includes(r.code), `${r.code}: ${r.message}`);
  assert.equal(playing, false);
});

// BUG-095 (worker-live's 4× profile on 77f151d: the programme build at each ramp start, pinkProgram > channelStimulus >
// periodicPinkUnit + an analysis FFT nobody needs): the units are computed in the engine worker before the ladder plays and
// primed into the main thread's cache; a played period no longer computes the analysis FFT.
test('BUG-095: the ladder primes its channels\' pink units from the engine worker before the first sound (bounded: a hung call does not stop it)', { timeout: 60000 }, async () => {
  const c = createEngineClient({ mode: 'inline' });
  const seen = [];
  const spy = { ...c, pinkUnits: (params, opts) => { seen.push(params); return c.pinkUnits(params, opts); } };
  const { r } = await ladderWith(spy);
  assert.equal(r.ok, true, `${r.code} ${r.message}`);
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].map((p) => [p.seed, p.L, p.fs, p.version]), [[4242, 65536, 48000, 1]]);
  const hung = { ...c, pinkUnits: () => new Promise(() => {}) };
  const { r: r2 } = await ladderWith(hung);
  assert.equal(r2.ok, true, `a hung pinkUnits only costs time: ${r2.code} ${r2.message}`);
});

test('BUG-095: channelPeriod is channelStimulus\'s period bit-exactly (without the analysis FFT)', async () => {
  const { channelPeriod, channelStimulus } = await import('../../../src/engine/stimulus.js');
  for (const hpHz of [null, 100]) {
    const p = { seed: 4259, L: 65536, fs: 48000, bandHz: [16, 21000], levelDbfsRms: -35, version: hpHz ? 2 : 1, hpHz };
    const a = channelPeriod(p).period, b = channelStimulus(p).period;
    assert.equal(a.length, b.length);
    for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) assert.fail(`sample ${i}: ${a[i]} ≠ ${b[i]}`);
  }
});

test('BUG-095 (AD): one pink-unit key → one unit forever — a second prime under a cached key is refused (the shape verdict cached per key stays valid)', async () => {
  const { primePinkUnit, periodicPinkUnit } = await import('../../../src/engine/stimulus.js');
  const params = { seed: 777001, L: 65536, fs: 48000, bandHz: [16, 21000], version: 1, hpHz: null };   // a key no other test uses
  const a = { x: new Float64Array(65536).fill(0.25), seed: 777001, seedRequested: 777001, rotation: 0, crestDb: 12, version: 1, hpHz: null };
  const b = { ...a, x: new Float64Array(65536).fill(-0.5) };
  assert.equal(primePinkUnit(params, a), true, 'the first prime is taken');
  assert.equal(periodicPinkUnit(params), a);
  assert.equal(primePinkUnit(params, b), false, 'a different unit under the same key is refused');
  assert.equal(periodicPinkUnit(params), a, 'the first unit stays');
  const local = { ...params, seed: 777002 };
  const built = periodicPinkUnit(local);                                // computed here first
  assert.equal(primePinkUnit(local, { ...a, seed: 777002 }), false, 'a locally built unit is never replaced');
  assert.equal(periodicPinkUnit(local), built);
});
