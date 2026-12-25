// SLM comparison rig, the einmessen side (team-lead task 2026-12-25). Pure (Node + browser): einmessen's SHIPPED live
// code, unchanged, as the app runs it: LiveCore with six 'slm' subscriptions (A/C/Z × S/F) and the mic cal through
// parseMicCal → LiveCore.setMicCal (E-61a cal shape G + E-80 SPL offset via splCalibration). A SECOND LiveCore runs the
// same six meters with G OFF (no cal shape); its dBFS levels get the same SPL offset, so the two differ only by G (AE).
// Records every emit (LiveCore emits ≤ 20 Hz in audio time, per chunk) and a clock sample per chunk, so the analysis can
// align it with REW (wall clock) and with the reference (audio frames of the raw recording). Nothing is played.
import { LiveCore } from '../../../src/engine/live/live.js';
import { parseMicCal } from '../../../src/engine/cal.js';

export const WEIGHTINGS = Object.freeze(['A', 'C', 'Z']);
export const TIMES = Object.freeze(['S', 'F']);
export const SERIES = Object.freeze(WEIGHTINGS.flatMap((w) => TIMES.map((t) => `${w}${t}`)));   // 'AS', 'AF', …

const r3 = (x) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : null);

export class RigCore {
  /** fs: the context rate; calText: the cal file's text (null → uncalibrated dBFS); input: { label, channel } as the app passes it. */
  constructor({ fs, calText = null, calName = '', input = null }) {
    this.fs = fs; this.records = [];
    this.micCal = calText ? parseMicCal(calText, calName) : null;
    this.on = new LiveCore({ fs, emit: (id, ev) => this.#onEmit('on', id, ev) });
    this.off = new LiveCore({ fs, emit: (id, ev) => this.#onEmit('off', id, ev) });
    for (const c of [this.on, this.off]) for (const s of SERIES) c.subscribe(s, { layer: 'slm', weighting: s[0], timeWeighting: s[1] });
    this.on.setMicCal(this.micCal, input);                              // G on + the SPL offset (the app's path)
    const spl = this.on.spl ?? {};
    this.offset = Number.isFinite(spl.offsetDb) ? spl.offsetDb : null;
    this.meta = { kind: 'meta', fs, series: SERIES, calName, calSerial: this.micCal?.serial ?? null, sensFactorDb: this.micCal?.sensFactorDb ?? null,
                  calFirstHz: this.micCal?.f?.[0] ?? null, splOffsetDb: this.offset, splStatus: spl.status ?? null,
                  splWarnings: [...(spl.warnings ?? [])], input };
    this.lastFrame = null;
  }
  #onEmit(g, id, ev) {
    const level = g === 'on' && ev.spl ? ev.spl.levelDb : (this.offset !== null ? ev.levelDbfs + this.offset : ev.levelDbfs);
    const leq = g === 'on' && ev.spl ? ev.spl.leqDb : (this.offset !== null ? ev.leqDbfs + this.offset : ev.leqDbfs);
    // leq unrounded: the analysis differences the running Leq into 10 s windows (AE), which needs full precision
    this.records.push({ kind: 'em', g, s: id, at: ev.at, level: r3(level), leq: Number.isFinite(leq) ? leq : null, levelDbfs: r3(ev.levelDbfs),
                        calShape: !!ev.calShape, dropped: ev.dropped || 0, wall: this.wall });
  }
  /** One capture chunk. wallMs: the page's clock when the chunk arrived (performance.timeOrigin + now). */
  push(frame, data, wallMs = null) {
    this.wall = wallMs;
    if (this.lastFrame !== null && frame !== this.lastFrame) this.records.push({ kind: 'gap', frame, expected: this.lastFrame });
    this.lastFrame = frame + data.length;
    this.records.push({ kind: 'clock', frame: frame + data.length, wall: wallMs });
    this.on.push(frame, data);
    this.off.push(frame, data);
  }
  /** Take (and clear) the records collected so far. */
  drain() { const r = this.records; this.records = []; return r; }
}
