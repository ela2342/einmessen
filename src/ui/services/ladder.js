// Level ladder (E-14b, engine runLevelLadder; ux-spec §5.6): pink on one driver at a time, −50 dBFS up to the cap in
// E-70: per driver a hold at −50, a 0.6 dB/s ramp, a hold at the top, then all together; the mic must follow. Required before any measurement; the result is stored in the session
// (session.setup.levelLadder) and checked for staleness by the engine (expectedMicDbfs → 'ladder-stale').
// Output goes through the audio service as an external playback, so STOP/Esc/hidden tab abort it like any other.
import { REPORT_LINE, REPORT_TARGET } from '../report.js';   // ux-spec §3.10 (10)
import { micPlausibilityText, measurementCodeShortOrNull, micHeadroomText, jointLowerText } from '../measurement-texts.js';   // GOAL (2); BUG-122 chips; E-94 joint headroom
import { loudnessState } from '../state/loudness.js';   // D-063
import { driverLimitText } from '../state/topology.js';   // SAFE-2 texts

const STEP_S = 2, GAP_S = 0.5, LEAD_S = 0.3, AMBIENT_S = 1;

/** Ladder steps under the active cap (the engine's LADDER_STEPS_DBFS when available). */
export function ladderSteps(capDbfs, steps = [-50, -45, -40, -35]) {
  return steps.filter((l) => l <= capDbfs + 1e-9);
}

/** Planned duration in s: per driver 1 s ambient + per step (0.3 s lead + 2 s + 0.5 s gap). */
export function ladderDurationS(nChannels, nSteps, k = {}) {
  const step = (k.leadS ?? LEAD_S) + (k.stepS ?? STEP_S) + (k.gapS ?? GAP_S);
  return nChannels * ((k.ambientS ?? AMBIENT_S) + nSteps * step);
}

const r0 = (x) => (Number.isFinite(x) ? String(Math.round(x)).replace('-', '−') : '—');
const r1 = (x) => (Number.isFinite(x) ? (Math.round(x * 10) / 10).toFixed(1).replace('-', '−') : '—');
/** ux-spec v1.145 §5.6 (D-060, AE v1.78): the margin phrase of every ladder outcome line; m < 0 is normal (correlation). */
export function marginPhrase(m) {
  if (!Number.isFinite(m)) return '— dB above the room noise in its band';
  const v = Math.round(m);
  return v >= 0 ? `${v} dB above the room noise in its band` : `its test signal is clearly detected, but ${-v} dB below the room noise in its band`;
}
/** ux-spec v1.146: the engine's confirmGate (why it isn't confirmed) → 'type' | 'rise' | 'detect'. */
export function confirmGateKind(g, code = null) {
  if (code === 'type' || code === 'rise' || code === 'detect') return code;   // the engine's stable confirmGateCode
  const t = String(g || '');
  if (/speaker type/.test(t)) return 'type';
  if (/level rise/.test(t)) return 'rise';
  return 'detect';
}

/**
 * Abort text per ux-spec §5.6 (cause + action). `fail` = the engine's { code, message, channel, levelDbfs, partial };
 * `nameOf(out)` → driver name. Returns { text, code, raw }.
 */
export function ladderAbortText(fail, nameOf = (o) => `output ${o + 1}`, { lastLevelDbfs = null, lastOut = null, wayOf = () => null, capDbfs = null, gateTripped = false, gateFirst = false } = {}) {
  const out = fail.channel ?? lastOut;
  const driver = out === null || out === undefined ? 'the speakers' : nameOf(out);
  const steps = fail.partial?.channels?.[out]?.steps || [];
  const last = steps[steps.length - 1];
  // the level that played when it stopped: the engine's, else the last level the checked ramp reported (never "—")
  const lv = Number.isFinite(fail.levelDbfs) ? fail.levelDbfs : Number.isFinite(lastLevelDbfs) ? lastLevelDbfs : null;
  const level = r1(lv);
  const atLevel = lv !== null ? ` at ${level} dBFS` : '';
  let text, valueLine = null;
  switch (fail.code) {
    case 'ladder-peak':
      text = `✕ Stopped: the mic peaked at ${r1(last?.peakDbfs)} dBFS on ${driver} at ${level} dBFS. Lower the amp gain or move the mic away, then repeat.`; break;
    case 'ladder-loud':
      text = `✕ Stopped: ${driver} was louder at the mic than expected at ${level} dBFS (${r1(last ? last.rmsDbfs + 25 : NaN)} dB over). Check the amplifier gain before going on.`; break;
    case 'ladder-nonlinear': {
      const a = steps[steps.length - 2], b = last;
      const dOut = a && b ? b.inBandDbfs - a.inBandDbfs : NaN, dIn = a && b ? b.levelDbfs - a.levelDbfs : 5;
      text = `✕ Stopped: ${driver} didn't get louder in step with the level (${r1(dIn)} dB more in, ${r1(dOut)} dB at the mic). Something in the chain may limit or switch. Check it, then repeat.`; break;
    }
    // E-70c, ux-spec v1.47 §5.6 abort texts ({level} = the top hold level, {cap} = the live cap)
    case 'chain-too-quiet': {
      // ux-spec v1.146: three texts by the engine's confirmGate; the margin is information only (value line), no 10 dB rule
      const cr = fail.channels?.[out] || {};
      const m = cr.marginDb;
      const kind = confirmGateKind(cr.confirmGate, cr.confirmGateCode);
      const L = Number.isFinite(fail.levelDbfs) ? r1(fail.levelDbfs) : level;
      const head = kind === 'type' ? `✕ Not confirmed: einmessen couldn't check that ${driver} plays the expected kind of sound.`
        : kind === 'rise' ? `✕ Not confirmed: ${driver}'s signal stayed too weak to check that it rises properly with the level.`
          : `✕ Not confirmed: einmessen couldn't clearly detect ${driver}'s test signal even at its top level (${L} dBFS).`;
      text = `${head} Allow a higher level (Highest digital level, up to ${Number.isFinite(capDbfs) ? r0(capDbfs) : 'the cap'} dBFS), or try again in a quieter moment. More amplifier gain or a closer mic would also help.`;
      if (Number.isFinite(m)) valueLine = `${r0(m)} dB relative to the room noise in its band`;
      break;
    }
    case 'sudden-onset': {
      const x = /\+([\d.]+) dB/.exec(String(fail.message || ''));
      text = `✕ Stopped: ${driver} came on abruptly (+${x ? r1(Number(x[1])) : '—'} dB at the mic within 0.5 s, far more than the level rose). An amplifier waking from standby, a noise gate or an expander does that. Switch it off, or repeat now that the amplifier is awake.`; break;
    }
    case 'unexpected-speaker': {
      const way = wayOf(out);
      text = `✕ Stopped: the sound from this output doesn't fit a ${way || 'speaker of its type'} (too much bass or treble for that kind of speaker). Is it wired to another speaker? Check the cabling and routing (Identify helps), then repeat.`; break;
    }
    case 'noisy-room':
      text = `✕ Stopped: the room is too noisy to check that ${driver} rises steadily, so einmessen didn't go louder. Pause the music or talking, then repeat.`; break;
    case 'chain-gain-changed': {
      const x = /([\d.]+) dB/.exec(String(fail.message || ''));
      text = x ? `✕ Stopped: ${driver} is ${r1(Number(x[1]))} dB louder at the mic than the stored reference for this rig, before going higher. An amplifier knob or a fader may have been turned up. Check them against your reference setting, then repeat.`
        : `✕ Stopped: ${driver} is louder at the mic than the stored reference for this rig, before going higher. An amplifier knob or a fader may have been turned up. Check them against your reference setting, then repeat.`; break;
    }
    case 'ladder-no-signal':
      text = `✕ Stopped: no sound from ${driver} reached the mic at −40 dBFS. Check the routing, the amplifier (on, not muted) and the speaker cable, then repeat.`; break;
    case 'ladder-checks-failed':   // ux-spec v1.151 (BUG-102): any other failure of the check stream
      text = `✕ Stopped: einmessen's level-check analysis failed (an internal error), so nothing was confirmed and the sound was stopped. Repeat the level check; if it happens again, keep the session file and report it to ${REPORT_TARGET}.`; break;
    case 'checks-stalled': {   // ux-spec v1.148 (BUG-102): the engine's checks stalled while the programme played
      const sec = Number.isFinite(fail.stalledS) ? [null, String(fail.stalledS)] : /for ([\d.]+) s/.exec(String(fail.message || ''));   // worker-engine: numeric stalledS
      const who = out === null || out === undefined ? 'the test signal' : driver;
      text = `✕ Stopped: einmessen's safety checks stopped keeping up while ${who} played${sec ? ` (no result for ${r1(Number(sec[1]))} s)` : ''}, so the sound was stopped to be safe. Nothing was saved. This usually means the computer was too busy: close other heavy programs or tabs, then repeat the step. If it happens again, keep the session file and report it to ${REPORT_TARGET}.`; break;
    }
    case 'watchdog-tripped':
      // AD (gate red): when the output gate muted first (the page stopped answering), the watchdog only saw the silence after
      // it: name the real cause (ux-spec v1.178), not the chain
      text = gateTripped && gateCaused(fail, gateFirst) ? gateTrippedText(driver, atLevel)
        : `✕ Stopped by the acoustic watchdog on ${driver}${atLevel}. Check the chain, then repeat the level ladder.`; break;
    case 'gate-tripped':
      text = gateTrippedText(driver, atLevel); break;
    case 'output-peak-tripped': {   // ux-spec v1.180 (BUG-129): einmessen's own output peaked above what it was checked for
      const pk = Number.isFinite(fail.peakDbfs) ? fail.peakDbfs : fail.details?.peakDbfs, al = Number.isFinite(fail.allowedDbfs) ? fail.allowedDbfs : fail.details?.allowedDbfs;
      const nums = Number.isFinite(pk) && Number.isFinite(al) ? ` (${r1(pk)} dBFS, allowed ${r1(al)} dBFS)` : '';
      text = `✕ Stopped on ${driver}${atLevel}: einmessen's own output peaked higher than this test was checked for${nums}, so the output was muted and disabled. Nothing was saved. That points to a fault in einmessen, not in your chain: keep the session file and report it to ${REPORT_TARGET}. Do the before-any-sound checklist again before playing anything.`; break;
    }
    case 'ladder-busy':   // ux-spec (UX OK): the engine refuses a second ladder on the same adapter
      text = '✕ Not started: a level ladder is already running. Wait for it to finish, or press STOP to end it.'; break;
    case 'capture-late':   // BUG-056: einmessen's own timing, not the computer or the chain (UX final text)
      text = `✕ Stopped${atLevel}: einmessen started the recording too late. That's on our side, not your computer; nothing else plays. Repeat the level ladder. If it repeats, keep the session file and report it. ${REPORT_LINE}`; break;
    case 'capture-gap':   // a real dropout in the audio stream (or the mic disappeared)
      text = /microphone track ended/i.test(String(fail.message || ''))
        ? `✕ Stopped${atLevel}: the microphone disappeared (unplugged or switched off). Reconnect it, choose it again in Setup, then repeat the level ladder.`
        : `✕ Stopped${atLevel}: the recording lost audio for a moment (a dropout in the audio stream). Close heavy apps or browser tabs, check the cable, then repeat the level ladder. If it repeats, keep the session file and report it. ${REPORT_LINE}`; break;
    case 'ladder-no-acoustic-input':
      text = '✕ Stopped: the input hears no room at all (digital loopback or dead input?). Choose the measurement mic as input, then repeat.'; break;
    case 'ladder-stale':
      text = '✕ Stopped: the audio session changed during the ladder. Repeat it.'; break;
    case 'aborted': {   // ux-spec v1.181 (BUG-129): the engine names the source; one line per source, else the plain stop
      const m = String(fail.message || '');
      const ctxState = /audio context (\w+)/.exec(m);
      text = ctxState ? `✕ Level ladder stopped: the browser stopped einmessen's audio (the audio context is ${ctxState[1]}). Nothing else plays. Reopen audio, then repeat the level ladder.`
        : /tab hidden/.test(m) ? "✕ Level ladder stopped: einmessen's tab was hidden (another tab or window in front), and einmessen stops all sound while it's hidden. Nothing else plays. Come back to this tab, then repeat the level ladder."
        : /output device lost/.test(m) ? '✕ Level ladder stopped: the audio output device disappeared (unplugged, switched off or changed by the system). Nothing else plays. Reconnect it, reopen audio, then repeat the level ladder.'
        : '✕ Level ladder stopped. Nothing else plays; repeat it when ready.';
      break;
    }
    case 'programme-input-lost': {   // ux-spec v1.181 (BUG-129): only with a programme input open during a ladder
      const ended = /ended/.test(String(fail.message || ''));
      text = `✕ Level ladder stopped: the programme input (the music feed einmessen listens to) ${ended ? 'ended' : 'disappeared'}. Nothing else plays. Reconnect it, or close it in Setup, then repeat the level ladder.`;
      break;
    }
    case 'driver-limit-unknown-gain': case 'driver-limit-below-floor': case 'level-above-driver-limit':   // SAFE-2 (architecture §3.1, ux-spec §5.6)
      text = driverLimitText(fail.code, { driver, limitDbfs: Number.isFinite(fail.limitDbfs) ? fail.limitDbfs : Number.isFinite(fail.details?.limitDbfs) ? fail.details.limitDbfs : null, levelDbfs: lv, out: Number.isInteger(out) ? out : null }); break;
    default:
      text = `✕ Level ladder stopped on ${driver}${atLevel} (${fail.code || 'error'}). Repeat it; if it happens again, keep the session file.`;
  }
  return { text, code: fail.code, raw: fail.message || '', channel: out ?? null, ...(valueLine ? { value: valueLine } : {}) };
}

/** Watchdog trip reasons (adapter 'error' { code: 'watchdog-tripped', reason }) → banner text (ux-spec §5.6). */
export function watchdogText(reason, driver, levelDbfs = null) {
  const on = `${driver ? ` on ${driver}` : ''}${Number.isFinite(levelDbfs) ? ` at ${r1(levelDbfs)} dBFS` : ''}`;
  const what = {
    'mic-peak': `the mic peaked near full scale${on}`,
    'mic-rms-abs': `the mic got far too loud${on}`,
    'mic-rms-expected': `the mic got much louder than expected${on}`,
    'mic-lost': 'the mic signal was lost',
    'mic-silent': `the mic heard nothing${on}`,
  }[reason] || `the mic level was out of range${on}`;
  // BUG-102 (ux-spec v1.148): the engine's checks stopped keeping up: not the mic, not the chain
  if (reason === 'checks-stalled') return 'The safety checks during playback stopped keeping up, so einmessen stopped to be safe. Close other heavy programs, then repeat.';
  return `Stopped by the acoustic watchdog: ${what}. Nothing saved. Check the chain, then repeat the level ladder.`;
}

/**
 * createLadderService({ store, audio, getEngine, planFor }) → { run(), stop(), durationS(eng) }.
 * State in store.ladder: { phase: 'idle'|'running'|'done'|'failed', rows: { [out]: { steps: [], status } }, current, error, startedAt, totalS }.
 */
export function createLadderService({ store, audio, getEngine, planFor }) {
  let ctl = null, client = null;
  // WD-1: the engine handle stays in memory, bound to the audio session; only its plain summary goes into the session
  let cur = null;   // { handle, token, policy, summary, atMs, invalidatedBy? }
  const current = () => cur;
  const invalidate = (by) => { if (cur && !cur.invalidatedBy) { cur = { ...cur, invalidatedBy: by }; setL((l) => ({ ...l, invalidated: by, tick: (l.tick || 0) + 1 })); } };
  // a closed/reopened audio session renews the engine token: the handle is gone with it
  // E-70c AG-2: deliberate per-channel options for the NEXT ladder run only (set by one onClick in components/ladder.js).
  // Memory only, never persisted; consumed by the next run; dropped when the audio session ends or another session opens.
  let nextOpts = {};
  const publishNext = () => setL((l) => ({ ...l, next: Object.fromEntries(Object.entries(nextOpts).map(([k, v]) => [k, [...v]])) }));
  const clearNext = () => { if (Object.keys(nextOpts).length) { nextOpts = {}; publishNext(); } };
  let lastStatus = store.get().audio?.status, lastSession = store.get().session?.id, lastArmed = store.get().audio?.governor?.armed === true;
  store.subscribe((s) => {
    const armedNow = s.audio?.governor?.armed === true;   // ux-spec v1.47: the note is cleared by any disarm
    if (armedNow !== lastArmed) { lastArmed = armedNow; if (!armedNow) clearNext(); }
    const st = s.audio?.status;
    if (st !== lastStatus) { lastStatus = st; if (st !== 'open') { if (cur) invalidate('audio closed'); clearNext(); } }
    const sid = s.session?.id;
    if (sid !== lastSession) { lastSession = sid; clearNext(); }
  });
  /** Adds output lists for the next run, e.g. { someOption: [out] } (merged per key; generic, the caller names the option). */
  function queueNext(opts) {
    for (const [k, v] of Object.entries(opts || {})) if (Array.isArray(v)) nextOpts[k] = [...new Set([...(nextOpts[k] || []), ...v])];
    publishNext();
  }
  /** Takes one output back out of every queued list. */
  function unqueueNext(out) {
    for (const k of Object.keys(nextOpts)) { nextOpts[k] = nextOpts[k].filter((o) => o !== out); if (!nextOpts[k].length) delete nextOpts[k]; }
    publishNext();
  }
  const get = () => store.get();
  const setL = (fn) => store.set((s) => ({ ...s, ladder: fn(s.ladder || { phase: 'idle' }) }));
  /** A ladder display callback threw: log it loudly (never rethrow into the engine; it keeps judging and fails closed itself). */
  const uiCallbackFailed = (where, e) => {
    if (typeof console !== 'undefined') console.error(`ladder ${where} display update failed`, e);
    try { setL((l) => ({ ...l, uiError: { where, message: e && e.message ? e.message : String(e), at: Date.now() } })); } catch { /* nothing more to do */ }
  };

  function info(eng, outs = null) {
    const full = planFor(eng);
    // BUG-088 (ux-spec v1.123 §5.6): the ladder runs only on the chosen speakers; the joint step needs ≥ 2 (engine)
    const plan = outs ? { ...full, channels: full.channels.filter((c) => outs.includes(c.out)) } : full;
    if (!plan.channels.length) throw new Error(LADDER_NONE_CHOSEN);
    const cap = audio.adapter.governor.policy.capDbfsRms;
    // E-90 / ux-spec v1.66 (3): the ramp goes from −50 up to the planned level (+ trim, ≤ cap) and may stop earlier
    const top = Math.min(cap, Math.max(...plan.channels.map((c) => plan.levelDbfsRms + (c.trimDb ?? 0))));
    const base = ladderSteps(cap, eng.LADDER_STEPS_DBFS ? [...eng.LADDER_STEPS_DBFS] : undefined);
    const steps = [base[0], Math.max(base[0], top)];
    // E-70: the engine's own duration (ramp per channel + the joint step); the old step formula made the backstop fire early
    const totalS = typeof eng.ladderDurationS === 'function' ? eng.ladderDurationS(plan.channels.length, steps[1])
      : ladderDurationS(plan.channels.length, steps.length, { stepS: eng.LADDER_STEP_S, gapS: eng.LADDER_GAP_S, ambientS: eng.LADDER_AMBIENT_S });
    return { plan, steps, totalS };
  }

  async function plannedInfo() {
    const eng = await getEngine();
    if (!eng || !eng.runLevelLadder || get().audio.status !== 'open') return null;
    try { const x = info(eng, ladderOuts(get().session?.setup)); return { steps: x.steps, totalS: x.totalS, channels: x.plan.channels.map((c) => c.out) }; } catch { return null; }
  }

  // BUG-102 (team-lead): run() awaits the engine before the program starts, so a second click in that gap started a second
  // engine ladder on the same adapter. Synchronous guard before any await: a call while one is in flight joins it.
  let inflight = null;
  function run() {
    if (inflight) return inflight;
    inflight = runOnce().finally(() => { inflight = null; });
    return inflight;
  }

  async function runOnce() {
    const ladderStartedAt = Date.now();   // AD: a gate trip after this point explains a watchdog stop of this ladder
    const s = get().session;
    const outs = ladderOuts(s.setup);
    if (!outs.length) return { ok: false, refused: true, reason: LADDER_NONE_CHOSEN };
    const why = audio.blockReason({ outs, kind: 'ladder' });
    if (why) return { ok: false, refused: true, reason: why };
    // AD (main 1538747): a STOP/Esc between Start and beginExternal (the engine module may still be loading) must cancel
    // the start: remember the stop generation now, before the first await, and refuse if a stop happened meanwhile
    const gen0 = audio.stopGeneration;
    const stoppedMeanwhile = () => Number.isFinite(gen0) && audio.stopGeneration !== gen0;
    const eng = await getEngine();
    if (stoppedMeanwhile()) return { ok: false, refused: true, code: 'aborted', reason: ladderAbortText({ code: 'aborted' }).text };
    if (!eng || !eng.runLevelLadder || !audio.adapter.raw) return { ok: false, refused: true, reason: "The measurement engine didn't load. Reload the page (Shift+Reload); if it stays, the banner above says why." };
    let x;
    try { x = info(eng, outs); } catch (e) { return { ok: false, refused: true, reason: e.message }; }
    if (!client) client = eng.createEngineClient({ mode: typeof Worker === 'function' ? 'worker' : 'inline' });
    const nameOf = (o) => (s.setup.channels.find((c) => c.out === o) || {}).name || `output ${o + 1}`;
    const myCtl = new AbortController();
    ctl = myCtl;
    cur = null;   // a new ladder replaces the old handle, whatever its outcome
    // AG-2: the queued per-channel options apply to this run only (outputs of this ladder only), then they are gone
    const extra = Object.fromEntries(Object.entries(nextOpts).map(([k, v]) => [k, v.filter((o) => outs.includes(o))]).filter(([, v]) => v.length));
    nextOpts = {};
    const handle = audio.beginExternal({ kind: 'ladder', label: 'Level ladder', outs, levelDbfs: x.steps[x.steps.length - 1], durationS: x.totalS,
      outputEndsS: x.totalS + 1 }, () => myCtl.abort());
    const t0 = Date.now();
    let endsAt = t0 + (x.totalS + 1) * 1000, waitAt = null, remS = 0;   // D-056 chain waits shift the backstop
    blockText = null;   // a new ladder decides afresh (AE Q1)
    pausedBefore = null;
    setL(() => ({ phase: 'running', invalidated: null, next: {}, result: null, levels: null, rows: Object.fromEntries(outs.map((o) => [o, { steps: [], status: 'pending' }])), current: { out: outs[0], step: 0 },
      steps: x.steps, error: null, startedAt: Date.now(), totalS: x.totalS, ramp: null, joint: outs.length > 1 ? { status: 'pending' } : null }));
    let res;
    try {
      res = await eng.runLevelLadder({ adapter: audio.adapter.raw, client, channels: x.plan.channels, signal: myCtl.signal, ...extra,
        levelDbfsRms: x.plan.levelDbfsRms,   // E-90: the ramp goes to the planned level (+ trim, ≤ cap) or stops earlier
        // D-063 / E-93: the session's mic cal (E-80 one rule in the engine): the SPL target and the mic check need it; without
        // a cal (or with an implausible one) the engine stops at room + 30 dB as before (AD §93 OK)
        ...(sessionMicCal(get()) ? { micCal: sessionMicCal(get()) } : {}),
        // AD §96 / E-94: the ladder records where it ran (the selected position, else the MLP); measurements there get the
        // tight position tolerance, derived by the engine itself
        ...(ladderPositionId(get()) ? { meta: { positionId: ladderPositionId(get()) } } : {}),
        // D-063: the user's target, only in SPL mode (a plausible cal); the engine caps it at its hearing maximum
        ...(() => { const st = loudnessState({ micCal: sessionMicCal(get()), micCheck: get().ladder?.result?.micCheck || null, setup: s.setup }); return st.mode === 'spl' ? { targetSplDb: st.targetDb } : {}; })(),
        ...chainHooks(nameOf, (w) => {
          if (ctl !== myCtl) return;
          // the wait is silent and not part of the program: the backstop pauses with it (≤ 180 s engine wait, then resumes)
          const t = Date.now();
          if (w && !waitAt) { waitAt = t; remS = Math.max(0, endsAt - t) / 1000; handle.extendTo(remS + 180 + 1, (t - t0) / 1000 + remS + 180); }
          else if (!w && waitAt) { endsAt = t + remS * 1000; handle.extendTo(remS, (t - t0) / 1000 + remS); waitAt = null; }
          setL((l) => ({ ...l, chainWait: w }));
        }, (n) => { pausedBefore = n; }, (mc) => {   // GOAL (2): shown while the ladder is still silent, only when flagged
          if (ctl !== myCtl || !micCheckFlagged(mc)) return;
          setL((l) => ({ ...l, micCheck: mc }));
        }),
        // E-70: the ramp between the two holds (every 0.5 s); out null = the joint step with all channels
        // worker-engine (live ladder stall): a display callback must never throw into the engine's ladder loop. Every row
        // access is null-safe (a row missing from l.rows is (re)created) and the whole update is caught and logged.
        onRamp: (rp) => { try {
          if (ctl !== myCtl) return;
          setL((l) => {
            const rows = { ...(l.rows || {}) };
            for (const o of [...outs, ...(rp.out === null || rp.out === undefined ? [] : [rp.out])]) if (!rows[o]) rows[o] = { steps: [], status: 'pending' };
            if (rp.out === null || rp.out === undefined) { for (const o of outs) if (rows[o] && rows[o].status === 'running') rows[o] = { ...rows[o], status: 'ok' }; }
            else {
              for (const o of outs) if (o !== rp.out && rows[o] && rows[o].status === 'running') rows[o] = { ...rows[o], status: 'ok' };
              // the live mic level of the running hold (index 0 = start hold, last = top hold), kept until the engine's
              // onStep result for that hold arrives (it reports both when the driver's program ends)
              const live = [...(rows[rp.out].live || [])];
              if (rp.phase === 'hold' && Number.isFinite(rp.rmsDbfs)) live[0] = rp.rmsDbfs;
              if (rp.phase === 'top' && Number.isFinite(rp.rmsDbfs)) live[Math.max(1, (l.steps || []).length - 1)] = rp.rmsDbfs;
              rows[rp.out] = { ...rows[rp.out], status: 'running', live };
            }
            const joint = rp.out === null || rp.out === undefined ? { status: 'running', levelDbfs: rp.levelDbfs, micDbfs: rp.rmsDbfs, phase: rp.phase } : l.joint || null;
            return { ...l, rows, joint, ramp: { out: rp.out ?? null, outs: rp.outs, levelDbfs: rp.levelDbfs, micDbfs: rp.rmsDbfs, phase: rp.phase } };
          });
        } catch (e) { uiCallbackFailed('onRamp', e); } },
        onStep: (st) => { try {
          if (ctl !== myCtl) return;
          setL((l) => {
            const r0 = (l.rows || {})[st.out] || { steps: [], status: 'pending' };
            const rows = { ...(l.rows || {}), [st.out]: { ...r0, steps: [...(r0.steps || []), st], status: 'running' } };
            for (const o of outs) if (o !== st.out && rows[o] && rows[o].status === 'running') rows[o] = { ...rows[o], status: 'ok' };
            return { ...l, rows, current: { out: st.out, step: rows[st.out].steps.length, levelDbfs: st.levelDbfs, micDbfs: st.rmsDbfs } };
          });
        } catch (e) { uiCallbackFailed('onStep', e); } } });
    } catch (e) {
      res = { ok: false, code: e && e.code ? e.code : 'error', message: e && e.message ? e.message : String(e), channel: null, levelDbfs: null };
    } finally {
      if (handle.active()) handle.end();
      if (ctl === myCtl) ctl = null;
    }
    // E-70c: per-channel verdicts, non-stopping warnings and reset comparisons, for the result display (plain data)
    // v1.52: the confirmed level per channel (the level the ladder stopped at) comes from the plain summary
    const confirmedOf = (o) => { const c = res.summary && res.summary.channels ? res.summary.channels[o] : null; return c && Number.isFinite(c.confirmedDbfs) ? c.confirmedDbfs : null; };
    const channels = Object.fromEntries(Object.entries(res.channels || {}).map(([o, v]) => [o, { ...v, confirmedDbfs: confirmedOf(o) }]));
    const result = { warnings: [...(res.warnings || [])], warningOuts: res.warningOuts ? { ...res.warningOuts } : {}, info: [...(res.info || [])], infoOuts: res.infoOuts ? { ...res.infoOuts } : {}, channels, referenceInvalidated: [...(res.referenceInvalidated || [])],
      micCheck: res.micCheck && typeof res.micCheck === 'object' ? { ...res.micCheck } : null };   // GOAL (2)
    if (res.ok) {
      const raw = audio.adapter.raw;
      cur = { handle: res.handle, token: raw.sessionToken, policy: raw.governor && raw.governor.policy, summary: res.summary, atMs: Date.now() };
      // the summary is the reference for the next session (AE); never accepted back as a handle
      store.set((st) => (st.session ? { ...st, session: { ...st.session, setup: { ...st.session.setup, levelLadder: { ...res.summary, at: new Date(cur.atMs).toISOString() } } } } : st));
      // AE Q1 / ux-spec v1.64–v1.65 §5.6: when a channel would play above what the ladder confirmed (E-90 early stop),
      // set each channel's confirmed level automatically (lower only; a lower level the user set stays)
      const levels = applyConfirmed(outs);
      setL((l) => ({ ...l, phase: 'done', result, levels, rows: Object.fromEntries(Object.entries(l.rows).map(([o, r]) => [o, { ...r, status: 'ok' }])), current: null, ramp: null,
        joint: l.joint ? { ...l.joint, status: 'ok' } : (outs.length > 1 ? { status: 'ok' } : null) }));
      return { ok: true };
    }
    const lr = get().ladder && get().ladder.ramp;
    const wayOf = (o) => { const c = s.setup.channels.find((q) => q.out === o); return c ? (c.way || c.kind || c.role || null) : null; };
    if (res.code === 'chain-wait-timeout') {   // ux-spec v1.66 §5.6 (2): never the engine's own message
      const lw = get().ladder && get().ladder.chainWait;
      const drv = (lw && lw.driver) || (res.channel !== null && res.channel !== undefined ? nameOf(typeof res.channel === 'object' ? res.channel.out : res.channel) : 'the next driver');
      const text = `✕ Ladder ended before ${drv}: no fresh chain check arrived within 3 minutes. Nothing was played on ${drv}. Start the ladder again to continue.`;
      setL((l) => ({ ...l, phase: 'failed', result, current: null, ramp: null, chainWait: null, error: { text, code: 'chain-wait-timeout' } }));
      return { ok: false, reason: text, code: 'chain-wait-timeout' };
    }
    if (res.code === 'aborted' && pausedBefore) {   // ux-spec v1.62 §5.6: the operator ended the sequence at a pause
      const text = `Ladder ended before ${pausedBefore}: no chain check. Start the ladder again to continue.`;
      setL((l) => ({ ...l, phase: 'failed', result, current: null, ramp: null, chainWait: null, error: { text, code: 'chain-pause-ended' } }));
      return { ok: false, reason: text, code: 'chain-pause-ended' };
    }
    const err = ladderAbortText(res, nameOf, { lastLevelDbfs: lr ? lr.levelDbfs : null, lastOut: lr && lr.out !== null && lr.out !== undefined ? lr.out : null, wayOf, capDbfs: audio.adapter.governor?.policy?.capDbfsRms, gateTripped: (audio.lastGateTripAt || 0) >= ladderStartedAt, gateFirst: (audio.lastGateTripAt || 0) >= ladderStartedAt && (audio.lastGateTripAt || 0) <= (audio.lastWatchdogAt || Infinity) });
    setL((l) => ({ ...l, phase: 'failed', result, current: null, ramp: null, joint: l.joint && l.joint.status === 'running' && res.channel === null ? { ...l.joint, status: 'failed' } : l.joint, error: err,
      rows: Object.fromEntries(Object.entries(l.rows).map(([o, r]) => [o, Number(o) === res.channel ? { ...r, status: 'failed' } : r])) }));
    return { ok: false, reason: err.text, code: res.code };
  }

  /** The ladder's confirmed level per output (valid ladder only); see confirmedFromSummary. */
  function confirmedNow() {
    if (!cur || cur.invalidatedBy) return null;
    return confirmedFromSummary(cur.summary);
  }
  function applyConfirmed(outs) {
    const cn = confirmedNow(), s = get().session;
    if (!cn || !s) return null;
    const channels = s.setup.channels.filter((c) => outs.includes(c.out)).map((c) => ({ out: c.out, name: c.name, trimDb: c.trimDb || 0 }));
    const above = channels.some((c) => Number.isFinite(cn.confirmed[c.out]) && s.setup.levelDbfsRms + Math.max(-20, Math.min(0, c.trimDb)) > cn.confirmed[c.out] + 1e-9);
    if (!above) return null;                 // everything already at or below its confirmed level: nothing to set
    const p = confirmedLevelProposal({ levelDbfs: s.setup.levelDbfsRms, channels, confirmed: cn.confirmed, margin: cn.margin });
    if (!p) return null;
    const { notes, block } = confirmedLevelNotes(p, { channels, confirmed: cn.confirmed, margin: cn.margin });
    if (!block) audio.applyLadderLevels(p);
    blockText = block;
    // E-94 / ux-spec v1.105: the joint step turned all speakers down together (mic headroom): say so with the levels
    const head = Number.isFinite(cn.headroomDb) && cn.headroomDb > 0.05 ? [micHeadroomText(cn.headroomDb)]
      : Number.isFinite(cn.jointLowerDb) && cn.jointLowerDb > 0.05 ? [jointLowerText(cn.jointLowerDb)] : [];   // never an unexplained lower level
    return { text: block ? null : ladderLevelsText(p), notes: block ? [] : [...head, ...notes], block };
  }
  let blockText = null, pausedBefore = null;
  /**
   * Architecture §3.1 A, OA-5/OA-6, ux-spec v1.62 §5.6: the ladder's per-program wait in silence. beforeProgram = the
   * operator path (the pause panel; true only after a fresh check + Continue); onWaiting = display, and a GO file that
   * arrives first closes the panel. Shared by the verify ladder (exported via the service).
   */
  function chainHooks(nameOf, onWait = () => {}, onPausedBefore = () => {}, onMicCheck = () => {}) {
    return {
      beforeProgram: (info) => {
        const driver = info.outs.map(nameOf).join(' + ');
        onPausedBefore(driver);
        return audio.chainPause({ driver, out: info.outs.map((o) => o + 1).join(', '), levelDbfs: info.levelDbfs, scope: info.scope || null }).then((ok) => { if (ok === true) onPausedBefore(null); return ok === true; });
      },
      onWaiting: (w) => {
        if (w && w.state === 'mic-check') { onMicCheck(w.micCheck || w); return; }   // GOAL (2): before any sound, display only
        onWait(w.state === 'waiting-chain' ? { outs: w.outs, levelDbfs: w.levelDbfs, driver: w.outs.map(nameOf).join(' + ') } : null);
        if (w.state === 'resumed') { onPausedBefore(null); if (w.by === 'file' && audio.cancelChainPause) audio.cancelChainPause(); }
      },
    };
  }
  if (audio.setCeilingSource) audio.setCeilingSource(() => { const cn = confirmedNow(); return cn ? { confirmed: cn.confirmed, block: blockText } : null; });

  function stop() { if (ctl) ctl.abort(); }

  return { run, stop, plannedInfo, current, invalidate, queueNext, unqueueNext, chainHooks };
}

const KIND_LABEL = { plan: 'Measurement', pink: 'Pink noise', 'live-tf': 'Live TF', 'preview-render': 'Preview' };

/**
 * BUG-047 (AD §35 LD-1/2/4): what the safety display shows = ONLY the adapter's governor-checked 'playing' event
 * (`checked`, src/engine/io/playing-event.js), never UI intent and never inferred from progress callbacks. `playing` (the UI
 * registration) only supplies the label and the duration. Level = max over the outputs; the list goes in the tooltip.
 * Between ladder steps (or before the first chunk) nothing is checked → levelDbfs null ("—").
 * → { label, levelDbfs, perOut: [{ out, name, levelDbfs }], outs, names, roles, stepText, hpHz, checked } | null
 */
/**
 * E-70: where the strictRamp preamble stands NOW, from the governor-checked program's `ramp` (playing event) and the
 * adapter's frame clock: { ramping, levelDbfs, leftS, toDbfs } | null (no ramp, or already at the target).
 */
export function rampNow(checked, nowFrame, fs = 48000) {
  const r = checked && checked.playing ? checked.ramp : null;
  if (!r || !Number.isFinite(r.rampEndFrame) || !Number.isFinite(nowFrame) || !(fs > 0)) return null;
  if (nowFrame >= r.rampEndFrame) return null;
  const rampStart = r.rampEndFrame - (r.rampS || 0) * fs;
  const t = Math.max(0, (nowFrame - rampStart) / fs);
  const lv = Math.min(r.toDbfs, r.fromDbfs + (r.rateDbPerS || 0) * t);
  return { ramping: true, levelDbfs: nowFrame < rampStart ? r.fromDbfs : lv, leftS: Math.max(0, (r.rampEndFrame - nowFrame) / fs), toDbfs: r.toDbfs };
}

export function bandNow(playing, checked, channels = [], nowFrame = null, fs = 48000) {
  const live = !!(checked && checked.playing);
  if (!playing && !live) return null;
  const ch = (o) => channels.find((c) => c.out === o);
  const nameOf = (o) => (ch(o) && ch(o).name) || `out ${o + 1}`;
  const roleOf = (o) => (ch(o) && ch(o).role) || String(o + 1);
  const label0 = playing ? playing.label : (KIND_LABEL[checked.kind] || 'Output');
  if (!live) return { label: label0, levelDbfs: null, perOut: [], outs: [], names: [], roles: [], stepText: null, hpHz: null, checked: false, ramp: null };
  const outs = [...checked.outs];
  let perOut = outs.map((o) => ({ out: o, name: nameOf(o), levelDbfs: checked.levelDbfsRms[o] }));
  let lv = perOut.map((x) => x.levelDbfs).filter(Number.isFinite);
  const st = checked.ladderStep || null;
  // AD HD-1 (HOLD-1): once the ladder holds a lowered level (from its frame on), every output plays lower by the same gain
  const h = checked.held && Number.isFinite(checked.held.levelDbfs) && (nowFrame === null || !Number.isFinite(checked.held.atFrame) || nowFrame >= checked.held.atFrame) ? checked.held : null;
  if (h && lv.length) {
    const shift = Math.min(0, h.levelDbfs - Math.max(...lv));
    perOut = perOut.map((x) => ({ ...x, levelDbfs: Number.isFinite(x.levelDbfs) ? x.levelDbfs + shift : x.levelDbfs }));
    lv = perOut.map((x) => x.levelDbfs).filter(Number.isFinite);
  }
  const ramp0 = rampNow(checked, nowFrame, fs);   // E-70: during the preamble the band shows the level playing now
  const ramp = h ? null : ramp0;                   // a hold ends the ramp display
  return {
    ramp,
    label: st ? `${st.verify ? 'Verify ladder' : 'Level ladder'} ${nameOf(st.out)}` : label0,
    levelDbfs: ramp ? ramp.levelDbfs : lv.length ? Math.max(...lv) : null, held: !!h, perOut, outs, names: outs.map(nameOf), roles: outs.map(roleOf),
    stepText: st ? (st.probe ? 'tweeter probe' : `step ${st.index}`) : null, hpHz: st && Number.isFinite(st.hpHz) ? st.hpHz : null, checked: true,
  };
}

/** Tooltip line: every output's checked level ("Main L −50.0 · Sub −50.0 dBFS RMS"). */
export function bandOutsText(b, fmt = (x) => String(x)) {
  return b && b.perOut.length ? `${b.perOut.map((x) => `${x.name} ${fmt(x.levelDbfs)}`).join(' · ')} dBFS RMS` : 'nothing playing right now';
}

/** The band label without the channel name the chip next to it already shows ("Level ladder Main L" + [Main L] → "Level ladder"). */
export function bandLabel(b) {
  const n = b.names && b.names.length === 1 ? String(b.names[0]) : null;
  return n && b.label.endsWith(` ${n}`) ? b.label.slice(0, -n.length - 1) : b.label;
}

/** E-70c non-stopping ladder warnings (r.warnings), ux-spec v1.47 §5.6; `driver` fills silent-at-start. */
/** "Main L", "Main L and Sub", "Main L, Main R and Sub" (ux-spec v1.54). */
export function joinNames(names = []) {
  const n = (names || []).filter(Boolean);
  return n.length <= 1 ? (n[0] || '') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
}
export function ladderWarningText(code, drivers = [], micCheck = null) {
  const list = Array.isArray(drivers) ? drivers.filter(Boolean) : [drivers].filter(Boolean);
  const who = list.length ? joinNames(list) : 'A speaker', plural = list.length > 1;
  if (code === 'noisy-room') return "! The room isn't quiet (music or talking?). einmessen now checks the rise more strictly and may stop. Pause the noise for a clean result.";
  if (code === 'mic-implausibly-quiet' || code === 'mic-reads-low') return micCheckText(micCheck) || micPlausibilityText({ lowByDb: 15, micName: micCheck?.micLabel || null }).replace(/^! The mic seems to read about 15 dB too low:/, '! The mic seems to read too low:');   // no numbers from the engine: the v1.101 text without {d}
  if (code === 'silent-at-start') return `ⓘ ${who} ${plural ? "aren't" : "isn't"} audible yet at the start level (−50 dBFS). That's normal for quiet setups; the ramp goes on and checks again at −40.`;
  return String(code);
}

/**
 * ux-spec v1.145 §5.6: the per-driver notes the engine reports as warnings/infos with a driver's numbers (they used to show
 * as raw codes): 'low-margin' (by its margin: info +20…+30, warning +10…+20, warning below +10 incl. negative) and
 * 'late-presence'. outs = warningOuts/infoOuts[code]; channels = result.channels; → [{ code, out, sev, text }].
 */
export function ladderDriverNotes(code, outs = [], channels = {}, nameOf = (o) => `output ${o + 1}`) {
  const lines = [];
  for (const out of outs || []) {
    if (out === null || out === undefined) continue;
    const cr = channels?.[out] || {}, driver = nameOf(out);
    if (code === 'low-margin') {
      const lm = cr.lowMargin || {}, m = Number.isFinite(lm.marginDb) ? lm.marginDb : cr.marginDb;
      if (!Number.isFinite(m)) continue;
      const B = Number.isFinite(lm.blocks) ? lm.blocks : 'more', v = Math.round(m);
      if (v >= 20) lines.push({ code, out, sev: 'info', text: `ⓘ ${driver} reaches ${v} dB above the room noise${Number.isFinite(cr.confirmedDbfs) ? ` at ${r1(cr.confirmedDbfs)} dBFS` : ''} (the room is loud compared with this speaker). The measurement works; use ${B} blocks for full accuracy.` });
      else if (v >= 10) lines.push({ code, out, sev: 'warning', text: `! ${driver} reaches only ${v} dB above the room noise. The measurement still works but will be noisier, especially in the bass: use ${B} blocks (a longer measurement) for full accuracy. A closer mic or more amplifier gain would also raise the margin.` });
      else lines.push({ code, out, sev: 'warning', text: `! ${driver}'s test signal is clearly detected, but ${v >= 0 ? `only ${v} dB above` : `${-v} dB below`} the room noise in its band. The measurement will be noisy: use ${B} blocks.` });
    } else if (code === 'late-presence' || code === 'silent-at-start') {
      lines.push({ code, out, sev: 'info', text: Number.isFinite(cr.presenceAtDb)
        ? `ⓘ The test signal only became detectable at ${r1(cr.presenceAtDb)} dBFS, because the room is louder than ${driver} at low levels. That's normal; the check continued safely.`
        : `ⓘ The test signal isn't detectable yet, because the room is louder than ${driver} at low levels. That's normal; the check continues safely.` });
    }
  }
  return lines;
}
export const DRIVER_NOTE_CODES = Object.freeze(['low-margin', 'late-presence']);

/**
 * The ladder's confirmed level per output from its summary (or null). E-94 (team-lead, AD placement): when several outputs
 * played together in the joint step and it stopped early (mic headroom), the SET's levels are lower than each output's
 * own confirmed level, and the governor holds a measurement (which plays them together) to the set's levels. So the run
 * levels follow the lower of the two: an output's confirmed level = min(its own, every joint set's level for it). The
 * margin above the room shrinks by the same amount. headroomDb / jointLowerDb = how far the joint step turned them down
 * because of the mic's headroom / for any other reason (display: each gets its note).
 */
export function confirmedFromSummary(summary) {
  if (!summary || !summary.channels) return null;
  const conf = {}, margin = {};
  let headroomDb = null, jointLowerDb = null;
  for (const [o, c] of Object.entries(summary.channels)) {
    if (c && Number.isFinite(c.confirmedDbfs)) conf[o] = c.confirmedDbfs;
    if (c && Number.isFinite(c.marginDb)) margin[o] = c.marginDb;
  }
  for (const st of summary.sets || []) {
    if (!st || !Array.isArray(st.outs) || st.outs.length < 2 || !st.levels) continue;
    for (const o of st.outs) {
      const l = st.levels[o];
      if (!Number.isFinite(l) || !Number.isFinite(conf[o]) || l >= conf[o] - 1e-9) continue;
      const d = conf[o] - l;
      if (Number.isFinite(margin[o])) margin[o] -= d;
      if (st.limitedBy && st.limitedBy.code === 'mic-headroom') headroomDb = Math.max(headroomDb ?? 0, d);
      else jointLowerDb = Math.max(jointLowerDb ?? 0, d);
      conf[o] = l;
    }
  }
  return Object.keys(conf).length ? { confirmed: conf, margin, headroomDb, jointLowerDb } : null;
}

/** AD condition: the watchdog trips that mean the mic heard too much (a safety message must never point away from them). */
export const LOUD_WATCHDOG_REASONS = Object.freeze(['mic-peak', 'mic-rms-abs', 'mic-rms-expected']);
const SILENT_WATCHDOG_REASONS = ['mic-lost', 'mic-silent'];
/**
 * AD: a watchdog stop is explained by an earlier gate trip only when the watchdog saw the sound GONE (mic-silent/-lost:
 * the gate had muted it), or, for any other non-loud reason, when the gate trip came first. A loud trip never is.
 */
export function gateCaused(fail, gateFirst = false) {
  const m = String((fail && (fail.reason || fail.message)) || '');
  if (LOUD_WATCHDOG_REASONS.some((r) => m.includes(r))) return false;
  if (SILENT_WATCHDOG_REASONS.some((r) => m.includes(r))) return true;
  return !!gateFirst;
}
/** AD (gate red), ux-spec v1.178: the ladder stop when the output gate muted because einmessen's page stopped answering (it wins over the watchdog trip that follows). */
export const gateTrippedText = (driver, atLevel = '') => `✕ Stopped on ${driver}${atLevel}: einmessen's page stopped answering for a moment, so the output's safety gate muted the sound to be safe. This usually means the computer was too busy: close other heavy programs or tabs, then repeat the level ladder. If it happens again, keep the session file and report it to ${REPORT_TARGET}.`;

/**
 * BUG-122: the short chip for a ladder verdict or stop code; never the raw code. The verdict chips, then the measurement
 * chips (e.g. capture-gap → "audio dropout"), else "stopped". The full text stays in the error line / tooltip.
 */
export function ladderStopShort(code) {
  if (!code) return 'stopped';
  return (Object.hasOwn(LADDER_VERDICT_SHORT, code) ? LADDER_VERDICT_SHORT[code] : null) ?? measurementCodeShortOrNull(code) ?? 'stopped';
}

/** Per-driver result chip per verdict (ux-spec v1.47 §5.6). */
export const LADDER_VERDICT_SHORT = {
  'programme-input-lost': 'input lost',   // ux-spec v1.181 (the aborted sources keep 'stopped')
  'chain-too-quiet': 'too quiet', 'ladder-no-signal': 'no sound', 'sudden-onset': 'came on abruptly', 'unexpected-speaker': 'wrong speaker?',
  'noisy-room': 'room too noisy', 'chain-gain-changed': 'louder than reference', 'ladder-nonlinear': 'not in step', 'ladder-peak': 'peak too high',
  'ladder-loud': 'louder than expected', 'watchdog-tripped': 'stopped by watchdog',
};

/** "✓ confirmed · 18 dB above room noise" / "✕ too quiet" from r.channels[out] ({ verdict, marginDb, confirmed }); else null. */
export function ladderVerdictText(v) {
  if (!v || !v.verdict) return null;
  // ux-spec v1.145: a negative margin is normal (detected by correlation below the room noise)
  const mTxt = !Number.isFinite(v.marginDb) ? '' : Math.round(v.marginDb) >= 0 ? ` · ${r0(v.marginDb)} dB above room noise` : ` · detected ${r0(-v.marginDb)} dB below room noise`;
  if (v.verdict === 'ok' && v.confirmed) return { ok: true, text: `✓ confirmed${Number.isFinite(v.confirmedDbfs) ? ` at ${r0(v.confirmedDbfs)} dBFS` : ''}${mTxt}` };
  return { ok: false, text: `✕ ${ladderStopShort(v.verdict)}` };
}

/** referenceInvalidated entry → info line (EC-3, ux-spec v1.47 §5.6; blocks nothing). */
export function referenceResetText(e, nameOf = (o) => `output ${o + 1}`) {
  const why = e.by === 'chain-too-quiet' ? 'because the chain was too quiet' : 'because you changed the amplifier gain';
  return `ⓘ ${nameOf(e.out)}: the comparison with the previous session was reset (${why}). A level different from last time is now shown as information only.`;
}

/**
 * ux-spec v1.52 §5.6: refusal at a measurement start (E-90 'level-above-confirmed'), not a ladder stop. No "repeat the
 * ladder higher": the ladder only goes as high as needed.
 */
export function levelAboveConfirmedText({ levelDbfs, driver, confirmedDbfs, marginDb }) {
  return `✕ Not started: ${r0(levelDbfs)} dBFS is above what the level ladder confirmed for ${driver} (${r0(confirmedDbfs)} dBFS), which already gives ${r0(marginDb)} dB above the room noise. Lower the level to ${r0(confirmedDbfs)} dBFS. If a region of the result is still noisy (often the deep bass), use more blocks instead of more level.`;
}

/**
 * AE (QE Q1, step (c)): after a ladder that stopped below the planned level, set each channel's confirmed level via trims.
 * common = min(max confirmed, min confirmed + 20) (trims are limited to 20 dB); trim_c = min(confirmed_c, the user's
 * current effective level) − common (≤ 0: a lower level the user set stays). All rounding floors to 0.1 dB (never louder). A channel that plays below its confirmed
 * level because of the 20 dB limit is listed in `below` ({ name, db }); if that costs a channel its last 10 dB of margin
 * above the room noise (margin_c − db < 10), `blocked` lists the speakers and nothing may start.
 * channels: [{ out, name, trimDb }], confirmed: { [out]: dBFS }, margin: { [out]: dB } (optional).
 * → null (nothing confirmed) or { levelDbfs, trims, lines, changed, below, blocked, kept }.
 */
export function confirmedLevelProposal({ levelDbfs, channels, confirmed, margin = {} }) {
  const rows = (channels || []).filter((c) => Number.isFinite(confirmed?.[c.out]));
  if (!rows.length) return null;
  // worker-engine: confirmed levels are arbitrary decimals (E-90 early stop) and the engine refuses anything above them
  // (1e-9 tolerance), so every rounding goes toward QUIETER: floor to 0.1 dB (as audio.setTrim, AD RT-6)
  const down = (v) => Math.floor(v * 10 + 1e-9) / 10;
  const hi = Math.max(...rows.map((c) => confirmed[c.out])), lo = Math.min(...rows.map((c) => confirmed[c.out]));
  const common = down(Math.min(hi, lo + 20));
  const trims = {}, below = [], kept = [], lines = [];
  for (const c of rows) {
    const eff = levelDbfs + Math.max(-20, Math.min(0, c.trimDb || 0));
    const want = Math.min(confirmed[c.out], eff);
    if (eff < confirmed[c.out] - 1e-9) kept.push(c.name);
    trims[c.out] = Math.max(-20, Math.min(0, down(want - common)));
    const plays = common + trims[c.out];
    const db = confirmed[c.out] - plays;
    if (want === confirmed[c.out] && db > 0.25) below.push({ name: c.name, out: c.out, db: Math.round(db * 10) / 10 });   // > rounding (≤ 0.2 dB)
    lines.push({ out: c.out, name: c.name, levelDbfs: Math.round(plays * 10) / 10 });
  }
  const blocked = below.filter((b) => Number.isFinite(margin[b.out]) && margin[b.out] - b.db < 10).map((b) => b.name);
  const changed = Math.abs(common - levelDbfs) > 1e-9 || rows.some((c) => Math.abs(trims[c.out] - (c.trimDb || 0)) > 1e-9);
  return { levelDbfs: common, trims, changed, below, blocked, kept, lines };
}

/** ux-spec v1.65 §5.6 texts for confirmedLevelProposal (p) with confirmed { out: dBFS } and margin { out: dB } (optional). */
export function confirmedLevelNotes(p, { channels = [], confirmed = {}, margin = {} } = {}) {
  if (!p) return { notes: [], block: null };
  const nm = (o) => (channels.find((c) => c.out === o) || {}).name || `output ${Number(o) + 1}`;
  const outs = Object.keys(p.trims).map(Number);
  const quietOut = outs.reduce((a, b) => (confirmed[b] < confirmed[a] ? b : a), outs[0]);
  const notes = p.below.map((b) => {
    const m = Number.isFinite(margin[b.out]) ? margin[b.out] - b.db : null;
    return `${b.name} plays ${r1(b.db)} dB below its confirmed level, because the trims only reach 20 dB and ${nm(quietOut)} needs all of it.${m !== null ? ` It's still ${r0(m)} dB above the room noise.` : ''}`;
  });
  const block = p.blocked.length
    ? `✕ The speakers differ by more than 20 dB at the mic (${outs.map((o) => `${nm(o)} ${r1(confirmed[o])}`).join(', ')} dBFS), so ${joinNames(p.blocked)} would be less than 10 dB above the room noise. Check the levels and gains in the chain, then repeat the level ladder.`
    : null;
  return { notes, block };
}

/** ux-spec v1.64 §5.6: the line shown after the ladder set the levels (top of the result list, level control value line). */
export function ladderLevelsText(p) {
  if (!p) return null;
  const list = p.lines.map((l) => `${l.name} ${r1(l.levelDbfs)}`).join(', ');
  const kept = p.kept && p.kept.length ? ` Your lower level for ${joinNames(p.kept)} is kept.` : '';
  return `✓ Measurement levels set from the level ladder: ${list} dBFS (each about 30 dB above the room noise). Lower is fine; higher is refused. For a cleaner result use more blocks.${kept}`;
}
/** ux-spec v1.64 §5.6 (3): the reason when a raise stops at a channel's confirmed level. */
export function confirmedCeilingText(driver, confirmedDbfs) {
  return `${driver} is confirmed up to ${r1(confirmedDbfs)} dBFS by the level ladder. Higher isn't needed (it's already about 30 dB above the room noise); for a cleaner result use more blocks.`;
}

/**
 * The ladder handle for one output, or null (E-14b): only while the ladder is valid for this page's adapter session and
 * what it played on the output still holds. E-90 v1.56 / option (a): any trim is fine while the level stays ≤ the
 * confirmed level (the engine enforces it; the UI ceiling stops raises), so only the stimulus HP and the kind must match.
 */
export function ladderHandleFor(cur, out, ch, raw) {
  if (!cur || cur.invalidatedBy || (raw && raw.sessionToken !== cur.token) || !cur.summary?.channels?.[out]) return null;
  const was = cur.summary.channels[out];
  if (!ch || (ch.stimulusHpHz ?? null) !== (was.stimulusHpHz ?? null) || (was.kind && ch.kind !== was.kind)) return null;
  return cur.handle;
}

/** ux-spec v1.84 §5.6: a ladder top lowered by the driver's power limit (channels[out].limitedBy), or null. */
export function ladderLimitedText(ch, driver) {
  const lb = ch && ch.limitedBy;
  if (!lb || lb.code !== 'driver-limit-estimate' || !Number.isFinite(lb.limitDbfs)) return null;
  const l = (Math.floor(lb.limitDbfs * 10 + 1e-9) / 10).toFixed(1).replace('-', '−');   // a limit is shown rounded down
  return `ⓘ ${driver} went only up to ${l} dBFS: its power limit (a quarter of its rated power, from your power data and this output's chain gain).`;
}

/**
 * ux-spec v1.101 §5.6 (GOAL item 1, D-063, AE E-93): why a confirmed driver's ladder stopped rising. ✓ = confirmed (the
 * engine's verdict), not a margin rule; the low-margin note for m < 30 stays separate.
 * { kind: 'target-spl' | 'margin' | 'electrical', levelDbfs, marginDb, splDb? }
 */
export function ladderTargetText({ kind, levelDbfs, marginDb, splDb = null } = {}) {
  if (!Number.isFinite(levelDbfs) || !Number.isFinite(marginDb)) return null;
  const L = (Math.round(levelDbfs * 10) / 10).toFixed(1).replace("-", "−"), m = Math.round(marginDb);   // same rounding as the verdict chip next to it
  void m;   // ux-spec v1.145: every outcome line uses the margin phrase (m < 0: detected below the room noise)
  const mp = marginPhrase(marginDb);
  if (kind === 'target-spl' && Number.isFinite(splDb)) return `✓ Reached its target loudness at ${L} dBFS (≈ ${Math.round(splDb)} dB SPL, ${mp}).`;
  if (kind === 'margin' || kind === 'target-spl') return `✓ Loud enough above the room at ${L} dBFS (${mp}).`;
  if (kind === 'electrical') return `✓ Stopped at the safe electrical limit (${L} dBFS): ${mp}.`;
  if (kind === 'highest') return `✓ Stopped at your highest level (${L} dBFS): ${mp}.`;   // ux-spec v1.113
  return null;
}

/**
 * GOAL (2), worker-engine shape (result.micCheck / onWaiting 'mic-check') → the plausibility warning (ux-spec v1.101), or
 * null. d = how many dB the mic reads too low (lowByDb); dB(A) only when the source is the cal.
 */
export function micCheckText(mc, micName = null) {
  if (!mc) return null;
  const d = Number.isFinite(mc.lowByDb) ? mc.lowByDb : Number.isFinite(mc.dDb) ? mc.dDb : null;
  const roomDbA = Number.isFinite(mc.roomDbA) ? mc.roomDbA : mc.source === 'cal' && Number.isFinite(mc.roomSplDb) ? mc.roomSplDb : null;   // worker-engine: roomDbA
  if (d === null && roomDbA === null) return null;
  return micPlausibilityText({ lowByDb: d, roomDbA, micName: micName || mc.micLabel || null, tightenDb: Number.isFinite(mc.tightenDb) ? mc.tightenDb : null });
}

/**
 * GOAL (1), D-063 (AD LS-2/LS-4): why a driver's ladder stopped rising — an ADDITIONAL line next to any other stop or
 * limit text, never instead of one; only for a confirmed driver (ux-spec v1.101: ✓ = confirmed). limitedBy 'target-spl'
 * | 'margin' → its target; no limit and the top at the electrical cap → the safe electrical limit. null otherwise.
 */
export function ladderStopText(ch, { capDbfs = null, plannedDbfs = null } = {}) {
  if (!ch || !Number.isFinite(ch.confirmedDbfs) || !(ch.verdict === 'ok' && ch.confirmed)) return null;
  const lb = ch.limitedBy, margin = Number.isFinite(ch.marginDb) ? ch.marginDb : lb?.marginDb;   // the verdict's margin first: the chip next to it shows the same number
  if (lb && (lb.code === 'target-spl' || lb.code === 'margin')) return ladderTargetText({ kind: lb.code, levelDbfs: ch.confirmedDbfs, marginDb: margin, splDb: Number.isFinite(lb.splDb) ? lb.splDb : null });
  if (!lb && Number.isFinite(capDbfs) && ch.confirmedDbfs >= capDbfs - 0.05) return ladderTargetText({ kind: 'electrical', levelDbfs: ch.confirmedDbfs, marginDb: margin });
  if (!lb && Number.isFinite(plannedDbfs) && ch.confirmedDbfs >= plannedDbfs - 0.05) return ladderTargetText({ kind: 'highest', levelDbfs: ch.confirmedDbfs, marginDb: margin });   // the user's "Highest digital level" bound
  return null;
}

/** the engine flags the check (worker-engine: warning code 'mic-implausibly-quiet'); a plain reading is never a warning. */
export function micCheckFlagged(mc) {
  return !!mc && (mc.plausible === false || mc.implausible === true || mc.code === 'mic-implausibly-quiet' || mc.warning === 'mic-implausibly-quiet' || mc.severity === 'warning' || (Array.isArray(mc.warnings) && (mc.warnings.includes('mic-implausibly-quiet') || mc.warnings.includes('mic-reads-low'))));
}

/** The mic cal of the open session (the one the dock and Analyze use), or null. */
export function sessionMicCal(st) {
  const c = st && st.micCal, id = st && st.session && st.session.setup && st.session.setup.micCalId;
  return c && id && c.id === id ? c : null;
}

/** Where the level ladder runs: the position selected in Measure, else the main listening position. */
export function ladderPositionId(st) {
  const ps = (st && st.session && st.session.positions) || [];
  const sel = st && st.measure && st.measure.activePositionId;
  return (sel && ps.some((p) => p.id === sel) ? sel : (ps.find((p) => p.isMlp) || {}).id) ?? null;
}

/** BUG-088 (ux-spec v1.123 §5.6): the speakers the level ladder runs on: setup.ladderOuts (kept in the session), default all. */
export const LADDER_NONE_CHOSEN = 'Choose at least one speaker for the level ladder.';
export const LADDER_FOR_TIP = "Each speaker is checked on its own; with two or more, they're also checked together at the end.";
export function ladderOuts(setup) {
  const all = ((setup && setup.channels) || []).map((c) => c.out);
  return Array.isArray(setup && setup.ladderOuts) ? all.filter((o) => setup.ladderOuts.includes(o)) : all;
}

/**
 * BUG-088 follow-up (ux-spec v1.126 §5.6): a new ladder replaces the earlier one entirely. When the chosen speakers drop some
 * the current valid ladder covered, say so before the run. cur = the ladder service's current() handle; null = nothing to say.
 */
export function ladderReplacesText(cur, chosenOuts, nameOf = (o) => `output ${o + 1}`) {
  const had = cur && cur.handle && !cur.invalidatedBy && cur.summary && cur.summary.channels ? Object.keys(cur.summary.channels).map(Number) : [];
  const dropped = had.filter((o) => !chosenOuts.includes(o)).sort((a, b) => a - b).map(nameOf);
  if (!dropped.length) return null;
  const list = dropped.length === 1 ? dropped[0] : `${dropped.slice(0, -1).join(', ')} and ${dropped[dropped.length - 1]}`;
  return `! This replaces the earlier level ladder: ${list} won't have a valid level check afterwards. Add them to this run, or run them again later.`;
}
