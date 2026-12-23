// Pure state machine of the output gate (used by gate-worklet.js on the audio thread; unit-tested in Node).
// Passes audio only while armed AND a heartbeat arrived within GATE_TRIP_MS. Trip/STOP/disarm → linear fade to 0 over
// GATE_FADE_MS, then muted and LATCHED until an explicit arm. Arming never ramps up by itself: the gain rises only while
// healthy (fade-in over the same 50 ms); the measurement fades are on the master gain upstream.
// The acoustic watchdog (E-14b) is part of the gate: mic quanta from the capture worklet (micQuantum) trip it like a
// missed heartbeat, with reason 'watchdog:<rule>'.
import { GATE_TRIP_MS, GATE_FADE_MS } from './gate-constants.js';
import { Watchdog } from './watchdog.js';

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
  }
  arm(nowS) { this.armed = true; this.tripped = false; this.lastHeartbeatS = nowS; this.wd.arm(nowS); this.events.push({ type: 'armed' }); }
  /** Expected mic RMS for watchdog rule (c), finite dBFS or null. Set per playback, before 'arm'… or right after. */
  expect(dbfs) { this.wd.expect(dbfs); }
  /** E-70: expectation following the gain envelope (watchdog.js watchSpec). */
  expectEnvelope(spec) { this.wd.expectEnvelope(spec); }
  /** One mic render quantum (from the capture worklet over the dedicated port, or injected in tests/sim). */
  micQuantum(sumSq, peak, n, nowS) {
    if (!this.armed || this.tripped) return;
    const r = this.wd.quantum(sumSq, peak, n, nowS);
    if (r) this.trip(`watchdog:${r}`);
  }
  heartbeat(nowS) { this.lastHeartbeatS = nowS; }
  stop(reason = 'stop') { this.trip(reason); }
  disarm() { if (this.armed) { this.armed = false; this.events.push({ type: 'disarmed' }); } }
  trip(reason) {
    if (!this.tripped) { this.tripped = true; this.events.push({ type: 'tripped', reason }); }
    this.armed = false;
    this.wd.disarm();
  }
  /** Is output allowed at time nowS (s, audio clock)? Trips on a missed heartbeat. */
  healthy(nowS) {
    if (this.armed && nowS - this.lastHeartbeatS > GATE_TRIP_MS / 1000) this.trip('heartbeat-missed');
    if (this.armed) { const r = this.wd.poll(nowS); if (r) this.trip(`watchdog:${r}`); }
    return this.armed && !this.tripped;
  }
  /** Process one block: input/output = arrays of Float32Array channels (output written). */
  process(inputs, outputs, nowS) {
    const ok = this.healthy(nowS);
    const n = outputs[0]?.length ?? 0;
    for (let i = 0; i < n; i++) {
      if (ok) { if (this.gain < 1) this.gain = Math.min(1, this.gain + this.step); }
      else if (this.gain > 0) this.gain = Math.max(0, this.gain - this.step);
      for (let c = 0; c < outputs.length; c++) outputs[c][i] = (inputs[c] ? inputs[c][i] : 0) * this.gain;
    }
  }
  takeEvents() { const e = this.events; this.events = []; return e; }
}
