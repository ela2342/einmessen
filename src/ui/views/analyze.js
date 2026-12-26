// Step 3 — Analyze (ux-spec §1.6, §4): plot stack (magnitude, phase, GD, SNR) + Impulse/ETC tab, overlays, readout.
import { snrFromText, isContTake, CONT_METHOD_NOTE } from '../state/cont.js';   // ux-spec v1.200/v1.203
import { html } from '../html.js';
import { sourceLine } from '../sourceline.js';   // ux-spec §3.9.1/§3.9.2
import { useState, useEffect, useMemo, useRef } from 'preact/hooks';
import { useStore, services, store } from '../context.js';
import { createStore } from '../state/store.js';
import { makeUseStore } from '../state/hooks.js';
import { Button, KV, Empty, Msg, PLOT_CAPTIONS } from '../components/ui.js';
import { PlotStack, RangePresets } from '../plot/stack.js';
import { FREQ_PRESETS, TIME_PRESETS, nearestIndex } from '../plot/data.js';
import { chClass } from '../state/selectors.js';
import { legacyDriverId } from '../state/topology.js';
import { genTip } from '../tips-gen.js';
import { channelName } from '../plot/styles.js';
import { num, ms as fmtMs, freq } from '../format.js';
import { engine } from '../services/engine.js';
import { spatialAverage, spreadAt, computeAnalyze, headWeightedAverage, SMOOTHING_LABELS } from '../analyze/compute.js';
import { activeMeasurements, takeValidity } from '../state/takes.js';
import { CompareMain, CompareInspector, comparePosition, openCompare, oneTakeText } from './compare.js';   // U6   // US-011: Analyze shows the active take per position

export const ANALYZE_DEFAULTS = { panels: ['mag', 'snr'], tab: 'freq', rangePreset: 'full', xRange: FREQ_PRESETS.full, timePreset: 'room',
  smoothing: 'var', fadeByCoherence: true, traces: { average: true, individual: false, spread: true, weighted: true }, hiddenRoles: [], positionsOff: [], irMode: 'ir' };

const SMOOTH_KEYS = ['none', '1/48', '1/24', '1/12', '1/6', '1/3', 'var'];
const SMOOTH_SHORT = { none: '—', '1/48': '48', '1/24': '24', '1/12': '12', '1/6': '6', '1/3': '3', var: 'Var' };
/** The design's IR window (presets irWindow, METHOD): shown on the IR/ETC tab (UX I3). */
const ANALYSIS_WINDOW = { startS: -0.02, fadeInS: 0.01, fadeOutStartS: 0.3, endS: 0.5 };
const PANEL_LABEL = { mag: 'Magnitude', phase: 'Phase', gd: 'Group delay', snr: 'SNR' };
const PANEL_TIP = { mag: 'term.magnitude', phase: 'term.phase', gd: 'term.group-delay', snr: 'term.snr' };

// computed curves + cursor live outside the app store (big arrays, 60 Hz cursor: architecture §5.2)
const view = createStore({ res: { status: 'idle', data: null }, cursor: null });
const useView = makeUseStore(view);
let cursorT = 0;
function setCursorThrottled(c) { const t = performance.now(); if (t - cursorT < 100) return; cursorT = t; view.set({ cursor: c }); }

const recordCache = new Map();   // id → full Measurement (LRU-ish: cleared when the session changes)
let cacheSession = null;

function useAnalyze() {
  const a = useStore((s) => s.analyze);
  return { ...ANALYZE_DEFAULTS, ...a };
}
function setAnalyze(patch) { store.set((s) => ({ ...s, analyze: { ...ANALYZE_DEFAULTS, ...s.analyze, ...patch } })); }

/**
 * Loads measurements and computes curves (never while output plays: architecture §1 principle 8).
 * Calibration is a view (D-016): every measurement is shown with the session's CURRENT mic cal (setup.micCalId), applied
 * once via display.applyCal, so a cal loaded after measuring applies to Analyze exactly as to Design (A21 / BUG-011).
 */
function useCurves(ids, smoothing) {
  const setRes = (r) => view.set((v) => ({ ...v, res: typeof r === 'function' ? r(v.res) : r }));
  const sessionId = useStore((s) => s.session?.id);
  const playing = useStore((s) => !!s.audio.playing);
  const calId = useStore((s) => s.session?.setup?.micCalId ?? null);
  const key = `${ids.join(',')}|${smoothing}|${calId}`;
  useEffect(() => {
    if (cacheSession !== sessionId) { recordCache.clear(); cacheSession = sessionId; }
    if (!ids.length) { setRes({ status: 'empty', data: null }); return undefined; }
    if (playing) { setRes((r) => ({ ...r, status: 'paused' })); return undefined; }
    let cancelled = false;
    setRes((r) => ({ ...r, status: 'computing' }));
    (async () => {
      const eng = await engine();
      if (!eng || !eng.display) { if (!cancelled) setRes({ status: 'error', data: null, error: "The measurement engine didn't load. Reload the page (Shift+Reload); if it stays, the banner above says why." }); return; }
      const out = await computeAnalyze({ display: eng.display, ids, smoothing, calId,
        getMeasurement: async (id) => { let m = recordCache.get(id); if (!m && services.db) { m = await services.db.measurements.get(id); if (m) recordCache.set(id, m); } return m; },
        getMicCal: async (cid) => (services.db ? (await services.db.micCals.get(cid)) || null : null),
        isCancelled: () => cancelled, yieldFn: () => new Promise((r) => setTimeout(r, 0)) });
      if (!out) return;
      if (!cancelled) setRes({ status: 'ready', data: out });
    })().catch((e) => { if (!cancelled) setRes({ status: 'error', data: null, error: e.message }); });
    return () => { cancelled = true; };
  }, [key, playing]);
}

/** Invisible component that owns the computation (hooks need a stable component; views are plain functions). */
function AnalyzeData({ ids, smoothing }) { useCurves(ids, smoothing); return null; }

/** "Bass from head cluster" as set in Design (the selected variant, else any variant): { belowHz } or null. */
export function headWeightingFromDesign(state) {
  const ds = state.designs || {};
  const order = [state.design?.selectedId, ...Object.keys(ds)].filter(Boolean);
  for (const id of order) {
    const d = ds[id];
    const b = d?.result?.params?.weighting?.bass || d?.overrides?.weighting?.bass;
    if (b && b.enabled) return { belowHz: b.belowHz ?? 150 };
  }
  return null;
}

/** Display name of an Analyze channel key (driver id → the topology driver's name; else the take's own role). */
export function analyzeName(data, k) {
  const n = channelName(k);
  return n !== k ? n : (data?.byRole?.[k]?.role ?? k);
}
/** Key of a take channel in data.byRole (driverId, pre-RT-1: role). */
const keyOf = (c) => c.driverId || c.role;

function buildPanels(data, st, mlpId, head = null, posInfo = {}) {
  if (!data) return [];
  const { fHz } = data;
  const roles = Object.keys(data.byRole).filter((r) => !st.hiddenRoles.includes(r));
  const series = { mag: [], phase: [], gd: [], snr: [] };
  const overlays = [];
  for (const role of roles) {
    const r = data.byRole[role];
    const pos = r.positions.filter((p) => !st.positionsOff.includes(p.positionId));
    if (st.traces.individual) for (const p of pos) {
      const isMlp = p.positionId === mlpId;
      const base = { role: isMlp ? 'mlp' : 'position', channelRole: role, positionId: p.positionId, source: 'measurement', x: fHz, validFromHz: p.validFromHz ?? undefined };
      series.mag.push({ ...base, id: `${role}-${p.id}-mag`, y: p.curves.magDb, snr: p.curves.snrDb || undefined });
      series.phase.push({ ...base, id: `${role}-${p.id}-ph`, y: p.curves.phaseDeg, snr: p.curves.snrDb || undefined });
      series.gd.push({ ...base, id: `${role}-${p.id}-gd`, y: p.curves.gdMs, snr: p.curves.snrDb || undefined });
      if (p.curves.snrDb) series.snr.push({ ...base, id: `${role}-${p.id}-snr`, y: p.curves.snrDb });
    }
    if (st.traces.average && pos.length) {
      const avg = pos.length === r.positions.length ? r.avg : spatialAverage(pos.map((p) => p.curves));
      const vf = pos.reduce((m, p) => (Number.isFinite(p.validFromHz) ? Math.max(m ?? 0, p.validFromHz) : m), null);
      const base = { role: 'average', channelRole: role, source: 'measurement', x: fHz, label: `${analyzeName(data, role)} avg`, validFromHz: vf ?? undefined };
      series.mag.push({ ...base, id: `${role}-avg-mag`, y: avg.magDb, snr: avg.snrDb || undefined });
      if (st.traces.spread && pos.length >= 2) {   // position-to-position variation (AE): mean ± σ of the position dB values
        const lo = new Float64Array(fHz.length), hi = new Float64Array(fHz.length);
        for (let i = 0; i < fHz.length; i++) { const sp = spreadAt(pos.map((p) => p.curves), i); lo[i] = sp ? avg.magDb[i] - sp.sigma : NaN; hi[i] = sp ? avg.magDb[i] + sp.sigma : NaN; }
        overlays.push({ type: 'yband', x: fHz, lo, hi, channelRole: role, alpha: 0.14 });
      }
      if (avg.snrDb) series.snr.push({ ...base, id: `${role}-avg-snr`, y: avg.snrDb });
      // US-003: "Weighted average (head)" when Design uses the head cluster for the bass
      if (head && st.traces.weighted) {
        const hw = headWeightedAverage(fHz, pos.map((p) => ({ curves: p.curves, isCluster: !!(posInfo[p.positionId]?.isMlp || posInfo[p.positionId]?.bassCluster), weight: posInfo[p.positionId]?.weight ?? 1 })), head.belowHz);
        if (hw) series.mag.push({ role: 'weighted', channelRole: role, source: 'measurement', x: fHz, id: `${role}-hw-mag`, y: hw.magDb, label: `${analyzeName(data, role)} weighted (head)`, validFromHz: vf ?? undefined });
      }
      if (pos.length === 1) {   // phase/GD are not averaged (term.spatial-average): shown for a single position only
        series.phase.push({ ...base, id: `${role}-ph`, label: `${analyzeName(data, role)} ${pos[0].positionId}`, y: pos[0].curves.phaseDeg, snr: pos[0].curves.snrDb || undefined });
        series.gd.push({ ...base, id: `${role}-gd`, label: `${analyzeName(data, role)} ${pos[0].positionId}`, y: pos[0].curves.gdMs, snr: pos[0].curves.snrDb || undefined });
      }
    }
  }
  const h = { mag: 3, phase: 1.3, gd: 1.3, snr: 1 };
  return st.panels.filter((k) => k === 'mag' || series[k].length).map((k) => ({ id: k, kind: k, height: h[k], series: series[k], overlays: k === 'mag' ? overlays : [] }));
}

function buildTimePanels(data, st, mlpId) {
  if (!data) return [];
  const series = [];
  for (const role of Object.keys(data.byRole).filter((r) => !st.hiddenRoles.includes(r))) {
    const r = data.byRole[role];
    const pos = r.positions.filter((p) => !st.positionsOff.includes(p.positionId));
    const show = st.traces.individual ? pos : pos.filter((p) => p.positionId === mlpId).slice(0, 1).concat(pos.length && !pos.some((p) => p.positionId === mlpId) ? [pos[0]] : []);
    for (const p of show) series.push({ id: `${role}-${p.id}-t`, role: 'average', channelRole: role, positionId: p.positionId, label: `${analyzeName(data, role)} ${p.positionId}`,
      source: 'measurement', x: p.time.tMs, y: st.irMode === 'etc' ? p.time.etcDb : p.time.ir });
  }
  // UX I3 (§4.6): arrival marker per channel (re the timing reference channel) + the design's analysis window with fades
  const overlays = [];
  const rec0 = Object.values(data.records)[0];
  const refOut = rec0?.plan?.timingRef?.out;
  for (const role of Object.keys(data.byRole).filter((r) => !st.hiddenRoles.includes(r))) {
    const p = data.byRole[role].positions.find((x) => x.positionId === mlpId) || data.byRole[role].positions[0];
    const rec = p && data.records[p.id];
    const ch = rec?.channels.find((c) => keyOf(c) === role), ref = rec?.channels.find((c) => c.out === refOut) || rec?.channels[0];
    if (!ch || ch.tPeakS === null || ch.tPeakS === undefined) continue;
    const t = (ch.tPeakS - rec.timeRefS) * 1000;
    overlays.push({ type: 'vline', x: t, channelRole: role, dash: [3, 3], label: ch === ref ? `${analyzeName(data, role)} (ref)` : `${analyzeName(data, role)} ${fmtMs((ch.tPeakS - ref.tPeakS) * 1000, { sign: true })} re ${analyzeName(data, keyOf(ref))}` });
  }
  const w = ANALYSIS_WINDOW;
  overlays.push({ type: 'xband', x0: w.startS * 1000, x1: (w.startS + w.fadeInS) * 1000, fill: 'rgba(242,242,247,0.06)', label: 'window' });
  overlays.push({ type: 'xband', x0: w.fadeOutStartS * 1000, x1: w.endS * 1000, fill: 'rgba(242,242,247,0.06)' });
  overlays.push({ type: 'xband', x0: -1e4, x1: w.startS * 1000, fill: 'rgba(0,0,0,0.25)' });
  overlays.push({ type: 'xband', x0: w.endS * 1000, x1: 1e4, fill: 'rgba(0,0,0,0.25)' });
  return [{ id: st.irMode, kind: st.irMode, height: 1, series, overlays }];
}

/** A setup channel's keys in data.byRole: its driver id (legacy drv-{out+1}) and its role (pre-RT-1 takes). */
const railKeys = (c) => [c.driverId || legacyDriverId(c), c.role];
const setupChannel = (session, r) => (session?.setup?.channels || []).find((c) => c.out === r.out) || null;

function AnalyzeRail() {
  const st = useAnalyze();
  const session = useStore((s) => s.session);
  const measurements = useStore((s) => s.measurements);
  const done = new Set(Object.values(measurements).map((m) => m.positionId));
  const positions = [...session.positions].sort((a, b) => a.order - b.order).filter((p) => done.has(p.id));
  const roles = session.setup.channels;
  const setPosOff = (ids) => setAnalyze({ positionsOff: ids });
  return html`<div class="section-title">Channels</div>
    <div class="rail-list">${roles.map((c) => html`<label class="rail-check" key=${c.out} data-tip="ctl.channel-visible">
      <input type="checkbox" checked=${!railKeys(c).some((k) => st.hiddenRoles.includes(k))} onChange=${(e) => setAnalyze({ hiddenRoles: e.target.checked ? st.hiddenRoles.filter((r) => !railKeys(c).includes(r)) : [...st.hiddenRoles, ...railKeys(c)] })} />
      <span class=${`swatch ${chClass(c.role, c)}`}></span><span>${c.name}</span>
      <button type="button" class="btn quiet small solo" data-tip="ctl.solo" aria-label=${`Solo ${c.name}`} onClick=${(e) => { e.preventDefault(); setAnalyze({ hiddenRoles: roles.filter((x) => x.out !== c.out).flatMap(railKeys) }); }}>S</button></label>`)}</div>
    <div class="section-title">Positions</div>
    <div class="quick-row">
      ${[['All', []], ['None', positions.map((p) => p.id)], ['MLP', positions.filter((p) => !p.isMlp).map((p) => p.id)],
        ['Cluster', positions.filter((p) => !p.bassCluster).map((p) => p.id)], ['Wide', positions.filter((p) => p.bassCluster && !p.isMlp).map((p) => p.id)]]
        .map(([l, off]) => html`<${Button} kind="small quiet" tip="ctl.position-quick" value=${l} onClick=${() => setPosOff(off)}>${l}</${Button}>`)}
    </div>
    <div class="rail-list">${positions.map((p) => html`<label class=${`rail-check${p.excluded ? ' excluded' : ''}`} key=${p.id} data-tip="ctl.position-visible">
      <input type="checkbox" checked=${!st.positionsOff.includes(p.id)} onChange=${(e) => setPosOff(e.target.checked ? st.positionsOff.filter((x) => x !== p.id) : [...st.positionsOff, p.id])} />
      <span class="num">${p.isMlp ? '★ ' : ''}${p.id}</span><span class="dim small">${p.label}</span></label>`)}</div>
    <div class="section-title">Traces</div>
    <div class="rail-list">
      <label class="rail-check" data-tip="term.spatial-average" data-tip-value="Its SNR is the measurement noise of the average; position-to-position variation is shown by the spread band, not here."><input type="checkbox" checked=${st.traces.average} onChange=${(e) => setAnalyze({ traces: { ...st.traces, average: e.target.checked } })} /> Spatial average <kbd class="micro">A</kbd></label>
      ${headWeightingFromDesign(store.get()) ? html`<label class="rail-check" data-tip="term.weighted-average"><input type="checkbox" checked=${st.traces.weighted !== false} onChange=${(e) => setAnalyze({ traces: { ...st.traces, weighted: e.target.checked } })} /> Weighted average (head)</label>` : null}
      <label class="rail-check" data-tip="ctl.spread-band"><input type="checkbox" checked=${st.traces.spread} onChange=${(e) => setAnalyze({ traces: { ...st.traces, spread: e.target.checked } })} /> Spread band (±σ)</label>
      <label class="rail-check" data-tip="ctl.individual"><input type="checkbox" checked=${st.traces.individual} onChange=${(e) => setAnalyze({ traces: { ...st.traces, individual: e.target.checked } })} /> Individual positions <kbd class="micro">I</kbd></label>
      <label class="rail-check" data-tip="ctl.fade-coherence"><input type="checkbox" checked=${st.fadeByCoherence} onChange=${(e) => setAnalyze({ fadeByCoherence: e.target.checked })} /> Fade by coherence <kbd class="micro">C</kbd></label>
    </div>
    <div class="section-title" data-tip="term.smoothing" tabindex="0">Smoothing <span class="dim">(1/n oct)</span></div>
    <div class="panel-pad"><div class="segmented compact" role="group" aria-label="Smoothing">${SMOOTH_KEYS.map((k) => html`<button type="button" aria-pressed=${st.smoothing === k}
      aria-label=${SMOOTHING_LABELS[k]} data-tip=${genTip('oct', SMOOTH_SHORT[k])} data-tip-value=${k === 'none' ? 'No smoothing' : k === 'var' ? 'Variable: 1/24 → 1/6 → 1/3 oct' : `${k} octave`}
      onClick=${() => setAnalyze({ smoothing: k })}>${SMOOTH_SHORT[k]}</button>`)}</div></div>`;
}

/** §10.3.2: `Compare takes…` in the toolbar (the MLP, else the first position with two takes). */
function CompareButton() {
  const cp = useStore((s) => JSON.stringify(comparePosition(s)));
  const c = JSON.parse(cp);
  if (!c.id) return null;
  return html`<${Button} kind="small" tip="ctl.compare-takes" testid="analyze-compare" disabled=${c.ok ? false : oneTakeText(c.id)} onClick=${() => openCompare(c.id)}>Compare takes…</${Button}>`;
}

function AnalyzeMain({ ids }) {
  const st = useAnalyze();
  const learning = useStore((s) => !!s.ui.learning);
  const res = useView((v) => v.res);
  const session = useStore((s) => s.session);
  const mlp = session.positions.find((p) => p.isMlp);
  const head = useStore(headWeightingFromDesign);
  const posKey = session.positions.map((p) => `${p.id}:${p.isMlp ? 1 : 0}${p.bassCluster ? 1 : 0}:${p.weight ?? 1}`).join(',');
  const posInfo = useMemo(() => Object.fromEntries(session.positions.map((p) => [p.id, p])), [posKey]);
  const panels = useMemo(() => (st.tab === 'freq' ? buildPanels(res.data, st, mlp?.id, head, posInfo) : []), [res.data, st.panels, st.traces, st.hiddenRoles, st.positionsOff, st.tab, mlp?.id, head && head.belowHz, posInfo]);
  const tpanels = useMemo(() => (st.tab === 'time' ? buildTimePanels(res.data, st, mlp?.id) : []), [res.data, st.tab, st.irMode, st.traces, st.hiddenRoles, st.positionsOff, mlp?.id]);
  const anyUncal = res.data && Object.values(res.data.records).some((r) => r.uncalibrated);
  const hasSnr = res.data && Object.values(res.data.byRole).some((r) => r.positions.some((p) => p.curves.snrDb));
  const toggle = (k) => setAnalyze({ panels: st.panels.includes(k) ? st.panels.filter((x) => x !== k) : [...st.panels, k].slice(-4) });
  return html`<div class="analyze"><${AnalyzeData} ids=${ids} smoothing=${st.smoothing} />
    <div class="plot-toolbar">
      <div class="segmented" role="tablist" aria-label="View">
        <button type="button" role="tab" aria-pressed=${st.tab === 'freq'} aria-selected=${st.tab === 'freq'} data-tip="term.tf" onClick=${() => setAnalyze({ tab: 'freq' })}>Frequency</button>
        <button type="button" role="tab" aria-pressed=${st.tab === 'time'} aria-selected=${st.tab === 'time'} data-tip="term.ir" onClick=${() => setAnalyze({ tab: 'time' })}>Impulse / ETC <kbd class="micro">T</kbd></button>
      </div>
      ${st.tab === 'freq' ? html`
        <div class="chips">${['mag', 'phase', 'gd', 'snr'].map((k) => html`<button type="button" class="chip-toggle" aria-pressed=${st.panels.includes(k)} data-tip=${PANEL_TIP[k]}
          aria-disabled=${k === 'mag' || (k === 'snr' && !hasSnr) ? 'true' : undefined} data-tip-reason=${k === 'mag' ? 'Magnitude is always shown.' : k === 'snr' && !hasSnr ? 'Imported measurements carry no noise data.' : undefined}
          onClick=${() => { if (k !== 'mag' && !(k === 'snr' && !hasSnr)) toggle(k); }}>${PANEL_LABEL[k]}</button>`)}</div>
        <${RangePresets} value=${st.rangePreset} onChange=${(k, r) => setAnalyze({ rangePreset: k, xRange: r })} />`
      : html`<div class="segmented" role="group" aria-label="IR or ETC">
          ${[['ir', 'IR', 'term.ir'], ['etc', 'ETC', 'term.etc']].map(([k, l, t]) => html`<button type="button" aria-pressed=${st.irMode === k} data-tip=${t} onClick=${() => setAnalyze({ irMode: k })}>${l}</button>`)}</div>
        <div class="segmented" role="group" aria-label="Time range">
          ${[['arrival', 'Arrival'], ['room', 'Room'], ['full', 'Full']].map(([k, l]) => html`<button type="button" aria-pressed=${st.timePreset === k} data-tip="ctl.time-preset" onClick=${() => setAnalyze({ timePreset: k })}>${l}</button>`)}</div>`}
      <${CompareButton} />
      <span class="spacer"></span>
      ${anyUncal ? html`<span class="status warn" data-tip="term.uncalibrated" tabindex="0">! uncalibrated</span>` : null}
      ${st.tab === 'freq' ? html`<span class="dim small" data-tip="metric.measured-full-period" tabindex="0" data-testid="analyze-basis">measured (steady state, full period)</span>` : null}
      ${st.tab === 'freq' ? html`<span class="dim small"><span data-tip=${genTip('oct', SMOOTHING_LABELS[st.smoothing])} tabindex="0">${SMOOTHING_LABELS[st.smoothing]}</span> <span data-tip="term.smoothing" tabindex="0">smoothing</span></span>` : null}
    </div>
    ${learning ? html`<div class="learn-caption">${(st.tab === 'freq' ? st.panels : [st.irMode]).map((k) => PLOT_CAPTIONS[k] ? html`<div><b>${PANEL_LABEL[k] || k.toUpperCase()}:</b> ${k === 'mag' ? PLOT_CAPTIONS.magNoTarget : PLOT_CAPTIONS[k]}</div>` : null)}</div>` : null}
    ${res.status === 'paused' ? html`<${Msg} kind="warn" text="Plots are paused while output plays." fix="They update when the output has ended (nothing heavy runs during output)." />` : null}
    ${res.status === 'error' ? html`<${Msg} kind="error" text=${res.error} />` : null}
    <div class="plot-area">
      ${st.tab === 'freq' ? html`<${PlotStack} panels=${panels} xRange=${st.xRange} resetRange=${FREQ_PRESETS[st.rangePreset] || FREQ_PRESETS.full}
          fade=${st.fadeByCoherence} computing=${res.status === 'computing'} heading="Transfer function" readoutNote=${st.smoothing === 'var' ? 'Var smoothing' : st.smoothing === 'none' ? 'unsmoothed' : `±${SMOOTHING_LABELS[st.smoothing]} oct`}
          onXRange=${(r) => setAnalyze({ rangePreset: null, xRange: r })} onCursor=${setCursorThrottled} testid="analyze-plot" />`
        : html`<${PlotStack} key="time" panels=${tpanels} xKind="time" xRange=${TIME_PRESETS[st.timePreset]} resetRange=${TIME_PRESETS[st.timePreset]}
          fade=${false} computing=${res.status === 'computing'} heading="Impulse response" testid="analyze-time-plot" />`}
    </div>
  </div>`;
}

function AnalyzeInspector() {
  const session = useStore((s) => s.session);
  const st = useAnalyze();
  const res = useView((v) => v.res);
  const cur = useView((v) => v.cursor);
  const data = res.data;
  if (!data) return html`<div class="section-title">Readout</div><div class="panel-pad dim small">${res.status === 'computing' ? 'Computing…' : '—'}</div>`;
  const refOut = Object.values(data.records)[0]?.plan?.timingRef?.out;
  const roles = Object.entries(data.byRole);
  const i = cur ? nearestIndex(data.fHz, cur.x) : -1;
  const mlp = session.positions.find((p) => p.isMlp);
  return html`<div class="section-title">Cursor</div>
    ${cur ? html`<div class="panel-pad mono small">${freq(cur.x)}</div>
      ${cur.rows.map((r) => html`<${KV} k=${r.label} v=${Object.entries(r.cols).map(([k, v]) => (k === 'snr' ? `SNR ${num(v, 0)}` : k === 'phase' ? `${num(v, 0)}°` : k === 'gd' ? fmtMs(v) : `${num(v, 1)} dB`)).join('  ')} tip="ctl.readout" />`)}`
      : html`<div class="panel-pad dim small">Hover a plot, or focus it and use ←/→.</div>`}
    <div class="section-title">Per channel ${mlp ? html`<span class="dim">(${mlp.id})</span>` : null}</div>
    ${roles.map(([role, r]) => {
      const p = r.positions.find((x) => x.positionId === mlp?.id) || r.positions[0];
      const rec = data.records[p.id];
      const ch = rec.channels.find((c) => keyOf(c) === role);
      const ref = rec.channels.find((c) => c.out === refOut) || rec.channels[0];
      const rel = ch && ref && ch.tPeakS !== null && ref.tPeakS !== null ? (ch.tPeakS - ref.tPeakS) * 1000 : null;
      const sp = i >= 0 ? spreadAt(r.positions.filter((x) => !st.positionsOff.includes(x.positionId)).map((x) => x.curves), i) : null;
      return html`<div class="ch-summary" key=${role}>
        <div class="kv"><span class=${`chip ch ${chClass(r.role, setupChannel(session, r))}`}>${analyzeName(data, role)}</span><span class="v small dim">${ch?.quality?.grade ?? ''}</span></div>
        <${KV} k="Relative delay" v=${ch === ref ? 'reference' : rel !== null ? `${fmtMs(rel, { sign: true })} re ${analyzeName(data, keyOf(ref))}` : '—'} tip="term.relative-delay" value=${rel !== null ? sourceLine('arrival', { value: `${num(rel, 4)} ms` }) : undefined} />
        <${KV} k="Polarity" v=${ch?.polarity === -1 ? 'inverted' : ch?.polarity === 1 ? 'normal' : '—'} tip="term.polarity" value=${sourceLine('polarity', { value: Number.isFinite(ch?.polarityConfidence) ? `confidence ${num(ch.polarityConfidence * 100, 0)} %` : null })} />
        <${KV} k="Q10" v=${ch?.quality?.q10Db !== undefined && ch?.quality?.q10Db !== null ? `${num(ch.quality.q10Db, 1)} dB` : '—'} tip="term.q10" value=${ch?.quality?.q10Db !== undefined && ch?.quality?.q10Db !== null ? sourceLine('q10', { value: `${num(ch.quality.q10Db, 2)} dB` }) : undefined} />
        ${snrFromText(rec) ? html`<${KV} k="SNR from" v=${snrFromText(rec).replace(/^SNR from: /, '')} tip="term.snr-source" />` : null}
        ${sp ? html`<${KV} k=${`Spread @ ${freq(cur.x)}`} v=${`${num(sp.min, 1)} … ${num(sp.max, 1)} dB · σ ${num(sp.sigma, 1)}`} tip="term.sigma" value=${sourceLine('spread', { value: `σ ${num(sp.sigma, 2)} dB` })} />` : null}
      </div>`;
    })}
    ${Object.values(data.records).some((m) => isContTake(m)) ? html`<p class="panel-pad small dim" data-tip="term.cont-take" tabindex="0" data-testid="analyze-method-note">${CONT_METHOD_NOTE}</p>` : null}`;
}

function selectIds(s) {
  return Object.values(activeMeasurements(s.session, s.measurements)).filter((m) => m.status !== 'aborted' && takeValidity(s.session, m)?.state !== 'invalid'
    && s.session.positions.some((p) => p.id === m.positionId && !p.excluded))
    .sort((a, b) => a.positionId.localeCompare(b.positionId)).map((m) => m.id).join(',');
}

function AnalyzeMainRoot() {
  const ids = useStore(selectIds);
  const any = useStore((s) => Object.keys(s.measurements).length > 0);
  const comparing = useStore((s) => !!s.analyze?.compare);
  if (any && comparing) return html`<${CompareMain} />`;
  if (!any) return html`<${Empty} icon="∿" line="No measurements yet." action=${html`<${Button} kind="primary" tip="nav.measure" onClick=${() => { location.hash = '#/measure'; }}>Go to Measure</${Button}>`} />`;
  return html`<${AnalyzeMain} ids=${ids ? ids.split(',') : []} />`;
}

function AnalyzeInspectorRoot() {
  const comparing = useStore((s) => !!s.analyze?.compare);
  return comparing ? html`<${CompareInspector} />` : html`<${AnalyzeInspector} />`;
}

export function AnalyzeView() {
  return { rail: html`<${AnalyzeRail} />`, main: html`<${AnalyzeMainRoot} />`, inspector: html`<${AnalyzeInspectorRoot} />` };
}

/** Analyze single-key shortcuts (ux-spec §6.3). Never start output. Returns true if handled. */
export function analyzeKey(e) {
  const st = { ...ANALYZE_DEFAULTS, ...store.get().analyze };
  const k = e.key.toLowerCase();
  const togglePanel = (p) => setAnalyze({ tab: 'freq', panels: st.panels.includes(p) ? st.panels.filter((x) => x !== p) : [...st.panels, p].slice(-4) });
  const presets = { q: 'full', w: 'sub', e: 'xo', r: 'mains' };
  if (k === 'a') setAnalyze({ traces: { ...st.traces, average: !st.traces.average } });
  else if (k === 'i') setAnalyze({ traces: { ...st.traces, individual: !st.traces.individual } });
  else if (k === 'c') setAnalyze({ fadeByCoherence: !st.fadeByCoherence });
  else if (k === 'p') togglePanel('phase');
  else if (k === 'g') togglePanel('gd');
  else if (k === 's') togglePanel('snr');
  else if (k === 't') setAnalyze({ tab: st.tab === 'freq' ? 'time' : 'freq' });
  else if (presets[k]) setAnalyze({ tab: 'freq', rangePreset: presets[k], xRange: FREQ_PRESETS[presets[k]] });
  else return false;
  return true;
}
