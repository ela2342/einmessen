// Capture assembly (engine-spec E-17, architecture §1.2): frame-stamped chunks from the capture worklet → one
// contiguous Float32Array for [startFrame, startFrame + nFrames). Any gap or overlap between consecutive chunks →
// error 'capture-gap' (abort, never fill with zeros); a first chunk after the start → 'capture-late'. Pure; runs in the engine worker (and Node tests).

export class CaptureError extends Error {
  constructor(code, message) { super(message ?? code); this.name = 'CaptureError'; this.code = code; }
}

export class CaptureAssembler {
  /**
   * opts.excise = { fromFrame, frames } (E-70 measurement preamble): the adapter frames [fromFrame, fromFrame + frames)
   * are received and gap-checked as usual but NOT stored; the recording continues seamlessly after them, so index i is
   * adapter frame startFrame + i for frames before fromFrame and startFrame + frames + i after it.
   */
  constructor(startFrame, nFrames, { excise = null } = {}) {
    if (!Number.isInteger(startFrame) || !Number.isInteger(nFrames) || nFrames <= 0) throw new Error('CaptureAssembler: integer frames');
    if (excise && !(Number.isInteger(excise.fromFrame) && Number.isInteger(excise.frames) && excise.frames >= 0 && excise.fromFrame >= startFrame && excise.fromFrame <= startFrame + nFrames))
      throw new Error('CaptureAssembler: excise { fromFrame, frames } must be integers inside the window');
    this.startFrame = startFrame; this.nFrames = nFrames;
    this.cut = excise && excise.frames > 0 ? { from: excise.fromFrame, n: excise.frames } : null;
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
    const cut = this.cut, end = this.startFrame + this.nFrames + (cut ? cut.n : 0);   // adapter frames covered
    if (this.nextFrame <= this.startFrame) return;                     // entirely before the capture window
    if (frame > this.startFrame && this.filled === 0 && !this.seen) {
      // D1: the capture's start had passed when the audio thread got it (start too close to now) — not a dropout
      this.error = new CaptureError('capture-late', `capture started late: first chunk at ${frame} > start ${this.startFrame} (${frame - this.startFrame} frames): the start was too close to now`);
      throw this.error;
    }
    this.seen = true;
    const from = Math.max(frame, this.startFrame), to = Math.min(this.nextFrame, end);
    for (let f = from; f < to; f++) {
      let idx = f - this.startFrame;
      if (cut) { if (f >= cut.from && f < cut.from + cut.n) continue; if (f >= cut.from + cut.n) idx -= cut.n; }
      const v = data[f - frame];
      this.samples[idx] = v;
      const a = Math.abs(v); if (a > this.peak) this.peak = a;
      this.filled = idx + 1;
    }
  }

  result() {
    if (this.error) throw this.error;
    if (!this.done) throw new CaptureError('capture-incomplete', `captured ${this.filled} of ${this.nFrames} frames`);
    return { samples: this.samples, frameGaps: [] };
  }
}
