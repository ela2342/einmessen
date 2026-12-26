// Capture worklet (engine-spec E-15/E-17, architecture §13.1): numberOfOutputs = 0, WRITES NO OUTPUT. Two consumers:
//  - measurement ports ({ type: 'port', id, port, startFrame, endFrame }): frame-stamped chunks of channel 0 for
//    [startFrame, endFrame), then the port is closed; a missing input → { type: 'gap' } (never zero-filled, E-17).
//    SEVERAL at once (live finding 2026-12-25: a measurement's recording and its E-94 position watch run concurrently; the
//    old single slot let the watch's registration silently close the recording). { type: 'end', id } ends exactly that
//    one (CL-1); at most MAX_MEAS_STREAMS — beyond that the OLDEST gets a { type: 'gap', reason: 'superseded' }, never silence;
//  - live port ({ type: 'port', role: 'live', port }): continuous chunks until { type: 'end', role: 'live' } — the live
//    worker drops/counts what it can't process; postMessage never blocks the audio thread.
// Chunks are { type: 'chunk', frame, data: Float32Array } of up to CAPTURE_CHUNK_FRAMES frames.
// A SEPARATE instance serves the programme input (§13.2: { type: 'port', role: 'programme', port, channels }): multi-
// channel chunks, never a measurement or watchdog consumer.
import { CAPTURE_PROCESSOR_NAME, CAPTURE_CHUNK_FRAMES, MAX_STALE_QUANTA } from './gate-constants.js';

export const MAX_MEAS_STREAMS = 4;   // concurrent measurement streams (a run: its recording + its position watch)
// BUG-123 (worker-live's chunk probe, loopback): under load currentFrame can lag for a render batch — 1 to 3 quanta in a
// row carry the stamp of the quantum BEFORE them, then it is right again. process() runs once per render quantum, so
// the worklet keeps its own frame clock (the last stamp + the frames it got) and stamps from it while currentFrame is
// behind; a currentFrame AHEAD of it (quanta never processed) is taken as is, so consumers see that gap. currentFrame
// behind for more than MAX_STALE_QUANTA in a row is no stale batch: the measurement streams get a gap ('clock-mismatch',
// fail closed) and the clock follows currentFrame again.
export { MAX_STALE_QUANTA };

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
    this.meas = new Map(); this.anon = 0; this.live = null; this.wd = null; this.prog = null;
    this.clk = null; this.staleRun = 0; this.staleQuanta = 0; this.staleFrom = null; this.staleLongest = 0;        // BUG-123: the worklet's own frame clock
    this.port.onmessage = ({ data }) => {
      if (data?.type === 'watchdog-port') { this.wd = data.port; return; }
      if (data?.type === 'port' && data.role === 'programme') { this.prog?.port.close(); this.prog = new MultiStream(data.port, data.channels); return; }
      if (data?.type === 'end' && data.role === 'programme') { this.prog?.flush(); this.prog?.port.close(); this.prog = null; return; }
      if (data?.type === 'port' && data.role === 'live') { this.live?.port.close(); this.live = new Stream(data.port); }
      else if (data?.type === 'port') {
        if (this.meas.size >= MAX_MEAS_STREAMS) {                          // bounded audio-thread work: the oldest is told, never silently cut
          const [k, old] = this.meas.entries().next().value;
          try { old.port.postMessage({ type: 'gap', frame: currentFrame, reason: 'superseded' }); old.port.close(); } catch { /* consumer gone */ }
          this.meas.delete(k);
        }
        const key = data.id ?? `anon-${++this.anon}`, prev = this.meas.get(key);
        if (prev) { try { prev.port.postMessage({ type: 'gap', frame: currentFrame, reason: 'superseded' }); prev.port.close(); } catch { /* consumer gone */ } }   // AD §120: a reused id never leaks a port
        this.meas.set(key, new Stream(data.port, data.startFrame, data.endFrame));
      }
      else if (data?.type === 'end' && data.role === 'live') { this.live?.flush(); this.live?.port.close(); this.live = null; }
      else if (data?.type === 'end') {                                   // CL-1: by id (an 'end' for one capture never ends another)
        for (const [k, m] of [...this.meas]) if (data.id === undefined || data.id === k) { m.port.close(); this.meas.delete(k); }
      }
    };
  }
  /** BUG-123: the frame of this quantum — currentFrame, unless it lags behind the frames already processed */
  frameOf(n) {
    const cf = currentFrame;
    let f = cf;
    if (this.clk !== null && cf < this.clk) {
      if (this.staleRun === 0) this.staleFrom = this.clk;
      if (++this.staleRun <= MAX_STALE_QUANTA) { f = this.clk; this.staleQuanta++; }
      else {                                                           // no stale batch: the clocks disagree → fail closed
        for (const m of this.meas.values()) { try { m.port.postMessage({ type: 'gap', frame: cf, reason: 'clock-mismatch' }); m.port.close(); } catch { /* consumer gone */ } }
        this.meas.clear(); this.staleRun = 0;
        try { this.port.postMessage({ type: 'clock-mismatch', frame: cf, clockFrame: this.clk }); } catch { /* no listener */ }
      }
    } else if (this.staleRun > 0) {
      if (this.staleRun > this.staleLongest) this.staleLongest = this.staleRun;   // AD: the longest run seen, against the limit
      try { this.port.postMessage({ type: 'stale-stamp', frame: this.staleFrom, quanta: this.staleRun, total: this.staleQuanta, longest: this.staleLongest }); } catch { /* no listener */ }
      this.staleRun = 0;
    }
    this.clk = f + n;
    return f;
  }
  process(inputs) {
    const x = inputs[0]?.[0], f = this.frameOf(x?.length ?? 128);
    if (this.prog) { if (x) this.prog.feed(inputs[0], f); return true; }   // programme instance: no watchdog, no measurement
    if (!x) {                       // input disconnected (track ended): never fill with zeros (E-17) → report a gap
      for (const m of this.meas.values()) { m.port.postMessage({ type: 'gap', frame: f, reason: 'no input' }); m.port.close(); }
      this.meas.clear();
      return true;
    }
    if (this.wd) {                  // E-14b: per-quantum mic power + sample peak to the gate (audio thread → audio thread)
      let ss = 0, pk = 0; for (let i = 0; i < x.length; i++) { const v = x[i]; ss += v * v; const a = v < 0 ? -v : v; if (a > pk) pk = a; }
      this.wd.postMessage({ s: ss, p: pk, n: x.length });
    }
    for (const [k, m] of this.meas) if (!m.feed(x, f)) this.meas.delete(k);   // deleting the current entry while iterating a Map is safe
    if (this.live) this.live.feed(x, f);
    return true;
  }
}
registerProcessor(CAPTURE_PROCESSOR_NAME, CaptureProcessor);
