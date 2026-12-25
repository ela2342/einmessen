import test from 'node:test';
import assert from 'node:assert/strict';
import { nextLevel, levelOnLoad, effective } from '../../../src/ui/services/level.js';

const base = { current: -45, capDbfs: -35, playing: null, lastRaiseAt: -Infinity, now: 10000 };

test('never above the cap, by any request', () => {
  for (const r of [-34.9, -30, 0, 100, Infinity]) {
    const n = nextLevel({ ...base, requested: r });
    assert.ok(n.level <= -35, `${r} → ${n.level}`);
  }
  assert.deepEqual(nextLevel({ ...base, requested: -20 }), { level: -35, changed: true, reason: 'cap' });
  assert.equal(nextLevel({ ...base, requested: NaN }).level, -45);
  assert.equal(nextLevel({ ...base, requested: -200 }).level, -80);
});

test('during a level check: raise ≤ +3 dB per action and ≤ 1 raise per 500 ms; lowering unlimited', () => {
  const p = { ...base, playing: 'levelCheck' };
  assert.deepEqual(nextLevel({ ...p, requested: -35 }), { level: -42, changed: true, reason: 'step' });
  assert.equal(nextLevel({ ...p, requested: -43, lastRaiseAt: 9800 }).reason, 'rate');
  assert.equal(nextLevel({ ...p, requested: -43, lastRaiseAt: 9500 }).level, -43);
  assert.equal(nextLevel({ ...p, requested: -70, lastRaiseAt: 9999 }).level, -70);
});

test('locked during measurement and identify', () => {
  assert.equal(nextLevel({ ...base, playing: 'measure', requested: -50 }).reason, 'locked');
  assert.equal(nextLevel({ ...base, playing: 'identify', requested: -50 }).level, -45);
});

test('on load: min(stored, −35 default), never above cap; reports what it lowered', () => {
  assert.deepEqual(levelOnLoad(-30, -20), { level: -35, loweredFrom: -30 });
  assert.deepEqual(levelOnLoad(-50, -20), { level: -50, loweredFrom: null });
  assert.deepEqual(levelOnLoad(-10, -20), { level: -35, loweredFrom: -20 });
  assert.deepEqual(levelOnLoad(-20, -35), { level: -35, loweredFrom: null }, 'cap = default: nothing to restore');
  assert.deepEqual(levelOnLoad(undefined, -20), { level: -35, loweredFrom: null });
  assert.equal(effective(-40, -3), -43); assert.equal(effective(-40, 5), -40); assert.equal(effective(-40, -30), -60);
});
