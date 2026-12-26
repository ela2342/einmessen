// BUG-123 / BUG-095 (AD: "its clock must be the capture's clock"): the audio-thread frame of a render quantum, ONE
// definition for the capture worklet and the layout player. Under load currentFrame can lag for a render batch (1 to 3
// quanta in a row carry the stamp of the quantum before them), so the clock keeps its own count (the last frame + the
// frames processed) and uses it while currentFrame is behind; a currentFrame AHEAD of it (quanta never processed) is taken
// as is. Behind for more than maxStale quanta in a row is no stale batch: 'mismatch' (the capture fails closed), and the
// clock follows currentFrame again. Pure: no worklet globals (the caller passes currentFrame).
export class FrameClock {
  constructor(maxStale) { this.max = maxStale; this.clk = null; this.staleRun = 0; this.staleQuanta = 0; this.staleFrom = null; this.staleLongest = 0; }
  /**
   * The frame of a quantum of n frames whose currentFrame is cf. → { f, mismatch: boolean, staleEnded: null | { frame,
   * quanta, total, longest } } (staleEnded: a stale run just ended, for telemetry).
   */
  next(cf, n) {
    let f = cf, mismatch = false, staleEnded = null;
    if (this.clk !== null && cf < this.clk) {
      if (this.staleRun === 0) this.staleFrom = this.clk;
      if (++this.staleRun <= this.max) { f = this.clk; this.staleQuanta++; }
      else { mismatch = true; this.staleRun = 0; }
    } else if (this.staleRun > 0) {
      if (this.staleRun > this.staleLongest) this.staleLongest = this.staleRun;   // AD: the longest run seen, against the limit
      staleEnded = { frame: this.staleFrom, quanta: this.staleRun, total: this.staleQuanta, longest: this.staleLongest };
      this.staleRun = 0;
    }
    const clkBefore = this.clk;
    this.clk = f + n;
    return { f, mismatch, staleEnded, clkBefore };
  }
}
