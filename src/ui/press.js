// BUG-019: layout must never change between a pointer press and its release, or the click lands elsewhere.
// UI reactions to a press that move things (collapsing sections, shrinking labels) wait until the click is done.

/**
 * Run `fn` now, unless a pointer press is in progress (pointerdown, or the focusin it causes): then after the release
 * and its click (pointerup → click run in the same task; the timeout runs after both). Exported for tests.
 */
let pressing = false;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', () => { pressing = true; }, true);
  const end = () => { setTimeout(() => { pressing = false; }, 0); };
  document.addEventListener('pointerup', end, true);
  document.addEventListener('pointercancel', end, true);
}
export function deferUntilPressEnds(fn, e, doc = typeof document !== 'undefined' ? document : null) {
  const press = (e && e.type === 'pointerdown') || pressing;
  if (!press || !doc) { fn(); return; }
  const done = () => { doc.removeEventListener('pointerup', done, true); doc.removeEventListener('pointercancel', done, true); setTimeout(fn, 0); };
  doc.addEventListener('pointerup', done, true);
  doc.addEventListener('pointercancel', done, true);
}

