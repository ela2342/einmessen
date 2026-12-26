// The live-analysis worker's audio queue (team-lead, worker-ui's finding: at sim 20× the worker was busy 99 % of wall time
// and never processed new subscription messages — the chunks were processed INSIDE their port handlers, so an audio backlog
// queued ahead of every control message). Now a port handler only enqueues; ONE chunk is processed per task (control
// messages run between them); beyond maxBacklogS of audio the oldest chunks are dropped and counted (the cores count the
// frame gap as 'dropped' — display only). While hold() is true (a room-noise capture is running) nothing is dropped, so the
// capture stays contiguous; the queue may grow for that time and is trimmed afterwards. Pure; Node-testable.

export const LIVE_BACKLOG_MAX_S = 2;
const lenOf = (it) => (it.data?.length ?? it.channels?.[0]?.length ?? 0);

export class ChunkQueue {
  constructor({ fs, process, hold = () => false, onDrop = () => {}, maxBacklogS = LIVE_BACKLOG_MAX_S, schedule = (f) => setTimeout(f, 0) }) {
    this.max = Math.round(maxBacklogS * fs); this.process = process; this.hold = hold; this.onDrop = onDrop; this.schedule = schedule;
    this.q = []; this.frames = 0; this.pending = false; this.droppedFrames = 0; this.droppedChunks = 0;
  }
  push(it) { this.q.push(it); this.frames += lenOf(it); this.#trim(); this.#kick(); }
  clear() { this.q = []; this.frames = 0; }
  #trim() {
    if (this.hold()) return;                                            // a room-noise capture: never a gap in it
    while (this.frames > this.max && this.q.length > 1) {
      const d = this.q.shift(), n = lenOf(d);
      this.frames -= n; this.droppedFrames += n; this.droppedChunks++;
      try { this.onDrop(n); } catch { /* a counter never stops the queue */ }
    }
  }
  #kick() { if (!this.pending && this.q.length) { this.pending = true; this.schedule(() => this.pump()); } }
  /** One task: process ONE chunk, then yield (the next pump is a new task, after any queued control message). */
  pump() {
    this.pending = false;
    const it = this.q.shift();
    if (it) { this.frames -= lenOf(it); this.process(it, { behind: this.q.length > 0 }); }   // behind: more audio waits (v1.141 E-103)
    this.#trim(); this.#kick();
  }
}
