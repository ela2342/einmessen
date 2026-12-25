// Live data for the monitor dock (ux-spec §12, architecture §13.1). Uses the engine's createLive() when it exists;
// until then a UI-side STAND-IN derived from adapter.meter (unweighted RMS/peak, no spectrum), clearly labelled as such.
// Sound-level figures (ux-spec §10.2.1): L_S (slow, 1 s exponential), Leq since reset (energy mean), peak since reset.

const SLOW_TAU_S = 1;
/** Every SLM weighting × time combination the dock can show; all run at once on the live pipeline. 'Zwide' = the Z variant
 * "wide, like REW" (engine E-61d v1.127, ux-spec v1.172); an engine without it refuses it and the UI offers IEC Z only. */
export const SLM_COMBOS = Object.freeze([['A', 'S'], ['A', 'F'], ['C', 'S'], ['C', 'F'], ['Z', 'S'], ['Z', 'F'], ['Zwide', 'S'], ['Zwide', 'F']]);
/** ux-spec v1.172: the engine weighting for the dock's choice (weighting A|C|Z + zBand iec|wide). */
export const engineWeighting = ({ weighting = 'A', zBand = 'iec' } = {}) => (weighting === 'Z' && zBand === 'wide' ? 'Zwide' : weighting);
/** ux-spec v1.172: the band line of the value tooltip (Z only). */
export const Z_BAND_TEXT = Object.freeze({ Z: 'Z (IEC 61672): 10 Hz–20 kHz', Zwide: 'Z wide: ≈ 2 Hz–20 kHz, like REW' });
const PEAK_KEY = 'AS';

/** SPL figure labels for a weighting/time setting; the peak is always C-weighted (LCpeak, ux-spec §10.2.1/§12.2). */
export function splLabels({ weighting = 'A', time = 'S' } = {}) {
  // ux-spec v1.172: Z wide → LZwS / LZwF / LZweq, unit "(Z wide)"
  const letter = weighting === 'Zwide' ? 'Zw' : weighting, unitW = weighting === 'Zwide' ? 'Z wide' : weighting;
  return { ls: `L${letter}${time}`, leq: `L${letter}eq`, peak: 'LCpeak', unit: `dBFS(${unitW}) · ${time === 'F' ? 'Fast' : 'Slow'} · relative` };
}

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
/** Subscribe if the engine knows the layer (older engines: no programme layers). */
function safeSub(live, spec, cb) { try { return live.subscribe(spec, cb); } catch { return () => {}; } }

export function subscribeLive(adapter, cb, { now = () => Date.now(), weighting = 'A', time = 'S' } = {}) {
  // engine live API (architecture §13.1): createLive({mode}) → { subscribe(spec, cb), reset(layer), attach(adapter), setMicCal }
  const eng = adapter && adapter.engine;
  if (eng && typeof eng.createLive === 'function' && adapter.raw) {
    const live = eng.createLive({ mode: typeof Worker === 'function' ? 'worker' : 'inline' });
    live.attach(adapter.raw);
    let slm = null, rta = null, since = now(), peak = null, clipAt = null;
    let prog = { rta: null, slm: null };   // §13.2 programme layers (emit only while a programme input is open)
    let meter = null;   // BUG-021: the mic meter's RMS from the same live pipeline as the dock (Z, Fast)
    const emit = () => cb({ slm, rta, meter, programme: prog.rta || prog.slm || prog.diff ? prog : null, source: 'engine', zWide: weightings.has('Zwide') });
    // BUG-100 follow-up: every weighting × time combination runs all the time on the one pipeline, like a real sound level
    // meter, so switching A/C/Z or Slow/Fast is instant: no new pipeline, no "—" or "relative" flash while the mic cal is
    // re-sent, no Slow figure ramping up from scratch, and LAeq / LCpeak keep accumulating since the last reset
    let sel = null;   // set below, once the engine's weightings are known (Z wide falls back to IEC Z where it's missing)
    const lastBy = new Map();
    const toSlm = (e) => ({ ls: e.levelDbfs, leq: e.leqDbfs, peak, since, clipAt, splOffsetDb: e.splOffsetDb ?? null, weighting: e.weighting, timeWeighting: e.timeWeighting,
      // E-80 (display only): dB SPL from the cal file; status 'provisional' | 'verified' | null (dBFS only)
      splStatus: e.splStatus ?? null, spl: e.spl ?? null, splWarnings: Array.isArray(e.splWarnings) ? e.splWarnings : [],
      leq10sDbfs: e.leq10sDbfs ?? null, leq10sPartial: e.leq10sPartial ?? null, leqT: e.leqT ?? null });   // rolling Leq_T (DIN 15905-5 preset)
    // what this engine offers: Z wide only where it exports it (SLM_WEIGHTINGS); an older engine would refuse it in its worker
    const weightings = new Set(Array.isArray(eng.SLM_WEIGHTINGS) ? eng.SLM_WEIGHTINGS : ['A', 'C', 'Z']);
    const keyOf = (w, t) => `${weightings.has(w) ? w : w === 'Zwide' ? 'Z' : w}${t}`;
    sel = keyOf(weighting, time);
    // A/C/Z × S/F run all the time (instant switching, LAeq/LCpeak keep accumulating); the two Z-wide meters run only while
    // Z wide is chosen (team-lead: fewer meters on a loaded machine; a switch to Z wide starts them, its Slow figure settles)
    const subs = new Map();
    const subscribeCombo = (w, t) => live.subscribe({ layer: 'slm', weighting: w, timeWeighting: t }, (e) => {
      const k = `${w}${t}`;
      if (k === PEAK_KEY) {   // LCpeak and the clip LED don't depend on the weighting: one source for them
        if (e.lcpeakDbfs !== null && e.lcpeakDbfs !== undefined && e.lcpeakDbfs >= -1) clipAt = e.at ?? now();
        peak = e.lcpeakDbfs ?? peak;
      }
      // BUG-021: the mic meter's RMS (Z, Fast) comes from the same pipeline as the dock
      if (k === 'ZF') meter = { rmsDbfs: e.levelDbfs, peakDbfs: Number.isFinite(e.peakRecentDbfs) ? e.peakRecentDbfs : null, at: Date.now() };   // receipt time (e.at is engine time in s)
      lastBy.set(k, e);
      if (k === sel) slm = toSlm(e);
      if (k === sel || k === 'ZF') emit();
    });
    const ensure = () => {
      const wantWide = sel === 'ZwideS' || sel === 'ZwideF';
      for (const [w, t] of SLM_COMBOS) {
        if (!weightings.has(w)) continue;
        const k = `${w}${t}`, want = w !== 'Zwide' || wantWide;
        if (want && !subs.has(k)) subs.set(k, subscribeCombo(w, t));
        if (!want && subs.has(k)) { subs.get(k)(); subs.delete(k); lastBy.delete(k); }
      }
    };
    ensure();
    const offS = () => { for (const f of subs.values()) f(); subs.clear(); };
    // the live RTA arrives already calibrated when a cal is set (calibrated + micCalSha): plot as source 'live', never applyCal
    const offR = live.subscribe({ layer: 'rta', bands: 3, weighting: 'Z', averaging: 'S', peakHold: true }, (e) => { rta = e; emit(); });
    const offPR = safeSub(live, { layer: 'programme-rta', channel: 'sum', bands: 3, weighting: 'Z', averaging: 'S' }, (e) => { prog = { ...prog, rta: e }; emit(); });
    const offPS = safeSub(live, { layer: 'programme-slm', timeWeighting: 'F' }, (e) => { prog = { ...prog, slm: e }; emit(); });
    // §13.2 / D-039: mic − programme (power ratio of long-averaged spectra, τ 15 s) — analysis only, never a measurement
    const offPD = safeSub(live, { layer: 'programme-diff', tauS: 15 }, (e) => { prog = { ...prog, diff: e }; emit(); });
    return {
      unsubscribe: () => { offS(); offR(); offPR(); offPS(); offPD(); },
      /** Switch the shown weighting/time at once, from the already running meter (BUG-100 follow-up). */
      zWide: () => weightings.has('Zwide'),
      select: ({ weighting: w = 'A', time: t = 'S' } = {}) => { sel = keyOf(w, t); ensure(); const e = lastBy.get(sel); slm = e ? toSlm(e) : null; emit(); },
      reset: () => { live.reset('slm'); live.reset('rta'); since = now(); peak = null; return null; },   // the dock reset also clears the RTA peak hold
      clearClip: () => { clipAt = null; if (slm) slm = { ...slm, clipAt }; emit(); },
      setMicCal: (c) => live.setMicCal && live.setMicCal(c),
      engineLive: live,   // the live TF subscribes its 'tf' layer on the same live pipeline (US-007)
      source: 'engine',
    };
  }
  const slm = createSlm();
  const off = adapter && adapter.meter ? adapter.meter((m) => { slm.push(m, now()); cb({ slm: slm.get(), rta: null, source: 'stand-in' }); }) : () => {};
  return { unsubscribe: off, reset: () => slm.reset(now()), clearClip: () => { slm.clearClip(); cb({ slm: slm.get(), rta: null, source: 'stand-in' }); }, source: 'stand-in' };
}

/**
 * Bands the RTA can't resolve at its FFT length (event.resolutionLimited, AE multi-resolution rule, architecture §13.1):
 * contiguous runs → hatched x-bands. Band edges = centre · 2^(±1/(2·bands)).
 */
export function limitedBands(rta) {
  if (!rta || !rta.fHz || !rta.resolutionLimited) return [];
  const half = Math.pow(2, 1 / (2 * (rta.bands || 3)));
  const out = [];
  let run = null;
  for (let i = 0; i < rta.fHz.length; i++) {
    if (rta.resolutionLimited[i]) {
      if (!run) run = { type: 'xband', x0: rta.fHz[i] / half, x1: rta.fHz[i] * half, hatch: 'rgba(160,160,170,0.22)', label: 'resolution-limited' };
      else run.x1 = rta.fHz[i] * half;
    } else if (run) { out.push(run); run = null; }
  }
  if (run) out.push(run);
  return out;
}
