// BUG-141 (staggered plot builds): a panel built with uPlot's deferred init draws for the first time one frame later.
// While it waits, the group skips series, visibility and data updates for it; the init frame replays them all through
// sync (PlotGroup._syncSeries: same series ids → their show/hidden state and the data; different ids → re-added series),
// so nothing that changed in between is lost (AD review). Pure, so it can be tested without uPlot or a DOM.

/** → true if it ran the first draw; false if the panel was rebuilt or destroyed meanwhile (then nothing happens). */
export function finishDeferredInit(p, u, init, sync) {
  if (!p || p.u !== u || !p.initPending) return false;
  p.initPending = false;
  init();
  sync(p);
  return true;
}
