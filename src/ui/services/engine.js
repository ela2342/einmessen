// Lazy access to the engine's public API (src/engine/index.js, architecture §3.4) — the only engine module the UI
// imports. Until worker-engine ships index.js, `engine()` resolves to null and the UI shows "needs the engine".
let cached;
export function engine() {
  if (cached === undefined) cached = import('../../engine/index.js').then((m) => m, () => null);
  return cached;
}
