// BUG-129 (AD, CI gate on 2ae7040: "Stopped by the acoustic watchdog on Tops L" next to "output gate muted: main thread
// unresponsive"): the ladder ended under 'watchdog-tripped' for EVERY adapter error and a later error overwrote the
// earlier one. Now the FIRST error is the cause and the stop carries its own code: a gate trip followed by the watchdog's
// 'mic-silent' stops as 'gate-tripped'; the reverse order stops as 'watchdog-tripped' with its reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan, SafetyGovernor, STRICT_POLICY, SIM_ROOMS } from '../../../src/engine/index.js';
import { armQe } from '../../lib/topology.js';
import { quietRoom } from './_ladder.js';

const GATE = { code: 'gate-tripped', message: 'output gate muted: main thread unresponsive (heartbeat missed)' };
const WD = { code: 'watchdog-tripped', reason: 'mic-silent', message: 'acoustic watchdog tripped: mic-silent (E-14b)' };

async function ladderWith(errors) {
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null });
  const a = createSimAdapter({ room: quietRoom(SIM_ROOMS.default), speed: 20, governor });
  await a.open(); armQe(governor, a.deviceKey());
  const on = a.on.bind(a), errCbs = [];
  a.on = (ev, cb) => { if (ev === 'error') errCbs.push(cb); return on(ev, cb); };
  let fired = false;
  try {
    return await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: buildPlan({ channels: [{ out: 0, kind: 'main' }] }).channels,
      onRamp: () => { if (fired) return; fired = true; for (const e of errors) for (const cb of errCbs) cb(e); a.stopAll(); } });
  } finally { await a.close(); }
}

test('BUG-129: a gate trip, then the watchdog\'s mic-silent → the ladder stops as gate-tripped (the first cause)', async () => {
  const r = await ladderWith([GATE, WD]);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'gate-tripped', `${r.code}: ${r.message}`);
  assert.match(String(r.message), /heartbeat missed/);
});

test('BUG-129: the watchdog first, then a gate trip → watchdog-tripped with its reason', async () => {
  const r = await ladderWith([WD, GATE]);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'watchdog-tripped', `${r.code}: ${r.message}`);
  assert.equal(r.reason, 'mic-silent');
  assert.match(String(r.message), /mic-silent/);
});
