// A0 level ladder + branded ladder handles (engine-spec §9 A0, E-14b (c) v1.17/v1.18; AD §21 WD-1/WD-2, architecture
// §3.1/§11.3 binding).
//
// runLevelLadder: before the first run of a session, per channel 2 s pink at −50, −45, −40, −35 dBFS RMS (≤ the active cap),
// 0.5 s gaps, with exactly the run's stimulus shape (incl. E-03b HP). Before the first step: acoustic-input check (ambient
// broadband RMS over 1 s ≥ −110 dBFS, else 'ladder-no-acoustic-input'). Per step (last 1.5 s): mic broadband RMS and sample
// peak, in-band power (mains 200 Hz–5 kHz, sub 40–120 Hz); A0 abort table.
//
// WD-1: the result is an opaque, frozen HANDLE registered in a module-private WeakSet; its data lives in a module-private
// WeakMap. It is bound to the adapter session token (new per open(); renewed on close, device change and watchdog trip),
// deviceKey, rate, the governor's policy, the set of outputs and per output kind/trimDb/stimulusHpHz, and expires after
// 30 min. Callers never pass numbers: the ADAPTER asks resolveLadderExpectation(handle, checkedProgram, adapter) for the
// watchdog expectation of a program the governor has regenerated. Ladder steps use single-use step handles.

import { pinkProgram, SafetyError } from './io/adapter.js';
import { rfft } from './dsp/fft.js';
import { isVerifyReference, plausibilityRules, checkPlausibility, PLAUSIBILITY } from './verify.js';
import { NoiseEstimator } from './roomnoise.js';

export const LADDER_STEPS_DBFS = Object.freeze([-50, -45, -40, -35]);
export const LADDER_STEP_S = 2, LADDER_GAP_S = 0.5, LADDER_AMBIENT_S = 1;
export const LADDER_MAX_AGE_MS = 30 * 60 * 1000;                       // AE v1.17
export const LADDER_AMBIENT_FLOOR_DBFS = -110;                         // AE v1.17 (acoustic-input check)
export const PRE_LADDER_MAX_DBFS = -50;                                 // AE v1.18: before a valid ladder, per channel
export const PRE_LADDER_MAX_S = 2;                                      // Identify-length bursts only; level check needs a ladder
const BANDS = { main: [200, 5000], sub: [40, 120] };
const db10 = (x) => 10 * Math.log10(Math.max(x, 1e-300));

const brand = new WeakSet(), data = new WeakMap();
// monotonic clock (AD §22): a system clock change must not shift the 30 min age
const monotonic = () => globalThis.performance.now();
let now = monotonic;
/** TEST HOOK (Node only; throws in a browser, AD §22): inject a clock to test expiry. Not exported from index.js. */
export function _setLadderClock(fn) {
  if (typeof window !== 'undefined') throw new SafetyError('test-only', '_setLadderClock is a Node test hook');
  now = fn ?? monotonic;
}

function issue(kind, d) {
  const h = Object.freeze({ kind: `einmessen-ladder-${kind}` });
  brand.add(h); data.set(h, d);
  return h;
}
export const isLadderHandle = (h) => brand.has(h);
/** BUG-047 (AD LD-1): display info of an engine-issued STEP handle (for the adapters' 'playing' event), else null. */
export function ladderStepInfo(h) {
  const d = brand.has(h) ? data.get(h) : null;
  return d && d.kind === 'step' ? Object.freeze({ out: d.out, levelDbfs: d.levelDbfs, index: d.index ?? null, hpHz: d.hpHz ?? null, verify: !!d.verify, probe: !!d.probe }) : null;
}

/** Plain summary for display/persistence (never accepted back as a handle). */
export function ladderSummary(handle) {
  const d = brand.has(handle) ? data.get(handle) : null;
  if (!d || d.kind !== 'run') return null;
  const channels = {};
  for (const [out, c] of Object.entries(d.channels)) channels[out] = { kind: c.kind, trimDb: c.trimDb, stimulusHpHz: c.stimulusHpHz,
    refLevelDbfs: c.refLevelDbfs, ambientDbfs: db10(c.ambientMs), steps: c.steps.map((s) => ({ ...s })) };
  return { at: new Date(d.createdAtWallMs).toISOString(), sampleRate: d.sampleRate, deviceKey: d.deviceKey, channels };
}

function stats(x, fs, band) {
  let ss = 0, pk = 0;
  for (let i = 0; i < x.length; i++) { ss += x[i] * x[i]; const a = Math.abs(x[i]); if (a > pk) pk = a; }
  const N = 65536, X = rfft(x, N, Math.max(0, x.length - N)), df = fs / N;
  let pb = 0, all = 0;
  for (let k = 1; k < N / 2; k++) { const p = X.re[k] ** 2 + X.im[k] ** 2; all += p; if (k * df >= band[0] && k * df <= band[1]) pb += p; }
  const ms = ss / x.length;
  return { ms, rmsDbfs: db10(ms), peakDbfs: 20 * Math.log10(Math.max(pk, 1e-15)), inBand: all > 0 ? ms * pb / all : 0 };
}

async function captureWindow(adapter, client, startFrame, nFrames, what = 'capture') {
  // BUG-037: say WHICH window is not integer (the CaptureAssembler only says "integer frames"); never round here
  if (!Number.isInteger(startFrame) || !Number.isInteger(nFrames) || nFrames <= 0)
    throw Object.assign(new Error(`ladder ${what}: non-integer capture window (start ${startFrame}, frames ${nFrames}, rate ${adapter.openInfo?.sampleRate}); engine modules out of sync (stale cache)?`), { code: 'internal' });
  const { port1, port2 } = new MessageChannel();
  const p = client.capture(startFrame, nFrames, port1);
  adapter.capture(startFrame, nFrames, port2);
  return (await p).samples;
}

const sleepVirtual = (adapter, frames) => new Promise((r) => { const end = adapter.nowFrame() + frames; const t = () => (adapter.nowFrame() >= end ? r() : setTimeout(t, 5)); t(); });

/**
 * runLevelLadder({ adapter, client, channels: plan.channels (out, kind, trimDb, stimulusHpHz), onStep, signal })
 * → { ok: true, handle, summary } | { ok: false, code, message, channel, levelDbfs }
 * An aborted/tripped/refused ladder yields no handle, and every step handle it issued is dead.
 */
export async function runLevelLadder({ adapter, client, channels, onStep = () => {}, signal, plausibility, micCal = null }) {
  const info = adapter.openInfo, fs = info.sampleRate, policy = adapter.governor.policy, token = adapter.sessionToken;
  if (!token) throw new SafetyError('not-open', 'adapter not open');
  // §13.5 verify ladder (channels carry inputId): plausibility against an engine-issued prediction at the first step,
  // before anything louder (AE F-114: never above −50 dBFS before it passed); inputs with a tweeter get the probe HP
  const verify = channels.some((c) => c.inputId !== undefined);
  let rules = null;
  if (verify) {
    if (!isVerifyReference(plausibility?.reference)) return { ok: false, code: 'verify-reference-missing', message: 'a verify ladder needs verifyReference(predict) (engine-issued)', channel: null, levelDbfs: null };
    try { rules = plausibilityRules(plausibility); } catch (e) { return { ok: false, code: e.code, message: e.message, channel: null, levelDbfs: null }; }
    for (const c of channels) if (!plausibility.reference.perInput[c.inputId]) return { ok: false, code: 'verify-reference-missing', message: `no prediction for input ${c.inputId}`, channel: c.out, levelDbfs: null };
  }
  const steps = LADDER_STEPS_DBFS.filter((l) => l <= policy.capDbfsRms + 1e-9);
  const ladderId = {}, issued = [];
  const result = { channels: {} };
  let tripped = null;
  const off = adapter.on('error', (e) => { tripped = e; });
  const fail = (code, message, ch, levelDbfs) => {
    for (const h of issued) data.get(h).dead = true;
    return { ok: false, code, message, channel: ch?.out ?? null, levelDbfs: levelDbfs ?? null };
  };
  try {
    for (const ch of channels) {
      const band = BANDS[ch.kind] ?? BANDS.main;
      const a0 = adapter.nowFrame() + Math.round(0.05 * fs);
      const amb = stats(await captureWindow(adapter, client, a0, Math.round(LADDER_AMBIENT_S * fs), 'ambient'), fs, band);
      if (amb.rmsDbfs < LADDER_AMBIENT_FLOOR_DBFS)                     // WD-2: digital loopback or dead input
        return fail('ladder-no-acoustic-input', `input isn't acoustic (ambient ${amb.rmsDbfs.toFixed(1)} dBFS < ${LADDER_AMBIENT_FLOOR_DBFS}): digital loopback or dead input?`, ch, null);
      const r = { kind: ch.kind, trimDb: ch.trimDb ?? 0, stimulusHpHz: ch.stimulusHpHz ?? null, ambientMs: amb.ms, ambientInBand: amb.inBand,
                  steps: [], refLevelDbfs: null, pBroadband: null };
      result.channels[ch.out] = r;
      let prev = null, stepIndex = 0;
      // one ladder step: play pink at `level` with HP `hp`, capture, run the safety checks; → { x, st } or a failure object
      const playStep = async (level, hp, record) => {
        if (signal?.aborted) return { failed: fail('aborted', 'ladder stopped', ch, level) };
        const prog = pinkProgram({ out: ch.out, levelDbfsRms: level, durationS: LADDER_STEP_S, stimulusHpHz: hp, sampleRate: fs,
                                   ...(verify ? { verifyInputId: ch.inputId } : {}) });
        stepIndex++;
        const stepHandle = issue('step', { kind: 'step', ladderId, token, out: ch.out, levelDbfs: level, hpHz: hp, index: stepIndex, verify, probe: !record,
                                           expected: prev === null ? null : prev + 5, used: false, dead: false });
        issued.push(stepHandle);
        const start = adapter.nowFrame() + Math.round(0.3 * fs);
        const capP = captureWindow(adapter, client, start, Math.round(LADDER_STEP_S * fs), `step ${level} dBFS`);
        let pb;
        try { pb = adapter.play(prog, { startFrame: start, ladder: stepHandle }); }
        catch (e) { capP.catch(() => {}); throw e; }                   // a refused step: its capture must not become an unhandled rejection
        const [x, how] = await Promise.all([capP.catch((e) => e), pb.done]);
        if (tripped) return { failed: fail('watchdog-tripped', tripped.message, ch, level) };
        if (how !== 'ended' || !(x instanceof Float32Array)) return { failed: fail('aborted', 'ladder step did not complete', ch, level) };
        const st = stats(x.subarray(Math.round(0.5 * fs)), fs, band);
        if (record) { const step = { levelDbfs: level, rmsDbfs: st.rmsDbfs, peakDbfs: st.peakDbfs, inBandDbfs: db10(Math.max(st.inBand - amb.inBand, 1e-300)) }; r.steps.push(step); onStep({ out: ch.out, ...step }); }
        else onStep({ out: ch.out, levelDbfs: level, rmsDbfs: st.rmsDbfs, peakDbfs: st.peakDbfs, probe: true });
        if (st.peakDbfs >= -10) return { failed: fail('ladder-peak', `mic peak ${st.peakDbfs.toFixed(1)} dBFS ≥ −10 at ${level} dBFS`, ch, level) };
        if (st.rmsDbfs > -25) return { failed: fail('ladder-loud', `mic RMS ${st.rmsDbfs.toFixed(1)} dBFS > −25 at ${level} dBFS`, ch, level) };
        prev = st.rmsDbfs;
        return { x, st, prog };
      };
      let startIdx = 0;
      if (verify) {
        // F-114 v1.25/v1.27: plausibility BEFORE anything louder. Tweeter inputs: the probe (HP at the confirmed limit), then
        // the full-band ladder restarts at −50. 'inconclusive' (too few bands above the room noise) never passes; only with
        // the user's explicit consent (supervised) the check is repeated at −45 and −40, still with the probe.
        const route = adapter.governor.verifyRouting(ch.inputId);
        const probeHp = route && route.feedsHigh && !route.onlyHf ? route.probeHpHz : null;
        const hp = probeHp ?? (ch.stimulusHpHz ?? null);
        const ambX = await captureWindow(adapter, client, adapter.nowFrame() + Math.round(0.05 * fs), Math.round(PLAUSIBILITY.ambientS * fs), 'verify ambient');
        const ambEst = new NoiseEstimator({ fs, bands: 3, micCal }); ambEst.push(ambX);
        const ambient = ambEst.result().spectrum;
        const levels = plausibility.retryInconclusive === true ? steps.filter((l) => l <= PLAUSIBILITY.maxRetryLevelDbfs) : [steps[0]];
        let passedAt = null;
        for (const level of levels) {
          const res = await playStep(level, hp, probeHp === null);
          if (res.failed) return res.failed;
          const pc = checkPlausibility({ x: res.x.subarray(Math.round(0.5 * fs)), fs, program: res.prog, ref: plausibility.reference.perInput[ch.inputId], micCal,
                                         probeHpHz: probeHp, ambient, rules });
          r.plausibility = { status: pc.status, offsetDb: pc.offsetDb, rows: pc.rows, inconclusive: pc.inconclusive, evaluated: pc.evaluated, probeHpHz: probeHp, levelDbfs: level };
          if (pc.status === 'implausible') { const f = fail('verify-implausible', `input ${ch.inputId}: ${pc.rows.length} band(s) > ${rules.maxDevDb} dB off the prediction (${pc.rows.map((q) => `${Math.round(q.fHz)} Hz ${q.devDb.toFixed(1)} dB`).join(', ')})`, ch, level); f.rows = pc.rows; return f; }
          if (pc.status === 'ok') { passedAt = level; break; }
          await sleepVirtual(adapter, Math.round(LADDER_GAP_S * fs));
        }
        if (passedAt === null) { const f = fail('verify-inconclusive', `input ${ch.inputId}: too quiet against the room noise to check the filters (${r.plausibility.evaluated} band(s) evaluable): raise nothing, check the routing`, ch, levels[levels.length - 1]); f.plausibility = r.plausibility; return f; }
        if (probeHp !== null) { prev = null; r.steps = []; startIdx = 0; await sleepVirtual(adapter, Math.round(LADDER_GAP_S * fs)); }   // full band restarts at −50
        else { startIdx = steps.indexOf(passedAt) + 1; r.refLevelDbfs = passedAt; await sleepVirtual(adapter, Math.round(LADDER_GAP_S * fs)); }
      }
      for (const level of steps.slice(startIdx)) {
        const res = await playStep(level, ch.stimulusHpHz ?? null, true);
        if (res.failed) return res.failed;
        const st = res.st, sig = st.inBand - amb.inBand;
        if (r.steps.length >= 2 && sig >= 10 * amb.inBand) {
          const prevSig = Math.pow(10, r.steps[r.steps.length - 2].inBandDbfs / 10);
          if (prevSig >= 10 * amb.inBand) {
            const d = db10(sig) - db10(prevSig);
            if (d > 7 || d < 3) return fail('ladder-nonlinear', `level step +5 dB gave ${d.toFixed(1)} dB at the mic (expected 3…7)`, ch, level);
          }
        }
        if (level === steps[steps.length - 1] && sig < 10 * amb.inBand) return fail('ladder-no-signal', 'no signal at the top step: check routing (A0)', ch, level);
        r.refLevelDbfs = level; r.pBroadband = Math.max(st.ms - amb.ms, 0);
        await sleepVirtual(adapter, Math.round(LADDER_GAP_S * fs));
      }
    }
    if (adapter.sessionToken !== token) return fail('ladder-stale', 'the audio session changed during the ladder', null, null);
    const handle = issue('run', { kind: 'run', token, deviceKey: adapter.deviceKey(), sampleRate: fs, policy, verify,
                                 outs: new Set(channels.map((c) => c.out)), channels: result.channels, createdAtMs: now(), createdAtWallMs: Date.now() });   // expiry: monotonic; display: wall clock
    for (const h of issued) data.get(h).dead = true;                  // step handles end with the ladder
    return { ok: true, handle, summary: ladderSummary(handle) };
  } finally { off(); }
}

/** Expected broadband mic level of channel c at level L from its ladder data (AE formula, ambient-subtracted P_c). */
const channelPower = (c, level) => c.pBroadband * Math.pow(10, (level - c.refLevelDbfs) / 10);

function checkRun(d, adapter) {
  if (d.dead) throw new SafetyError('ladder-stale', 'ladder handle is no longer valid');
  if (d.token !== adapter.sessionToken) throw new SafetyError('ladder-stale', 'ladder ran in another audio session (reopen, device change or watchdog trip): run it again');
  if (d.deviceKey !== adapter.deviceKey() || d.sampleRate !== adapter.openInfo?.sampleRate) throw new SafetyError('ladder-stale', 'ladder ran on another device or rate');
  if (d.policy !== adapter.governor.policy) throw new SafetyError('ladder-stale', 'the safety policy changed since the ladder');
  if (now() - d.createdAtMs > LADDER_MAX_AGE_MS) throw new SafetyError('ladder-stale', 'ladder older than 30 min: run it again');
}

function planExpectation(d, plan) {
  let amb = 0, sum = 0;
  for (const ch of plan.channels) {
    const c = d.channels[ch.out];
    if (!d.outs.has(ch.out) || !c) throw new SafetyError('ladder-stale', `output ${ch.out + 1} was not part of the ladder`);
    if ((c.trimDb ?? 0) !== (ch.trimDb ?? 0)) throw new SafetyError('ladder-stale', `trim of output ${ch.out + 1} changed since the ladder`);
    if ((c.stimulusHpHz ?? null) !== (ch.stimulusHpHz ?? null)) throw new SafetyError('ladder-stale', `stimulus HP of output ${ch.out + 1} changed since the ladder`);
    if (c.kind !== ch.kind) throw new SafetyError('ladder-stale', `kind of output ${ch.out + 1} changed since the ladder`);
    amb = Math.max(amb, c.ambientMs);
    sum += channelPower(c, plan.levelDbfsRms + (ch.trimDb ?? 0));
  }
  return db10(amb + sum);
}

/**
 * Non-throwing check for the UI (disabled reasons, ok/stale chips) — exactly the rules play() applies to a measurement
 * plan. Returns { ok: true } | { ok: false, code: 'ladder-required'|'ladder-untrusted'|'ladder-stale', what }.
 * Display only: enforcement stays in play().
 */
export function ladderCheck(handle, plan, adapter) {
  try {
    if (!handle) throw new SafetyError('ladder-required', 'no level ladder in this audio session');
    if (!brand.has(handle)) throw new SafetyError('ladder-untrusted', 'not an engine-issued ladder handle');
    const d = data.get(handle);
    if (d.kind !== 'run') throw new SafetyError('ladder-untrusted', 'a step handle cannot start a measurement');
    checkRun(d, adapter);
    planExpectation(d, plan);
    return { ok: true };
  } catch (e) {
    if (!(e instanceof SafetyError)) throw e;
    return { ok: false, code: e.code, what: e.message };
  }
}

/**
 * The watchdog expectation for a GOVERNOR-CHECKED program (called by the adapters inside play(); never by callers).
 * Returns expected mic RMS in dBFS, or null (rules a/b/d only). Throws SafetyError:
 *   'ladder-required'  multinoise without a handle; pink > −50 dBFS or > 2 s without a handle (AE v1.18)
 *   'ladder-untrusted' not an engine-issued handle (copy, JSON, proxy, forged object)
 *   'ladder-stale'     another session/device/rate/policy, expired, dead step handle, or an output/trim/HP/kind mismatch
 */
export function resolveLadderExpectation(handle, checked, adapter) {
  if (handle !== undefined && handle !== null && !brand.has(handle))
    throw new SafetyError('ladder-untrusted', 'not an engine-issued ladder handle (copied, serialised or forged)');
  const pv = checked.provenance;
  if (checked.signalType === 'multinoise') {
    if (!handle) throw new SafetyError('ladder-required', 'a measurement needs the level ladder of this audio session (E-14b c)');
    const d = data.get(handle);
    if (d.kind !== 'run') throw new SafetyError('ladder-untrusted', 'a step handle cannot start a measurement');
    // §13.5: a verify run needs a verify ladder (its plausibility passed for every channel); a design run a design ladder
    if ((pv.plan.kind === 'verify') !== !!d.verify) throw new SafetyError('ladder-stale', pv.plan.kind === 'verify' ? 'a verify run needs the verify ladder (plausibility)' : 'a verify ladder cannot start a design measurement');
    checkRun(d, adapter);
    return planExpectation(d, pv.plan);
  }
  // US-008 preview (AE F-105): a run handle covering EVERY playing output with the same kind/trim/HP is required.
  // Expectation per AE Q2: 10·log10(ambient + Σ_out P_c·10^((rendered RMS_out − L_ref,c)/10)), from the actual rendered RMS
  // (incl. a shared driver's L+R sum). Through a low-pass the acoustic conversion differs from the ladder pink, so (c) can
  // read up to ~5 dB low; the +10 dB margin covers it. The 30 min age is checked at play start (not during the preview).
  if (pv.kind === 'preview-render') {
    if (!handle) throw new SafetyError('preview-needs-ladder', 'a preview needs the level ladder of this audio session for every output (F-105)');
    const d = data.get(handle);
    if (d.kind !== 'run') throw new SafetyError('ladder-untrusted', 'a step handle cannot start a preview');
    checkRun(d, adapter);
    const rp = pv.render.provenance;
    let amb = 0, sum = 0;
    for (const [outS, po] of Object.entries(rp.perOut)) {
      const out = Number(outS), c = d.channels[out];
      if (!d.outs.has(out) || !c || c.refLevelDbfs === null) throw new SafetyError('preview-needs-ladder', `output ${out + 1} was not part of the ladder`);
      if ((c.trimDb ?? 0) !== (po.trimDb ?? 0)) throw new SafetyError('ladder-stale', `trim of output ${out + 1} differs from the ladder`);
      if ((c.stimulusHpHz ?? null) !== (po.stimulusHpHz ?? null)) throw new SafetyError('ladder-stale', `stimulus HP of output ${out + 1} differs from the ladder`);
      if (c.kind !== po.kind) throw new SafetyError('ladder-stale', `kind of output ${out + 1} differs from the ladder`);
      amb = Math.max(amb, c.ambientMs);
      sum += channelPower(c, pv.render.rms[out]);
    }
    return db10(amb + sum);
  }
  // US-007 live TF (AE Q5, QE #3): continuous output → a RUN handle of this session, checked again on every Extend
  // (30 min age, token), same expectation rule as a level check on that output (WD-4: the continuation carries it)
  if (pv.kind === 'live-tf') {
    if (!handle) throw new SafetyError('ladder-required', 'the live TF needs the level ladder of this audio session (E-14b c)');
    const d = data.get(handle);
    if (d.kind !== 'run') throw new SafetyError('ladder-untrusted', 'a step handle cannot start the live TF');
  }
  // pink (ladder step, identify, level check)
  const out = pv.out, level = pv.levelDbfsRms, hp = pv.stimulusHpHz ?? null;
  if (!handle) {
    if (level > PRE_LADDER_MAX_DBFS + 1e-9 || pv.durationS > PRE_LADDER_MAX_S)
      throw new SafetyError('ladder-required', `before the ladder: ≤ ${PRE_LADDER_MAX_DBFS} dBFS and ≤ ${PRE_LADDER_MAX_S} s per burst (E-14b v1.18); the level check needs the ladder`);
    return null;
  }
  const d = data.get(handle);
  if (d.kind === 'step') {
    if (d.dead || d.used) throw new SafetyError('ladder-stale', 'ladder step handle already used or expired');
    if (d.token !== adapter.sessionToken) throw new SafetyError('ladder-stale', 'ladder step from another audio session');
    if (d.out !== out || d.levelDbfs !== level || d.hpHz !== hp || pv.durationS !== LADDER_STEP_S)
      throw new SafetyError('ladder-stale', 'ladder step handle does not match this step (output, level, HP or duration)');
    d.used = true;
    return d.expected;
  }
  checkRun(d, adapter);
  const c = d.channels[out];
  if (!c || c.refLevelDbfs === null) throw new SafetyError('ladder-stale', `output ${out + 1} was not part of the ladder`);
  if ((c.stimulusHpHz ?? null) !== hp) throw new SafetyError('ladder-stale', `stimulus HP of output ${out + 1} differs from the ladder`);
  return db10(c.ambientMs + channelPower(c, level));
}
