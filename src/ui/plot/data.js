// Pure data helpers for the plot wrapper (architecture §5.3, ux-spec §4). No DOM, no uPlot: unit-tested in Node.

/** Frequency range presets (ux-spec §4.1), Hz. */
export const FREQ_PRESETS = { full: [20, 20000], sub: [15, 300], xo: [80, 500], mains: [100, 20000] };
export const FREQ_PRESET_LABELS = { full: 'Full', sub: 'Sub', xo: 'XO', mains: 'Mains' };
/** Time presets for IR/ETC (ux-spec §4.6), ms. `prering` depends on the filter pre-delay. */
export const TIME_PRESETS = { arrival: [-5, 20], room: [-20, 500], full: [-1000, 1000] };
export const timePrering = (preMs) => [-preMs - 50, 100];

/** Value-axis defaults (ux-spec §4.2). */
export const AXES = {
  mag: { unit: 'dB', label: 'dB', window: 50, round: 5, choices: [30, 50, 80] },
  correction: { unit: 'dB', label: 'dB', range: [-24, 3], step: 3 },
  phase: { unit: '°', label: '°', range: [-180, 180], step: 90 },
  gd: { unit: 'ms', label: 'ms', clamp: [-20, 120], choices: { '±10': [-10, 10], '±50': [-50, 50], '0–120': [0, 120] } },
  snr: { unit: 'dB', label: 'SNR dB', range: [0, 60], step: 10, unreliableBelow: 10 },
  ir: { unit: '', label: 'IR', range: [-1, 1], step: 0.25 },
  etc: { unit: 'dB', label: 'dB', range: [-80, 0], step: 10 },
};

/** Log-frequency ticks: majors at decades, minors at 2…9 × decade; labelled 20 50 100 200 500 1k 2k 5k 10k 20k. */
export function logTicks(fmin, fmax) {
  const ticks = [];
  for (let d = Math.floor(Math.log10(fmin)); d <= Math.ceil(Math.log10(fmax)); d++) {
    for (let m = 1; m <= 9; m++) {
      const f = m * 10 ** d;
      if (f < fmin * 0.9999 || f > fmax * 1.0001) continue;
      ticks.push({ f, major: m === 1, label: m === 1 || m === 2 || m === 5 });
    }
  }
  return ticks;
}

/**
 * §15.4: which frequency ticks carry a label at a given plot width. ≥ 600 px: 1/2/5 per decade (≥ 6 labels on the full
 * range); narrower: decades plus 20 Hz only (20/100/1k/10k on the full range). A zoomed range that would keep fewer than
 * two labels falls back to the 1/2/5 set.
 */
export function freqLabelTicks(fmin, fmax, widthPx) {
  const all = logTicks(fmin, fmax).filter((x) => x.label);
  if (!(widthPx < 600)) return all.map((x) => x.f);
  const narrow = all.filter((x) => x.major || Math.abs(x.f - 20) < 1e-6);
  return (narrow.length >= 2 ? narrow : all).map((x) => x.f);
}

/** Linear ticks with a "nice" step giving ~6–10 labelled lines (ux-spec §4.6). */
export function niceStep(span, target = 8) {
  const raw = span / target, p = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 5, 10]) if (m * p >= raw) return m * p;
  return 10 * p;
}
/**
 * Panel heights for a vertical plot stack that must fit `total` css px exactly (UX L2): 1 px separators between panels,
 * panels whose proportional share falls below their floor get the floor, the others share the rest by weight.
 * `floor` is one number for all panels or one per panel (§15.4: 140 px per plot panel, 60 px for the coherence strip).
 */
export function stackHeights(total, weights, floor = 60) {
  const n = weights.length;
  if (!n) return [];
  const fl = (i) => (Array.isArray(floor) ? floor[i] : floor);
  let budget = Math.max(weights.reduce((s, w, i) => s + fl(i), 0), total - (n - 1));
  const out = new Array(n).fill(null);
  let changed = true;
  while (changed) {
    changed = false;
    const free = weights.map((w, i) => i).filter((i) => out[i] === null);
    const sum = free.reduce((s, i) => s + weights[i], 0) || 1;
    for (const i of free) if (budget * weights[i] / sum < fl(i)) { out[i] = fl(i); budget -= fl(i); changed = true; }
  }
  const free = weights.map((w, i) => i).filter((i) => out[i] === null);
  const sum = free.reduce((s, i) => s + weights[i], 0) || 1;
  for (const i of free) out[i] = Math.max(fl(i), Math.floor(budget * weights[i] / sum));
  return out;
}

/** §15.4 panel priority (lower = kept longer): magnitude > SNR > phase > group delay. Unknown kinds rank with magnitude. */
export const PANEL_PRIORITY = { mag: 0, correction: 0, ir: 0, etc: 0, scan: 0, snr: 1, coh: 1, phase: 2, gd: 3 };
/** §15.4: minimum height per plot panel; the live TF coherence strip is a strip, not a plot (UX L2). */
export const PANEL_MIN_PX = 140;
const KIND_MIN_PX = { coh: 60 };
export const panelMinPx = (p) => p.minPx ?? KIND_MIN_PX[p.kind] ?? PANEL_MIN_PX;

/** Strip panels that ride along with the lead panel instead of becoming tabs (§15.3: Live view keeps magnitude + coherence). */
const KIND_ATTACHED = { coh: true };

/**
 * §15.4: which panels of a stack stay stacked and which become tabs. A panel never shrinks below its minimum; when the
 * stack doesn't fit `total` px, the lowest-priority panels move into one tabbed slot at the bottom (one tab bar of
 * `tabBarPx`). `active` is the chosen tab; it falls back to the highest-priority tabbed panel. Strip panels (coherence)
 * are never tabs: they stay with the lead (highest-priority) panel wherever it is shown.
 * @param {number} total  px for the stack, including the tab bar if one is shown
 * @param {{id: string, kind: string, minPx?: number, attach?: boolean}[]} panels  in display order
 * @returns {{ inline: string[], tabs: string[], active: string|null, shown: string[] }}  inline in display order, tabs in
 *   priority order, shown = every visible panel in display order (the tabbed slot last)
 */
export function fitStack(total, panels, { tabBarPx = 24, active = null } = {}) {
  if (!panels.length) return { inline: [], tabs: [], active: null, shown: [] };
  const isAtt = (p) => p.attach ?? !!KIND_ATTACHED[p.kind];
  const hosts = panels.filter((p) => !isAtt(p)), att = panels.filter(isAtt);
  if (!hosts.length) return { inline: panels.map((p) => p.id), tabs: [], active: null, shown: panels.map((p) => p.id) };
  const order = hosts.map((p, i) => ({ p, i }))
    .sort((a, b) => (PANEL_PRIORITY[a.p.kind] ?? 0) - (PANEL_PRIORITY[b.p.kind] ?? 0) || a.i - b.i).map((o) => o.p);
  const lead = order[0];
  const need = (list) => { const all = list.includes(lead) ? [...list, ...att] : list; return all.reduce((s, p) => s + panelMinPx(p), 0) + all.length - 1; };
  const expand = (list) => list.flatMap((p) => (p === lead ? panels.filter((q) => q === lead || isAtt(q)) : [p])).map((p) => p.id);
  const result = (keep, tabs, act) => {
    const ids = new Set(keep.map((p) => p.id));
    const inline = hosts.filter((p) => ids.has(p.id));
    return { inline: expand(inline), tabs: tabs.map((p) => p.id), active: act ? act.id : null, shown: [...expand(inline), ...(act ? expand([act]) : [])] };
  };
  if (hosts.length === 1 || need(hosts) <= total) return { ...result(hosts, [], null), shown: panels.map((p) => p.id) };
  for (let k = hosts.length - 1; k >= 1; k--) {
    const keep = order.slice(0, k - 1), tabs = order.slice(k - 1);
    const act = tabs.find((p) => p.id === active) || tabs[0];
    if (k === 1 || need([...keep, act]) <= total - tabBarPx) return result(keep, tabs, act);
  }
  return result(hosts, [], null);   // unreachable (k === 1 always returns)
}

/** Double a tick step until at most `maxN` ticks fit in [lo, hi] (short panels must not stack labels on each other). */
export function thinStep(lo, hi, step, maxN) {
  let st = step;
  while ((hi - lo) / st + 1 > maxN && st < (hi - lo)) st *= 2;
  return st;
}

export function linTicks(min, max, target = 8, step = null) {
  const st = step || niceStep(max - min, target), out = [];
  for (let v = Math.ceil(min / st) * st; v <= max + st * 1e-9; v += st) out.push(Math.abs(v) < st * 1e-9 ? 0 : v);
  return out;
}

/**
 * Reduce one trace to at most ~2 points per pixel column on a log (or linear) x axis, keeping min and max per column
 * in their original order (ux-spec §4.5). Returns { x, y } typed arrays. NaN/null points break the line (kept as one NaN).
 */
export function reduceMinMax(x, y, { xmin, xmax, columns, log = true }) {
  const n = Math.min(x.length, y.length);
  if (n <= columns * 2) {
    const xs = [], ys = [];
    for (let i = 0; i < n; i++) if (x[i] >= xmin && x[i] <= xmax) { xs.push(x[i]); ys.push(y[i]); }
    return { x: Float64Array.from(xs), y: Float64Array.from(ys) };
  }
  const tx = log ? (v) => Math.log(v) : (v) => v;
  const a = tx(xmin), w = (tx(xmax) - a) / columns;
  const ox = [], oy = [];
  let col = -1, iMin = -1, iMax = -1, gap = false;
  const flush = () => {
    if (iMin < 0) return;
    if (iMin === iMax) { ox.push(x[iMin]); oy.push(y[iMin]); }
    else if (iMin < iMax) { ox.push(x[iMin], x[iMax]); oy.push(y[iMin], y[iMax]); }
    else { ox.push(x[iMax], x[iMin]); oy.push(y[iMax], y[iMin]); }
    iMin = iMax = -1;
  };
  for (let i = 0; i < n; i++) {
    const xi = x[i];
    if (!(xi >= xmin && xi <= xmax)) continue;
    const c = Math.min(columns - 1, Math.floor((tx(xi) - a) / w));
    if (c !== col) { flush(); col = c; }
    const v = y[i];
    if (v === null || Number.isNaN(v)) { if (!gap) { flush(); ox.push(xi); oy.push(NaN); gap = true; } continue; }
    gap = false;
    if (iMin < 0 || v < y[iMin]) iMin = i;
    if (iMax < 0 || v > y[iMax]) iMax = i;
  }
  flush();
  return { x: Float64Array.from(ox), y: Float64Array.from(oy) };
}

/**
 * Put several traces on one shared x array (uPlot needs aligned data): the union of their x values, with null where a
 * trace has no point. Traces that already share the same x array are passed through without copying.
 */
export function align(traces) {
  if (!traces.length) return [[]];
  const first = traces[0].x;
  if (traces.every((t) => t.x === first || (t.x.length === first.length && t.x.every((v, i) => v === first[i])))) {
    return [Array.from(first), ...traces.map((t) => Array.from(t.y, (v) => (Number.isNaN(v) ? null : v)))];
  }
  const xs = [...new Set(traces.flatMap((t) => Array.from(t.x)))].sort((p, q) => p - q);
  const idx = new Map(xs.map((v, i) => [v, i]));
  const out = [xs];
  for (const t of traces) {
    const col = new Array(xs.length).fill(null);
    for (let i = 0; i < t.x.length; i++) col[idx.get(t.x[i])] = Number.isNaN(t.y[i]) ? null : t.y[i];
    out.push(col);
  }
  return out;
}

/** Fade by coherence (ux-spec §4.5): opacity 1 at SNR ≥ 20 dB, linear down to 0.15 at 0 dB, quantised to 6 buckets. */
export function snrOpacity(snrDb, { buckets = 6 } = {}) {
  if (snrDb === null || snrDb === undefined || Number.isNaN(snrDb)) return 0.15;
  const t = Math.max(0, Math.min(1, snrDb / 20));
  const q = Math.round(t * (buckets - 1)) / (buckets - 1);
  return 0.15 + 0.85 * q;
}

/** Index of the point nearest to x (x sorted ascending), by log distance if `log`. */
export function nearestIndex(xs, x, log = true) {
  let lo = 0, hi = xs.length - 1;
  if (hi < 0) return -1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid] <= x) lo = mid; else hi = mid; }
  const d = (v) => (log ? Math.abs(Math.log(v / x)) : Math.abs(v - x));
  return d(xs[hi]) < d(xs[lo]) ? hi : lo;
}

/** Magnitude auto-fit (ux-spec §4.2): a `window` dB range rounded to `round` dB, top aligned above the max in view. */
export function fitMagnitude(values, window = 50, round = 5) {
  let max = -Infinity;
  for (const v of values) if (v !== null && Number.isFinite(v) && v > max) max = v;
  if (!Number.isFinite(max)) return [-window, 0];
  const top = Math.ceil((max + 2) / round) * round;
  return [top - window, top];
}

/** Zoom a range around an anchor by `factor` (> 1 zooms out), on log or linear axis; clamped to `limits`. */
export function zoomRange([a, b], anchor, factor, { log = true, limits } = {}) {
  const t = log ? Math.log : (v) => v, it = log ? Math.exp : (v) => v;
  const ta = t(a), tb = t(b), tc = t(Math.min(Math.max(anchor, a), b));
  let na = tc - (tc - ta) * factor, nb = tc + (tb - tc) * factor;
  if (limits) {
    const la = t(limits[0]), lb = t(limits[1]);
    if (nb - na >= lb - la) return [limits[0], limits[1]];
    if (na < la) { nb += la - na; na = la; }
    if (nb > lb) { na -= nb - lb; nb = lb; }
  }
  return [it(na), it(nb)];
}

/**
 * Direct-label placement (pure): keep the wanted y order, push labels apart to ≥ gap, fit them into [lo, hi]
 * (shifting the whole stack up from the bottom if needed). Returns y per input index.
 */
export function spreadLabels(wanted, gap, lo, hi) {
  const order = wanted.map((y, i) => ({ y: Math.min(Math.max(y, lo), hi), i })).sort((a, b) => a.y - b.y || a.i - b.i);
  for (let k = 1; k < order.length; k++) order[k].y = Math.max(order[k].y, order[k - 1].y + gap);
  if (order.length && order[order.length - 1].y > hi) {
    order[order.length - 1].y = hi;
    for (let k = order.length - 2; k >= 0; k--) order[k].y = Math.min(order[k].y, order[k + 1].y - gap);
  }
  const out = new Array(wanted.length);
  for (const o of order) out[o.i] = o.y;
  return out;
}

/**
 * Auto-fit window around data + target (UX: prediction panel): [min−2, max+2] snapped to `snap` dB, at least `minWindow`.
 * Computed from ALL series of the panel (not only the visible ones), so toggling traces never makes the axis jump.
 */
export function fitWindow(arrays, { minWindow = 20, snap = 5, xs = null, xRange = null } = {}) {
  let lo = Infinity, hi = -Infinity;
  for (const a of arrays) for (let i = 0; i < a.length; i++) {
    const v = a[i];
    if (!Number.isFinite(v)) continue;
    if (xs && xRange && (xs[i] < xRange[0] || xs[i] > xRange[1])) continue;
    if (v < lo) lo = v; if (v > hi) hi = v;
  }
  if (!Number.isFinite(lo)) return null;
  let a = Math.floor((lo - 2) / snap) * snap, b = Math.ceil((hi + 2) / snap) * snap;
  if (b - a < minWindow) { const extra = minWindow - (b - a); a -= Math.floor(extra / 2 / snap) * snap; b = a + minWindow; }
  return [a, b];
}

/** §13.3 live coherence display: blank below 0.5, fade 0.5 → 0.9, full from 0.9 (γ², 1-period frames). */
export function coherenceOpacity(c) {
  if (c === null || c === undefined || !Number.isFinite(c) || c < 0.5) return 0;
  if (c >= 0.9) return 1;
  return 0.2 + 0.8 * (c - 0.5) / 0.4;
}

/**
 * UX P1 (§10.2.4): the live RTA y-window. The mic (base layer) is always in view: 60 dB window over all layers when they fit,
 * 80 dB if mic and programme differ more, else follow the mic and mark the programme as clipped above.
 * micMax/progMax = highest band level (dBFS) of each layer (NaN/undefined = absent). Returns { range: [lo, hi], clipped }.
 */
export function liveWindow(micMax, progMax, { snap = 10, head = 5 } = {}) {
  const has = (v) => Number.isFinite(v);
  const top = (v) => Math.ceil((v + head) / snap) * snap;
  if (!has(micMax)) return has(progMax) ? { range: [top(progMax) - 60, top(progMax)], clipped: false } : null;
  if (!has(progMax) || progMax <= micMax) return { range: [top(micMax) - 60, top(micMax)], clipped: false };
  const hi = top(progMax);
  if (micMax >= hi - 60 + 10) return { range: [hi - 60, hi], clipped: false };   // the mic sits ≥ 10 dB inside the 60 dB window
  if (micMax >= hi - 80 + 10) return { range: [hi - 80, hi], clipped: false };   // widen to 80 dB
  const mhi = top(micMax) + 10;                                                   // follow the mic; programme drawn clipped
  return { range: [mhi - 80, mhi], clipped: true };
}

/** §4.2: phase curves never draw the ±180° wrap jumps — a gap (NaN) replaces the sample right after a jump > 180°. */
export function breakWraps(y, jump = 180) {
  const out = Float32Array.from(y);
  let prev = NaN;
  for (let i = 0; i < y.length; i++) {
    const v = y[i];
    if (Number.isFinite(v) && Number.isFinite(prev) && Math.abs(v - prev) > jump) out[i] = NaN;
    prev = v;
  }
  return out;
}

/** §10.2 Diff: the trace is normalised to 0 dB (median 200 Hz–2 kHz) → symmetric y range, ±10…±30 dB in 5 dB steps. */
export function diffYRange(diffDb) {
  let m = 0; for (const v of diffDb || []) if (Number.isFinite(v)) m = Math.max(m, Math.abs(v));
  const h = Math.min(30, Math.max(10, Math.ceil((m + 1) / 5) * 5));
  return [-h, h];
}

/** Linear interpolation of y(x) at xq on a log-x axis (x ascending); NaN outside or at blank points. */
export function interpLog(x, y, xq) {
  if (!x || !x.length || xq < x[0] || xq > x[x.length - 1]) return NaN;
  let lo = 0, hi = x.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (x[m] <= xq) lo = m; else hi = m; }
  if (x[hi] === x[lo]) return y[lo];
  const t = (Math.log(xq) - Math.log(x[lo])) / (Math.log(x[hi]) - Math.log(x[lo]));
  return y[lo] + t * (y[hi] - y[lo]);
}

/**
 * §13.3 Compare overlays: dB offset that level-matches curve B to curve A = median of (A − B) over `band` (default
 * 500 Hz–2 kHz, the design's alignment band), sampled at A's points. null when they don't overlap there.
 */
export function levelMatchOffset(xA, yA, xB, yB, band = [500, 2000]) {
  const d = [];
  for (let i = 0; i < xA.length; i++) {
    if (xA[i] < band[0] || xA[i] > band[1] || !Number.isFinite(yA[i])) continue;
    const b = interpLog(xB, yB, xA[i]);
    if (Number.isFinite(b)) d.push(yA[i] - b);
  }
  if (!d.length) return null;
  d.sort((a, b) => a - b);
  return d.length % 2 ? d[(d.length - 1) / 2] : 0.5 * (d[d.length / 2 - 1] + d[d.length / 2]);
}
