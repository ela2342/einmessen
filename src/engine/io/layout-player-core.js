// BUG-095 (team-lead, AD; option (B)): the played stream of a LAYOUT — a known periodic sequence × a known gain per
// segment — rendered from its one period, never materialised. A layout is { period: Float32Array(L), phase, segments:
// [{ start, end, gain }] contiguous over [0, frames), frames }: x[k] = gain_s · period[(k + phase) mod L] for k ∈ segment s,
// 0 outside [0, frames). The Hadamard plan is phase 0 with the row's sign per segment; §14's shifted copies are phases.
// Pure (no DOM, no WebAudio): the player worklet runs exactly this per render quantum, the sim adapter materialises with it,
// and the Node tests compare it with the governor-checked layout bit for bit. Gains ±1 are exact in Float32 (sign flip).

/** The layout as the governor checks it (frozen copies of the segments; the period is NOT copied). */
export function freezeLayout({ period, phase, segments, frames }) {
  return Object.freeze({ period, phase, frames, segments: Object.freeze(segments.map((s) => Object.freeze({ start: s.start, end: s.end, gain: s.gain }))) });
}

/**
 * The layout with `pre` frames of its own sequence in front (the governor's E-70 ramp preamble): the first segment's gain
 * continues backwards, x'[k] = x[k − pre] with x[k] for k < 0 = gain_0 · period[(k + phase) mod L].
 */
export function prependLayout(lay, pre) {
  if (!(pre > 0)) return lay;
  const L = lay.period.length, segs = lay.segments.map((s, i) => ({ start: i === 0 ? 0 : s.start + pre, end: s.end + pre, gain: s.gain }));
  return freezeLayout({ period: lay.period, phase: ((((lay.phase - pre) % L) + L) % L), segments: segs, frames: lay.frames + pre });
}

/**
 * Write the layout's samples for frames k0 … k0 + out.length − 1 into out (0 outside [0, frames), or outside [0, stopAt)).
 * extendBefore: frames k < 0 continue the first segment (the periodic extension the chain check reads before frame 0).
 */
export function fillLayout(lay, k0, out, { extendBefore = false, stopAt = Infinity } = {}) {
  const per = lay.period, L = per.length, segs = lay.segments, n = out.length, end = Math.min(lay.frames, stopAt);
  let j = 0, si = 0;
  if (k0 < 0 && !extendBefore) { const m = Math.min(n, -k0); out.fill(0, 0, m); j = m; }
  while (j < n) {
    const k = k0 + j;
    if (k >= end) { out.fill(0, j); return out; }
    let g, segEnd;
    if (k < 0) { g = segs[0].gain; segEnd = 0; }
    else {
      while (si < segs.length && segs[si].end <= k) si++;
      if (si >= segs.length) { out.fill(0, j); return out; }
      g = segs[si].gain; segEnd = segs[si].end;
    }
    const m = Math.min(n - j, Math.min(segEnd, end) - k);
    let p = (((k + lay.phase) % L) + L) % L;
    if (g === 1) for (let i = 0; i < m; i++) { out[j + i] = per[p]; if (++p === L) p = 0; }
    else if (g === -1) for (let i = 0; i < m; i++) { out[j + i] = -per[p]; if (++p === L) p = 0; }
    else for (let i = 0; i < m; i++) { out[j + i] = g * per[p]; if (++p === L) p = 0; }
    j += m;
  }
  return out;
}

/** The layout's whole stream (sim adapter and tests only — the live path never materialises it). */
export function renderLayout(lay) { return fillLayout(lay, 0, new Float32Array(lay.frames)); }

/**
 * The player worklet's state, without the worklet: channels [{ ch, layout }] on an output of nOut channels, playing frame
 * startFrame … startFrame + frames (frames = the layouts' length), self-bounded: zeros before startFrame, after the end, and
 * from stopFrame on (the scheduled stop, end + 10 ms, or an earlier stop message). render(outputs, f) fills one quantum
 * whose first frame is f and returns true while the player still has frames to give (false once f ≥ stopFrame).
 */
export class LayoutPlayerCore {
  constructor({ startFrame, stopFrame, channels }) {
    if (!Number.isInteger(startFrame) || !Number.isInteger(stopFrame) || stopFrame < startFrame) throw new Error('layout player: start/stop frames');
    if (!Array.isArray(channels) || !channels.length) throw new Error('layout player: no channels');
    const frames = channels[0].layout.frames;
    for (const c of channels) {
      const lay = c.layout;
      if (!Number.isInteger(c.ch) || c.ch < 0 || !(lay?.period instanceof Float32Array) || lay.frames !== frames || !lay.segments?.length
        || lay.segments[0].start !== 0 || lay.segments[lay.segments.length - 1].end !== frames
        || !lay.segments.every((s, i) => s.end > s.start && (i === 0 || s.start === lay.segments[i - 1].end) && Number.isFinite(s.gain)))
        throw new Error('layout player: malformed layout');
    }
    this.startFrame = startFrame; this.frames = frames; this.stopFrame = stopFrame; this.channels = channels;
  }
  /** An earlier stop (STOP's ramp end): only ever moves the stop earlier. */
  stopAt(frame) { if (Number.isFinite(frame)) this.stopFrame = Math.max(this.startFrame, Math.min(this.stopFrame, Math.round(frame))); }
  render(outputs, f) {
    const o = outputs[0], n = o?.[0]?.length ?? 128;
    for (const ch of o ?? []) ch.fill(0);
    if (f >= this.stopFrame) return false;
    if (f + n <= this.startFrame) return true;
    const stop = this.stopFrame - this.startFrame;
    for (const c of this.channels) if (o[c.ch]) fillLayout(c.layout, f - this.startFrame, o[c.ch], { stopAt: stop });
    return f + n < this.stopFrame;
  }
}
