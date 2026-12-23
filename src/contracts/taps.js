// Shared tap re-validation (AD PV-9, architecture §6/§12.1, design-spec F-41/F-93). Used by the engine preview and by
// the store's filter export: a DesignResult's `cutOnlyPass` is only a hint; taps from IDB or a session import are
// re-checked before they may be rendered or exported. Self-contained (contracts import nothing from engine/store).
//   - every tap finite;
//   - length ≤ 2.0 s of taps at the filter's rate (88 200 / 96 000 / 192 000 at 44.1 / 48 / 96 kHz, F-93);
//   - max gain by exact DFT with ≥ 8× zero-padding over 0…fs/2 ≤ 0.0 dB (F-41, cut-only, D-002).

import { SAMPLE_RATES } from './constants.js';

export const MAX_TAP_SECONDS = 2.0;
export const DFT_OVERSAMPLE = 8;

function fftInPlace(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, ang = -2 * Math.PI / len;
    // twiddles per stage from a table (exact per entry)
    const cw = new Float64Array(h), sw = new Float64Array(h);
    for (let k = 0; k < h; k++) { cw[k] = Math.cos(ang * k); sw[k] = Math.sin(ang * k); }
    for (let i = 0; i < n; i += len) for (let k = 0; k < h; k++) {
      const a = i + k, b = a + h, tr = re[b] * cw[k] - im[b] * sw[k], ti = re[b] * sw[k] + im[b] * cw[k];
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
    }
  }
}

/** Max |H| in dB over 0…fs/2 by DFT with ≥ 8× zero-padding (power-of-two length). Returns { maxGainDb, atHz }. */
export function maxGainDb(taps, sampleRate) {
  let n = 1; while (n < DFT_OVERSAMPLE * taps.length) n <<= 1;
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < taps.length; i++) re[i] = taps[i];
  fftInPlace(re, im);
  let best = -Infinity, at = 0;
  for (let k = 0; k <= n / 2; k++) { const p = re[k] * re[k] + im[k] * im[k]; if (p > best) { best = p; at = k; } }
  return { maxGainDb: 10 * Math.log10(Math.max(best, 1e-300)), atHz: at * sampleRate / n };
}

/**
 * Re-validate one filter's taps. Returns { ok, problems: string[], lengthSamples, maxGainDb, atHz }.
 * Max gain must be ≤ 0.0 dB exactly (no tolerance; the design trims by −(max + 0.01 dB), F-41).
 */
export function validateTaps(taps, sampleRate) {
  const problems = [];
  if (!(taps instanceof Float32Array) && !(taps instanceof Float64Array)) return { ok: false, problems: ['taps must be a Float32Array/Float64Array'] };
  if (!SAMPLE_RATES.includes(sampleRate)) problems.push(`sample rate ${sampleRate} not supported`);
  const maxLen = Math.round(MAX_TAP_SECONDS * sampleRate);
  if (!taps.length) problems.push('no taps');
  if (taps.length > maxLen) problems.push(`${taps.length} taps exceed ${MAX_TAP_SECONDS} s (${maxLen}) at ${sampleRate} Hz (F-93)`);
  for (let i = 0; i < taps.length; i++) if (!Number.isFinite(taps[i])) { problems.push(`non-finite tap at index ${i}`); break; }
  let g = { maxGainDb: NaN, atHz: NaN };
  if (!problems.length) {
    g = maxGainDb(taps, sampleRate);
    if (!(g.maxGainDb <= 0)) problems.push(`max gain ${g.maxGainDb.toFixed(4)} dB at ${g.atHz.toFixed(1)} Hz > 0.0 dB (cut-only, D-002/F-41)`);
  }
  return { ok: problems.length === 0, problems, lengthSamples: taps.length, maxGainDb: g.maxGainDb, atHz: g.atHz };
}

/**
 * Re-validate every filter of a DesignResult (or a filter list). `cutOnlyPass` is only a hint: if it says true but a
 * filter fails, or says false, the set is refused. Returns { ok, perFilter: [{ out, role, ...validateTaps }], problems }.
 */
export function validateFilterSet(result) {
  const filters = result?.filters ?? [], problems = [];
  const perFilter = filters.map((f) => ({ out: f.out, role: f.role, ...validateTaps(f.taps, f.sampleRate) }));
  if (!filters.length) problems.push('no filters');
  for (const f of perFilter) if (!f.ok) problems.push(`${f.role ?? f.out}: ${f.problems.join('; ')}`);
  if (result?.checks && result.checks.cutOnlyPass !== true) problems.push('design says cutOnlyPass = false');
  if (result?.checks?.cutOnlyPass === true && perFilter.some((f) => !f.ok)) problems.push('cutOnlyPass = true contradicts the re-validated taps (PV-9)');
  return { ok: problems.length === 0, perFilter, problems };
}
