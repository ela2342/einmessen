// BUG-095/147 (team-lead, LoAF: a 163 ms task at the Continuous start holds the engine's start and the UI's continuation):
// startContinuous reports its synchronous duration as one 'cont-start' event { ok, code, outs, ms }. Claims: one event per
// start, ok with the plan's outputs and a finite ms; a refusal reports ok:false with its code and still throws that same
// error; the start itself (the returned session) is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { buildContPlan } from '../../../src/engine/cont/stimulus.js';
import { startContinuous, contPlanFromLadder, CONT_FIRST_CHUNK_MIN_S } from '../../../src/engine/cont/session.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { tRead } from '../../../src/engine/telemetry-bus.js';
import { withLadder } from './_ladder.js';

const starts = (seq0) => tRead(seq0).events.filter((e) => e.kind === 'cont-start');

test('cont-start: a start reports ok, its outputs and a finite duration; a refusal reports its code and still throws', async () => {
  const a = createSimAdapter({ room: 'ideal', speed: 20 });
  await a.open();
  const chans = [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }];
  a.governor.arm(a.deviceKey(), { topology: simpleTopology(chans) });
  try {
    const ladder = await withLadder(a, chans);
    const plan = contPlanFromLadder(ladder, [0, 1]);
    let seq0 = tRead().seq;
    const s = startContinuous({ adapter: a, ladder, plan, durationS: CONT_FIRST_CHUNK_MIN_S });
    try {
      assert.equal(typeof s.stop, 'function', 'the session is returned as before');
      const ev = starts(seq0);
      assert.equal(ev.length, 1, JSON.stringify(ev));
      assert.equal(ev[0].ok, true); assert.equal(ev[0].code, null);
      assert.deepEqual(ev[0].outs, [0, 1]);
      assert.ok(Number.isFinite(ev[0].ms) && ev[0].ms >= 0, `ms ${ev[0].ms}`);
    } finally { s.stop(); }

    // a refusal: a plan at another sample rate than the device
    seq0 = tRead().seq;
    const other = buildContPlan({ channels: [{ out: 0, levelDbfsRms: -50 }], sampleRate: 44100 });
    assert.throws(() => startContinuous({ adapter: a, ladder, plan: other, durationS: CONT_FIRST_CHUNK_MIN_S }), (e) => e.code === 'sample-rate');
    const ev = starts(seq0);
    assert.equal(ev.length, 1, JSON.stringify(ev));
    assert.equal(ev[0].ok, false); assert.equal(ev[0].code, 'sample-rate'); assert.deepEqual(ev[0].outs, [0]);
    assert.ok(Number.isFinite(ev[0].ms) && ev[0].ms >= 0);

    // not a plan at all: no outputs to name
    seq0 = tRead().seq;
    assert.throws(() => startContinuous({ adapter: a, ladder, plan: null }), (e) => e.code === 'program');
    const ev2 = starts(seq0);
    assert.equal(ev2.length, 1); assert.equal(ev2[0].ok, false); assert.equal(ev2[0].code, 'program'); assert.equal(ev2[0].outs, null);
  } finally { await a.close(); }
});
