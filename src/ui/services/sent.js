// US-023 (ux-spec §12.7 "Sent and heard"): the spectrum of what einmessen sends to the speakers, display only. Static per
// program (worker-engine stimulusBandSpectrum, same band centres as the mic RTA); during a ramp it follows the level that
// plays now (adapter.outputLevelNow()). Digital dBFS RMS per band at the output, before the amplifier chain: compare shapes
// with the mic, not numbers. Pure: the engine functions and the levels are passed in.

export const SENT_TEXT = Object.freeze({
  testSignal: 'Sent to the speakers · test signal',
  nothing: 'Nothing is being sent right now.',
  axis: 'dBFS, the digital level sent to your interface',
  // §12.7/§12.8 (US-024): in the live monitor the sent pane shows the programme input (what goes to the PA)
  programme: (label) => `Sent to the PA · programme input${label ? ` ${label}` : ''}`,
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

/**
 * The per-output stimulus spectra for what plays now, from the governor-checked 'playing' event (audio.checked):
 * a measurement plan (kind 'plan') via the measure service's plan, else the pink stimulus per output (same level and
 * protection HP). eng = the engine module; planFor(eng) = the current measurement plan. → { [out]: spectrum } | null.
 */
export function sentSpectraFor(checked, eng, { planFor = null, bands = 24 } = {}) {
  if (!checked || !checked.playing || !eng || typeof eng.stimulusBandSpectrum !== 'function') return null;
  try {
    if (checked.kind === 'plan' && planFor) return eng.stimulusBandSpectrum(planFor(eng), { bands });
    if (typeof eng.pinkProgram !== 'function') return null;
    const out = {};
    for (const o of checked.outs || []) {
      const lv = checked.levelDbfsRms[o];
      if (!Number.isFinite(lv)) continue;
      const prog = eng.pinkProgram({ out: o, levelDbfsRms: lv, durationS: 2, stimulusHpHz: checked.stimulusHpHz ? checked.stimulusHpHz[o] ?? null : null });
      Object.assign(out, eng.stimulusBandSpectrum(prog, { bands }));
    }
    return Object.keys(out).length ? out : null;
  } catch { return null; }
}
