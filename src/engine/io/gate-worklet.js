// Output gate on the audio thread (architecture §3.1, AD A-1): dead-man switch independent of the main thread.
// Loaded with audioWorklet.addModule(); browser only (registerProcessor at top level). Messages on node.port:
// { type: 'arm' } | { type: 'heartbeat' } | { type: 'stop', reason } | { type: 'disarm' }. Posts { type: 'tripped' | 'armed' | 'disarmed' }.
import { GateCore } from './gate-core.js';
import { GATE_PROCESSOR_NAME } from './gate-constants.js';

class GateProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.core = new GateCore(sampleRate);
    this.port.onmessage = ({ data }) => {
      if (data?.type === 'arm') this.core.arm(currentTime);
      else if (data?.type === 'heartbeat') this.core.heartbeat(currentTime, data.sentMs ?? null);
      else if (data?.type === 'stop') this.core.stop(data.reason ?? 'stop');
      else if (data?.type === 'disarm') this.core.disarm();
      else if (data?.type === 'expect') { try { this.core.expect(data.dbfs); } catch { this.core.trip('watchdog:bad-expectation'); } }
      else if (data?.type === 'expect-peak') this.core.expectPeak(data.peak);
      else if (data?.type === 'tighten') this.core.tighten(data.db);   // E-93 MP-2 (only up)
      else if (data?.type === 'rms-abs-limit') this.core.rmsAbsLimit(data.dbfs);   // E-93 v1.111 BS-1 (only down)
      else if (data?.type === 'lower-signal') this.core.lowerSignalExpectation(data.db);   // E-94 PC-1 (tighten only)
      else if (data?.type === 'active-until') this.core.activeUntil(data.atS);   // hotfix 3: mic rules only while a program plays
      else if (data?.type === 'relative-from') this.core.relativeFrom(data.atS);   // audit set: rule (c) only once the programme sounds
      else if (data?.type === 'relative') this.core.suspendRelative(data.suspended === true);   // EE-1 (ladder programs only, adapter-gated)
      else if (data?.type === 'hold') { try { this.core.hold(data.atS, data.db, data.expectAtS); } catch { this.core.trip('watchdog:bad-expectation'); } }
      else if (data?.type === 'expect-env') { try { this.core.expectEnvelope(data.spec); } catch { this.core.trip('watchdog:bad-expectation'); } }
      else if (data?.type === 'probe') {
        // read-only observable (QE offline check, AD §52 T4-W): the effective peak limit and watchdog expectation now
        const c = this.core, t = currentTime, lim = c.peakHold && t >= c.peakHold.atS ? c.peakHold.limit : c.peakLimit;
        this.port.postMessage({ type: 'probe', atS: t, peakLimit: lim, expectDb: c.wd.expectedAt(t, 0, 0), measuredDb: c.wd.rms300Dbfs(), relativeActive: !c.wd.relSuspended, armed: c.armed, tripped: c.tripped });
      }
      else if (data?.type === 'watchdog-port') {
        // dedicated capture → gate channel (E-14b): { s: Σx², p: peak, n } per mic render quantum
        data.port.onmessage = ({ data: q }) => this.core.micQuantum(q.s, q.p, q.n, currentTime);
        data.port.start?.();
      }
    };
  }
  process(inputs, outputs) {
    this.core.process(inputs[0] ?? [], outputs[0], currentTime);
    for (const e of this.core.takeEvents()) this.port.postMessage({ ...e, atS: currentTime });
    return true;
  }
}
registerProcessor(GATE_PROCESSOR_NAME, GateProcessor);
