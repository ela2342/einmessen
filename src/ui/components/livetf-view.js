// US-007 Live TF view in Measure (ux-spec §13.3): magnitude faded by coherence, coherence panel, phase (bulk delay
// removed), ETC tab; start / +120 s / auto-stop; the inspector has source, averaging (+ Reset), smoothing.
// AD §24: extendFromButton() only in the +120 s onClick (EX-1); userAction() only on deliberate clicks/changes (EX-2).

import { html } from '../html.js';
import { sourceLine } from '../sourceline.js';   // ux-spec §3.9.1/§3.9.2
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useStore, services, store } from '../context.js';
import { Button, Msg } from './ui.js';
import { StartButton } from './safety.js';
import { ChainCheck } from './chaincheck.js';   // D-056 (b): each +120 s above −35 is a new start
import { PlotStack } from '../plot/stack.js';
import { FREQ_PRESETS, levelMatchOffset, interpLog } from '../plot/data.js';
import { num, clock, ms as fmtMs } from '../format.js';
import { chClass } from '../state/selectors.js';
import { SnapshotButton, SnapshotChips, snapshotSeries } from './snapshots.js';
import { rampNow } from '../services/ladder.js';
import { predictionKeyFor } from '../services/design.js';
import { legacyDriverId } from '../state/topology.js';
import { engine } from '../services/engine.js';
import { channelCurves } from '../analyze/compute.js';

/**
 * §13.3 Compare overlays on the live TF magnitude (dashed): target, the previous take of a position, the prediction at a
 * position, reference traces. Target / take / prediction are on other scales, so each is level-matched to the live
 * curve over 500 Hz–2 kHz and labelled so; live-TF snapshots share the live scale and are drawn as they are.
 */
export function compareSeries(ev, role, { target = null, take = null, prediction = null } = {}) {
  if (!ev || !ev.magDb || !ev.fHz) return [];
  const out = [];
  const add = (c, id, r, label) => {
    if (!c || !c.x || !c.y) return;
    const off = levelMatchOffset(ev.fHz, ev.magDb, c.x, c.y);
    if (off === null) return;
    // on the live curve's own grid: one shared x array (a union grid would break the coherence fade and dot the overlays)
    out.push({ id, role: r, channelRole: r === 'target' ? 'target' : role, source: 'design', x: ev.fHz, y: Float32Array.from(ev.fHz, (f) => interpLog(c.x, c.y, f) + off), label: `${label} (level-matched)` });
  };
  add(target, 'cmp-target', 'target', 'target');
  add(take, 'cmp-take', 'previous-take', take && take.label ? take.label : 'previous take');
  add(prediction, 'cmp-pred', 'compare', prediction && prediction.label ? prediction.label : 'prediction');
  return out;
}

export const AVERAGING_CHOICES = [1, 2, 4, 8, 16, 'inf'];
export const SMOOTHING_CHOICES = [['live', 'Var'], [1 / 48, '1/48'], [1 / 24, '1/24'], [1 / 12, '1/12'], [1 / 6, '1/6'], [1 / 3, '1/3']];

/** Latest live TF frame (outside the store; ≈ one update per 1.4 s frame). */
export function useLiveTf() {
  const [ev, setEv] = useState(() => (services.liveTf ? services.liveTf.latest() : null));
  useEffect(() => (services.liveTf ? services.liveTf.onTf(setEv) : undefined), []);
  return ev;
}

/** Magnitude / coherence / phase panels from one TF event (role colour = the driver's). */
export function liveTfPanels(ev, role, { phase = true } = {}) {
  if (!ev || !ev.magDb || !ev.fHz) return [];
  const base = { channelRole: role, source: 'live', x: ev.fHz };
  const panels = [{ id: 'ltf-mag', kind: 'mag', height: 5, window: 40, series: [{ ...base, id: 'ltf-m', role: 'average', y: ev.magDb, coherence: ev.coherence || undefined, label: `Live TF ${role}` }] }];
  if (ev.coherence) panels.push({ id: 'ltf-coh', kind: 'coh', height: 1, series: [{ ...base, id: 'ltf-c', role: 'average', y: ev.coherence, label: 'coherence' }] });
  if (phase && ev.phaseDeg) panels.push({ id: 'ltf-ph', kind: 'phase', height: 2, series: [{ ...base, id: 'ltf-p', role: 'average', y: ev.phaseDeg, coherence: ev.coherence || undefined, label: 'phase' }] });
  return panels;
}

export function LiveTfMain() {
  const session = useStore((s) => s.session);
  const lt = useStore((s) => s.liveTf || { phase: 'idle' });
  useStore((s) => `${s.audio.status}|${s.audio.governor.armed}|${!!s.audio.playing}|${!!s.audio.countdown}|${s.ladder?.phase}|${s.ladder?.tick}`);
  const ev = useLiveTf();
  const [tab, setTab] = useState('tf');
  const [showPhase, setShowPhase] = useState(true);
  const [, tick] = useState(0);
  useEffect(() => { if (lt.phase !== 'running') return undefined; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [lt.phase]);
  const chans = session.setup.channels;
  const out = lt.out ?? chans[0]?.out ?? 0;
  const ch = chans.find((c) => c.out === out) || chans[0];
  const role = ch ? ch.role : String(out + 1);
  const running = lt.phase === 'running';
  // E-70: no Extend while chunk A is still ramping up (the engine refuses 'extend-during-ramp'); from the checked program only
  const checkedNow = useStore((s) => s.audio.checked);
  const rampNowV = running ? rampNow(checkedNow, services.audio.nowFrame ? services.audio.nowFrame() : null, store.get().audio.openInfo?.sampleRate || 48000) : null;
  const level = session.setup.levelDbfsRms + (ch?.trimDb || 0);
  const why = running ? 'The live TF is running.' : services.liveTf ? services.liveTf.blockReason(out) : "The live TF engine didn't load. Reload the page (Shift+Reload); if it stays, the banner above says why.";
  // §13.3 Compare ▾ (component state; only the snapshots persist)
  const [cmpOpen, setCmpOpen] = useState(false);
  const [cmp, setCmp] = useState({ target: false, takePos: '', predPos: '', traces: true });
  const traces = useStore((s) => s.traces);
  const designs = useStore((s) => s.designs || {});
  const measSummaries = useStore((s) => s.measurements || {});
  const micCalT = useStore((s) => (s.micCal && s.session && s.micCal.id === s.session.setup.micCalId ? s.micCal : null));
  const did = ch ? (ch.driverId || legacyDriverId(ch)) : null;
  const dr = designs[session.activeDesignId || (session.designIds || [])[0]]?.result || null;
  const positions = [...(session.positions || [])].sort((a, b) => a.order - b.order);
  const [takeCurve, setTakeCurve] = useState(null);
  useEffect(() => {   // the newest usable take of the chosen position, this driver's 1/6-oct curve
    setTakeCurve(null);
    if (!cmp.takePos || !services.db || !ch) return undefined;
    const last = Object.values(measSummaries).filter((m) => m.positionId === cmp.takePos && m.status === 'ok' && m.kind !== 'verify')
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
    if (!last) return undefined;
    let on = true;
    Promise.all([services.db.measurements.get(last.id), engine()]).then(([m, e]) => {
      if (!on || !m || !e || !m.channels) return;
      const c = m.channels.find((x) => (x.driverId && x.driverId === did)) || m.channels.find((x) => x.out === ch.out);
      if (!c) return;
      const fHz = e.display.logGrid(20, 20000, 48);
      try { const cc = channelCurves(e.display, m, c, { fHz, smoothing: '1/6', micCal: micCalT }); if (on) setTakeCurve({ x: fHz, y: cc.magDb, label: `take ${cmp.takePos}` }); } catch { /* no curve */ }
    }).catch(() => {});
    return () => { on = false; };
  }, [cmp.takePos, did, micCalT && micCalT.id, Object.keys(measSummaries).length]);
  const predKey = dr && cmp.predPos ? predictionKeyFor(dr, cmp.predPos, did, ch?.role) : null;
  const prediction = predKey && dr.grid?.f ? { x: dr.grid.f, y: dr.curves.predicted[cmp.predPos][predKey], label: `prediction ${cmp.predPos}` } : null;
  const target = cmp.target && dr?.curves?.target && dr.grid?.f ? { x: dr.grid.f, y: dr.curves.target } : null;
  const panels = useMemo(() => {
    if (tab !== 'tf') return [];
    const p = liveTfPanels(ev, role, { phase: showPhase });
    const snaps = cmp.traces && ev && ev.fHz ? snapshotSeries(traces, 'livetf').map((x) => ({ ...x, x: ev.fHz, y: Float32Array.from(ev.fHz, (f) => interpLog(x.x, x.y, f)) })) : [];
    if (p.length) p[0] = { ...p[0], series: [...p[0].series, ...compareSeries(ev, role, { target, take: takeCurve, prediction }), ...snaps] };
    return p;
  }, [ev, role, showPhase, tab, target, takeCurve, prediction, cmp.traces, traces]);
  const etcPanels = useMemo(() => {
    if (tab !== 'etc' || !ev || !ev.etc) return [];
    const e = ev.etc, x = Float32Array.from(e.db, (_, i) => e.t0Ms + i * e.dtMs);
    return [{ id: 'ltf-etc', kind: 'etc', height: 1, series: [{ id: 'ltf-e', role: 'average', channelRole: role, source: 'live', x, y: e.db, label: `ETC ${role}` }],
      overlays: Number.isFinite(ev.delayMs) ? [{ type: 'vline', x: ev.delayMs, channelRole: role, dash: [3, 3], label: `peak ${fmtMs(ev.delayMs)}` }] : [] }];
  }, [ev, role, tab]);
  const left = running ? Math.max(0, (lt.endsAt - Date.now()) / 1000) : 0;
  const avgLabel = (lt.averaging ?? 4) === 'inf' ? '∞' : `${lt.averaging ?? 4} frames`;
  const delayText = ev && Number.isFinite(ev.bulkDelayMs) ? `${fmtMs(ev.bulkDelayMs)} (${ev.delayFrozen ? 'frozen' : 'tracking'})` : '—';
  return html`<section class="card live-tf" data-testid="live-tf" data-phase=${lt.phase}>
    <div class="plot-title small live-head">
      <b data-tip="term.live-tf" data-term="term.live-tf" tabindex="0">Live TF</b>
      <span class=${`chip ch ${chClass(role)}`}>${ch ? ch.name : role}</span>
      <span class="dim" data-tip="ctl.live-source" tabindex="0">test noise</span>
      <span class="dim" data-tip="term.live-coherence" tabindex="0" data-tip-value=${sourceLine('coherence', { value: ev?.coherenceLabel || null })}>coherence (1.4 s frames)</span>
      <span class="dim" data-tip="ctl.tf-averaging" tabindex="0">avg ${avgLabel}</span>
      <span class="num" data-tip="metric.live-delay" tabindex="0" data-testid="live-delay" data-tip-value=${sourceLine('liveDelay', { value: `delay ${delayText}` })}>delay ${delayText}</span>
      ${ev && Number.isFinite(ev.delayMs) ? html`<${Button} kind="quiet small" tip="ctl.freeze-delay" testid="live-freeze"
        onClick=${() => services.liveTf.freezeDelay(ev.delayFrozen ? null : ev.delayMs)}>${ev.delayFrozen ? 'Unfreeze' : '❄ Freeze'}</${Button}>` : null}
      <span class="spacer"></span>
      <div class="segmented mini" role="group" aria-label="Live view">${[['tf', 'Response'], ['etc', 'IR/ETC']].map(([k, l]) => html`<button type="button" aria-pressed=${tab === k} data-tip="term.live-tf" onClick=${() => { services.liveTf.userAction(); setTab(k); }}>${l}</button>`)}</div>
      ${tab === 'tf' ? html`<button type="button" class="chip-toggle mini" aria-pressed=${showPhase} data-tip="term.live-tf" data-tip-value="Phase panel (P)" onClick=${() => { services.liveTf.userAction(); setShowPhase(!showPhase); }}>Phase</button>` : null}
    </div>
    ${lt.warning ? html`<div class="msg warn" role="alert" data-testid="live-warning"><span class="glyph" aria-hidden="true">!</span>
      <span>No interaction for almost 10 minutes: the live TF stops in ${Math.round((lt.warning.inMs || 30000) / 1000)} s.</span>
      <span class="action"><${Button} kind="small" tip="ctl.live-extend" testid="live-keep" onClick=${() => services.liveTf.userAction()}>Keep running</${Button}></span></div>` : null}
    <div class="plot-area live-plot">${tab === 'tf'
      ? (panels.length ? html`<${PlotStack} panels=${panels} xRange=${FREQ_PRESETS.full} resetRange=${FREQ_PRESETS.full} fade=${true} syncKey="livetf" heading="Live TF" testid="live-tf-plot" />`
        : html`<div class="lane-empty dim small">${running ? 'Collecting the first frames… (≈ 1.4 s each)' : 'Start the live TF to see the response of one driver, updated every frame. It never makes a take.'}</div>`)
      : etcPanels.length ? html`<${PlotStack} panels=${etcPanels} xRange=${[etcPanels[0].series[0].x[0], etcPanels[0].series[0].x.at(-1)]} xKind="time" fade=${false} heading="ETC" testid="live-etc-plot" />`
        : html`<div class="lane-empty dim small">No impulse response yet.</div>`}</div>
    <div class="row start-row live-controls">
      ${running ? null : html`<${StartButton} tip="term.live-tf" label=${html`Live TF · ${ch ? ch.name : role} · <span class="num">${num(level, 0)}</span> dBFS · <span class="num">120</span> s`}
        reason=${why} testid="live-start" chainOuts=${[out]} value=${`Periodic pink on channel ${out + 1} only, ${num(level, 1)} dBFS RMS, stops by itself after 120 s`}
        run=${async () => { const r = await services.liveTf.start(out); if (!r.ok) store.set((s) => ({ ...s, liveTf: { ...(s.liveTf || {}), error: r.reason } })); }} />`}
      <${SnapshotButton} mode="livetf" label="Snapshot" ev=${() => ev} why=${ev && ev.magDb ? null : 'No live response yet: start the live TF first.'}
        source=${{ layer: 'tf', driverId: did, out, averaging: String(lt.averaging ?? 4) }} onClick=${() => services.liveTf && services.liveTf.userAction()} />
      <${Button} kind="quiet small" tip="term.reference-trace" testid="live-compare" aria-expanded=${cmpOpen}
        onClick=${() => { services.liveTf && services.liveTf.userAction(); setCmpOpen(!cmpOpen); }}>Compare ▾</${Button}>
      ${running ? html`<${Button} kind="" tip="ctl.live-extend" testid="live-extend"
        disabled=${rampNowV ? `Wait until the level has ramped up (${Math.ceil(rampNowV.leftS)} s).` : false} onClick=${(e) => { Promise.resolve(services.liveTf.extendFromButton(e)).then((r) => { if (!r.ok) store.set((s) => ({ ...s, liveTf: { ...(s.liveTf || {}), error: r.reason } })); }); }}>+120 s</${Button}><${ChainCheck} outs=${[out]} testid="live-extend-chain" />
        <span class="num small" data-testid="live-status"><span data-tip="metric.live-frames" tabindex="0" data-testid="live-frames" data-tip-value=${sourceLine('liveFrames', { value: `${ev && Number.isFinite(ev.nEff) ? Math.floor(ev.nEff) : 0} frames averaged` })}>frame ${ev && Number.isFinite(ev.nEff) ? Math.floor(ev.nEff) : 0}</span> · <span data-tip="metric.time-left" tabindex="0" data-tip-value=${`${clock(left)} left until the live TF stops by itself (+120 s extends it).`}>${clock(left)} left</span></span>` : null}
      ${!running && lt.stopReason ? html`<span class="dim small" data-testid="live-stopped">${lt.stopReason === 'level-change'
        ? html`Stopped: level changed to <span class="num">${Number.isFinite(lt.stopLevelDbfs) ? num(lt.stopLevelDbfs, 1) : '—'}</span> dBFS. Start again to continue.`
        : STOP_TEXT[lt.stopReason] || 'Stopped.'}</span>` : null}
    </div>
    ${cmpOpen ? html`<div class="row small live-compare" role="group" aria-label="Compare" data-testid="live-compare-row">
      <label data-tip="term.reference-trace"><input type="checkbox" checked=${cmp.target} disabled=${!dr} onChange=${(e) => setCmp((c0) => ({ ...c0, target: e.target.checked }))} /> target</label>
      <label data-tip="term.reference-trace">previous take of <select class="select slim" aria-label="Previous take of position" value=${cmp.takePos} onChange=${(e) => setCmp((c0) => ({ ...c0, takePos: e.target.value }))}>
        <option value="">—</option>${positions.map((p) => html`<option value=${p.id}>${p.id}${p.label ? ` ${p.label}` : ''}</option>`)}</select></label>
      <label data-tip="term.reference-trace">prediction at <select class="select slim" aria-label="Prediction at position" value=${cmp.predPos} disabled=${!dr} onChange=${(e) => setCmp((c0) => ({ ...c0, predPos: e.target.value }))}>
        <option value="">—</option>${positions.map((p) => html`<option value=${p.id}>${p.id}</option>`)}</select></label>
      <label data-tip="term.reference-trace"><input type="checkbox" checked=${cmp.traces} onChange=${(e) => setCmp((c0) => ({ ...c0, traces: e.target.checked }))} /> reference traces</label>
      <span class="dim">target, take and prediction are level-matched at 500 Hz–2 kHz${cmp.predPos && !prediction ? ' · no prediction for this driver at that position' : ''}</span>
    </div>` : null}
    <${SnapshotChips} mode="livetf" liveCalibrated=${!!(ev && ev.calibrated)} />
    ${lt.error ? html`<${Msg} kind="error" text=${lt.error} fix="Check the ladder and that nothing else plays, then start again." />` : null}
  </section>`;
}

const STOP_TEXT = {
  ended: 'Ended after 120 s. Start again, or press +120 s while it runs to continue.',
  inactivity: 'Stopped after 10 minutes without interaction.',
  user: 'Stopped.',
  stopped: 'Stopped.',
  error: 'Stopped by an error.',
};

/** Inspector in Live mode: source driver, averaging (+ Reset), smoothing. Every change is a deliberate action (EX-2). */
export function LiveTfInspector() {
  const session = useStore((s) => s.session);
  const lt = useStore((s) => s.liveTf || { phase: 'idle' });
  const chans = session.setup.channels;
  const running = lt.phase === 'running';
  const avg = lt.averaging ?? 4, sm = lt.smoothing ?? 'live';
  const setSource = (o) => store.set((s) => ({ ...s, liveTf: { ...(s.liveTf || {}), out: o } }));
  return html`<div class="section-title">Live TF</div>
    <div class="param-row" data-tip="ctl.live-source"><span class="k">Source</span><span class="mod-dot-spacer"></span>
      <select class="select slim" aria-label="Live TF source" data-tip="ctl.live-source" value=${String(lt.out ?? chans[0]?.out ?? 0)} disabled=${running}
        onChange=${(e) => setSource(Number(e.target.value))}>${chans.map((c) => html`<option value=${c.out}>Driver ${c.name}</option>`)}</select></div>
    <div class="param-row dim small" data-tip="ctl.live-source"><span class="k">Reference</span><span class="mod-dot-spacer"></span><span>test noise · <span class="dim" data-tip="ctl.live-source" data-tip-value="Programme as the reference needs clock tracking between two inputs (later).">programme — later</span></span></div>
    <div class="param-row" data-tip="ctl.tf-averaging"><span class="k">Averaging</span><span class="mod-dot-spacer"></span>
      <div class="segmented mini" role="group" aria-label="Averaging">${AVERAGING_CHOICES.map((v) => html`<button type="button" aria-pressed=${avg === v} data-tip="ctl.tf-averaging"
        onClick=${() => services.liveTf.setAveraging(v)}>${v === 'inf' ? '∞' : v}</button>`)}</div></div>
    <div class="param-row"><span class="k"></span><span class="mod-dot-spacer"></span>
      <${Button} kind="small" tip="ctl.tf-averaging" testid="live-reset-avg" disabled=${running ? false : 'Starts with the live TF.'} onClick=${() => services.liveTf.resetAveraging()}>Reset averaging</${Button}></div>
    ${avg === 'inf' ? html`<p class="dim small panel-pad">∞: changes and steps are not forgotten — reset after moving anything.</p>` : null}
    <div class="param-row" data-tip="term.smoothing"><span class="k">Smoothing</span><span class="mod-dot-spacer"></span>
      <select class="select slim" aria-label="Live TF smoothing" data-tip="term.smoothing" value=${String(sm)}
        onChange=${(e) => services.liveTf.setSmoothing(e.target.value === 'live' ? 'live' : Number(e.target.value))}>${SMOOTHING_CHOICES.map(([v, l]) => html`<option value=${String(v)}>${l}</option>`)}</select></div>`;
}
