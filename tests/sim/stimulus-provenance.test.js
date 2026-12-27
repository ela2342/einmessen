// QE Q-STIM-HASH (stimulus v1 + v2 golden hashes) and Q-PROV v2 cases (E-03b, D-037). Pure Node, no device.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { channelStimulus } from '../../src/engine/stimulus.js';
import { buildPlan, requiredStimulusHpHz } from '../../src/engine/plan.js';
import { SafetyGovernor, programFromPlan } from '../../src/engine/index.js';
import { armQe } from '../lib/topology.js';

const GOLD = JSON.parse(readFileSync(fileURLToPath(new URL('../fixtures/stimulus-hash.json', import.meta.url)), 'utf8'));
const CTX = { outputLabel: 'Example Interface 16ch', deviceKey: 'qe-dev', maxOutChannels: 16, sampleRate: 48000 };   // BUG-055: the rate is part of every check
const hash = (st) => createHash('sha256').update(Buffer.from(st.period.buffer, st.period.byteOffset, st.period.byteLength)).digest('hex') + `/${st.seed}/${st.rotation}`;
const stim = (seed, version, hpHz) => channelStimulus({ seed, L: 65536, fs: 48000, bandHz: [16, 21000], levelDbfsRms: -35, version, hpHz });
const armed = () => { const g = new SafetyGovernor(); armQe(g, CTX.deviceKey); return g; };
const code = (fn) => { try { fn(); } catch (e) { return e.code ?? e.message; } return 'no error'; };
const clone = (p) => ({ ...p, buffers: new Map([...p.buffers].map(([k, v]) => [k, Float32Array.from(v)])), provenance: structuredClone(p.provenance) });

test('Q-STIM-HASH: stimulus v1 periods are bit-identical to the stored golden set', () => {
  for (const [seed, want] of Object.entries(GOLD.v1)) assert.equal(hash(stim(+seed, 1, null)), want, `v1 seed ${seed}`);
});

test('Q-STIM-HASH: stimulus v2 (f_HP 1000 Hz) periods are bit-identical to the stored golden set', () => {
  for (const [seed, want] of Object.entries(GOLD.v2_hp1000)) assert.equal(hash(stim(+seed, 2, 1000)), want, `v2 seed ${seed}`);
});

const CH2 = [{ out: 0, role: 'L', kind: 'main', stimulusHpHz: 1000 }, { out: 1, role: 'R', kind: 'main' }, { out: 2, role: 'Sub', kind: 'sub' }];

test('Q-PROV v2: a plan with stimulusHpHz becomes stimulusVersion 2 and its engine program passes the governor', () => {
  const plan = buildPlan({ channels: CH2 });
  assert.equal(plan.stimulusVersion, 2);
  assert.ok(armed().check(programFromPlan(plan), CTX));
});

test('Q-PROV v2: v1 buffers declared as v2, v2 buffers declared as v1, HP removed, HP 1000 → 999 Hz → provenance', () => {
  const v2 = programFromPlan(buildPlan({ channels: CH2 }));
  const v1 = programFromPlan(buildPlan({ channels: CH2.map(({ stimulusHpHz, ...c }) => c) }));
  const swapA = { ...clone(v2), buffers: clone(v1).buffers };                 // v1 data under a v2 provenance
  const swapB = { ...clone(v1), buffers: clone(v2).buffers };                 // v2 data under a v1 provenance
  assert.equal(code(() => armed().check(swapA, CTX)), 'provenance', 'v1 buffers declared as v2');
  assert.equal(code(() => armed().check(swapB, CTX)), 'provenance', 'v2 buffers declared as v1');
  for (const hp of [undefined, 999]) {
    const p = clone(v2);
    const ch = p.provenance.plan.channels.find((c) => c.out === 0);
    if (hp === undefined) delete ch.stimulusHpHz; else ch.stimulusHpHz = hp;
    assert.equal(code(() => armed().check(p, CTX)), 'provenance', `provenance HP ${hp}`);
  }
});

test('Q-PROV v2: a high driver without a lower edge is refused (unprotected-hf-driver)', () => {
  assert.equal(typeof requiredStimulusHpHz, 'function');
  const topology = { edges: [{ id: 'xo1', kind: 'crossover', fcHz: 2000 }] };
  for (const way of ['high', 'mid']) {
    assert.equal(code(() => requiredStimulusHpHz({ id: 'tw', way, band: {} }, topology)), 'unprotected-hf-driver', `${way} without lower edge`);
  }
  // with a 2 kHz crossover below it, the tweeter gets a protection HP of fc/2 = 1000 Hz (E-03b)
  assert.equal(requiredStimulusHpHz({ id: 'tw', way: 'high', band: { low: 'xo1' } }, topology), 1000);
  // a protection HP set by the user above fc/2 wins; below fc/2 it does not lower the protection
  assert.equal(requiredStimulusHpHz({ id: 'tw', way: 'high', band: { low: 'xo1' }, protectionHpHz: 1500 }, topology), 1500);
  assert.equal(requiredStimulusHpHz({ id: 'tw', way: 'high', band: { low: 'xo1' }, protectionHpHz: 300 }, topology), 1000);
});
