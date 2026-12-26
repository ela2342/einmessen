// Step 4 — Design (ux-spec §1.7): variant cards (latency, pre-ringing, max cut, cut-only, fit), compare (Shift+click),
// target + predicted response plot, numeric parameter form with "modified from default" dots, metrics.
// Plot series from a DesignResult are `source: 'design'`: already calibrated, never passed through applyCal (D-019).
import { html } from '../html.js';
import { sourceLine } from '../sourceline.js';   // ux-spec §3.9.1/§3.9.2
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useStore, services, store, setUi } from '../context.js';
import { Button, KV, Empty, Msg, PLOT_CAPTIONS } from '../components/ui.js';
import { PlotStack, RangePresets } from '../plot/stack.js';
import { FREQ_PRESETS, fitWindow } from '../plot/data.js';
import { activeMeasurements, takeNotes, chainGainNoteText } from '../state/takes.js';
import { UNCALIBRATED_TEXT, DESIGNED_UNCALIBRATED_TEXT } from '../issue-texts.js';
import { num, ms as fmtMs, freq, freqRange, int, tidyNumbers } from '../format.js';
import { TEMPLATES, TEMPLATE_LABELS, LIVE_BUDGET_MS, modifiedPaths, preRingSummary, deepMerge, issueText, resultNaming, legacyAlignmentKeys, unmatchedAlignment, alignableDrivers, variantSubtitle, averagingSummary, fitRange } from '../services/design.js';

const setDesignUi = (patch) => store.set((s) => ({ ...s, design: { ...s.design, ...patch } }));
const get = (o, path) => path.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);

/** Max cut of the correction curves: deepest attenuation with its frequency. */
function maxCut(result) {
  const f = result?.grid?.f, c = result?.curves?.correction;
  if (!f || !c) return null;
  let best = null;
  for (const [role, arr] of Object.entries(c)) for (let i = 0; i < arr.length; i++) if (!best || arr[i] < best.db) best = { role, db: arr[i], f: f[i] };
  return best;
}
/** Fit: range of predictedMinusTarget within the main correction range (null until the design delivers it). */
function maxGain(result) {
  const g = result?.checks?.maxGainDb;
  if (!g) return null;
  let best = null;
  for (const [role, v] of Object.entries(g)) if (!best || v > best.db) best = { role, db: v, f: result.checks.maxGainAtHz?.[role] };
  return best;
}

/** #27 (ux-spec v1.194): a chain-gain note for every active take, as a design issue line (info; the take is used). */
function chainGainIssues(session) {
  const ms = store.get().measurements;
  return Object.values(activeMeasurements(session, ms)).flatMap((m) => takeNotes(session, m).map((n) => chainGainNoteText(n, session)).filter(Boolean).map((t) => `chain-gain-changed-since-take: ${m.positionId}: ${t}`));
}

/** Context for the §6.2 issue templates: driver id → name, rate, trim, max gain. */
function issueCtx(session, r) {
  const nameOf = resultNaming(r, session).name;
  const mg = r ? maxGain(r) : null;
  const mc = store.get().micCal;   // ux-spec v1.199: a cal id → its name as Setup shows it (only the loaded one is known)
  const calName = (id) => (mc && mc.id === id ? mc.name || (mc.serial ? `mic ${mc.serial}` : null) : null);
  // UX (v1.199 nit): the speaker card's name when all of the component's drivers sit in one speaker; else driver names
  const sps = (r?.params?.topology || session?.setup?.topology)?.speakers || [];
  const speakerName = (ids) => { const sp = sps.find((x) => ids.every((id) => (x.drivers || []).includes(id))); return sp ? sp.name || null : null; };
  return { nameOf, calName, speakerName, fs: r?.filters?.[0]?.sampleRate || session?.setup?.sampleRate || 48000, trimDb: r?.checks?.cutOnlyTrimDb, maxGain: mg ? { db: mg.db, f: mg.f } : null };
}
const SEV_GLYPH = { error: '✕', warning: '!', info: 'ⓘ' };
const SEV_CLASS = { error: 'vc-err', warning: 'vc-warn', info: 'vc-info' };

/** §6.2 actions only navigate or open an inspector group. */
export function runIssueAction(a) {
  const disc = store.get().ui.disclosures;
  const open = (k) => setUi({ disclosures: { ...disc, [k]: true }, inspectorCollapsed: false, inspectorOpen: true });
  if (a.kind === 'manual-alignment') open('design.Manual alignment');
  else if (a.kind === 'rolloff') open('design.LF phase correction');
  else if (a.kind === 'filter-settings') open('design.Filter');
  else if (a.kind === 'setup-driver' || a.kind === 'setup-speakers') { setUi({ disclosures: { ...disc, 'setup.channels': true }, setupFocus: 'channels' }); location.hash = '#/setup'; }
  else if (a.kind === 'measure') location.hash = '#/measure';
  else if (a.kind === 'analyze') location.hash = '#/analyze';   // F-87a makeup-implausible
  else if (a.kind === 'load-cal') { setUi({ disclosures: { ...disc, 'setup.mic': true }, setupFocus: 'mic' }); location.hash = '#/setup'; }
}

function VariantCard({ v, selected, compare }) {
  const status = useStore((s) => s.design.variants[v.id]);
  const stale = services.design.isStale(v.id);
  const r = v.result;
  const session = useStore((s) => s.session);
  const ictx = issueCtx(session, r), nm = resultNaming(r, session).name;
  const pr = preRingSummary(r);
  const mc = maxCut(r), mg = maxGain(r), fit = fitRange(r);
  const pass = r?.checks?.cutOnlyPass;
  const lat = r ? (typeof r.latencyMs === 'object' ? r.latencyMs : null) : null;
  const latMax = r ? (r.latencyMaxMs ?? (typeof r.latencyMs === 'number' ? r.latencyMs : null)) : null;
  const overBudget = v.latencyBudgetMs && latMax !== null && latMax > v.latencyBudgetMs;
  const taps = r?.filters?.[0]?.lengthSamples;
  const click = (e) => { if (e.shiftKey && !selected) setDesignUi({ compareId: compare ? null : v.id }); else setDesignUi({ selectedId: v.id, compareId: null }); };
  return html`<button type="button" class=${`variant-card${selected ? ' selected' : ''}${compare ? ' compare' : ''}${stale ? ' stale' : ''}`} onClick=${click}
    data-tip="term.variant" data-tip-value=${'Click: select. Shift+click: compare with the selected variant.'} data-testid=${`variant-${v.template}`}>
    <div class="vc-head"><span class="vc-title">${v.label}</span>${(() => { const sub = variantSubtitle(v.template, r); return html`<span class="vc-sub dim">${sub.text}${sub.warn ? html` <span class="warn-glyph" aria-label="changed by the design">!</span>` : null}</span>`; })()}
      ${compare ? html`<span class="status none">B</span>` : null}</div>
    ${status?.status === 'running' ? html`<div class="vc-busy"><span class="spinner"></span> computing…</div>` : null}
    ${status?.status === 'queued' ? html`<div class="vc-busy dim">queued until output ends</div>` : null}
    ${status?.status === 'error' ? html`<div class="vc-err" data-tip="ctl.design-warning" tabindex="0" data-tip-value=${`${issueText(status.error).code || 'error'}: ${status.error}`}>✕ ${issueText(status.error, ictx).text}</div>` : null}
    ${!session.setup.micCalId ? html`<div class="vc-warn" data-tip="term.uncalibrated" tabindex="0" data-tip-value=${UNCALIBRATED_TEXT} data-testid="vc-uncalibrated">! uncalibrated</div>` : null}
    ${stale ? html`<div class="status stale">↻ Out of date — recomputing</div>` : null}
    ${r ? html`<div class="vc-grid">
      <span class="k" data-tip="metric.latency">Latency</span>
      <span class="v num" data-tip="metric.latency" data-tip-value=${sourceLine('latency', { value: lat ? Object.entries(lat).map(([k, x]) => `${nm(k)} ${num(x, 2)} ms`).join(' · ') : null })}>${latMax !== null ? fmtMs(latMax) : '—'}${overBudget ? html` <span class="warn-glyph">!</span>` : ''}</span>
      <span class="k" data-tip="metric.pre-ringing">Pre-ring</span>
      <span class="v num" data-tip="metric.pre-ringing" data-tip-value=${pr ? sourceLine('preRing', { value: `${nm(pr.role)}: −30 ms ${num(pr.preEnergy30msDb, 1)} dB, −5 ms ${num(pr.preEnergy5msDb, 1)} dB, peak ${num(pr.prePeakDb, 1)} dB, onset ${num(pr.onsetMs, 1)} ms` }) : 'not computed yet'}>
        ${pr ? (Number.isFinite(pr.preEnergy30msDb) ? `${num(pr.preEnergy30msDb, 0)} dB · ${Math.abs(pr.onsetMs) < 2 ? 'none' : fmtMs(Math.abs(pr.onsetMs))}` : `none · ${Math.abs(pr.onsetMs) < 2 ? 'none (< 2 ms)' : fmtMs(Math.abs(pr.onsetMs))}`) : '—'}</span>
      <span class="k" data-tip="metric.max-cut">Max cut</span>
      <span class="v num" data-tip="metric.max-cut" data-tip-value=${mc ? sourceLine('maxCutGain', { value: `${num(mc.db, 2)} dB at ${freq(mc.f)} (${nm(mc.role)})` }) : undefined}>${mc ? html`${num(mc.db, 1)} dB <span class="dim">@ ${freq(mc.f)}</span>` : '—'}</span>
      <span class="k" data-tip="metric.max-gain">Max gain</span>
      <span class=${`v num ${pass ? 'ok' : 'err'}`} data-tip="metric.max-gain" data-tip-value=${mg ? sourceLine('maxCutGain', { value: `${num(mg.db, 3)} dB (${nm(mg.role)}${mg.f ? ` @ ${freq(mg.f)}` : ''}), checked on the float32 taps too` }) : undefined}>
        ${mg ? html`${num(mg.db, 2)} ${pass ? '✓ cut only' : '✕ export blocked'}` : '—'}</span>
      <span class="k" data-tip="metric.fit">Fit</span>
      <span class="v num" data-tip="metric.fit" data-tip-value=${fit ? sourceLine('fit', { value: `±${num((fit.mx - fit.mn) / 2, 2)} dB in ${freqRange(fit.lo, fit.hi)}` }) : undefined}>${fit ? html`±${num((fit.mx - fit.mn) / 2, 1)} dB <span class="dim">(${freqRange(fit.lo, fit.hi)})</span>` : '—'}</span>
      <span class="k" data-tip="term.taps">Taps</span><span class="v num" data-tip="term.taps" data-tip-value=${taps ? sourceLine('taps', { value: `${int(taps)} taps` }) : undefined}>${taps ? int(taps) : '—'}</span>
    </div>
    ${overBudget ? html`<div class="vc-warn">! ${num(latMax, 1)} ms > ${v.latencyBudgetMs} ms live budget</div>` : null}
    ${pass === false ? html`<div class="vc-err">✕ Internal error: the cut-only check failed. Export is blocked. This is a bug, not a setting.</div>` : null}
    ${[...unmatchedAlignment(services.design.currentParams(v.id)), ...chainGainIssues(session), ...(r.warnings || [])].map((w) => { const it = issueText(w, ictx); return html`<div class=${SEV_CLASS[it.sev] || 'vc-warn'} data-tip="ctl.design-warning" tabindex="0" data-tip-value=${it.short ? `${it.text} (${it.code}: ${w})` : `${it.code}: ${w}`} data-code=${it.code}>${SEV_GLYPH[it.sev] || '!'} ${it.short || it.text}</div>`; })}` : status?.status !== 'running' ? html`<div class="dim small">Not computed yet.</div>` : null}
  </button>`;
}

function VariantRail() {
  const session = useStore((s) => s.session);
  const designs = useStore((s) => s.designs || {});
  const sel = useStore((s) => s.design.selectedId);
  const cmp = useStore((s) => s.design.compareId);
  const [tpl, setTpl] = useState('dj-lowlatency');
  const list = (session.designIds || []).map((id) => designs[id]).filter(Boolean);
  const selected = designs[sel];
  return html`<div class="section-title">Variants</div>
    <div class="variant-list">${list.map((v) => html`<${VariantCard} key=${v.id} v=${v} selected=${v.id === sel} compare=${v.id === cmp} />`)}</div>
    <div class="panel-pad variant-actions">
      <select class="select slim" value=${tpl} onChange=${(e) => setTpl(e.target.value)} aria-label="Template" data-tip="ctl.variant-template">
        ${TEMPLATES.map((t) => html`<option value=${t}>${TEMPLATE_LABELS[t].label}</option>`)}</select>
      <${Button} kind="small" tip="ctl.variant-new" onClick=${() => services.design.addVariant(tpl)}>+ New</${Button}>
      <${Button} kind="small" tip="ctl.variant-duplicate" disabled=${selected ? false : 'Select a variant first.'} onClick=${() => services.design.addVariant(selected.template, { from: selected })}>⧉ Duplicate</${Button}>
      <${Button} kind="small quiet" tip="ctl.variant-delete" disabled=${selected ? false : 'Select a variant first.'} onClick=${() => services.design.removeVariant(sel)}>Delete</${Button}>
    </div>
    <p class="panel-pad dim small">Shift+click a second card to compare.</p>`;
}

/** DesignResult.validFromHz and the curves are keyed by driver id (architecture §11.2, B'); pre-B' results keyed by role are
 * still looked up via params.channels (role → driverId/out). */
export function validFromFor(r, role) {
  const v = r?.validFromHz;
  if (!v || typeof v !== 'object') return undefined;
  if (Number.isFinite(v[role])) return v[role];
  const ch = (r.params?.channels || []).find((c) => c.role === role);
  const k = ch ? String(ch.driverId ?? ch.out) : null;
  return k !== null && Number.isFinite(v[k]) ? v[k] : undefined;
}

/** Main panel "Target & correction (per channel)" (UX D2): target, measured before (40 %), corrected, compare dashed. */
function targetPanels(r, rB, session) {
  if (!r?.grid?.f) return [];
  const f = r.grid.f, c = r.curves || {};
  const A = resultNaming(r, session), B = resultNaming(rB, session);   // keys = driver ids: label + colour from the topology
  const s = [];
  if (c.target) s.push({ id: 'target', role: 'target', channelRole: 'target', source: 'design', x: f, y: c.target });
  for (const [k, y] of Object.entries(c.measured || {})) s.push({ id: `m-${k}`, role: 'before', channelRole: A.colourKey(k), source: 'design', x: f, y, label: `${A.name(k)} before`, validFromHz: validFromFor(r, k) });
  for (const [k, y] of Object.entries(c.correction || {})) s.push({ id: `c-${k}`, role: 'average', channelRole: A.colourKey(k), source: 'design', x: f, y: Float32Array.from(y, (v, i) => v + (c.measured?.[k]?.[i] ?? 0)), label: `${A.name(k)} corrected`, validFromHz: validFromFor(r, k) });
  if (rB?.curves?.correction && rB.grid?.f) for (const [k, y] of Object.entries(rB.curves.correction)) s.push({ id: `cB-${k}`, role: 'compare', channelRole: B.colourKey(k), compare: true, source: 'design', x: rB.grid.f, y: Float32Array.from(y, (v, i) => v + (rB.curves.measured?.[k]?.[i] ?? 0)), label: `B ${B.name(k)} corrected` });
  return [{ id: 'target', kind: 'mag', height: 1, series: s, overlays: designOverlays(r) }];
}

/** Prediction panel "Prediction (summed per input)": per-position thin, predicted average bold, target dashed. */
function predictionPanels(r, rB, showBefore, windowDb = null, session = null) {
  if (!r?.grid?.f) return [];
  const f = r.grid.f, c = r.curves || {};
  const A = resultNaming(r, session);   // prediction keys = input ids (pre-topology: 'L+Sub'); before = driver ids
  const s = [];
  if (c.target) s.push({ id: 'p-target', role: 'target', channelRole: 'target', source: 'design', x: f, y: c.target });
  if (c.predicted) for (const [pos, pairs] of Object.entries(c.predicted)) for (const [pair, y] of Object.entries(pairs)) s.push({ id: `pp-${pos}-${pair}`, role: 'position', channelRole: A.colourKey(pair), positionId: `${pos} ${A.name(pair)}`, source: 'design', x: f, y, validFromHz: validFromFor(r, A.colourKey(pair)) });
  if (c.predictedAverage) s.push({ id: 'pavg', role: 'prediction', channelRole: 'sum', source: 'design', x: f, y: c.predictedAverage, label: 'Predicted avg' });
  if (showBefore) for (const [k, y] of Object.entries(c.measured || {})) s.push({ id: `pm-${k}`, role: 'before', channelRole: A.colourKey(k), source: 'design', x: f, y, label: `${A.name(k)} before`, validFromHz: validFromFor(r, k) });
  if (rB?.curves?.predictedAverage && rB.grid?.f) s.push({ id: 'pavgB', role: 'compare', channelRole: 'sum', source: 'design', x: rB.grid.f, y: rB.curves.predictedAverage, label: 'B predicted avg' });
  // UX: fit around data + target (≥ 20 dB, 5 dB steps), from all series of the panel → stable while toggling traces
  let yRange = fitWindow(s.map((x) => x.y), { xs: f, xRange: [20, 20000] }) || undefined;
  if (yRange && windowDb) yRange = [yRange[1] - windowDb, yRange[1]];   // UX P1: fixed 20/30/50 dB window from the fitted top
  return s.length > 1 ? [{ id: 'pred', kind: 'mag', height: 1, series: s, yRange }] : [];
}

/** UX D3 (P0): correction ranges as translucent bands (held regions hatched), static crossover and sub HP markers. */
function designOverlays(r) {
  const p = r.params || {}, o = [];
  const hasSub = (p.channels || []).some((c) => c.kind === 'sub');
  // driver id of a params channel: the params' topology driver at that output (B': legacy drv-{out+1}), else the role
  const idOf = (c) => ((p.topology?.drivers || []).find((d) => d.out === c.out) || {}).id || c.driverId || c.role;
  // UX S1: per channel an 8 px strip at the bottom (correction range solid, held parts hatched); full height only on focus
  (p.channels || []).forEach((c, row) => {
    const k = idOf(c);
    const lohi = (p.correction?.bandsHz && (p.correction.bandsHz[k] || p.correction.bandsHz[String(c.out)])) || (c.kind === 'sub' ? p.correction?.bandsHz?.sub : p.correction?.bandsHz?.main);
    if (!lohi) return;
    o.push({ type: 'xstrip', x0: lohi[0], x1: lohi[1], channelRole: k, row });
    o.push({ type: 'xstrip', x0: 10, x1: lohi[0], channelRole: k, row, hatch: true });
    o.push({ type: 'xstrip', x0: lohi[1], x1: 24000, channelRole: k, row, hatch: true });
  });
  if (p.crossover?.fcHz) o.push({ type: 'vline', x: p.crossover.fcHz, dash: [4, 3], label: `L-R${p.crossover.order ?? 4} ${p.crossover.fcHz} Hz` });
  if (p.subHighpass?.fcHz && hasSub) o.push({ type: 'vline', x: p.subHighpass.fcHz, dash: [2, 3], label: `HP L-R${p.subHighpass.order ?? 8} ${p.subHighpass.fcHz} Hz` });
  return o;
}

function DesignMain() {
  const session = useStore((s) => s.session);
  const measurements = useStore((s) => s.measurements);
  const designs = useStore((s) => s.designs || {});
  const sel = useStore((s) => s.design.selectedId);
  const cmp = useStore((s) => s.design.compareId);
  const status = useStore((s) => s.design.variants[sel]?.status);
  const worker = useStore((s) => s.design.workerStatus);
  const playing = useStore((s) => !!s.audio.playing);
  const learning = useStore((s) => !!s.ui.learning);
  const [range, setRange] = useState({ k: 'full', r: FREQ_PRESETS.full });
  // D-048: Design computes from 1 usable position on (few-positions / positions-recommended come from the design).
  // Usable = the active take of an included position, ok (unverified takes are used too: owner, 2026-12-26).
  const act = Object.values(activeMeasurements(session, measurements)).filter((m) => m.status === 'ok' && session.positions.some((p) => p.id === m.positionId && !p.excluded));
  const n = act.length;
  const presetsLoaded = useStore((s) => !!s.design.presets);
  useEffect(() => { if (n >= 1 && !playing) services.design.getPresets().then(() => services.design.ensureDefaults()).then(() => { const ids = store.get().session.designIds; if (!store.get().design.selectedId && ids.length) setDesignUi({ selectedId: ids[0] }); })
    .catch((e) => store.set((s) => ({ ...s, ui: { ...s.ui, banner: { kind: 'error', text: `DSP engine failed to load: ${e.message}. Reload. If you're offline and Pyodide isn't bundled locally, connect once and reload.` } } }))); }, [n, playing]);
  useEffect(() => {   // compute variants that have no result yet (never while output plays)
    if (playing || n < 1) return;
    for (const id of session.designIds || []) {
      const v = designs[id], st = store.get().design.variants[id]?.status;
      if (v && (!v.result || services.design.isStale(id)) && st !== 'running' && st !== 'queued' && st !== 'error') services.design.runVariant(id);
    }
  }, [playing, n, presetsLoaded, (session.designIds || []).join(','), Object.keys(measurements).join(',')]);
  const r = designs[sel]?.result, rB = cmp ? designs[cmp]?.result : null;
  const [showBefore, setShowBefore] = useState(false);
  const tPanels = useMemo(() => targetPanels(r, rB, session), [r, rB, session]);
  const [predWin, setPredWin] = useState(null);   // null = auto-fit
  const pPanels = useMemo(() => predictionPanels(r, rB, showBefore, predWin, session), [r, rB, showBefore, predWin, session]);
  // §15.3: below 700 px tall the two plots become tabs instead of two squeezed stacks
  const short = useStore((s) => (s.ui.vh ?? (typeof window !== 'undefined' ? window.innerHeight : 900)) < 700);
  const [plotTab, setPlotTab] = useState('target');
  if (n < 1) {   // ux-spec §6.1 (D-047/D-048): only when no usable take is left
    return html`<${Empty} icon="◇" line=${'No usable measurement yet. Measure at least one position (5–7 recommended).'}
      action=${html`<${Button} kind="primary" tip="nav.measure" onClick=${() => { location.hash = '#/measure'; }}>Go to Measure</${Button}>`} />`;
  }
  if (worker && worker.startsWith('loading')) {
    return html`<${Empty} icon="◌" line="Loading the DSP engine (Python in the browser)…" />`;
  }
  if (!sel || !designs[sel]) return html`<${Empty} icon="◇" line="Select a variant on the left." />`;
  const uncal = !session.setup.micCalId;
  const v = designs[sel];
  return html`<div class="design">
    <div class="plot-toolbar">
      <span class="card-title">${v.label}${rB ? html` <span class="dim">vs</span> ${designs[cmp].label} <span class="dim">(dashed)</span>` : null}</span>
      <${RangePresets} value=${range.k} onChange=${(k, rr) => setRange({ k, r: rr })} />
      <span class="spacer"></span>
      <span class="dim small" data-tip="metric.measured-design-window" tabindex="0" data-testid="design-basis">before = measured as the design uses it (IR window −20…+500 ms)</span>
      ${uncal ? html`<span class="status warn" data-tip="term.uncalibrated" tabindex="0">! uncalibrated</span>` : null}
    </div>
    ${uncal ? html`<p class="small dim" data-tip="term.uncalibrated" tabindex="0" data-testid="designed-uncalibrated">${DESIGNED_UNCALIBRATED_TEXT}</p>` : null}
    ${status === 'error' ? (() => {
      const err = store.get().design.variants[sel].error, it = issueText(err, issueCtx(session, null));
      return html`<${Msg} kind="error" text=${it.code && it.text && !/^Design message/.test(it.text) ? it.text : `${it.text} ${tidyNumbers(err)}`}
        fix=${it.action ? null : 'Check the parameters; if the DSP engine failed to load, reload the page.'}
        action=${it.action ? html`<${Button} kind="small" tip=${it.action.kind === 'manual-alignment' ? 'ctl.manual-alignment' : 'ctl.design-warning'} value=${it.action.kind === 'rolloff' ? ROLLOFF_PROFILE_TEXT : undefined} testid=${it.action.kind === 'manual-alignment' ? 'open-manual-alignment' : `issue-action-${it.action.kind}`}
          onClick=${() => runIssueAction(it.action)}>${it.action.label}</${Button}>` : null} />`;
    })() : null}
    ${r ? (() => {   // §6.2 actions for the selected variant's warnings (the card itself is a button, so they live here)
      const acts = []; const seen = new Set();
      for (const w of [...unmatchedAlignment(services.design.currentParams(sel)), ...(r.warnings || [])]) { const it = issueText(w, issueCtx(session, r)); if (it.action && !seen.has(it.action.kind + it.action.label)) { seen.add(it.action.kind + it.action.label); acts.push(it); } }
      return acts.length ? html`<div class="issue-actions small" data-testid="issue-actions">${acts.map((it) => html`<span class="issue-action"><span class=${it.sev === 'error' ? 'err' : 'warn'}>${SEV_GLYPH[it.sev]}</span> ${it.text}
        <${Button} kind="quiet small" tip="ctl.design-warning" value=${it.action.kind === 'rolloff' ? ROLLOFF_PROFILE_TEXT : `${it.code}: ${it.raw}`} testid=${`issue-action-${it.action.kind}`} onClick=${() => runIssueAction(it.action)}>${it.action.label}</${Button}></span>`)}</div>` : null;
    })() : null}
    ${learning ? html`<div class="learn-caption"><div><b>Target:</b> ${PLOT_CAPTIONS.mag}</div><div><b>Prediction:</b> ${PLOT_CAPTIONS.prediction}</div></div>` : null}
    ${r ? (() => {
      const tabs = short && pPanels.length, showT = !tabs || plotTab !== 'prediction', showP = pPanels.length && (!tabs || plotTab === 'prediction');
      const predCtl = html`<label class="small" data-tip="ctl.show-before"><input type="checkbox" checked=${showBefore} onChange=${(e) => setShowBefore(e.target.checked)} /> measured before</label>
        <div class="segmented mini" role="group" aria-label="Prediction y range">${[[null, 'Fit'], [20, '20'], [30, '30'], [50, '50 dB']].map(([v, l]) => html`<button type="button"
          aria-pressed=${predWin === v} data-tip="ctl.y-window" data-tip-value=${v ? `Fixed ${v} dB window` : 'Fit to data and target (≥ 20 dB, 5 dB steps)'} onClick=${() => setPredWin(v)}>${l}</button>`)}</div>`;
      return html`<div class=${`design-plots${tabs ? ' tabbed' : ''}`}>
      ${tabs ? html`<div class="plot-title small">
        <div class="segmented mini" role="tablist" aria-label="Design plots" data-testid="design-plot-tabs">
          <button type="button" role="tab" aria-selected=${showT} aria-pressed=${showT} data-tip="term.correction-range" onClick=${() => setPlotTab('target')}>Target & correction</button>
          <button type="button" role="tab" aria-selected=${!showT} aria-pressed=${!showT} data-tip="term.prediction" onClick=${() => setPlotTab('prediction')}>Prediction</button></div>
        <span class="dim">${showT ? '(per channel)' : '(summed per input, e.g. L+Sub)'}</span>${showT ? null : predCtl}</div>`
      : html`<div class="plot-title small"><b data-tip="term.correction-range" tabindex="0">Target & correction</b> <span class="dim">(per channel)</span></div>`}
      ${showT ? html`<div class="plot-area"><${PlotStack} key="t" panels=${tPanels} xRange=${range.r} resetRange=${FREQ_PRESETS[range.k] || FREQ_PRESETS.full} syncKey="design"
        onXRange=${(rr) => setRange({ k: null, r: rr })} fade=${false} computing=${status === 'running'} stale=${services.design.isStale(sel)} heading="Target and correction" testid="design-plot" /></div>` : null}
      ${showP && !tabs ? html`<div class="plot-title small"><b data-tip="term.prediction" tabindex="0">Prediction</b> <span class="dim">(summed per input, e.g. L+Sub)</span>
        ${predCtl}</div>` : null}
      ${showP ? html`<div class="plot-area"><${PlotStack} key="p" panels=${pPanels} xRange=${range.r} resetRange=${FREQ_PRESETS[range.k] || FREQ_PRESETS.full} syncKey="design"
        onXRange=${(rr) => setRange({ k: null, r: rr })} fade=${false} computing=${status === 'running'} heading="Prediction" testid="design-prediction" /></div>` : null}
    </div>`;
    })() : html`<${Empty} icon="◌" line=${status === 'running' ? 'Computing…' : 'Not computed yet.'} />`}
  </div>`;
}

// ---------------------------------------------------------------------------------------------------- inspector

/** ux-spec §3.10 (8): Learning captions for the inspector groups, each ending in what's safe. */
const GROUP_CAPTIONS = {
  Target: 'The sound you\'re aiming for. The defaults are a safe start.',
  Averaging: 'Which positions count, and whether the bass comes from the seats right around the head. Safe to leave as is.',
  Smoothing: 'How much detail the correction follows: fine in the bass, broad up high. Safe to leave as is.',
  Correction: 'Where and how strongly each speaker is corrected; it only ever cuts. Safe to leave as is.',
  Crossover: 'How neighbouring speakers hand over to each other. Change it only to match your speakers.',
  Sub: 'The sub\'s protection filter and its timing against the tops; einmessen finds the timing itself. Safe on auto.',
  'LF phase correction': 'Makes the deepest bass arrive on time with the rest, at the cost of latency and some pre-ringing in the deepest bass. On in the DJ variant if the sub\'s roll-off check passes.',
  Filter: 'How long the filters are and how much delay they add. Each variant\'s default fits its use.',
  Metrics: 'Numbers that describe the result. Hover any of them to see what\'s good.',
};
/** ux-spec §3.10 (8): the "Choose roll-off profile" tooltip value. */
export const ROLLOFF_PROFILE_TEXT = "A roll-off profile describes how the sub's level falls off in the deepest bass. The LF phase correction needs it to undo the sub's delay there. By default it comes from this session's measurements; you can load one from another session file, e.g. a broad, clean measurement of the same sub.";

const GROUP_TIPS = { Target: 'term.target', Averaging: 'term.spatial-average', Correction: 'term.correction-range', Crossover: 'term.crossover',
  Sub: 'term.sub-align', 'LF phase correction': 'term.lf-phase', Filter: 'term.pre-delay' };

const FIELDS = [
  ['Target', [['target.shelfDb', 'Bass shelf', 'dB', 'term.bass-shelf', 0.5], ['target.shelfFlatBelowHz', 'Shelf low corner', 'Hz', 'term.bass-shelf', 1],
    ['target.shelfZeroAtHz', 'Shelf high corner', 'Hz', 'term.bass-shelf', 1], ['target.tiltDbPerOct', 'HF tilt', 'dB/oct', 'term.tilt', 0.1],
    ['target.tiltFromHz', 'Tilt corner', 'Hz', 'term.tilt', 1], ['level.percentile', 'Level percentile', '%', 'term.target-level', 1],
    ['level.dipThresholdDb', 'Dip threshold', 'dB', 'term.dips-excluded', 0.5]]],
  ['Averaging', [['weighting.bass.enabled', 'Bass from head cluster', 'bool', 'term.weighted-average'], ['weighting.bass.belowHz', 'Blend frequency', 'Hz', 'term.weighted-average', 1]]],
  ['Correction', [['correction.bandsHz.main.0', 'Mains from', 'Hz', 'term.correction-range', 1], ['correction.bandsHz.main.1', 'Mains to', 'Hz', 'term.correction-range', 100],
    ['correction.bandsHz.sub.0', 'Sub from', 'Hz', 'term.correction-range', 1], ['correction.bandsHz.sub.1', 'Sub to', 'Hz', 'term.correction-range', 1],
    ['correction.boxcarPoints', 'Correction smoothing', 'points', 'term.correction-range', 1]]],
  ['Crossover', [['crossover.fcHz', 'Frequency', 'Hz', 'term.crossover', 1], ['crossover.phase', 'Phase', ['zero', 'minimum'], 'term.zero-phase']]],
  ['Sub', [['subHighpass.fcHz', 'High-pass', 'Hz', 'term.sub-hp', 1], ['alignment.polarity', 'Polarity', ['scan', 'normal', 'inverted'], 'term.sub-align']]],
  ['LF phase correction', [['phaseCorrection.enabled', 'Enabled', 'bool', 'term.lf-phase'], ['phaseCorrection.slopeDbPerOct', 'Continuation slope', 'dB/oct', 'term.rolloff-model', 1],
    ['phaseCorrection.rolloffTopHz', 'Fade band top', 'Hz', 'term.rolloff-model', 1]]],
  ['Filter', [['fir.preS', 'Pre-delay (latency)', 's', 'term.pre-delay', 0.01], ['fir.postS', 'Post window', 's', 'term.windowing', 0.05]]],
];

/** Arrays in the path ('correction.bandsHz.main.0') are edited element-wise; override stores the whole array. */
function setField(id, params, path, value) {
  const keys = path.split('.');
  const last = keys.at(-1);
  if (/^\d+$/.test(last)) {
    const arrPath = keys.slice(0, -1).join('.');
    const arr = [...(get(params, arrPath) || [])];
    arr[Number(last)] = value;
    services.design.setParam(id, arrPath, arr);
  } else services.design.setParam(id, path, value);
}

function ParamField({ id, params, preset, path, label, unit, tip, step }) {
  const val = get(params, path), def = get(preset, path);
  const mod = JSON.stringify(val) !== JSON.stringify(def);
  const resetPath = /\.\d+$/.test(path) ? path.replace(/\.\d+$/, '') : path;
  const dot = mod ? html`<button type="button" class="mod-dot" aria-label=${`Reset ${label} to default`} data-tip="ctl.reset-default"
    data-tip-value=${`Default: ${JSON.stringify(def)}`} onClick=${() => services.design.resetParam(id, resetPath)}>●</button>` : html`<span class="mod-dot-spacer"></span>`;
  let input;
  if (unit === 'bool') input = html`<input type="checkbox" checked=${!!val} aria-label=${label} data-tip=${tip} onChange=${(e) => setField(id, params, path, e.target.checked)} />`;
  else if (Array.isArray(unit)) input = html`<select class="select slim" value=${val} aria-label=${label} data-tip=${tip} onChange=${(e) => setField(id, params, path, e.target.value)}>${unit.map((u) => html`<option value=${u}>${u}</option>`)}</select>`;
  else input = html`<label class="field numeric"><input type="number" step=${step} value=${val ?? ''} aria-label=${label} data-tip=${tip}
    onChange=${(e) => { const x = parseFloat(e.target.value); if (Number.isFinite(x)) setField(id, params, path, x); }} /><span class="unit">${unit}</span></label>`;
  return html`<div class="param-row" data-tip=${tip}><span class="k">${label}</span>${dot}${input}</div>`;
}

/**
 * US-003 / ux-spec §1.7 Averaging: which positions feed the average, the head cluster (MLP ★ + ◎) for the bass,
 * the "cluster available" hint, and per-position weights under Advanced.
 */
function AveragingInfo({ v, params, disc }) {
  const session = useStore((s) => s.session);
  const measurements = useStore((s) => s.measurements || {});
  const { used, cluster, hasMlp } = averagingSummary(session, measurements);
  const bassOn = !!params.weighting?.bass?.enabled;
  const adv = !!disc['design.Averaging.advanced'];
  const setWeight = (id, w) => services.session.update((s) => ({ ...s, positions: s.positions.map((q) => (q.id === id ? { ...q, weight: w } : q)) }));
  return html`<div class="avg-info small" data-testid="averaging-info">
    <div class="param-row" data-tip="term.spatial-average"><span class="k">Positions</span><span class="mod-dot-spacer"></span>
      <span class="num">${used.map((p) => html`<span class="pos-tag" data-tip=${p.isMlp ? 'term.mlp' : p.bassCluster ? 'term.cluster' : 'term.spatial-average'} tabindex="0"
        data-tip-value=${`${p.id}: weight ${num(p.weight ?? 1, 2)}${p.isMlp ? ', MLP' : ''}${p.bassCluster ? ', head cluster' : ''}`}>${p.id}${p.isMlp ? '★' : p.bassCluster ? '◎' : ''}</span>`)}${used.length ? '' : '—'}</span></div>
    <div class="param-row" data-tip="term.cluster"><span class="k">Head cluster</span><span class="mod-dot-spacer"></span>
      <span>${cluster.length} position${cluster.length === 1 ? '' : 's'}${hasMlp ? ' incl. MLP' : ' (no MLP)'}${bassOn ? html` · <span class="ok">used below ${num(params.weighting?.bass?.belowHz ?? 150, 0)} Hz</span>` : ''}</span></div>
    ${!bassOn && cluster.length >= 3 && hasMlp ? html`<div class="msg-inline small" data-testid="cluster-hint">Head cluster available — use it for the bass?
      <${Button} kind="quiet small" tip="term.weighted-average" onClick=${() => services.design.setParam(v.id, 'weighting.bass.enabled', true)}>Use it</${Button}></div>` : null}
    ${bassOn && (cluster.length < 3 || !hasMlp) ? html`<div class="msg-inline small warn">Needs ≥ 3 cluster positions incl. MLP (now ${cluster.length}${hasMlp ? '' : ', no MLP'}). Mark positions with ◎ in Measure.</div>` : null}
    <button type="button" class="param-head sub" aria-expanded=${adv} data-tip="term.spatial-average" data-tip-value="Per-position weights (Advanced)"
      onClick=${() => setUi({ disclosures: { ...disc, 'design.Averaging.advanced': !adv } })}>${adv ? '▾' : '▸'} Advanced: position weights</button>
    ${adv ? used.map((p) => html`<div class="param-row" key=${p.id} data-tip="term.spatial-average"><span class="k">${p.id}${p.isMlp ? ' ★' : p.bassCluster ? ' ◎' : ''}</span><span class="mod-dot-spacer"></span>
      <label class="field numeric"><input type="number" min="0" max="10" step="0.1" value=${p.weight ?? 1} aria-label=${`Weight of ${p.id}`} data-tip="term.spatial-average"
        onChange=${(e) => { const x = parseFloat(e.target.value); if (Number.isFinite(x) && x >= 0) setWeight(p.id, x); }} /><span class="unit">×</span></label></div>`) : null}
  </div>`;
}

/** Manual delay/polarity per alignable driver (design-spec F-89): replaces the scan for that driver. */
function ManualAlignment({ v, params, open, disc }) {
  const session = useStore((s) => s.session);
  const drivers = alignableDrivers(session);
  if (!drivers.length) return null;
  // legacy sessions: values stored under the old role key ('Sub') show under the driver id (B', as in the params)
  const manual = session.setup.topology ? (params.alignment?.manual || {}) : legacyAlignmentKeys(params.alignment?.manual || {}, session.setup.channels);
  const fs = session.setup.sampleRate || 48000;
  const scanned = v.result?.alignment?.drivers || {};
  const legacy = v.result?.alignment;
  const seed = (d) => {
    const x = scanned[d.key] || (legacy && (d.legacyKey || d.key === 'Sub') ? { delaySamples: legacy.subDelaySamples, polarity: legacy.polarity } : null);
    return { delaySamples: Math.round(x?.delaySamples ?? 0), polarity: x?.polarity === -1 ? -1 : 1 };
  };
  const dropOld = (d) => { if (d.legacyKey && params.alignment?.manual?.[d.legacyKey]) services.design.resetParam(v.id, `alignment.manual.${d.legacyKey}`); };
  const set = (d, m) => { dropOld(d); services.design.setParam(v.id, `alignment.manual.${d.key}`, m); };
  const n = Object.keys(manual).length;
  return html`<div class="param-group">
    <button type="button" class="param-head" aria-expanded=${open} aria-label="Manual alignment parameters" data-tip="ctl.manual-alignment"
      data-tip-value=${`${open ? 'Hide' : 'Show'} manual delay and polarity`} onClick=${() => setUi({ disclosures: { ...disc, 'design.Manual alignment': !open } })}>${open ? '▾' : '▸'} Manual alignment${n ? html` <span class="dim">· ${n} set</span>` : null}</button>
    ${open ? unmatchedAlignment(services.design.currentParams(v.id)).map((w) => w.split(' ')[1]).map((k) => html`<div class="param-row manual-row warn-text small" key=${`x-${k}`} data-testid=${`manual-unmatched-${k}`}>
        <span>! “${k}” matches no driver in Speakers & routing; the design ignores it.</span>
        <${Button} kind="quiet small" tip="ctl.manual-alignment" onClick=${() => services.design.resetParam(v.id, `alignment.manual.${k}`)}>Remove</${Button}></div>`) : null}
    ${open ? drivers.map((d) => {
      const m = manual[d.key];
      // the last SCAN result (not the manual value the result now echoes): remembered on the variant when the user takes over
      const pairManual = (v.result?.alignment?.pairs || []).some((pp) => String(pp.driver ?? pp.b) === String(d.key) && pp.manual) || ((d.legacyKey || d.key === 'Sub') && legacy && legacy.lossDb === null);
      const live = pairManual ? null : (scanned[d.key] || (legacy && (d.legacyKey || d.key === 'Sub') ? { delaySamples: legacy.subDelaySamples, polarity: legacy.polarity } : null));
      const sc = live || (v.scanRef && v.scanRef[d.key]) || null;
      const scanText = sc ? `scan: ${num(Math.round(sc.delaySamples), 0, { sign: true })} smp · ${sc.polarity === -1 ? 'inverted' : 'normal'}` : 'scan: —';
      // UX: arrows ±1 sample, Shift ±10
      const onKey = (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const step = (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
        set(d, { ...m, delaySamples: m.delaySamples + step });
      };
      return html`<div class="param-row manual-row" key=${d.key} data-tip="ctl.manual-alignment" data-testid=${`manual-align-${d.key}`}>
        <span class="k"><label><input type="checkbox" checked=${!!m} aria-label=${`Set ${d.name} manually`} data-tip="ctl.manual-alignment"
          onChange=${(e) => {
            if (!e.target.checked) { dropOld(d); services.design.resetParam(v.id, `alignment.manual.${d.key}`); return; }
            if (live) services.design.update(v.id, { scanRef: { ...(v.scanRef || {}), [d.key]: { delaySamples: live.delaySamples, polarity: live.polarity } } });
            set(d, seed(d));
          }} /> ${d.name}</label></span>
        ${m ? html`<label class="field numeric"><input type="number" step="1" value=${m.delaySamples} aria-label=${`${d.name} delay in samples`} data-tip="ctl.manual-alignment"
            data-tip-value="↑/↓ ±1 sample, Shift ±10" onKeyDown=${onKey}
            onChange=${(e) => { const x = parseInt(e.target.value, 10); if (Number.isFinite(x)) set(d, { ...m, delaySamples: x }); }} /><span class="unit">smp</span></label>
          <span class="dim small num">${fmtMs((m.delaySamples / fs) * 1000, { sign: true })}</span>
          <div class="segmented mini" role="group" aria-label=${`${d.name} polarity`}>${[[1, 'normal'], [-1, 'inverted']].map(([pv, l]) => html`<button type="button"
            aria-pressed=${m.polarity === pv} data-tip="term.sub-align" onClick=${() => set(d, { ...m, polarity: pv })}>${l}</button>`)}</div>`
        : html`<span class="dim small">scan</span>`}
        <span class="dim small num scan-ref" data-tip="term.sub-align" tabindex="0" data-testid=${`manual-scan-${d.key}`}>${scanText}</span>
      </div>`;
    }) : null}
  </div>`;
}

function DesignInspector() {
  const learning = useStore((s) => !!s.ui.learning);   // §3.10 (8) group captions
  const sel = useStore((s) => s.design.selectedId);
  const designs = useStore((s) => s.designs || {});
  const sessionI = useStore((s) => s.session);
  const presets = useStore((s) => s.design.presets);
  const disc = useStore((s) => s.ui.disclosures);
  const v = designs[sel];
  if (!v || !presets) return html`<div class="section-title">Parameters</div><div class="panel-pad dim small">Select a variant.</div>`;
  const preset = presets[v.template];
  const params = deepMerge(structuredClone(preset), v.overrides || {});
  const mods = modifiedPaths(preset, params);
  const r = v.result;
  return html`<div class="section-title">Parameters <span class="dim">${mods.length ? `· ${mods.length} modified` : '· defaults'}</span></div>
    ${FIELDS.map(([group, fields]) => {
      const key = `design.${group}`, open = disc[key] ?? (group === 'Target');
      return html`<div class="param-group" key=${group}>
        <button type="button" class="param-head" aria-expanded=${open} aria-label=${`${group} parameters`} data-tip=${GROUP_TIPS[group] || 'term.variant'}
          data-tip-value=${`${open ? 'Hide' : 'Show'} the ${group} parameters`} onClick=${() => setUi({ disclosures: { ...disc, [key]: !open } })}>${open ? '▾' : '▸'} ${group}</button>
        ${learning && GROUP_CAPTIONS[group] ? html`<div class="learn-caption small" data-testid=${`group-caption-${group}`}>${GROUP_CAPTIONS[group]}</div>` : null}
        ${learning && group === 'Correction' ? html`<div class="learn-caption small" data-testid="group-caption-Smoothing">${GROUP_CAPTIONS.Smoothing}</div>` : null}
        ${open ? fields.map(([path, label, unit, tip, step]) => html`<${ParamField} key=${path} id=${v.id} params=${params} preset=${preset} path=${path} label=${label} unit=${unit} tip=${tip} step=${step} />`) : null}
        ${open && group === 'Averaging' ? html`<${AveragingInfo} v=${v} params=${params} disc=${disc} />` : null}
      </div>`;
    })}
    <${ManualAlignment} v=${v} params=${params} open=${!!disc['design.Manual alignment']} disc=${disc} />
    <div class="param-row" data-tip="ctl.latency-budget"><span class="k">Latency budget</span><span class="mod-dot-spacer"></span>
      <label class="field numeric" data-tip="ctl.latency-budget"><input type="number" step="1" value=${v.latencyBudgetMs ?? ''} placeholder="—" aria-label="Latency budget"
        onChange=${(e) => { const x = parseFloat(e.target.value); services.design.update(v.id, { latencyBudgetMs: Number.isFinite(x) ? x : null }); }} /><span class="unit">ms</span></label></div>
    ${r ? html`<div class="section-title">Metrics</div>${learning ? html`<div class="learn-caption small" data-testid="group-caption-Metrics">${GROUP_CAPTIONS.Metrics}</div>` : null}
      ${Object.entries(typeof r.latencyMs === 'object' ? r.latencyMs : {}).map(([k, x]) => html`<${KV} k=${`Latency ${resultNaming(r, sessionI).name(k)}`} v=${fmtMs(x)} tip="metric.latency" value=${sourceLine('latency', { value: `${num(x, 3)} ms` })} />`)}
      <${KV} k="Sub delay" v=${r.alignment ? `${fmtMs(r.alignment.subDelayMs, { sign: true })} · ${r.alignment.polarity === -1 ? 'inverted' : 'normal'}` : '—'} tip="term.sub-align" value=${r.alignment ? sourceLine('subAlign', { value: `${num(r.alignment.subDelayMs, 3)} ms (${r.alignment.subDelaySamples} samples)` }) : undefined} />
      <${KV} k="Summation loss" v=${r.alignment ? `${num(r.alignment.lossDb, 1)} dB (worst ${num(r.alignment.worstDb, 1)})` : '—'} tip="metric.summation-loss" value=${r.alignment ? sourceLine('summationLoss', { value: `${num(r.alignment.lossDb, 2)} dB` }) : undefined} />
      <${KV} k="Target level" v=${r.level ? `${num(r.level.targetLevelDb, 1)} dB` : '—'} tip="term.target-level" value=${r.level ? sourceLine('targetLevel', { value: `${num(r.level.targetLevelDb, 2)} dB` }) : undefined} />
      <${KV} k="Make-up proposal" v=${r.makeupDb !== null && r.makeupDb !== undefined ? `${num(r.makeupDb, 1, { sign: true })} dB` : '—'} tip="metric.makeup" value=${r.makeupDb !== null && r.makeupDb !== undefined ? sourceLine('makeup', { value: `${num(r.makeupDb, 1, { sign: true })} dB` }) : undefined} />
      <${KV} k="Cut-only trim" v=${`${num(r.checks?.cutOnlyTrimDb ?? 0, 2)} dB`} tip="metric.cut-only-trim" value=${sourceLine('cutOnlyTrim', { value: `${num(r.checks?.cutOnlyTrimDb ?? 0, 3)} dB` })} />
      ${Object.entries(r.checks?.maxGainDb || {}).map(([k, x]) => html`<${KV} k=${`Max gain ${resultNaming(r, sessionI).name(k)}`} v=${`${num(x, 2)} dB`} tip="metric.max-gain" value=${sourceLine('maxCutGain', { value: `${num(x, 3)} dB` })} />`)}
      ${Object.entries(r.checks?.firErrorDb || {}).map(([k, x]) => html`<${KV} k=${`FIR error ${resultNaming(r, sessionI).name(k)}`} v=${`${num(x, 2)} dB / ${num(r.checks.firErrorDeg?.[k], 1)}°`} tip="warn.fir-truncation" value=${sourceLine('firError', { value: `${num(x, 3)} dB / ${num(r.checks.firErrorDeg?.[k], 2)}°` })} />`)}
      <${KV} k="Runtime" v=${r.runtimeMs ? `${int(r.runtimeMs)} ms` : '—'} tip="metric.runtime" value=${r.runtimeMs ? sourceLine('runtime', { value: `${int(r.runtimeMs)} ms` }) : undefined} />` : null}`;
}

export function DesignView() {
  return { rail: html`<${VariantRail} />`, main: html`<${DesignMain} />`, inspector: html`<${DesignInspector} />` };
}
