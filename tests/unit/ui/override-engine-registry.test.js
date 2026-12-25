import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEngineRegistry } from '../../../src/ui/override/engine-registry.js';
import { createGrantFlow } from '../../../src/ui/override/model.js';

function fakeGov({ playing = false } = {}) {
  const entries = [];
  return { entries, playing,
    grantOverride(code, { value } = {}) { if (this.playing) throw Object.assign(new Error('busy'), { code: 'busy' }); entries.push({ code, kind: 'raise-to', value, grantedAt: 1 }); },
    endOverride(code) { const i = entries.findIndex((e) => e.code === code); if (i >= 0) entries.splice(i, 1); },
    endAll() { entries.length = 0; }, activeOverrides() { return entries.map((e) => ({ ...e })); } };
}

test('engine registry: the UI holds no state; grants and ends go to the governor; list mirrors activeOverrides()', async () => {
  const g = fakeGov(); const seen = [];
  const reg = createEngineRegistry({ getGovernor: () => g });
  reg.on((e) => seen.push(e.type));
  const flow = createGrantFlow({ registry: reg });
  flow.open('level-cap'); assert.equal((await flow.confirm({ value: -12 })).ok, true);
  assert.deepEqual(reg.list(), [{ rule: 'level-cap', kind: 'raise-to', value: -12, grantedAt: 1 }]);
  reg.end('level-cap'); assert.deepEqual(reg.list(), []);
  assert.deepEqual(seen, ['override-granted', 'override-ended']);
});

test('engine registry: an engine refusal (e.g. while playing) leaves nothing granted and shows not confirmed', async () => {
  const g = fakeGov({ playing: true });
  const flow = createGrantFlow({ registry: createEngineRegistry({ getGovernor: () => g }) });
  flow.open('level-cap'); assert.equal((await flow.confirm({ value: -12 })).ok, false);
  assert.equal(g.entries.length, 0);
});

test('engine registry: unavailable in agent sessions and without an audio session', () => {
  assert.equal(createEngineRegistry({ getGovernor: () => fakeGov(), isAgent: () => true }).available().ok, false);
  assert.equal(createEngineRegistry({ getGovernor: () => null }).available().ok, false);
});
