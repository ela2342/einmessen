// runMeasurement (architecture §3.4, engine-spec §1.3/§2.1/E-14): play + capture + analyse orchestration with abort.
// Works with any adapter (sim, webaudio) and any engine client (worker, inline). Capture chunks travel adapter →
// MessagePort → engine (worker), never through a buffer on the main thread.

import { SafetyError } from './io/adapter.js';
import { isLadderHandle, plannedPreamble, measurementReference } from './ladder.js';
import { startPositionWatch, chainChangedCheck } from './position-watch.js';
import { COHERENT_TRIP_REASONS } from './io/gate-constants.js';
import { timeline } from './stimulus.js';
import { tEvent } from './telemetry-bus.js';
import { measurementSummary } from './measurement-summary.js';
import { stimulusSpectrum } from './interim.js';

const WATCH_SETTLE_MS = 5000;   // the bounded wait for the position watch after the analysis

const abortedMeasurement = (plan, code, message, meta) => ({
  schemaVersion: 1, id: meta.id ?? null, sessionId: meta.sessionId ?? null, positionId: meta.positionId ?? null,
  createdAt: new Date().toISOString(), source: meta.source ?? 'einmessen', status: 'aborted', sampleRate: plan.sampleRate,
  plan, analysis: { engineVersion: null, warnings: [], errors: [code], errorMessages: [message] }, capture: meta.capture ?? null,
  micCalId: meta.micCalId ?? null, timeRefS: null, recording: null, channels: [],
});

/**
 * @param {{ adapter, client, plan, signal?: AbortSignal, onProgress?: (p) => void,
 *           meta?: { sessionId, positionId, micCalId, source }, testHooks?, interim?: boolean (default true),
 *           ladder: the handle from runLevelLadder (required; WD-1, E-14b) }} a
 * Progress: { phase: 'prepare'|'playing'|'analysing'|'done', … } plus the D-040 interim contract (architecture §3.4):
 * { type: 'prepare', stimulusSpectrum }, { type: 'block', block, blocks, status, grid?, perDriver, driftPpm },
 * { type: 'done', measurement }. Keys of stimulusSpectrum/perDriver: output index as string (until drivers land).
 * @returns {Promise<Measurement>}  status 'ok' | 'invalid' | 'aborted' (aborted runs are never analysed, E-14)
 */
const sessionIds = new WeakMap();
/** A stable random id per adapter session token (US-011: takes from different audio sessions → info). */
function audioSessionIdOf(token) {
  if (!token || typeof token !== 'object') return null;
  if (!sessionIds.has(token)) sessionIds.set(token, `as-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
  return sessionIds.get(token);
}

export async function runMeasurement({ adapter, client, plan, signal, onProgress = () => {}, meta = {}, testHooks, interim = true, ladder }) {
  const fs = plan.sampleRate, tl = timeline(plan);
  const info = adapter.openInfo;
  if (!info) throw new Error('runMeasurement: adapter not open');
  if (info.sampleRate !== plan.sampleRate)
    throw Object.assign(new Error(`plan at ${plan.sampleRate} Hz, device at ${info.sampleRate} Hz (D-035: measure at the device rate)`), { code: 'sample-rate' });
  const capMeta = { inputLabel: info.inputLabel, outputLabel: info.outputLabel, inputSettings: info.inputSettings,
                    baseLatencyS: info.baseLatencyS, outputLatencyS: info.outputLatencyS,
                    browser: typeof navigator !== 'undefined' ? navigator.userAgent : `node ${globalThis.process?.version ?? ''}`,
                    audioSessionId: audioSessionIdOf(adapter.sessionToken) };   // US-011 take info: same audio session?
  const fullMeta = { ...meta, capture: capMeta, capDbfsRms: adapter.governor.capDbfsRms, policyKind: adapter.governor.policy.kind,
                     source: meta.source ?? (adapter.kind === 'sim' ? 'sim' : 'einmessen') };
  // E-14b / WD-1: refuse before any capture/playback starts (the full check runs in adapter.play on the regenerated plan)
  if (!ladder) throw new SafetyError('ladder-required', 'a measurement needs the level ladder of this audio session (E-14b c)');
  if (!isLadderHandle(ladder)) throw new SafetyError('ladder-untrusted', 'not an engine-issued ladder handle');
  onProgress({ phase: 'prepare' });
  // BUG-095 (worker-live, 974c842: 60 % of the remaining start task — channelStimulus' FFT per channel): the interim display's
  // stimulus spectrum is computed in the engine worker and reported when it arrives (display only; never delays the start).
  // A client without the op (old inline tests) computes it here, as before.
  let runOver = false;                                                 // no late 'prepare' after the run's end
  if (interim) {
    if (client.stimulusSpectrum) client.stimulusSpectrum(plan).then((sp) => { if (!runOver) try { onProgress({ type: 'prepare', stimulusSpectrum: sp }); } catch { /* display only */ } }, () => {});
    else onProgress({ type: 'prepare', stimulusSpectrum: stimulusSpectrum(plan) });
  }
  // BUG-095 (B) (team-lead: "never materialise the plan"): the caller passes the plan only; the governor builds its layouts
  // and checks them, the adapter plays exactly those, and the position and chain checks read them back from the playback
  const program = { provenance: { kind: 'plan', plan } };
  const levelDbfsRms = Object.fromEntries(plan.channels.map((ch) => [ch.out, plan.levelDbfsRms + (ch.trimDb ?? 0)]));
  const playedView = (pb) => ({ sampleRate: plan.sampleRate, periodSamples: plan.periodSamples, playFrames: tl.playFrames, levelDbfsRms,
                                layouts: pb.layouts, preambleFrames: pb.preambleFrames ?? 0 });
  let played = null;
  if (signal?.aborted) { runOver = true; return abortedMeasurement(plan, 'aborted', 'aborted before start', fullMeta); }

  // E-18 timeline: t0 = now + 0.3 s + pre-roll (frame-exact); capture from t0 − pre-roll to t0 + play + post-roll.
  // E-70 (strictRamp): the governor may put a preamble (P frames of the plan's own periodic sequence, ramped from −50 dBFS)
  // before segment 0: the program starts at t0, segment 0 at t0 + P. The recording keeps the pre-roll in SILENCE before
  // the preamble and cuts the preamble out (CaptureAssembler excise), so the analysis windows shift by P and the
  // recording convention (index P_pre = segment 0) is unchanged.
  // D-056: a run above the attestation level pulls the chain-check GO file first (play() consumes it) — BEFORE the start
  // frame is computed, so the await never eats the capture lead (D1)
  if (Math.max(...plan.channels.map((c) => plan.levelDbfsRms + (c.trimDb ?? 0))) > (adapter.governor.attestationAboveDbfsRms ?? Infinity)) await adapter.governor.pullChainAttestation();
  const f0 = adapter.nowFrame() + Math.round(0.3 * fs) + tl.preroll;
  const capStart = f0 - tl.preroll, capFrames = tl.recFrames;
  const { port1, port2 } = new MessageChannel();
  const abortCtl = new AbortController();
  let captureP = null, preamble = 0, cap = null;
  let playback = null, abortReason = null;
  const abort = (code, message) => {
    if (abortReason) return;
    abortReason = { code, message };
    try { adapter.stopAll(); } catch { /* stopAll is idempotent; never mask the abort */ }
    playback?.stop();
    abortCtl.abort();
    try { cap?.end?.(); } catch { /* already ended */ }              // CL-1 (AD §41): no worklet stream left running
    try { watch?.cancel(); } catch { /* ended */ }
  };
  let posTrip = null, watch = null, refs = null;
  // E-94 v1.95: a coherent (c) stop of the position check / PS-1 aborts with its own code
  const offErr = adapter.on('error', (e) => (e?.code === 'watchdog-tripped' && COHERENT_TRIP_REASONS.includes(e?.reason)
    ? abort(e.reason, posTrip?.message ?? e.message ?? e.reason) : abort(e?.code ?? 'aborted', e?.message ?? 'adapter error')));
  const onAbort = () => abort('aborted', 'stopped by the user');
  signal?.addEventListener('abort', onAbort, { once: true });
  let progressTimer = null;
  try {
    // D1: the captures are registered BEFORE play() (whose governor check of a long program can take a while on the main
    // thread), with the preamble length planned by the governor's own rule; play() must then give exactly that
    preamble = Math.round(plannedPreamble({ adapter, ladder, plan }).preambleS * fs);
    captureP = client.capture(capStart, capFrames, port1, { signal: abortCtl.signal, interimPlan: interim ? plan : null,
      excise: preamble > 0 ? { fromFrame: f0, frames: preamble } : null,
      onProgress: (p) => { if (p?.type === 'interimUpdate' && !abortReason) { const { type, ...ev } = p; onProgress({ ...ev, type: 'block' }); } } });
    cap = adapter.capture(capStart, capFrames + preamble, port2);   // ≥ 0.3 s ahead (CAPTURE_LEAD_S)
    playback = adapter.play(program, { startFrame: f0, ladder });   // governor + WD-1 expectation; may throw → abort below
    if ((playback.preambleFrames ?? 0) !== preamble) throw Object.assign(new Error(`internal: planned preamble ${preamble} ≠ played ${playback.preambleFrames}`), { code: 'internal' });
    if (!playback.layouts) throw Object.assign(new Error('internal: the adapter did not report the played layouts'), { code: 'internal' });
    played = playedView(playback);
    // E-94 v1.94/v1.95: the coherent position check + PS-1 (real time, through the adapter's latched (c) trip path)
    try { refs = measurementReference(ladder, adapter); } catch { refs = null; }   // play() has validated the handle already
    if (refs) watch = startPositionWatch({ adapter, refs, program: played, playback, startFrame: f0,
      onTrip: (reason, message) => { posTrip = { reason, message }; if (!adapter.tripCoherent?.(reason, message)) abort(reason, message); },
      ...(testHooks?.positionWatchOnEvent ? { onEvent: testHooks.positionWatchOnEvent } : {}), holdOpenForTest: !!testHooks?.positionWatchHoldOpen });   // tests only (AD §106)
    const total = (capFrames + preamble) / fs;
    onProgress({ phase: 'playing', elapsedS: 0, totalS: total, preambleS: preamble / fs });
    progressTimer = setInterval(() => {
      const el = Math.max(0, (adapter.nowFrame() - capStart) / fs);
      onProgress({ phase: 'playing', elapsedS: Math.min(el, total), totalS: total, preambleS: preamble / fs });
    }, 100);
    let recording, replayedQuanta = 0;
    try {
      const [res] = await Promise.all([captureP, cap.done, playback.done]);
      recording = res.samples;
      replayedQuanta = Math.round((res.duplicateFrames ?? 0) / 128);  // E-17a (AE v1.102): shown on the take
    } catch (e) {
      // BUG-115: a measurement keeps every sample, so a re-delivered quantum with other samples stays a 'capture-gap' stop (counted)
      if (e?.code === 'capture-gap' && /overlap/.test(e?.message ?? '')) { try { tEvent('measurement-overlap-stop', { message: e.message }); } catch { /* telemetry off */ } }
      abort(e?.code === 'capture-gap' || e?.code === 'capture-late' ? e.code : abortReason?.code ?? 'aborted', e?.message ?? String(e));
    }
    if (abortReason) {
      await Promise.allSettled([captureP, cap.done, playback?.done].filter(Boolean));
      if (abortReason.code !== 'checks-stalled') adapter.governor.endSequenceAttestation?.(`measurement-${abortReason.code}`);   // AD §85 N1 (EF-1: not on checks-stalled)
      return abortedMeasurement(plan, abortReason.code, abortReason.message, fullMeta);
    }
    clearInterval(progressTimer); progressTimer = null;
    onProgress({ phase: 'analysing', pass: 0 });
    const m = await client.analyse(recording, plan, { meta: fullMeta, testHooks, signal,
      onProgress: (p) => onProgress({ phase: 'analysing', pass: p.pass }) });
    if (signal?.aborted) return abortedMeasurement(plan, 'aborted', 'stopped during analysis', fullMeta);
    // E-94: the position check's outcome (info codes) and the post-hoc 'chain-changed-since-ladder' check
    // never wait forever on the watch (team-lead 2026-12-25): after the analysis the run is over, so its remaining
    // checks get WATCH_SETTLE_MS of real time, then it is cancelled (cancel settles its result at once)
    // AD §106 WS-B: a watch cancelled by that bound did NOT finish → evaluated: false (the take is then unverified, below)
    const settleMs = testHooks?.watchSettleMs ?? WATCH_SETTLE_MS;
    const pos = watch ? await Promise.race([watch.result, new Promise((r) => setTimeout(r, settleMs))])
      .then((v) => v ?? (watch.cancel(), watch.result.then((r) => ({ ...r, evaluated: false, error: r.error ?? `the position check didn't finish within ${(settleMs / 1000).toFixed(1)} s` })))) : null;
    // AD §106 WS-A: a position check that failed after the recording → a warning and the take unverified (never graded ok)
    if (m.analysis && pos && !pos.evaluated) {                         // WS-B: ANY not-evaluated watch (error, timeout, cancel)
      if (!m.analysis.warnings.includes('position-check-missing')) m.analysis.warnings.push('position-check-missing');
      m.analysis.verification = 'unverified';
      m.analysis.verificationReasons = [...new Set([...(m.analysis.verificationReasons ?? []), 'position-check-missing'])];
      m.analysis.positionCheckMissing = [...(pos.missing ?? [])];      // outputs whose position check never ran (UI text)
    }
    if (m.analysis && pos?.evaluated) {
      m.analysis.positionCheck = pos.perOut;
      for (const i of pos.infos) if (i.code !== 'position-tightened' && !m.analysis.warnings.includes(i.code)) m.analysis.warnings.push(i.code);
      const t = pos.infos.find((i) => i.code === 'position-tightened');
      if (t) m.analysis.positionTightenedDb = t.lowerDb;                // PC-1: rule (c) was tightened for the rest of the run
    }
    if (m.status === 'ok' && refs && m.analysis) {
      // AD §96: the ladder handle records where it ran (runLevelLadder meta.positionId); an explicit flag still wins
      const lp = refs.ladderPositionId ?? null;
      const atLadderPosition = meta.atLadderPosition ?? (lp !== null ? meta.positionId === lp : meta.positionId == null);
      const cc = await chainChangedCheck({ recording, program: played, refs, prerollFrames: tl.preroll, atLadderPosition });
      m.analysis.chainCheck = cc.perOut;
      if (cc.quieter.length && !m.analysis.warnings.includes('chain-quieter-than-ladder')) m.analysis.warnings.push('chain-quieter-than-ladder');
      if (cc.louder.length) {
        m.status = 'invalid'; m.analysis.errors.push('chain-changed-since-ladder');
        (m.analysis.errorMessages ??= []).push(`output(s) ${cc.louder.map((o) => o + 1).join(', ')} ${cc.louder.length > 1 ? 'are' : 'is'} louder at the mic than the level check predicted (${cc.louder.map((o) => `+${cc.perOut[o].deltaDb.toFixed(1)} dB`).join(', ')}): the chain changed since the level check; run the level check again`);
      }
    }
    let peak = 0; for (let i = 0; i < recording.length; i++) { const a = Math.abs(recording[i]); if (a > peak) peak = a; }
    m.capture = { ...capMeta, peakDbfs: 20 * Math.log10(Math.max(peak, 1e-12)), clipped: peak >= 0.99, replayedQuantaDropped: replayedQuanta };
    const micRate = info.inputSettings?.sampleRate;                  // E-16 v1.9
    if (m.analysis && Number.isFinite(micRate) && micRate !== info.sampleRate && !m.analysis.warnings.includes('mic-resampled'))
      m.analysis.warnings.push('mic-resampled');
    if (m.status !== 'ok') adapter.governor.endSequenceAttestation?.(`measurement-${m.status}`);   // AD §85 N1
    // diagnostics for defect reports (worker-live, team-lead OK): one small summary per finished analysis, never shown
    try { tEvent('measurement-summary', measurementSummary(m, { take: meta.take ?? null })); } catch { /* telemetry never affects the run */ }
    runOver = true;
    onProgress({ phase: 'done' });
    if (interim) onProgress({ type: 'done', measurement: m });
    return m;
  } catch (e) {
    abort(e?.code ?? 'internal', e?.message ?? String(e));
    await Promise.allSettled([captureP, playback?.done].filter(Boolean));
    throw e;                                                         // SafetyError etc.: refused, no sound
  } finally {
    runOver = true;                                                    // AD: every exit (ok, abort, error) ends 'prepare'
    if (progressTimer) clearInterval(progressTimer);
    offErr?.();
    signal?.removeEventListener('abort', onAbort);
  }
}
