// D-064 safety overrides, UI model (ux-spec §5.7 v1.97+, architecture §16). WIP on lane/override: not wired into the app yet.
// Pure: no DOM, no store. The engine registry comes later; `createStubRegistry` stands in with the same interface:
//   list() → [{ rule, kind: 'disable'|'raise-to', value?, grantedAt }] · all() → bool · available() → { ok, reason? }
//   grant(rule, params, assertion) · grantAll(assertion) · end(rule) · endAll() · on(cb) → off
// The UI never grants by itself: every grant goes through the dialog and `authenticate()` (WebAuthn in the engine; the
// stub refuses without an assertion). Overrides are refused while output plays and in agent sessions (?agent=1).

/** §5.7 (3) rules: name (title), does (what the rule does), allows (with the override), risk(v), kind, ceiling. */
export const OVERRIDE_RULES = Object.freeze({
  'level-cap': { name: 'Level cap', does: 'Keeps every output at or below the safety cap.', allows: 'einmessen may send more than the cap, up to the new limit.', kind: 'raise-to', unit: 'dBFS', ceiling: 0,
    risk: (v) => `einmessen may send up to ${v.value ?? '{value}'} dBFS instead of ${v.cap ?? '{cap}'}. Every 6 dB doubles the voltage (four times the power). Depending on your amplifiers that can overheat small speakers or destroy tweeters within seconds, and hurt ears near the speakers. The dialog shows what ${v.value ?? '{value}'} means in watts for each speaker with power data.` },
  'ramp-rate': { name: 'Ramp rate', does: 'Lets levels rise only slowly (6 dB per 10 s).', allows: 'Levels may rise faster.', kind: 'raise-to', unit: 'dB/s',
    risk: (v) => `Levels may rise faster than 6 dB per 10 s (${v.value ?? '{value}'} dB/s, or instantly). If something in the chain is wrong, it gets loud before you can reach STOP or hearing protection.` },
  'signal-types': { name: 'Signal types', does: 'Plays only noise signals.', allows: 'einmessen may play sweeps.', kind: 'disable',
    risk: () => 'einmessen may play sweeps: a tone gliding through all frequencies. A sweep puts its full level into one frequency at a time, including a tweeter\'s resonance, and into deep bass for a tweeter without a filter; at higher levels it can damage tweeters and is very unpleasant to hear.' },
  'allowed-channels': { name: 'Allowed channels', does: 'Plays only on the outputs the safety profile allows.', allows: 'Other outputs may play.', kind: 'raise-to',
    risk: (v) => `Outputs beyond ${v.allowed ?? '{allowed}'} may play. Whatever is connected there gets test noise, and einmessen hasn't checked what it is: other speakers, a recorder, or an engineer's headphones or in-ear monitors, where it can hurt the person wearing them. The dialog lists those outputs by name.` },
  'output-device': { name: 'Output device rule', does: 'Plays only to the device the safety profile expects.', allows: 'einmessen may play to another device.', kind: 'disable',
    risk: () => 'einmessen may play to a device the safety profile doesn\'t expect, for example an interface that feeds the amplifiers directly, without your playback software\'s attenuation in between. That can mean hundreds of watts (on one test rig about 270 W into 7 W speakers at −20 dBFS). The approved chain gain doesn\'t apply to that path, so the power limits can\'t protect the speakers there.' },
  'sample-rate': { name: 'Sample-rate policy', does: 'Opens the device only at checked rates.', allows: 'einmessen may open the device at another rate.', kind: 'disable',
    risk: (v) => `einmessen may open the device at ${v.rate ?? '{rate}'}. That rate hasn't been checked live with this setup; a fault would show only while it plays.` },
  'stimulus-protection': { name: 'Stimulus protection', does: 'Filters the test noise with each driver\'s protection high-pass.', allows: 'Test noise may reach the driver without its high-pass.', kind: 'disable',
    risk: (v) => `Test noise reaches ${v.driver ?? '{driver}'} without its protection high-pass, deep bass included. Tweeters and small speakers can be destroyed by bass within seconds, even at moderate levels.` },
  'power-limit': { name: 'Power limit', does: 'Keeps each driver below a quarter of its rated power.', allows: 'The driver may get more than its power limit.', kind: 'disable',
    risk: (v) => `einmessen ignores ${v.driver ?? '{driver}'}'s power rating (${v.pe ?? '{pe}'} W; its limit would be ${v.lMax ?? '{L_max}'} dBFS). The test level can then exceed what the speaker takes continuously, and its voice coil can overheat.` },
  'chain-check': { name: 'Chain check above −35 dBFS', does: 'Needs a fresh chain check before anything above −35 dBFS.', allows: 'Starts above −35 dBFS without a fresh chain check.', kind: 'disable',
    risk: () => 'einmessen starts above −35 dBFS without a fresh chain check. A single click in your playback software (an effect bypassed, a fader raised) can make the test noise louder than intended by tens of dB, and nothing checks it.' },
  'ladder-first': { name: 'Level ladder first', does: 'Needs the slow level check before measuring.', allows: 'Measures without the level check.', kind: 'disable',
    risk: () => 'einmessen measures without the slow level check. It doesn\'t know how loud the speakers are at the mic, so the acoustic watchdog is blind while it looks healthy: it can\'t notice a speaker that\'s much louder than expected.' },
  'mic-input': { name: 'Mic input rule', does: 'Refuses inputs that can\'t hear the room.', allows: 'einmessen uses an input it would normally refuse.', kind: 'disable',
    risk: () => 'einmessen uses an input it would normally refuse (the output device itself, a virtual input, or one that\'s suspiciously silent). The acoustic watchdog then hears that input instead of the room, so it looks healthy while it can\'t stop a real overload.' },
  'watchdog-peak': { name: 'Watchdog: mic peak', does: 'Stops when the mic\'s peaks reach full scale.', allows: 'Playback continues with an overloaded mic.', kind: 'disable',
    risk: () => 'Playback continues even when the mic\'s peaks reach full scale. The mic is overloaded then: measurements are wrong, and a sudden loud event doesn\'t stop the sound. When you confirm the chain yourself, this is one of the only fast acoustic guards.' },
  'watchdog-level': { name: 'Watchdog: mic level', does: 'Stops when the mic hears far too much.', allows: 'Playback continues when the mic hears far too much.', kind: 'disable',
    risk: () => 'Playback continues even when the mic hears far too much (−25 dBFS at the mic, about 87–90 dB SPL with a typical measurement mic). Without it, a speaker or room that\'s far too loud no longer stops the sound by itself; only the louder-than-expected check, the electrical limits and STOP remain. When you confirm the chain yourself, this is the only fast acoustic guard.' },
  'watchdog-expected': { name: 'Watchdog: louder than expected', does: 'Stops when a speaker is far louder than the level check predicted.', allows: 'Playback continues when a speaker is far louder than predicted.', kind: 'disable',
    risk: () => 'Playback continues even when a speaker is more than 10 dB louder at the mic than the level check predicted: the main sign that an amplifier or fader was turned up.' },
  'watchdog-lost': { name: 'Watchdog: mic lost', does: 'Stops when the mic disappears or goes silent.', allows: 'Playback continues without the mic.', kind: 'disable',
    risk: () => 'Playback continues even when the mic disappears or goes silent. einmessen plays blind then: nothing listens for problems.' },
  'hearing-limits': { name: 'Hearing limits / venue', does: 'Keeps the level at the mic within the hearing limits.', allows: 'einmessen may aim higher at the mic.', kind: 'raise-to', unit: 'dB SPL',
    risk: (v) => `einmessen may aim up to ${v.value ?? '{value}'} dB SPL at the mic. Above about 85 dB SPL hearing can be damaged with longer exposure (8 hours at 85), above 100 within about 15 minutes. Wear hearing protection and keep other people away.` },
  'ladder-verdicts': { name: 'Ladder verdicts', does: 'Stops after a failed level check.', allows: 'Continues after the level check\'s finding.', kind: 'disable',
    risk: (v) => `einmessen continues although the level check found: ${v.verdict ?? '{verdict}'}. The cause (a wrong speaker, a gate, no sound) may still be there, and the next steps get louder.` },
  'measurement-validity': { name: 'Measurement validity', does: 'Discards a take with an invalid measurement.', allows: 'The take is kept, marked "accepted with warnings".', kind: 'disable',
    risk: (v) => `This take is kept although ${v.reason ?? '{reason}'}. Its results may be wrong, and a design from it may correct problems that don't exist. It's marked “accepted with warnings” everywhere.` },
  'preview-checks': { name: 'Preview checks', does: 'Refuses previews that boost above 0 dB.', allows: 'Preview may play boosting filters or routes.', kind: 'disable',
    risk: () => 'Preview plays filters or routes that boost above 0 dB. The output can be louder than the test level and may clip.' },
  // BUG-091 / ux-spec v1.125 (architect): the 10-minute idle disarm, overridable per session
  'idle-disarm': { name: 'Idle switch-off', does: 'Switches sound output off after 10 minutes without use.', allows: 'Output stays armed while nobody uses the page.', kind: 'disable',
    risk: () => 'Output stays armed while nobody is at the page. Anyone who touches a start button later, or a script, can start sound without the before-any-sound check being fresh.' },
  // ux-spec v1.128: the D-065 black-box cap (≤ −35 dBFS for outputs without a speaker description)
  'black-box-cap': { name: 'Black-box level limit', does: 'Plays outputs without a speaker description at most −35 dBFS.', allows: 'The output may play above −35 dBFS.', kind: 'disable',
    risk: (v) => `einmessen may play ${v.driver ?? '{driver}'} above −35 dBFS although it knows nothing about the speaker behind that output. It gets no test-signal high-pass and no power limit from einmessen, only your PA's own protection, if it has any. Still active: the level cap (−20 dBFS), the slow ramp, the level check (including its check that the output isn't a bare tweeter: it must play low frequencies too, which says nothing about how much power the speaker takes) and the mic watchdog.` },   // ux-spec v1.129
  'verify-plausibility': { name: 'Verify plausibility', does: 'Stops Verify when the response doesn\'t match the filters.', allows: 'Verify continues.', kind: 'disable',
    risk: () => 'Verify continues although the quiet check found that the response doesn\'t match the filters. The filters may not be loaded, and tweeters may get unfiltered bass.' },
});

export const OVERRIDE_TEXT = Object.freeze({
  lasts: 'Lasts until you end it, reload the page, or change the session or device. Everything made meanwhile is marked.',
  accept: 'I understand and accept the risk',
  acceptAll: 'I understand and accept all these risks',
  allTitle: 'Override ALL safety blocks for this session',
  allLink: 'Override all safety blocks instead…',
  notConfirmed: "Not confirmed: the override wasn't turned on.",
  stopFirst: 'Stop first to change safety rules.',
  button: '⚠ Override… (I understand and accept the risk)',
  setup: 'Set up override confirmation: einmessen asks your computer to register Touch ID / Windows Hello for overrides, so a person (not a script) confirms each one. It stays on this computer.',
  noAuthenticator: "Overrides need Touch ID or Windows Hello on this computer, so a person confirms them. None is set up here, so overrides aren't available.",
  agent: "Overrides aren't available in an automated session: only a person at this computer can accept a safety risk.",   // ux-spec v1.102
  allMarked: '⚠ made with all safety blocks overridden',
});

const ruleName = (code) => (OVERRIDE_RULES[code] ? OVERRIDE_RULES[code].name : code);
const pad2 = (n) => String(n).padStart(2, '0');
export const hhmm = (ms) => { const d = new Date(ms); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };

/** What the frame, banner, title and start buttons show. state = { entries, all } from the registry. */
export function overrideView({ entries = [], all = false } = {}) {
  const active = all || entries.length > 0;
  return {
    active, all,
    frameWidthPx: !active ? 0 : all ? 8 : 4,
    banner: !active ? null : all ? '⚠ ALL safety blocks overridden' : `⚠ Safety override active: ${entries.map((e) => ruleName(e.rule)).join(' · ')}`,
    chips: all ? [] : entries.map((e) => ({ rule: e.rule, label: ruleName(e.rule), hover: chipHover(e) })),
    titlePrefix: !active ? '' : all ? '⚠ ALL OVERRIDDEN · ' : '⚠ OVERRIDE · ',
    bandBadge: !active ? null : all ? '⚠ override (all)' : `⚠ override (${entries.length})`,
    safetyChip: active ? 'override' : null,
  };
}
export function chipHover(e) {
  const what = e.kind === 'raise-to' && e.value !== undefined ? `${ruleName(e.rule).toLowerCase()} raised to ${String(e.value).replace('-', '−')}${OVERRIDE_RULES[e.rule]?.unit ? ` ${OVERRIDE_RULES[e.rule].unit}` : ''}` : `${ruleName(e.rule).toLowerCase()} off`;
  return `since ${hhmm(e.grantedAt)} · ${what}`;
}
/** A start button's second line when its program uses an override (rules = the codes it uses). */
export function startOverrideLine(rules = [], all = false) {
  if (all) return '⚠ Starts with all safety blocks overridden';
  return rules.length ? `⚠ Starts under override: ${rules.map(ruleName).join(', ')}` : null;
}
export const endToast = (rule) => `Override ended: ${ruleName(rule)}.`;
export const autoEndToast = (why) => `Safety overrides ended: ${why === 'reload' ? 'reload' : why === 'device' ? 'device changed' : 'session changed'}. All safety rules apply again.`;
export function madeUnderChip(overrides = []) {
  if (!overrides.length) return null;
  if (overrides.some((o) => o.rule === '*')) return OVERRIDE_TEXT.allMarked;
  return `⚠ made under override: ${overrides.map((o) => ruleName(o.rule)).join(', ')}`;
}

/** Grant dialog content for one rule (vars fill the risk text; raise-to gets a value field with its ceiling). */
export function grantDialog(rule, vars = {}) {
  const r = OVERRIDE_RULES[rule];
  if (!r) return null;
  return { title: `Override: ${r.name}`, does: r.does, allows: r.allows, risk: r.risk(vars), lasts: OVERRIDE_TEXT.lasts, accept: OVERRIDE_TEXT.accept,
    field: r.kind === 'raise-to' ? { label: 'New limit:', unit: r.unit || '', ceiling: Number.isFinite(r.ceiling) ? `up to ${String(r.ceiling).replace('-', '−')} ${r.unit}` : null } : null,
    allLink: OVERRIDE_TEXT.allLink };
}
export function grantAllDialog(vars = {}) {
  return { title: OVERRIDE_TEXT.allTitle, rules: Object.entries(OVERRIDE_RULES).map(([code, r]) => ({ code, name: r.name, risk: r.risk(vars[code] || {}) })), lasts: OVERRIDE_TEXT.lasts, accept: OVERRIDE_TEXT.acceptAll };
}

/**
 * Grant flow: open → (value for raise-to) → confirm() → authenticate(challenge) → registry.grant(…). Cancel or a failed
 * check: nothing changes, the dialog shows OVERRIDE_TEXT.notConfirmed. Refused while playing and in agent sessions.
 * deps: { registry, authenticate(rule) → Promise<assertion|null>, isPlaying() → bool, isAgent() → bool }
 */
export function createGrantFlow({ registry, authenticate, isPlaying = () => false, isAgent = () => false }) {
  let st = { open: false };
  const blocked = () => (isAgent() ? OVERRIDE_TEXT.agent : isPlaying() ? OVERRIDE_TEXT.stopFirst : (() => { const a = registry.available(); return a.ok ? null : a.reason || OVERRIDE_TEXT.noAuthenticator; })());
  return {
    state: () => st,
    /** why `Override…` is disabled right now, or null. */
    disabledReason: blocked,
    open(rule, vars = {}) { const why = blocked(); if (why) return { ok: false, reason: why }; st = { open: true, rule, vars, error: null, busy: false }; return { ok: true }; },
    openAll(vars = {}) { const why = blocked(); if (why) return { ok: false, reason: why }; st = { open: true, rule: '*', vars, error: null, busy: false }; return { ok: true }; },
    cancel() { st = { open: false }; },
    async confirm({ value } = {}) {
      if (!st.open || st.busy) return { ok: false };
      const why = blocked(); if (why) { st = { ...st, error: why }; return { ok: false, reason: why }; }
      const r = OVERRIDE_RULES[st.rule];
      if (st.rule !== '*' && r.kind === 'raise-to' && !(Number.isFinite(value) && (!Number.isFinite(r.ceiling) || value <= r.ceiling))) {
        st = { ...st, error: `Enter a new limit${Number.isFinite(r.ceiling) ? ` up to ${String(r.ceiling).replace('-', '−')} ${r.unit}` : ''}.` }; return { ok: false };
      }
      st = { ...st, busy: true, error: null };
      let assertion = null;
      try { assertion = await authenticate(st.rule); } catch { assertion = null; }
      if (!assertion) { st = { ...st, busy: false, error: OVERRIDE_TEXT.notConfirmed }; return { ok: false, reason: OVERRIDE_TEXT.notConfirmed }; }
      try {
        if (st.rule === '*') registry.grantAll(assertion);
        else registry.grant(st.rule, r.kind === 'raise-to' ? { kind: 'raise-to', value } : { kind: 'disable' }, assertion);
      } catch (e) { st = { ...st, busy: false, error: OVERRIDE_TEXT.notConfirmed }; return { ok: false, reason: e && e.message }; }
      st = { open: false };
      return { ok: true };
    },
  };
}

/** Stub registry with the engine's planned interface (architecture §16.1). Grants need an assertion; nothing persists. */
export function createStubRegistry({ now = () => Date.now(), available = true } = {}) {
  let entries = [], all = false;
  const subs = new Set(), emit = (ev) => subs.forEach((cb) => { try { cb(ev); } catch { /* listener */ } });
  const need = (a) => { if (!a) throw Object.assign(new Error('override needs a fresh assertion'), { code: 'override-unverified' }); };
  return {
    list: () => entries.map((e) => ({ ...e })), all: () => all,
    available: () => (available ? { ok: true } : { ok: false, reason: OVERRIDE_TEXT.noAuthenticator }),
    grant(rule, params, assertion) { need(assertion); if (!OVERRIDE_RULES[rule]) throw new Error(`unknown rule ${rule}`); entries = [...entries.filter((e) => e.rule !== rule), { rule, kind: params.kind, ...(params.value !== undefined ? { value: params.value } : {}), grantedAt: now() }]; emit({ type: 'override-granted', rule }); },
    grantAll(assertion) { need(assertion); all = true; entries = []; emit({ type: 'override-granted', rule: '*' }); },
    end(rule) { entries = entries.filter((e) => e.rule !== rule); emit({ type: 'override-ended', rule }); },
    endAll(why = 'user') { const had = all || entries.length; all = false; entries = []; if (had) emit({ type: 'override-ended', rule: '*', why }); },
    on(cb) { subs.add(cb); return () => subs.delete(cb); },
  };
}
