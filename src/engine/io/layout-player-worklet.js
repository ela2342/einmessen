// BUG-095 option (B) (team-lead, AD): the measurement plan plays from its LAYOUT, never materialised — one period per
// output and its gain per segment (layout-player-core.js), rendered per quantum on the audio thread. Loaded with
// audioWorklet.addModule(); browser only. Output only (no inputs), nOut discrete channels; downstream unchanged:
// player → e (envelope) → g (fades) → master → gate.
// The AD's conditions, here:
//  1. its layouts come ONLY from the processorOptions the adapter builds from the governor-checked program (never a message);
//  2. self-bounded: zeros outside [startFrame, startFrame + frames) and from stopFrame (end + 10 ms, scheduled at creation;
//     a { type: 'stop', atFrame } message can only move it earlier), independent of the main thread;
//  3. its frame clock is the capture worklet's (frame-clock.js), so a take is not offset against the recording;
//  4. a fault is never silent: process() errors reach the node's onprocessorerror (the adapter stops and fails the run).
// Posts { type: 'ended', frame } once, when the stop frame has passed; then process() returns false.
import { LAYOUT_PLAYER_PROCESSOR_NAME, MAX_STALE_QUANTA } from './gate-constants.js';
import { FrameClock } from './frame-clock.js';
import { LayoutPlayerCore } from './layout-player-core.js';

class LayoutPlayerProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = options?.processorOptions ?? {};
    this.core = new LayoutPlayerCore({ startFrame: o.startFrame, stopFrame: o.stopFrame, channels: o.channels });   // throws → processorerror
    this.clock = new FrameClock(MAX_STALE_QUANTA);
    this.ended = false;
    this.port.onmessage = ({ data }) => { if (data?.type === 'stop') this.core.stopAt(data.atFrame); };
  }
  process(_inputs, outputs) {
    const n = outputs[0]?.[0]?.length ?? 128, { f } = this.clock.next(currentFrame, n);
    const more = this.core.render(outputs, f);
    if (!more && !this.ended) { this.ended = true; this.port.postMessage({ type: 'ended', frame: f }); }
    return more || f < this.core.stopFrame;
  }
}
registerProcessor(LAYOUT_PLAYER_PROCESSOR_NAME, LayoutPlayerProcessor);
