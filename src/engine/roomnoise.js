// Room noise, ONE estimator for both uses (team-lead 2026-12-23): Setup §5 "Record room noise" (recordRoomNoise, 10 s,
// 1/3 oct on programSpectrum's 31 bands) and the programme-diff ambient (live.captureAmbient, 10 s, 1/6 oct, AE E-61).
// Capture only, NO output. The estimator is the live RTA's (Z weighting, multi-resolution, resolution-limited rule,
// 'inf' average over its frames at hop fs/15), so the result compares 1:1 with the RTA lanes and the diff; mic cal applied
// per bin if given (calibrated: true + micCalSha), else raw. Refused while anything plays; a playback that starts during
// the capture discards it.

import { Rta, rtaSizes } from './live/rta.js';
import { THIRDS } from './interim.js';
import { CAPTURE_LEAD_S } from './io/gate-constants.js';
import { analogWeightingDb } from './live/weighting.js';
import { splCalibration } from './cal.js';

export const ROOM_NOISE_DEFAULT_S = 10;                               // AE: 10 s for both uses (≈ ±0.8 dB at 20–31 Hz; 5 s ≈ ±1.3 dB)
export const AMBIENT_DEFAULT_S = 10;
const db10 = (x) => 10 * Math.log10(Math.max(x, 1e-300));
// 1/3 oct: exactly programSpectrum's 31 centres (19.7 Hz … 20.2 kHz); other fractions: the RTA's 20 Hz–20 kHz grid
const rangeFor = (bands) => (bands === 3 ? [THIRDS[0] * 0.999, THIRDS[THIRDS.length - 1] * 1.001] : [20, 20000]);

/** E-80: the A-weighted broadband level (dBFS) formed from band levels (dBFS) at centres fHz; null without bands. */
export function aWeightedFromBands(dbs, fHz) {
  if (!dbs) return null;
  let p = 0; for (let i = 0; i < dbs.length; i++) if (Number.isFinite(dbs[i])) p += Math.pow(10, (dbs[i] + analogWeightingDb('A', fHz[i])) / 10);
  return p > 0 ? db10(p) : -Infinity;
}
/** E-80: the SPL figure for an A-weighted band sum: bands with the cal curve applied already contain cal(1 kHz). */
export function splForDbaFs(dbaFs, calibrated, cal) {
  const o = calibrated ? cal.offsetCalibratedDb : cal.offsetDb;
  return o === null || dbaFs === null ? null : Object.freeze({ dbA: dbaFs + o, status: cal.status, warnings: cal.warnings });
}

/**
 * Streaming room-noise estimator. push(Float32Array) any chunk sizes; result({ durationS }) →
 * { dbfsRms, spectrum, fHz, bands, calibrated, micCalSha, at, durationS }. Needs ≥ one LF frame (65536 / 131072 samples).
 */
export class NoiseEstimator {
  constructor({ fs, bands = 3, micCal = null, input = null }) {
    this.fs = fs; this.bands = bands; this.micCal = micCal; this.input = input;
    this.r = new Rta({ fs, bands, weighting: 'Z', averaging: 'inf', rangeHz: rangeFor(bands) });
    if (micCal) this.r.setMicCal(micCal);
    const { nLF } = rtaSizes(fs);
    this.ring = new Float64Array(nLF + 8192); this.head = 0; this.filled = 0; this.sinceHop = 0; this.hop = Math.round(fs / 15);
    this.ss = 0; this.n = 0;
  }
  push(x) {
    const R = this.ring, N = R.length;
    for (let i = 0; i < x.length; i++) {
      R[this.head] = x[i]; this.head = (this.head + 1) % N; this.ss += x[i] * x[i]; this.n++;
      if (this.filled < N) this.filled++;
      if (++this.sinceHop >= this.hop) { this.sinceHop = 0; if (this.filled >= this.r.nLF) this.r.frame(R, this.head); }
    }
  }
  get frames() { return this.r.count; }
  result(extra = {}) {
    const e = this.r.read();
    // E-80 (AE): the broadband A-weighted figure formed from the bands (display: "≈ x dB(A)"); with a cal → ≈ dB(A) SPL
    const dbaFs = aWeightedFromBands(e.dbfs, e.fHz);
    const spl = splForDbaFs(dbaFs, e.calibrated, splCalibration(this.micCal, { input: this.input }));
    return { dbfsRms: db10(this.ss / Math.max(1, this.n)), spectrum: e.dbfs, fHz: e.fHz, bands: this.bands, calibrated: e.calibrated,
             micCalSha: e.micCalSha, at: new Date().toISOString(), durationS: this.n / this.fs, dbaFs, spl, ...extra };
  }
}

/**
 * recordRoomNoise({ adapter, client, durationS = 10, bands = 3, micCal, signal }) →
 *   { ok: true, dbfsRms, spectrum: Float32Array, fHz, bands, at, calibrated, micCalSha, durationS, dbaFs, spl: null | { dbA, status, warnings } }
 * | { ok: false, code: 'not-open'|'busy'|'aborted'|'capture-gap'|'capture-late'|'duration', message }
 */
export async function recordRoomNoise({ adapter, client, durationS = ROOM_NOISE_DEFAULT_S, bands = 3, micCal = null, signal } = {}) {
  const fail = (code, message) => ({ ok: false, code, message });
  if (!adapter?.openInfo) return fail('not-open', 'audio is not open');
  if (!(durationS >= 2 && durationS <= 30)) return fail('duration', 'room noise: 2…30 s');
  if (adapter.isPlaying) return fail('busy', 'something is playing: room noise needs silence');
  if (signal?.aborted) return fail('aborted', 'cancelled');
  const fs = adapter.openInfo.sampleRate, n = Math.round(durationS * fs), start = adapter.nowFrame() + Math.round(CAPTURE_LEAD_S * fs);
  let contaminated = false;
  const off = adapter.on('state', (st) => { if (st === 'playing') contaminated = true; });
  const { port1, port2 } = new MessageChannel();
  let cap = null;
  try {
    const p = client.capture(start, n, port1, { signal });
    cap = adapter.capture(start, n, port2);
    const { samples } = await p;
    if (signal?.aborted) return fail('aborted', 'cancelled');
    if (contaminated || adapter.isPlaying) return fail('busy', 'a playback started during the room-noise capture: discarded');
    const est = new NoiseEstimator({ fs, bands, micCal, input: { label: adapter.openInfo.inputLabel ?? null, channel: adapter.openInfo.micChannel ?? 0 } });
    est.push(samples);
    return { ok: true, ...est.result({ durationS }) };
  } catch (e) {
    try { cap?.end?.(); } catch { /* ended */ }                       // CL-1
    if (signal?.aborted || e?.code === 'aborted') return fail('aborted', 'cancelled');
    return fail(e?.code === 'capture-late' ? 'capture-late' : 'capture-gap', e?.message ?? String(e));
  } finally { off?.(); }
}
