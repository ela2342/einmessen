// Audio controller: the UI side of output control (ux-spec §5, architecture §3.1, Tier A consulted with UX/AE/QE).
// The engine's governor is the real guard (it rejects, never clamps); this layer adds: STOP/Esc/Space, labelled fixed-
// duration starts, one output at a time, the level rules, backstop timers, hidden-tab/pagehide stop, device-change disarm.
//
// stopAll() is synchronous and calls the adapter BEFORE any state update or await (QE).

import { REPORT_LINE, REPORT_TARGET } from '../report.js';   // ux-spec §3.10 (10)
import { setIn } from '../state/store.js';
import { nextLevel, levelOnLoad, effective, LEVEL_DEFAULT } from './level.js';
import { createMockAdapter } from './mock-adapter.js';
import { createEngineBridge } from './engine-bridge.js';
import { watchdogText, confirmedCeilingText } from './ladder.js';
import { outputGuard, topologyFromChannels, driverLimitText } from '../state/topology.js';
import { hpRule, setupPatchFor } from './routing.js';
import { validateTopology, topologyDescribed, BLACK_BOX_CAP_DBFS } from '../../contracts/session.js';

export const DURATION = { levelCheck: 30, identify: 1 };
export const PRE_LADDER_MAX_DBFS = -50;   // engine ladder.js (AE v1.18)
const BACKSTOP_EXTRA_S = 2;
const STOPPED_SHOW_MS = 2000;

/** Audio off (architecture §3.1 AD ruling: no ?audio= parameter → no adapter at all). Refuses everything, no device access. */
export function createOffAdapter() {
  const refuse = () => { throw Object.assign(new Error('Audio is off.'), { code: 'audio-off' }); };
  return { kind: 'off', governor: { policy: { kind: 'strict', capDbfsRms: -35, channels: [], signalTypes: [] }, armed: false, arm: refuse, disarm() {}, check: () => Object.assign(new Error('Audio is off.'), { code: 'audio-off' }) },
    listDevices: async () => ({ inputs: [], outputs: [] }), open: async () => refuse(), close: async () => {}, play: refuse, meter: () => () => {}, stopAll() {}, on: () => () => {} };
}

/**
 * Use the engine's adapter + governor (src/engine/index.js). If the engine fails to load for ?audio=sim/live, NEVER fall
 * back silently to the UI mock (it would pretend to measure): an 'engine-error' off adapter with the reason. The UI mock
 * only with an explicit ?audio=mock (UI development).
 * `importEngine` is injectable for tests.
 */
export async function resolveAdapter(kind, opts = {}, importEngine = () => import('../../engine/index.js')) {
  if (kind === 'mock') return { adapter: createMockAdapter(), source: 'mock' };
  if (kind !== 'sim' && kind !== 'webaudio') return { adapter: createOffAdapter(), source: 'off' };
  let eng = null, error = null;
  try { eng = await importEngine(); } catch (e) { error = (e && e.message) || String(e); }
  if (eng && typeof eng.createAdapter === 'function' && typeof eng.SafetyGovernor === 'function' && typeof eng.pinkProgram === 'function') {
    try { return { adapter: await createEngineBridge(eng, kind, opts), source: 'engine' }; }
    catch (e) { error = (e && e.message) || String(e); }
  }
  return { adapter: createOffAdapter(), source: 'engine-error', error: error || 'the engine module is incomplete' };
}

export function deviceKey(outputId, inputId) { return `${outputId}|${inputId}`; }

/** The topology the governor gets: the session's, or the legacy channel map's equivalent (AD TG-1: always one). */
export function effectiveTopology(session) {
  const u = session && session.setup;
  if (!u) return null;
  if (u.topology) return u.topology;
  return u.channels && u.channels.length ? topologyFromChannels(u.channels, u.timingRefOut) : null;
}

const ARM_TEXT = {
  'tweeter-unconfirmed': 'A tweeter has no confirmed protection limit: confirm it in Speakers & routing first.',
  'protection-unconfirmed': "A driver's protection high-pass is entered but not confirmed: confirm it in Speakers & routing first.",
  'unprotected-hf-driver': 'A mid or high way has no lower edge or protection filter: set one in Speakers & routing first.',
  'topology-invalid': 'Speakers & routing has errors: fix them first.',
  'topology-required': 'Set up Speakers & routing first.',
};
/** ux-spec v1.61 §5.6 (D-056 step (b)): chain attestation and output-gate texts. */
export const CHAIN_CHECK_WHY = 'Above −35 dBFS, each start needs a fresh chain check: look at your amplifiers and faders, then click “I have just checked the amplifier chain”.';
export const CHAIN_CHECK_VALID_MS = 60000;
export const NO_OUTPUTS_WHY = 'Choose at least one speaker for this run.';   // ux-spec v1.127
const mmss = (x) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;
/** ux-spec v1.105 §1.5 (US-020): the engine's sequence attestation as the operator sees it. */
export const sequenceText = (q) => `✓ Chain approved by you · valid for this sequence · ${mmss(Math.max(0, Math.ceil(q.remainingS)))} left`;
/** Live bug 2026-12-24 (QE): after a watchdog trip the governor is disarmed; the start buttons say why, not just "safety check". */
export const WATCHDOG_REARM_WHY = 'Run the safety check again (output was disabled by the acoustic watchdog).';
/** ux-spec v1.88 §5.6 (AD §57 NG-2/NG-3; QE-checked against chain_snapshot.py): reason lines appended to the chain-check texts (nogo.codes, else reasons). A NO-GO
 * file carries only {source, verdict, reasons, takenAt} (NG-2): the texts never name the program or what differed. */
const CHAIN_REASON_TEXT = {
  'chain-routing-not-diagonal': "Reason: the test rig's chain check found that the approved reference setting of your playback software doesn't send each einmessen output to exactly one hardware output (one reaches two, or two reach one; headphone outputs count too). einmessen limits each speaker's power from one gain per output, so it can't tell how much power each speaker gets. The rig's owner has to change the routing to one to one and record and approve a new reference; until then nothing starts above −35 dBFS.",
  'chain-routing-unknown': "Reason: einmessen can't work out exactly how loud the approved reference setting of your playback software plays its outputs: an effect or automation is active on einmessen's path, or the routing is unusual. The rig's owner has to bypass it (or approve a limit for that effect) and record and approve a new reference; until then nothing starts above −35 dBFS.",
  'chain-differs-from-reference': "Reason: your playback software isn't set as in the approved reference: a fader, an effect, the routing, a track's record or monitoring setting, or the audio device differs. Put it back as in the reference (or undo your last change there), then start again. On the test rig, the chain check's terminal output lists what differs.",
  'chain-unreadable': "Reason: the chain check couldn't read your playback software (not running, not answering, or the check itself failed). Start it with the project open, then start again.",
  'chain-not-stopped': "Reason: your playback software is playing, paused or recording. Stop its transport, then start again (einmessen plays through input monitoring, which works with the transport stopped).",
  'no-reference': "Reason: there's no approved reference setting of your playback software to compare with, so the check can't confirm the chain is safe. The rig's owner has to record and approve one first.",
  'reference-not-approved': "Reason: the reference setting of your playback software exists but isn't approved by the rig's owner, or has changed since it was approved. Above −35 dBFS nothing starts until a reference is approved.",
  'watch-stopped': "Reason: the test rig's background chain check (the watcher) was stopped, so the chain can't be confirmed while playing. Whoever runs the test rig restarts it there (chain_snapshot.py --watch 12), then start again.",
  'chain-nogo-unknown': `Reason: the chain check said no without a reason einmessen knows. Treat the chain as unsafe: check it, and if it repeats, keep the session file and report it to ${REPORT_TARGET}.`,
};
const pad2 = (n) => String(n).padStart(2, '0');
/** NG-4 (ux-spec v1.87 §5.6): the age of the NO-GO check, after the reasons; a missing time is treated as old. */
export function chainCheckAgeText(nogo) {
  const t = Date.parse(nogo?.takenAt);
  if (!Number.isFinite(t)) return '(time of the check unknown: treat it as old)';
  const d = new Date(t), age = Number.isFinite(nogo.ageS) ? nogo.ageS : (Date.now() - t) / 1000;
  return `(chain check at ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}, ${Math.max(0, Math.round(age))} s ago)`;
}
function chainReasons(e) {
  const nogo = (e && (e.details?.nogo || e.nogo)) || null;
  const codes = (nogo && Array.isArray(nogo.codes) && nogo.codes.length ? nogo.codes : (e && (e.details?.reasons || e.reasons))) || [];
  // in a NO-GO an unknown code is still a NO-GO: shown as chain-nogo-unknown (once), never dropped silently
  const keys = [...new Set(codes.map((c) => (Object.hasOwn(CHAIN_REASON_TEXT, c) ? c : nogo ? 'chain-nogo-unknown' : null)).filter(Boolean))];
  const lines = keys.map((k) => CHAIN_REASON_TEXT[k]);
  return lines.length && nogo ? [...lines, chainCheckAgeText(nogo)] : lines;
}
export function safetyCodeText(code, e = {}, nameOf = null) {
  if (code === 'chain-attestation-required' || code === 'chain-attestation-lost') {
    const base = safetyCodeBase(code, e, nameOf), extra = chainReasons(e);
    return extra.length ? `${base} ${extra.join(' ')}` : base;
  }
  return safetyCodeBase(code, e, nameOf);
}
function safetyCodeBase(code, e = {}, nameOf = null) {
  // D-065 / BB-1 (ux-spec v1.127 §9.0)
  if (code === 'black-box-cap') {
    const d = e.details || e, drv = nameOf && Number.isFinite(d.out) ? nameOf(d.out) : 'this output';
    const req = Number.isFinite(d.requested) ? `${(Math.round(d.requested * 10) / 10).toFixed(1).replace('-', '−')} dBFS` : 'more';
    return `✕ Not started: ${drv} has no speaker description yet, so einmessen plays it at most −35 dBFS (you asked for ${req}). Lower the level to −35 dBFS or below, or describe your speakers in Setup → Speakers & routing. Nothing was played.`;
  }
  if (code === 'no-outputs-selected') return '✕ Not started: no speaker is selected for this run. Choose at least one, then start again. Nothing was played.';
  if (code === 'driver-limit-below-floor' || code === 'level-above-driver-limit' || code === 'driver-limit-unknown-gain') {   // SAFE-2 (BUG-069, ux-spec §5.6)
    const out = e.details?.out ?? e.out;
    const driver = Number.isInteger(out) ? (nameOf ? nameOf(out) : `output ${out + 1}`) : 'this driver';
    return driverLimitText(code, { driver, limitDbfs: Number.isFinite(e.details?.limitDbfs) ? e.details.limitDbfs : null, levelDbfs: Number.isFinite(e.details?.levelDbfs) ? e.details.levelDbfs : null });
  }
  if (code === 'chain-attestation-required') return '✕ Not started: above −35 dBFS each start needs a fresh chain check (within the last 60 s). Look at your amplifiers and faders, click “I have just checked the amplifier chain”, then start again. Nothing was played.';
  if (code === 'chain-attestation-invalid') return '✕ Not started: the chain check couldn\'t be used (internal error). Nothing was played. Check the chain again and retry; if it repeats, keep the session file and report it. ' + REPORT_LINE;
  if (code === 'chain-attestation-lost') return '✕ Stopped: the test rig\'s automatic chain check no longer reports the chain as safe (it changed, or the check is too old). Output faded out; this run was discarded. Check the chain, then start again.';
  if (code === 'output-peak-tripped') {
    const nums = Number.isFinite(e.peakDbfs) && Number.isFinite(e.allowedDbfs) ? ` (${e.peakDbfs.toFixed(1).replace('-', '−')} dBFS, allowed ${e.allowedDbfs.toFixed(1).replace('-', '−')} dBFS)` : '';
    return `✕ Stopped: einmessen's own output peaked higher than this program was checked for${nums}. Output is off and disabled; nothing was saved. That points to a fault in einmessen, not in your chain: keep the session file and report it. ${REPORT_LINE} Do the before-any-sound checklist again before playing anything.`;
  }
  return null;
}
const armErrorText = (e) => ARM_TEXT[e && e.code] || (e && e.message) || 'The safety check could not enable output.';

const listNames = (n) => (n.length <= 1 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n.at(-1)}`);

export function createAudioService({ store, toast, adapter = null, adapterSource = 'mock', now = () => performance.now() }) {
  let current = null;                // { playback, kind, backstop }
  let stoppedTimer = 0;
  let disarmedBy = null;             // the governor's last disarm reason ('watchdog-…' → WATCHDOG_REARM_WHY); null once armed
  let lastRaiseAt = -Infinity;
  const stopListeners = new Set();   // notified after every effective stop (reason): the measure service discards its run
  const watchdogListeners = new Set();   // E-14b trips (the ladder service invalidates its handle)
  let stopGen = 0;                       // D-056 (b): bumped by every stopAll; an awaited start re-checks it
  let ladderSource = null;               // (kind, out) → engine ladder handle or null
  let ceilingSource = null;              // AE Q1 / E-90: () → { confirmed: {out: dBFS}, block: text|null } while the ladder is valid

  const get = () => store.get();
  const setAudio = (fn) => store.set((s) => ({ ...s, audio: fn(s.audio) }));
  const policy = () => adapter.governor.policy;
  const capDbfs = () => policy().capDbfsRms;
  // D-056 step (b): sync starts above this level (live TF, +120 s, level check) pull the chain-check GO right before
  const attestAbove = () => (Number.isFinite(adapter.governor.attestationAboveDbfsRms) ? adapter.governor.attestationAboveDbfsRms : -35);
  const needsAttestation = (maxLevelDbfs) => Number.isFinite(maxLevelDbfs) && maxLevelDbfs > attestAbove() + 1e-9;
  // The operator's chain check, as the governor reported it (its 'chain-attestation' event): display + start gating only.
  // Never persisted, never pre-set (OA-1); used up by the next start above the level, cancelled by STOP/disarm/routing.
  const chainCheckValid = () => { const c = get().audio.chainCheck; return !!(c && Date.now() - c.atMs < CHAIN_CHECK_VALID_MS); };
  /** US-020: the engine's one operator attestation for a whole sequence (ladder + measurement), or null. Display + start rules only. */
  const sequenceAttestation = () => { try { const g = adapter && adapter.raw && adapter.raw.governor; const q = g && g.sequenceAttestation; return q && q.remainingS > 0 ? q : null; } catch { return null; } };
  const sequenceCovers = (outs = []) => { const q = sequenceAttestation(); return !!q && Array.isArray(q.outs) && outs.length > 0 && outs.every((o) => q.outs.includes(o)); };
  let chainTimer = null;
  function setChainCheck(v, note = null) {
    if (chainTimer) { clearTimeout(chainTimer); chainTimer = null; }
    const had = !!get().audio.chainCheck;
    setAudio((a) => ({ ...a, chainCheck: v, chainCheckNote: v ? null : had && note ? note : had ? null : a.chainCheckNote }));   // a note only when a check was cancelled/expired
    if (v) chainTimer = setTimeout(() => { if (get().audio.chainCheck === v) { setChainCheck(null, 'expired'); if (pause) pause.resolve(false); } }, CHAIN_CHECK_VALID_MS);
  }
  /**
   * Architecture §3.1 option A, AD OA-5/OA-6, ux-spec v1.62 §5.6: a multi-program sequence pauses in the SILENCE before each
   * program above the attestation level until the operator checks the chain and presses Continue. → Promise<boolean>
   * (false = the sequence ends: Cancel, STOP, or the 60 s check expired). No timeout, no automatic continue, no "for the
   * whole sequence". Callers only call this between programs (nothing plays). With a chain-check file nothing pauses.
   */
  let pause = null;
  function needsChainPause(maxLevelDbfs) { return needsAttestation(maxLevelDbfs) && !policy().chainAttestationUrl && !chainCheckValid(); }
  function chainPause({ driver, out, levelDbfs, scope = null }) {
    if (pause) pause.resolve(false);
    return new Promise((resolve) => {
      pause = { resolve: (v) => { pause = null; setAudio((a) => ({ ...a, chainPause: null })); resolve(v); } };
      setAudio((a) => ({ ...a, chainPause: { driver, out, levelDbfs, scope } }));   // scope: one attestation covers the sequence (US-020)
    });
  }
  function continueChainPause() { if (pause && chainCheckValid()) { pause.resolve(true); return true; } return false; }
  function cancelChainPause() { if (pause) pause.resolve(false); }
  /** A start above the attestation level was attempted: the operator check is used up (even if the start is refused). */
  function useChainCheck(maxLevelDbfs) { if (needsAttestation(maxLevelDbfs) && get().audio.chainCheck) setChainCheck(null); }
  async function prepareAttestation(maxLevelDbfs) {
    if (!needsAttestation(maxLevelDbfs) || typeof adapter.prepareChainAttestation !== 'function') return { ok: true, skipped: true };
    try { return await adapter.prepareChainAttestation(); } catch (e) { return { ok: false, why: e.message }; }
  }
  const idleState = () => (adapter && adapter.governor.armed ? 'armed' : 'idle');

  /** Display only (architecture §11.2): governor.allowedOutputs() for the open device → plain { [out]: { allowed, reason? } }. */
  function allowedNow(a) {
    const g = adapter && adapter.governor;
    if (!g || typeof g.allowedOutputs !== 'function' || a.status !== 'open' || !a.openInfo) return null;
    try { const r = g.allowedOutputs(a.openInfo); return r ? JSON.parse(JSON.stringify(r)) : null; } catch { return null; }
  }

  function syncGovernor() {
    setAudio((a) => ({ ...a, governor: { ...a.governor, capDbfs: capDbfs(), policy: policy().kind, channels: [...(policy().channels || [])], sampleRates: Array.isArray(policy().sampleRates) ? [...policy().sampleRates] : null, allowed: allowedNow(a), armed: adapter.governor.armed, disarmedBy: adapter.governor.armed ? null : disarmedBy },
      outputState: a.playing ? a.outputState : (a.outputState === 'stopped' || a.outputState === 'refused' ? a.outputState : idleState()) }));
  }

  function init(a, source) {
    adapter = a; adapterSource = source;
    setAudio((x) => ({ ...x, adapterKind: source === 'mock' ? 'mock' : source === 'off' ? 'off' : source === 'engine-error' ? 'engine-error' : a.kind, outputState: 'idle', unlockFileIgnored: !!(a && a.unlockFileIgnored),
                         loopback: source === 'engine' && a && a.loopback ? { room: a.loopback.room ?? null, label: a.loopback.label ?? a.loopback.room ?? null, sinkNone: false } : null }));   // QE loopback: banner + telemetry
    syncGovernor();
    // engine events: context lost/closed/suspended → stop; errors (gate trip, device lost, tab hidden) → stop + banner;
    // any disarm by the engine (e.g. heartbeat trip) → the checklist must be completed again (UI follows the governor)
    // BUG-051: a plugged-in device or the mic grant refreshes the list without a reload (once a list exists)
    a.on && a.on('devicechange', () => { if (get().audio.devices.outputs.length || get().audio.permission === 'granted') listDevices().catch(() => {}); });
    try { a.on && a.on('permissionchange', (st) => { setAudio((x) => ({ ...x, permission: st })); if (st === 'granted') listDevices().catch(() => {}); }); }
    catch { /* adapters without this event (sim, mock, older engines) */ }
    // BUG-047 (AD §35): the safety display shows only the governor-checked program of the adapter ('playing' event)
    a.on && a.on('playing', (ev) => {
      setAudio((x) => ({ ...x, checked: ev && ev.playing ? ev : null }));
      if (ev && ev.playing && ev.chainAttestation && ev.chainAttestation.source === 'operator') setChainCheck(null);   // used by this start
    });
    // AD HD-1 / HOLD-1 (E-90): the ladder lowered the running program and holds it; the band shows the held level
    try { a.on && a.on('held', (ev) => setAudio((x) => (x.checked && x.checked.playing && ev ? { ...x, checked: { ...x.checked, held: { levelDbfs: ev.levelDbfs, atFrame: ev.atFrame, outs: ev.outs ? [...ev.outs] : null } } } : x))); }
    catch { /* adapters without this event */ }
    a.on && a.on('state', (st) => {
      if (st === 'closed') setAudio((x) => (x.checked ? { ...x, checked: null } : x));
      if (st === 'closed' || st === 'suspended' || st === 'interrupted') { stopAll('device'); disarm('audio ' + st); }
      // the output itself has ended (a measurement still captures its silent post-roll): the backstop is satisfied
      else if (st === 'idle' && current) clearTimeout(current.backstop);
    });
    a.on && a.on('error', (e) => {
      // §13.2: the programme input is analysis only — losing it never stops anything, it only shows its state
      if (e && e.code === 'programme-input-lost') { setAudio((x) => ({ ...x, programme: x.programme ? { ...x.programme, lost: true } : { lost: true } })); return; }
      if (e && e.code === 'watchdog-tripped') {
        // E-14b (ux-spec §5.6): stop, banner, the ladder becomes stale; the engine has disarmed the governor
        const pl = get().audio.playing, ck = get().audio.checked;
        const driver = pl && pl.names && pl.names.length === 1 ? pl.names[0] : null;
        // the governor-checked level that was playing (never the UI's intent, BUG-047)
        const lvWd = ck && ck.playing ? Math.max(...ck.outs.map((o) => ck.levelDbfsRms[o]).filter(Number.isFinite)) : null;
        disarmedBy = `watchdog-${e.reason || '?'}`;   // the engine disarmed before emitting; the start buttons name the cause
        stopAll('watchdog');
        store.set((s) => {
          let n = setIn(s, ['ui', 'banner'], { kind: 'error', text: watchdogText(e.reason, driver, Number.isFinite(lvWd) ? lvWd : null), code: `watchdog-tripped (${e.reason || '?'})` });
          return n;
        });
        for (const fn of watchdogListeners) { try { fn(e); } catch { /* listeners never break the stop path */ } }   // the ladder becomes stale
        syncGovernor();
        return;
      }
      stopAll(e && e.code === 'aborted' && /hidden/.test(e.message || '') ? 'hidden' : 'device');
      const known = e && safetyCodeText(e.code, e);   // D-056 (b): chain check lost, output gate tripped (§5.6)
      store.set((s) => setIn(s, ['ui', 'banner'], { kind: 'error', text: known || `Output stopped: ${e && e.message ? e.message : 'audio error'}.`, ...(known ? { code: e.code } : {}) }));
      syncGovernor();
    });
    a.governor.on && a.governor.on((ev) => {
      if (ev && ev.type === 'chain-attestation' && ev.source === 'operator') setChainCheck({ atMs: Date.now(), engineAt: ev.at, ...(ev.scope ? { scope: ev.scope, expiresAt: ev.expiresAt } : {}) });
      if (ev && ev.type === 'chain-attestation-cleared') setAudio((a) => ({ ...a, sequenceTick: (a.sequenceTick || 0) + 1 }));   // US-020: the display follows the engine
      if (ev && ev.type === 'disarmed') { disarmedBy = typeof ev.reason === 'string' ? ev.reason : 'disarm'; setChainCheck(null, 'cancelled'); if (pause) pause.resolve(false); }
      if (ev && (ev.type === 'disarmed' || ev.type === 'armed')) syncGovernor();
    });
  }

  /** Emergency stop: synchronous, idempotent, safe when nothing plays. Returns true if something was stopped. */
  function stopAll(reason = 'button') {
    if (adapter) adapter.stopAll();                        // first, before anything else
    stopGen++;                                             // a start still awaiting its chain attestation is cancelled
    if (get().audio.chainCheck) setChainCheck(null, 'cancelled');   // §5.6: STOP cancels a pending chain check
    if (pause) pause.resolve(false);                                // … and ends a paused sequence
    const had = !!current || !!get().audio.countdown;
    if (current) { clearTimeout(current.backstop); const pb = current.playback; current = null; try { pb.stop(reason); } catch { /* idempotent */ } }
    const cd = get().audio.countdown;
    if (cd && cd.timer) clearTimeout(cd.timer);
    for (const fn of stopListeners) { try { fn(reason, had); } catch { /* never block a stop */ } }   // also when silent (analysing)
    if (!had) return false;
    clearTimeout(stoppedTimer);
    setAudio((a) => ({ ...a, playing: null, countdown: null, outputState: 'stopped', stopReason: reason, stoppedAt: Date.now() }));
    stoppedTimer = setTimeout(() => setAudio((a) => (a.outputState === 'stopped' ? { ...a, outputState: idleState() } : a)), STOPPED_SHOW_MS);
    if (reason === 'hidden') store.set((s) => setIn(s, ['ui', 'banner'], { kind: 'warn', text: 'Output stopped because the tab was hidden.' }));
    if (reason === 'device') store.set((s) => setIn(s, ['ui', 'banner'], { kind: 'error', text: 'Output device lost — output stopped.' }));
    if (reason === 'backstop') store.set((s) => setIn(s, ['ui', 'banner'], { kind: 'error', text: 'Output ran past its fixed duration and was stopped by the app (internal error). Nothing was saved.' }));
    return true;
  }

  function onEnded(entry) {
    if (current !== entry) return;
    clearTimeout(entry.backstop);
    current = null;
    setAudio((a) => ({ ...a, playing: null, outputState: idleState() }));
  }

  /** Channels of the session by output index, with effective levels. */
  const floor1 = (v) => Math.floor(v * 10 + 1e-9) / 10;   // never louder
  const nameOfOut = (o) => { const c = get().session.setup.channels.find((x) => x.out === o); return c ? c.name : `output ${o + 1}`; };
  /** The highest global level at which no channel exceeds its ladder-confirmed level (null: no ceiling). */
  /** D-065 / BB-3: outputs of the session whose speaker isn't described (contracts topologyDescribed, the governor's rule). */
  function undescribedOuts() {
    const s = get().session;
    if (!s) return [];
    const topo = effectiveTopology(s);
    if (!topo) return [];
    // team-lead (d0c5ed8 screenshots): the SAME rule as the engine. With an open audio session the governor's own verdict
    // (isBlackBoxOutput, judged against the open output identity) decides; the contracts rule is only the fallback.
    const g = adapter && adapter.governor;
    if (g && typeof g.isBlackBoxOutput === 'function' && get().audio.status === 'open' && g.hasTopology) {   // without its topology the governor has no verdict yet
      const outs = [...new Set((topo.drivers || []).map((d) => d.out))];
      try { const v = outs.map((o) => [o, g.isBlackBoxOutput(o)]); if (v.every(([, b]) => b === true || b === false)) return v.filter(([, b]) => b).map(([o]) => o); } catch { /* fall back below */ }
    }
    let id = null; try { id = adapter && adapter.outputIdentity ? adapter.outputIdentity() : null; } catch { id = null; }
    let d = {}; try { d = topologyDescribed(topo, id); } catch { d = {}; }
    return Object.entries(d).filter(([, v]) => !v).map(([o]) => Number(o));
  }
  function ceilingLevel(trimOf = (o) => (get().session.setup.channels.find((c) => c.out === o) || {}).trimDb || 0) {
    const c = ceilingSource && ceilingSource();
    let best = null;
    const take = (o, top, kind) => {
      if (!Number.isFinite(top)) return;
      const lim = floor1(top - Math.max(-20, Math.min(0, trimOf(Number(o)))));
      if (!best || lim < best.level) best = { level: lim, out: Number(o), confirmed: top, kind };
    };
    if (c && c.confirmed) for (const [o, conf] of Object.entries(c.confirmed)) take(o, conf, 'ladder');
    // D-065 / BB-1: an output without a speaker description plays at most −35 dBFS (display/ceiling; the engine enforces)
    for (const o of undescribedOuts()) take(o, BLACK_BOX_CAP_DBFS, 'black-box');
    // SAFE-2 (architecture §3.1, ux-spec §5.6): the engine's power-limit estimate per output (display/ceiling only)
    const g = adapter && adapter.governor;
    if (g && typeof g.driverLimitEstimate === 'function' && get().session) {
      for (const ch of get().session.setup.channels) { let e = null; try { e = g.driverLimitEstimate(ch.out); } catch { e = null; } if (e && !e.refused && Number.isFinite(e.limitDbfs)) take(ch.out, e.limitDbfs, 'power'); }
    }
    return best;
  }
  const ceilingText = (ceil) => (ceil.kind === 'black-box' ? `Limited to −35 dBFS: ${nameOfOut(ceil.out)} has no speaker description yet.` : ceil.kind === 'power' ? driverLimitText('driver-limit-stop', { driver: nameOfOut(ceil.out), limitDbfs: ceil.confirmed }) : confirmedCeilingText(nameOfOut(ceil.out), ceil.confirmed));
  function channelLevels(outs) {
    const s = get().session, lvl = s.setup.levelDbfsRms;
    const levels = {};
    for (const o of outs) { const ch = s.setup.channels.find((c) => c.out === o); levels[o] = effective(lvl, ch ? ch.trimDb : 0); }
    return levels;
  }

  /** Why output can't start now (ux-spec §5.5 priority), or null. */
  function blockReason({ outs = [], kind, ignoreChain = false } = {}) {
    const a = get().audio;
    if (Array.isArray(outs) && !outs.length && kind !== 'identify') return NO_OUTPUTS_WHY;   // BB-3: never start an empty run
    if (!adapter || a.status !== 'open') return 'Open audio in Setup first.';
    if (!adapter.governor.armed) return /^watchdog-/.test(disarmedBy || '') ? WATCHDOG_REARM_WHY : 'Complete the safety check first.';
    const cb = kind !== 'ladder' && kind !== 'identify' && ceilingSource && ceilingSource();
    if (cb && cb.block) return cb.block;   // AE Q1: speakers more than 20 dB apart at the mic (§5.6 v1.65)
    // UX B1: name the drivers that sit on outputs the profile blocks (Measure plays them all)
    const tp = get().session && get().session.setup.topology;
    const allowedMap = a.governor && a.governor.allowed;
    const allowedList = allowedMap ? Object.keys(allowedMap).map(Number).filter((o) => allowedMap[o].allowed) : (a.governor && a.governor.channels && a.governor.channels.length ? a.governor.channels : null);
    if (tp && allowedList && outs.length > 1) {
      const blocked = tp.drivers.filter((d) => outs.includes(d.out) && !allowedList.includes(d.out)).map((d) => d.name);
      if (blocked.length) return `${listNames(blocked)} ${blocked.length === 1 ? 'is on an output' : 'are on outputs'} the safety profile blocks.`;
    }
    const levels = outs.length ? channelLevels(outs) : {};
    // D-056 (b), ux-spec v1.61 §5.6: above the attestation level a start needs a fresh check. Without a chain-check file in
    // the profile only the operator's own click can provide it (with one, the engine pulls the file at the start).
    // The ladder plays to its own top (E-70, ≤ −35 today), so its output level doesn't count here.
    if (kind !== 'ladder' && !ignoreChain && outs.length && needsAttestation(Math.max(...outs.map((o) => levels[o]))) && !policy().chainAttestationUrl && !chainCheckValid() && !sequenceCovers(outs)) return CHAIN_CHECK_WHY;
    const err = adapter.governor.check({ signalType: kind === 'measure' || kind === 'verify' ? 'multinoise' : 'pink', channels: outs, levelsDbfs: levels, maxDurationS: 1 });
    if (err && err.code !== 'not-armed' && err.code !== 'not-open') return `Not allowed by the safety policy: ${err.message}`;
    // ux-spec §9.D / E-03b: drivers that need the stimulus protection HP (and unconfirmed tweeters) never play without it
    const setup = get().session && get().session.setup, topo = setup && setup.topology;
    if (topo) {
      if (kind === 'verify') {
        // F-114: verify feeds full-band test noise into the playback system's inputs; a feed output that is a driver output
        // needing a stimulus HP would bypass that protection → blocked (the governor refuses it too)
        for (const o of outs) {
          const d = topo.drivers.find((x) => x.out === o);
          let need = null;
          if (d) { try { need = hpRule() ? hpRule()(d, topo) : (d.way === 'mid' || d.way === 'high' ? 1 : null); } catch { need = 1; } }
          const floor = topo.outProtection ? topo.outProtection[String(o)] : undefined;
          if ((d && need != null) || typeof floor === 'number') return `Output ${o + 1} is ${d ? `the ${d.name} output` : 'a protected output'} in Speakers & routing; Verify feeds full-band test noise, so it can't be a feed output.`;
        }
      } else for (const o of outs) { const g = outputGuard(topo, o, setup.channels.find((c) => c.out === o), hpRule()); if (g) return g; }
      if (kind === 'measure') {
        const n = validateTopology(topo, { maxOutChannels: a.openInfo ? a.openInfo.maxOutChannels : 32 }).filter((i) => i.severity === 'error').length;
        if (n) return `Fix the routing first: ${n} error${n === 1 ? '' : 's'} in Speakers & routing.`;
      }
    }
    if (a.playing || a.countdown) return 'Stop the current output first.';
    if (kind === 'levelCheck' && ladderSource && !ladderSource(kind, outs[0])) return 'Run the level ladder first.';
    if (kind === 'measure' && get().measure.phase === 'review') return 'Keep or discard the last result first.';
    if (kind === 'measure' && get().measure.phase === 'analysing') return 'The last run is still being analysed.';
    return null;
  }

  /**
   * Output driven by another service (measurement: runMeasurement plays through the same adapter + governor).
   * `stop` is called synchronously by stopAll (it must abort the run). Returns a handle with end().
   */
  /** Live bug 2026-12-24: a new output clears the previous run's watchdog banner and stop reason (they'd look current). */
  function clearStaleStop() {
    store.set((st) => (st.ui.banner && /^watchdog-tripped/.test(st.ui.banner.code || '') ? setIn(st, ['ui', 'banner'], null) : st));
    if (get().audio.stopReason) setAudio((a) => ({ ...a, stopReason: null }));
  }

  function beginExternal({ kind, label, outs, levelDbfs, durationS, outputEndsS = durationS }, stop) {
    const s = get().session;
    const chs = outs.map((o) => s.setup.channels.find((c) => c.out === o));
    const entry = { playback: { stop }, kind };
    // AE: backstop = end of the actual output + 2 s; it must never fire in a normal run (post-roll is silent)
    entry.backstop = setTimeout(() => { if (current === entry) stopAll('backstop'); }, (outputEndsS + BACKSTOP_EXTRA_S) * 1000);
    current = entry;
    clearStaleStop();
    setAudio((a) => ({ ...a, refusal: null, countdown: null, outputState: 'playing',
      playing: { kind, outs, channels: chs.map((c, i) => (c ? c.role : String(outs[i] + 1))), names: chs.map((c, i) => (c ? c.name : String(outs[i] + 1))),
        levelDbfs, startedAt: Date.now(), durationS, label } }));
    return {
      end: () => onEnded(entry), active: () => current === entry,
      /** Live TF Extend: the output now ends `outputEndsS` from now; the backstop and the band follow (never longer). */
      extendTo: (outputEndsS2, durationS2) => {
        if (current !== entry) return;
        clearTimeout(entry.backstop);
        entry.backstop = setTimeout(() => { if (current === entry) stopAll('backstop'); }, (outputEndsS2 + BACKSTOP_EXTRA_S) * 1000);
        setAudio((x) => (x.playing ? { ...x, playing: { ...x.playing, durationS: durationS2 } } : x));
      },
    };
  }

  /** Visible, cancellable countdown before a run (Esc/STOP cancel it through stopAll). */
  function countdown(seconds, label, onDone) {
    const endsAt = Date.now() + seconds * 1000;
    const timer = setTimeout(() => { if (get().audio.countdown && get().audio.countdown.endsAt === endsAt) { setAudio((a) => ({ ...a, countdown: null })); onDone(); } }, seconds * 1000);
    setAudio((a) => ({ ...a, countdown: { endsAt, label, timer } }));
  }

  /** Start a fixed-duration pink-noise output on one channel. Never called by keyboard shortcuts. */
  function start(kind, out) {
    const why = blockReason({ outs: [out], kind });
    if (why) return { ok: false, refused: true, reason: why };
    const s = get().session;
    const ch = s.setup.channels.find((c) => c.out === out);
    const durationS = DURATION[kind];
    const ladder = ladderSource ? ladderSource(kind, out) : null;
    const levels = channelLevels([out]);
    // AE v1.18: before a valid ladder only short bursts at ≤ −50 dBFS (Identify); the level check needs the ladder
    if (ladderSource && !ladder && kind === 'identify') levels[out] = Math.min(levels[out], PRE_LADDER_MAX_DBFS);
    // D-056 (b): above the attestation level, pull the chain-check GO first (then this returns a Promise of the result)
    if (needsAttestation(levels[out])) {
      const gen = stopGen;
      return prepareAttestation(levels[out]).then(() => {
        if (gen !== stopGen) return { ok: false, reason: 'Stopped before it started.' };   // STOP/Esc during the pull wins
        const again = blockReason({ outs: [out], kind });
        return again ? { ok: false, refused: true, reason: again } : playNow(kind, out, ch, durationS, ladder, levels);
      });
    }
    return playNow(kind, out, ch, durationS, ladder, levels);
  }
  function playNow(kind, out, ch, durationS, ladder, levels) {
    let playback;
    try {
      // E-14b/WD-1: the engine computes the watchdog expectation from the ladder handle
      playback = adapter.play({ signalType: 'pink', channels: [out], levelsDbfs: levels, maxDurationS: durationS,
        stimulusHpHz: ch && ch.stimulusHpHz != null ? ch.stimulusHpHz : null, ladder });
    } catch (e) {
      useChainCheck(levels[out]);
      const t = safetyCodeText(e.code, e, nameOfOut) || e.message;
      setAudio((a) => ({ ...a, outputState: 'refused', refusal: e.code || 'error', refusalText: t }));
      return { ok: false, refused: true, reason: t };
    }
    useChainCheck(levels[out]);
    setAudio((a) => ({ ...a, levelCheckNote: null }));
    const entry = { playback, kind };
    entry.backstop = setTimeout(() => { if (current === entry) stopAll('backstop'); }, (durationS + BACKSTOP_EXTRA_S) * 1000);
    current = entry;
    clearStaleStop();
    playback.done.then(() => onEnded(entry));
    const label = kind === 'levelCheck' ? `Level check ${ch ? ch.name : out + 1}` : `Identify ${ch ? ch.name : out + 1}`;
    setAudio((a) => ({ ...a, refusal: null, outputState: 'playing',
      playing: { kind, outs: [out], channels: [ch ? ch.role : String(out + 1)], names: [ch ? ch.name : String(out + 1)], levelDbfs: levels[out],
        startedAt: Date.now(), durationS, label } }));
    return { ok: true };
  }

  /**
   * AE Q1 / ux-spec v1.64 §5.6: apply the ladder's per-channel confirmed levels (confirmedLevelProposal): the common level
   * and the trims. Never raises any channel's effective level (every channel ends ≤ its previous and ≤ its confirmed
   * level), so the ramp-rate rule isn't touched. Only while silent.
   */
  function applyLadderLevels(p) {
    if (!p || !Number.isFinite(p.levelDbfs) || current || get().audio.playing || !get().session) return false;
    applySetup({ levelDbfsRms: p.levelDbfs });
    for (const [o, t] of Object.entries(p.trims)) setTrim(Number(o), t);
    return true;
  }

  /** UX (§5.4 interim): an inline note in the level-check row; stays until the next start. Never restarts. */
  function noteStopped(out) {
    setAudio((x) => ({ ...x, levelCheckNote: { out, levelDbfs: channelLevels([out])[out] } }));
  }

  /** Global level change (slider, field, buttons, arrows). Returns the nextLevel result (reason drives the warn flash). */
  function setLevel(requested) {
    const s = get().session;
    if (!s) return null;
    const a = get().audio;
    const r = nextLevel({ current: s.setup.levelDbfsRms, requested, capDbfs: capDbfs(), playing: a.playing ? a.playing.kind : null, lastRaiseAt, now: now() });
    // AE Q1 / ux-spec v1.64 §5.6 (3): a raise stops at the ladder-confirmed level of the first channel that reaches it
    const ceil = r.level > s.setup.levelDbfsRms ? ceilingLevel() : null;
    if (ceil && r.level > ceil.level + 1e-9) {
      r.level = Math.max(s.setup.levelDbfsRms, ceil.level); r.changed = r.level !== s.setup.levelDbfsRms;
      r.reason = 'confirmed'; r.reasonText = ceilingText(ceil);
    }
    if (r.reason) store.set((st) => setIn(st, ['ui', 'levelFlash'], { at: Date.now(), reason: r.reason, ...(r.reasonText ? { text: r.reasonText } : {}) }));
    if (!r.changed) return r;
    if (a.playing && a.playing.kind === 'levelCheck' && r.level > s.setup.levelDbfsRms) lastRaiseAt = now();
    applySetup({ levelDbfsRms: r.level });
    if (current && current.kind === 'liveTf') { stopAll('level-change'); return r; }   // §13.3: the level is part of the program; changing it stops the live TF
    if (current && current.kind === 'levelCheck') {
      const levels = channelLevels(get().audio.playing.outs);
      try { current.playback.setLevels(levels); } catch (e) {
        const out = get().audio.playing.outs[0];
        stopAll('level-change');
        if (e.code === 'live-level-change') noteStopped(out);
        else setAudio((x) => ({ ...x, outputState: 'refused', refusal: e.code, refusalText: e.message }));
        return r;
      }
      setAudio((x) => (x.playing ? { ...x, playing: { ...x.playing, levelDbfs: levels[x.playing.outs[0]] } } : x));
    }
    return r;
  }

  function setTrim(out, trimDb) {
    let t = Math.max(-20, Math.min(0, Math.floor(trimDb * 10 + 1e-9) / 10));   // AD RT-6: round toward quieter, never louder
    const s = get().session;
    // AE Q1 / §5.6 (3): a trim raise stops at that channel's ladder-confirmed level
    const c0 = ceilingSource && ceilingSource();
    const conf = c0 && c0.confirmed ? c0.confirmed[out] : undefined;
    const was = (s.setup.channels.find((c) => c.out === out) || {}).trimDb || 0;
    if (Number.isFinite(conf) && t > was && s.setup.levelDbfsRms + t > conf + 1e-9) {
      t = Math.max(was, Math.max(-20, Math.min(0, floor1(conf - s.setup.levelDbfsRms))));
      store.set((st) => setIn(st, ['ui', 'levelFlash'], { at: Date.now(), reason: 'confirmed', text: confirmedCeilingText(nameOfOut(out), conf) }));
    }
    // AD §26 RT-4: with a topology the trim lives in topology.drivers[].trimDb (single source); the channels follow
    const topo = s.setup.topology;
    if (topo && topo.drivers.some((d) => d.out === out)) {
      const next = { ...topo, drivers: topo.drivers.map((d) => (d.out === out ? { ...d, trimDb: t } : d)) };
      applySetup(setupPatchFor(next, s.setup));
    } else applySetup({ channels: s.setup.channels.map((c) => (c.out === out ? { ...c, trimDb: t } : c)) });
    if (current && current.kind === 'liveTf') { stopAll('level-change'); return; }
    if (current && current.kind === 'levelCheck') {
      try { current.playback.setLevels(channelLevels(get().audio.playing.outs)); }
      catch (e) { const o = get().audio.playing.outs[0]; stopAll('level-change'); if (e.code === 'live-level-change') noteStopped(o); }
    }
  }

  function applySetup(patch) {
    store.set((st) => (st.session ? { ...st, session: { ...st.session, updatedAt: new Date().toISOString(), setup: { ...st.session.setup, ...patch } } } : st));
  }

  /** Called when a session is opened (UX #6): level = min(stored, −45) ≤ cap, with an inline restore hint. */
  function onSessionOpened() {
    const s = get().session;
    if (!s) return;
    const { level, loweredFrom } = levelOnLoad(s.setup.levelDbfsRms, capDbfs());
    if (level !== s.setup.levelDbfsRms) applySetup({ levelDbfsRms: level });
    store.set((st) => setIn(st, ['ui', 'levelRestore'], loweredFrom !== null ? { from: loweredFrom } : null));
    disarm('session opened');   // never re-armed automatically (ux-spec §5.2)
    blackBoxNotice();
  }
  /**
   * D-065 / BB-3 (ux-spec v1.118 §9.0): once per session, an info banner for outputs without a confirmed description.
   * Only with audio open: protection confirmations are bound to the output identity, so before that nothing is decidable.
   */
  function blackBoxNotice() {
    const s = get().session;
    if (!s || get().audio.status !== 'open') return;
    // a shown migration banner goes away as soon as the engine counts every output as described
    const shown = get().ui.banner && get().ui.banner.code === 'black-box-migration';
    if (shown && !undescribedOuts().length) store.set((st) => setIn(st, ['ui', 'banner'], null));
    if ((get().ui.bbNotified || {})[s.id]) return;
    // only sessions that carry a speaker setup from before D-065 (a new session is a black box by design: no notice)
    const und = s.setup && s.setup.topology && !s.setup.topology.described ? undescribedOuts() : [];
    store.set((st) => setIn(st, ['ui', 'bbNotified'], { ...(st.ui.bbNotified || {}), [s.id]: true }));
    if (!und.length) return;
    store.set((st) => setIn(st, ['ui', 'banner'], { kind: 'info', code: 'black-box-migration', text: blackBoxMigrationText(und.map(nameOfOut)),
      action: { label: 'Describe your speakers…', route: 'setup', section: 'channels' } }));
  }

  function restoreLevel() {
    const r = get().ui.levelRestore;
    if (!r) return;
    applySetup({ levelDbfsRms: Math.min(r.from, capDbfs()) });   // only sets the value, never plays
    store.set((st) => setIn(st, ['ui', 'levelRestore'], null));
  }

  async function listDevices() {
    const d = await adapter.listDevices();
    // BUG-051: the browser names devices only after the mic grant, so named devices also mean "granted" (a fallback when
    // the adapter can't report the permission state); unnamed ones mean it hasn't been asked (or was refused).
    const named = [...d.inputs, ...d.outputs].some((x) => x.label);
    setAudio((a) => ({ ...a, devices: d, permission: named ? 'granted' : a.permission === 'denied' ? 'denied' : (a.adapterKind === 'webaudio' ? 'prompt' : a.permission) }));
    return d;
  }

  /** BUG-051: the mic permission as the adapter reports it ('granted'|'prompt'|'denied'|'unknown'); sim/mock = 'granted'. */
  async function refreshPermission() {
    const raw = adapter && adapter.raw;
    let st = get().audio.adapterKind === 'webaudio' ? get().audio.permission : 'granted';
    if (raw && typeof raw.permissionState === 'function') { try { st = await raw.permissionState(); } catch { /* keep */ } }
    if (st === 'unknown' && raw && typeof raw.requestPermission === 'function') st = 'prompt';   // can be asked: offer the button
    setAudio((a) => ({ ...a, permission: st }));
    if (st === 'granted' && !get().audio.devices.outputs.length) await listDevices().catch(() => {});
    return st;
  }

  /** Only on the "Allow microphone access" click: the adapter's short getUserMedia (no output, tracks stopped at once). */
  async function requestPermission() {
    const raw = adapter && adapter.raw;
    if (!raw || typeof raw.requestPermission !== 'function') return { ok: false, reason: 'not-available' };
    let st;
    try { st = await raw.requestPermission(); } catch (e) { st = e && (e.name === 'NotAllowedError' || e.code === 'denied') ? 'denied' : 'prompt'; }
    setAudio((a) => ({ ...a, permission: st }));
    if (st === 'granted') await listDevices().catch(() => {});   // the list gets its names without a reload
    return { ok: st === 'granted', state: st };
  }

  /** Close audio (UX: a visible control): stop, disarm, close the devices. Starts nothing; Open audio works again after. */
  async function closeAudio() {
    stopAll('close');
    disarm();
    closeProgramme();
    try { if (adapter && adapter.close) await adapter.close(); } catch { /* closing never fails visibly */ }
    setAudio((a) => ({ ...a, status: 'closed', openInfo: null, checked: null, error: null, errorCode: null, liveAmbient: null, ...(a.loopback ? { loopback: { ...a.loopback, sinkNone: false } } : {}) }));
    syncGovernor();
  }

  async function open({ outputId, inputId, inputChannel = 0 }) {
    stopAll('device'); disarm('device change');
    setAudio((a) => ({ ...a, status: 'opening', error: null, errorCode: null }));
    try {
      const info = await adapter.open({ outputId, inputId, inputChannel });
      const d = get().audio.devices;
      const outL = d.outputs.find((x) => x.id === outputId)?.label ?? null, inL = d.inputs.find((x) => x.id === inputId)?.label ?? null;
      setAudio((a) => ({ ...a, status: 'open', openInfo: info, selected: { outputId, inputId, inputChannel },
                         ...(a.loopback && adapter.loopback ? { loopback: { room: adapter.loopback.room ?? null, label: adapter.loopback.label ?? adapter.loopback.room ?? null, sinkNone: adapter.loopback.sinkNone === true } } : {}) }));   // AD PL-1: verified no-device context
      Promise.resolve().then(blackBoxNotice);   // BB-3: after the identity is known
      const hasMeasurements = (get().session?.measurementIds || []).length > 0;
      applySetup({ outputLabel: outL, inputLabel: inL, ...(hasMeasurements ? {} : { sampleRate: info.sampleRate }) });   // D-035: one rate per session
      syncGovernor();
      return info;
    } catch (e) {
      setAudio((a) => ({ ...a, status: 'error', error: e.message, errorCode: e.code || null }));
      return null;
    }
  }

  /**
   * §13.2 programme input (analysis only: an analysis worklet with 0 outputs; nothing of it plays). Opened only on a user
   * action. Refusals keep their engine code for the Setup texts. Persisted as session.setup.programmeInput {deviceLabel, channels}.
   */
  async function openProgramme({ inputId, channels }) {
    const raw = adapter && adapter.raw;
    if (!raw || !raw.openProgrammeInput || get().audio.status !== 'open') return { ok: false, code: 'not-open', reason: 'Open audio first.' };
    setAudio((x) => ({ ...x, programme: { opening: true } }));
    try {
      const info = await raw.openProgrammeInput({ inputId, channels });
      setAudio((x) => ({ ...x, programme: { ...info, inputId } }));
      applySetup({ programmeInput: { deviceLabel: info.label, channels: [...info.channels] } });
      return { ok: true, info };
    } catch (e) {
      setAudio((x) => ({ ...x, programme: { error: e.message, code: e.code || null } }));
      return { ok: false, code: e.code || null, reason: e.message };
    }
  }
  function closeProgramme() {
    const raw = adapter && adapter.raw;
    if (raw && raw.closeProgrammeInput) raw.closeProgrammeInput();
    setAudio((x) => ({ ...x, programme: null }));
  }

  /** Before-any-sound checklist confirmed: arm the governor (never starts output). */
  /**
   * `atRig` (E-70 / AD §37 ST-2): the dialog's separate "I'm at the rig and can reach STOP" box, for THIS arming only. Never
   * stored anywhere (setting, IDB, session, URL); every arming without it is strictRamp (the default).
   */
  function arm({ atRig = false } = {}) {
    const sel = get().audio.selected;
    if (!sel) return false;
    const key = (adapter.deviceKey && adapter.deviceKey()) || deviceKey(sel.outputId, sel.inputId);
    // RT-1 / AD TG-1: arming always hands the governor the topology (legacy sessions: the equivalent one)
    const topo = effectiveTopology(get().session);
    try { adapter.governor.arm(key, { ...(topo ? { topology: topo } : {}), ...(atRig === true ? { strictRamp: false } : {}) }); }   // qe-allow-atrig: the separate at-rig control, this arming only (AD ST-2/PG-2)
    catch (e) {
      setAudio((a) => ({ ...a, armError: armErrorText(e) }));
      syncGovernor();
      return false;
    }
    disarmedBy = null;
    setAudio((a) => ({ ...a, armError: null }));
    lastTopoHash = topo ? JSON.stringify(topo) : null;
    store.set((st) => (st.ui.banner && /^Speakers & routing changed/.test(st.ui.banner.text || '') ? setIn(st, ['ui', 'banner'], null) : st));
    store.set((st) => (st.session ? { ...st, session: { ...st.session, safety: { ackAt: new Date().toISOString(), deviceKey: key } } } : st));
    syncGovernor();
    return true;
  }

  function disarm() {
    if (adapter) adapter.governor.disarm();
    if (adapter) syncGovernor();
  }

  // RT-1: every routing edit goes to the governor (setTopology), only while silent; a risk increase disarms (the
  // checklist is needed again) and an unacceptable topology (e.g. an unconfirmed tweeter) disarms too.
  let lastTopoHash = null;
  function syncTopology() {
    const g = adapter && adapter.governor;
    if (!g || typeof g.setTopology !== 'function' || get().audio.status !== 'open' || !g.hasTopology) return;
    const topo = effectiveTopology(get().session);
    if (!topo) return;
    const h = JSON.stringify(topo);
    if (h === lastTopoHash) return;
    lastTopoHash = h;
    if (current || get().audio.countdown) stopAll('routing-change');   // the topology only changes while nothing plays
    if (get().audio.chainCheck) setChainCheck(null, 'cancelled');   // §5.6: a routing change cancels a pending chain check
    let r = null;
    try { r = g.setTopology(topo); }
    catch (e) {
      if (g.armed) g.disarm(`topology: ${e.code || 'error'}`);
      setAudio((a) => ({ ...a, armError: armErrorText(e) }));
      syncGovernor();
      return;
    }
    setAudio((a) => ({ ...a, governor: { ...a.governor, topoTick: (a.governor.topoTick || 0) + 1 } }));   // BUG-031: ladder chip re-checks
    if (get().ui.banner && get().ui.banner.code === 'black-box-migration') blackBoxNotice();   // re-judged with the engine's new verdict
    if (r && r.disarmed) {
      store.set((st) => setIn(st, ['ui', 'banner'], { kind: 'warn', text: `Speakers & routing changed (${r.reason}): run the safety check again before any sound.` }));
      setAudio((a) => ({ ...a, armError: null }));
    }
    syncGovernor();
  }
  store.subscribe((st) => { if (st.session && st.audio.status === 'open') syncTopology(); });
  // team-lead (d0c5ed8): the migration banner is re-judged whenever the speaker setup changes (e.g. the protection HPs
  // were confirmed after the banner appeared), so it never outlives its reason
  let lastBbTopo = null;
  store.subscribe((st) => {
    const t = st.session && st.session.setup ? st.session.setup.topology : null;
    if (t === lastBbTopo) return;
    lastBbTopo = t;
    if (st.ui.banner && st.ui.banner.code === 'black-box-migration') Promise.resolve().then(blackBoxNotice);
  });

  // hidden tab, page hide, unload: stop (architecture §3.1, AD A-14)
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') stopAll('hidden'); });
    window.addEventListener('pagehide', () => stopAll('pagehide'));
    window.addEventListener('beforeunload', (e) => { if (stopAll('unload')) e.preventDefault(); });
  }

  return {
    onWatchdog: (fn) => { watchdogListeners.add(fn); return () => watchdogListeners.delete(fn); },
    openProgramme, closeProgramme,
    setLadderSource: (fn) => { ladderSource = fn; },
    setCeilingSource: (fn) => { ceilingSource = fn; }, applyLadderLevels, ceilingLevel,
    /** Is output on `out` covered by a valid ladder? (no source configured = no ladder rule, e.g. the UI mock) */
    hasLadder: (out) => !ladderSource || !!ladderSource('identify', out),
    init, stopAll, start, blockReason, prepareAttestation, needsAttestation, useChainCheck, chainCheckValid, sequenceAttestation, sequenceCovers, needsChainPause, chainPause, continueChainPause, cancelChainPause, maxLevel: (outs) => { if (!get().session || !outs || !outs.length) return null; const l = channelLevels(outs); return Math.max(...outs.map((o) => l[o])); }, get stopGeneration() { return stopGen; }, beginExternal, countdown, onStop: (fn) => { stopListeners.add(fn); return () => stopListeners.delete(fn); }, setLevel, setTrim, onSessionOpened, restoreLevel, listDevices, refreshPermission, requestPermission, closeAudio, open, arm, disarm,
    /** E-70: the adapter's frame clock (display of the ramp only); null when audio is closed. */
    nowFrame: () => { try { return adapter && adapter.raw && adapter.raw.nowFrame ? adapter.raw.nowFrame() : null; } catch { return null; } },
    /** IC-2: the open output's identity (confirmations are bound to it); null while audio is closed. */
    outputIdentity: () => { try { return adapter && get().audio.status === 'open' && typeof adapter.outputIdentity === 'function' ? adapter.outputIdentity() : null; } catch { return null; } },
    get adapter() { return adapter; }, get source() { return adapterSource; }, LEVEL_DEFAULT,
  };
}

/** ux-spec v1.118 §9.0: the one-time notice for sessions from before speaker descriptions became optional. */
export function blackBoxMigrationText(names) {
  const n = names.filter(Boolean);
  const list = n.length <= 1 ? (n[0] || 'An output') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
  return `ⓘ This session is from before speaker descriptions became optional. ${list} ${n.length > 1 ? 'have' : 'has'} no confirmed description, so einmessen treats ${n.length > 1 ? 'them' : 'it'} as ${n.length > 1 ? 'black boxes' : 'a black box'} and plays ${n.length > 1 ? 'them' : 'it'} at most −35 dBFS until you describe ${n.length > 1 ? 'them' : 'it'}.`;
}
