// BUG-095 (worker-live's 4× profile: the heartbeat gaps ≥ 200 ms were the ladder's own DSP on the main thread — the
// ambient stats, every check's presence correlation and the trip's short windows): the ladder's spectral work, pure, so it
// runs in the engine worker (rpc op 'ladderDsp') and, for tests and the inline client, anywhere. Node and browser.
import { rfft, fftPlanTables } from './dsp/fft.js';
import { bandPresence, PRESENCE_MAX_LAG_S, PRESENCE_WINDOW_S } from './presence.js';
import { periodicPinkUnit, channelPeriod } from './stimulus.js';
import { signalShapeIssues } from './io/signal-shape.js';

const db10 = (x) => 10 * Math.log10(Math.max(x, 1e-300));

/** Broadband and in-band level of a mic window (E-70c): { ms, rmsDbfs, peakDbfs, inBand }. Hann-windowed spectrum. */
export function stats(x, fs, band) {
  let ss = 0, pk = 0;
  for (let i = 0; i < x.length; i++) { ss += x[i] * x[i]; const a = Math.abs(x[i]); if (a > pk) pk = a; }
  // Hann-windowed (E-70c, QE v1.51 d): a rectangular window leaks a strong low band (a sub path) into the 200 Hz bins and
  // made the in-band power of a sub on a main output fluctuate by ±2 dB (false 'ladder-nonlinear'); the window's scale
  // cancels in the in-band fraction pb/all
  const off = Math.max(0, x.length - 65536), m = x.length - off, w = new Float64Array(m);
  for (let i = 0; i < m; i++) w[i] = x[off + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / m));
  const N = 65536, X = rfft(w, N), df = fs / N;
  let pb = 0, all = 0;
  for (let k = 1; k < N / 2; k++) { const p = X.re[k] ** 2 + X.im[k] ** 2; all += p; if (k * df >= band[0] && k * df <= band[1]) pb += p; }
  const ms = ss / x.length;
  return { ms, rmsDbfs: db10(ms), peakDbfs: 20 * Math.log10(Math.max(pk, 1e-15)), inBand: all > 0 ? ms * pb / all : 0 };
}

/**
 * A batch of ladder DSP tasks on one mic span: x = mic frames [x0, x0 + x.length); refs[i] = { ref, ref0 } the played
 * reference for frames [ref0, ref0 + ref.length); tasks: { kind: 'stats', a, b, band } | { kind: 'presence', a, b, bands,
 * ref: index into refs }. → the results in task order (stats → stats(); presence → bandPresence()).
 */
export function runLadderDsp({ x, x0, refs = [], fs, tasks }) {
  return tasks.map((t) => {
    const y = x.subarray(t.a - x0, t.b - x0);
    if (t.kind === 'stats') return stats(y, fs, t.band);
    const r = refs[t.ref];
    const refAt = { fill(k0, out) { for (let i = 0; i < out.length; i++) { const j = k0 - r.ref0 + i; out[i] = j >= 0 && j < r.ref.length ? r.ref[j] : 0; } } };
    return bandPresence(y, t.a, refAt, fs, t.bands, t.maxLagS ? { maxLagS: t.maxLagS } : {});
  });
}

/**
 * Pre-warm the FFT plans the ladder uses (worker-live: the first build of a large size cost 52–55 ms inside a check): one
 * stats window and a presence correlation for the 2 s (mains) and 4 s (sub) windows. → the window sizes warmed.
 */
export function warmLadderDsp(fs, windowsS = [PRESENCE_WINDOW_S, 4]) {
  stats(new Float32Array(Math.round(0.5 * fs)), fs, [200, 5000]);
  for (const wS of windowsS) {
    const n = Math.round(wS * fs), y = new Float32Array(n);
    bandPresence(y, 0, () => 0, fs, { in: [200, 5000] }, { maxLagS: PRESENCE_MAX_LAG_S });
  }
  return windowsS;
}

/** BUG-095: the FFT plan tables of the given sizes (fft.js fftPlanTables), built here for the main thread's governor. */
export function fftPlans(sizes) { return sizes.map((n) => fftPlanTables(n)); }

/**
 * BUG-095: the ladder's per-channel periodic pink units (E-03), computed in the engine worker before the ladder plays, so
 * the main thread only scales and repeats them (stimulus.js primePinkUnit). params: [{ seed, L, fs, bandHz, version, hpHz }].
 */
export function ladderPinkUnits(params) {
  // COPIES (worker-live's ×4 telemetry: every worker shape verdict failed with "crest NaN dB"): the rpc reply TRANSFERS
  // its typed arrays, and returning the cached units themselves detached this thread's own cache — the next shapeChecks
  // then checked an empty unit. As fftPlanTables does, the cache stays intact and the copies travel.
  return params.map((p) => {
    const u = periodicPinkUnit(p);
    return { ...u, x: u.x.slice(), ...(u.xUnfiltered ? { xUnfiltered: u.xUnfiltered.slice() } : {}) };
  });
}

/**
 * BUG-095 (worker-live, 821c62c ×4: the first play per channel paid ≈ 220 ms for signalShapeIssues' FFT on the main
 * thread): the governor's E-12a shape check of each ladder channel's period — the SAME function on the SAME deterministic
 * unit (channelPeriod at the channel's level) — run here before the ladder plays. → [{ issues: string[] }] per param.
 * params: [{ seed, L, fs, bandHz, version, hpHz, levelDbfsRms }].
 */
export function ladderShapeChecks(params) {
  return params.map((p) => ({ issues: signalShapeIssues(channelPeriod(p).period, p.fs, p.bandHz, p.hpHz ?? null) }));
}
