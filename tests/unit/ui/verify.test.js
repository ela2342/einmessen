// US-012 Verify mode: UI-side preconditions (no sound; the run path is gated separately).
import test from 'node:test';
import assert from 'node:assert/strict';

let V = null;
try { V = await import('../../../src/ui/state/verify.js'); } catch { /* preact import in node */ }
const skip = !V && 'verify view not importable in node';

test('verify preconditions: variant, filters loaded, a distinct allowed output per input', { skip }, () => {
  const inputs = [{ id: 'in-L', name: 'L' }, { id: 'in-R', name: 'R' }];
  const base = { designId: 'd1', filtersLoaded: true, feed: { 'in-L': 0, 'in-R': 1 }, inputs, together: false, allowed: [0, 1, 2] };
  assert.equal(V.verifyPrecondition(base), null);
  assert.match(V.verifyPrecondition({ ...base, designId: null }), /Choose the variant/);
  assert.match(V.verifyPrecondition({ ...base, filtersLoaded: false }), /Filters loaded/);
  assert.match(V.verifyPrecondition({ ...base, feed: { 'in-L': 0 } }), /feeds R/);
  assert.match(V.verifyPrecondition({ ...base, feed: { 'in-L': 0, 'in-R': 0 } }), /its own output/);
  assert.match(V.verifyPrecondition({ ...base, feed: { 'in-L': 0, 'in-R': 5 } }), /Output 6 is blocked/);
});

test('BUG-045: a verify take names its input from verifyInputs (legacy session: a custom main "Front" on out 4 → in-4 → "Front")', async () => {
  const { verifyInputName } = await import('../../../src/ui/state/verify.js');
  const setup = { channels: [{ out: 0, role: 'L', kind: 'main', name: 'L' }, { out: 3, role: 'Front', kind: 'main', name: 'Front' }, { out: 2, role: 'Sub', kind: 'sub', name: 'Sub' }], timingRefOut: 0 };
  assert.equal(verifyInputName(setup, 'in-L'), 'L');
  assert.equal(verifyInputName(setup, 'in-4'), 'Front');
  assert.equal(verifyInputName({ topology: { inputs: [{ id: 'in-x', name: 'Stage' }], drivers: [], routes: [], edges: [], speakers: [] } }, 'in-x'), 'Stage');
  assert.equal(verifyInputName(setup, 'in-9'), '9');
});
