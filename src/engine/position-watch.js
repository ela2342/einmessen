// E-94 v1.94/v1.95 (AE; AD §91): the measurement's COHERENT position check and PS-1. Broadband rule (c) can't see a chain
// step when our speaker is near or below the room noise (rehearsal fault: +12 dB inside the strictRamp, m ≈ 0…+7), so each
// channel's mic component that is correlated with ITS played stimulus (the ladder's matched filter, presence band, the
// ladder's window) is compared with the ladder's coherent reference scaled to the played level:
//  · PS-1, during the ramp preamble: once the channel is present (2 consecutive windows, Z ≥ Z_slope), every 0.5 s check,
//    coherent level > expected + 10 dB + e(Z) → stop 'position-much-louder';
//  · the position check, the first window fully at the run level: > +10 dB (Z ≥ Z_slope) → stop 'position-much-louder';
//    > +6 dB → info 'position-louder'; < −10 dB → info 'position-quieter'; Z < Z_confirm → info 'position-unverified'.
// A stop goes through the adapter's normal (c) trip path (latched: disarm, every ladder handle stale, the run aborted, the
// sequence attestation ended). While absent: no judgement (absolute limits only). Display/stop only, never raises anything.

import { bandPresence, PRESENCE_PEAK_DB } from './presence.js';
import { envelopeDbAt } from './io/adapter.js';
import { coherentErrDb, PRESENCE_CONSECUTIVE, streamCapture, LADDER_STALL_INTERVALS } from './ladder.js';
import { CAPTURE_CHUNK_FRAMES } from './io/gate-constants.js';
import { fillLayout } from './io/layout-player-core.js';

export const POSITION_STOP_DB = 10, POSITION_LOUDER_DB = 6, POSITION_QUIETER_DB = 10, POSITION_CHECK_S = 0.5;
const MAX_LAG_S = 1.5, FADE_S = 0.05;

/**
 * startPositionWatch({ adapter, refs (ladder measurementReference), program (BUG-095 (B): the PLAYED view — sampleRate,
 * periodSamples, playFrames (the plan's, without the preamble), levelDbfsRms, layouts (the governor-checked layouts as
 * played, preamble included)), playback (adapter.play's result: envelope, preambleFrames), startFrame, onTrip(reason,
 * message), onEvent? })
 * → { result: Promise<{ perOut: { [out]: { deltaDb, zDb, verdict } }, infos: [{ code, out, deltaDb }] }>, cancel() }.
 */
export function startPositionWatch({ adapter, refs, program, playback, startFrame, onTrip, onEvent = () => {}, holdOpenForTest = false }) {
  const fs = program.sampleRate, L = program.periodSamples, P = playback.preambleFrames ?? 0, env = playback.envelope ?? null;
  const outs = [...program.layouts.keys()].filter((o) => refs[o]);
  const perOut = {}, infos = [];
  if (!outs.length) return { result: Promise.resolve({ perOut, infos, evaluated: false }), cancel() {} };
  const N = P + program.playFrames, F = Math.round(FADE_S * fs), C = Math.round(POSITION_CHECK_S * fs);
  const CWmax = Math.max(...outs.map((o) => Math.round(refs[o].windowS * fs)));
  // the mic until the first full window at the run level has been heard (latest arrival 1.5 s), bounded by the program
  const nFrames = Math.min(N, P + Math.round(MAX_LAG_S * fs) + CWmax + C);
  const st = Object.fromEntries(outs.map((o) => {
    const lay = program.layouts.get(o);
    const refAt = { fill(k0, out) {                                     // the PLAYED sample of out at program frame k
      fillLayout(lay, k0, out);                                          // the layout as played (preamble included), 0 outside [0, N)
      for (let j0 = 0; j0 < out.length; j0 += 64) {
        const kc = k0 + j0, g = kc < 0 || kc >= N ? 0 : Math.pow(10, envelopeDbAt(env, kc) / 20);
        for (let j = j0; j < Math.min(out.length, j0 + 64); j++) { const k = k0 + j; out[j] = k < 0 || k >= N ? 0 : out[j] * g * (k < F ? k / F : 1); }
      }
    } };
    return [o, { refAt, run: 0, present: false, delay: 0, done: false, CW: Math.round(refs[o].windowS * fs) }];
  }));
  const levelAt = (o, k) => program.levelDbfsRms[o] + envelopeDbAt(env, Math.max(0, k));   // dBFS played by out at frame k
  let nextCheck = Math.min(...outs.map((o) => st[o].CW)), over = false, pending = false, lastX = null, lastFilled = 0, settle;
  const firstDue = nextCheck;
  let lastCheckFrame = null, liveness = null, unpace = () => {}, streamEnded = false;
  const result = new Promise((r) => { settle = r; });
  // AD §106 WS-B: evaluated only if no check failed AND every channel got its position check (a cancel before that — the
  // 5 s bound, an abort — is NOT evaluated)
  const finish = () => {
    if (over) return;
    over = true;
    clearInterval(liveness); unpace();
    try { stream.cancel(); } catch { /* ended */ }
    const missing = outs.filter((o) => !st[o].done), complete = !missing.length;
    settle({ perOut, infos, evaluated: !failed && complete, missing: missing.map(Number),
      ...(failed ? { error: failed } : !complete ? { error: `the position check did not finish (it didn't reach output ${missing.map((o) => Number(o) + 1).join(', ')})` } : {}) }); };
  const trip = (o, dev, z, phase) => {
    perOut[o] = { deltaDb: dev, zDb: z, verdict: 'much-louder', phase };
    const msg = `output ${Number(o) + 1} is ${dev.toFixed(1)} dB louder at the mic than the level check predicted (${phase === 'ramp' ? 'during the ramp' : 'at the run level'}): the chain or the mic position changed (E-94)`;
    try { onTrip('position-much-louder', msg); } catch { /* the trip path is the adapter's */ }
    finish();
  };
  // ONE channel per main-thread task (team-lead: no task > 50 ms; a 4 s sub window alone is ≈ 45 ms, a 3-channel check in
  // one task ≈ 100 ms — BUG-094: the sim's interim pass starved, and live it would eat into the gate's 200 ms heartbeat)
  let outIdx = 0;
  /** one unit of work: channel outs[outIdx] at window end nextCheck → true if something was done. */
  const step = (x, filled) => {
    if (over || filled < nextCheck) return false;
    const bEnd = nextCheck, o = outs[outIdx], s = st[o], ref = refs[o];
    lastCheckFrame = adapter.nowFrame?.() ?? null;                        // E-70e v1.114: a check ran (liveness)
    outIdx++;
    const last = outIdx >= outs.length;
    if (last) { outIdx = 0; nextCheck += C; }
    if (!s.done && bEnd >= s.CW) {
      const a = bEnd - s.CW, pr = bandPresence(x.subarray(a, bEnd), a, s.refAt, fs, { in: ref.bandHz }).in;
      if (pr.present && pr.peakDb >= ref.zSlope) { s.run++; s.delay = pr.lagFrames; } else s.run = 0;
      if (!s.present && s.run >= PRESENCE_CONSECUTIVE) s.present = true;
      const atLevel = a - s.delay >= Math.max(P, L);                    // the whole window heard at the run level (owner: no preamble after a confirmed ladder → clear of the start's fade and arrival by one period)
      const expected = ref.coherentDbfs + (levelAt(o, Math.round((a + bEnd) / 2) - s.delay) - ref.confirmedDbfs);
      const dev = pr.present ? pr.levelDbfs - expected : null;
      onEvent({ out: Number(o), phase: atLevel ? 'level' : 'ramp', present: s.present, zDb: pr.peakDb, coherentDbfs: pr.present ? pr.levelDbfs : null, expectedDbfs: expected, deltaDb: dev });
      if (!atLevel) {                                                    // PS-1
        if (s.present && pr.present && pr.peakDb >= ref.zSlope && dev > POSITION_STOP_DB + coherentErrDb(pr.peakDb)) { trip(o, dev, pr.peakDb, 'ramp'); return true; }
      } else {
        // the position check (first window fully at the run level)
        s.done = true;
        if (!pr.present || pr.peakDb < PRESENCE_PEAK_DB) { perOut[o] = { deltaDb: null, zDb: pr.peakDb, verdict: 'unverified' }; infos.push({ code: 'position-unverified', out: Number(o) }); }
        else if (pr.peakDb >= ref.zSlope && dev > POSITION_STOP_DB) { trip(o, dev, pr.peakDb, 'level'); return true; }
        else {
          const verdict = dev > POSITION_LOUDER_DB ? 'louder' : dev < -POSITION_QUIETER_DB ? 'quieter' : 'ok';
          perOut[o] = { deltaDb: dev, zDb: pr.peakDb, verdict };
          if (verdict === 'louder') infos.push({ code: 'position-louder', out: Number(o), deltaDb: dev });
          if (verdict === 'quieter') infos.push({ code: 'position-quieter', out: Number(o), deltaDb: dev });
          if (pr.peakDb < ref.zConfirm) infos.push({ code: 'position-unverified', out: Number(o) });   // the ladder expectation stays (PC-1)
        }
      }
    }
    if (last && outs.every((q) => st[q].done)) {
      // v1.93 PC-1 (AD): quieter positions TIGHTEN (c): the signal expectation is lowered by max(0, Y − e(Z)) — one
      // expectation covers the channel sum, so by the smallest such lowering over the channels, and only if every
      // channel was judged with Z ≥ Z_confirm (otherwise the ladder expectation stays). Tighten only; BR-2 floor stays.
      const lows = outs.map((q) => { const r = perOut[q]; return r && r.deltaDb !== null && r.zDb >= refs[q].zConfirm ? Math.max(0, -r.deltaDb - coherentErrDb(r.zDb)) : null; });
      if (lows.every((v) => v !== null)) {
        const d = Math.min(...lows);
        if (d > 0) { const got = playback.lowerSignalExpectation?.(d) ?? 0; infos.push({ code: 'position-tightened', lowerDb: d, applied: got }); }
      }
      if (!holdOpenForTest) finish();                                    // (tests: AD §106 WS-B, a watch that doesn't finish)
    }
    return true;
  };
  // one unit per task; a backlog continues in the next task (setTimeout 0), never in a synchronous loop
  // a throwing check must never leave `result` unsettled (runMeasurement awaits it): any error ends the watch, recorded
  // AD §106 WS-A (fail closed): while the program still PLAYS, a failed check stops it through the normal latched path
  // ('position-watch-failed'); after the recording the result settles with evaluated: false (the take is then unverified)
  let failed = null, playing = true;
  Promise.resolve(playback.done).then(() => { playing = false; }, () => { playing = false; });
  const safeStep = (x, filled) => {
    try { return step(x, filled); } catch (e) {
      failed = e?.message ?? String(e);
      if (playing && !over) { try { onTrip('position-watch-failed', `the position check failed while playing (${failed}): stopped to be safe (E-94)`); } catch { /* the trip path is the adapter's */ } }
      finish(); return false;
    }
  };
  const onData = (x, filled) => {
    lastX = x; lastFilled = filled;
    if (pending || over) return;
    safeStep(x, filled);
    if (!over && filled >= nextCheck) { pending = true; setTimeout(() => { pending = false; onData(lastX, lastFilled); }, 0); }
  };
  const drain = () => { if (over || !lastX) return holdOpenForTest ? undefined : finish(); if (safeStep(lastX, lastFilled)) setTimeout(drain, 0); else if (!holdOpenForTest) finish(); };
  // AD HD-2 (as in the ladder): on the sim the clock waits for the checks; a real device has no pace()
  // only while checks are expected: until every channel's position check is done (and never past the watch's stream)
  const expecting = () => !over && playing && !streamEnded && !outs.every((q) => st[q].done);
  unpace = adapter.pace?.(() => (expecting() ? startFrame + nextCheck + CAPTURE_CHUNK_FRAMES + Math.round(0.1 * fs) : Infinity)) ?? (() => {});
  const stream = streamCapture(adapter, startFrame, nFrames, onData);
  // fail closed (BUG-102): the watch's stream failing while the run plays stops it with the real reason
  stream.done.then(() => { streamEnded = true; setTimeout(drain, 0); }, (e) => {
    streamEnded = true;
    if (!over && playing && e?.code !== 'aborted') {
      failed = `its recording stream failed: ${e?.message ?? e}`;
      try { console.error('einmessen position watch: the check stream failed, run stopped:', e); } catch { /* no console */ }
      try { onTrip('position-watch-failed', `the position check failed while playing (${failed}): stopped to be safe (E-94)`); } catch { /* the trip path is the adapter's */ }
    }
    finish();
  });
  // E-70e v1.114 'checks-stalled' (AD/AE, BUG-102): a measurement programme expects its position checks from the start of
  // the ramp until every channel's check is done. An independent timer outside the analysis chain: no completed check
  // within two check intervals (≈ 1 s; the first is due one window after the start) → the latched STOP 'checks-stalled'
  // (through the coherent trip path; the run then ends unverified and its sequence attestation with it). No resume.
  const STALL_FRAMES = Math.round(LADDER_STALL_INTERVALS * C);
  liveness = setInterval(() => {
    if (!expecting() || typeof adapter.nowFrame !== 'function') { if (over || !playing || streamEnded || outs.every((q) => st[q].done)) clearInterval(liveness); return; }
    const nowF = adapter.nowFrame(), since = lastCheckFrame ?? (startFrame + firstDue);
    if (nowF - since <= STALL_FRAMES) return;
    failed = `no completed position check for ${((nowF - since) / fs).toFixed(1)} s while the run played`;
    try { console.error(`einmessen position watch: checks stalled (${failed}), run stopped`); } catch { /* no console */ }
    try { onTrip('checks-stalled', `the position check's analysis stopped (${failed}): stopped to be safe, repeat the run`); } catch { /* the trip path is the adapter's */ }
    finish();
  }, 100);
  return { result, cancel: finish };
}

/**
 * E-94 v1.94 post-hoc 'chain-changed-since-ladder' (AE): per channel, the steady part of the recording evaluated with the
 * ladder's own matched filter (presence band, the ladder's window length; like-for-like, not Σ|H|²|X|², which includes
 * the reverberant energy) vs the ladder's coherent prediction at the played level. T = 3 dB + e(Z_ladder) + e(Z_meas) at
 * the level-check spot, 10 dB elsewhere. → { perOut: { [out]: { coherentDbfs, zDb, expectedDbfs, deltaDb, toleranceDb,
 * verdict: 'ok'|'louder'|'quieter'|'unverified' } }, louder: [out], quieter: [out] }.
 * recording: the analysed recording (pre-roll, then content frame 0…); program: the played view (startPositionWatch);
 * content frame k is played frame k + preambleFrames, and before frame 0 the first segment continues (periodic).
 */
const yieldTask = () => new Promise((r) => setTimeout(r, 0));
// async: one matched-filter window per main-thread task (BUG-094: 9 windows in one task ≈ 300 ms would starve the gate's
// 200 ms heartbeat on a live page right after the run)
export async function chainChangedCheck({ recording, program, refs, prerollFrames, atLadderPosition = true, windows = 3 }) {
  const fs = program.sampleRate, n = program.playFrames, P = program.preambleFrames ?? 0, M = Math.round(MAX_LAG_S * fs), F = Math.round(FADE_S * fs);
  const perOut = {}, louder = [], quieter = [];
  for (const [oKey, ref] of Object.entries(refs)) {
    const o = Number(oKey), lay = program.layouts.get(o);
    if (!lay) continue;
    const CW = Math.round(ref.windowS * fs);
    const refAt = { fill(k0, out) { fillLayout(lay, k0 + P, out, { extendBefore: true, stopAt: P + n }); } };
    const first = 0, last = n - F - M - CW;                               // content frames; the mic may lag up to 1.5 s
    if (last < first) { perOut[o] = { verdict: 'unverified' }; continue; }
    const res = [];
    for (let w = 0; w < windows; w++) {
      const j0 = Math.round(first + (windows > 1 ? (last - first) * w / (windows - 1) : 0)), r0 = prerollFrames + j0;
      if (r0 + CW > recording.length) continue;
      await yieldTask();
      const pr = bandPresence(recording.subarray(r0, r0 + CW), j0, refAt, fs, { in: ref.bandHz }).in;
      if (pr.present) res.push(pr);
    }
    if (!res.length) { perOut[o] = { verdict: 'unverified' }; continue; }
    const ms = res.reduce((a, p) => a + Math.pow(10, p.levelDbfs / 10), 0) / res.length;
    const zs = res.map((p) => p.peakDb).sort((x, y) => x - y), z = zs[Math.floor(zs.length / 2)];
    const c = 10 * Math.log10(ms), expected = ref.coherentDbfs + (program.levelDbfsRms[o] - ref.confirmedDbfs), dev = c - expected;
    const T = atLadderPosition ? 3 + coherentErrDb(ref.coherentZDb ?? 0) + coherentErrDb(z) : POSITION_STOP_DB;
    const verdict = dev > T ? 'louder' : dev < -T ? 'quieter' : 'ok';
    perOut[o] = { coherentDbfs: c, zDb: z, expectedDbfs: expected, deltaDb: dev, toleranceDb: T, verdict };
    if (verdict === 'louder') louder.push(o); else if (verdict === 'quieter') quieter.push(o);
  }
  return { perOut, louder, quieter, atLadderPosition };
}
