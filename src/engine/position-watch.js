// E-94 v1.94/v1.95 (AE; AD §91): the measurement's COHERENT position check and PS-1. Broadband rule (c) can't see a chain
// step when our speaker is near or below the room noise (rehearsal fault: +12 dB inside the strictRamp, m ≈ 0…+7), so each
// channel's mic component that is correlated with ITS played stimulus (the ladder's matched filter, presence band, the
// ladder's window) is compared with the ladder's coherent reference scaled to the played level:
//  · the position check, the first window fully at the run level: > +6 dB → info 'position-louder'; < −10 dB → info
//    'position-quieter'; Z < Z_confirm → info 'position-unverified'.
// Audit set (owner: a warning never blocks): the watch NEVER stops the run — PS-1's ramp stop, the 'position-much-louder'
// stop, 'position-watch-failed' and its 'checks-stalled' are deleted; a failed or stalled watch ends unevaluated (the take
// gets the note 'position-check-missing'). The E-14b watchdog stays. Display only, never raises anything.

import { bandPresence, PRESENCE_PEAK_DB, PRESENCE_MAX_LAG_S } from './presence.js';
import { runLadderDsp } from './ladder-dsp.js';
import { envelopeDbAt } from './io/adapter.js';
import { coherentErrDb, PRESENCE_CONSECUTIVE, streamCapture, LADDER_STALL_INTERVALS } from './ladder.js';
import { CAPTURE_CHUNK_FRAMES } from './io/gate-constants.js';
import { fillLayout } from './io/layout-player-core.js';

export const POSITION_STOP_DB = 10, POSITION_LOUDER_DB = 6, POSITION_QUIETER_DB = 10, POSITION_CHECK_S = 0.5;
const MAX_LAG_S = 1.5, FADE_S = 0.05;
/** BUG-136: the bound of one check in the engine worker (as the ladder's batches: max(2 s, 3 × its span)). */
export const WATCH_DSP_MIN_BOUND_MS = 2000;

/**
 * BUG-136 (worker-live's ×1 trace on 7b4b4c0: two back-to-back main-thread tasks of the watch's bandPresence FFTs, 78 +
 * 206 ms, tripped the gate's heartbeat): the presence correlations of the watch and the post-hoc chain check run in the
 * engine worker (rpc 'ladderDsp', the same runLadderDsp tasks as the ladder). The main thread only fills the played
 * reference and sends it. Without an engine client (unit tests), the same function runs here, still asynchronously.
 * → Promise<[result per task]>, bounded: a worker that never answers rejects (the watch then ends unevaluated, a note).
 */
function presenceBatch(client, { x, x0, refs, fs, tasks }) {
  if (!client?.ladderDsp) return Promise.resolve().then(() => runLadderDsp({ x, x0, refs, fs, tasks }));
  const span = Math.max(...tasks.map((t) => t.b - t.a)), ms = Math.max(WATCH_DSP_MIN_BOUND_MS, 3000 * span / fs);
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(Object.assign(new Error(`the position check's analysis didn't answer within ${(ms / 1000).toFixed(1)} s (engine worker)`), { code: 'watch-dsp-timeout' })), ms);
    client.ladderDsp({ x, x0, refs, fs, tasks }).then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}
/** The played reference of a check window [a, b) with the presence lag range in front: frames [a − M, b). */
function refFor(refAt, a, b, fs) {
  const M = Math.round(PRESENCE_MAX_LAG_S * fs), ref = new Float64Array(b - a + M);
  refAt.fill(a - M, ref);
  return { ref, ref0: a - M };
}

/**
 * startPositionWatch({ adapter, refs (ladder measurementReference), program (BUG-095 (B): the PLAYED view — sampleRate,
 * periodSamples, playFrames (the plan's, without the preamble), levelDbfsRms, layouts (the governor-checked layouts as
 * played, preamble included)), playback (adapter.play's result: envelope, preambleFrames), startFrame, onEvent? })
 * → { result: Promise<{ perOut: { [out]: { deltaDb, zDb, verdict } }, infos: [{ code, out, deltaDb }] }>, cancel() }.
 */
export function startPositionWatch({ adapter, client = null, refs, program, playback, startFrame, onEvent = () => {}, holdOpenForTest = false }) {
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
    settle({ perOut, infos, evaluated: !failed && complete, missing: missing.map(Number), skippedChecks: skipped,
      ...(failed ? { error: failed } : !complete ? { error: `the position check did not finish (it didn't reach output ${missing.map((o) => Number(o) + 1).join(', ')})` } : {}) }); };
  // ONE channel per check, ONE check in flight (BUG-136: its FFTs run in the engine worker, the main thread waits idle);
  // a backlog is never caught up in one go: a check more than one round behind skips to the newest due round (a skipped
  // window is no stop — the first window at the run level that IS checked decides)
  let outIdx = 0, inflight = false, skipped = 0;
  /** one check: channel outs[outIdx] at window end nextCheck → a Promise (or false if nothing is due). */
  const step = (x, filled) => {
    if (over || filled < nextCheck) return false;
    if (outIdx === 0 && filled - nextCheck >= C) { const k = Math.floor((filled - nextCheck) / C); nextCheck += k * C; skipped += k; }
    const bEnd = nextCheck, o = outs[outIdx], s = st[o], ref = refs[o];
    lastCheckFrame = adapter.nowFrame?.() ?? null;                        // E-70e v1.114: a check ran (liveness)
    outIdx++;
    const last = outIdx >= outs.length;
    if (last) { outIdx = 0; nextCheck += C; }
    if (s.done || bEnd < s.CW) return Promise.resolve(afterCheck(last));
    const a = bEnd - s.CW;
    const job = { x: Float32Array.from(x.subarray(a, bEnd)), x0: a, refs: [refFor(s.refAt, a, bEnd, fs)], fs, tasks: [{ kind: 'presence', a, b: bEnd, bands: { in: ref.bandHz }, ref: 0 }] };
    return presenceBatch(client, job).then(([res]) => { if (!over) judge(o, s, ref, a, bEnd, res.in); return afterCheck(last); });
  };
  /** the check's verdict on the main thread (cheap): presence run, the position check at the first window at level. */
  const judge = (o, s, ref, a, bEnd, pr) => {
    {
      if (pr.present && pr.peakDb >= ref.zSlope) { s.run++; s.delay = pr.lagFrames; } else s.run = 0;
      if (!s.present && s.run >= PRESENCE_CONSECUTIVE) s.present = true;
      const atLevel = a - s.delay >= Math.max(P, L);                    // the whole window heard at the run level (owner: no preamble after a confirmed ladder → clear of the start's fade and arrival by one period)
      const expected = ref.coherentDbfs + (levelAt(o, Math.round((a + bEnd) / 2) - s.delay) - ref.confirmedDbfs);
      const dev = pr.present ? pr.levelDbfs - expected : null;
      onEvent({ out: Number(o), phase: atLevel ? 'level' : 'ramp', present: s.present, zDb: pr.peakDb, coherentDbfs: pr.present ? pr.levelDbfs : null, expectedDbfs: expected, deltaDb: dev });
      if (atLevel) {
        // the position check (first window fully at the run level)
        s.done = true;
        if (!pr.present || pr.peakDb < PRESENCE_PEAK_DB) { perOut[o] = { deltaDb: null, zDb: pr.peakDb, verdict: 'unverified' }; infos.push({ code: 'position-unverified', out: Number(o) }); }
        else {
          const verdict = dev > POSITION_LOUDER_DB ? 'louder' : dev < -POSITION_QUIETER_DB ? 'quieter' : 'ok';
          perOut[o] = { deltaDb: dev, zDb: pr.peakDb, verdict };
          if (verdict === 'louder') infos.push({ code: 'position-louder', out: Number(o), deltaDb: dev });
          if (verdict === 'quieter') infos.push({ code: 'position-quieter', out: Number(o), deltaDb: dev });
          if (pr.peakDb < ref.zConfirm) infos.push({ code: 'position-unverified', out: Number(o) });   // the ladder expectation stays (PC-1)
        }
      }
    }
  };
  const afterCheck = (last) => {
    if (over) return false;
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
  // a throwing check must never leave `result` unsettled (runMeasurement awaits it): any error ends the watch, recorded
  // a failed check ends the watch unevaluated (the take gets the note 'position-check-missing'); the run plays on
  let failed = null, playing = true;
  Promise.resolve(playback.done).then(() => { playing = false; }, () => { playing = false; });
  const fail = (e) => {
    failed = e?.message ?? String(e);
    try { console.warn('einmessen position watch: a check failed; the watch ends unevaluated:', failed); } catch { /* no console */ }
    finish();
  };
  /** run the next due check (one in flight); its completion runs the next one in a later task. → true if one started */
  const pump = () => {
    if (inflight || over || !lastX) return false;
    let p;
    try { p = step(lastX, lastFilled); } catch (e) { fail(e); return false; }
    if (!p) return false;
    inflight = true;
    p.then(() => { inflight = false; if (!over) setTimeout(() => { if (!pump() && streamEnded && !holdOpenForTest) finish(); }, 0); }, (e) => { inflight = false; fail(e); });
    return true;
  };
  const onData = (x, filled) => { lastX = x; lastFilled = filled; if (!over) pump(); };
  const drain = () => { if (over || !lastX) return holdOpenForTest ? undefined : finish(); if (!pump() && !inflight && !holdOpenForTest) finish(); };
  // AD HD-2 (as in the ladder): on the sim the clock waits for the checks; a real device has no pace()
  // only while checks are expected: until every channel's position check is done (and never past the watch's stream)
  const expecting = () => !over && playing && !streamEnded && !outs.every((q) => st[q].done);
  unpace = adapter.pace?.(() => (expecting() ? startFrame + nextCheck + CAPTURE_CHUNK_FRAMES + Math.round(0.1 * fs) : Infinity)) ?? (() => {});
  const stream = streamCapture(adapter, startFrame, nFrames, onData);
  // the watch's stream failing ends the watch unevaluated (a note on the take); the run plays on
  stream.done.then(() => { streamEnded = true; setTimeout(drain, 0); }, (e) => {
    streamEnded = true;
    if (!over && playing && e?.code !== 'aborted') {
      failed = `its recording stream failed: ${e?.message ?? e}`;
      try { console.warn('einmessen position watch: the check stream failed; the watch ends unevaluated:', e); } catch { /* no console */ }
    }
    finish();
  });
  // BUG-102 liveness: no completed check within two check intervals (≈ 1 s) → the watch ends unevaluated (a note on the
  // take; audit set: never a stop). It also releases the sim's pace() so a stalled watch can't hold the virtual clock.
  const STALL_FRAMES = Math.round(LADDER_STALL_INTERVALS * C);
  liveness = setInterval(() => {
    if (!expecting() || typeof adapter.nowFrame !== 'function') { if (over || !playing || streamEnded || outs.every((q) => st[q].done)) clearInterval(liveness); return; }
    const nowF = adapter.nowFrame(), since = lastCheckFrame ?? (startFrame + firstDue);
    if (nowF - since <= STALL_FRAMES) return;
    failed = `no completed position check for ${((nowF - since) / fs).toFixed(1)} s while the run played`;
    try { console.warn(`einmessen position watch: checks stalled (${failed}); the watch ends unevaluated`); } catch { /* no console */ }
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
// async: BUG-136 — the matched-filter windows run in the engine worker, one batch per output (the main thread fills the
// played reference only); without a client (unit tests) one window per task here (BUG-094)
export async function chainChangedCheck({ recording, program, refs, prerollFrames, atLadderPosition = true, windows = 3, client = null }) {
  const fs = program.sampleRate, n = program.playFrames, P = program.preambleFrames ?? 0, M = Math.round(MAX_LAG_S * fs), F = Math.round(FADE_S * fs);
  const perOut = {}, louder = [], quieter = [];
  for (const [oKey, ref] of Object.entries(refs)) {
    const o = Number(oKey), lay = program.layouts.get(o);
    if (!lay) continue;
    const CW = Math.round(ref.windowS * fs);
    const refAt = { fill(k0, out) { fillLayout(lay, k0 + P, out, { extendBefore: true, stopAt: P + n }); } };
    const first = 0, last = n - F - M - CW;                               // content frames; the mic may lag up to 1.5 s
    if (last < first) { perOut[o] = { verdict: 'unverified' }; continue; }
    const res = [], wins = [];
    for (let w = 0; w < windows; w++) {
      const j0 = Math.round(first + (windows > 1 ? (last - first) * w / (windows - 1) : 0)), r0 = prerollFrames + j0;
      if (r0 + CW <= recording.length) wins.push([j0, r0]);
    }
    if (client?.ladderDsp && wins.length) {
      // one batch: x = the recording span of all windows, on the content-frame axis (x0 = the first window's j0)
      const jA = wins[0][0], jB = wins[wins.length - 1][0] + CW, x = Float32Array.from(recording.subarray(prerollFrames + jA, prerollFrames + jB));
      const rr = refFor(refAt, jA, jB, fs);
      await yieldTask();                                                 // a task boundary per output (an abort / STOP gets in)
      try {
        const out = await presenceBatch(client, { x, x0: jA, refs: [rr], fs, tasks: wins.map(([j0]) => ({ kind: 'presence', a: j0, b: j0 + CW, bands: { in: ref.bandHz }, ref: 0 })) });
        for (const r of out) if (r.in.present) res.push(r.in);
      } catch { /* the check couldn't run: this output stays unverified (a note) */ }
    } else for (const [j0, r0] of wins) {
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
