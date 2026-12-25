// Capture assembly (engine-spec E-17, architecture §1.2): frame-stamped chunks from the capture worklet → one
// contiguous Float32Array for [startFrame, startFrame + nFrames). Any gap or overlap between consecutive chunks →
// error 'capture-gap' (abort, never fill with zeros); a first chunk after the start → 'capture-late'. Pure; runs in the engine worker (and Node tests).

const QUANTUM = 128;                 // Web Audio render quantum
export const DUP_MAX_FRAMES = 8 * QUANTUM;   // the longest replayed overlap accepted as a duplicate (bit-identical only)

export class CaptureError extends Error {
  constructor(code, message) { super(message ?? code); this.name = 'CaptureError'; this.code = code; }
}

export class CaptureAssembler {
  /**
   * opts.excise = { fromFrame, frames } (E-70 measurement preamble): the adapter frames [fromFrame, fromFrame + frames)
   * are received and gap-checked as usual but NOT stored; the recording continues seamlessly after them, so index i is
   * adapter frame startFrame + i for frames before fromFrame and startFrame + frames + i after it.
   */
  /*
   * opts.tolerateRerun (BUG-115, AE): for check-only streams that keep no data (the ladder's check windows) — a WHOLE-quanta
   * overlap ≤ DUP_MAX_FRAMES whose samples DIFFER (Chrome re-ran process() for those quanta under load; a live input can
   * deliver another copy) keeps the first copy and drops the second (counted in rerunFrames). Measurements never set it:
   * there such an overlap stays 'capture-gap'.
   */
  constructor(startFrame, nFrames, { excise = null, tolerateRerun = false } = {}) {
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
    this.tail = null;               // the last ≤ DUP_MAX_FRAMES raw frames received { frame, data } (duplicate check)
    this.duplicateFrames = 0;       // frames dropped as an exact replay of already received quanta (live 2026-12-24)
    this.tolerateRerun = !!tolerateRerun;
    this.rerunFrames = 0;           // BUG-115: frames of a differing re-run dropped (tolerateRerun only)
  }

  get done() { return this.filled >= this.nFrames; }

  /** Feed one chunk (frame = index of its first sample on the AudioContext clock). Throws CaptureError on gap/overlap. */
  push(frame, data) {
    if (this.error) throw this.error;
    if (this.done) return;
    // Live 2026-12-24 (Main L, 'capture overlap: expected 11923712, got 11923584'): the browser's audio thread re-delivered
    // a render quantum with the same frame stamp. An overlap of WHOLE quanta (k·128 frames, ≤ DUP_MAX_FRAMES) whose samples
    // are bit-identical to the ones already received is a replay: drop the duplicate part and go on (counted). Anything
    // else (a partial quantum, different samples, a longer overlap, a gap) stays 'capture-gap' (never repaired).
    if (this.nextFrame !== null && frame < this.nextFrame) {
      const k = this.nextFrame - frame;
      const replay = k % QUANTUM === 0 && k <= DUP_MAX_FRAMES && this.#isReplay(frame, data, Math.min(k, data.length));
      const rerun = !replay && this.tolerateRerun && k % QUANTUM === 0 && k <= DUP_MAX_FRAMES && frame >= (this.tail?.frame ?? Infinity);
      if (replay || rerun) {
        const dup = Math.min(k, data.length);
        if (replay) this.duplicateFrames += dup; else this.rerunFrames += dup;
        if (dup === data.length) return;                                 // the whole chunk was a replay
        return this.push(this.nextFrame, data.subarray(k));
      }
    }
    if (this.nextFrame !== null && frame !== this.nextFrame) {
      this.error = new CaptureError('capture-gap', `capture ${frame > this.nextFrame ? 'gap' : 'overlap'}: expected frame ${this.nextFrame}, got ${frame}`);
      throw this.error;
    }
    this.nextFrame = frame + data.length;
    this.#keepTail(frame, data);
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

  /** frames [frame, frame + k) of data equal (bit-exact) to the same frames received before? */
  #isReplay(frame, data, k) {
    const t = this.tail;
    if (!t || frame < t.frame || frame + k > t.frame + t.data.length) return false;
    for (let i = 0; i < k; i++) if (!Object.is(data[i], t.data[frame - t.frame + i])) return false;
    return true;
  }
  #keepTail(frame, data) {
    const keep = Math.min(DUP_MAX_FRAMES, data.length);
    this.tail = { frame: frame + data.length - keep, data: Float32Array.from(data.subarray(data.length - keep)) };
  }

  result() {
    if (this.error) throw this.error;
    if (!this.done) throw new CaptureError('capture-incomplete', `captured ${this.filled} of ${this.nFrames} frames`);
    return { samples: this.samples, frameGaps: [], duplicateFrames: this.duplicateFrames };
  }
}
