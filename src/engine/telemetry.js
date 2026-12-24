// D-059 (owner): live telemetry so agents can read every number. createTelemetry({ adapter, live?, periodMs = 250 })
// → { subscribe(cb) → unsubscribe, close() }. Every periodMs (≈ 4×/s) while the adapter is open, each subscriber gets ONE
// JSON-safe record (version TELEMETRY_VERSION):
//   { v, t (ms epoch), seq, audio: { open, state, sampleRate, nowFrame }, outputs: { [out]: { levelDbfs, kind, programId } },
//     program: { id, kind, startFrame, endFrame, rampMode, hold } | null, attestation: { source, ageS } | null,
//     ladder: { …latest streaming check: outs, phase, levelDbfs, rmsDbfs, peakDbfs, inBandDbfs, coherentDbfs, delayMs, present, ambientInBandDbfs, … } | null,
//     ambient, mic: { rmsDbfs, peakDbfs, lasDbfs, lcpeakDbfs, lafDbfs }, watchdog: { expectedDbfs, measuredDbfs, marginDb } | null,
//     gate: { armed, tripped, peakLimitDbfs } | null, events: [ { seq, kind, at, code?, … } since the last record ] }.
// PURE OBSERVER: it only listens to adapter events, reads public getters (nowFrame, openInfo, governor.armed, the
// adapter's telemetryProbe) and the write-only telemetry bus. It never calls play/stop/arm/attest/setTopology/capture or
// anything that changes state; subscribers run in their own task (setTimeout) and their exceptions are swallowed, so a
// subscriber can neither block nor reach back into the engine. Cost on the main thread: one small object per tick.
import { tRead, plain } from './telemetry-bus.js';

export const TELEMETRY_VERSION = 1;

/** Applied level of each output now, from the 'playing' event (ramp summary) and a 'held' event: target + envelope. */
export function outputLevelsAt(prog, nowFrame, fs) {
  if (!prog) return {};
  const out = {};
  if (nowFrame < prog.startFrame || nowFrame >= (prog.stopFrame ?? prog.endFrame)) return out;
  const r = prog.ramp, t = (nowFrame - prog.startFrame) / fs;
  const top = Math.max(...Object.values(prog.levelDbfsRms));
  let env = 0;                                                       // dB relative to the loudest output's target
  if (r) {
    const startS = 0.05 + (r.holdS ?? 0), rise = r.toDbfs - r.fromDbfs;
    env = (r.fromDbfs - r.toDbfs) + Math.min(rise, Math.max(0, (t - startS) * r.rateDbPerS));
    if (nowFrame >= r.rampEndFrame) env = 0;
  }
  let lvTop = top + env;
  if (prog.hold && nowFrame >= prog.hold.atFrame) lvTop = Math.min(lvTop, prog.hold.levelDbfs);
  for (const [o, L] of Object.entries(prog.levelDbfsRms)) out[o] = { levelDbfs: L + (lvTop - top), kind: prog.kind, programId: prog.id };
  return out;
}

export function createTelemetry({ adapter, live = null, periodMs = 250, clock = () => Date.now() } = {}) {
  const subs = new Set();
  let prog = null, progSeq = 0, recSeq = 0, busSeq = 0, state = null, timer = null, closed = false;
  const pending = [];                                                // adapter events since the last record
  const mic = { rmsDbfs: null, peakDbfs: null, lasDbfs: null, lafDbfs: null, lcpeakDbfs: null, lasDbSpl: null, lcpeakDbSpl: null };
  const offs = [];
  const fs = () => adapter.openInfo?.sampleRate ?? 48000;
  const on = (ev, fn) => { try { const off = adapter.on(ev, (x) => { try { fn(x); } catch { /* observer only */ } }); if (typeof off === 'function') offs.push(off); } catch { /* unknown event on this adapter */ } };
  on('playing', (e) => {
    if (e.playing) prog = { ...plain(e), id: ++progSeq, stopFrame: null, hold: null, levelDbfsRms: { ...e.levelDbfsRms }, ramp: e.ramp ? { ...e.ramp } : null };
    else { if (prog) prog.stopFrame = adapter.nowFrame?.() ?? prog.endFrame; pending.push({ kind: 'program-end', at: clock(), reason: e.reason ?? null }); }
  });
  on('held', (e) => { if (prog) prog.hold = { levelDbfs: e.levelDbfs, atFrame: e.atFrame }; pending.push({ kind: 'hold', at: clock(), ...plain(e) }); });
  on('error', (e) => pending.push({ kind: 'error', at: clock(), ...plain(e) }));
  on('state', (s) => { state = s; pending.push({ kind: 'state', at: clock(), state: s }); });
  let meterOff = null, slmOff = null;
  const attachMeters = () => {
    if (!meterOff && adapter.openInfo && typeof adapter.meter === 'function') {
      try { meterOff = adapter.meter((m) => { mic.rmsDbfs = plain(m.rmsDbfs); mic.peakDbfs = plain(m.peakDbfs); }); } catch { meterOff = null; }
    }
    if (!slmOff && live && typeof live.subscribe === 'function') {
      try {
        const a = live.subscribe({ layer: 'slm', weighting: 'A', timeWeighting: 'S' }, (ev) => { mic.lasDbfs = plain(ev.levelDbfs); mic.lcpeakDbfs = plain(ev.lcpeakDbfs); mic.lasDbSpl = plain(ev.spl?.levelDb); mic.lcpeakDbSpl = plain(ev.spl?.lcpeakDb); });
        const f = live.subscribe({ layer: 'slm', weighting: 'A', timeWeighting: 'F' }, (ev) => { mic.lafDbfs = plain(ev.levelDbfs); });
        slmOff = () => { try { a?.(); } catch { /* gone */ } try { f?.(); } catch { /* gone */ } };
      } catch { slmOff = null; }
    }
  };
  const record = () => {
    const open = !!adapter.openInfo;
    if (open) attachMeters();
    const nowFrame = open ? adapter.nowFrame() : null;
    const bus = tRead(busSeq); busSeq = bus.seq;
    let probe = null; try { probe = adapter.telemetryProbe?.() ?? null; } catch { probe = null; }
    const att = prog?.chainAttestation ? { source: prog.chainAttestation.source, ageS: Number.isFinite(prog.chainAttestation.at) ? (clock() - prog.chainAttestation.at) / 1000 : null } : null;
    const rec = {
      v: TELEMETRY_VERSION, t: clock(), seq: ++recSeq,
      audio: { open, state, sampleRate: open ? fs() : null, nowFrame, armed: !!adapter.governor?.armed, rampMode: adapter.governor?.rampMode ?? null },
      outputs: open ? outputLevelsAt(prog, nowFrame, fs()) : {},
      program: prog ? { id: prog.id, kind: prog.kind, outs: prog.outs, levelDbfsRms: prog.levelDbfsRms, startFrame: prog.startFrame, endFrame: prog.endFrame, stopFrame: prog.stopFrame, rampMode: prog.rampMode, hold: prog.hold } : null,
      attestation: att,
      ladder: bus.latest.ladder ?? null, ambient: bus.latest.ambient ?? null,
      mic: { ...mic },
      watchdog: probe?.watchdog ?? null, gate: probe?.gate ?? null,
      events: [...pending.splice(0), ...bus.events],
    };
    const out = plain(rec);
    out.events = (rec.events ?? []).map((e) => plain(e));               // plain() caps arrays at 64; events are already bounded per tick
    for (const cb of subs) setTimeout(() => { try { cb(out); } catch { /* a subscriber never reaches the engine */ } }, 0);
  };
  const tick = () => { if (closed) return; try { if (subs.size) record(); } catch { /* telemetry never throws into the engine */ } timer = setTimeout(tick, periodMs); timer.unref?.(); };
  timer = setTimeout(tick, periodMs); timer.unref?.();
  return {
    subscribe(cb) { if (typeof cb !== 'function') throw new TypeError('telemetry.subscribe(cb)'); subs.add(cb); return () => subs.delete(cb); },
    close() { closed = true; clearTimeout(timer); subs.clear(); for (const off of offs) { try { off(); } catch { /* gone */ } } try { meterOff?.(); } catch { /* gone */ } try { slmOff?.(); } catch { /* gone */ } },
  };
}
