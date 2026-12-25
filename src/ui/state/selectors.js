import { SAMPLE_RATES } from '../../contracts/constants.js';

/** Interim until BUG-055 (D-035 in the live adapter): the live rate this version opens. */
/** "48 kHz", "44.1 and 48 kHz", … for a profile's sampleRates (ux-spec v1.51). */
export function allowedRatesText(rates) {
  const k = (rates || []).map((r) => `${(r / 1000).toLocaleString('en', { maximumFractionDigits: 1 })}`);
  if (!k.length) return 'no rate';
  return `${k.length > 1 ? `${k.slice(0, -1).join(', ')} and ${k[k.length - 1]}` : k[0]} kHz`;
}
import { validateTopology } from '../../contracts/session.js';
import { topologyIssueText, topologyFromChannels, checkProgress } from './topology.js';
import { num, int, ms as fmtMs } from '../format.js';
import { comparableTakes } from '../analyze/compare.js';
// Derived state (architecture §5.2: never stored). Pure functions of the app state, unit-tested in Node.

export const CHANNEL_COLOUR_VAR = { L: '--ch-l', R: '--ch-r', Sub: '--ch-sub', C: '--ch-c', 'Sub 2': '--ch-sub2', 'Fill L': '--ch-fill-l', 'Fill R': '--ch-fill-r' };

/** CSS class for a channel role (colour by role, ux-spec §2.3). */
/** Colour class of a channel: legacy roles keep their colours; topology drivers get their speaker's palette slot (§9.B). */
export function chClass(role, ch) {
  if (['L', 'R', 'Sub', 'C'].includes(role)) return `ch-${role}`;
  return ch && Number.isInteger(ch.palette) ? `pal-${ch.palette % 8}` : 'ch-other';
}

/** Blocking device problems (ux-spec §1.4 §6.2): [{ text, fix }]. */
export function deviceProblems(state) {
  const a = state.audio, info = a.openInfo, s = state.session;
  if (a.status !== 'open' || !info) return [];
  const out = [];
  const kHz = (r) => (r / 1000).toLocaleString('en', { maximumFractionDigits: 1 });
  const thin = (r) => String(r).replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009');
  // ux-spec v1.51 §6.2 (BUG-055 landed): the device opens at its own rate; supported = D-035's list, allowed = the
  // safety profile's sampleRates (strict: 48 kHz). Sim/mock have no profile list (null → every supported rate).
  const allowedRates = a.governor && Array.isArray(a.governor.sampleRates) ? a.governor.sampleRates : null;
  if (!SAMPLE_RATES.includes(info.sampleRate)) {
    out.push({ text: `Sample rate is ${thin(info.sampleRate)} Hz. Supported: ${SAMPLE_RATES.map(kHz).join(', ')} kHz.`,
      fix: 'Change the interface rate (on macOS: Audio MIDI Setup), then Re-open audio.' });
  } else if (allowedRates && !allowedRates.includes(info.sampleRate)) {
    out.push({ text: `The device runs at ${thin(info.sampleRate)} Hz; the safety profile currently allows ${allowedRatesText(allowedRates)}.`,
      fix: 'Set the device to an allowed rate in your system\u2019s audio settings (on macOS: Audio MIDI Setup → your device → Format), then Re-open audio.' });
  } else {
    const measuredAt = Object.values(state.measurements || {}).map((m) => m && m.sampleRate).find(Boolean);
    if (measuredAt && measuredAt !== info.sampleRate) {
      out.push({ text: `This session was measured at ${kHz(measuredAt)} kHz; the device now runs at ${kHz(info.sampleRate)} kHz.`, fix: `Set the device back to ${kHz(measuredAt)} kHz, or start a new session.` });
    }
  }
  const maxOut = Math.max(0, ...(s ? s.setup.channels.map((c) => c.out + 1) : [0]));
  if (info.maxOutChannels < maxOut) out.push({ text: `Output has ${info.maxOutChannels} channels; the map uses channel ${maxOut}.`, fix: `Choose a device with ≥ ${maxOut} outputs or disable a channel.` });
  const st = info.inputSettings || {};
  for (const [k, name] of [['echoCancellation', 'Echo cancellation'], ['noiseSuppression', 'Noise suppression'], ['autoGainControl', 'Auto gain control']]) {
    if (st[k] !== false) out.push({ text: `${name} is on for this input.`, fix: 'The browser ignored the request; try another browser (Chrome) or device.' });
  }
  return out;
}

/** Channel map problems: [{ text, fix }]. */
export function channelProblems(session) {
  const ch = session?.setup?.channels || [];
  const out = [];
  const topo = session?.setup?.topology;
  if (topo) {   // Speakers & routing (ux-spec §9.4): validation errors block; warnings are shown in the editor only
    if (!topo.drivers || !topo.drivers.length) out.push({ text: 'No speaker set up.', fix: 'Add a speaker or choose a template.' });
    for (const i of validateTopology(topo)) if (i.severity === 'error') out.push({ code: i.code, text: topologyIssueText(i, topo).text, fix: 'Fix it in Speakers & routing.' });
    if (topo.drivers && topo.drivers.length > 7) out.push({ text: `${topo.drivers.length} drivers need several runs per position — not yet supported (one run measures up to 7).`, fix: 'Remove drivers until 7 remain.' });
    return out;
  }
  if (!ch.length) out.push({ text: 'No channel enabled.', fix: 'Enable at least one main channel.' });
  if (ch.length > 4) out.push({ text: `${ch.length} channels enabled; v1 measures up to 4.`, fix: 'Disable channels until 4 or fewer remain.' });
  const roles = ch.map((c) => c.role);
  for (const r of new Set(roles)) if (roles.filter((x) => x === r).length > 1) out.push({ text: `Role ${r} is used twice.`, fix: 'Each role (L, R, Sub) once.' });
  if (ch.length && !ch.some((c) => c.kind === 'main')) out.push({ text: 'No main channel.', fix: 'The timing reference must be a main (L or R).' });
  if (ch.filter((c) => c.kind === 'sub').length > 1) out.push({ text: 'More than one sub.', fix: 'v1 designs one sub.' });
  return out;
}

/** UX P0-1: Speakers & routing not started (no stored topology, no legacy channel map). */
export const routingNotStarted = (s) => !!s && !s.setup?.topology && !(s.setup?.channels || []).length;

/** Section status for the Setup checklist: 'ok' | 'warn' | 'error' | 'none'. */
export function setupStatus(state) {
  const s = state.session, a = state.audio;
  return {
    devices: a.status !== 'open' ? (a.status === 'error' ? 'error' : 'none') : deviceProblems(state).length ? 'error' : 'ok',
    channels: routingNotStarted(s) ? 'none' : channelProblems(s).length ? 'error' : 'ok',   // UX P0-1: a new session has no routing yet
    mic: s?.setup?.micCalId ? 'ok' : 'warn',
    safety: a.governor.armed ? 'ok' : 'none',
    noise: s?.roomNoise ? 'ok' : 'warn',
  };
}

/** Setup is "ready to measure" when devices, channels and safety are ✓ (mic and room noise may be skipped). */
export function readyToMeasure(state) {
  const st = setupStatus(state);
  return st.devices === 'ok' && st.channels === 'ok' && st.safety === 'ok';
}

/** Step badge per ux-spec §1.1: { glyph, cls, text } or null (not started). */
export function stepBadges(state) {
  const s = state.session;
  const out = { setup: null, measure: null, analyze: null, design: null, export: null };
  if (!s) return out;
  const sec = setupStatus(state);
  const req = [sec.devices, sec.channels, sec.safety];
  const done = Object.values(sec).filter((x) => x === 'ok').length;
  if (req.includes('error')) out.setup = { glyph: '✕', cls: 'error', text: 'blocking problem' };
  else if (req.every((x) => x === 'ok')) out.setup = sec.mic === 'ok' && sec.noise === 'ok' ? { glyph: '✓', cls: 'ok', text: 'complete' } : { glyph: '!', cls: 'warn', text: 'ready to measure, with warnings' };
  else out.setup = { glyph: `${done}/5`, cls: 'progress', text: `${done} of 5 sections done` };

  const positions = (s.positions || []).filter((p) => !p.excluded);
  const measuredIds = new Set(Object.values(state.measurements || {}).map((m) => m.positionId));
  const measured = positions.filter((p) => measuredIds.has(p.id)).length;
  if (positions.length) {
    out.measure = measured >= positions.length ? { glyph: '✓', cls: 'ok', text: `${measured} positions measured` }
      : { glyph: `${measured}/${positions.length}`, cls: 'progress', text: `${measured} of ${positions.length} positions measured` };
  }
  if (measured) out.analyze = { glyph: '✓', cls: 'ok', text: 'measurements available' };
  const designs = Object.values(state.designs || {});
  if (designs.length) {
    const vs = state.design?.variants || {};
    if (Object.values(vs).some((v) => v.status === 'error')) out.design = { glyph: '✕', cls: 'error', text: 'a variant failed' };
    else if (Object.values(vs).some((v) => v.status === 'needs-confirm')) out.design = { glyph: '!', cls: 'warn', text: 'needs calibration or confirmation' };
    else if (designs.some((d) => d.stale)) out.design = { glyph: '↻', cls: 'stale', text: 'out of date' };
    else if (designs.some((d) => d.result?.checks && !d.result.checks.cutOnlyPass)) out.design = { glyph: '✕', cls: 'error', text: 'cut-only check failed' };
    else out.design = { glyph: '✓', cls: 'ok', text: `${designs.length} variants` };
    if (designs.some((d) => d.result?.checks?.cutOnlyPass)) out.export = { glyph: '', cls: 'none', text: 'ready to export' };
  }
  return out;
}


/** The single next action on the primary path (ux-spec §1.3 Guide strip). Its action only navigates, never plays. */
export function nextGuide(state) {
  const s = state.session;
  if (!s) return null;
  const a = state.audio, st = setupStatus(state);
  const go = (route, label) => ({ route, label });
  // UX P1-1: while something runs, the strip names that action (no stale "next" step)
  const mp = state.measure?.phase;
  if (state.ladder?.phase === 'running') return { text: 'Ladder running — keep quiet.', why: 'Each speaker rises slowly (0.6 dB/s) while the mic checks it follows. Esc stops.', action: null };
  if (mp === 'countdown' || mp === 'playing' || mp === 'analysing') {
    const pid = state.measure.activePositionId;
    return { text: mp === 'analysing' ? `Analysing ${pid || 'the run'}…` : `Measuring ${pid || ''} — keep quiet · Esc stops.`.replace('  ', ' '), why: 'Noise and movement in the room end up in the result.', action: null };
  }
  if (a.status !== 'open') return { text: 'Next: choose the audio devices and open audio.', why: 'The app plays and listens only through the devices and channels you choose here.', action: go('setup', 'Go to Setup') };
  if (st.channels === 'none') return { text: 'Next: set up speakers & routing: choose a template, or let Guide me build it.', why: 'The app only plays on outputs you assigned to a speaker.', action: go('setup', 'Go to Setup') };
  if (st.channels !== 'ok') return { text: 'Next: fix speakers & routing.', why: 'Each way of each speaker needs its own output and band.', action: go('setup', 'Go to Setup') };
  if (!a.governor.armed) return { text: 'Next: run the safety check, then the level ladder.', why: 'Nothing plays before you confirm the amplifier chain is safe.', action: go('setup', 'Go to Setup') };
  const done = new Set(Object.values(state.measurements || {}).map((m) => m.positionId));
  // the ladder handle lives in memory per audio session (WD-1): state.ladder.phase 'done' = valid in this session
  const ladOk = state.ladder?.phase === 'done' && !state.ladder?.invalidated;
  // UX P1-2: Setup order is Identify (quiet, one burst per output) → ladder; suggested only until any output was identified
  if (!ladOk) {
    const t = s.setup?.topology || topologyFromChannels(s.setup?.channels || [], s.setup?.timingRefOut ?? null);
    const idp = t.drivers.length ? checkProgress(t, s.setup) : null;
    if (idp && idp.checked === 0 && !s.setup?.levelLadder) return { text: 'Next: identify each output (a quiet 1 s burst each), then run the level ladder.',
      why: 'Confirms every speaker is where you think it is before anything gets louder.', action: go('setup', 'Go to Setup') };
    return { text: s.setup?.levelLadder ? 'Next: repeat the level ladder.' : 'Next: run the level ladder.',
      why: 'Before measuring, each speaker rises slowly from −50 dBFS while the mic checks it follows.', action: go('setup', 'Go to Setup') };
  }
  // ux-spec §10.3.1: "Do this next" per scenario changes only these texts (never the data); S1 = the full setup below
  const scenario = state.ui?.guideScenario || 'S1';
  if (scenario === 'S2') {   // quick re-check: measure the MLP again, compare with the stored take, redesign only if needed
    const mlp = (s.positions || []).find((p) => p.isMlp) || (s.positions || [])[0];
    if (mlp && state.measure?.lastRun?.positionId === mlp.id && comparableTakes(state.measurements, mlp.id).length >= 2) return {
      text: `Next: compare the new take of ${mlp.id} with the previous one; redesign if it differs beyond the limits.`,
      full: `Next: compare the new take of ${mlp.id} with the previous one (Analyze → Compare takes). Redesign if the Compare view shows more than 3 dB below 300 Hz (over at least two neighbouring bands), more than 1.5 dB above 300 Hz, or a sub timing change of more than 0.25 ms. A level shift alone means a gain changed: check the chain instead.`,
      why: "Same room, same PA: if the main listening position still matches, the filters very likely still fit (other seats aren't re-checked).",
      action: { route: 'analyze', label: 'Compare takes', compare: mlp.id } };
    if (mlp) return { text: `Next: re-measure the main listening position (${mlp.id}) and compare it with its stored take.`,
      why: 'One position is enough to see whether anything in the room or the PA has changed since last time.', action: go('measure', 'Go to Measure') };
  }
  if (scenario === 'S3') return { text: 'Next: load the exported filters into your playback system, then run Verify (Measure → Verify).',
    why: 'Verify plays through your system with the filters loaded and compares what the mic hears with the prediction.', action: go('measure', 'Go to Measure') };
  const todo = [...(s.positions || [])].sort((x, y) => x.order - y.order).filter((p) => !p.excluded && !done.has(p.id));
  if (!s.positions?.length || todo.length) {
    const p = todo[0];
    return { text: p ? `Next: place the mic at ${p.id} (${p.note || p.label}) and press Measure ${p.id}.` : 'Next: measure the main listening position (P1, ★): where your head is when you listen.',
      why: 'Several positions around the head average out local room effects.', action: go('measure', 'Go to Measure') };
  }
  const designs = (s.designIds || []).map((id) => state.designs?.[id]).filter(Boolean);
  if (!designs.some((d) => d.result?.checks?.cutOnlyPass)) return { text: 'Next: review the filter variants in Design.', why: 'Each variant trades latency against pre-ringing.', action: go('design', 'Go to Design') };
  return { text: 'Next: download the filters in Export and load them into your processor.', why: 'The metadata lists the gains your playback system must add.', action: go('export', 'Go to Export') };
}

/** "12 min ago" / "just now" / "2 h ago" for an ISO time (room-noise age, AE BUG-044). */
export function agoText(iso, nowMs = Date.now()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const m = Math.max(0, Math.round((nowMs - t) / 60000));
  if (m < 1) return 'just now';
  if (m < 90) return `${m} min ago`;
  return `${Math.round(m / 60)} h ago`;
}

/**
 * BUG-044 (architecture §13.2, AE): the Diff noise-reference chip from the live ambient status of the programme-diff event
 * ('ok' | 'stale' | 'missing'; older engines: the warnings). The ambient lives in the live worker for this audio session
 * only; session.roomNoise is just the history. Returns null (no chip) or { text, link }.
 */
export function diffRefChip({ status, warnings = [], roomNoise = null, nowMs = Date.now() }) {
  const st = status || (warnings.includes('ambient-missing') ? 'missing' : warnings.includes('ambient-stale') || warnings.includes('ambient-mismatch') ? 'stale' : 'ok');
  if (st === 'ok') return null;
  if (st === 'stale') return { text: `noise reference out of date${roomNoise ? ` (${agoText(roomNoise.at, nowMs)})` : ''}: noisy bands may show`, link: 'Record it again in Setup (music off)' };
  return roomNoise
    ? { text: 'room noise not recorded in this audio session: noisy bands aren’t hidden', link: 'Record it again in Setup (music off)' }
    : { text: 'no room-noise reference: noisy bands aren’t hidden', link: 'Record it in Setup (music off)' };
}

/**
 * Safety dialog start-level line (ux-spec §14 P1-4): before a valid level ladder every output is limited to the
 * pre-ladder level (Identify bursts only), so the configured level would be misleading.
 * @returns {{ value: number, note: string|null }}
 */
export function startLevelLine(levelDbfs, ladderOk, preLadderDbfs = -50) {
  if (ladderOk) return { value: levelDbfs, note: null };
  return { value: preLadderDbfs, note: 'until the level ladder has run' };
}

/** Readable names of DesignParams keys for "↻ out of date (what changed)" (ux-spec §10.2.3). */
const PARAM_WHAT = { measurementIds: 'takes', channels: 'speakers & routing', topology: 'speakers & routing', micCalId: 'mic calibration',
  allowUncalibrated: 'calibration choice', crossover: 'crossover', subHighpass: 'sub high-pass', target: 'target', level: 'level',
  weighting: 'position weighting', smoothing: 'smoothing', correction: 'correction range', alignment: 'alignment',
  phaseCorrection: 'LF phase correction', fir: 'filter settings', irWindow: 'IR window', fft: 'analysis settings', grid: 'analysis settings',
  checks: 'checks', makeup: 'makeup gain', name: 'name', preset: 'template' };

/** What differs between the params a design was computed with and the current ones (→ short text; null if none). */
export function designChangeWhat(stored, current) {
  if (!stored || !current) return null;
  const keys = [...new Set([...Object.keys(stored), ...Object.keys(current)])]
    .filter((k) => JSON.stringify(stored[k] ?? null) !== JSON.stringify(current[k] ?? null));
  const names = [...new Set(keys.map((k) => PARAM_WHAT[k] || k))];
  return names.length ? names.slice(0, 2).join(', ') + (names.length > 2 ? ` +${names.length - 2}` : '') : 'setup changed';
}

const LADDER_VALID_MS = 30 * 60 * 1000;
const NOISE_STALE_MS = 30 * 60 * 1000;
const PROBLEM = new Set(['warn', 'stale', 'error']);

/**
 * Dashboard Status tile (ux-spec §10.2.3): one line per fact, each only navigates. Problems (!, ↻, ✕) first, else in the
 * spec order. `band` = bandNow(...) (BUG-047: the checked level only).
 * → [{ key, sev: 'ok'|'none'|'live'|'warn'|'stale'|'error', text, go: { route, section? } }]
 */
/** The safety policy as the operator reads it: never "owner unlock" for a policy that isn't one (QE loopback run). */
export const LOOPBACK_LABEL = 'Loopback test (no sound)';
export function policyLabel(kind) {
  return kind === 'strict' ? 'strict' : kind === 'loopback' ? LOOPBACK_LABEL : 'owner unlock';
}

export function statusLines({ band = null, playingKind = null, policy = 'strict', capDbfs = -35, sampleRate = null, cal = false, ladder = null,
  variant = null, design = null, exportState = null, roomNoise = null, liveAmbient = null, nowMs = Date.now() }) {
  const L = [];
  const pol = policyLabel(policy);
  const runView = playingKind === 'measure' || playingKind === 'liveTf' || playingKind === 'verify' ? { route: 'measure' } : { route: 'setup', section: 'safety' };
  L.push(band
    ? { key: 'output', sev: 'live', text: `● PLAYING · ${band.label}${band.checked ? ` · ${band.ramp ? 'ramping up ' : ''}${num(band.levelDbfs, 1)} dBFS${band.ramp ? ` → ${num(band.ramp.toDbfs, 0)}` : band.perOut.length > 1 ? ' max' : ''}${band.stepText ? ` (${band.stepText})` : ''}` : ''}`, go: runView }
    : { key: 'output', sev: 'none', text: `○ Output off · ${pol} · cap ${num(capDbfs, 0)}`, go: { route: 'setup', section: 'safety' } });
  L.push({ key: 'rate', sev: cal ? 'ok' : 'warn', text: `${sampleRate ? `${int(sampleRate)} Hz` : 'audio closed'} · ${cal ? 'Cal ✓' : 'Cal ! none'}`,
    go: { route: 'setup', section: cal ? 'devices' : 'mic' } });
  if (ladder && ladder.state === 'ok') {
    const left = ladder.at ? Math.max(0, Math.ceil((LADDER_VALID_MS - (nowMs - Date.parse(ladder.at))) / 60000)) : null;
    L.push({ key: 'ladder', sev: 'ok', text: `Ladder ✓${left !== null ? ` (valid ${left} min)` : ''}`, go: { route: 'setup', section: 'safety' } });
  } else if (ladder && ladder.state === 'stale') L.push({ key: 'ladder', sev: 'stale', text: '↻ ladder out of date', go: { route: 'setup', section: 'safety' } });
  else L.push({ key: 'ladder', sev: 'none', text: '— ladder needed', go: { route: 'setup', section: 'safety' } });
  L.push(variant
    ? { key: 'variant', sev: 'ok', text: `Variant ${variant.label}${Number.isFinite(variant.latencyMs) ? ` · latency ${fmtMs(variant.latencyMs)}` : ''}`, go: { route: 'design', designId: variant.id } }
    : { key: 'variant', sev: 'none', text: 'No variant yet', go: { route: 'design' } });
  const d = design || { state: 'none' };
  L.push(d.state === 'current' ? { key: 'design', sev: 'ok', text: 'Design ✓ current', go: { route: 'design' } }
    : d.state === 'stale' ? { key: 'design', sev: 'stale', text: `Design ↻ out of date${d.what ? ` (${d.what})` : ''}`, go: { route: 'design' } }
      : d.state === 'invalid' ? { key: 'design', sev: 'error', text: `Design ✕ invalid${d.reason ? ` (${d.reason})` : ''}`, go: { route: 'design' } }
        : { key: 'design', sev: 'none', text: 'Design —', go: { route: 'design' } });
  const ex = exportState && exportState.state;
  L.push(!ex ? { key: 'export', sev: 'none', text: 'Export —', go: { route: 'export' } }
    : ex === 'never' ? { key: 'export', sev: 'none', text: 'Export — never exported', go: { route: 'export' } }
      : ex === 'older' ? { key: 'export', sev: 'stale', text: 'Export ↻ files older than design', go: { route: 'export' } }
        : { key: 'export', sev: 'ok', text: 'Export ✓ matches design', go: { route: 'export' } });
  const noiseGo = { route: 'setup', section: 'noise' };
  if (!roomNoise || !roomNoise.at) L.push({ key: 'noise', sev: 'warn', text: 'Room noise ! not recorded', go: noiseGo });
  else {
    const age = nowMs - Date.parse(roomNoise.at);
    if (age > NOISE_STALE_MS || liveAmbient === 'stale') L.push({ key: 'noise', sev: 'stale', text: 'Room noise ↻ older than 30 min', go: noiseGo });
    else L.push({ key: 'noise', sev: 'ok', text: `Room noise ✓ ${agoText(roomNoise.at, nowMs)}`, go: noiseGo });
  }
  return [...L.filter((x) => PROBLEM.has(x.sev)), ...L.filter((x) => !PROBLEM.has(x.sev))];
}

const MB = 1024 * 1024;
const fmtBytes = (b) => (b >= 1024 * MB ? `${num(b / (1024 * MB), 1)} GB` : b >= 10 * MB ? `${num(b / MB, 0)} MB` : `${num(b / MB, 1)} MB`);

/**
 * US-011 (architect): storage usage in the status bar (navigator.storage.estimate()). Old takes keep their raw recording
 * until the raw-drop policy (step 5), so usage grows per re-measure. → { text, tip, warn } | null
 */
export function storageUsage(est) {
  if (!est || !Number.isFinite(est.usage) || !Number.isFinite(est.quota) || est.quota <= 0) return null;
  const share = est.usage / est.quota;
  return { text: `Storage ${fmtBytes(est.usage)}`, warn: share >= 0.8,
    tip: `${fmtBytes(est.usage)} of ${fmtBytes(est.quota)} used in this browser (${num(share * 100, share < 0.1 ? 1 : 0)} %). Older takes keep their raw recordings.${share >= 0.8 ? ' Export the session file, then delete old sessions.' : ''}` };
}
