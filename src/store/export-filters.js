// Filter-set export (architecture §6 v1.1, D-034/D-035, ux-spec §1.8): store-only zip with
//   layout 'group' (default): one multichannel WAV per Setup group, channels in Setup row (= output) order
//   layout 'per-driver':      one mono WAV per driver (driver = channel until the Topology lands)
//   meta.json (integration contract, also for mugge) + README.txt (human summary).
// WAVs: session rate (44.1/48/96 kHz), IEEE float 32-bit, taps exactly as designed (no normalisation, no make-up gain).
// The gains statement is generated here, generically (no product-specific default); routing statements come from
// design.result.routing.summing when the design provides them (single source), else from the Setup channel map.

import { validateTaps as sharedValidateTaps, validateFilterSet } from '../contracts/taps.js';
import { encodeWavFloat32 } from './wav.js';
import { writeZip } from './zip.js';
import { safeName } from './codec.js';
import { stripDiagnostics } from './strip.js';
import { SAMPLE_RATES } from '../contracts/constants.js';
import { generatorBlock, generatorText } from './provenance.js';

const plainArrays = (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v);

export const FILTER_FORMAT = 'einmessen-filters';
export const FILTER_FORMAT_VERSION = 1;
export const MAX_FILTER_S = 2.0;          // F-93 / PV-9
export const LAYOUTS = ['group', 'per-driver'];

export class ExportError extends Error {
  constructor(code, message) { super(message || code); this.name = 'ExportError'; this.code = code; }
}

/**
 * How the target system feeds a shared driver (e.g. a sub fed by L and R), audio-engineer: the design assumes the SUM.
 * A system that averages its n inputs needs +20·log10(n) dB. A required choice in the Export view when a shared
 * driver exists (no silent default); recorded on the driver's routing entry.
 */
export const SUB_FEED = {
  sum: { label: 'Sum of the inputs (e.g. L+R)', factor: () => 0 },
  average: { label: 'Average of the inputs (e.g. (L+R)/2)', factor: (n) => 20 * Math.log10(n) },
};

/** Conditions the playback chain must meet (audio-engineer ruling, METHOD §10/§11). */
export const PLAYBACK_CONDITIONS = [
  'No extra delay or polarity on any driver path: both are in the filters. Set existing host delays to 0 and polarity to normal.',
  'The host must apply the same plugin-delay compensation to all filter files (they share the same pre-delay).',
  'Unfiltered parallel paths (monitors, IEM) need the filter latency as extra delay to stay in time.',
  'The chain must be the same as during the measurement: no extra EQ, crossover or protection filter.',
];

/** Safety note (UX E1 + AE wording, setup-neutral). */
export const SAFETY_NOTE = 'Make-up and routing gains are positive. Apply them only together with the filters and your measurement-time chain gains, and raise carefully. Warning: if your playback system bypasses the filters, the attenuation they apply may be gone and the signal can play noticeably louder. Check the chain before playing.';

export const sanitizeName = (s) => safeName(s ?? '', 'variant');

/**
 * File group name: legacy values 'tops'/'sub' (old sessions, the owner's setup) map to 'Tops'/'Sub' so existing file
 * names (FIR_EA_Tops.wav) stay; free text is used as typed; only a missing group falls back to 'Mains'/'Sub' (orchestrator).
 */
export function groupName(group, kind) {
  // BUG-079 (generic, no rig names): a lower-case group id is shown title-cased; otherwise the user's own text as it is
  const g = typeof group === 'string' ? group.trim() : '';
  if (g && g === g.toLowerCase()) return g.charAt(0).toUpperCase() + g.slice(1);
  return g || (kind === 'sub' ? 'Sub' : 'Mains');
}

/** Drivers of a design: one per filter, with Setup group/name (driver = channel until the Topology lands). */
export function driversOf(design, session) {
  const chans = session?.setup?.channels || [];
  const roleKind = new Map((design.result?.params?.channels || design.params?.channels || []).map((c) => [c.role, c.kind]));
  return (design.result?.filters || []).map((f) => {
    const ch = chans.find((c) => c.out === f.out) || chans.find((c) => c.role === f.role) || {};
    const kind = roleKind.get(f.role) || ch.kind || (f.role === 'Sub' ? 'sub' : 'main');
    // architecture §11.2: names, never driver ids (D-065 black box: no topology → the session's channel / output name)
    const outName = (session?.setup?.outputNames || {})[f.out] || (Number.isInteger(f.out) ? `Output ${f.out + 1}` : null);
    return { f, driverId: f.driver ?? String(f.out), driverName: ch.name || (/^drv-/.test(String(f.role)) ? outName : f.role) || outName || String(f.role), group: groupName(ch.group, kind), kind,
      out: f.out, chainGainDb: ch.chainGainDb ?? null, trimDb: ch.trimDb ?? 0, role: f.driver && ch.role ? ch.role : f.role };
  });
}

/** Plan the files of a variant (also used by the Export view's file list). Refuses name clashes (no silent suffix). */
export function planFiles(design, { layout = 'group', session } = {}) {
  if (!LAYOUTS.includes(layout)) throw new ExportError('bad-layout', `unknown layout ${layout}`);
  const filters = design?.result?.filters || [];
  if (!filters.length) throw new ExportError('no-filters', 'This variant has no filters yet.');
  const variant = sanitizeName(design.label || design.params?.name);
  const drivers = driversOf(design, session).sort((a, b) => a.out - b.out);
  let files;
  if (layout === 'group') {
    const groups = new Map();
    for (const d of drivers) { if (!groups.has(d.group)) groups.set(d.group, []); groups.get(d.group).push(d); }
    files = [...groups].map(([g, ds]) => ({ name: `FIR_${variant}_${sanitizeName(g)}.wav`, group: g, drivers: ds }));
    for (const fl of files) {
      const n = fl.drivers[0].f.taps.length;
      if (fl.drivers.some((d) => d.f.taps.length !== n)) throw new ExportError('length-mismatch', `Drivers of group “${fl.group}” have different filter lengths; use “One mono file per driver”.`);
    }
  } else {
    files = drivers.map((d) => ({ name: `FIR_${variant}_${sanitizeName(d.driverName)}.wav`, group: d.group, drivers: [d] }));
  }
  const seen = new Map();
  for (const fl of files) {
    if (seen.has(fl.name)) throw new ExportError('name-clash', `Two files would both be named ${fl.name} (“${seen.get(fl.name)}” and “${fl.group}”). Rename a ${layout === 'group' ? 'group' : 'driver'} in Setup.`);
    seen.set(fl.name, layout === 'group' ? fl.group : fl.drivers[0].driverName);
  }
  return { variant, files };
}

// ---------------------------------------------------------------------------------------------------- validation

/**
 * Tap re-validation on the exact float32 taps that go into the WAV: the shared PV-9 check (src/contracts/taps.js:
 * finite, ≤ 2.0 s, max gain ≤ 0.0 dB by ≥ 8× zero-padded DFT). Kept as a thin wrapper for the store's callers.
 */
export function validateTaps(taps, sampleRate) {
  const v = sharedValidateTaps(taps, sampleRate);
  return { ...v, reason: v.ok ? null : v.problems.join('; ') };
}

async function sha256Hex(bytes) {
  const d = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------------------------------------------- gains

/** latencyMs per driver id; older results carried one number. */
function latencyPerDriver(r, drivers) {
  return Object.fromEntries(drivers.map((d) => {
    const v = r.latencyMs && typeof r.latencyMs === 'object' ? (r.latencyMs[d.driverId] ?? r.latencyMs[d.role]) : r.latencyMs;
    return [d.driverId, typeof v === 'number' ? v : ((d.f.preDelaySamples + Math.max(0, d.f.extraDelaySamples || 0)) / d.f.sampleRate) * 1000];
  }));
}

/**
 * Where the routing statements come from (BUG-043, architect F3): 'topology' (every design since B'), 'design-summing'
 * (the design's own routing.summing) or 'assumed-legacy' (a pre-topology design: mains → Sub sharing all mains is a guess).
 */
export function routingSourceOf(design) {
  const t = design.result?.params?.topology || design.params?.topology;
  if (t && Array.isArray(t.routes)) return 'topology';
  return Array.isArray(design.result?.routing?.summing) ? 'design-summing' : 'assumed-legacy';
}

/** Inputs feeding each driver: from the design's routing (single source) or, legacy 2.1, mains → Sub shares all mains. */
function feedsOf(design, drivers) {
  // architecture §11.2: the design's topology (every design since B') is the single source: per driver its routes,
  // named by the input's name (never its id)
  const t = design.result?.params?.topology || design.params?.topology;
  if (t && Array.isArray(t.routes)) {
    const nameOf = (id) => (t.inputs || []).find((i) => i.id === id)?.name || id;
    return new Map(drivers.map((d) => [d.driverId, { inputs: t.routes.filter((r) => r.driver === d.driverId).map((r) => ({ input: nameOf(r.input), gainDb: r.gainDb || 0 })) }]));
  }
  const summing = design.result?.routing?.summing;
  if (Array.isArray(summing)) {
    const norm = (i) => (typeof i === 'string' ? { input: i, gainDb: 0 } : i);
    const shared = new Map(summing.map((s) => [String(s.driverId ?? s.driver), { ...s, inputs: (s.inputs || []).map(norm) }]));
    return new Map(drivers.map((d) => [d.driverId, shared.get(d.driverId) || { inputs: [], own: true }]));   // black box: fed 1:1 by its own channel
  }
  const mains = drivers.filter((d) => d.kind === 'main').map((d) => d.role);
  return new Map(drivers.map((d) => [d.driverId, { inputs: d.kind === 'sub' ? mains.map((m) => ({ input: m, gainDb: 0 })) : [{ input: d.role, gainDb: 0 }] }]));
}

/** Drivers fed by more than one input (they need the sum-vs-average statement and the Export view's choice). */
export function sharedDrivers(design, session) {
  const drivers = driversOf(design, session), feeds = feedsOf(design, drivers);
  return drivers.filter((d) => (feeds.get(d.driverId)?.inputs || []).length > 1);
}

/** Gains statement (architecture §6): generic kinds routing | makeup | chain | rate | latency. */
export function gainsStatement(design, session, { subFeed = null, files = null } = {}) {
  const r = design.result, drivers = driversOf(design, session), feeds = feedsOf(design, drivers);
  const shared = drivers.filter((d) => (feeds.get(d.driverId)?.inputs || []).length > 1);
  if (shared.length && !SUB_FEED[subFeed]) {
    throw new ExportError('sub-feed-required', `Choose how your playback system feeds ${shared.map((d) => d.driverName).join(', ')}: sum or average of its inputs.`);
  }
  const out = [];
  for (const d of drivers) {
    const ins = feeds.get(d.driverId)?.inputs || [];
    const terms = ins.map((i) => (i.gainDb ? `${i.input} × 10^(${i.gainDb}/20)` : i.input)).join(' + ') || 'its own channel from your playback system';
    const n = ins.length;
    const e = { kind: 'routing', driverId: d.driverId, group: d.group, gainDb: n > 1 ? SUB_FEED[subFeed].factor(n) : 0,
      text: `Feed ${d.driverName} with ${n > 1 ? `the sum ${terms}` : terms}.${n > 1 ? ` If your playback system averages its ${n} inputs instead of summing, add +${(20 * Math.log10(n)).toFixed(2)} dB.` : ''}` };
    if (n > 1) e.subFeed = subFeed;
    out.push(e);
  }
  if (r.makeupDb === null && (r.warnings || []).some((w) => String(w.code || w).startsWith('makeup-implausible'))) {   // F-87a
    out.push({ kind: 'makeup', gainDb: null, text: 'Make-up gain: none proposed. The filters would lower the midrange by more than 12 dB; check the levels of the outputs before adding gain by hand.' });
  } else if (r.makeupDb !== null && r.makeupDb !== undefined) {
    out.push({ kind: 'makeup', gainDb: r.makeupDb, text: 'Make-up gain proposal, the same for all drivers of this system (level change 500 Hz–2 kHz, rounded to 0.5 dB). Not applied in the files (cut only, D-002).' });
  }
  for (const d of drivers) {
    // architect §13.4/§6: the filters assume the playback chain (chainGainDb), never the measurement-time trim (divided out of H)
    if (d.chainGainDb === null || d.chainGainDb === undefined) continue;
    out.push({ kind: 'chain', driverId: d.driverId, gainDb: d.chainGainDb, text: `${d.driverName}: the filters assume the measurement-time chain gain of ${d.chainGainDb} dB. Keep the relation between drivers exactly.` });
  }
  const rate = r.filters[0]?.sampleRate;
  out.push({ kind: 'rate', text: `Your playback system must run at ${rate} Hz.` });
  if (files) for (const fl of files) out.push({ kind: 'latency', file: fl.name, text: `${fl.name} adds ${Math.max(...fl.channels.map((c) => c.latencyMs)).toFixed(3)} ms of latency.` });
  return { carriedByFiles: { makeupApplied: false, cutOnlyTrimDb: r.checks?.cutOnlyTrimDb ?? 0,
    note: 'Taps are written exactly as designed: no normalisation, no make-up gain. Alignment delays and polarity are in the filters.' }, playbackMustProvide: out };
}

/** meta.json content (architecture §6). `fileInfo`: [{ name, sha256 }] once the WAVs are encoded. */
function designCal(used, loaded) {
  if (!used && !loaded) return null;
  if (!used) return { name: loaded.name ?? null, serial: loaded.serial ?? null, sha256: loaded.sha256 ?? null };
  const same = loaded && ((used.id && loaded.id === used.id) || (used.sha256 && loaded.sha256 === used.sha256));
  return { name: same ? loaded.name ?? null : null, serial: same ? loaded.serial ?? null : null, sha256: used.sha256 ?? (same ? loaded.sha256 : null) ?? null };
}

export function buildMeta(design, { session, measurements = [], micCal = null, layout = 'group', subFeed, appVersion, gitCommit = null, gitDirty = null, createdAt = new Date(), fileInfo = null, designFingerprint = null, notes = [] } = {}) {
  const r = design.result;
  const { variant, files } = planFiles(design, { layout, session });
  const drivers = driversOf(design, session);
  const lat = latencyPerDriver(r, drivers);
  const ids = new Set(r.params?.measurementIds || design.params?.measurementIds || []);
  const metaFiles = files.map((fl) => ({ name: fl.name, group: fl.group, sha256: fileInfo?.find((x) => x.name === fl.name)?.sha256 ?? null,
    lengthSamples: fl.drivers[0].f.lengthSamples, format: 'WAV, IEEE float 32-bit', sampleRate: fl.drivers[0].f.sampleRate,
    channels: fl.drivers.map((d, i) => ({ index: i + 1, driverId: d.driverId, driverName: d.driverName, out: d.out,
      preDelaySamples: d.f.preDelaySamples, extraDelaySamples: d.f.extraDelaySamples ?? 0, latencyMs: lat[d.driverId] })) }));
  const latMax = r.latencyMaxMs ?? Math.max(...Object.values(lat));
  return {
    format: FILTER_FORMAT, formatVersion: FILTER_FORMAT_VERSION,
    // architecture §6: replaces the bare appVersion; versions over the measurements this design used
    generator: generatorBlock({ appVersion, gitCommit, gitDirty, designs: [design], measurements: measurements.filter((m) => ids.has(m.id)) }),
    variant, label: design.label ?? null, template: design.template ?? r.params?.preset ?? null,
    createdAt: createdAt.toISOString(), designedAt: r.createdAt ?? null,
    session: session ? { id: session.id, name: session.name } : null,
    sampleRate: r.filters[0].sampleRate, designFingerprint,
    latencyMs: lat, latencyMaxMs: latMax,
    files: metaFiles,
    topology: { drivers: drivers.map((d) => ({ driverId: d.driverId, name: d.driverName, group: d.group, out: d.out, kind: d.kind, trimDb: d.trimDb ?? 0 })),   // trimDb: information only
      source: r.routing ? 'design' : 'setup.channels' },
    routingSource: routingSourceOf(design),
    gains: gainsStatement(design, session, { subFeed, files: metaFiles }),
    notes, conditions: PLAYBACK_CONDITIONS, safetyNote: SAFETY_NOTE,
    alignment: r.alignment ? { subDelaySamples: r.alignment.subDelaySamples, subDelayMs: r.alignment.subDelayMs, polarity: r.alignment.polarity,
      lossDb: r.alignment.lossDb, worstDb: r.alignment.worstDb, lossNoAlignDb: r.alignment.lossNoAlignDb } : null,
    checks: r.checks, preRinging: r.preRinging ?? null,
    params: r.params ?? design.params, weighting: (r.params ?? design.params)?.weighting ?? null,
    // the cal the DESIGN used (result.micCal: id + sha256); name/serial from the loaded record when it's the same cal
    micCal: designCal(r.micCal, micCal),
    // state at design time: true only if the design really ran without a cal (user consent recorded in params)
    allowUncalibrated: !!(r.params?.allowUncalibrated ?? design.allowUncalibrated) && !(r.micCal || r.params?.micCalId || micCal),
    measurements: measurements.filter((m) => ids.has(m.id)).map((m) => ({ id: m.id, positionId: m.positionId, take: m.take ?? null, createdAt: m.createdAt })),
    warnings: r.warnings || [],
  };
}

const f2 = (x, d = 2) => (x === null || x === undefined || Number.isNaN(x) ? '—' : (x < 0 ? '−' : x > 0 ? '+' : '') + Math.abs(x).toFixed(d));
const reEscape = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * BUG-110 (architecture §11.2: names, never driver ids): a design warning names drivers by id ('alignment-low-snr: drv-3 …',
 * 'level-outlier: driver drv-3 …'); for the README, every driver id in its text becomes that driver's name in double
 * quotes (UX: user names can be ordinary words or contain spaces, e.g. driver "Left top"). One pass with one alternation
 * (longest ids first), so an id inside a name already substituted is never rewritten again; whole ids only (no hyphen or
 * word character on either side, so 'drv-tops' never matches inside 'drv-tops-l'). meta.json keeps the raw warnings.
 */
export function namedWarning(w, drivers = []) {
  const s = typeof w === 'string' ? w : (w?.message ?? w?.code ?? String(w));
  const names = new Map(drivers.filter((d) => d?.driverId && d.name && d.name !== d.driverId).map((d) => [String(d.driverId), d.name]));
  if (!names.size) return s;
  const alt = [...names.keys()].sort((a, b) => b.length - a.length).map(reEscape).join('|');
  return s.replace(new RegExp(`(?<![\\w-])(?:${alt})(?![\\w-])`, 'g'), (id) => `"${names.get(id)}"`);
}

/** README.txt: the same facts for humans. */
export function buildReadme(meta) {
  const L = [];
  L.push(`einmessen filter set: ${meta.label || meta.variant}${meta.template ? ` (template ${meta.template})` : ''}`);
  if (meta.session) L.push(`Session: ${meta.session.name}`);
  L.push(`Exported: ${meta.createdAt}`, `Sample rate: ${meta.sampleRate} Hz`);
  if (meta.generator) L.push(generatorText(meta.generator));
  L.push('');
  L.push('Files (WAV, IEEE float 32-bit, no normalisation):');
  for (const f of meta.files) L.push(`  ${f.name}  ${f.channels.map((c) => `ch${c.index} ${c.driverName}`).join(', ')}, ${f.lengthSamples} taps`);
  const dn = (k) => (meta.topology?.drivers || []).find((d) => d.driverId === k)?.name || k;   // names, never driver ids (§11.2)
  L.push('', `Latency: ${Object.entries(meta.latencyMs).map(([k, v]) => `${dn(k)} ${+v.toFixed(3)} ms`).join(', ')} (max ${+meta.latencyMaxMs.toFixed(3)} ms)`);
  if (meta.alignment) L.push(`Alignment (in the filters): delay ${f2(meta.alignment.subDelayMs)} ms, polarity ${meta.alignment.polarity === -1 ? 'inverted' : 'normal'}`);
  if (meta.checks) {
    L.push(`Cut-only check: ${meta.checks.cutOnlyPass ? 'PASS' : 'FAIL'}; max gain ${Object.entries(meta.checks.maxGainDb || {}).map(([k, v]) => `${dn(k)} ${f2(v)} dB`).join(', ')}`);
    if (meta.checks.cutOnlyTrimDb) L.push(`Cut-only trim applied equally to all filters: ${f2(meta.checks.cutOnlyTrimDb)} dB`);
  }
  L.push('', 'Your playback system must provide:');
  for (const g of meta.gains.playbackMustProvide) L.push(`  - ${g.text}${g.gainDb ? ` (${f2(g.gainDb, 2)} dB)` : ''}`);
  if (meta.routingSource === 'assumed-legacy') L.push('  ! routingSource: assumed-legacy. This design is older than the speakers & routing model, so the feeds above are ASSUMED from the channel map (every main also feeds the sub). Check them against your playback system, or re-design the variant.');
  const trimmed = (meta.topology?.drivers || []).filter((d) => d.trimDb);
  if (trimmed.length) L.push(`Measured at trim ${trimmed.map((d) => `${d.name} ${f2(d.trimDb, 1)} dB`).join(', ')} (for information; the filters don't assume it).`);
  L.push('', `SAFETY: ${meta.safetyNote}`, '', 'Conditions:');
  for (const c of meta.conditions) L.push(`  - ${c}`);
  for (const n of meta.notes || []) L.push(`Note${n.group ? ` (${n.group})` : ''}: ${n.text}`);
  L.push('', `Mic calibration: ${meta.micCal ? `${meta.micCal.name || ''} ${meta.micCal.serial ? `(serial ${meta.micCal.serial})` : ''}`.trim() : 'none (uncalibrated)'}`);
  L.push(`Positions: ${meta.measurements.map((m) => m.positionId).join(', ') || '—'}`);
  if (meta.warnings.length) L.push('Warnings:', ...meta.warnings.map((w) => `- ${namedWarning(w, meta.topology?.drivers)}`));   // UX: one per line
  L.push('', 'All design parameters are in meta.json.');
  return L.join('\n') + '\n';
}

/**
 * Build the zip for one variant. Throws ExportError('cut-only') unless checks.cutOnlyPass AND the tap re-validation pass.
 * @returns {Promise<{ blob, name, files: string[], meta, record }>}  record = the §13.4 export record (to be stored by the caller)
 */
export async function buildFilterZip(designIn, { session, measurements = [], micCal = null, layout = 'group', subFeed, appVersion, gitCommit = null, gitDirty = null, notes = [], date = new Date(), newId = () => globalThis.crypto.randomUUID() } = {}) {
  const design = stripDiagnostics(designIn);
  const r = design?.result;
  if (!r) throw new ExportError('no-result', 'This variant hasn\'t been computed yet.');
  if (!r.checks || r.checks.cutOnlyPass !== true) throw new ExportError('cut-only', 'Export is blocked: this variant does not pass the cut-only check (D-002).');
  const rate = r.filters[0]?.sampleRate;
  for (const f of r.filters) {
    if (!(f.taps instanceof Float32Array)) throw new ExportError('bad-filter', `${f.role}: taps must be a Float32Array`);
    if (!SAMPLE_RATES.includes(f.sampleRate) || f.sampleRate !== rate) throw new ExportError('bad-filter', `${f.role}: sample rate ${f.sampleRate}; all filters must share one of ${SAMPLE_RATES.join('/')} Hz (D-035)`);
    if (f.lengthSamples !== f.taps.length) throw new ExportError('bad-filter', `${f.role}: lengthSamples ${f.lengthSamples} ≠ ${f.taps.length} taps`);
  }
  // PV-9 (shared): every filter re-checked on its taps; cutOnlyPass is only a hint
  const set = validateFilterSet(r);
  if (!set.ok) throw new ExportError('cut-only', `Export is blocked: ${set.problems.join('; ')}.`);
  const { variant, files } = planFiles(design, { layout, session });
  const wavs = [];
  for (const fl of files) {
    const blob = encodeWavFloat32(fl.drivers.map((d) => d.f.taps), rate);
    wavs.push({ name: fl.name, data: blob, sha256: await sha256Hex(await blob.arrayBuffer()) });
  }
  const fileInfo = wavs.map((w) => ({ name: w.name, sha256: w.sha256 }));
  const meta0 = buildMeta(design, { session, measurements, micCal, layout, subFeed, appVersion, gitCommit, gitDirty, createdAt: date, fileInfo, notes });
  // architect §6: the fingerprint answers "is this the current design?": the generator block (app/code/method versions)
  // stays out of it, like createdAt, so a new release never makes exports of an unchanged design look stale
  const designFingerprint = await sha256Hex(new TextEncoder().encode(fileInfo.map((f) => f.sha256).join(',') + JSON.stringify({ ...meta0, createdAt: null, generator: null }, plainArrays)));
  const meta = { ...meta0, designFingerprint };
  const entries = [...wavs.map((w) => ({ name: w.name, data: w.data })), { name: 'meta.json', data: JSON.stringify(meta, plainArrays, 2) + '\n' }, { name: 'README.txt', data: buildReadme(meta) }];
  const blob = await writeZip(entries, { date });
  const name = `einmessen_${sanitizeName(session?.name || 'session')}_${variant}.zip`;
  const record = { schemaVersion: 1, id: newId(), sessionId: session?.id ?? null, designId: design.id ?? null, designFingerprint, createdAt: date.toISOString(), files: fileInfo };
  return { blob, name, files: entries.map((e) => e.name), meta, record };
}
