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
