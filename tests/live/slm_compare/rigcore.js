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
// E-61d: the REW-compatible wide Z (weighting 'Zwide'), shown next to REW's Z for a like-for-like comparison. Only on the
// cal-shaped core (Z wide differs from Z only through the cal shape); the analysis ignores these series.
export const WIDE_SERIES = Object.freeze(TIMES.map((t) => `Zw${t}`));   // 'ZwS', 'ZwF'
export const LEQ_WINDOW_S = 30;

/** Leq over the last windowS from cumulative (time, Leq dB, count) samples: E = 10^(Leq/10)·count is the running energy,
 *  so the window Leq is 10·log10(ΔE/Δcount) between the newest sample and the one ≥ windowS older. count: the meter's
 *  sample count (einmessen) or REW's elapsedTime. null until the history spans windowS. */
export class WindowLeq {
  constructor(windowS = LEQ_WINDOW_S) { this.w = windowS; this.h = []; }
  push(t, leqDb, count) {
    if (!Number.isFinite(t) || !Number.isFinite(leqDb) || !(count > 0)) return;
    const last = this.h[this.h.length - 1];
    if (last && (count < last.c || t < last.t)) this.h = [];                     // a restart (REW Leq reset, new session)
    this.h.push({ t, c: count, e: Math.pow(10, leqDb / 10) * count });
    while (this.h.length > 2 && this.h[1].t <= t - this.w) this.h.shift();       // keep one sample at or before the window
  }
  value() {
    const a = this.h[0], b = this.h[this.h.length - 1];
    if (!a || b.t - a.t < this.w - 1e-9 || !(b.c > a.c)) return null;
    const p = (b.e - a.e) / (b.c - a.c);
    return p > 0 ? 10 * Math.log10(p) : null;
  }
}

const r3 = (x) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : null);

export class RigCore {
  /** fs: the context rate; calText: the cal file's text (null → uncalibrated dBFS); input: { label, channel } as the app passes it. */
  constructor({ fs, calText = null, calName = '', input = null }) {
    this.fs = fs; this.records = [];
    this.micCal = calText ? parseMicCal(calText, calName) : null;
    this.on = new LiveCore({ fs, emit: (id, ev) => this.#onEmit('on', id, ev) });
    this.off = new LiveCore({ fs, emit: (id, ev) => this.#onEmit('off', id, ev) });
    for (const c of [this.on, this.off]) for (const s of SERIES) c.subscribe(s, { layer: 'slm', weighting: s[0], timeWeighting: s[1] });
    for (const s of WIDE_SERIES) this.on.subscribe(s, { layer: 'slm', weighting: 'Zwide', timeWeighting: s[2] });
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
                        calShape: !!ev.calShape, dropped: ev.dropped || 0, wall: this.wall,
                        // the meter's sample count behind its running Leq (test tooling reads it: E = 10^(leq/10)·n)
                        n: (g === 'on' ? this.on : this.off).subs.get(id)?.inst?.n ?? null });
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

const MODE = (b) => (b ? `${b.splWeighting} ${b.filter}` : null);
/** The table: einmessen's meters (IEC and Z wide), REW's value only in the row it measures (REW's Z next to both Z rows,
 *  since REW's Z is the wide one, E-61d) and, in the other rows, what REW is set to; then 30 s Leq rows (REW: its Leq in
 *  its own Leq weighting, from its running Leq). */
export function rowsHtml({ lastLv, lastRew, leqEm, leqRew }) {
  const f = (v) => (Number.isFinite(v) ? v.toFixed(1) : '–');
  const rewMode = lastRew ? `${lastRew.splWeighting}${lastRew.filter[0]}` : null;
  const rewCell = (s) => {
    if (!lastRew) return '<span class="dim">not readable</span>';
    const same = s === rewMode || (s.startsWith('Zw') && rewMode === `Z${s[2]}`);
    if (!same) return `<span class="dim">REW is set to ${MODE(lastRew)}</span>`;
    // REW's Z is the wide one (E-61d): next to IEC Z it differs by definition, not by error
    return s[0] === 'Z' && !s.startsWith('Zw') ? `${f(lastRew.spl)} <span class="dim">(REW's Z = Z wide)</span>` : f(lastRew.spl);
  };
  const name = (s) => (s.startsWith('Zw') ? `LZw${s[2]} (Z wide)` : `L${s}`);
  const order = ['AS', 'AF', 'CS', 'CF', 'ZS', 'ZwS', 'ZF', 'ZwF'];
  const spl = order.map((s) => `<tr><th>${name(s)}</th><td>${f(lastLv[`${s}on`])}</td><td>${s.startsWith('Zw') ? '' : f(lastLv[`${s}off`])}</td><td>${rewCell(s)}</td></tr>`);
  const rewLeqW = lastRew?.leqWeighting ?? null;
  const leq = ['AS', 'CS', 'ZS', 'ZwS'].map((s) => {
    const w = s.startsWith('Zw') ? 'Z' : s[0], lbl = s.startsWith('Zw') ? 'LZweq (Z wide)' : `L${s[0]}eq`;
    const zHint = s === 'ZS' ? ' <span class="dim">(REW\'s Z = Z wide)</span>' : '';
    const r = !lastRew ? '<span class="dim">not readable</span>' : rewLeqW === w ? f(leqRew.value()) + zHint
      : `<span class="dim">REW's Leq is ${rewLeqW}-weighted</span>`;
    return `<tr><th>${lbl}, last ${LEQ_WINDOW_S} s</th><td>${f(leqEm[s].value())}</td><td></td><td>${r}</td></tr>`;
  });
  return [...spl, `<tr><td colspan="4" class="dim leq-caption" style="text-align: left">Leq over the last ${LEQ_WINDOW_S} s (the figure the two meters agree on best; the moment-to-moment values typically differ by up to 0.5 dB, at times up to about 2 dB, because REW is read only every 0.2 s and the two meters' time weightings run out of phase)</td></tr>`, ...leq].join('');
}
