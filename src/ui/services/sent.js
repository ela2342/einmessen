// US-023 (ux-spec §12.7 "Sent and heard"): the spectrum of what einmessen sends to the speakers, display only. Static per
// program (worker-engine stimulusBandSpectrum, same band centres as the mic RTA); during a ramp it follows the level that
// plays now (adapter.outputLevelNow()). Digital dBFS RMS per band at the output, before the amplifier chain: compare shapes
// with the mic, not numbers. Pure: the engine functions and the levels are passed in.

export const SENT_TEXT = Object.freeze({
  testSignal: 'Sent to the speakers · test signal',
  nothing: 'Nothing is being sent right now.',
  axis: 'dBFS, the digital level sent to your interface',
});

const p10 = (db) => (Number.isFinite(db) ? 10 ** (db / 10) : 0);

/**
 * One curve from per-output stimulus spectra: each output shifted by (level playing now − its declared level), then
 * power-summed over `outs` (or the one chosen output). perOut: stimulusBandSpectrum(...) result; levelNow: { [out]: dBFS }.
 * → { fHz, dbfs, outs, hpHz } | null (nothing playing / no data).
 */
export function sentCurve(perOut, levelNow, { outs = null, only = null } = {}) {
  if (!perOut || !levelNow) return null;
  const keys = Object.keys(perOut).map(Number).filter((o) => (only !== null ? o === only : !outs || outs.includes(o)) && Number.isFinite(levelNow[o]));
  if (!keys.length) return null;
  const f = perOut[keys[0]].fHz, acc = new Float64Array(f.length);
  for (const o of keys) {
    const s = perOut[o], shift = levelNow[o] - s.levelDbfsRms;
    for (let i = 0; i < f.length; i++) acc[i] += p10(s.dbfs[i] + shift);
  }
  const dbfs = Float32Array.from(acc, (p) => (p > 0 ? 10 * Math.log10(p) : -Infinity));
  const hps = keys.map((o) => perOut[o].hpHz).filter(Number.isFinite);
  return { fHz: f, dbfs, outs: keys, hpHz: hps.length ? Math.max(...hps) : null };
}
