// Derived state (architecture §5.2: never stored). Pure functions of the app state, unit-tested in Node.

export const CHANNEL_COLOUR_VAR = { L: '--ch-l', R: '--ch-r', Sub: '--ch-sub', C: '--ch-c', 'Sub 2': '--ch-sub2', 'Fill L': '--ch-fill-l', 'Fill R': '--ch-fill-r' };

/** CSS class for a channel role (colour by role, ux-spec §2.3). */
export function chClass(role) { return ['L', 'R', 'Sub', 'C'].includes(role) ? `ch-${role}` : 'ch-other'; }

/** Blocking device problems (ux-spec §1.4 §6.2): [{ text, fix }]. */
export function deviceProblems(state) {
  const a = state.audio, info = a.openInfo, s = state.session;
  if (a.status !== 'open' || !info) return [];
  const out = [];
  if (info.sampleRate !== 48000) out.push({ text: `Sample rate is ${info.sampleRate} Hz.`, fix: 'Set the interface (and macOS Audio MIDI Setup) to 48000 Hz, then Re-open audio.' });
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
  if (!ch.length) out.push({ text: 'No channel enabled.', fix: 'Enable at least one main channel.' });
  if (ch.length > 4) out.push({ text: `${ch.length} channels enabled; v1 measures up to 4.`, fix: 'Disable channels until 4 or fewer remain.' });
  const roles = ch.map((c) => c.role);
  for (const r of new Set(roles)) if (roles.filter((x) => x === r).length > 1) out.push({ text: `Role ${r} is used twice.`, fix: 'Each role (L, R, Sub) once.' });
  if (ch.length && !ch.some((c) => c.kind === 'main')) out.push({ text: 'No main channel.', fix: 'The timing reference must be a main (L or R).' });
  if (ch.filter((c) => c.kind === 'sub').length > 1) out.push({ text: 'More than one sub.', fix: 'v1 designs one sub.' });
  return out;
}

/** Section status for the Setup checklist: 'ok' | 'warn' | 'error' | 'none'. */
export function setupStatus(state) {
  const s = state.session, a = state.audio;
  return {
    devices: a.status !== 'open' ? (a.status === 'error' ? 'error' : 'none') : deviceProblems(state).length ? 'error' : 'ok',
    channels: channelProblems(s).length ? 'error' : 'ok',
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
  const measured = positions.filter((p) => p.measurementId).length;
  if (positions.length) {
    out.measure = measured >= positions.length ? { glyph: '✓', cls: 'ok', text: `${measured} positions measured` }
      : { glyph: `${measured}/${positions.length}`, cls: 'progress', text: `${measured} of ${positions.length} positions measured` };
  }
  if (measured) out.analyze = { glyph: '✓', cls: 'ok', text: 'measurements available' };
  const designs = Object.values(state.designs || {});
  if (designs.length) {
    if (designs.some((d) => d.stale)) out.design = { glyph: '↻', cls: 'stale', text: 'out of date' };
    else if (designs.some((d) => d.result?.checks && !d.result.checks.cutOnlyPass)) out.design = { glyph: '✕', cls: 'error', text: 'cut-only check failed' };
    else out.design = { glyph: '✓', cls: 'ok', text: `${designs.length} variants` };
    if (designs.some((d) => d.result?.checks?.cutOnlyPass)) out.export = { glyph: '', cls: 'none', text: 'ready to export' };
  }
  return out;
}

