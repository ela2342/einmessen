// AD §90 RT-1: the MP-2 mic tightening (E-93) can't be dropped mid-session. resetMicTightening() is a no-op while the
// governor is armed, and only the adapters (io/webaudio.js, io/sim.js, on open) reference it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SafetyGovernor } from '../../../src/engine/io/adapter.js';
import { createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');

test('RT-1: resetMicTightening while armed leaves the tightening unchanged; disarmed it resets', () => {
  const g = new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -35 }) });
  g.arm('k', { topology: simpleTopology() });
  g.tightenMic(15);
  assert.equal(g.resetMicTightening(), false);
  assert.equal(g.micTighteningDb, 15, 'armed: unchanged');
  g.tightenMic(5);
  assert.equal(g.micTighteningDb, 15, 'only ever up');
  g.disarm('test');
  assert.equal(g.resetMicTightening(), true);
  assert.equal(g.micTighteningDb, 0, 'disarmed (a new session): reset');
});

test('RT-1 (static): only io/webaudio.js and io/sim.js call resetMicTightening (adapter.js defines it)', () => {
  const files = [];
  const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(m?js)$/.test(n)) files.push(p); } };
  walk(join(ROOT, 'src'));
  const users = files.filter((p) => readFileSync(p, 'utf8').includes('resetMicTightening')).map((p) => relative(ROOT, p)).sort();
  assert.deepEqual(users, ['src/engine/io/adapter.js', 'src/engine/io/sim.js', 'src/engine/io/webaudio.js']);
});
