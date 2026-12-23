// Capture worklet (engine-spec E-15/E-17, architecture §13.1): numberOfOutputs = 0, WRITES NO OUTPUT. Two consumers:
//  - measurement port ({ type: 'port', port, startFrame, endFrame }): frame-stamped chunks of channel 0 for
//    [startFrame, endFrame), then the port is closed; a missing input → { type: 'gap' } (never zero-filled, E-17);
//  - live port ({ type: 'port', role: 'live', port }): continuous chunks until { type: 'end', role: 'live' } — the live
//    worker drops/counts what it can't process; postMessage never blocks the audio thread.
// Chunks are { type: 'chunk', frame, data: Float32Array } of up to CAPTURE_CHUNK_FRAMES frames.
// A SEPARATE instance serves the programme input (§13.2: { type: 'port', role: 'programme', port, channels }): multi-
// channel chunks, never a measurement or watchdog consumer.
import { CAPTURE_PROCESSOR_NAME, CAPTURE_CHUNK_FRAMES } from './gate-constants.js';

class Stream {
  constructor(port, startFrame = -Infinity, endFrame = Infinity) {
    this.port = port; this.startFrame = startFrame; this.endFrame = endFrame;
    this.buf = new Float32Array(CAPTURE_CHUNK_FRAMES); this.fill = 0; this.bufFrame = 0; this.started = false;
  }
  flush() {
    if (!this.fill) return;
    const d = this.buf.slice(0, this.fill);
    this.port.postMessage({ type: 'chunk', frame: this.bufFrame, data: d }, [d.buffer]);
    this.fill = 0;
  }
  /** returns false when the stream is finished */
  feed(x, f) {
    const n = x.length;
    if (f + n <= this.startFrame) return true;
    if (!this.started && Number.isFinite(this.startFrame) && f > this.startFrame) {
      // registered after its start had passed (D1): say so precisely instead of a generic gap
      this.port.postMessage({ type: 'gap', frame: f, reason: 'registered-late', lateFrames: f - this.startFrame }); this.port.close(); return false;
    }
    this.started = true;
    if (this.fill > 0 && f !== this.bufFrame + this.fill) this.flush();   // skipped quanta → consumers see the gap
    if (this.fill === 0) this.bufFrame = f;
    for (let i = 0; i < n; i++) this.buf[this.fill++] = x[i];
    const ended = f + n >= this.endFrame;
    if (this.fill >= CAPTURE_CHUNK_FRAMES - 127 || ended) this.flush();
    if (ended) { this.port.close(); return false; }
    return true;
  }
}

/** Programme stream (§13.2): continuous chunks of the selected input channels, { frame, data: ch[0], channels: [...] }. */
class MultiStream {
  constructor(port, channels) { this.port = port; this.ch = channels; this.bufs = channels.map(() => new Float32Array(CAPTURE_CHUNK_FRAMES)); this.fill = 0; this.bufFrame = 0; }
  flush() {
    if (!this.fill) return;
    const chans = this.bufs.map((b) => b.slice(0, this.fill));
    this.port.postMessage({ type: 'chunk', frame: this.bufFrame, data: chans[0], channels: chans }, chans.map((c) => c.buffer));
    this.fill = 0;
  }
  feed(inp, f) {
    const n = inp[0].length;
    if (this.fill > 0 && f !== this.bufFrame + this.fill) this.flush();
    if (this.fill === 0) this.bufFrame = f;
    this.ch.forEach((c, j) => { const x = inp[c] ?? inp[0]; this.bufs[j].set(x, this.fill); });
    this.fill += n;
    if (this.fill >= CAPTURE_CHUNK_FRAMES - 127) this.flush();
  }
}

class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.meas = null; this.live = null; this.wd = null; this.prog = null;
    this.port.onmessage = ({ data }) => {
      if (data?.type === 'watchdog-port') { this.wd = data.port; return; }
      if (data?.type === 'port' && data.role === 'programme') { this.prog?.port.close(); this.prog = new MultiStream(data.port, data.channels); return; }
      if (data?.type === 'end' && data.role === 'programme') { this.prog?.flush(); this.prog?.port.close(); this.prog = null; return; }
      if (data?.type === 'port' && data.role === 'live') { this.live?.port.close(); this.live = new Stream(data.port); }
      else if (data?.type === 'port') { this.meas?.port.close(); this.meas = new Stream(data.port, data.startFrame, data.endFrame); this.meas.id = data.id ?? null; }
      else if (data?.type === 'end' && data.role === 'live') { this.live?.flush(); this.live?.port.close(); this.live = null; }
      else if (data?.type === 'end') {                                   // CL-1: by id (an 'end' for an older capture never ends a newer one)
        if (this.meas && (data.id === undefined || data.id === this.meas.id)) { this.meas.port.close(); this.meas = null; }
      }
    };
  }
  process(inputs) {
    const x = inputs[0]?.[0], f = currentFrame;
    if (this.prog) { if (x) this.prog.feed(inputs[0], f); return true; }   // programme instance: no watchdog, no measurement
    if (!x) {                       // input disconnected (track ended): never fill with zeros (E-17) → report a gap
      if (this.meas) { this.meas.port.postMessage({ type: 'gap', frame: f, reason: 'no input' }); this.meas.port.close(); this.meas = null; }
      return true;
    }
    if (this.wd) {                  // E-14b: per-quantum mic power + sample peak to the gate (audio thread → audio thread)
      let ss = 0, pk = 0; for (let i = 0; i < x.length; i++) { const v = x[i]; ss += v * v; const a = v < 0 ? -v : v; if (a > pk) pk = a; }
      this.wd.postMessage({ s: ss, p: pk, n: x.length });
    }
    if (this.meas && !this.meas.feed(x, f)) this.meas = null;
    if (this.live) this.live.feed(x, f);
    return true;
  }
}
registerProcessor(CAPTURE_PROCESSOR_NAME, CaptureProcessor);
