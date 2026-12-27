// Plot wrapper (architecture §5.3, ux-spec §4): the ONLY module that touches uPlot.
// A PlotGroup is a vertical stack of panels sharing one x scale (log frequency or linear time), one cursor, one zoom
// and one readout box. Updates go through setData/addSeries/delSeries; instances are created once per panel.
//
// Series (semantic API): { id, role, channelRole, source: 'measurement'|'design', label?, positionId?, compare?,
//                          x: ArrayLike<number>, y: ArrayLike<number>, snr?: ArrayLike<number> (dB, same x) }
// Panel: { id, kind: 'mag'|'phase'|'gd'|'snr'|'correction'|'delta'|'ir'|'etc'|'scan', height (fraction), series: Series[],
//          yRange?, unit?, overlays?: Overlay[] }
// Overlay: { type: 'xband', x0, x1, fill?, hatch?, label? } | { type: 'xstrip', x0, x1, channelRole, row, hatch? } | { type: 'hline', y, stroke?, dash? }
//        | { type: 'vline', x, stroke?, label? } | { type: 'yband', x, lo, hi, fill? }   (yband: per-x band, e.g. ±dB)

import uPlot from 'uplot';
import { readTheme, styleFor, traceLabel, groupKey, withAlpha, swatchCss, channelColour, channelName } from './styles.js';
import { reduceMinMax, align, snrOpacity, coherenceOpacity, breakWraps, logTicks, linTicks, nearestIndex, fitMagnitude, zoomRange, AXES, spreadLabels, stackHeights, thinStep, fitStack, panelMinPx, freqLabelTicks } from './data.js';
import { freq as fmtFreq, freqTick, num, ms as fmtMs } from '../format.js';
import { finishDeferredInit } from './deferred-init.js';

/** uPlot's pxRatioFont matches /(\d+)px/ — a fractional size like 10.5px becomes "10.10px" at dpr 2 (≈5 css px).
 *  Axis fonts therefore get an integer px size. */
export const uFont = (size, family) => `${Math.round(parseFloat(size) || 11)}px ${family}`;

/** Opacity of curve parts below a channel's valid band (validFromHz). */
export const INVALID_BAND_ALPHA = 0.2;

let groupSeq = 0;

/** Min/max per pixel column over the visible range (linear x): an envelope that reads as a signal (UX I2). */
function envelope(x, y, [a, b], cols) {
  const w = (b - a) / cols, lo = new Float64Array(cols).fill(NaN), hi = new Float64Array(cols).fill(NaN);
  for (let i = 0; i < x.length; i++) {
    const c = Math.floor((x[i] - a) / w);
    if (c < 0 || c >= cols) continue;
    const v = y[i];
    if (!Number.isFinite(v)) continue;
    if (!(v >= lo[c])) lo[c] = v;   // NaN-aware min
    if (!(v <= hi[c])) hi[c] = v;
  }
  const x0 = Float64Array.from({ length: cols }, (_, c) => a + c * w), x1 = Float64Array.from({ length: cols }, (_, c) => a + (c + 1) * w);
  return { x: x0, x0, x1, lo, hi };
}
const FREQ_LIMITS = [10, 24000];
const KEY_STEP_OCT = 1 / 48, KEY_STEP_OCT_SHIFT = 1 / 6;

const yDefaults = (kind) => {
  switch (kind) {
    case 'phase': return { range: [-180, 180], step: 90, minor: 45, unit: '°' };
    case 'gd': return { range: [-20, 120], unit: 'ms', auto: 'gd' };
    case 'snr': return { range: [0, 60], step: 10, unit: 'dB' };
    case 'correction': return { range: [-24, 3], step: 3, unit: 'dB' };
    case 'delta': return { range: [-9, 9], step: 3, unit: 'dB' };   // Compare takes: new − previous (U6)
    case 'ir': return { range: [-1, 1], step: 0.25, unit: '' };
    case 'etc': return { range: [-80, 0], step: 10, unit: 'dB' };
    case 'coh': return { range: [0, 1], step: 0.25, unit: '' };   // US-007 live coherence (1-period frames)
    case 'scan': return { unit: 'dB', auto: 'fit' };
    default: return { unit: 'dB', auto: 'mag', step: 10, minor: 5 };
  }
};

function fmtY(kind, v) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  if (kind === 'phase') return `${num(v, 0)}°`;
  if (kind === 'gd') return fmtMs(v);
  if (kind === 'ir') return num(v, 3);
  if (kind === 'snr') return num(v, 0);
  if (v < -120) return `< ${num(-120, 0)} dB`;
  return `${num(v, 1)} dB`;
}

/** §15.4 tab labels for panels moved out of the stack. */
const PANEL_TAB_LABEL = { mag: 'Magnitude', phase: 'Phase', gd: 'Group delay', snr: 'SNR', coh: 'Coherence', correction: 'Correction', ir: 'IR', etc: 'ETC' };

export class PlotGroup {
  /**
   * @param {HTMLElement} root  empty container; the group fills it
   * @param {{ xKind?: 'freq'|'time', xRange: [number, number], resetRange?: [number, number], xLimits?: [number, number],
   *           fade?: boolean, title?: string, onXRange?: (r) => void, onCursor?: (info) => void }} opts
   */
  constructor(root, opts) {
    this.root = root;
    this.id = `pg${++groupSeq}`;
    this.opts = { xKind: 'freq', fade: true, ...opts };
    this.xRange = [...opts.xRange];
    this.panels = new Map();          // id → { cfg, u, el, seriesIds, opacity[], data }
    this.hidden = new Set();          // legend group keys hidden
    this.focusKey = null;
    this.theme = readTheme();
    this.kbX = null;
    this._lastAnnounce = 0;

    root.classList.add('plot-stack');
    root.tabIndex = 0;
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', opts.title || 'Plot');
    root.dataset.tip = 'ctl.plot'; root.dataset.tipFocusOnly = '';   // keyboard help on focus; hovering a plot shows the readout instead
    this.panelsEl = document.createElement('div'); this.panelsEl.className = 'plot-panels';
    this.legendEl = document.createElement('div'); this.legendEl.className = 'plot-legend';
    this.readoutEl = document.createElement('div'); this.readoutEl.className = 'plot-readout'; this.readoutEl.hidden = true;
    this.liveEl = document.createElement('div'); this.liveEl.className = 'sr-only'; this.liveEl.setAttribute('aria-live', 'polite');
    this.progressEl = document.createElement('div'); this.progressEl.className = 'plot-progress'; this.progressEl.hidden = true;
    // §15.4: panels that don't fit at 140 px share one tabbed slot at the bottom (see fitStack)
    this.tabsEl = document.createElement('div'); this.tabsEl.className = 'plot-tabs'; this.tabsEl.hidden = true;
    this.tabsEl.setAttribute('role', 'tablist'); this.tabsEl.setAttribute('aria-label', 'Panels shown as tabs');
    this.activeTab = null; this._tabKey = '';
    root.append(this.progressEl, this.legendEl, this.panelsEl, this.tabsEl, this.readoutEl, this.liveEl);

    this._onKey = (e) => this._key(e);
    root.addEventListener('keydown', this._onKey);
    // BUG-141 (worker-live ×4 on 3231793): a size change re-lays the stack in the next frame, once, not in the frame where
    // the host's own re-render (setPanels → _layout) runs as well; several observations in one frame make one _resize
    this._ro = new ResizeObserver(() => {
      if (this._roPending) return;
      this._roPending = true;
      const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
      raf(() => { this._roPending = false; if (this.panels.size) this._resize(); });
    });
    this._ro.observe(root);
    // D-051 §15.5: a devicePixelRatio change (zoom, another screen) re-renders the canvases even without a size change
    this._watchDpr = () => {
      if (typeof matchMedia !== 'function') return;
      const mq = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      const on = () => { mq.removeEventListener('change', on); if (this._dprOff === off) { this._onTheme(); this._watchDpr(); } };
      const off = () => mq.removeEventListener('change', on);
      mq.addEventListener('change', on);
      this._dprOff = off;
    };
    this._watchDpr();
    this._onTheme = () => { this.theme = readTheme(); for (const p of this.panels.values()) this._rebuild(p); this._renderLegend(); };
  }

  /** Re-read CSS variables (call after a theme change). */
  refreshTheme() { this._onTheme(); }

  setState({ stale = false, computing = false } = {}) {
    this.root.classList.toggle('stale', !!stale || !!computing);
    this.progressEl.hidden = !computing;
  }

  setFade(on) { this.opts.fade = !!on; this._redrawAll(); }

  setXRange(r, { silent = false } = {}) {
    const lim = this.opts.xLimits || (this.opts.xKind === 'freq' ? FREQ_LIMITS : null);
    let [a, b] = r;
    if (lim) { a = Math.max(lim[0], a); b = Math.min(lim[1], b); }
    if (!(b > a)) return;
    this.xRange = [a, b];
    for (const p of this.panels.values()) this._setData(p);
    if (!silent && this.opts.onXRange) this.opts.onXRange([...this.xRange]);
  }

  /** Replace the panel list. Panels keep their uPlot instance when their id stays. */
  setPanels(panels) {
    const keep = new Set(panels.map((p) => p.id));
    for (const [id, p] of this.panels) if (!keep.has(id)) { p.u && p.u.destroy(); p.el.remove(); this.panels.delete(id); }
    panels.forEach((cfg, i) => {
      let p = this.panels.get(cfg.id);
      if (!p) {
        const el = document.createElement('div'); el.className = 'plot-panel'; el.dataset.kind = cfg.kind;
        p = { cfg, el, u: null, seriesIds: [], yOverride: null };
        this.panels.set(cfg.id, p);
      }
      p.cfg = cfg;
    });
    // keeps order (_layout moves a tabbed panel to the end); only when the panel list changed: re-appending every panel on
    // every feed event re-laid the whole stack 47 times a second (worker-live ×4 on 77a4a7f, worker-ui probe)
    const orderKey = panels.map((cfg) => cfg.id).join('\u0000');
    if (orderKey !== this._orderKey) { this._orderKey = orderKey; panels.forEach((cfg) => this.panelsEl.appendChild(this.panels.get(cfg.id).el)); }
    this._layout();
    for (const p of this.panels.values()) {
      if (!p.u && this.opts.staggerBuild) { this._queueBuild(p); continue; }
      if (!p.u || p.builtLast !== p.isLast) this._rebuild(p); else this._syncSeries(p);
    }
    this._renderLegend();
    // The host may still be settling (the view mounts its header/controls in the same render): re-measure once after layout.
    if (!this._relayoutPending && typeof requestAnimationFrame === 'function') {
      this._relayoutPending = true;
      requestAnimationFrame(() => { this._relayoutPending = false; if (this.panels.size) this._resize(); });
    }
  }

  destroy() {
    this._ro.disconnect();
    if (this._dprOff) { this._dprOff(); this._dprOff = null; }
    this.root.removeEventListener('keydown', this._onKey);
    for (const p of this.panels.values()) p.u && p.u.destroy();
    this.panels.clear();
    this.root.replaceChildren();
  }

  // ------------------------------------------------------------------------------------------------- layout

  _layout() {
    const w = Math.max(100, this.panelsEl.clientWidth || this.root.clientWidth || 600);
    const barNow = this.tabsEl.hidden ? 0 : this.tabsEl.offsetHeight;
    if (barNow) this._barPx = barNow;
    // the space of panels + tab bar together, so showing/hiding the bar can't flip the decision back and forth
    const avail = Math.max(120, (this.panelsEl.clientHeight || this.root.clientHeight || 400) + barNow);
    const all = [...this.panels.values()];
    const fit = fitStack(avail, all.map((p) => ({ id: p.cfg.id, kind: p.cfg.kind, minPx: p.cfg.minPx, attach: p.cfg.attach })), { tabBarPx: this._barPx || 24, active: this.activeTab });
    const list = fit.shown.map((id) => this.panels.get(id));
    for (const p of all) { p.el.hidden = !fit.shown.includes(p.cfg.id); if (p.el.hidden) p.isLast = false; }
    const vis = [...this.panelsEl.children].filter((c) => !c.hidden);
    if (vis.length !== list.length || vis.some((c, i) => c !== list[i].el)) list.forEach((p) => this.panelsEl.appendChild(p.el));   // display order, tabbed slot last
    list.forEach((p, i) => { p.isLast = i === list.length - 1; });
    this._renderTabs(fit);
    const total = Math.max(120, avail - (fit.tabs.length ? (this._barPx || 24) : 0));
    // UX L2: the stack must fit its host exactly (no clipped x axis); §15.4: no panel below its minimum; see stackHeights.
    const hs = stackHeights(total, list.map((p) => p.cfg.height || 1), list.map((p) => Math.min(panelMinPx(p.cfg), Math.floor(total / list.length))));
    for (const p of all) { p.w = w; if (!p.h) p.h = 140; }
    list.forEach((p, i) => { p.h = hs[i]; });
  }

  /** The top visible panel (legend, keyboard cursor and readout anchor); a tabbed-away panel never is. */
  _first() {
    const el = [...this.panelsEl.children].find((c) => !c.hidden);
    for (const p of this.panels.values()) if (p.el === el) return p;
    return this.panels.values().next().value;
  }

  /** §15.4 tab strip for the panels that share the bottom slot; rebuilt only when the set or the choice changes. */
  _renderTabs(fit) {
    const key = fit.tabs.join(',') + '|' + (fit.active || '');
    if (key === this._tabKey) return;
    this._tabKey = key;
    this.tabsEl.hidden = !fit.tabs.length;
    this.root.classList.toggle('has-tabs', fit.tabs.length > 0);
    this.tabsEl.replaceChildren(...fit.tabs.map((id) => {
      const cfg = this.panels.get(id).cfg, b = document.createElement('button');
      b.type = 'button'; b.className = 'plot-tab'; b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(id === fit.active)); b.dataset.tip = 'ctl.plot-tab'; b.dataset.testid = `plot-tab-${id}`;
      const rides = id === fit.tabs[0] ? [...this.panels.values()].filter((q) => q.cfg.attach ?? q.cfg.kind === 'coh') : [];   // strips shown with the lead tab
      b.textContent = [cfg.label || PANEL_TAB_LABEL[cfg.kind] || cfg.kind, ...rides.map((q) => (PANEL_TAB_LABEL[q.cfg.kind] || q.cfg.kind).toLowerCase())].join(' + ');
      b.addEventListener('click', () => { if (this.activeTab === id && fit.active === id) return; this.activeTab = id; this._resize(); });
      return b;
    }));
  }

  /** staggerBuild: queue a panel's first build; one per animation frame. */
  _queueBuild(p) {
    if (!this._buildQ) this._buildQ = [];
    if (!this._buildQ.includes(p)) this._buildQ.push(p);
    if (this._buildPending) return;
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
    this._buildPending = true;
    const step = () => {
      this._buildPending = false;
      let p2;
      while ((p2 = this._buildQ.shift()) && (p2.u || !this.panels.has(p2.cfg.id))) { /* built or removed meanwhile */ }
      if (p2) { this._rebuild(p2, { deferDraw: true }); }
      if (this._buildQ.length) { this._buildPending = true; raf(step); }
    };
    raf(() => raf(step));   // the first build waits one more frame, so the new DOM's own layout and paint get theirs (×4 trace)
  }

  _resize() {
    this._layout();
    for (const p of this.panels.values()) {
      if (p.el.hidden) continue;
      if (p.u && p.builtLast !== p.isLast) { this._rebuild(p); continue; }   // the x labels moved to another panel
      if (!p.u || p.initPending || (p.u.width === p.w && p.u.height === p.h)) continue;   // unchanged (or not drawn yet): no redraw
      p.u.setSize({ width: p.w, height: p.h }); this._setData(p);
    }
  }

  // ------------------------------------------------------------------------------------------------- uPlot

  _xAxes(p) {
    const t = this.theme, font = uFont(t.fsMicro, t.fontNum);
    const labels = p.isLast;
    const blank = (u, s) => s.map(() => '');
    const all = (u, s) => s;   // keep every split (uPlot's log filter would drop 20, 50, 200, …)
    if (this.opts.xKind === 'freq') {
      const inRange = (u, pred) => logTicks(u.scales.x.min, u.scales.x.max).filter(pred).map((x) => x.f);
      return [
        { scale: 'x', side: 2, size: 0, gap: 0, filter: all, ticks: { show: false }, values: blank, grid: { stroke: t.gridMinor, width: 1 }, splits: (u) => inRange(u, (x) => !x.major) },
        { scale: 'x', side: 2, size: 0, gap: 0, filter: all, ticks: { show: false }, values: blank, grid: { stroke: t.gridMajor, width: 1 }, splits: (u) => inRange(u, (x) => x.major) },
        { scale: 'x', side: 2, size: labels ? 20 : 4, gap: 2, font, stroke: t.axisText, grid: { show: false }, filter: all,
          ticks: { show: true, stroke: t.gridMajor, width: 1, size: 3 }, splits: (u) => freqLabelTicks(u.scales.x.min, u.scales.x.max, (u.bbox?.width || 0) / (globalThis.devicePixelRatio || 1) || 600),   // §15.4 thinning
          values: labels ? (u, s) => s.map(freqTick) : blank },
      ];
    }
    return [
      { scale: 'x', side: 2, size: labels ? 20 : 4, gap: 2, font, stroke: t.axisText, grid: { stroke: t.gridMinor, width: 1 },
        ticks: { show: true, stroke: t.gridMajor, width: 1, size: 3 }, splits: (u) => linTicks(u.scales.x.min, u.scales.x.max, 8),
        values: labels ? (u, s) => s.map((v) => num(v, Math.abs(s[1] - s[0]) < 1 ? 1 : 0)) : blank },
    ];
  }

  _yAxes(p) {
    const t = this.theme, font = uFont(t.fsMicro, t.fontNum), d = yDefaults(p.cfg.kind);
    const label = p.cfg.unit ?? d.unit;
    // Height-aware: never more labels than ~1 per 18 css px (L2: the 60 px coherence strip got 1.00/0.75/0.50 on top of each other).
    const major = (u) => {
      const lo = u.scales.y.min, hi = u.scales.y.max;
      const hCss = (u.bbox && u.bbox.height ? u.bbox.height / (globalThis.devicePixelRatio || 1) : 200);
      const maxN = Math.max(2, Math.floor(hCss / 18) + 1);
      if (!d.step) return linTicks(lo, hi, Math.min(5, maxN));
      return linTicks(lo, hi, 6, thinStep(lo, hi, d.step, maxN));
    };
    const axes = [];
    if (d.minor) {
      axes.push({ scale: 'y', side: 3, size: 0, gap: 0, ticks: { show: false }, values: (u, s) => s.map(() => ''), grid: { stroke: t.gridMinor, width: 1 },
        splits: (u) => linTicks(u.scales.y.min, u.scales.y.max, 10, d.minor) });
    }
    axes.push({ scale: 'y', side: 3, size: 46, gap: 4, font, stroke: t.axisText, label, labelSize: 14, labelFont: font, labelGap: 0,
      grid: { stroke: d.minor ? t.gridMajor : t.gridMinor, width: 1 }, ticks: { show: false }, splits: major,
      values: (u, s) => s.map((v) => (p.cfg.kind === 'ir' || p.cfg.kind === 'coh' ? num(v, 2) : num(v, 0))) });
    return axes;
  }

  _seriesCfg(p, s) {
    const st = styleFor(this.theme, s);
    const self = this;
    return {
      label: traceLabel(s),
      scale: 'y',
      width: st.width,
      dash: st.dash || undefined,
      spanGaps: p.cfg.kind === 'ir' || p.cfg.kind === 'etc',   // time traces have different x grids (union → nulls), never real gaps
      points: { show: false },
      show: !this.hidden.has(groupKey(s)),
      stroke: (u, si) => self._stroke(p, si, st),
    };
  }

  _stroke(p, si, st) {
    if (p.cfg.kind === 'ir') return 'rgba(0,0,0,0)';   // IR is drawn as a min/max envelope per pixel column (UX I2)
    const base = withAlpha(st.colour, st.alpha);
    const op = p.opacity && p.opacity[si - 1];
    const fadeKinds = p.cfg.kind === 'mag' || p.cfg.kind === 'phase';
    if (!this.opts.fade || !op || !fadeKinds || !p.u) return base;
    const u = p.u, bb = u.bbox, xs = u.data[0];
    if (!bb.width) return base;
    const g = u.ctx.createLinearGradient(bb.left, 0, bb.left + bb.width, 0);
    let last = -1, any = false;
    for (let i = 0; i < xs.length; i++) {
      const o = op[i];
      if (o === null || o === undefined || o === last) continue;
      const pos = (u.valToPos(xs[i], 'x', true) - bb.left) / bb.width;
      if (pos < 0 || pos > 1) continue;
      if (last >= 0) g.addColorStop(pos, withAlpha(st.colour, st.alpha * last));
      g.addColorStop(pos, withAlpha(st.colour, st.alpha * o));
      last = o; any = true;
    }
    return any ? g : base;
  }

  _rebuild(p, { deferDraw = false } = {}) {
    if (p.u) { p.u.destroy(); p.u = null; }
    p.initPending = false;
    p.el.replaceChildren();
    const self = this;
    const series = [{}, ...p.cfg.series.map((s) => this._seriesCfg(p, s))];
    const yd = yDefaults(p.cfg.kind);
    const opts = {
      width: p.w || 600, height: p.h || 200,
      legend: { show: false },
      focus: { alpha: 0.25 },
      padding: [6, 10, 0, 0],
      scales: {
        x: { time: false, distr: this.opts.xKind === 'freq' ? 3 : 1, auto: false, range: () => [...self.xRange] },
        y: { auto: false, range: (u) => self._yRange(p, yd, u) },
      },
      axes: [...this._xAxes(p), ...this._yAxes(p)],
      series,
      cursor: {
        sync: { key: this.opts.syncKey || this.id, setSeries: false },   // syncKey: several stacks share one cursor
        drag: { x: true, y: false, setScale: false },
        points: { size: 6, width: 1.5, fill: (u, si) => this.theme.bgPlot, stroke: (u, si) => u.series[si]._stroke || this.theme.text },
        focus: { prox: -1 },
        bind: { dblclick: () => () => null },
      },
      hooks: {
        setSelect: [(u) => self._onSelect(u)],
        setCursor: [(u) => self._onCursor(p, u)],
        draw: [(u) => self._drawOverlays(p, u)],
      },
    };
    p.builtLast = p.isLast;
    p.seriesIds = p.cfg.series.map((s) => s.id);
    p.data = this._buildData(p);
    if (deferDraw) {
      const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
      p.initPending = true;
      p.u = new uPlot(opts, p.data, (u, init) => {
        p.el.appendChild(u.root);
        // replays series, visibility and data (AD). After the frame, as a task of its own (setTimeout 0): a due main-thread
        // heartbeat runs between the previous task (layout) and this draw (worker-live ×4 on b0ba3d7: 47 + 55 ms back to back)
        raf(() => setTimeout(() => finishDeferredInit(p, u, init, (q) => this._syncSeries(q)), 0));
      });
    } else p.u = new uPlot(opts, p.data, p.el);
    p.u.over.addEventListener('wheel', (e) => this._wheel(p, e), { passive: false });
    p.u.over.addEventListener('dblclick', () => this._reset());
    p.u.over.addEventListener('mouseleave', () => { this.readoutEl.hidden = true; });
  }

  _syncSeries(p) {
    if (p.initPending) return;   // its init frame applies the current series and data
    const ids = p.cfg.series.map((s) => s.id);
    const same = ids.length === p.seriesIds.length && ids.every((id, i) => id === p.seriesIds[i]);
    if (!same) {
      for (let i = p.u.series.length - 1; i >= 1; i--) p.u.delSeries(i);
      p.cfg.series.forEach((s, i) => p.u.addSeries(this._seriesCfg(p, s), i + 1));
      p.seriesIds = ids;
    } else {
      p.cfg.series.forEach((s, i) => p.u.setSeries(i + 1, { show: !this.hidden.has(groupKey(s)) }, false));
    }
    this._setData(p);
  }

  _buildData(p) {
    const cols = Math.max(50, Math.floor((p.w || 600) - 56));
    const [x0, x1] = this.xRange;
    const log = this.opts.xKind === 'freq';
    const pad = log ? [x0 / 1.05, x1 * 1.05] : [x0 - (x1 - x0) * 0.02, x1 + (x1 - x0) * 0.02];
    const reduced = p.cfg.series.map((s) => {
      let y = s.y;
      if (p.cfg.kind === 'gd' && s.snr) y = Array.from(s.y, (v, i) => (s.snr[i] < 15 ? NaN : v));   // ux-spec §4.2: hide < 15 dB
      if (p.cfg.kind === 'phase') y = breakWraps(y);   // §4.2 / UX L3: no vertical lines at the ±180° wraps
      return reduceMinMax(s.x, y, { xmin: pad[0], xmax: pad[1], columns: cols, log });
    });
    const data = reduced.length ? align(reduced) : [[]];
    if (p.cfg.kind === 'ir') p.envelopes = p.cfg.series.map((s) => envelope(s.x, s.y, this.xRange, cols));
    // opacity per aligned point, from the series' own SNR at the nearest original x
    // and greyed below the series' valid band (validFromHz, E-03b stimulus high-pass; architecture §11.2)
    p.opacity = p.cfg.series.map((s, si) => {
      const vf = log && Number.isFinite(s.validFromHz) ? s.validFromHz : null;
      if (!s.snr && !s.coherence && vf === null) return null;
      const xs = data[0], col = data[si + 1];
      return xs.map((x, i) => (col[i] === null ? null
        : Math.min(s.snr ? snrOpacity(s.snr[nearestIndex(s.x, x, log)]) : 1,
          s.coherence ? coherenceOpacity(s.coherence[nearestIndex(s.x, x, log)]) : 1,
          vf !== null && x < vf ? INVALID_BAND_ALPHA : 1)));
    });
    return data;
  }

  _setData(p) {
    if (!p.u || p.initPending) return;
    p.data = this._buildData(p);
    p.u.setData(p.data, false);
    p.u.setScale('x', { min: this.xRange[0], max: this.xRange[1] });
  }

  _yRange(p, yd, u) {
    if (p.yOverride) return [...p.yOverride];
    if (p.cfg.yRange) return [...p.cfg.yRange];
    if (yd.auto === 'mag' || yd.auto === 'fit') {
      const vals = [];
      const d = p.data || u.data;
      for (let si = 1; si < d.length; si++) if (!u.series[si] || u.series[si].show !== false) for (const v of d[si]) if (v !== null) vals.push(v);
      return fitMagnitude(vals, p.cfg.window || AXES.mag.window, AXES.mag.round);
    }
    if (yd.auto === 'gd') {
      let lo = Infinity, hi = -Infinity;
      const d = p.data || u.data;
      for (let si = 1; si < d.length; si++) for (const v of d[si]) if (v !== null && Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      if (!Number.isFinite(lo)) return [...yd.range];
      lo = Math.max(-20, Math.floor(lo / 5) * 5 - 5); hi = Math.min(120, Math.ceil(hi / 5) * 5 + 5);
      return hi > lo ? [lo, hi] : [...yd.range];
    }
    return [...yd.range];
  }

  // ------------------------------------------------------------------------------------------------- interaction

  _onSelect(u) {
    const sel = u.select;
    if (sel.width > 4) {
      const a = u.posToVal(sel.left, 'x'), b = u.posToVal(sel.left + sel.width, 'x');
      this.setXRange([Math.min(a, b), Math.max(a, b)]);
    }
    u.setSelect({ left: 0, top: 0, width: 0, height: 0 }, false);
  }

  _wheel(p, e) {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.25 : 0.8;
    const rect = p.u.over.getBoundingClientRect();
    if (e.shiftKey) {
      const yv = p.u.posToVal(e.clientY - rect.top, 'y');
      const cur = [p.u.scales.y.min, p.u.scales.y.max];
      p.yOverride = zoomRange(cur, yv, factor, { log: false });
      p.u.setScale('y', { min: p.yOverride[0], max: p.yOverride[1] });
      return;
    }
    const xv = p.u.posToVal(e.clientX - rect.left, 'x');
    this.setXRange(zoomRange(this.xRange, xv, factor, { log: this.opts.xKind === 'freq', limits: this.opts.xLimits || (this.opts.xKind === 'freq' ? FREQ_LIMITS : null) }));
  }

  _reset() {
    for (const p of this.panels.values()) p.yOverride = null;
    this.setXRange(this.opts.resetRange || this.opts.xRange);
  }

  /** Fit Y of every panel to its data (key F). */
  fitY() { for (const p of this.panels.values()) { p.yOverride = null; if (p.u && !p.initPending) p.u.redraw(true); } }

  _key(e) {
    if (e.target !== this.root) return;
    const first = this._first();
    if (!first || !first.u) return;
    const log = this.opts.xKind === 'freq';
    const [a, b] = this.xRange;
    if (this.kbX === null) this.kbX = log ? Math.sqrt(a * b) : (a + b) / 2;
    let x = this.kbX;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      if (log) x *= 2 ** (dir * (e.shiftKey ? KEY_STEP_OCT_SHIFT : KEY_STEP_OCT));
      else x += dir * (b - a) / (e.shiftKey ? 16 : 96);
    } else if (e.key === 'Home') x = a;
    else if (e.key === 'End') x = b;
    else return;
    e.preventDefault();
    this.kbX = Math.min(b, Math.max(a, x));
    const left = first.u.valToPos(this.kbX, 'x');
    first.u.setCursor({ left, top: first.u.bbox.height / devicePixelRatio / 2 });
  }

  _onCursor(p, u) {
    const left = u.cursor.left;
    if (left === undefined || left < 0 || u.cursor.idx === null || u.cursor.idx === undefined) {
      if (p === this._first()) this.readoutEl.hidden = true;
      return;
    }
    // only the panel under the pointer (or the first one for keyboard) renders the shared readout
    const xVal = u.posToVal(left, 'x');
    if (!(u.over.matches(':hover') || p === this._first())) return;
    this._renderReadout(xVal, p, left, u.cursor.top);
  }

  // ------------------------------------------------------------------------------------------------- readout

  /** Rows: one per visible trace (individual positions collapse to min…max per channel when > 3). */
  readoutRows(xVal) {
    const log = this.opts.xKind === 'freq';
    const rows = new Map();
    const panels = [...this.panels.values()];
    panels.forEach((p, pi) => {
      for (const s of p.cfg.series) {
        if (this.hidden.has(groupKey(s))) continue;
        const i = nearestIndex(s.x, xVal, log);
        if (i < 0) continue;
        const v = s.y[i];
        const isPos = s.role === 'position' || s.role === 'mlp';
        const key = isPos ? `${s.channelRole}:positions` : groupKey(s);
        let r = rows.get(key);
        if (!r) { r = { key, label: isPos ? channelName(s.channelRole) : traceLabel(s), s, cols: {}, positions: [] }; rows.set(key, r); }
        if (isPos) r.positions.push({ id: s.positionId, v, kind: p.cfg.kind });
        else r.cols[p.cfg.kind] = r.cols[p.cfg.kind] ?? v;
        if (s.snr && pi === 0 && !isPos) r.snr = s.snr[i];
      }
    });
    return [...rows.values()];
  }

  _renderReadout(xVal, p, left, top) {
    const rows = this.readoutRows(xVal);
    if (!rows.length) { this.readoutEl.hidden = true; return; }
    const head = this.opts.xKind === 'freq' ? fmtFreq(xVal) : fmtMs(xVal);
    const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
    let h = `<div class="ro-head"><span>${esc(head)}</span>${this.opts.readoutNote ? `<span class="dim">${esc(this.opts.readoutNote)}</span>` : ''}</div>`;
    const kinds = [...new Set([...this.panels.values()].map((q) => q.cfg.kind))];   // two mag panels (Design) → one column
    const hasSnrCol = kinds.includes('snr') || rows.some((r) => r.snr !== undefined);
    const below = rows.filter((r) => Number.isFinite(r.s.validFromHz) && xVal < r.s.validFromHz).map((r) => r.label);
    if (below.length) h += `<div class="ro-row low"><span class="ro-l dim">below valid band: ${esc(below.join(', '))}</span></div>`;
    if (hasSnrCol) h += `<div class="ro-row ro-cols"><span class="ro-sw" style="background:transparent"></span><span class="ro-l"></span><span class="ro-v">value</span><span class="ro-v">SNR dB</span></div>`;
    for (const r of rows) {
      const st = styleFor(this.theme, r.s);
      const invalid = Number.isFinite(r.s.validFromHz) && xVal < r.s.validFromHz;   // below the valid band (E-03b)
      const lowSnr = invalid || (r.snr !== undefined && r.snr < 10) || (r.cols.snr !== undefined && r.cols.snr < 10);
      const sw = `<span class="ro-sw" style="${swatchCss(st)}"></span>`;
      let vals;
      if (r.positions.length) {
        const byKind = {};
        for (const q of r.positions) (byKind[q.kind] ||= []).push(q);
        vals = kinds.filter((k) => byKind[k]).map((k) => {
          const list = byKind[k].filter((q) => q.v !== null && !Number.isNaN(q.v));
          if (!list.length) return '—';
          if (list.length <= 3) return list.map((q) => `${esc(q.id)} ${esc(fmtY(k, q.v))}`).join('  ');
          const vs = list.map((q) => q.v), lo = Math.min(...vs), hi = Math.max(...vs);
          return `${esc(list[0].id)}…${esc(list.at(-1).id)} ${esc(fmtY(k, lo))} … ${esc(fmtY(k, hi))}`;
        });
      } else {
        const KL = { snr: 'SNR', phase: '', gd: 'GD' };
        vals = kinds.filter((k) => k in r.cols).map((k, j) => (j > 0 && KL[k] && k !== 'snr' ? `<span class="dim">${KL[k]}</span> ` : '') + esc(fmtY(k, r.cols[k])));
        if (r.snr !== undefined && !kinds.includes('snr')) vals.push(esc(num(r.snr, 0)));
      }
      h += `<div class="ro-row${lowSnr ? ' low' : ''}">${sw}<span class="ro-l">${esc(r.label)}</span>${vals.map((v) => `<span class="ro-v">${v}</span>`).join('')}</div>`;
    }
    this.readoutEl.innerHTML = h;
    // read-only, full precision, for tests (A21 0.01 dB checks); never an input path
    this.readoutEl.dataset.readoutPrecise = JSON.stringify({ x: xVal, rows: rows.map((r) => ({ label: r.label, cols: r.cols, snr: r.snr ?? null, positions: r.positions.map((q) => ({ id: q.id, kind: q.kind, v: q.v })) })) });
    this.readoutEl.hidden = false;
    // follow the pointer, flip near the right/bottom edge
    const rootRect = this.root.getBoundingClientRect(), overRect = p.u.over.getBoundingClientRect();
    const px = overRect.left - rootRect.left + left, py = overRect.top - rootRect.top + (top || 0);
    const bw = this.readoutEl.offsetWidth, bh = this.readoutEl.offsetHeight;
    const lx = px + 16 + bw > rootRect.width ? px - 16 - bw : px + 16;
    const ly = Math.min(Math.max(4, py - bh / 2), rootRect.height - bh - 4);
    this.readoutEl.style.transform = `translate(${Math.round(lx)}px, ${Math.round(ly)}px)`;
    if (this.opts.onCursor) this.opts.onCursor({ x: xVal, rows });
    const now = performance.now();
    if (now - this._lastAnnounce > 500) {
      this._lastAnnounce = now;
      this.liveEl.textContent = `${head}: ${rows.map((r) => `${r.label} ${Object.entries(r.cols).map(([k, v]) => fmtY(k, v)).join(', ')}`).join('; ')}`;
    }
  }

  // ------------------------------------------------------------------------------------------------- legend

  _renderLegend() {
    const groups = new Map();
    for (const p of this.panels.values()) for (const s of p.cfg.series) {
      const k = groupKey(s);
      if (s.legendHidden) continue;   // drawn and toggled with its group, but never its own chip
      if (!groups.has(k)) groups.set(k, { k, s, label: s.role === 'position' || s.role === 'mlp' ? `${channelName(s.channelRole)} positions` : traceLabel(s) });
    }
    // only when a chip would change (set, label, colour, pressed): a rebuild per feed event churned the DOM (see setPanels)
    const legendKey = [...groups.values()].map((g) => `${g.k}\u0001${g.label}\u0001${swatchCss(styleFor(this.theme, g.s))}\u0001${!this.hidden.has(g.k)}`).join('\u0000');
    if (legendKey === this._legendKey) return;
    this._legendKey = legendKey;
    this.legendEl.replaceChildren();
    for (const g of groups.values()) {
      const st = styleFor(this.theme, g.s);
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'plot-chip'; b.dataset.tip = 'ctl.legend-chip';
      b.setAttribute('aria-pressed', String(!this.hidden.has(g.k)));
      b.innerHTML = `<span class="ro-sw" style="${swatchCss(st)}"></span>`;
      b.append(document.createTextNode(g.label));
      b.addEventListener('click', (e) => this._toggle(g.k, e.altKey, groups));
      b.addEventListener('mouseenter', () => this._focus(g.k));
      b.addEventListener('mouseleave', () => this._focus(null));
      b.addEventListener('focus', () => this._focus(g.k));
      b.addEventListener('blur', () => this._focus(null));
      this.legendEl.appendChild(b);
    }
  }

  _toggle(k, solo, groups) {
    if (solo) { this.hidden = new Set([...groups.keys()].filter((x) => x !== k)); }
    else if (this.hidden.has(k)) this.hidden.delete(k); else this.hidden.add(k);
    for (const p of this.panels.values()) if (p.u && !p.initPending) p.cfg.series.forEach((s, i) => p.u.setSeries(i + 1, { show: !this.hidden.has(groupKey(s)) }, false));
    for (const p of this.panels.values()) if (p.u && !p.initPending) p.u.redraw(true);
    this._renderLegend();
  }

  /** Highlight one legend group, dim the rest to 25 % (ux-spec §2.3). */
  _focus(k) {
    this.focusKey = k;
    this.focusRole = null;
    for (const p of this.panels.values()) for (const s2 of p.cfg.series) if (k !== null && groupKey(s2) === k) this.focusRole = s2.channelRole;
    for (const p of this.panels.values()) {
      if (!p.u || p.initPending) continue;
      if (k === null) { p.u.setSeries(null, { focus: false }, false); continue; }
      p.cfg.series.forEach((s, i) => { if (groupKey(s) === k) p.u.setSeries(i + 1, { focus: true }, false); });
    }
    if ([...this.panels.values()].some((p) => (p.cfg.overlays || []).some((o) => o.type === 'xstrip'))) this._redrawAll();
  }

  setHidden(keys) { this.hidden = new Set(keys); for (const p of this.panels.values()) if (p.u) this._syncSeries(p); this._renderLegend(); }

  _redrawAll() { for (const p of this.panels.values()) if (p.u && !p.initPending) p.u.redraw(false); }

  // ------------------------------------------------------------------------------------------------- overlays

  _drawOverlays(p, u) {
    const ctx = u.ctx, bb = u.bbox, t = this.theme, dpr = devicePixelRatio || 1;
    const X = (v) => u.valToPos(v, 'x', true), Y = (v) => u.valToPos(v, 'y', true);
    ctx.save();
    ctx.beginPath(); ctx.rect(bb.left, bb.top, bb.width, bb.height); ctx.clip();
    const font = `${parseFloat(t.fsMicro) * dpr}px ${t.fontNum}`;
    ctx.textAlign = 'left';   // uPlot leaves its last axis alignment on the context
    if (p.cfg.kind === 'snr') {
      const y10 = Y(AXES.snr.unreliableBelow), y0 = bb.top + bb.height;
      ctx.fillStyle = t.warnBg; ctx.fillRect(bb.left, y10, bb.width, y0 - y10);
      ctx.fillStyle = t.warn; ctx.font = font; ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
      if (y0 - y10 > 12 * dpr) ctx.fillText('unreliable (< 10 dB)', bb.left + bb.width - 28 * dpr, (y10 + y0) / 2);
      ctx.textAlign = 'left';
    }
    if (p.cfg.kind === 'correction') {
      const y0 = Y(0);
      ctx.fillStyle = t.errorBg; ctx.fillRect(bb.left, bb.top, bb.width, y0 - bb.top);
      ctx.strokeStyle = t.textDim; ctx.lineWidth = dpr; ctx.beginPath(); ctx.moveTo(bb.left, y0); ctx.lineTo(bb.left + bb.width, y0); ctx.stroke();
    }
    if (p.cfg.kind === 'ir' && p.envelopes) {
      p.cfg.series.forEach((s, si) => {
        if (u.series[si + 1]?.show === false || !p.envelopes[si]) return;
        const st = styleFor(t, s), e = p.envelopes[si];
        ctx.fillStyle = withAlpha(st.colour, 0.9);
        for (let i = 0; i < e.x.length; i++) {
          if (!Number.isFinite(e.lo[i])) continue;
          const x0 = X(e.x0[i]), x1 = X(e.x1[i]), y0 = Y(e.hi[i]), y1 = Y(e.lo[i]);
          ctx.fillRect(x0, y0, Math.max(dpr, x1 - x0), Math.max(dpr, y1 - y0));
        }
      });
    }
    for (const o of p.cfg.overlays || []) {
      if (o.type === 'xband') {
        const a = Math.max(bb.left, X(o.x0)), b = Math.min(bb.left + bb.width, X(o.x1));   // clamp to the plot area
        if (!(b > a)) continue;
        const fill = o.channelRole ? withAlpha(channelColour(t, o.channelRole), o.alpha ?? 0.08) : o.fill;
        if (fill) { ctx.fillStyle = fill; ctx.fillRect(a, bb.top, b - a, bb.height); }
        if (o.hatch) {
          ctx.strokeStyle = o.hatch; ctx.lineWidth = dpr;
          ctx.save(); ctx.beginPath(); ctx.rect(a, bb.top, Math.max(0, b - a), bb.height); ctx.clip();   // hatch stays inside its band
          for (let x = a - bb.height; x < b; x += 8 * dpr) { ctx.beginPath(); ctx.moveTo(x, bb.top + bb.height); ctx.lineTo(x + bb.height, bb.top); ctx.stroke(); }
          ctx.restore();
        }
        if (o.label) {   // BUG-021: inside the band, never clipped: right-aligned when the band ends at the plot edge
          ctx.fillStyle = o.labelColour || t.textDim; ctx.font = font; ctx.textBaseline = 'top';
          const tw = ctx.measureText(o.label).width, atEdge = b >= bb.left + bb.width - dpr;
          const first = this._first() === p, lg = first && this.legendEl ? this.legendEl.offsetHeight + 6 : 0;
          const x = atEdge || a + 4 * dpr + tw > b ? Math.max(bb.left + 2 * dpr, b - 4 * dpr - tw) : a + 4 * dpr;
          ctx.fillText(o.label, x, bb.top + (4 + lg) * dpr);
          ctx.textAlign = 'left';
        }
      } else if (o.type === 'xstrip') {
        // UX S1: an 8 px strip per channel along the bottom; the full-height band only for the focused channel
        const a = Math.max(bb.left, X(o.x0)), b = Math.min(bb.left + bb.width, X(o.x1));
        if (!(b > a)) continue;
        const colr = channelColour(t, o.channelRole), h = 8 * dpr, y = bb.top + bb.height - (o.row + 1) * (h + 2 * dpr);
        if (this.focusRole && this.focusRole === o.channelRole && !o.hatch) { ctx.fillStyle = withAlpha(colr, 0.08); ctx.fillRect(a, bb.top, b - a, bb.height); }
        ctx.save(); ctx.beginPath(); ctx.rect(a, y, b - a, h); ctx.clip();
        if (o.hatch) {
          ctx.strokeStyle = withAlpha(colr, 0.55); ctx.lineWidth = dpr;
          for (let x = a - h; x < b; x += 4 * dpr) { ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x + h, y); ctx.stroke(); }
        } else { ctx.fillStyle = withAlpha(colr, 0.55); ctx.fillRect(a, y, b - a, h); }
        ctx.restore();
      } else if (o.type === 'hline') {
        ctx.strokeStyle = o.stroke || t.textDim; ctx.lineWidth = (o.width || 1) * dpr; ctx.setLineDash((o.dash || []).map((d) => d * dpr));
        ctx.beginPath(); ctx.moveTo(bb.left, Y(o.y)); ctx.lineTo(bb.left + bb.width, Y(o.y)); ctx.stroke(); ctx.setLineDash([]);
        if (o.label) {
          ctx.fillStyle = o.stroke || t.textDim; ctx.font = font;
          if (o.align === 'right') { ctx.textAlign = 'right'; ctx.textBaseline = 'top'; ctx.fillText(o.label, bb.left + bb.width - 6 * dpr, Y(o.y) + 3 * dpr); ctx.textAlign = 'left'; }
          else { ctx.textBaseline = 'bottom'; ctx.fillText(o.label, bb.left + 6 * dpr, Y(o.y) - 2 * dpr); }
        }
      } else if (o.type === 'vline') {
        const vc = o.channelRole ? (channelColour(t, o.channelRole)) : (o.stroke || t.textDim);
        ctx.strokeStyle = vc; ctx.lineWidth = (o.width || 1) * dpr; ctx.setLineDash((o.dash || []).map((d) => d * dpr));
        ctx.beginPath(); ctx.moveTo(X(o.x), bb.top); ctx.lineTo(X(o.x), bb.top + bb.height); ctx.stroke(); ctx.setLineDash([]);
        if (o.label) {   // UX S2: below the HTML legend of the first panel, never under a chip
          const first = this._first() === p;
          const lg = first && this.legendEl ? this.legendEl.offsetHeight + 6 : 0;
          ctx.fillStyle = vc; ctx.font = font; ctx.textBaseline = 'top'; ctx.fillText(o.label, X(o.x) + 4 * dpr, bb.top + (4 + lg) * dpr);
        }
      } else if (o.type === 'yband') {
        ctx.fillStyle = o.channelRole ? withAlpha(channelColour(t, o.channelRole), o.alpha ?? 0.14) : (o.fill || t.bandFill);
        // one closed path per finite run (NaN breaks the band)
        let i = 0; const n = o.x.length;
        while (i < n) {
          while (i < n && !(Number.isFinite(o.lo[i]) && Number.isFinite(o.hi[i]))) i++;
          const a = i;
          while (i < n && Number.isFinite(o.lo[i]) && Number.isFinite(o.hi[i])) i++;
          if (i - a < 2) continue;
          ctx.beginPath(); ctx.moveTo(X(o.x[a]), Y(o.hi[a]));
          for (let k = a + 1; k < i; k++) ctx.lineTo(X(o.x[k]), Y(o.hi[k]));
          for (let k = i - 1; k >= a; k--) ctx.lineTo(X(o.x[k]), Y(o.lo[k]));
          ctx.closePath(); ctx.fill();
        }
      }
    }
    // direct labels at the right end of the average/prediction traces (ux-spec §2.3 colour redundancy), ≤ 6 traces
    const labelled = p.cfg.series.map((s2, i) => ({ s2, i })).filter(({ s2, i }) => ['average', 'weighted', 'prediction'].includes(s2.role) && u.series[i + 1]?.show !== false);
    if (labelled.length && labelled.length <= 6) {
      const xs = u.data[0], fs = parseFloat(t.fsSmall);
      ctx.font = `${fs * dpr}px ${t.fontNum}`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      const items = [];
      for (const { s2, i } of labelled) {
        const col = u.data[i + 1];
        let j = xs.length - 1;
        while (j >= 0 && (col[j] === null || !Number.isFinite(col[j]) || xs[j] > u.scales.x.max)) j--;
        if (j < 0) continue;
        const y = Y(col[j]);
        if (y < bb.top || y > bb.top + bb.height) continue;
        items.push({ s2, y, want: y - 8 * dpr });   // label sits just above its trace end
      }
      // M5 (UX): ≥ 12 px apart, kept inside the plot, leader line when a label had to move
      const gap = Math.max(12, fs + 2) * dpr, half = (fs / 2 + 1) * dpr;
      const placed = spreadLabels(items.map((it) => it.want), gap, bb.top + half, bb.top + bb.height - half);
      const xText = bb.left + bb.width - 16 * dpr, xEnd = bb.left + bb.width - 2 * dpr;
      items.forEach((it, k) => {
        const col = styleFor(t, it.s2).colour, ly = placed[k];
        if (Math.abs(ly - it.want) > 2 * dpr) {
          ctx.strokeStyle = withAlpha(col, 0.7); ctx.lineWidth = dpr; ctx.setLineDash([]);
          ctx.beginPath(); ctx.moveTo(xText + 2 * dpr, ly); ctx.lineTo(xEnd, it.y); ctx.stroke();
        }
        ctx.fillStyle = col;
        ctx.fillText(traceLabel(it.s2), xText, ly);
      });
      ctx.textAlign = 'left';
    }
    // unit once at the right end of the frequency axis (ux-spec §4.1)
    if (p.isLast) {
      ctx.restore(); ctx.save();
      ctx.fillStyle = t.axisText; ctx.font = font; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
      ctx.fillText(this.opts.xKind === 'freq' ? 'Hz' : 'ms', bb.left + bb.width - 4 * dpr, bb.top + bb.height - 3 * dpr);
    }
    ctx.restore();
  }
}
