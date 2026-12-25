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
