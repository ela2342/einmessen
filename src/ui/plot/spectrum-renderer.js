// Live spectrum display for the monitor dock: a colourful, fast "mountain range" (owner request 2026-12-24). Adapted from
// the owner's own mugge renderer (mugge src/web-ui/static/js/spectrum-renderer.js, F-101/F-133/F-143/F-148): the colour
// LUT, the per-column fill with an outline, peak hold with hold + decay and a 3-pass smooth, and the 12 dB snapped
// auto-range with fast attack / slow release. Differences from mugge:
// - input is the engine's fractional-octave live RTA ({ fHz, dbfs }, ≤ 20 Hz, already calibrated if a cal is set), not
//   raw FFT bins: each pixel column interpolates linearly in log f between band centres (no bins to max over);
// - it draws at display rate (requestAnimationFrame) and glides each column toward the latest data (attack 40 ms,
//   release 180 ms), so 20 updates/s look continuous;
// - no allocations per frame; every text drawn on the canvas comes from `labels` (the UX owns them).
// Display only: nothing here reads or writes audio state.

export const COLOR_STOPS = Object.freeze([
  { pos: 0.00, r: 20, g: 22, b: 55, a: 0.80 },
  { pos: 0.15, r: 70, g: 35, b: 115, a: 0.80 },
  { pos: 0.30, r: 140, g: 50, b: 160, a: 0.80 },
  { pos: 0.50, r: 220, g: 80, b: 40, a: 0.80 },
  { pos: 0.65, r: 226, g: 166, b: 57, a: 0.80 },
  { pos: 0.80, r: 230, g: 210, b: 60, a: 0.80 },
  { pos: 0.92, r: 255, g: 240, b: 180, a: 0.90 },
  { pos: 1.00, r: 255, g: 255, b: 255, a: 0.95 },
]);

export const FREQ_GRID = Object.freeze({
  major: [100, 1000, 10000],
  medium: [50, 200, 500, 2000, 5000, 20000],
  minor: [30, 40, 60, 80, 150, 300, 400, 600, 800, 1500, 3000, 4000, 6000, 8000, 15000],
});
export const FREQ_LABELS = Object.freeze([[30, '30'], [50, '50'], [100, '100'], [200, '200'], [500, '500'], [1000, '1k'], [2000, '2k'], [5000, '5k'], [10000, '10k'], [20000, '20k']]);

export const AUTO = Object.freeze({ attackMs: 200, releaseMs: 5000, marginDb: 6, floorDb: -120, minRangeDb: 36, snapDb: 12 });
export const PEAK = Object.freeze({ holdMs: 2000, decayDbPerS: 20 });
export const GLIDE = Object.freeze({ attackMs: 40, releaseMs: 180 });

/** 256 css colours from the stops (mugge buildColorLUT). */
export function buildColorLut(stops = COLOR_STOPS) {
  const lut = new Array(256);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let lo = 0;
    for (let s = 1; s < stops.length; s++) if (stops[s].pos >= t) { lo = s - 1; break; }
    let hi = lo + 1;
    if (hi >= stops.length) { hi = stops.length - 1; lo = hi - 1; }
    const range = stops[hi].pos - stops[lo].pos, f = range > 0 ? (t - stops[lo].pos) / range : 0;
    const c = (k) => Math.round(stops[lo][k] + f * (stops[hi][k] - stops[lo][k]));
    lut[i] = `rgba(${c('r')},${c('g')},${c('b')},${(stops[lo].a + f * (stops[hi].a - stops[lo].a)).toFixed(2)})`;
  }
  return lut;
}

/** log10 f of each pixel column's centre, fLo … fHi. */
export function pixelLogF(width, fLo, fHi, out = new Float64Array(width)) {
  const a = Math.log10(fLo), b = Math.log10(fHi);
  for (let x = 0; x < width; x++) out[x] = width > 1 ? a + (x / (width - 1)) * (b - a) : a;
  return out;
}

/**
 * Band data (fHz ascending, db) → one value per pixel: linear in log f between neighbouring finite bands; NaN outside
 * the data or where a neighbour isn't finite (no made-up values).
 */
export function resampleLogF(fHz, db, pixLog, out = new Float64Array(pixLog.length)) {
  const n = fHz ? fHz.length : 0;
  let j = 0;
  for (let x = 0; x < pixLog.length; x++) {
    const lf = pixLog[x];
    if (n < 2 || !db) { out[x] = NaN; continue; }
    while (j < n - 2 && Math.log10(fHz[j + 1]) < lf) j++;
    const l0 = Math.log10(fHz[j]), l1 = Math.log10(fHz[j + 1]);
    if (lf < l0 - 1e-9 || lf > l1 + 1e-9) { out[x] = NaN; continue; }
    const v0 = db[j], v1 = db[j + 1];
    if (!Number.isFinite(v0) || !Number.isFinite(v1)) { out[x] = NaN; continue; }
    const t = l1 > l0 ? (lf - l0) / (l1 - l0) : 0;
    out[x] = v0 + t * (v1 - v0);
  }
  return out;
}

/** mugge F-133 auto-range: track peak + margin and floor, snap to 12 dB, glide between grid lines. */
export function createAutoRange({ dbMin = -96, dbMax = 0 } = {}) {
  let aMin = dbMin, aMax = dbMax, sMin = dbMin, sMax = dbMax, first = true;
  return {
    update(values, dtS) {
      if (!(dtS > 0) || dtS > 1) dtS = 0.016;
      let peak = -Infinity, floor = Infinity;
      for (let i = 0; i < values.length; i++) { const v = values[i]; if (Number.isFinite(v)) { if (v > peak) peak = v; if (v < floor) floor = v; } }
      if (peak === -Infinity) return;
      const tMax = Math.min(0, peak + AUTO.marginDb);
      let tMin = Math.max(AUTO.floorDb, floor - AUTO.snapDb);
      if (tMax - tMin < AUTO.minRangeDb) tMin = Math.max(AUTO.floorDb, tMax - AUTO.minRangeDb);
      if (first) {   // the first signal sets the range at once (mugge starts at its fixed range and takes ~20 s to zoom in)
        first = false; aMin = tMin; aMax = tMax;
        sMin = Math.floor(aMin / AUTO.snapDb) * AUTO.snapDb; sMax = Math.ceil(aMax / AUTO.snapDb) * AUTO.snapDb;
        return;
      }
      const att = 1 - Math.exp(-dtS / (AUTO.attackMs / 1000)), rel = 1 - Math.exp(-dtS / (AUTO.releaseMs / 1000));
      aMax += (tMax - aMax) * (tMax > aMax ? att : rel);
      aMin += (tMin - aMin) * (tMin < aMin ? att : rel);
      if (aMax - aMin < AUTO.minRangeDb) aMin = aMax - AUTO.minRangeDb;
      const snMin = Math.floor(aMin / AUTO.snapDb) * AUTO.snapDb, snMax = Math.ceil(aMax / AUTO.snapDb) * AUTO.snapDb;
      sMax += (snMax - sMax) * (snMax > sMax ? att : rel);
      sMin += (snMin - sMin) * (snMin < sMin ? att : rel);
    },
    range() {
      const hi = Math.min(Math.round(sMax), 0);
      let lo = Math.max(Math.round(sMin), AUTO.floorDb);
      if (hi - lo < 12) lo = hi - 12;
      return [lo, hi];
    },
    reset() { aMin = sMin = dbMin; aMax = sMax = dbMax; first = true; },
  };
}

/** mugge peak hold: capture, hold 2 s, then fall 20 dB/s; the drawn line is a 3-pass 0.25/0.5/0.25 smooth (F-148). */
export function createPeakHold(width) {
  const env = new Float64Array(width).fill(-Infinity), at = new Float64Array(width), res = new Float64Array(width), tmp = new Float64Array(width);
  return {
    update(values, nowMs) {
      for (let x = 0; x < width; x++) {
        const v = values[x];
        if (!Number.isFinite(v)) continue;
        const age = nowMs - at[x];
        const held = age > PEAK.holdMs ? env[x] - PEAK.decayDbPerS * (age - PEAK.holdMs) / 1000 : env[x];
        if (v > held) { env[x] = v; at[x] = nowMs; }
      }
    },
    /** the decayed, smoothed peak line (NaN where nothing was held). */
    line(nowMs) {
      for (let x = 0; x < width; x++) {
        const age = nowMs - at[x];
        res[x] = env[x] === -Infinity ? NaN : age > PEAK.holdMs ? env[x] - PEAK.decayDbPerS * (age - PEAK.holdMs) / 1000 : env[x];
      }
      let a = res, b = tmp;
      for (let p = 0; p < 3; p++) {
        for (let x = 0; x < width; x++) {
          const c = a[x], l = x > 0 ? a[x - 1] : c, r = x < width - 1 ? a[x + 1] : c;
          b[x] = Number.isFinite(c) ? (Number.isFinite(l) && Number.isFinite(r) ? c * 0.5 + l * 0.25 + r * 0.25 : c) : NaN;
        }
        const s = a; a = b; b = s;
      }
      return a;
    },
    reset() { env.fill(-Infinity); at.fill(0); },
  };
}

const MINUS = '−';
const dbText = (v) => `${v < 0 ? MINUS : ''}${Math.abs(Math.round(v))}`;

/**
 * opts: { canvas, fLo = 20, fHi = 20000, labels: { noSignal, unit }, raf, caf, now, dpr, colors: { bg, grid, label } }
 * API: setData(rta | null) · start() · stop() · resetPeaks() · invalidate() · stats() · destroy()
 */
export function createSpectrumRenderer(opts = {}) {
  const { canvas, fLo = 20, fHi = 20000, labels = {}, colors = {} } = opts;
  const raf = opts.raf || ((cb) => requestAnimationFrame(cb));
  const caf = opts.caf || ((id) => cancelAnimationFrame(id));
  const now = opts.now || (() => performance.now());
  const dprOf = () => opts.dpr || (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  const bg = colors.bg || '#0e0d18', grid = colors.grid || 'rgba(200,205,214,0.22)', labelColor = colors.label || '#6a7280';
  const lut = buildColorLut();
  const logLo = Math.log10(fLo), logHi = Math.log10(fHi);
  const LEFT = 30, BOTTOM = 14;
  let ctx = null, cw = 0, ch = 0, pw = 0, ph = 0, pix = null, target = null, shown = null, peak = null, auto = createAutoRange();
  let data = null, dirty = true, running = false, handle = null, last = 0, frames = 0, fpsT0 = 0, fpsN = 0, fps = 0;
  let labelOffsetDb = 0, unitText = labels.unit || '';   // owner 2026-12-24: ≈ dB SPL axis = dBFS + the cal's SPL offset (labels only)

  const xOf = (f) => LEFT + ((Math.log10(f) - logLo) / (logHi - logLo)) * pw;
  function layout() {
    const r = canvas.getBoundingClientRect(), dpr = dprOf();
    const w = Math.floor(r.width * dpr), h = Math.floor(r.height * dpr);
    if (w === cw && h === ch && ctx) return pw > 0 && ph > 0;
    canvas.width = w; canvas.height = h; cw = w; ch = h;
    ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    pw = Math.max(0, Math.floor(r.width - LEFT)); ph = Math.max(0, r.height - BOTTOM);
    if (pw > 0) {
      pix = pixelLogF(pw, fLo, fHi);
      target = new Float64Array(pw).fill(NaN); shown = new Float64Array(pw).fill(NaN); peak = createPeakHold(pw);
      dirty = true;
    }
    return pw > 0 && ph > 0;
  }
  function yOf(db, lo, hi) { const c = Math.max(lo, Math.min(hi, db)); return ph - ((c - lo) / (hi - lo)) * ph; }
  function background(lo, hi) {
    const W = cw / dprOf(), H = ch / dprOf();
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    ctx.lineWidth = 1;
    for (let d = Math.ceil(lo / 6) * 6; d <= hi; d += 6) {
      ctx.strokeStyle = d % 12 === 0 ? grid : 'rgba(200,205,214,0.12)';
      const y = yOf(d, lo, hi); ctx.beginPath(); ctx.moveTo(LEFT, y); ctx.lineTo(LEFT + pw, y); ctx.stroke();
    }
    for (const [list, style] of [[FREQ_GRID.minor, 'rgba(200,205,214,0.10)'], [FREQ_GRID.medium, 'rgba(200,205,214,0.16)'], [FREQ_GRID.major, grid]]) {
      ctx.strokeStyle = style;
      for (const f of list) { if (f < fLo || f > fHi) continue; const x = xOf(f); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ph); ctx.stroke(); }
    }
    ctx.fillStyle = labelColor; ctx.font = '8px monospace'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (let d = Math.ceil(lo / 12) * 12; d <= hi; d += 12) {   // kept inside the canvas; none on top of the unit tag below
      const y = yOf(d, lo, hi);
      if (unitText && y > ph - 8) continue;
      ctx.fillText(dbText(d + labelOffsetDb), LEFT - 3, Math.max(5, y));
    }
    if (unitText) { ctx.textBaseline = 'top'; ctx.fillText(unitText, LEFT - 3, ph + 2); }
    ctx.textBaseline = 'top';
    // ux-spec §4.1: the frequency unit once, at the right end (the last label there is right-aligned with it: "20k Hz")
    const inRange = FREQ_LABELS.filter(([f]) => f >= fLo && f <= fHi), lastI = inRange.length - 1;
    inRange.forEach(([f, t], i) => {
      const x = xOf(f), atEnd = i === lastI && x >= LEFT + pw - 14;
      ctx.textAlign = atEnd ? 'right' : 'center';
      ctx.fillText(atEnd && labels.freqUnit ? `${t} ${labels.freqUnit}` : t, atEnd ? LEFT + pw : x, ph + 2);
    });
    if (labels.freqUnit && !(lastI >= 0 && xOf(inRange[lastI][0]) >= LEFT + pw - 14)) { ctx.textAlign = 'right'; ctx.fillText(labels.freqUnit, LEFT + pw, ph + 2); }
  }
  function draw(t) {
    if (!layout()) return;
    if (dirty) {   // new data: resample once; the glide runs every frame
      if (data && data.dbfs) resampleLogF(data.fHz, data.dbfs, pix, target); else target.fill(NaN);
      dirty = false;
    }
    const dt = last ? Math.min(0.25, (t - last) / 1000) : 0.016;
    last = t;
    const ga = 1 - Math.exp(-dt / (GLIDE.attackMs / 1000)), gr = 1 - Math.exp(-dt / (GLIDE.releaseMs / 1000));
    for (let x = 0; x < pw; x++) {
      const v = target[x], s = shown[x];
      shown[x] = !Number.isFinite(v) ? NaN : !Number.isFinite(s) ? v : s + (v - s) * (v > s ? ga : gr);
    }
    auto.update(shown, dt);
    const [lo, hi] = auto.range();
    background(lo, hi);
    if (!data || !data.dbfs) {
      if (labels.noSignal) { ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.font = '13px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(labels.noSignal, LEFT + pw / 2, ph / 2); }
      return;
    }
    const span = hi - lo;
    for (let x = 0; x < pw; x++) {   // the mountains: one coloured column per pixel
      const v = shown[x];
      if (!Number.isFinite(v) || v <= lo) continue;
      const y = yOf(v, lo, hi), i = Math.max(0, Math.min(255, Math.floor(((Math.min(v, hi) - lo) / span) * 255)));
      ctx.fillStyle = lut[i]; ctx.fillRect(LEFT + x, y, 1, ph - y);
    }
    const stroke = (vals, style, width) => {
      ctx.beginPath(); let on = false;
      for (let x = 0; x < pw; x++) {
        const v = vals[x];
        if (!Number.isFinite(v) || v <= lo) { on = false; continue; }
        const y = yOf(v, lo, hi);
        if (on) ctx.lineTo(LEFT + x, y); else { ctx.moveTo(LEFT + x, y); on = true; }
      }
      ctx.strokeStyle = style; ctx.lineWidth = width; ctx.stroke();
    };
    stroke(shown, 'rgba(220,220,240,0.7)', 1.5);
    peak.update(shown, t);
    stroke(peak.line(t), 'rgba(255,255,255,0.3)', 1);
  }
  function loop() {
    if (!running) return;
    const t = now();
    try { draw(t); } catch { /* a drawing error never stops the app; next frame tries again */ }
    frames++; fpsN++;
    if (t - fpsT0 >= 1000) { fps = (fpsN * 1000) / (t - fpsT0); fpsT0 = t; fpsN = 0; }
    handle = raf(loop);
  }
  return {
    /** the latest live RTA event ({ fHz, dbfs }) or null (no signal). Cheap: resampled on the next frame. */
    setData(ev) { data = ev && ev.fHz && ev.dbfs ? ev : null; dirty = true; },
    /** Axis labels in another unit: value = dBFS + offset (display only; the curve and its colours don't change). */
    setAxis(offsetDb, unit) { labelOffsetDb = Number.isFinite(offsetDb) ? offsetDb : 0; unitText = unit || labels.unit || ''; },
    start() { if (running || !canvas) return; running = true; last = 0; fpsT0 = now(); fpsN = 0; handle = raf(loop); },
    stop() { running = false; if (handle !== null) { try { caf(handle); } catch { /* gone */ } handle = null; } },
    resetPeaks() { if (peak) peak.reset(); },
    invalidate() { cw = ch = 0; },
    stats: () => { let m = -Infinity; if (shown) for (let x = 0; x < pw; x++) if (shown[x] > m) m = shown[x]; return { frames, fps, range: auto.range(), width: pw, maxShownDb: m }; },
    destroy() { this.stop(); data = null; },
  };
}
