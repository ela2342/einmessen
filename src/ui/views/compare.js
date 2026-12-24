// Compare takes (U6, ux-spec §10.3.1/§10.3.2, design-spec F-115): the active take of a position against an older one, as an
// overlay in Analyze. The previous take is drawn shifted by the alignment offset (median 500 Hz–2 kHz of the timing-reference
// driver), so a pure level shift doesn't read as a shape change. A Δ panel shows the per-band differences with the AE's
// limits, and one line states the verdict. Read-only: nothing here changes takes, designs or the session.
import { html } from '../html.js';
import { useEffect, useMemo } from 'preact/hooks';
import { useStore, services, store } from '../context.js';
import { createStore } from '../state/store.js';
import { makeUseStore } from '../state/hooks.js';
import { Button, KV, Msg } from '../components/ui.js';
import { PlotStack, RangePresets } from '../plot/stack.js';
import { FREQ_PRESETS } from '../plot/data.js';
import { channelName } from '../plot/styles.js';
import { num, freq, hhmm } from '../format.js';
import { engine } from '../services/engine.js';
import { computeAnalyze, SMOOTHING_LABELS } from '../analyze/compute.js';
import { compareTakes, comparableTakes, previousTakeId, verdictText, arrivalText, alignText, F115 } from '../analyze/compare.js';
import { activeTakeMap, takeNo, takeValidity, takeInvalidText } from '../state/takes.js';
import { isUnverified } from '../services/measure.js';

const view = createStore({ status: 'idle', data: null, cmp: null, error: null });
const useView = makeUseStore(view);

function setAnalyze(patch) { store.set((s) => ({ ...s, analyze: { ...(s.analyze || {}), ...patch } })); }

/** Opens Compare takes for a position (default: its active take vs the previous one) and goes to Analyze. */
export function openCompare(positionId, newId = null, prevId = null) {
  const s = store.get();
  const act = newId || activeTakeMap(s.session, s.measurements)[positionId] || null;
  const prev = prevId || (act ? previousTakeId(s.measurements, positionId, act) : null);
  setAnalyze({ compare: { positionId, newId: act, prevId: prev } });
  location.hash = '#/analyze';
}
/** Guide actions (§10.3.1): a route, or Compare takes for a position. Shown unless it is already where it leads. */
export function guideActionPending(action, state) {
  if (!action) return false;
  if (action.compare) return !(state.route === 'analyze' && state.analyze?.compare?.positionId === action.compare);
  return action.route !== state.route;
}
export function runGuideAction(action) { if (action.compare) openCompare(action.compare); else location.hash = `#/${action.route}`; }
export function closeCompare() { setAnalyze({ compare: null }); }

/** Whether a position has two takes to compare (the ⋯ menu and the guide only offer Compare takes then). */
export function canCompare(measurements, positionId) { return comparableTakes(measurements, positionId).length >= 2; }
/** Reason shown on a disabled Compare takes entry (§10.3.2). */
export const oneTakeText = (pos) => `Only one take of ${pos} so far. Measure it again to compare.`;
/** The position the Analyze toolbar button compares: the MLP, else the first position with two takes. */
export function comparePosition(state) {
  const ps = [...(state.session?.positions || [])].sort((a, b) => a.order - b.order);
  const mlp = ps.find((p) => p.isMlp);
  if (mlp && canCompare(state.measurements, mlp.id)) return { id: mlp.id, ok: true };
  const any = ps.find((p) => canCompare(state.measurements, p.id));
  return any ? { id: any.id, ok: true } : { id: (mlp || ps[0])?.id ?? null, ok: false };
}

/** Correction range of a channel from the selected design (else any design); null if there is no design yet. */
export function correctionRangeFor(state) {
  const ds = state.designs || {};
  const order = [state.design?.selectedId, ...Object.keys(ds)].filter(Boolean);
  const p = order.map((id) => ds[id]?.result?.params).find((x) => x?.correction?.bandsHz);
  if (!p) return () => null;
  const b = p.correction.bandsHz;
  return (c) => (c.driverId && b[c.driverId]) || b[String(c.out)] || (c.kind === 'sub' ? b.sub : b.main) || null;
}

const takeShort = (m) => (m ? `take ${takeNo(m)}, ${hhmm(m.createdAt)}` : '—');
const nameFn = (k, role) => (channelName(k) !== k ? channelName(k) : role || k);

function useCompare(cmpState, smoothing) {
  const calId = useStore((s) => s.session?.setup?.micCalId ?? null);
  const playing = useStore((s) => !!s.audio.playing);
  const rangeKey = useStore((s) => JSON.stringify(Object.values(s.designs || {}).map((d) => d?.result?.params?.correction?.bandsHz || null)));
  const key = `${cmpState?.newId}|${cmpState?.prevId}|${smoothing}|${calId}|${rangeKey}`;
  useEffect(() => {
    if (!cmpState?.newId || !cmpState?.prevId) { view.set({ status: 'empty', data: null, cmp: null, error: null }); return undefined; }
    if (playing) { view.set((v) => ({ ...v, status: 'paused' })); return undefined; }
    let cancelled = false;
    view.set((v) => ({ ...v, status: 'computing' }));
    (async () => {
      const eng = await engine();
      if (!eng || !eng.display || !services.db) throw new Error("The measurement engine didn't load. Reload the page (Shift+Reload); if it stays, the banner above says why.");
      const [a, b] = await Promise.all([services.db.measurements.get(cmpState.newId), services.db.measurements.get(cmpState.prevId)]);
      if (!a || !b) throw new Error('One of the two takes is no longer stored.');
      const data = await computeAnalyze({ display: eng.display, ids: [a.id, b.id], smoothing, calId,
        getMeasurement: async (id) => (id === a.id ? a : id === b.id ? b : null),
        getMicCal: async (cid) => (await services.db.micCals.get(cid)) || null,
        isCancelled: () => cancelled, yieldFn: () => new Promise((r) => setTimeout(r, 0)) });
      if (!data || cancelled) return;
      const cmp = compareTakes(eng.display, a, b, { rangeFor: correctionRangeFor(store.get()) });
      if (!cancelled) view.set({ status: 'ready', data, cmp, error: null });
    })().catch((e) => { if (!cancelled) view.set({ status: 'error', data: null, cmp: null, error: e.message }); });
    return () => { cancelled = true; };
  }, [key, playing]);
}

/** Magnitude overlay (new solid, previous dashed + shift) and the difference panel with the F-115 limits shaded. */
export function comparePanels(data, cmp, { newM, prevM, hiddenRoles = [], warnFill = 'rgba(200,120,0,0.18)' }) {
  if (!data) return [];
  const mag = [], delta = [], overlays = [];
  const off = cmp ? cmp.offsetDb : 0;
  for (const [key, r] of Object.entries(data.byRole)) {
    if (hiddenRoles.includes(key)) continue;
    const pn = r.positions.find((p) => p.id === newM?.id), pp = r.positions.find((p) => p.id === prevM?.id);
    const base = { channelRole: key, source: 'measurement', x: data.fHz };
    if (pn) mag.push({ ...base, id: `${key}-new`, role: 'average', label: `${nameFn(key, r.role)} · new`, y: pn.curves.magDb, validFromHz: pn.validFromHz ?? undefined });
    if (pp) mag.push({ ...base, id: `${key}-prev`, role: 'previous-take', label: `${nameFn(key, r.role)} · previous`, y: Float64Array.from(pp.curves.magDb, (v) => v + off), validFromHz: pp.validFromHz ?? undefined });
    const d = cmp?.drivers.find((x) => x.key === key);
    if (d && (d.low.length || d.high.length)) {
      const bands = [...d.low, ...d.high];
      delta.push({ channelRole: key, source: 'measurement', id: `${key}-delta`, role: 'correction', label: `${nameFn(key, r.role)} · difference`, x: Float64Array.from(bands, (b) => b.fc), y: Float64Array.from(bands, (b) => b.dDb) });
      // bands beyond a limit: --warn
      for (const fc of d.lowFired) overlays.push({ type: 'xband', x0: fc * 2 ** (-1 / 12), x1: fc * 2 ** (1 / 12), fill: warnFill });
      for (const fc of d.highFired) overlays.push({ type: 'xband', x0: fc * 2 ** (-1 / 6), x1: fc * 2 ** (1 / 6), fill: warnFill });
    }
  }
  // the limits: ±3 dB below 300 Hz (over two neighbouring 1/6-oct bands), ±1.5 dB 300 Hz–10 kHz
  overlays.push({ type: 'yband', x: [10, F115.splitHz, F115.splitHz, F115.topHz], lo: [-F115.lowDb, -F115.lowDb, -F115.highDb, -F115.highDb], hi: [F115.lowDb, F115.lowDb, F115.highDb, F115.highDb] });
  overlays.push({ type: 'hline', y: 0, dash: [2, 3] });
  const panels = [{ id: 'mag', kind: 'mag', height: 3, series: mag, overlays: [] }];
  if (delta.length) panels.push({ id: 'delta', kind: 'delta', label: 'Difference (new − previous, after the shift)', height: 1.6, series: delta, overlays });
  return panels;
}

const cssVar = (name, fb) => { try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fb; } catch { return fb; } };

export function CompareMain() {
  const st = useStore((s) => s.analyze || {});
  const c = st.compare;
  const smoothing = st.smoothing || 'var';
  const measurements = useStore((s) => s.measurements);
  const session = useStore((s) => s.session);
  const res = useView((v) => v);
  useCompare(c, smoothing);
  const newM = measurements[c.newId] || null, prevM = measurements[c.prevId] || null;
  const earlier = comparableTakes(measurements, c.positionId).filter((m) => m.id !== c.newId && (!newM || takeNo(m) < takeNo(newM)));
  const warnFill = useMemo(() => { const w = cssVar('--warn', '#c87800'); return w.startsWith('#') && w.length === 7 ? `${w}2e` : w; }, []);
  const panels = useMemo(() => comparePanels(res.data, res.cmp, { newM, prevM, hiddenRoles: st.hiddenRoles || [], warnFill }), [res.data, res.cmp, newM, prevM, st.hiddenRoles, warnFill]);
  const inv = [prevM, newM].map((m) => (m ? { m, v: takeValidity(session, m) } : null)).find((x) => x && x.v?.state === 'invalid');
  const v = res.status === 'ready' ? verdictText(res.cmp, { pos: c.positionId, name: nameFn,
    invalid: inv ? { takeNo: takeNo(inv.m), why: takeInvalidText(inv.v, session) } : null,
    unverified: [newM, prevM].some((m) => m && isUnverified(m)) }) : null;
  const xRange = st.xRange || FREQ_PRESETS.full;
  const subs = res.cmp?.arrivals || [];
  return html`<div class="analyze compare" data-testid="compare-takes">
    <div class="plot-toolbar">
      <span class="compare-title" data-tip="ctl.compare-takes" tabindex="0"><b>Compare takes</b> · ${c.positionId} · new: ${takeShort(newM)} · previous:</span>
      ${earlier.length ? html`<select data-testid="compare-prev" data-tip="ctl.compare-takes" aria-label="Previous take" value=${c.prevId || ''}
          onChange=${(e) => setAnalyze({ compare: { ...c, prevId: e.target.value } })}>
          ${earlier.slice().reverse().map((m) => html`<option value=${m.id} key=${m.id}>${takeShort(m)}</option>`)}</select>` : html`<span>—</span>`}
      <${RangePresets} value=${st.rangePreset || 'full'} onChange=${(k, r) => setAnalyze({ rangePreset: k, xRange: r })} />
      <span class="spacer"></span>
      <span class="dim small" data-tip="term.smoothing" tabindex="0">${SMOOTHING_LABELS[smoothing]} smoothing</span>
      <${Button} kind="small quiet" tip="ctl.compare-takes" testid="compare-close" onClick=${closeCompare}>✕ Close comparison</${Button}>
    </div>
    ${!earlier.length ? html`<${Msg} kind="info" text=${oneTakeText(c.positionId)} />` : null}
    ${res.status === 'paused' ? html`<${Msg} kind="warn" text="The comparison is paused while output plays." fix="It updates when the output has ended." />` : null}
    ${res.status === 'error' ? html`<${Msg} kind="error" text=${res.error} />` : null}
    ${v ? html`<div class=${`compare-verdict ${v.kind}`} role="status" data-testid="compare-verdict" data-verdict=${v.kind} data-tip="ctl.compare-takes" tabindex="0">
      <span class="glyph" aria-hidden="true">${v.glyph}</span> ${v.text}${v.action ? html` <span class="dim">${v.action}</span>` : null}
      ${v.note ? html`<div class="small dim" data-testid="compare-unverified">${v.note}</div>` : null}</div>` : null}
    ${newM && prevM ? html`<div class="small compare-legend" data-testid="compare-legend"><span>━ new · take ${takeNo(newM)} · ${hhmm(newM.createdAt)}</span> <span class="dim">┅ previous · take ${takeNo(prevM)} · ${hhmm(prevM.createdAt)}</span></div>` : null}
    <div class="plot-area">
      <${PlotStack} panels=${panels} xRange=${xRange} resetRange=${FREQ_PRESETS.full} fade=${false} computing=${res.status === 'computing'}
        heading="Compare takes" readoutNote="previous take shifted by the level alignment" onXRange=${(r) => setAnalyze({ rangePreset: null, xRange: r })} testid="compare-plot" />
    </div>
    ${res.cmp ? html`<div class="compare-notes small">
      <div class="dim" data-tip="ctl.compare-takes" tabindex="0" data-testid="compare-align">${alignText(res.cmp)}${panels.length > 1 ? ' Lower panel: Difference (new − previous, after the shift); shaded = the limits.' : ''}</div>
      ${subs.map((a) => html`<div key=${a.key} data-tip="term.relative-delay" tabindex="0" data-testid="compare-arrival" class=${a.over ? 'warn-text' : 'dim'}>${arrivalText(a, nameFn, subs.length > 1)}</div>`)}
      ${res.cmp.drivers.some((d) => d.rangeSource === 'valid-band') ? html`<div class="dim">No design yet: compared over the measured band instead of the correction range.</div>` : null}
    </div>` : null}
  </div>`;
}

export function CompareInspector() {
  const c = useStore((s) => s.analyze?.compare);
  const measurements = useStore((s) => s.measurements);
  const res = useView((v) => v);
  const cmp = res.cmp;
  return html`<div class="section-title" data-tip="ctl.compare-takes" tabindex="0">Compare takes</div>
    <${KV} k="New" v=${takeShort(measurements[c?.newId])} tip="ctl.compare-takes" />
    <${KV} k="Previous" v=${takeShort(measurements[c?.prevId])} tip="ctl.compare-takes" />
    ${cmp ? html`<${KV} k="Shift" v=${`${cmp.offsetDb >= 0 ? '+' : '−'}${num(Math.abs(cmp.offsetDb), 1)} dB${cmp.levelShift ? ' !' : ''}`} tip="ctl.compare-takes" />
      <div class="section-title">Per speaker</div>
      ${cmp.drivers.map((d) => {
        const maxLow = d.low.reduce((m, b) => Math.max(m, Math.abs(b.dDb)), 0), maxHigh = d.high.reduce((m, b) => Math.max(m, Math.abs(b.dDb)), 0);
        return html`<div class="ch-summary" key=${d.key} data-testid=${`compare-driver-${d.key}`}>
          <div class="kv"><span class="chip ch">${nameFn(d.key, d.role)}</span><span class="v small dim">${freq(d.rangeHz[0])}–${freq(d.rangeHz[1])}</span></div>
          ${d.low.length ? html`<${KV} k="Below 300 Hz" v=${`max ${num(maxLow, 1)} dB ${d.lowFired.length ? '!' : '✓'}`} tip="ctl.compare-takes" />` : null}
          ${d.high.length ? html`<${KV} k="300 Hz–10 kHz" v=${`max ${num(maxHigh, 1)} dB ${d.highFired.length ? '!' : '✓'}`} tip="ctl.compare-takes" />` : null}
        </div>`;
      })}
      ${cmp.arrivals.map((a) => html`<${KV} key=${a.key} k=${`${nameFn(a.key, a.role)} timing`} v=${`${a.dMs >= 0 ? '+' : '−'}${num(Math.abs(a.dMs), 2)} ms ${a.over ? '!' : '✓'}`} tip="term.relative-delay" />`)}`
      : html`<div class="panel-pad dim small">${res.status === 'computing' ? 'Computing…' : '—'}</div>`}`;
}
