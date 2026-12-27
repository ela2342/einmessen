// Measure run state machine (ux-spec §1.5, §5.5; Tier A reviewed): idle → countdown → playing → analysing → review → idle.
// Esc/STOP in countdown/playing/analysing discards the run (nothing saved). In review Esc never discards. Redo → idle on
// the same position, nothing auto-starts. Measurements are persisted only after the output has ended (architecture §1.8).

import { plannedPreambleS, runWindow, rearmFromProgress } from './run-window.js';   // BUG-108
import { setIn } from '../state/store.js';
import { safetyCodeText } from './audio.js';
import { legacyDriverId } from '../state/topology.js';
import { nextTakeNumber, rawDropCandidates, activeTakeMap } from '../state/takes.js';
import { newTakeChecks } from '../../contracts/dependencies.js';

/** BUG-114: stops the app makes for safety (not the user's STOP): the run's late engine result still lands as its failure. */
export const SAFETY_STOP_REASONS = new Set(['watchdog', 'backstop', 'device', 'hidden', 'pagehide']);

export const AUTO_KEEP_S = 3;

/** Default position pattern "Head cluster + wide (7)" (ux-spec §1.5). */
export const PATTERNS = {
  'cluster-wide': [
    { label: 'MLP', note: 'Main listening position, ear height', isMlp: true, bassCluster: true },
    { label: '◎ left', note: '10 cm left of head, ear height', bassCluster: true },
    { label: '◎ right', note: '10 cm right of head, ear height', bassCluster: true },
    { label: '◎ front', note: '10 cm in front of head, ear height', bassCluster: true },
    { label: '◎ back', note: '10 cm behind head, ear height', bassCluster: true },
    { label: 'wide L', note: '40–50 cm left of head, ear height', bassCluster: false },
    { label: 'wide R', note: '40–50 cm right of head, ear height', bassCluster: false },
  ],
  wide: [
    { label: 'MLP', note: 'Main listening position, ear height', isMlp: true, bassCluster: true },
    { label: 'wide L', note: '40–50 cm left of head, ear height', bassCluster: false },
    { label: 'wide R', note: '40–50 cm right of head, ear height', bassCluster: false },
    { label: 'wide front', note: '40–50 cm in front of head, ear height', bassCluster: false },
    { label: 'wide back', note: '40–50 cm behind head, ear height', bassCluster: false },
  ],
};

export function makePositions(pattern = 'cluster-wide') {
  return PATTERNS[pattern].map((p, i) => ({ id: `P${i + 1}`, label: p.label, order: i, weight: 1, bassCluster: !!p.bassCluster,
    isMlp: !!p.isMlp, excluded: false, patternSlot: i, note: p.note }));
}

const GRADE = { good: { glyph: '●', cls: 'ok', text: 'good' }, ok: { glyph: '◐', cls: 'warn', text: 'usable' },
  weak: { glyph: '○', cls: 'error', text: 'poor' }, unusable: { glyph: '✕', cls: 'error', text: 'no signal' } };
/** D-047: the engine could not prove the take slip-free (analysis.verification 'unverified'). */
export const isUnverified = (m) => !!m && (m.verification === 'unverified' || m.analysis?.verification === 'unverified');

/** Plain-language verification reasons (AE): 'single-block' → "only one block measured", slip checks → "too noisy …". */
export function verificationReasonText(reasons = []) {
  const T = { 'single-block': 'only one block measured', 'slip-detection-unreliable:E-26': 'too noisy to check for a lost sample',
    'slip-detection-unreliable:E-26b': 'too noisy to check the timing between segments', 'position-check-missing': 'the position check couldn\'t be completed' };
  return [...new Set((reasons || []).map((r) => T[r] || (String(r).startsWith('slip-detection-unreliable') ? 'too noisy to check for a lost sample' : String(r))))].join('; ');
}

export const gradeInfo = (g) => GRADE[g] || { glyph: '—', cls: 'none', text: 'not measured' };

const GRADE_ORDER = ['unusable', 'weak', 'ok', 'good'];
const worstChannel = (m) => (m.channels || []).reduce((w, c) => (w === null || GRADE_ORDER.indexOf(c.quality?.grade) < GRADE_ORDER.indexOf(w.quality?.grade) ? c : w), null);

/** Learning-mode verdict line for a run (ux-spec §3.6). `nameOf(ch)` gives the channel's display name. */
export function runVerdict(m, nameOf = (c) => c.role) {
  if (m.status === 'invalid') return 'Poor: measure this position again; the run is invalid.';
  const worst = worstChannel(m);
  const g = worst?.quality?.grade;
  if (g === 'good') return 'Good: clean enough for the design.';
  if (g === 'ok') return `Usable: fine, but ${nameOf(worst)} is a bit noisy in its band.`;
  return 'Poor: measure this position again; raise the level by 6 dB.';
}

/**
 * UX §14 P1-6: the compact "Last run" card that stays after Keep / auto-keep (display only, kept in memory).
 * `Last run P1: good · Q10 61 / 60 / 57 · drift 8.0 ppm`
 */
export function lastRunSummary(m, nameOf = (c) => c.role) {
  const worst = worstChannel(m);
  return {
    measurementId: m.id, positionId: m.positionId, status: m.status, unverified: isUnverified(m),
    grade: m.status === 'invalid' ? null : (worst?.quality?.grade ?? null),
    q10: (m.channels || []).map((c) => ({ name: nameOf(c), q10Db: Number.isFinite(c.quality?.q10Db) ? c.quality.q10Db : null })),
    driftPpm: Number.isFinite(m.analysis?.driftPpm) ? m.analysis.driftPpm : null,
    verdict: runVerdict(m, nameOf),
  };
}

/** Small summary kept in app state (architecture §5.2: big arrays stay in IDB). */
export function summarize(m) {
  return {
    id: m.id, positionId: m.positionId, createdAt: m.createdAt, status: m.status, sampleRate: m.sampleRate, source: m.source,
    take: Number.isInteger(m.take) && m.take >= 1 ? m.take : 1,   // US-011: read-time default (stored records without take = take 1)
    // D-047 + the fields contracts takeState needs (rate, driver/out per channel, the recorded chain gains)
    verification: m.analysis?.verification ?? null, verificationReasons: m.analysis?.verificationReasons ?? [],
    plan: m.plan ? { stimulusVersion: m.plan.stimulusVersion ?? null, channels: (m.plan.channels || []).map((c) => ({ out: c.out, chainGainDb: c.chainGainDb })) } : null,
    engineVersion: m.analysis?.engineVersion ?? null, driftPpm: m.analysis?.driftPpm ?? null,
    pinned: !!m.pinned, hasRecording: !!m.recording,   // US-011: Pin take keeps the raw recording of a superseded take
    channels: (m.channels || []).map((c) => ({ out: c.out, role: c.role, kind: c.kind, grade: c.quality?.grade ?? null, q10Db: c.quality?.q10Db ?? null,
      usefulBandHz: c.quality?.usefulBandHz ?? null, tPeakS: c.tPeakS ?? null, ...(c.driverId !== undefined ? { driverId: c.driverId } : {}) })),
  };
}

/**
 * Lag spread in samples (max − min of the per-block lags). The engine's own lagSpreadSamples wins when present: null there
 * means the single blocks were too weak to time (E-v1.129, a noisy room) → shown as '—', never a number, no grade cap.
 */
export function lagSpread(ch) {
  if (ch && Object.hasOwn(ch, 'lagSpreadSamples')) return Number.isFinite(ch.lagSpreadSamples) ? ch.lagSpreadSamples : null;
  const l = ch && ch.lagPerBlockSamples;
  if (!l || !l.length) return null;
  // E-37a v1.129: untimeable blocks are NaN; fewer than 2 timed blocks → no spread (never −Infinity or a fake 0)
  let lo = Infinity, hi = -Infinity, n = 0;
  for (const v of l) { if (!Number.isFinite(v)) continue; n++; if (v < lo) lo = v; if (v > hi) hi = v; }
  return n >= 2 ? hi - lo : null;
}

/** One-line likely cause for a poor run (ux-spec §1.5). */
export function likelyCause(m) {
  const errs = m.analysis?.errors || [];
  if (m.capture?.clipped || errs.includes('input-clipping')) return 'Clipping → lower level by 6 dB';
  if (errs.includes('clock-discontinuity')) return 'Clock discontinuity (dropped/inserted samples) → Redo';
  if (errs.includes('no-signal')) return 'No signal at the mic → check routing, amp and mute';
  const bad = (m.channels || []).filter((c) => c.quality && (c.quality.grade === 'weak' || c.quality.grade === 'unusable'));
  if (!bad.length) return null;
  const c = bad[0];
  if (c.quality.grade === 'unusable') return `No arrival on ${c.role} → check routing/amp`;
  return c.kind === 'sub' ? `${c.role} SNR low in its band → raise level or add blocks` : `${c.role} SNR low → raise level or add blocks`;
}

export const LADDER_REQUIRED = 'Run the level ladder first (Setup → Safety & level).';

/**
 * UI mirror of the engine's ladder checks (ladder.js checkRun + per-channel rules) for display and the disabled reason.
 * The engine stays the guard (adapter.play re-checks the handle). cur = { handle, token, summary, atMs } from the ladder
 * service. Returns { state: 'ok' | 'none' | 'stale', what }.
 */
/** Engine `what` → the short "what changed" for the chip ("trim of output 2 changed since the ladder" → "trim of output 2 changed"). */
export function shortWhat(w) {
  const s = String(w || 'setup changed');
  if (/another audio session|reopen/.test(s)) return 'audio was reopened';
  return s.replace(/ since the ladder$/, '').replace(/: run it again$/, '').replace(/^output (\d+) was not part of the ladder$/, 'output $1 not in the ladder');
}

// owner 2026-12-25 (BUG-104): the ladder has no age limit; it stays valid for the audio session
/** ux-spec §5.6 ladder-stale reason; v1.216b: audio closed (not reopened) asks to reopen it first. */
export function ladderStaleReason(what) {
  return what === 'audio was closed'
    ? 'Level ladder out of date (audio was closed). Reopen audio, then repeat it before measuring.'
    : `Level ladder out of date (${what}). Repeat it before measuring.`;
}

export function ladderValidity(cur, raw, plan) {
  if (!cur || !cur.handle) return { state: 'none' };
  if (cur.invalidatedBy === 'watchdog') return { state: 'stale', what: 'acoustic watchdog tripped' };
  if (raw && raw.sessionToken !== undefined && raw.sessionToken !== cur.token) return { state: 'stale', what: 'audio was reopened' };
  // ux-spec v1.216b: the ladder service's own close mark, while that audio session isn't reopened
  if (cur.invalidatedBy === 'audio closed') return { state: 'stale', what: 'audio was closed' };
  const sum = cur.summary || {};
  if (raw && typeof raw.deviceKey === 'function' && sum.deviceKey && raw.deviceKey() !== sum.deviceKey) return { state: 'stale', what: 'audio device changed' };
  if (plan && sum.sampleRate && plan.sampleRate !== sum.sampleRate) return { state: 'stale', what: 'sample rate changed' };
  if (raw && raw.governor && cur.policy && raw.governor.policy !== cur.policy) return { state: 'stale', what: 'safety policy changed' };
  for (const ch of plan ? plan.channels : []) {
    const c = sum.channels ? sum.channels[ch.out] : null;
    if (!c) return { state: 'stale', what: `output ${ch.out + 1} not in the ladder` };
    // AE E-90 v1.56 / ux-spec v1.72 §5.6: only a RAISED trim makes the ladder stale; lowering keeps it valid
    if ((ch.trimDb ?? 0) > (c.trimDb ?? 0) + 1e-9) return { state: 'stale', what: `trim of output ${ch.out + 1} raised` };
    if ((c.stimulusHpHz ?? null) !== (ch.stimulusHpHz ?? null)) return { state: 'stale', what: `protection high-pass of output ${ch.out + 1} changed` };
    if (c.kind && ch.kind && c.kind !== ch.kind) return { state: 'stale', what: `kind of output ${ch.out + 1} changed` };
  }
  return { state: 'ok' };
}

/**
 * Plan channels from the setup. RT-1: each names its driver; the governor checks it against its topology. A legacy
 * session uses legacyDriverId, the same id as the arm topology and the design params (topologyFromChannels).
 */
export function planChannels(setup) {
  const chans = setup.channels || [];
  return chans.map((c) => ({ out: c.out, role: c.role, kind: c.kind, trimDb: c.trimDb || 0, driverId: c.driverId || legacyDriverId(c),
    ...(c.stimulusHpHz != null ? { stimulusHpHz: c.stimulusHpHz } : {}) }));
}

export function createMeasureService({ store, audio, db, toast, getEngine, getLadder = null, newId = () => globalThis.crypto.randomUUID() }) {
  let run = null;               // { ctl, positionId, handle }
  // BUG-114: a run the app stopped for safety (watchdog, backstop, device, hidden tab): its late engine result still lands
  // as the visible failure of that position (never dropped). A user STOP (button, Esc, …) discards the run as before.
  let safetyStopped = null;     // { ctl, positionId }
  let autoKeepTimer = 0;
  let client = null;

  const get = () => store.get();
  const setMeasure = (fn) => store.set((s) => ({ ...s, measure: fn(s.measure) }));
  const setMonitor = (fn) => setMeasure((m) => ({ ...m, monitor: fn(m.monitor || emptyMonitor()) }));
  const emptyMonitor = () => ({ stimulus: null, grid: null, blocks: [], driftPpm: null, startedAt: Date.now(), stopped: false });
  const posLabel = (id) => id;

  audio.onStop((reason, _had, detail) => {
    const ph = get().measure.phase;
    if (!run || !(ph === 'countdown' || ph === 'playing' || ph === 'analysing')) return;
    const r = run; run = null;
    r.ctl.abort();
    const safety = SAFETY_STOP_REASONS.has(reason);
    safetyStopped = safety ? { ctl: r.ctl, positionId: r.positionId } : null;
    // BUG-114: a safety stop shows its failure at once (the engine's own reason replaces it when its result arrives)
    const errNow = safety && detail && detail.code ? { code: detail.code, message: null } : null;   // the view words the code
    setMeasure((m) => ({ ...m, phase: 'idle', progress: null, monitor: m.monitor ? { ...m.monitor, stopped: true } : null,
      ...(errNow ? { errors: { ...m.errors, [r.positionId]: errNow } } : {}) }));
    const word = ph === 'analysing' ? 'cancelled' : 'stopped';
    if (reason === 'hidden') store.set((s) => setIn(s, ['ui', 'banner'], { kind: 'warn', text: `Output stopped because the tab was hidden — measurement ${posLabel(r.positionId)} discarded.` }));
    else if (reason === 'device') store.set((s) => setIn(s, ['ui', 'banner'], { kind: 'error', text: `Output device lost — output stopped, measurement ${posLabel(r.positionId)} discarded.` }));
    else toast(`Measurement ${posLabel(r.positionId)} ${word} — nothing saved`);
  });

  /** Build the plan from the session (engine buildPlan validates it under the active policy). */
  function planFor(eng) {
    const s = get().session, a = get().audio;
    return eng.buildPlan({
      sampleRate: a.openInfo.sampleRate,
      blocks: s.setup.blocks,
      levelDbfsRms: s.setup.levelDbfsRms,
      channels: planChannels(s.setup),
      timingRef: { out: s.setup.timingRefOut ?? s.setup.channels.find((c) => c.kind === 'main')?.out },
    }, { policy: audio.adapter.governor.policy });
  }

  /** Planned playback duration in s (for the start-button label), or null if no plan can be built yet. */
  async function plannedDurationS() {
    const eng = await getEngine();
    if (!eng || get().audio.status !== 'open') return null;
    try {
      const p = planFor(eng); const tl = eng.timeline(p);
      // E-70/E-70a: the preamble exactly as the governor will play it (strict/atRig, RA-7 sum floor, ladder confirmations)
      // from the engine (worker-engine plannedPreamble); the UI computes no level or length itself
      const raw = audio.adapter && audio.adapter.raw;
      const lad = getLadder ? getLadder() : null;
      const pre = typeof eng.plannedPreamble === 'function' && raw ? eng.plannedPreamble({ adapter: raw, ladder: lad && lad.handle ? lad.handle : null, plan: p }).preambleS : 0;
      return pre + tl.recFrames / p.sampleRate;
    } catch { return null; }
  }

  /**
   * Level-ladder state for this plan (E-14b, WD-1, ux-spec §5.6): 'ok' (+ the engine handle) | 'none' | 'stale' (+ what changed).
   * The handle lives in memory only (bound to the audio session); the engine re-checks everything inside play().
   */
  function ladderState(eng, plan) {
    const cur = getLadder ? getLadder() : null;
    const raw = audio.adapter && audio.adapter.raw;
    // the engine's own check (same code path as play()) when available; the UI mirror only as a fallback
    let v;
    if (cur && cur.handle && typeof eng.ladderCheck === 'function' && raw && !cur.invalidatedBy) {
      const c = eng.ladderCheck(cur.handle, plan, raw);
      v = c.ok ? { state: 'ok' } : c.code === 'ladder-required' ? { state: 'none' } : { state: 'stale', what: shortWhat(c.what) };
    } else v = ladderValidity(cur, raw, plan);
    if (v.state === 'ok') return { state: 'ok', handle: cur.handle, at: cur.atMs ? new Date(cur.atMs).toISOString() : cur.summary?.at };   // UI wall clock (the summary's time can be the sim clock)
    // BUG-088 (ux-spec v1.123): a valid ladder that didn't include some of this run's speakers names them
    const ladderChans = cur && cur.summary && cur.summary.channels ? cur.summary.channels : null;
    if (ladderChans && !cur.invalidatedBy) {
      const names = plan.channels.filter((c) => !ladderChans[c.out]).map((c) => ((get().session?.setup?.channels || []).find((x) => x.out === c.out) || {}).name || `output ${c.out + 1}`);
      if (names.length) return { state: 'stale', code: 'ladder-missing-speaker', what: 'speaker not in the ladder', reason: ladderMissingText(names) };
    }
    if (v.state === 'none') return { state: 'none', code: 'ladder-required', reason: LADDER_REQUIRED };
    return { state: 'stale', code: 'ladder-stale', what: v.what, reason: ladderStaleReason(v.what) };
  }

  /** Ladder state for the views (null while the engine or the audio isn't ready). */
  async function ladderStatus() {
    const eng = await getEngine();
    if (!eng || !eng.runLevelLadder || get().audio.status !== 'open') return null;
    try { return ladderState(eng, planFor(eng)); } catch { return null; }
  }

  async function start(positionId) {
    const s = get().session;
    const outs = s.setup.channels.map((c) => c.out);
    const why = audio.blockReason({ outs, kind: 'measure' });
    if (why) return { ok: false, reason: why };
    const pend = get().measure.phase === 'review' ? get().measure.pendingResult : null;
    if (pend) await keep({ pendingHint: true });
    const eng = await getEngine();
    if (!eng || !audio.adapter.raw) return { ok: false, reason: "The measurement engine didn't load. Reload the page (Shift+Reload); if it stays, the banner above says why." };
    let plan;
    try { plan = planFor(eng); } catch (e) { return { ok: false, reason: e.message }; }
    // E-14b: no run without a valid level ladder (after the safety check and the policy, ux-spec §5.6)
    const lad = ladderState(eng, plan);
    if (lad.state !== 'ok') return { ok: false, reason: lad.reason, code: lad.code };
    clearTimeout(autoKeepTimer);
    const delay = get().measure.startDelayS || 0;
    setMeasure((m) => ({ ...m, activePositionId: positionId, monitor: emptyMonitor(), lastRun: null, errors: { ...m.errors, [positionId]: null } }));
    const ctl = new AbortController();
    run = { ctl, positionId };
    const go = () => { if (run && run.ctl === ctl) execute(eng, plan, positionId, ctl, lad.handle); };
    if (delay > 0) {
      setMeasure((m) => ({ ...m, phase: 'countdown', countdownEndsAt: Date.now() + delay * 1000 }));
      audio.countdown(delay, `Measure ${positionId}`, go);
    } else go();
    return { ok: true };
  }

  async function execute(eng, plan, positionId, ctl, ladder) {
    const tl = eng.timeline(plan), s = get().session;
    const playS = tl.playFrames / plan.sampleRate, recS = tl.recFrames / plan.sampleRate;
    if (!client) client = eng.createEngineClient({ mode: typeof Worker === 'function' ? 'worker' : 'inline' });
    // BUG-108: the backstop covers the engine's strictRamp preamble (planned by its own rule; re-armed from its first progress)
    const preS = plannedPreambleS(eng, { adapter: audio.adapter.raw, ladder, plan });
    let rearmed = false;
    const handle = audio.beginExternal({ kind: 'measure', label: `Measure ${positionId}`, outs: plan.channels.map((c) => c.out),
      levelDbfs: plan.levelDbfsRms, ...runWindow(tl, plan.sampleRate, preS) }, () => ctl.abort());
    if (run && run.ctl === ctl) run.handle = handle;
    setMeasure((m) => ({ ...m, phase: 'playing', progress: { elapsedS: 0, totalS: recS, playS, blocks: plan.blocks, M: plan.hadamardOrder, segS: tl.segSamples / plan.sampleRate, prerollS: tl.preroll / plan.sampleRate } }));
    let m;
    const runMax = Math.max(...plan.channels.map((c) => plan.levelDbfsRms + (c.trimDb ?? 0)));
    try {
      if (audio.useChainCheck) audio.useChainCheck(runMax);   // D-056 (b): the operator check is used by this start (even a refused one)
      m = await eng.runMeasurement({ adapter: audio.adapter.raw, client, plan, signal: ctl.signal, ladder,
        // E-94 (worker-engine): the take at the level-check spot gets the tight 3 dB + e(Z) position tolerance; the ladder
        // runs at the MLP and its handle is valid only in this audio session (the engine refuses others), so: the MLP
        meta: { sessionId: s.id, positionId, micCalId: s.setup.micCalId, atLadderPosition: atLadderPosition(s, positionId) },
        onProgress: (p) => {
          if (!run || run.ctl !== ctl) return;
          // D-040 interim contract (architecture §3.4): display only, never stored
          if (p.type === 'prepare') { setMonitor((mo) => ({ ...mo, stimulus: p.stimulusSpectrum })); return; }
          if (p.type === 'block') {
            setMonitor((mo) => ({ ...mo, grid: p.grid?.fHz ? p.grid.fHz : mo.grid, driftPpm: p.driftPpm ?? mo.driftPpm, ambient: p.ambientSpectrum || mo.ambient || null,
              blocks: [...mo.blocks, { block: p.block, blocks: p.blocks, status: p.status, perDriver: p.perDriver, at: Date.now() }] }));
            return;
          }
          if (p.type === 'done') return;
          if (p.phase === 'playing' && !rearmed) { rearmed = true; const w = rearmFromProgress(p, tl, plan.sampleRate, preS); if (w && handle.active()) handle.extendTo(w.outputEndsS, w.durationS); }
          if (p.phase === 'playing') setMeasure((x) => ({ ...x, progress: { ...x.progress, elapsedS: p.elapsedS, totalS: p.totalS } }));
          if (p.phase === 'analysing') { if (handle.active()) handle.end(); setMeasure((x) => (x.phase === 'analysing' ? x : { ...x, phase: 'analysing' })); }
        } });
    } catch (e) {
      if (handle.active()) handle.end();
      if (landSafetyStopped(ctl, positionId, { code: e.code || 'error', message: safetyCodeText(e.code, e) || e.message })) return;
      if (!run || run.ctl !== ctl) return;   // already discarded by STOP
      run = null;
      setMeasure((x) => ({ ...x, phase: 'idle', progress: null, errors: { ...x.errors, [positionId]: { code: e.code || 'error', message: safetyCodeText(e.code, e) || e.message, ...(e.details ? { details: e.details } : {}) } } }));
      return;
    }
    if (handle.active()) handle.end();
    if (m && m.status === 'aborted' && landSafetyStopped(ctl, positionId, { code: m.analysis?.errors?.[0] || 'aborted', message: m.analysis?.errorMessages?.[0] || null })) return;
    if (!run || run.ctl !== ctl) return;     // discarded meanwhile
    run = null;
    if (m.status === 'aborted') {
      const code = m.analysis?.errors?.[0] || 'aborted';
      setMeasure((x) => ({ ...x, phase: 'idle', progress: null, errors: { ...x.errors, [positionId]: { code, message: m.analysis?.errorMessages?.[0] || code } } }));
      toast(`Measurement ${positionId} stopped — nothing saved`);
      return;
    }
    toReview(m);
  }

  /** A finished take → the result card (any method: Hadamard here, a continuous take from services/cont.js). */
  function toReview(m) {
    m.id = m.id || newId();
    // team-lead 2026-12-26: an unverified take is auto-kept like any good one (a warning never stops the next step)
    const allGood = m.status === 'ok' && m.channels.every((c) => c.quality?.grade === 'good');
    const autoKeepAt = allGood ? Date.now() + AUTO_KEEP_S * 1000 : null;
    setMeasure((x) => ({ ...x, phase: 'review', progress: null, pendingResult: { measurement: m, autoKeepAt } }));
    store.set((st) => setIn(st, ['ui', 'lastDriftPpm'], m.analysis?.driftPpm ?? null));
    if (autoKeepAt) autoKeepTimer = setTimeout(() => { if (get().measure.pendingResult?.measurement === m) keep(); }, AUTO_KEEP_S * 1000);
  }

  /** BUG-114: the engine's result for a run stopped for safety → that position's failure (if nothing newer started). */
  function landSafetyStopped(ctl, positionId, err) {
    if (!safetyStopped || safetyStopped.ctl !== ctl) return false;
    safetyStopped = null;
    if (run) return true;   // a newer run is going: its state wins
    // the engine's generic 'aborted' (our own abort of its signal) never replaces the safety stop's own reason
    const e = { code: err.code, message: err.message || null };
    setMeasure((x) => {
      const keep = err.code === 'aborted' && x.errors && x.errors[positionId];
      return { ...x, ...(x.phase === 'countdown' || x.phase === 'playing' || x.phase === 'analysing' ? { phase: 'idle', progress: null } : {}), errors: { ...x.errors, [positionId]: keep ? x.errors[positionId] : e } };
    });
    return true;
  }

  function cancelAutoKeep() {
    clearTimeout(autoKeepTimer);
    setMeasure((x) => (x.pendingResult && x.pendingResult.autoKeepAt ? { ...x, pendingResult: { ...x.pendingResult, autoKeepAt: null } } : x));
  }

  async function keep({ pendingHint = false } = {}) {
    clearTimeout(autoKeepTimer);
    const pr = get().measure.pendingResult;
    if (!pr) return;
    const record = pr.measurement.status === 'invalid';   // team-lead 2026-12-26: kept as a record only
    const prevActive = activeTakeMap(get().session, get().measurements)[pr.measurement.positionId] || null;
    // US-011: a re-measure never replaces: the new run becomes take n+1 and the position's active take; older takes stay
    const take = nextTakeNumber(get().measurements, pr.measurement.positionId);
    const m = { ...pr.measurement, take };
    // US-011 new-take checks against the position's active take (nothing is refused; notes only)
    const prevId = (get().session.positions.find((p) => p.id === m.positionId) || {}).activeTakeId || null;
    let checks = [];
    try { const prev = prevId && db ? await db.measurements.get(prevId) : null; checks = prev ? newTakeChecks(m, prev) : []; } catch { checks = []; }
    if (db) await db.measurements.put(m);
    // D-039 §6: the raw recordings of superseded takes go (results stay), unless pinned
    const dropIds = record ? [] : rawDropCandidates({ ...get().measurements, [m.id]: { ...summarize(m) } }, m.positionId, m.id);
    const dropped = [];
    for (const id of dropIds) {
      try { const rec = db ? await db.measurements.get(id) : null; if (rec && rec.recording && !rec.pinned) { await db.measurements.put({ ...rec, recording: null }); dropped.push(id); } } catch { /* keep the raw data on any error */ }
    }
    store.set((st) => {
      const sess = st.session;
      const measurementIds = [...sess.measurementIds.filter((id) => id !== m.id), m.id];
      const measurements = { ...st.measurements, [m.id]: summarize(m) };
      for (const id of dropped) if (measurements[id]) measurements[id] = { ...measurements[id], hasRecording: false };
      const positions = sess.positions.map((p) => (p.id !== m.positionId ? p : record ? (prevActive && !p.activeTakeId ? { ...p, activeTakeId: prevActive } : p) : { ...p, activeTakeId: m.id }));
      const nameOf = (c) => (sess.setup.channels.find((x) => x.out === c.out) || {}).name || c.role;
      return { ...st, measurements, measure: { ...st.measure, phase: 'idle', pendingResult: null, monitor: null, lastRun: lastRunSummary(m, nameOf), takeChecks: { ...(st.measure.takeChecks || {}), [m.positionId]: checks }, activePositionId: nextPosition(sess, measurements, m.positionId) },
        session: { ...sess, positions, measurementIds, updatedAt: new Date().toISOString() } };
    });
    toast(keptToastText(m.positionId, { take, record, pendingHint }));
  }

  /** US-011 Pin take: keep (or let go) the raw recording of this take when a newer one replaces it. */
  async function pinTake(id, on) {
    const rec = db ? await db.measurements.get(id) : null;
    if (!rec) return { ok: false, reason: 'Take not found.' };
    await db.measurements.put({ ...rec, pinned: !!on });
    store.set((st) => (st.measurements[id] ? { ...st, measurements: { ...st.measurements, [id]: { ...st.measurements[id], pinned: !!on } } } : st));
    return { ok: true };
  }

  function redo() {
    clearTimeout(autoKeepTimer);
    const pr = get().measure.pendingResult;
    setMeasure((x) => ({ ...x, phase: 'idle', pendingResult: null, monitor: null, activePositionId: pr ? pr.measurement.positionId : x.activePositionId }));
  }

  function discard() {
    clearTimeout(autoKeepTimer);
    const pr = get().measure.pendingResult;
    setMeasure((x) => ({ ...x, phase: 'idle', pendingResult: null, monitor: null }));
    if (pr) toast(`Measurement ${pr.measurement.positionId} discarded`);
  }

  /** The engine client (created once; also used by a continuous take's Finish). */
  async function engineClient() { const eng = await getEngine(); if (!client && eng && eng.createEngineClient) client = eng.createEngineClient({ mode: typeof Worker === 'function' ? 'worker' : 'inline' }); return client; }

  return { engineClient, toReview, start, keep, redo, discard, pinTake, cancelAutoKeep, plannedDurationS, planFor, ladderStatus, ladderState: (eng, plan) => ladderState(eng, plan) };
}

/** Next position to measure: first non-excluded position without a kept measurement after `after`, else first missing. */
export function nextPosition(session, measurements, after = null) {
  const done = new Set(Object.values(measurements).map((m) => m.positionId));
  const list = [...session.positions].sort((a, b) => a.order - b.order).filter((p) => !p.excluded);
  const i = after ? list.findIndex((p) => p.id === after) : -1;
  const rest = [...list.slice(i + 1), ...list.slice(0, i + 1)];
  return (rest.find((p) => !done.has(p.id)) || list.find((p) => p.id === after) || list[0] || {}).id ?? null;
}

// ---------------------------------------------------------------------------------------------------- run monitor (D-040)

/** Label per driver after a block (ux-spec §11.3 table). */
export function interimLabel(ev, B) {
  const d = ev.deltaDb;
  if (!Number.isFinite(d)) return { key: 'preliminary', text: `preliminary (block ${ev.block}/${B})`, cls: 'none', alpha: 0.8 };
  if (d > 1) return { key: 'unsettled', text: `unsettled (Δ ${d.toFixed(1)} dB)`, cls: 'warn', alpha: 0.8 };
  if (d <= 0.2) return { key: 'stable', text: 'stable (Δ ≤ 0.2 dB)', cls: 'ok', alpha: 1 };
  return { key: 'converging', text: `converging (Δ ${d.toFixed(1)} dB)`, cls: 'none', alpha: 0.8 };
}

/** Q10 trend against the expectation (≈ +3 dB from 1→2 blocks, ≈ +1.8 dB from 2→3; ux-spec §11.4). */
export function q10Trend(prev, cur, block) {
  if (!Number.isFinite(prev) || !Number.isFinite(cur) || block < 2) return null;
  const expected = 10 * Math.log10(block / (block - 1));
  const gain = cur - prev;
  if (gain < -0.5) return { arrow: '↘', hint: 'Q10 fell: a disturbance during this block?' };
  if (gain < expected * 0.4) return { arrow: '→', hint: 'Less gain than expected: non-stationary noise?' };
  return { arrow: '↗', hint: `As expected (≈ +${expected.toFixed(1)} dB)` };
}

/** ETA until the first separated result (ux-spec §11.3): pre-roll + one Hadamard cycle (+ latency margin). */
export function firstResultEtaS(progress, nDrivers) {
  if (!progress) return null;
  const until = progress.prerollS + (nDrivers === 1 ? progress.segS : progress.M * progress.segS) + 0.3;
  return Math.max(0, until - (progress.elapsedS || 0));
}

/** ux-spec v1.103 §1.5 "Position sequence (M3)": a take needs a redo when it's invalid or any driver is poor / no signal. */
export function takeNeedsRedo(m) {
  return !!m && (m.status === 'invalid' || (m.channels || []).some((c) => c.grade === 'weak' || c.grade === 'unusable'));
}
/**
 * Sequence state over the non-excluded positions, from the ACTIVE take per position (US-011):
 * { k, N, redo, all, progress } — progress = "{k} of {N} positions measured[ · {j} need a redo]".
 */
export function positionSequence(positions = [], activeByPos = {}) {
  const live = positions.filter((p) => !p.excluded);
  const N = live.length, measured = live.filter((p) => activeByPos[p.id]);
  const k = measured.length, redo = measured.filter((p) => takeNeedsRedo(activeByPos[p.id])).length;
  return { k, N, redo, all: N > 0 && k === N,
    progress: N ? `${k} of ${N} positions measured${redo ? ` · ${redo} need a redo` : ''}` : null };
}
export const sequenceNextText = (p) => ({ heading: `Next: ${p.id} — ${p.note || p.label}`, body: `Move the mic to ${p.id}, keep it pointing the same way, then press Measure ${p.id}.`,
  confirm: `Mic at ${p.id} and nobody touching it? Then press Measure ${p.id}.` });
export const sequenceDoneText = (seq) => `All ${seq.N} positions measured.${seq.redo ? ` ${seq.redo} need a redo.` : ''}`;

/** E-94: true only for the main listening position (where the level ladder runs); every other position gets 10 dB. */
export function atLadderPosition(session, positionId) {
  const p = session && (session.positions || []).find((x) => x.id === positionId);
  return !!(p && p.isMlp);
}

/** BUG-088 (ux-spec v1.123 §5.6): "Run the level ladder for {driver} first." (several: joined with commas and "and"). */
export function ladderMissingText(names) {
  const n = names.filter(Boolean);
  const list = n.length <= 1 ? (n[0] || 'this speaker') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
  return `Run the level ladder for ${list} first.`;
}

/** ux-spec v1.194 §10.3.2 / §13: the Keep toast; pendingHint = the next start kept it; record = an invalid run. */
export function keptToastText(pid, { take = 1, record = false, pendingHint = false } = {}) {
  if (record) return `Kept ${pid} as a record (invalid, no curves).`;
  const base = take > 1 ? `Kept ${pid} (take ${take}, now active)` : `Kept ${pid}`;
  return pendingHint ? `${base}. Delete it in its ⋯ menu if you don't want it.` : base;
}
