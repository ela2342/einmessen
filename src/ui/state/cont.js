// ux-spec v1.200 §10.3.6 (D-070, US-032): the continuous take's live view, pure parts. The feed is the engine's E-107
// event (live layer 'cont', ≤ 10 Hz); nothing here stops, warns, refuses or holds anything (E-108): quality is shown only.

import { num } from '../format.js';
import { REPORT_TARGET } from '../report.js';   // ux-spec §3.10 (10)

/** E-101: the loop (period) length L/fs in seconds, from the plan or the feed. */
export function loopSeconds(planOrFeed) {
  const p = planOrFeed && (planOrFeed.plan || planOrFeed);
  if (!p) return null;
  const L = p.L ?? p.periodSamples, fs = p.sampleRate;
  return Number.isFinite(L) && Number.isFinite(fs) && fs > 0 ? L / fs : null;
}

const mmss = (s) => { const t = Math.max(0, Math.floor(s)); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
const oneDec = (s) => (s >= 10 ? num(s, 0) : num(s, 1));

/** Status line: `Continuous · {k} loops · {mm:ss} · changes show within {L} s`. */
export function contStatusText({ loops, elapsedS, loopS }) {
  const k = Number.isFinite(loops) ? Math.max(0, Math.floor(loops)) : 0;
  return `Continuous · ${k} loop${k === 1 ? '' : 's'} · ${mmss(elapsedS || 0)}${Number.isFinite(loopS) ? ` · changes show within ${oneDec(loopS)} s` : ''}`;
}

/** `settles in about {3τ} s` (3 × the chosen loops × the loop length; ∞ has no settling time). */
export function settleText(averaging, loopS) {
  if (averaging === 'inf' || !Number.isFinite(averaging) || !Number.isFinite(loopS)) return null;
  return `settles in about ${num(Math.round(3 * averaging * loopS), 0)} s`;
}

export const CONT_AVERAGING_CHOICES = Object.freeze([1, 2, 4, 8, 16, 'inf']);
export const CONT_DEFAULT_AVERAGING = 2;
export const averagingLabel = (a) => (a === 'inf' ? '∞' : `${a}`);

/** The method note (result card and Analyze inspector, E-106), display only. */
export const CONT_METHOD_NOTE = "How this was measured: all speakers played at once, each with its own shifted copy of one test signal. One speaker's distortion spreads as a faint floor into every speaker's result (about −40 dB for 1 % distortion). It repeats every loop, so the coherence doesn't show it.";

/** The reverb line per output (tailDb, E-101; ux-spec v1.201), information only. tailDb is ≤ 0 (relative to the direct sound). */
export function reverbText(tailDb, driver = 'this speaker') {
  return Number.isFinite(tailDb) ? `ⓘ The room's reverb from ${driver} reaches the next speaker's slot at about ${num(Math.abs(tailDb), 0)} dB below ${driver}'s direct sound.` : null;
}

/** ux-spec v1.201: a take finished before 2 loops is kept without a quality figure. */
export const SHORT_TAKE_NOTE = 'No quality figure: the take is shorter than 2 loops.';

/** A take's method (architecture §3.3a): absent ⇒ 'hadamard'. */
export const takeMethod = (m) => (m && m.plan && m.plan.method === 'cont' ? 'cont' : 'hadamard');
export const isContTake = (m) => takeMethod(m) === 'cont';

/**
 * Right-column rows per output: { out, name, delay, polarity, quality, reverb }. outputs = feed.outputs; names(out) → name;
 * q10Db(o) (optional) → Q10 from the loop-to-loop variation (E-37a) once ≥ 2 loops ran; before that `collecting`.
 */
export function contRows(feed, names, q10Db = (o) => o.q10Db ?? null) {
  const collecting = !feed || feed.status !== 'running';
  return ((feed && feed.outputs) || []).map((o) => {
    const q = collecting ? null : q10Db(o), name = names(o.out);
    return { out: o.out, name,
      delay: Number.isFinite(o.delayMs) ? `${num(o.delayMs, 2)} ms` : '—',
      polarity: o.polarity === 1 ? '+' : o.polarity === -1 ? '−' : '—',
      quality: collecting ? 'collecting' : Number.isFinite(q) ? `Q10 ${num(q, 0)} dB` : '—',
      reverb: reverbText(o.tailDb, name) };
  });
}

/**
 * Plot panels from one feed: one magnitude panel (per output: the average, faded by coherence, and the newest window as a
 * thin faint line behind it), an optional phase panel, and one coherence strip per output (labelled with its name).
 * outs: [{ out, name, role }] (the colours follow role/driver as everywhere).
 */
export function contPanels(feed, outs, { phase = false, stripPx = 40 } = {}) {
  if (!feed || !feed.fHz || !Array.isArray(feed.outputs)) return [];
  const x = feed.fHz, meta = new Map(outs.map((o) => [o.out, o]));
  const mag = [], ph = [], coh = [];
  for (const o of feed.outputs) {
    const m = meta.get(o.out) || { name: `output ${o.out + 1}`, role: String(o.out + 1) };
    const base = { channelRole: m.role, source: 'live', x };
    const lg = `cont:${o.out}`;   // UX v1.206 review: one chip per output toggles both of its lines
    if (o.latestDb) mag.push({ ...base, id: `cont-l-${o.out}`, role: 'interim', alpha: 0.35, y: o.latestDb, label: `${m.name} · newest loop`, legendGroup: lg, legendHidden: true });
    if (o.magDb) mag.push({ ...base, id: `cont-m-${o.out}`, role: 'average', y: o.magDb, coherence: o.coherence || undefined, label: m.name, legendGroup: lg });
    if (phase && o.phaseDeg) ph.push({ ...base, id: `cont-p-${o.out}`, role: 'average', y: o.phaseDeg, coherence: o.coherence || undefined, label: `${m.name} phase` });
    const cy = o.coherence || new Float32Array(x.length).fill(NaN);   // 'collecting': the strip is there, empty
    coh.push({ id: `cont-c-${o.out}`, kind: 'coh', height: 1, minPx: stripPx, unit: m.name, label: m.name, series: [{ ...base, id: `cont-cs-${o.out}`, role: 'average', y: cy, label: `${m.name} coherence`, legendGroup: lg, legendHidden: true }] });
  }
  const panels = [];
  if (mag.length) panels.push({ id: 'cont-mag', kind: 'mag', height: 5, minPx: 180, window: 50, series: mag });
  if (ph.length) panels.push({ id: 'cont-ph', kind: 'phase', height: 2, series: ph });
  return [...panels, ...coh];
}

/** The coherence strips read `collecting` until 2 loops have run. */
export const cohCollecting = (feed) => !feed || feed.status !== 'running';

/**
 * ≤ 60 fps, drop frames rather than queue (team-lead): a latest-value latch flushed on the next animation frame.
 * push(ev) never queues; the callback sees only the newest event of each frame.
 */
export function latestPerFrame(cb, { raf = globalThis.requestAnimationFrame?.bind(globalThis) ?? ((f) => setTimeout(f, 16)), caf = globalThis.cancelAnimationFrame?.bind(globalThis) ?? clearTimeout } = {}) {
  let pending = null, handle = 0, dropped = 0;
  const flush = () => { handle = 0; const x = pending; pending = null; if (x !== null) cb(x); };
  return {
    push(ev) { if (pending !== null) dropped++; pending = ev; if (!handle) handle = raf(flush); },
    cancel() { if (handle) caf(handle); handle = 0; pending = null; },
    get dropped() { return dropped; },
  };
}

/** ux-spec v1.203: the loops a stored 'cont' take averaged (analysis.cont.periods, else a channel's blocks = P). */
export function contPeriods(m) {
  const P = m?.analysis?.cont?.periods ?? (m?.channels || []).find((c) => Number.isInteger(c?.blocks))?.blocks;
  return Number.isInteger(P) ? P : null;
}
/** ux-spec v1.203: `SNR from: loop-to-loop variation ({P} loops)` for noiseSource 'periods' (from loop 2), else null. */
export function snrFromText(m) {
  if (!isContTake(m)) return null;
  const P = contPeriods(m);
  if (!(P >= 2) || !(m.channels || []).some((c) => c && c.noiseSource === 'periods')) return null;
  return `SNR from: loop-to-loop variation (${P} loops)`;
}
/** ux-spec v1.203: Hadamard-only items on a 'cont' take read "—" with this value tooltip. */
export const NOT_USED_IN_CONT = 'Not used in a continuous take.';
/** ux-spec v1.203: the period readout of a 'cont' take is its loop. */
export function loopReadout(m) { const s = loopSeconds(m?.plan); return Number.isFinite(s) ? `Loop ${s >= 10 ? num(s, 0) : num(s, 1)} s` : null; }

/** ux-spec v1.206: the session's measurement method; default Continuous (setup.measureMethod 'cont' | 'blocks'). */
export const measureMethod = (session) => (session?.setup?.measureMethod === 'blocks' ? 'blocks' : 'cont');

/** E-101: `Loop {L} s` as the engine will build it (contSizes from the engine module); '—' until it is loaded. */
export function plannedLoopText(C, fs, contSizes) {
  try {
    const r = typeof contSizes === 'function' && C >= 1 && fs ? contSizes(C, fs) : null;
    const t = r ? r.L / fs : null;
    return Number.isFinite(t) ? `Loop ${t >= 10 ? num(t, 0) : num(t, 1)} s` : '—';
  } catch { return '—'; }
}

/**
 * UX (v1.206 review): the coherence strips stay visible without scrolling; the magnitude panel gives way down to 180 px,
 * then the strips drop from 40 to 28 px. avail = the px from the plot's top to the bottom of the visible main area;
 * chrome = legend + x axis. → { heightPx, stripPx } (heightPx never below what 180 px + 28 px strips need).
 */
export const CONT_MAG_MIN_PX = 180, CONT_MAG_IDEAL_PX = 300;
export function contPlotFit(avail, nStrips, { chrome = 56, phase = false } = {}) {
  const ph = phase ? 100 : 0;
  const need = (strip, mag) => chrome + mag + ph + nStrips * (strip + 1);
  const stripPx = Number.isFinite(avail) && avail < need(40, CONT_MAG_MIN_PX) ? 28 : 40;
  const lo = need(stripPx, CONT_MAG_MIN_PX), hi = need(stripPx, CONT_MAG_IDEAL_PX);
  const heightPx = Number.isFinite(avail) ? Math.max(lo, Math.min(hi, Math.floor(avail))) : hi;
  return { heightPx, stripPx };
}

/**
 * BUG-141 (worker-live ×4: a 131 ms uPlot build 5 s into the take, when the first event created the plot): a placeholder
 * feed with the same outputs and series, all NaN, so the plot is built while the take is still being prepared (no sound
 * yet) and the first real event only changes its data.
 */
export function placeholderFeed(outs, n = 256) {
  const fHz = Float32Array.from({ length: n }, (_, i) => 20 * Math.pow(1000, i / (n - 1)));
  const nan = () => new Float32Array(n).fill(NaN);
  return { status: 'waiting', placeholder: true, fHz, outputs: outs.map((o) => ({ out: o.out, magDb: nan(), latestDb: nan(), phaseDeg: nan(), coherence: null, delayMs: null, tailDb: null, polarity: null })) };
}

/**
 * ux-spec v1.210 §10.3.6 cont-finish-failed / cont-ended-error (defect, team-lead 2026-12-27): a continuous take that ended in an error is shown, never lost
 * silently. → the line for store.cont (phase idle, stopReason 'error'), else null. Display only.
 */
export function contFailedText(c) {
  if (!c || c.phase !== 'idle' || c.stopReason !== 'error') return null;
  // ux-spec v1.210: a code text's own "✕ Not started:" / "✕ Stopped:" head is dropped (one ✕ per line)
  let why = typeof c.stopMessage === 'string' && c.stopMessage.trim() ? c.stopMessage.trim() : 'the engine gave no reason.';
  why = why.replace(/^✕\s*(Not started|Stopped)\s*:\s*/, '');
  const reason = /[.!?]$/.test(why) ? why : `${why}.`;
  return c.stopWhere === 'finish'
    ? `✕ The continuous take couldn't be analysed, so nothing was saved: ${reason} Start a new take to measure again. If it happens again, keep the session file and report it to ${REPORT_TARGET}.`   // cont-finish-failed
    : `✕ The continuous take stopped, so nothing was saved: ${reason} Start a new take to measure again.`;   // cont-ended-error
}
