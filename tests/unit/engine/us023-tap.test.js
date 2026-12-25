// US-023: the read-only "sent to the speakers" spectrum tap (worker-ui: 1/24 oct default, Rta band centres; 1/3 for Plot)
// and outputLevelNow() for shifting it during a ramp. Display only: nothing captured or played by the tap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, stimulusBandSpectrum, SafetyGovernor, STRICT_POLICY } from '../../../src/engine/index.js';
import { programFromPlan, pinkProgram } from '../../../src/engine/io/adapter.js';
import { bandCentres } from '../../../src/engine/live/rta.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { armQe } from '../../lib/topology.js';

const sumDb = (d) => 10 * Math.log10(d.reduce((a, v) => a + Math.pow(10, v / 10), 0));

test('US-023 stimulusBandSpectrum: Rta centres (24 default, 3 on request), Σ bands = the level, HP shapes the bass', () => {
  const plan = buildPlan({ channels: [{ out: 0, kind: 'main', stimulusHpHz: 100 }, { out: 2, kind: 'sub' }], levelDbfsRms: -35 });
  const s24 = stimulusBandSpectrum(plan), s3 = stimulusBandSpectrum(plan, { bands: 3 });
  assert.deepEqual([...s24[0].fHz], bandCentres(24, 20, 20000).map((f) => Math.fround(f)));
  assert.equal(s3[0].fHz.length, bandCentres(3, 20, 20000).length);
  // no HP: Σ = the level; with the protection HP (E-03b v2): declared = the UNFILTERED level, so Σ is a little below it
  for (const s of [s24, s3]) {
    assert.ok(Math.abs(sumDb(s[2].dbfs) - s[2].levelDbfsRms) < 0.5, `sub: Σ ${sumDb(s[2].dbfs)} vs ${s[2].levelDbfsRms}`);
    assert.ok(sumDb(s[0].dbfs) <= s[0].levelDbfsRms + 0.1 && sumDb(s[0].dbfs) > s[0].levelDbfsRms - 3, `main HP: Σ ${sumDb(s[0].dbfs)}`);
  }
  const at = (s, f) => s.dbfs[s.fHz.findIndex((x) => x >= f)];
  assert.ok(at(s3[0], 40) < at(s3[2], 40) - 15, 'the 100 Hz protection HP removes the bass of out 0');
  assert.equal(s24[0].source, 'stimulus'); assert.equal(s24[0].calibrated, false); assert.equal(s24[0].hpHz, 100);
  // the same result from the engine program and from a pink program
  assert.deepEqual([...stimulusBandSpectrum(programFromPlan(plan))[0].dbfs], [...s24[0].dbfs]);
  const pk = stimulusBandSpectrum(pinkProgram({ out: 1, levelDbfsRms: -40, durationS: 5 }), { bands: 3 });
  assert.ok(Math.abs(sumDb(pk[1].dbfs) + 40) < 0.5);
  assert.throws(() => stimulusBandSpectrum(plan, { bands: 5 }));
});

test('US-023 outputLevelNow: follows the governor ramp (strictRamp from −50), null when idle', async () => {
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null });
  const a = createSimAdapter({ room: 'ideal', speed: 50, governor });
  try {
    await a.open(); armQe(governor, a.deviceKey());
    assert.equal(a.outputLevelNow(), null);
    const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2 }));
    await new Promise((r) => setTimeout(r, 30));
    const now = a.outputLevelNow();
    assert.ok(now && Math.abs(now[0] + 50) < 1e-6, JSON.stringify(now));   // at the floor: no ramp, the declared level
    await pb.done;
    assert.equal(a.outputLevelNow(), null);
  } finally { await a.close(); }
});
