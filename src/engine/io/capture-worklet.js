// Capture worklet (engine-spec E-15/E-17): numberOfOutputs = 0, WRITES NO OUTPUT. Sends frame-stamped chunks
// { type: 'chunk', frame, data: Float32Array } of channel 0 to a MessagePort handed over by the adapter
// ({ type: 'port', port, startFrame, endFrame }); frames outside [startFrame, endFrame) are not sent.
import { CAPTURE_PROCESSOR_NAME, CAPTURE_CHUNK_FRAMES } from './gate-constants.js';

class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.target = null; this.buf = null; this.bufFrame = 0; this.fill = 0;
    this.port.onmessage = ({ data }) => {
      if (data?.type === 'port') { this.target = data; this.buf = new Float32Array(CAPTURE_CHUNK_FRAMES); this.fill = 0; }
      else if (data?.type === 'end') { this.flush(); this.target?.port.close(); this.target = null; }
    };
  }
  flush() {
    if (!this.target || !this.fill) return;
    const d = this.buf.slice(0, this.fill);
    this.target.port.postMessage({ type: 'chunk', frame: this.bufFrame, data: d }, [d.buffer]);
    this.fill = 0;
  }
  process(inputs) {
    const t = this.target, x = inputs[0]?.[0];
    if (!t) return true;
    const f = currentFrame;
    if (!x) {                      // input disconnected (track ended): never fill with zeros (E-17) → report a gap
      t.port.postMessage({ type: 'gap', frame: f, reason: 'no input' }); t.port.close(); this.target = null; return true;
    }
    const n = x.length;
    if (f + n <= t.startFrame) return true;
    if (this.fill > 0 && f !== this.bufFrame + this.fill) this.flush();   // skipped quanta → the assembler sees the gap
    if (this.fill === 0) this.bufFrame = f;
    for (let i = 0; i < n; i++) this.buf[this.fill++] = x[i];
    if (this.fill >= CAPTURE_CHUNK_FRAMES - 127 || f + n >= t.endFrame) this.flush();
    if (f + n >= t.endFrame) { t.port.close(); this.target = null; }
    return true;
  }
}
registerProcessor(CAPTURE_PROCESSOR_NAME, CaptureProcessor);
