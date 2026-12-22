// Capture assembly (engine-spec E-17, architecture §1.2): frame-stamped chunks from the capture worklet → one
// contiguous Float32Array for [startFrame, startFrame + nFrames). Any gap or overlap between consecutive chunks →
// error 'capture-gap' (abort, never fill with zeros). Pure; runs in the engine worker (and Node tests).

export class CaptureError extends Error {
  constructor(code, message) { super(message ?? code); this.name = 'CaptureError'; this.code = code; }
}

export class CaptureAssembler {
  constructor(startFrame, nFrames) {
    if (!Number.isInteger(startFrame) || !Number.isInteger(nFrames) || nFrames <= 0) throw new Error('CaptureAssembler: integer frames');
    this.startFrame = startFrame; this.nFrames = nFrames;
    this.samples = new Float32Array(nFrames);
    this.nextFrame = null;          // expected frame of the next chunk (contiguity)
    this.filled = 0;
    this.error = null;
    this.peak = 0;
  }

  get done() { return this.filled >= this.nFrames; }

  /** Feed one chunk (frame = index of its first sample on the AudioContext clock). Throws CaptureError on gap/overlap. */
  push(frame, data) {
    if (this.error) throw this.error;
    if (this.done) return;
    if (this.nextFrame !== null && frame !== this.nextFrame) {
      this.error = new CaptureError('capture-gap', `capture ${frame > this.nextFrame ? 'gap' : 'overlap'}: expected frame ${this.nextFrame}, got ${frame}`);
      throw this.error;
    }
    this.nextFrame = frame + data.length;
    const end = this.startFrame + this.nFrames;
    if (this.nextFrame <= this.startFrame) return;                     // entirely before the capture window
    if (frame > this.startFrame && this.filled === 0) {
      this.error = new CaptureError('capture-gap', `capture started late: first chunk at ${frame} > start ${this.startFrame}`);
      throw this.error;
    }
    const from = Math.max(frame, this.startFrame), to = Math.min(this.nextFrame, end);
    for (let f = from; f < to; f++) {
      const v = data[f - frame];
      this.samples[f - this.startFrame] = v;
      const a = Math.abs(v); if (a > this.peak) this.peak = a;
    }
    this.filled = to - this.startFrame;
  }

  result() {
    if (this.error) throw this.error;
    if (!this.done) throw new CaptureError('capture-incomplete', `captured ${this.filled} of ${this.nFrames} frames`);
    return { samples: this.samples, frameGaps: [] };
  }
}
