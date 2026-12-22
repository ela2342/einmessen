// Tolerance assertions with readable failure messages (value, expected, tolerance, context).
// Isomorphic (Node and browser): no node:assert import.
class ToleranceError extends Error {}
const assert = {
  ok(c, m) { if (!c) throw new ToleranceError(m); },
  equal(a, b, m) { if (a !== b) throw new ToleranceError(m ?? `${a} !== ${b}`); },
};

export function close(actual, expected, tol, what = 'value') {
  const d = Math.abs(actual - expected);
  assert.ok(Number.isFinite(actual) && d <= tol,
    `${what}: got ${actual}, expected ${expected} ± ${tol} (off by ${d})`);
}

// Largest absolute deviation between two arrays, with its index.
export function maxAbsDiff(a, b) {
  assert.equal(a.length, b.length, `length ${a.length} vs ${b.length}`);
  let m = 0, at = -1;
  for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (!(d <= m)) { m = d; at = i; } }
  return { max: m, index: at };
}

export function allClose(a, b, tol, what = 'array') {
  const { max, index } = maxAbsDiff(a, b);
  assert.ok(max <= tol, `${what}: max |diff| ${max} at index ${index} (got ${a[index]}, expected ${b[index]}), tol ${tol}`);
}
