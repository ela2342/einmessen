// Filter-set export (architecture §6, US-005, D-002, D-005): store-only zip with
//   FIR_<variant>_Tops.wav (2 ch: L, R) + FIR_<variant>_Sub.wav (mono)    layout 'tops-sub' (default, METHOD §9)
//   FIR_<variant>_<role>.wav (mono each)                                    layout 'per-channel'
//   meta.json (integration contract, also for mugge) + README.txt (human summary).
// WAVs: 48 kHz IEEE float 32-bit, taps written exactly as designed (no normalisation, no make-up gain).
// The gains statement is computed here, at export time (not by the design).

import { encodeWavFloat32 } from './wav.js';
import { writeZip } from './zip.js';
import { safeName } from './codec.js';
import { stripDiagnostics } from './strip.js';
import { SAMPLE_RATES } from '../contracts/constants.js';

/** JSON replacer: typed arrays (e.g. a roll-off modelOverride in params) as plain number lists. */
const plainArrays = (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v);

export const FILTER_FORMAT = 'einmessen-filters';
export const FILTER_FORMAT_VERSION = 1;

export class ExportError extends Error {
  constructor(code, message) { super(message || code); this.name = 'ExportError'; this.code = code; }
}

/**
 * How the target system feeds the sub (audio-engineer ruling): the design assumes sub input = L + R (sum). A system that
 * averages, (L+R)/2 (e.g. a stereo track on a mono output), needs +6.02 dB on the sub. A required choice for
 * every export that contains a sub filter: no silent default.
 */
export const SUB_FEED = {
  sum: { label: 'L+R sum', gainDb: 0, reason: 'Sub fed with L+R (sum), as the design assumes: no extra sub gain.' },
  average: { label: '(L+R)/2 average, e.g. a stereo track on a mono output', gainDb: 20 * Math.log10(2),
    reason: 'The target system feeds the sub with (L+R)/2 (e.g. a stereo track summed to a mono output); the design assumes L+R, so the sub needs +6.02 dB.' },
};

/** Conditions the playback chain must meet (audio-engineer ruling, METHOD §10/§11). */
export const PLAYBACK_CONDITIONS = [
  'No extra delay or polarity on the sub path: both are in the sub filter. Set existing host delays to 0 and polarity to normal.',
  'The host must apply the same plugin-delay compensation to all filter files (they share the same pre-delay).',
  'Unfiltered parallel paths (monitors, IEM) need the filter latency as extra delay to stay in time.',
  'The chain must be the same as during the measurement: no extra EQ, crossover or protection filter.',
];

export const SAFETY_NOTE = 'Make-up and the +6.02 dB sub-feed term are POSITIVE gains. Apply them only together with the measurement chain attenuation, and raise carefully. With the filter bypassed, the chain passes the signal at 0 dB.';

export const sanitizeName = (s) => safeName(s ?? '', 'variant');

/** Plan the files of a variant without encoding anything (used by the Export view's file list too). */
export function planFiles(design, { layout = 'tops-sub' } = {}) {
  const filters = design?.result?.filters || [];
  if (!filters.length) throw new ExportError('no-filters', 'This variant has no filters yet.');
  const variant = sanitizeName(design.label || design.params?.name);
  const roleKind = new Map((design.params?.channels || []).map((c) => [c.role, c.kind]));
  const kindOf = (f) => roleKind.get(f.role) || (f.role === 'Sub' ? 'sub' : 'main');
  const mains = filters.filter((f) => kindOf(f) === 'main'), subs = filters.filter((f) => kindOf(f) === 'sub');
  if (layout === 'tops-sub') {
    const l = mains.find((f) => f.role === 'L'), r = mains.find((f) => f.role === 'R');
    if (mains.length !== 2 || !l || !r || subs.length > 1) {
      throw new ExportError('layout-mismatch',
        `“Tops stereo + Sub mono” needs exactly L and R mains and at most one sub (this variant has ${filters.map((f) => f.role).join(', ')}). Use “One file per channel”.`);
    }
    if (l.lengthSamples !== r.lengthSamples || l.taps.length !== r.taps.length) {
      throw new ExportError('length-mismatch', 'L and R filters differ in length; they can\'t share one stereo file. Use “One file per channel”.');
    }
    const files = [{ name: `FIR_${variant}_Tops.wav`, filters: [l, r] }];
    if (subs.length) files.push({ name: `FIR_${variant}_Sub.wav`, filters: [subs[0]] });
    return { variant, files };
  }
  if (layout === 'per-channel') {
    const seen = new Set();
    const files = filters.map((f) => {
      const n = `FIR_${variant}_${sanitizeName(f.role)}.wav`;
      if (seen.has(n)) throw new ExportError('duplicate-role', `two filters would both be written as ${n}`);
      seen.add(n);
      return { name: n, filters: [f] };
    });
    return { variant, files };
  }
  throw new ExportError('bad-layout', `unknown layout ${layout}`);
}

/** Mean magnitude in dB over 1/24-octave points of `band` (direct DFT of the taps; for orientation only). */
export function passbandGainDb(taps, sampleRate, [lo, hi]) {
  let sum = 0, n = 0;
  for (let f = lo; f <= hi * 1.0001; f *= 2 ** (1 / 24)) {
    const w = -2 * Math.PI * f / sampleRate;
    let re = 0, im = 0;
    const c = Math.cos(w), sn = Math.sin(w);
    let cr = 1, ci = 0;
    for (let k = 0; k < taps.length; k++) {
      re += taps[k] * cr; im += taps[k] * ci;
      const t = cr * c - ci * sn; ci = cr * sn + ci * c; cr = t;
      if ((k & 4095) === 4095) { const m = Math.hypot(cr, ci); cr /= m; ci /= m; }   // keep the rotator on the unit circle
    }
    sum += 10 * Math.log10(re * re + im * im || 1e-30); n++;
  }
  return n ? sum / n : null;
}
const PASSBAND = { main: [500, 2000], sub: [50, 100] };

/** Gains statement (AD S-5): what the files carry and what the playback side must provide. */
export function gainsStatement(design, session, subFeed) {
  const r = design.result;
  const roleKind = new Map((design.params?.channels || r.params?.channels || []).map((c) => [c.role, c.kind]));
  const kindOf = (f) => roleKind.get(f.role) || (f.role === 'Sub' ? 'sub' : 'main');
  const subs = r.filters.filter((f) => kindOf(f) === 'sub');
  if (subs.length && !SUB_FEED[subFeed]) {
    throw new ExportError('sub-feed-required', 'Choose how the target system feeds the sub: L+R sum or (L+R)/2 average.');
  }
  const roles = new Set(r.filters.map((f) => f.role));
  const playbackMustProvide = [];
  for (const c of session?.setup?.channels || []) {
    if (!roles.has(c.role) || c.chainGainDb === null || c.chainGainDb === undefined) continue;
    playbackMustProvide.push({ role: c.role, gainDb: c.chainGainDb, kind: 'chain-gain',
      reason: 'Chain gain during measurement. The filters are relative to it; keep the relation between channels exactly.' });
  }
  if (r.makeupDb !== null && r.makeupDb !== undefined) {
    playbackMustProvide.push({ role: 'all', gainDb: r.makeupDb, kind: 'makeup',
      reason: 'Make-up gain proposal, the same for all channels (level change 500 Hz–2 kHz, rounded to 0.5 dB). Not in the WAV files (cut only, D-002).' });
  }
  if (subs.length) {
    for (const f of subs) playbackMustProvide.push({ role: f.role, gainDb: SUB_FEED[subFeed].gainDb, kind: 'sub-feed', subFeed, reason: SUB_FEED[subFeed].reason });
  }
  const sr = r.filters[0]?.sampleRate || 48000;
  return {
    carriedByFiles: {
      makeupDb: 0,
      cutOnlyTrimDb: r.checks?.cutOnlyTrimDb ?? 0,
      subDelaySamples: r.alignment?.subDelaySamples ?? null,
      subDelayMs: r.alignment?.subDelayMs ?? null,
      subPolarity: r.alignment?.polarity ?? null,
      passbandGainDb: Object.fromEntries(r.filters.map((f) => [f.role, passbandGainDb(f.taps, sr, PASSBAND[kindOf(f)])])),
      passbandBandsHz: PASSBAND,
      contains: 'Cut-only correction, common target-level cut, crossover, LF phase correction, sub high-pass, sub delay and polarity, pre-delay (= latency).',
      note: 'Taps are written exactly as designed: no normalisation, no make-up gain.',
    },
    playbackMustProvide,
    subFeed: subs.length ? subFeed : null,
  };
}

/** latencyMs per role (v1.0.3); older results carried one number for all filters. */
function latencyPerRole(r) {
  if (r.latencyMs && typeof r.latencyMs === 'object') return { ...r.latencyMs };
  return Object.fromEntries(r.filters.map((f) => [f.role, typeof r.latencyMs === 'number' ? r.latencyMs : ((f.preDelaySamples + Math.max(0, f.extraDelaySamples || 0)) / f.sampleRate) * 1000]));
}

/** meta.json content (architecture §6). */
export function buildMeta(design, { session, measurements = [], micCal = null, layout, subFeed, appVersion, createdAt = new Date() } = {}) {
  const r = design.result;
  const { variant, files } = planFiles(design, { layout });
  const used = new Set(r.positions || []);
  const ids = new Set(r.params?.measurementIds || design.params?.measurementIds || []);
  return {
    format: FILTER_FORMAT,
    formatVersion: FILTER_FORMAT_VERSION,
    appVersion: appVersion ?? null,
    variant,
    label: design.label ?? null,
    preset: r.params?.preset ?? design.params?.preset ?? null,
    createdAt: createdAt.toISOString(),
    designedAt: r.createdAt ?? null,
    session: session ? { id: session.id, name: session.name } : null,
    sampleRate: r.filters[0].sampleRate,
    latencyMs: latencyPerRole(r),
    latencyMaxMs: r.latencyMaxMs ?? Math.max(...Object.values(latencyPerRole(r))),
    files: files.map((f) => ({ name: f.name, lengthSamples: f.filters[0].lengthSamples, format: 'WAV, IEEE float 32-bit', sampleRate: f.filters[0].sampleRate,
      channels: f.filters.map((x) => ({ role: x.role, out: x.out, preDelaySamples: x.preDelaySamples, extraDelaySamples: x.extraDelaySamples ?? 0 })) })),
    gains: gainsStatement(design, session, subFeed),
    conditions: PLAYBACK_CONDITIONS,
    safetyNote: SAFETY_NOTE,
    alignment: r.alignment ? { subDelaySamples: r.alignment.subDelaySamples, subDelayMs: r.alignment.subDelayMs, polarity: r.alignment.polarity,
      lossDb: r.alignment.lossDb, worstDb: r.alignment.worstDb, lossNoAlignDb: r.alignment.lossNoAlignDb } : null,
    checks: r.checks,
    preRinging: r.preRinging ?? null,
    params: r.params ?? design.params,
    weighting: (r.params ?? design.params)?.weighting ?? null,
    measurements: measurements.filter((m) => ids.has(m.id) || used.has(m.positionId))
      .map((m) => ({ id: m.id, positionId: m.positionId, createdAt: m.createdAt })),
    micCal: micCal ? { name: micCal.name ?? null, serial: micCal.serial ?? null, sha256: micCal.sha256 ?? r.micCal?.sha256 ?? null,
      orientation: r.micCal?.orientation ?? session?.setup?.micOrientation ?? null } : null,
    uncalibrated: !r.micCal,
    warnings: r.warnings || [],
  };
}

const f2 = (x, d = 2) => (x === null || x === undefined || Number.isNaN(x) ? '—' : (x < 0 ? '−' : x > 0 ? '+' : '') + Math.abs(x).toFixed(d));

/** README.txt: the same facts for humans. */
export function buildReadme(meta) {
  const L = [];
  L.push(`einmessen filter set: ${meta.label || meta.variant}${meta.preset ? ` (preset ${meta.preset})` : ''}`);
  if (meta.session) L.push(`Session: ${meta.session.name}`);
  L.push(`Exported: ${meta.createdAt}`, '');
  L.push('Files (WAV, IEEE float 32-bit, no normalisation):');
  for (const f of meta.files) L.push(`  ${f.name}  ${f.channels.map((c) => c.role).join(' + ')}, ${f.lengthSamples} taps @ ${f.sampleRate} Hz`);
  L.push('', `Latency: ${Object.entries(meta.latencyMs).map(([k, v]) => `${k} ${+v.toFixed(3)} ms`).join(', ')} (max ${+meta.latencyMaxMs.toFixed(3)} ms)`);
  if (meta.alignment) L.push(`Sub alignment (in the sub filter): delay ${f2(meta.alignment.subDelayMs)} ms, polarity ${meta.alignment.polarity === -1 ? 'inverted' : 'normal'}`);
  if (meta.checks) {
    L.push(`Cut-only check: ${meta.checks.cutOnlyPass ? 'PASS' : 'FAIL'}; max gain ${Object.entries(meta.checks.maxGainDb || {}).map(([k, v]) => `${k} ${f2(v)} dB`).join(', ')}`);
    if (meta.checks.cutOnlyTrimDb) L.push(`Cut-only trim applied equally to all channels: ${f2(meta.checks.cutOnlyTrimDb)} dB`);
  }
  L.push('', 'Gains: the files carry no make-up gain. The playback system must provide:');
  if (!meta.gains.playbackMustProvide.length) L.push('  (nothing)');
  for (const g of meta.gains.playbackMustProvide) L.push(`  ${g.role}: ${f2(g.gainDb, 2)} dB. ${g.reason}`);
  L.push('', `SAFETY: ${meta.safetyNote}`, '', 'Conditions:');
  for (const c of meta.conditions) L.push(`  - ${c}`);
  L.push('', `Mic calibration: ${meta.micCal ? `${meta.micCal.name || ''} ${meta.micCal.serial ? `(serial ${meta.micCal.serial})` : ''}`.trim() : 'none (uncalibrated)'}`);
  L.push(`Positions: ${meta.measurements.map((m) => m.positionId).join(', ') || '—'}`);
  if (meta.warnings.length) L.push(`Warnings: ${meta.warnings.join(', ')}`);
  L.push('', 'All design parameters are in meta.json.');
  return L.join('\n') + '\n';
}

/**
 * Build the zip for one variant. Throws ExportError('cut-only') if the cut-only check did not pass (D-002).
 * @returns {Promise<{ blob: Blob, name: string, files: string[], meta: object }>}
 */
export async function buildFilterZip(designIn, { session, measurements = [], micCal = null, layout = 'tops-sub', subFeed, appVersion, date = new Date() } = {}) {
  const design = stripDiagnostics(designIn);
  const r = design?.result;
  if (!r) throw new ExportError('no-result', 'This variant hasn\'t been computed yet.');
  if (!r.checks || r.checks.cutOnlyPass !== true) {
    throw new ExportError('cut-only', 'Export is blocked: this variant does not pass the cut-only check (D-002).');
  }
  for (const f of r.filters) {
    if (!(f.taps instanceof Float32Array)) throw new ExportError('bad-filter', `${f.role}: taps must be a Float32Array`);
    if (!SAMPLE_RATES.includes(f.sampleRate)) throw new ExportError('bad-filter', `${f.role}: sample rate ${f.sampleRate}, expected one of ${SAMPLE_RATES.join('/')}`);
    if (f.sampleRate !== r.filters[0].sampleRate) throw new ExportError('bad-filter', 'filters of one variant must share one sample rate (D-035)');
    if (f.lengthSamples !== f.taps.length) throw new ExportError('bad-filter', `${f.role}: lengthSamples ${f.lengthSamples} ≠ ${f.taps.length} taps`);
  }
  const { variant, files } = planFiles(design, { layout });
  const meta = buildMeta(design, { session, measurements, micCal, layout, subFeed, appVersion, createdAt: date });
  const entries = files.map((f) => ({ name: f.name, data: encodeWavFloat32(f.filters.map((x) => x.taps), f.filters[0].sampleRate) }));
  entries.push({ name: 'meta.json', data: JSON.stringify(meta, plainArrays, 2) + '\n' });
  entries.push({ name: 'README.txt', data: buildReadme(meta) });
  const blob = await writeZip(entries, { date });
  const name = `einmessen_${sanitizeName(session?.name || 'session')}_${variant}.zip`;
  return { blob, name, files: entries.map((e) => e.name), meta };
}
