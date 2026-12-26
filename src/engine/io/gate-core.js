// Pure state machine of the output gate (used by gate-worklet.js on the audio thread; unit-tested in Node).
// Passes audio only while armed AND a heartbeat arrived within GATE_TRIP_MS. Trip/STOP/disarm → linear fade to 0 over
// GATE_FADE_MS, then muted and LATCHED until an explicit arm. Arming never ramps up by itself: the gain rises only while
// healthy (fade-in over the same 50 ms); the measurement fades are on the master gain upstream.
// The acoustic watchdog (E-14b) is part of the gate: mic quanta from the capture worklet (micQuantum) trip it like a
// missed heartbeat, with reason 'watchdog:<rule>'.
import { GATE_TRIP_MS, GATE_FADE_MS } from './gate-constants.js';
import { Watchdog } from './watchdog.js';
const OUTPUT_CEILING = Math.pow(10, -3 / 20);                           // E-90: −3 dBFS absolute output-peak ceiling

export class GateCore {
  constructor(sampleRate) {
    this.fs = sampleRate;
    this.armed = false;
    this.tripped = false;
    this.lastHeartbeatS = -Infinity;
    this.gain = 0;
    this.step = 1 / Math.max(1, Math.round(GATE_FADE_MS / 1000 * sampleRate));
    this.events = [];
    this.wd = new Watchdog(sampleRate);
    this.peakLimit = OUTPUT_CEILING;
    this.peakHold = null;
  }
  arm(nowS) { this.armed = true; this.tripped = false; this.lastHeartbeatS = nowS; this.wd.arm(nowS); this.peakHold = null; this.events.push({ type: 'armed' }); }
  /** Expected mic RMS for watchdog rule (c), finite dBFS or null. Set per playback, before 'arm'… or right after. */
  expect(dbfs) { this.wd.expect(dbfs); }
  /**
   * E90-1 (AE v1.47): the per-program expected max output peak (linear: the governor-checked buffer peak + 1 dB, ≤ −3 dBFS).
   * A larger sample anywhere in the program → trip 'output-peak' (a wrong graph, a doubled buffer). null → only the ceiling.
   */
  expectPeak(linear) { this.peakLimit = Number.isFinite(linear) && linear > 0 ? Math.min(linear, OUTPUT_CEILING) : OUTPUT_CEILING; this.peakHold = null; }
  /** HOLD-1: from audio time atS the output is ≤ db (≤ 0 dB) below the program: the watchdog expectation and the peak limit follow. */
  // the output peak limit from atS (the output itself); the expectation from expectAtS (the mic hears it D + window later)
  hold(atS, db, expectAtS = atS) { this.wd.hold(Math.max(atS, expectAtS), db); this.peakHold = { atS, limit: this.peakLimit * Math.pow(10, Math.min(0, db) / 20) }; }
  /** E-70: expectation following the gain envelope (watchdog.js watchSpec). */
  expectEnvelope(spec) { this.wd.expectEnvelope(spec); }
  /** E-70e EE-1: rule (c) suspended / active for the playing LADDER program (the adapter decides from the program's handle). */
  suspendRelative(on) { this.wd.suspendRelative(on); }
  lowerSignalExpectation(db) { return this.wd.lowerSignalExpectation(db); }   // E-94 PC-1 (tighten only)
  /** Hotfix 3 (D-062): the mic rules judge only until this audio time (the program's end + fade + chain latency). */
  activeUntil(atS) { this.wd.setActiveUntil(atS); }
  /** Audit set: rule (c) judged only from atS (the programme's start + output latency) on. */
  relativeFrom(atS) { this.wd.setRelativeFrom(atS); }
  /** E-93 MP-2: the session's (a)/(b) tightening (dB, only up). */
  tighten(db) { this.wd.setTightening(db); }
  /** E-93 v1.111 BS-1: the session's SPL-derived (b) floor (dBFS, only down). */
  rmsAbsLimit(dbfs) { this.wd.setRmsAbsLimit(dbfs); }
  /** One mic render quantum (from the capture worklet over the dedicated port, or injected in tests/sim). */
  micQuantum(sumSq, peak, n, nowS) {
    if (!this.armed || this.tripped) return;
    const r = this.wd.quantum(sumSq, peak, n, nowS);
    // diagnostic (audit set, live 10:11:17): the expectation and the 300 ms mic RMS AT the trip, from the watchdog itself
    if (r) { const e = this.wd.expectedAt(nowS, 0, 0); this.trip(`watchdog:${r}`, { atS: nowS, expectedDbfs: Number.isFinite(e) ? e : null, measuredDbfs: this.wd.rms300Dbfs(), relativeFromS: Number.isFinite(this.wd.relativeFromS) ? this.wd.relativeFromS : null }); }
  }
  /** sentMs: the main thread's performance.now() at send (diagnostic only: the trace of the last 64 beats). */
  heartbeat(nowS, sentMs = null) {
    this.lastHeartbeatS = nowS;
    (this.hbTrace ??= []).push([nowS, sentMs]); if (this.hbTrace.length > 64) this.hbTrace.shift();
  }
  stop(reason = 'stop') { this.trip(reason); }
  disarm() { if (this.armed) { this.armed = false; this.events.push({ type: 'disarmed' }); } }
  trip(reason, extra = null) {
    if (!this.tripped) { this.tripped = true; this.events.push({ type: 'tripped', reason, ...(extra ?? {}) }); }
    this.armed = false;
    this.wd.disarm();
  }
  /** Is output allowed at time nowS (s, audio clock)? Trips on a missed heartbeat. */
  healthy(nowS) {
    if (this.armed && nowS - this.lastHeartbeatS > GATE_TRIP_MS / 1000) this.trip('heartbeat-missed', { trace: [...(this.hbTrace ?? [])], tripAtS: nowS });
    if (this.armed) { const r = this.wd.poll(nowS); if (r) this.trip(`watchdog:${r}`); }
    return this.armed && !this.tripped;
  }
  /** Process one block: input/output = arrays of Float32Array channels (output written). */
  process(inputs, outputs, nowS) {
    let ok = this.healthy(nowS);
    const n = outputs[0]?.length ?? 0;
    if (ok) {                                                            // E90-1: the program's output must stay within its peak
      const lim = this.peakHold && nowS >= this.peakHold.atS ? this.peakHold.limit : this.peakLimit;
      for (let c = 0; c < outputs.length && ok; c++) { const x = inputs[c]; if (!x) continue; for (let i = 0; i < x.length; i++) { const v = x[i] < 0 ? -x[i] : x[i]; if (v > lim) { this.trip('output-peak', { peak: v, limit: lim }); ok = false; break; } } }
    }
    for (let i = 0; i < n; i++) {
      if (ok) { if (this.gain < 1) this.gain = Math.min(1, this.gain + this.step); }
      else if (this.gain > 0) this.gain = Math.max(0, this.gain - this.step);
      for (let c = 0; c < outputs.length; c++) outputs[c][i] = (inputs[c] ? inputs[c][i] : 0) * this.gain;
    }
  }
  takeEvents() { const e = this.events; this.events = []; return e; }
}
