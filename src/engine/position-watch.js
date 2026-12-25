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
import { coherentErrDb, PRESENCE_CONSECUTIVE, streamCapture } from './ladder.js';

export const POSITION_STOP_DB = 10, POSITION_LOUDER_DB = 6, POSITION_QUIETER_DB = 10, POSITION_CHECK_S = 0.5;
const MAX_LAG_S = 1.5, FADE_S = 0.05;

/**
 * startPositionWatch({ adapter, refs (ladder measurementReference), program (programFromPlan, before the governor's
 * preamble), playback (adapter.play's result: envelope, preambleFrames), startFrame, onTrip(reason, message), onEvent? })
 * → { result: Promise<{ perOut: { [out]: { deltaDb, zDb, verdict } }, infos: [{ code, out, deltaDb }] }>, cancel() }.
 */
export function startPositionWatch({ adapter, refs, program, playback, startFrame, onTrip, onEvent = () => {} }) {
  const fs = program.sampleRate, L = program.periodSamples, P = playback.preambleFrames ?? 0, env = playback.envelope ?? null;
  const outs = [...program.buffers.keys()].filter((o) => refs[o]);
  const perOut = {}, infos = [];
  if (!outs.length) return { result: Promise.resolve({ perOut, infos, evaluated: false }), cancel() {} };
  const N = P + program.playFrames, F = Math.round(FADE_S * fs), C = Math.round(POSITION_CHECK_S * fs);
  const CWmax = Math.max(...outs.map((o) => Math.round(refs[o].windowS * fs)));
  // the mic until the first full window at the run level has been heard (latest arrival 1.5 s), bounded by the program
  const nFrames = Math.min(N, P + Math.round(MAX_LAG_S * fs) + CWmax + C);
  const st = Object.fromEntries(outs.map((o) => {
    const b = program.buffers.get(o);
    const refAt = { fill(k0, out) {                                     // the PLAYED sample of out at program frame k
      for (let j0 = 0; j0 < out.length; j0 += 64) {
        const kc = k0 + j0, g = kc < 0 || kc >= N ? 0 : Math.pow(10, envelopeDbAt(env, kc) / 20);
        for (let j = j0; j < Math.min(out.length, j0 + 64); j++) {
          const k = k0 + j;
          out[j] = k < 0 || k >= N ? 0 : (k < P ? b[(((k - P) % L) + L) % L] : b[k - P]) * g * (k < F ? k / F : 1);
        }
      }
    } };
    return [o, { refAt, run: 0, present: false, delay: 0, done: false, CW: Math.round(refs[o].windowS * fs) }];
  }));
  const levelAt = (o, k) => program.levelDbfsRms[o] + envelopeDbAt(env, Math.max(0, k));   // dBFS played by out at frame k
  let nextCheck = Math.min(...outs.map((o) => st[o].CW)), over = false, pending = false, lastX = null, lastFilled = 0, settle;
  const result = new Promise((r) => { settle = r; });
  const finish = () => { if (over) return; over = true; try { stream.cancel(); } catch { /* ended */ } settle({ perOut, infos, evaluated: true }); };
  const trip = (o, dev, z, phase) => {
    perOut[o] = { deltaDb: dev, zDb: z, verdict: 'much-louder', phase };
    const msg = `output ${Number(o) + 1} is ${dev.toFixed(1)} dB louder at the mic than the level check predicted (${phase === 'ramp' ? 'during the ramp' : 'at the run level'}): the chain or the mic position changed (E-94)`;
    try { onTrip('position-much-louder', msg); } catch { /* the trip path is the adapter's */ }
    finish();
  };
  const checkOne = (x, filled) => {
    if (over || filled < nextCheck) return;
    const bEnd = nextCheck; nextCheck += C;
    for (const o of outs) {
      const s = st[o], ref = refs[o];
      if (s.done || bEnd < s.CW) continue;
      const a = bEnd - s.CW, pr = bandPresence(x.subarray(a, bEnd), a, s.refAt, fs, { in: ref.bandHz }).in;
      if (pr.present && pr.peakDb >= ref.zSlope) { s.run++; s.delay = pr.lagFrames; } else s.run = 0;
      if (!s.present && s.run >= PRESENCE_CONSECUTIVE) s.present = true;
      const atLevel = a - s.delay >= P;                                 // the whole window heard at the run level
      const expected = ref.coherentDbfs + (levelAt(o, Math.round((a + bEnd) / 2) - s.delay) - ref.confirmedDbfs);
      const dev = pr.present ? pr.levelDbfs - expected : null;
      onEvent({ out: Number(o), phase: atLevel ? 'level' : 'ramp', present: s.present, zDb: pr.peakDb, coherentDbfs: pr.present ? pr.levelDbfs : null, expectedDbfs: expected, deltaDb: dev });
      if (!atLevel) {                                                    // PS-1
        if (s.present && pr.present && pr.peakDb >= ref.zSlope && dev > POSITION_STOP_DB + coherentErrDb(pr.peakDb)) return trip(o, dev, pr.peakDb, 'ramp');
        continue;
      }
      // the position check (first window fully at the run level)
      s.done = true;
      if (!pr.present || pr.peakDb < PRESENCE_PEAK_DB) { perOut[o] = { deltaDb: null, zDb: pr.peakDb, verdict: 'unverified' }; infos.push({ code: 'position-unverified', out: Number(o) }); continue; }
      if (pr.peakDb >= ref.zSlope && dev > POSITION_STOP_DB) return trip(o, dev, pr.peakDb, 'level');
      const verdict = dev > POSITION_LOUDER_DB ? 'louder' : dev < -POSITION_QUIETER_DB ? 'quieter' : 'ok';
      perOut[o] = { deltaDb: dev, zDb: pr.peakDb, verdict };
      if (verdict === 'louder') infos.push({ code: 'position-louder', out: Number(o), deltaDb: dev });
      if (verdict === 'quieter') infos.push({ code: 'position-quieter', out: Number(o), deltaDb: dev });
      if (pr.peakDb < ref.zConfirm) infos.push({ code: 'position-unverified', out: Number(o) });   // the ladder expectation stays (PC-1)
    }
    if (outs.every((o) => st[o].done)) {
      // v1.93 PC-1 (AD): quieter positions TIGHTEN (c): the signal expectation is lowered by max(0, Y − e(Z)) — one
      // expectation covers the channel sum, so by the smallest such lowering over the channels, and only if every
      // channel was judged with Z ≥ Z_confirm (otherwise the ladder expectation stays). Tighten only; BR-2 floor stays.
      const lows = outs.map((o) => { const r = perOut[o]; return r && r.deltaDb !== null && r.zDb >= refs[o].zConfirm ? Math.max(0, -r.deltaDb - coherentErrDb(r.zDb)) : null; });
      if (lows.every((v) => v !== null)) {
        const d = Math.min(...lows);
        if (d > 0) { const got = playback.lowerSignalExpectation?.(d) ?? 0; infos.push({ code: 'position-tightened', lowerDb: d, applied: got }); }
      }
      finish();
    }
  };
  // ≤ one check per task (no main-thread task > 50 ms), a backlog continues in the next task
  const onData = (x, filled) => {
    lastX = x; lastFilled = filled;
    if (pending || over) return;
    checkOne(x, filled);
    if (!over && filled >= nextCheck) { pending = true; setTimeout(() => { pending = false; onData(lastX, lastFilled); }, 0); }
  };
  const stream = streamCapture(adapter, startFrame, nFrames, onData);
  stream.done.then(() => { while (!over && lastX && lastFilled >= nextCheck) checkOne(lastX, lastFilled); finish(); }, () => finish());
  return { result, cancel: finish };
}

/**
 * E-94 v1.94 post-hoc 'chain-changed-since-ladder' (AE): per channel, the steady part of the recording evaluated with the
 * ladder's own matched filter (presence band, the ladder's window length; like-for-like, not Σ|H|²|X|², which includes
 * the reverberant energy) vs the ladder's coherent prediction at the played level. T = 3 dB + e(Z_ladder) + e(Z_meas) at
 * the level-check spot, 10 dB elsewhere. → { perOut: { [out]: { coherentDbfs, zDb, expectedDbfs, deltaDb, toleranceDb,
 * verdict: 'ok'|'louder'|'quieter'|'unverified' } }, louder: [out], quieter: [out] }.
 * recording: the analysed recording (pre-roll, then content frame 0…); program: programFromPlan (no preamble).
 */
export function chainChangedCheck({ recording, program, refs, prerollFrames, atLadderPosition = true, windows = 3 }) {
  const fs = program.sampleRate, L = program.periodSamples, n = program.playFrames, M = Math.round(MAX_LAG_S * fs), F = Math.round(FADE_S * fs);
  const perOut = {}, louder = [], quieter = [];
  for (const [oKey, ref] of Object.entries(refs)) {
    const o = Number(oKey), b = program.buffers.get(o);
    if (!b) continue;
    const CW = Math.round(ref.windowS * fs);
    const refAt = { fill(k0, out) { for (let j = 0; j < out.length; j++) { const k = k0 + j; out[j] = k >= n ? 0 : k >= 0 ? b[k] : b[((k % L) + L) % L]; } } };
    const first = 0, last = n - F - M - CW;                               // content frames; the mic may lag up to 1.5 s
    if (last < first) { perOut[o] = { verdict: 'unverified' }; continue; }
    const res = [];
    for (let w = 0; w < windows; w++) {
      const j0 = Math.round(first + (windows > 1 ? (last - first) * w / (windows - 1) : 0)), r0 = prerollFrames + j0;
      if (r0 + CW > recording.length) continue;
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
