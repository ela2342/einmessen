// Live data for the monitor dock (ux-spec §12, architecture §13.1). Uses the engine's `live.subscribe` when it exists;
// until then a UI-side STAND-IN derived from adapter.meter (unweighted RMS/peak, no spectrum), clearly labelled as such.
// Sound-level figures (ux-spec §10.2.1): L_S (slow, 1 s exponential), Leq since reset (energy mean), peak since reset.

const SLOW_TAU_S = 1;

export function createSlm() {
  let ls = null, eqSum = 0, eqN = 0, since = Date.now(), peak = -Infinity, clipAt = null, lastT = null;
  return {
    /** Feed one meter reading (dBFS RMS over ~100 ms, peak dBFS). */
    push({ rmsDbfs, peakDbfs }, t = Date.now()) {
      const p = 10 ** (rmsDbfs / 10);
      const dt = lastT === null ? 0.1 : Math.max(0.001, (t - lastT) / 1000); lastT = t;
      const a = 1 - Math.exp(-dt / SLOW_TAU_S);
      ls = ls === null ? p : ls + a * (p - ls);
      eqSum += p * dt; eqN += dt;
      if (peakDbfs > peak) peak = peakDbfs;
      if (peakDbfs >= -1) clipAt = t;
    },
    get() {
      return { ls: ls === null ? null : 10 * Math.log10(ls), leq: eqN ? 10 * Math.log10(eqSum / eqN) : null, peak: Number.isFinite(peak) ? peak : null, since, clipAt };
    },
    reset(t = Date.now()) { const prev = { eqSum, eqN, since, peak }; eqSum = 0; eqN = 0; since = t; peak = -Infinity; return () => { ({ eqSum, eqN, since, peak } = prev); }; },
    clearClip() { clipAt = null; },
  };
}

/**
 * Subscribe to live figures. cb({ slm: {ls, leq, peak, since, clipAt}, rta: null | { fHz, db }, source: 'engine'|'stand-in' }).
 * Returns { unsubscribe, reset(), clearClip(), source }.
 */
export function subscribeLive(adapter, cb, { now = () => Date.now() } = {}) {
  const engineLive = adapter && adapter.engine && adapter.engine.live;
  if (engineLive && typeof engineLive.subscribe === 'function') {
    const off = engineLive.subscribe({ layer: 'slm' }, (x) => cb({ slm: x, rta: null, source: 'engine' }));
    return { unsubscribe: off, reset: () => engineLive.reset && engineLive.reset(), clearClip: () => engineLive.clearClip && engineLive.clearClip(), source: 'engine' };
  }
  const slm = createSlm();
  const off = adapter && adapter.meter ? adapter.meter((m) => { slm.push(m, now()); cb({ slm: slm.get(), rta: null, source: 'stand-in' }); }) : () => {};
  return { unsubscribe: off, reset: () => slm.reset(now()), clearClip: () => { slm.clearClip(); cb({ slm: slm.get(), rta: null, source: 'stand-in' }); }, source: 'stand-in' };
}
