// Trace style table (ux-spec §4.5) — lives ONLY here (architecture §5.3). Colours come from CSS variables and are
// re-read on theme change (readTheme()).

export const CHANNEL_VARS = { L: '--ch-l', R: '--ch-r', Sub: '--ch-sub', C: '--ch-c', 'Sub 2': '--ch-sub2', 'Fill L': '--ch-fill-l', 'Fill R': '--ch-fill-r' };
/** Speaker palette (ux-spec §9.B), same order as the CSS classes .pal-0 … .pal-7. */
export const PALETTE_VARS = ['--ch-l', '--ch-r', '--ch-sub', '--ch-c', '--ch-sub2', '--ch-fill-l', '--ch-fill-r', '--ch-other'];
/** Way patterns (§9.B): low/full/sub solid, mid dashed 6-3, high dotted 2-3 — for traces without a role dash. */
export const WAY_DASH = { mid: [6, 3], high: [2, 3] };

// Driver styles, keyed by driver id AND by channel role (architecture §11.2: design results and measurements key by driver
// id; label and colour come from the topology driver). Set from the session (app.js) via driverStyleMap.
let driverStyles = {};
/** map: { [driverId | role]: { role?, name?, palette?: 0…7, way? } } — from setup.channels (projection of the topology). */
export function setDriverStyles(map) { driverStyles = map && typeof map === 'object' ? map : {}; }
export const driverStyle = (key) => driverStyles[key] || null;

/**
 * Registry entries from the setup's channel projection: each channel under its driver id (legacy: `drv-{out+1}`) and
 * under its role, with the display role (L/R/Sub/C keep their colours), name, palette and way.
 */
export function driverStyleMap(channels = []) {
  const m = {};
  for (const c of channels || []) {
    const e = { role: c.role, name: c.name || c.role, ...(Number.isInteger(c.palette) ? { palette: c.palette } : {}), ...(c.way ? { way: c.way } : {}) };
    m[c.driverId || `drv-${c.out + 1}`] = e;
    if (!(c.role in m)) m[c.role] = e;
  }
  return m;
}

/** Colour of a channel key (role or driver id): the fixed L/R/Sub/C colours, else the speaker palette, else 'other'. */
export function channelColour(theme, key, palette = null) {
  if (theme.channels[key]) return theme.channels[key];
  const ds = driverStyle(key);
  if (ds && ds.role && theme.channels[ds.role]) return theme.channels[ds.role];
  const p = Number.isInteger(palette) ? palette : ds && Number.isInteger(ds.palette) ? ds.palette : null;
  return p !== null && theme.palette && theme.palette[p % 8] ? theme.palette[p % 8] : theme.other;
}

/** Display name of a channel key: the driver's name for a driver id, else the key itself (a role). */
export const channelName = (key) => (driverStyle(key) || {}).name || key;

/** Semantic roles (architecture §5.3) → stroke width, dash, alpha. `colour`: 'channel' | 'target' | 'noise'. */
export const TRACE_STYLES = {
  average: { width: 2, dash: null, alpha: 1, colour: 'channel', label: 'avg', order: 1 },
  weighted: { width: 2, dash: [8, 3], alpha: 1, colour: 'channel', label: 'weighted', order: 2 },
  position: { width: 1, dash: null, alpha: 0.35, colour: 'channel', label: '', order: 5 },
  mlp: { width: 1.5, dash: null, alpha: 0.7, colour: 'channel', label: '★', order: 4 },
  target: { width: 1.5, dash: [6, 4], alpha: 1, colour: 'target', label: 'Target', order: 0 },
  prediction: { width: 2, dash: null, alpha: 1, colour: 'channel', label: 'pred', order: 1 },
  before: { width: 1, dash: null, alpha: 0.4, colour: 'channel', label: 'before', order: 6 },
  compare: { width: 2, dash: [3, 3], alpha: 1, colour: 'channel', label: 'B', order: 3 },
  noise: { width: 1, dash: [2, 3], alpha: 1, colour: 'noise', label: 'Room noise', order: 7 },
  correction: { width: 1.5, dash: null, alpha: 1, colour: 'channel', label: 'corr', order: 1 },
  // run monitor (ux-spec §11.7)
  interim: { width: 2, dash: null, alpha: 0.8, colour: 'channel', label: 'interim', order: 1 },
  final: { width: 2, dash: null, alpha: 1, colour: 'channel', label: 'final', order: 1 },
  stimulus: { width: 1, dash: [4, 3], alpha: 0.9, colour: 'channel', label: 'output (digital)', order: 6 },
  'ambient-ref': { width: 1, dash: [2, 3], alpha: 1, colour: 'noise', label: 'ambient', order: 7 },
  'previous-take': { width: 1, dash: [3, 3], alpha: 0.6, colour: 'channel', label: 'previous take', order: 5 },
  live: { width: 1.5, dash: null, alpha: 1, colour: 'target', label: 'mic', order: 0 },
  programme: { width: 1.5, dash: [6, 3], alpha: 1, colour: 'programme', label: 'programme', order: 1 },   // §10.5 --trace-programme
  'rta-diff': { width: 2, dash: null, alpha: 1, colour: 'programme', label: 'mic − programme', order: 1 },   // §10.2 Diff (P1)
  'peak-hold': { width: 1.5, dash: [2, 3], alpha: 0.6, colour: 'target', label: 'peak hold', order: 6 },   // UX M6: dotted 2-3 at 60 %
  snapshot: { width: 1.5, dash: [5, 3], alpha: 0.85, colour: 'channel', label: 'snapshot', order: 3 },   // §14 reference trace (palette by s.palette)
};

/** '0.65625rem' / '10.5px' → '10.5px' (canvas fonts need px; D-051 type tokens are rem). */
export function toPx(value, rootPx = 16) {
  const s = String(value || '').trim();
  const n = parseFloat(s);
  if (!Number.isFinite(n)) return s;
  return s.endsWith('rem') ? `${+(n * rootPx).toFixed(3)}px` : s.endsWith('px') ? s : `${n}px`;
}

export function readTheme(el = document.documentElement) {
  const cs = getComputedStyle(el);
  const v = (name) => cs.getPropertyValue(name).trim();
  const rootPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const channels = {};
  for (const [role, name] of Object.entries(CHANNEL_VARS)) channels[role] = v(name);
  return {
    channels, palette: PALETTE_VARS.map(v), other: v('--ch-other'), target: v('--trace-target'), noise: v('--trace-noise'), programme: v('--trace-programme') || '#b39ddb',
    gridMajor: v('--grid-major'), gridMinor: v('--grid-minor'), axisText: v('--axis-text') || v('--text-micro'),
    cursor: v('--cursor'), bandFill: v('--band-fill'), bgPlot: v('--bg-plot'), warnBg: v('--warn-bg'), warn: v('--warn'),
    errorBg: v('--error-bg'), textDim: v('--text-dim'), text: v('--text'),
    fontNum: v('--font-num'), fsMicro: toPx(v('--fs-micro'), rootPx), fsSmall: toPx(v('--fs-small'), rootPx),
  };
}

/** '#56b4e9' / 'rgb(...)' / 'rgba(...)' + alpha → 'rgba(r,g,b,a)'. */
export function withAlpha(colour, alpha) {
  const c = String(colour).trim();
  let r, g, b, a = 1;
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
  if (m) {
    const h = m[1].length === 3 ? m[1].split('').map((x) => x + x).join('') : m[1];
    r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16);
  } else if ((m = /^rgba?\(([^)]+)\)$/i.exec(c))) {
    const p = m[1].split(',').map((x) => parseFloat(x));
    [r, g, b] = p; if (p.length > 3) a = p[3];
  } else return c;
  return `rgba(${r}, ${g}, ${b}, ${+(a * alpha).toFixed(3)})`;
}

export function traceColour(theme, s) {
  const st = TRACE_STYLES[s.role] || TRACE_STYLES.average;
  if (st.colour === 'target') return theme.target;
  if (st.colour === 'noise') return theme.noise;
  if (st.colour === 'programme') return theme.programme || '#b39ddb';
  return channelColour(theme, s.channelRole, s.palette);
}

/** Resolved uPlot-independent style for one series. */
export function styleFor(theme, s) {
  const st = TRACE_STYLES[s.role] || TRACE_STYLES.average;
  let dash = st.dash;
  if (!dash && st.colour === 'channel') {                     // §9.B: the way's pattern (mid dashed, high dotted)
    const way = s.way || (driverStyle(s.channelRole) || {}).way;
    if (WAY_DASH[way]) dash = WAY_DASH[way];
  }
  if (s.compare && s.role !== 'compare') dash = [3, 3];      // variant B drawn like A but dashed 3-3
  return { colour: traceColour(theme, s), width: st.width, dash, alpha: s.alpha ?? st.alpha, order: st.order };
}

/** Readout/legend label: "L avg", "Sub P3", "Target". */
export function traceLabel(s) {
  if (s.label) return s.label;
  const st = TRACE_STYLES[s.role] || TRACE_STYLES.average;
  if (st.colour !== 'channel') return st.label;
  const n = channelName(s.channelRole);
  if (s.role === 'position' || s.role === 'mlp') return `${n} ${s.positionId || ''}${s.role === 'mlp' ? ' ★' : ''}`.trim();
  return `${n} ${st.label}`.trim();
}

/** Legend group key: one chip per channel + role (positions of one channel share a chip). */
export function groupKey(s) {
  if (s.legendGroup) return s.legendGroup;   // several lines under one legend chip (e.g. a continuous take's average + newest loop)
  const st = TRACE_STYLES[s.role] || TRACE_STYLES.average;
  if (st.colour !== 'channel') return s.role;
  const r = s.role === 'mlp' ? 'position' : s.role;
  return `${s.channelRole}:${r}${s.compare ? ':B' : ''}`;
}

/** CSS for a legend/readout swatch that matches the trace: dashes and alpha too (UX M6). */
export function swatchCss(st) {
  const bg = st.dash && st.dash.length ? `repeating-linear-gradient(90deg, ${st.colour} 0 ${st.dash[0]}px, transparent ${st.dash[0]}px ${st.dash[0] + st.dash[1]}px)` : st.colour;
  return `background:${bg};opacity:${st.alpha ?? 1}`;
}
