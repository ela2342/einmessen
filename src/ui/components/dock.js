// Monitor dock (ux-spec §12, D-041/D-042): always at the bottom, same in every view, never moves. SPL block + spectrum
// pane (live lane = mic RTA, context lane = the view's responses). The app never resizes it by itself.
import { html } from '../html.js';
import { useEffect, useMemo, useRef, useState, useLayoutEffect } from 'preact/hooks';
import { useStore, services, setUi, store } from '../context.js';
import { Button, KV, DASH_CAPTIONS } from './ui.js';
import { MicMeter } from './meter.js';
import { PositionList, RemeasureButton } from '../views/measure.js';
import { PlotStack } from '../plot/stack.js';
import { FREQ_PRESETS, liveWindow, diffYRange } from '../plot/data.js';
import { num, hhmm, int, ms as fmtMs, freqRange } from '../format.js';
import { subscribeLive, limitedBands, splLabels, engineWeighting, Z_BAND_TEXT } from '../services/live.js';
import { pinkShape, cachedPinkShape, pinkShapeRemote, shiftSpectrum, PINK_REF_DBFS } from '../services/pink-line.js';
import { genTip } from '../tips-gen.js';
import { splReading, splWarningLines, splWarningTip, dinLimitLines, calNotes, SPL_WARNINGS_AS_NOTES } from '../state/spl.js';
import { honouredCal } from '../state/splverify.js';
import { engine } from '../services/engine.js';
import { bandNow } from '../services/ladder.js';
import { channelCurves } from '../analyze/compute.js';
import { exportState, fitRange, resultNaming } from '../services/design.js';
import { channelName } from '../plot/styles.js';
import { SnapshotButton, SnapshotChips, snapshotSeries } from './snapshots.js';
import { chClass, diffRefChip, statusLines, designChangeWhat } from '../state/selectors.js';
import { useLadderStatus } from './ladder.js';
import { activeTakeMap } from '../state/takes.js';
import { ColourSpectrum, SpectrumLook } from './spectrum.js';   // US-021, ux-spec v1.94 §10.2.1b

const SLOTS = ['ls', 'leq', 'peak'];

/** Context series per view (ux-spec §12.4); design curves are `source: 'design'` (already calibrated). */
function contextFor(st) {
  const route = st.route;
  if (route === 'dashboard') {
    // §10.2.5 response panel: measured avg (thin), predicted (bold), target (dashed)
    const id = st.design.selectedId || (st.session?.designIds || []).find((x) => st.designs?.[x]?.result);
    const r = id ? st.designs?.[id]?.result : null;
    if (!r?.grid?.f) return null;
    const out = [];
    if (r.curves?.target) out.push({ id: 'd-target', role: 'target', channelRole: 'target', source: 'design', x: r.grid.f, y: r.curves.target });
    const N = resultNaming(r, st.session);   // keys = driver ids: label + colour from the topology (architecture §11.2)
    for (const [k, y] of Object.entries(r.curves?.measured || {})) out.push({ id: `d-m-${k}`, role: 'before', channelRole: N.colourKey(k), source: 'design', x: r.grid.f, y, label: `${N.name(k)} measured avg` });
    if (r.curves?.predictedAverage) out.push({ id: 'd-pred', role: 'prediction', channelRole: 'sum', source: 'design', x: r.grid.f, y: r.curves.predictedAverage, label: `${st.designs[id].label} predicted` });
    return { label: `Design ${st.designs[id].label}`, series: out, designId: id };
  }
  if (route === 'design' || route === 'export') {
    const ids = route === 'design' ? [st.design.selectedId, st.design.compareId].filter(Boolean) : (st.session?.designIds || []);
    const out = [];
    ids.forEach((id, n) => {
      const r = st.designs?.[id]?.result;
      if (!r?.grid?.f) return;
      if (n === 0 && r.curves?.target) out.push({ id: `ctx-target`, role: 'target', channelRole: 'target', source: 'design', x: r.grid.f, y: r.curves.target });
      if (r.curves?.predictedAverage) out.push({ id: `ctx-pred-${id}`, role: n === 0 ? 'prediction' : 'compare', channelRole: 'sum', source: 'design', x: r.grid.f, y: r.curves.predictedAverage, label: `${st.designs[id].label} predicted` });
    });
    return out.length ? { label: route === 'design' ? `Design ${st.designs?.[st.design.selectedId]?.label ?? ''}` : 'Export: predicted', series: out } : null;
  }
  return null;
}

const SPL_DEFAULT = { weighting: 'A', time: 'S' };
export const SLM_STALE_S = 2;   // ux-spec v1.157: no live reading for this long → the SLM is stale
const hhmmss = (ms) => { const d = new Date(ms), p = (n) => String(n).padStart(2, '0'); return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };

/** BUG-021: the mic meters (Setup, Measure, run monitor) read the same live pipeline as the dock. */
const liveMeterListeners = new Set();
export function onLiveMeter(fn) { liveMeterListeners.add(fn); return () => liveMeterListeners.delete(fn); }
const liveSlmListeners = new Set();
/** E-80 verification dialog: the live slm object (incl. spl, leq10sDbfs) as it arrives. */
export function onLiveSlm(fn) { liveSlmListeners.add(fn); return () => liveSlmListeners.delete(fn); }

/** §3.8: the unit line `dBFS(A) · Slow · relative`, every token with its own tooltip (unit generated, time weighting, relative). */
function UnitParts({ spl, reading, wLabel = null }) {
  const w = wLabel || spl.weighting || 'A', slow = (spl.time || 'S') !== 'F';
  const time = html`<span data-tip="term.time-weighting">${slow ? 'Slow' : 'Fast'}</span>`;
  // E-80: with a cal file the unit is ≈ dB(A) (estimated) or dB(A) · … · calibrator-checked; without one it stays relative dBFS
  if (reading && reading.spl) return html`<span data-tip=${genTip('unit', reading.unit)}>${reading.unit}</span> · ${time}${reading.approx ? '' : html` · <span data-tip="term.db-spl">calibrator-checked</span>`}`;
  return html`<span data-tip=${genTip('unit', `dBFS(${w})`)}>dBFS(${w})</span> · ${time} · <span data-tip="term.db-rel">relative</span>`;
}

let splTextsCache = null;
/** The engine's SPL warning texts (E-80), loaded once. */
function useSplTexts() {
  const [t, setT] = useState(splTextsCache);
  useEffect(() => { if (!splTextsCache) engine().then((m) => { splTextsCache = (m && m.SPL_WARNING_TEXTS) || {}; setT(splTextsCache); }); }, []);
  return t || {};
}

function SplBlock({ live, size, notes = [], gainDb = null, micGainDb = null }) {
  const blockRef = useRef(null);
  const a = useStore((s) => s.audio);
  const [slot0, setSlot] = useState('ls');
  const [undo, setUndo] = useState(null);
  const open = a.status === 'open';
  const slm = live?.slm;
  const spl = useStore((s) => s.ui.spl || SPL_DEFAULT);
  const [menu, setMenu] = useState(false);
  // DIN 15905-5 preset (§10.2.1): A-weighting, LAeq,30 min (rolling) big, LCpeak max and LAS secondary, two limit lines
  const din = spl.preset === 'din';
  const slots = din ? ['leq30', 'peak', 'ls'] : SLOTS;
  const slot = din ? (slots.includes(slot0) ? slot0 : 'leq30') : (SLOTS.includes(slot0) ? slot0 : 'ls');
  const setSpl = (x) => { const v = { ...spl, ...x }; setUi({ spl: v }); services.db && services.db.setSetting('spl', v); };
  const wNow = spl.weighting || 'A', tNow = spl.time || 'S';   // BUG-100: the visible choice
  const zBand = spl.zBand === 'wide' ? 'wide' : 'iec';   // ux-spec v1.172: the Z variant (kept while A or C is chosen)
  const zWideOk = !!(live && live.zWide);   // the engine offers Z wide
  const wEng = zWideOk ? engineWeighting({ weighting: wNow, zBand }) : wNow;
  const L = { ...splLabels({ ...spl, weighting: wEng }), leq30: `L${wEng === 'Zwide' ? 'Zw' : wEng}eq,30 min` };
  const unit = L.unit;
  const verified = useStore((s) => (s.micCal && s.session && s.micCal.id === s.session.setup.micCalId ? s.micCal.splVerified || null : null));
  const splTexts = useSplTexts();
  // ux-spec v1.157 (defect fix): after ~2 s without a live reading the current figure shows —; LAeq / LCpeak keep their
  // accumulated values, dimmed and labelled "paused {HH:MM:SS}"; a dim note says why
  const [tickNow, setTickNow] = useState(Date.now());
  useEffect(() => { if (!open) return undefined; const t = setInterval(() => setTickNow(Date.now()), 1000); return () => clearInterval(t); }, [open]);
  const staleS = open && live && Number.isFinite(live.at) ? (Math.max(tickNow, Date.now()) - live.at) / 1000 : 0;
  const stale = staleS >= SLM_STALE_S;
  const pausedAt = stale ? hhmmss(live.at) : null;
  // ux-spec v1.158: mic-gain-unknown is a cal note (info), not a ! warning line
  const warnCodes = (slm && slm.splWarnings ? slm.splWarnings : []).filter((c) => !SPL_WARNINGS_AS_NOTES.includes(c));
  const read0 = (sl) => splReading(slm, sl, { weighting: wEng, verified, gainDb });
  const read = (sl) => { const r = read0(sl); return stale && sl === 'ls' ? { ...r, value: null } : r; };
  const R = read(slot);
  const big = R.value;
  const others = slots.filter((x) => x !== slot);
  const setPreset = (on) => {   // leaving the preset restores the previous settings (stored per browser)
    if (on && !din) setSpl({ preset: 'din', prev: { weighting: spl.weighting || 'A', time: spl.time || 'S' }, weighting: 'A' });
    else if (!on && din) setSpl({ preset: null, prev: null, ...(spl.prev || SPL_DEFAULT) });
    setSlot(on ? 'leq30' : 'ls');
  };
  const clip = slm?.clipAt;
  const chs = useStore((s) => s.session?.setup?.channels || []);
  // ux-spec §5.6 dock: "● Ladder Sub · −41 dBFS · step 4"; BUG-047: level and step only from the checked 'playing' event
  const bn = bandNow(a.playing, a.checked, chs, services.audio && services.audio.nowFrame ? services.audio.nowFrame() : null, a.openInfo?.sampleRate || 48000);
  const run = !bn ? null : a.playing && a.playing.kind === 'measure' ? `● RUN ${a.playing.label.replace(/^Measure /, '')}`
    : bn.ramp ? `● ${bn.label.replace(/^Level ladder/, 'Ladder')} · ramping up ${num(bn.levelDbfs, 0)} dBFS`
    : bn.stepText ? `● ${bn.label.replace(/^Level ladder/, 'Ladder')} · ${num(bn.levelDbfs, 0)} dBFS · ${bn.stepText}`
      : `● ${bn.label}`;
  // BUG-127 / ux-spec v1.176: in the normal dock nothing is shown half. Elements marked data-yield are dropped (in DOM
  // order, from the first that doesn't fit whole) when they would cross the block's bottom edge; measured, not by size.
  // BUG-095 profile (worker-live, CPU ×4): one write pass, one read pass, one write pass (a single layout, never one per
  // child), only when something it depends on changed or the window was resized; no ResizeObserver on the block itself.
  useLayoutEffect(() => {
    const el = blockRef.current;
    if (!el) return undefined;
    const fit = () => {
      const items = [...el.querySelectorAll(':scope > [data-yield]')];
      if (size !== 'normal') { for (const it of items) if (it.style.display) it.style.display = ''; return; }
      for (const it of items) if (it.style.display) it.style.display = '';
      const r = el.getBoundingClientRect(), bottom = r.bottom - (parseFloat(getComputedStyle(el).paddingBottom) || 0);
      const cut = items.findIndex((it) => it.getBoundingClientRect().bottom > bottom + 0.5);   // reads only, after one layout
      if (cut >= 0) for (let i = cut; i < items.length; i++) items[i].style.display = 'none';
    };
    fit();
    let t = 0;
    const onResize = () => { clearTimeout(t); t = setTimeout(fit, 120); };
    window.addEventListener('resize', onResize);
    return () => { clearTimeout(t); window.removeEventListener('resize', onResize); };
  }, [size, notes.length, warnCodes.length, stale, din, menu, wNow, zWideOk]);
  // the unit line's tooltip carries the badge and the cal notes where they aren't shown (strip, normal dock; ux-spec v1.176)
  const unitTipValue = R.spl ? [R.badge.text, ...(size === 'max' ? [] : notes.map((n) => n.text))].join(' ') : (size === 'max' ? undefined : notes.map((n) => n.text).join(' ') || undefined);
  const compact = size !== 'max';   // strip and normal dock: badge, notes and Calibrate… live in the tooltip / the tile
  const clipLed = html`<button type="button" class=${`clip-led${clip ? ' on' : ''}`} aria-label=${clip ? 'Clip: click to clear' : 'No clip'}
        data-tip="term.clip-led" data-tip-value=${clip ? `last clip ${hhmm(clip)}` : 'no clip since reset'} onClick=${() => services.live?.clearClip()} data-testid="spl-clip-led">●</button>`;
  return html`<div class="dock-spl" data-testid="dock-spl" ref=${blockRef}>
    <div class="spl-label"><span data-tip=${genTip('slm', L[slot])} tabindex="0" data-testid="spl-figure">${L[slot]}</span>${stale && slot !== 'ls' ? html`<span class="dim" data-testid="spl-paused"> paused ${pausedAt}</span>` : null}${slot !== 'ls' && slot !== 'leq30' && slm ? html`<span class="dim"> since ${hhmm(slm.since)}</span>` : ''}
      ${slot !== 'ls' && open ? html`<button type="button" class="btn quiet small" aria-label="Reset Leq and peak" data-tip="ctl.spl-reset"
        onClick=${() => { const u = services.live?.reset(); setUndo(() => u); setTimeout(() => setUndo(null), 10000); }}>↺</button>` : null}
      ${undo ? html`<button type="button" class="btn quiet small" data-tip="ctl.spl-reset" onClick=${() => { undo && undo(); setUndo(null); }}>undo</button>` : null}
      ${run ? html`<span class="run-badge">${run}</span>` : null}${size === 'normal' ? html`<span class="spl-clip-name">${clipLed}</span>` : null}</div>
    <button type="button" class="spl-big num" data-tip="ctl.spl-slot" data-tip-value=${big !== null && big !== undefined ? `${num(big, 2)} ${R.unit}${R.spl && Number.isFinite(R.dbfs) ? ` (${num(R.dbfs, 1)} ${R.dbfsUnit})` : ''}${Z_BAND_TEXT[wEng] && slot !== 'peak' ? ` · ${Z_BAND_TEXT[wEng]}` : ''}` : 'no value yet'}
      onClick=${() => setSlot(slots[(slots.indexOf(slot) + 1) % slots.length])} data-testid="spl-big">${open && big !== null && big !== undefined ? num(big, 1) : '—'}</button>
    ${size === 'strip'
      // BUG-100 follow-up (QE, owner's laptop ≈1440×780 → strip): the strip shows the same A·C·Z and Slow·Fast switches;
      // the unit line is plain text there, and it carries the calibration badge (no room for the badge line)
      ? html`<span class="spl-unit plain" data-tip=${R.spl ? R.badge.tip : 'ctl.spl-unit'} data-tip-value=${unitTipValue} tabindex="0" data-testid="spl-unit"><${UnitParts} spl=${spl} reading=${R} wLabel=${wEng === 'Zwide' ? 'Z wide' : null} /></span>`
      : html`<button type="button" class="spl-unit" data-tip="ctl.spl-unit" data-tip-value=${compact ? unitTipValue : undefined} aria-expanded=${menu} onClick=${() => setMenu(!menu)} data-testid="spl-unit"><${UnitParts} spl=${spl} reading=${R} wLabel=${wEng === 'Zwide' ? 'Z wide' : null} /></button>`}
    <div class="spl-choices small" data-testid="spl-choices">
      <div class="spl-wrow"><div class="segmented" role="group" aria-label="Frequency weighting">${['A', 'C', 'Z'].map((w) => html`<button type="button" key=${w} aria-pressed=${wNow === w} data-tip="term.weighting" data-testid=${`spl-weighting-${w}`} onClick=${() => setSpl({ weighting: w })}>${w}</button>`)}</div>
        ${wNow === 'Z' && zWideOk ? html`<div class="segmented z-variant" role="group" aria-label="Z variant" data-testid="spl-zband"><span class="dim seg-lead" aria-hidden="true">Z:</span>${[['iec', 'IEC', 'Z (IEC, 10 Hz–20 kHz)'], ['wide', 'wide', 'Z wide (like REW, ≈ 2 Hz–20 kHz)']].map(([b, l, aria]) => html`<button type="button" key=${b} aria-pressed=${zBand === b} aria-label=${aria} data-tip="ctl.z-variant" data-testid=${`spl-zband-${b}`} onClick=${() => setSpl({ zBand: b })}>${l}</button>`)}</div>` : null}</div>
      <div class="segmented" role="group" aria-label="Time weighting">${[['S', 'Slow'], ['F', 'Fast']].map(([t, l]) => html`<button type="button" key=${t} aria-pressed=${tNow === t} data-tip="term.time-weighting" data-testid=${`spl-time-${t}`} onClick=${() => setSpl({ time: t })}>${l}</button>`)}</div>
    </div>
    ${wNow === 'Z' && zWideOk && size === 'max' ? html`<div class="spl-zhint small dim" data-tip="ctl.z-variant" tabindex="0" data-testid="spl-zhint">IEC Z is flat from 10 Hz, like any standard sound level meter; Z wide reaches down to about 2 Hz, like REW. In rooms with strong infrasound, Z wide reads higher.</div>` : null}
    ${R.spl && !compact ? html`<div class="spl-cal small" data-testid="spl-cal" data-state=${R.badge.state}>
      <span class=${R.badge.state === 'verified' ? 'ok' : 'dim'} data-tip=${R.badge.tip} data-tip-value=${R.badge.value} tabindex="0" data-testid="spl-badge">${R.badge.text}</span>
      ${open && Number.isFinite(R.dbfs) ? html`<span class="dim num" data-tip="term.dbfs-rms" tabindex="0" data-testid="spl-dbfs"> · ${num(R.dbfs, 1)} ${R.dbfsUnit}</span>` : null}
      ${R.badge.state === 'provisional' && size !== 'strip' ? html` <${Button} kind="quiet small" tip="ctl.spl-verify" testid="spl-calibrate-open" onClick=${() => setUi({ dialog: { kind: 'spl-verify', method: 'calibrator' } })}>Calibrate…</${Button}>` : null}
    </div>` : null}
    ${notes.length && !compact ? html`<div class="spl-notes small dim" data-testid="spl-cal-notes">${notes.map((n) => html`<div key=${n.code} data-code=${n.code} data-tip=${n.tip} data-tip-value=${n.value} tabindex="0">${n.text}</div>`)}</div>` : null}
    ${warnCodes.length ? html`<div class="spl-warn small warn" data-yield data-testid="spl-warnings">${splWarningLines(warnCodes, splTexts, { micGainDb, calGainDb: gainDb }).map((t, i) => html`<div key=${t} data-tip=${splWarningTip(warnCodes[i])} data-tip-value=${`! ${t}`} tabindex="0">! ${t}</div>`)}</div>` : null}
    ${menu && size !== 'strip' ? html`<div class="spl-menu small" data-yield role="group" aria-label="SPL preset">
      <div class="segmented" role="group" aria-label="Preset"><span class="dim">Preset:</span>${[[false, 'none'], [true, 'DIN 15905-5']].map(([on, l]) => html`<button type="button" aria-pressed=${din === on} data-tip="ctl.din-15905" data-testid=${on ? 'spl-preset-din' : 'spl-preset-none'} onClick=${() => setPreset(on)}>${l}</button>`)}</div>
    </div>` : null}
    ${din && size !== 'strip' ? html`<div class="spl-din small" data-yield data-testid="spl-din">
      <div class="dim" data-tip="ctl.din-15905" tabindex="0">DIN 15905-5 · at the mic position, indicative — not a compliance measurement</div>
      ${dinLimitLines(slm).map((l) => html`<div key=${l.id} class=${l.state === 'error' ? 'err' : l.state === 'warn' ? 'warn' : 'dim'} data-state=${l.state} data-testid=${`spl-din-${l.id}`}
        data-tip=${l.state === 'needs-spl' ? 'term.spl-estimate' : 'ctl.din-15905'} tabindex="0">${l.text}${l.partial ? ' (less than 30 min so far)' : ''}</div>`)}
    </div>` : null}
    ${stale ? html`<div class="spl-stale small dim" data-yield role="status" data-tip="term.spl" tabindex="0" data-testid="spl-stale">No mic signal for ${Math.round(staleS)} s: the sound level isn't updating. Check that audio is open and the mic is connected.</div>` : null}
    ${size !== 'strip' ? html`<div class="spl-secondary small" data-yield data-testid="spl-secondary">${others.map((o) => html`<span class=${stale && o !== 'ls' ? 'dim' : ''}><span data-tip=${genTip('slm', L[o])} tabindex="0">${L[o]}</span>${din && o === 'peak' ? ' max' : ''}${stale && o !== 'ls' ? ` paused ${pausedAt}` : ''} <span class="num">${(() => { const r = read(o); return r.value !== null && r.value !== undefined ? num(r.value, 1) : '—'; })()}</span></span>`)}</div>
      <div class="spl-clip small" data-yield>${size === 'normal' ? null : clipLed}${size === 'normal' ? '' : ' clip'}
        <span class="dim">· <span data-tip="term.peak" tabindex="0">peak</span> <span class="num">${(() => { const r = read('peak'); return r.value !== null && r.value !== undefined ? `${num(r.value, 1)}${r.spl ? ` ${r.unit}` : ''}` : '—'; })()}</span></span></div>` : null}
  </div>`;
}

/** §10.2.2 programme input level in the meters tile (state, never truncated; nothing of it plays). */
function ProgrammeMeter({ live }) {
  const p = useStore((s) => s.audio.programme);
  const slm = live?.programme?.slm;
  if (!p || p.error) return html`<div class="dim small" data-tip="term.programme-input" tabindex="0" data-testid="dash-programme">Programme input: not configured${p && p.error ? ' (refused)' : ''}</div>`;
  if (p.lost) return html`<div class="warn small" data-tip="term.programme-input" tabindex="0" data-testid="dash-programme">Programme input lost — reopen it in Setup. Nothing stopped.</div>`;
  if (p.opening) return html`<div class="dim small" data-testid="dash-programme">Programme input: opening…</div>`;
  const pc = slm?.perChannel || [];
  const lo = -90, hi = 0, pos = (v) => `${(100 * (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)).toFixed(2)}%`;
  // UX P2: its own bar meter per channel like the mic (RMS bar + peak tick), labelled "programme (electrical)"
  return html`<div class="prog-meters" data-testid="dash-programme">
    <div class="small dim" data-tip="term.programme-input" tabindex="0">programme (electrical) · ${p.label}</div>
    ${p.channels.map((c, i) => {
      const x = pc.find((q) => q.channel === c) || pc[i];
      const rms = x && Number.isFinite(x.levelDbfs) ? x.levelDbfs : -120, pk = x && Number.isFinite(x.peakRecentDbfs) ? x.peakRecentDbfs : null;
      return html`<div class="prog-meter-row">
        <span class="small num">ch ${c + 1}${p.ownOutput && p.ownOutput[i] ? html` <span class="dim">· also an einmessen output</span>` : ''}</span>
        <div class="meter prog" data-tip="term.programme-input" tabindex="0" data-tip-value=${`RMS ${num(rms, 1)} dBFS${pk !== null ? ` · peak ${num(pk, 1)} dBFS` : ''} (electrical)`}>
          <div class="rms" style=${`width:${pos(rms)}`}></div>${pk !== null ? html`<div class="peak" style=${`left:${pos(pk)}`}></div>` : null}
          <div class="mark clip" style=${`left:${pos(-1)}`}><span>clip</span></div></div>
        <span class="num small">${x && Number.isFinite(x.levelDbfs) ? num(x.levelDbfs, 1) : '—'}${pk !== null ? html` <span class="dim">/ ${num(pk, 1)} pk</span>` : ''}</span>
      </div>`;
    })}
  </div>`;
}

/** §10.2.3 status tile: output, policy/cap, rate, cal, active variant + latency, design staleness (each line navigates). */
/**
 * ux-spec §10.2.6b: one Learning caption per dashboard tile/panel, dismissible per panel and remembered per browser
 * (setting 'dashCaptionsHidden'). Pro mode shows none. Diff shares the RTA panel's dismissal.
 */
function DashCaption({ id }) {
  const learning = useStore((s) => !!s.ui.learning);
  const hidden = useStore((s) => s.ui.dashCaptionsHidden || {});
  const key = id === 'diff' ? 'rta' : id;
  if (!learning || hidden[key] || !DASH_CAPTIONS[id]) return null;
  const hide = () => { const v = { ...hidden, [key]: true }; setUi({ dashCaptionsHidden: v }); services.db && services.db.setSetting('dashCaptionsHidden', v); };
  return html`<div class="learn-caption dash-caption" data-testid=${`dash-caption-${id}`}><span>${DASH_CAPTIONS[id]}</span>
    <button type="button" class="btn quiet mini caption-x" aria-label="Hide this hint" data-tip="term.learning-mode" data-tip-value="Hides this hint on this panel (remembered in this browser)." onClick=${hide}>✕</button></div>`;
}

const STATUS_TIP = { output: 'term.dbfs-rms', rate: 'term.sample-rate', ladder: 'term.level-ladder', variant: 'term.variant', design: 'term.variant', export: 'term.export-record', noise: 'term.room-noise' };
const SEV_CLASS = { ok: 'ok', live: 'live', warn: 'warn', stale: 'warn', error: 'err', none: '' };
const SECTION_NAME = { devices: 'Audio devices', mic: 'Microphone & calibration', safety: 'Safety & level', noise: 'Room noise' };
const ROUTE_NAME = { setup: 'Setup', measure: 'Measure', design: 'Design', export: 'Export' };

/** ux-spec §10.2.3 Status tile: one line per fact (statusLines), problems first; every line only navigates. */
function DashStatus() {
  const a = useStore((s) => s.audio);
  const session = useStore((s) => s.session);
  const sel = useStore((s) => s.design.selectedId || (s.session?.designIds || [])[0]);
  const d = useStore((s) => (sel ? s.designs?.[sel] : null));
  const lad = useLadderStatus();
  const [, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 30000); return () => clearInterval(t); }, []);   // ages and ladder minutes
  const lat = d?.result ? (d.result.latencyMaxMs ?? (typeof d.result.latencyMs === 'number' ? d.result.latencyMs : null)) : null;
  const stale = d && d.result && services.design && services.design.isStale ? services.design.isStale(d.id) : false;
  const tick = useStore((s) => s.ui.exportTick || 0);
  const [records, setRecords] = useState([]);
  useEffect(() => {
    let on = true;
    if (d && services.db && services.db.exports) services.db.exports.listBy('designId', d.id).then((r) => { if (on) setRecords(r || []); }).catch(() => {});
    return () => { on = false; };
  }, [d && d.id, d && d.result && d.result.createdAt, tick]);
  const lines = statusLines({
    band: bandNow(a.playing, a.checked, session.setup.channels || [], services.audio && services.audio.nowFrame ? services.audio.nowFrame() : null, a.openInfo?.sampleRate || 48000), playingKind: a.playing ? a.playing.kind : null,
    policy: a.governor.policy, capDbfs: a.governor.capDbfs, sampleRate: a.status === 'open' && a.openInfo ? a.openInfo.sampleRate : null,
    cal: !!session.setup.micCalId, ladder: lad, variant: d ? { id: d.id, label: d.label, latencyMs: lat } : null,
    design: !d?.result ? null : stale ? { state: 'stale', what: designChangeWhat(d.params, services.design.currentParams(d.id)) } : { state: 'current' },
    exportState: d?.result ? exportState(d, records) : null, roomNoise: session.roomNoise || null,
    liveAmbient: a.status === 'open' ? a.liveAmbient : null,
  });
  const go = (g) => () => {   // navigate only, never starts anything
    if (g.section) setUi({ disclosures: { ...store.get().ui.disclosures, [`setup.${g.section}`]: true }, setupFocus: g.section });
    if (g.designId) store.set((st) => ({ ...st, design: { ...st.design, selectedId: g.designId, compareId: null } }));
    location.hash = `#/${g.route}`;
  };
  return html`<div class="dash-status small" data-testid="dash-status">${lines.map((l) => html`<button type="button" key=${l.key} class="dash-line" data-tip=${STATUS_TIP[l.key]}
      data-tip-value=${`Opens ${l.go.route === 'setup' ? `Setup → ${SECTION_NAME[l.go.section] || l.go.section}` : ROUTE_NAME[l.go.route] || l.go.route}. Starts nothing.`} data-testid=${l.key === 'output' && l.sev === 'live' ? 'dash-playing' : l.key === 'export' ? 'dash-export-state' : `dash-status-${l.key}`}
      data-sev=${l.sev} onClick=${go(l.go)}><span class=${SEV_CLASS[l.sev] || ''}>${l.text}</span></button>`)}</div>`;
}

/**
 * UX §14 P1-9: publish the bottom dock's real height as --dock-cur-h, so overlays on the right (the help panel) end above
 * it. 0 when there is no bottom dock (landing, dashboard).
 */
function useDockHeightVar() {
  const ro = useRef(null);
  const cb = useRef(null);
  const set = (px) => { if (typeof document !== 'undefined') document.documentElement.style.setProperty('--dock-cur-h', `${px}px`); };
  useEffect(() => () => { if (ro.current) ro.current.disconnect(); set(0); }, []);
  if (!cb.current) cb.current = (el) => {   // stable identity: the dock re-renders at ~15 fps
    if (ro.current) { ro.current.disconnect(); ro.current = null; }
    if (!el) { set(0); return; }
    set(el.offsetHeight);
    if (typeof ResizeObserver !== 'undefined') { ro.current = new ResizeObserver(() => set(el.offsetHeight)); ro.current.observe(el); }
  };
  return cb.current;
}

export function Dock() {
  const dockRef = useDockHeightVar();
  const size = useStore((s) => s.ui.dockSize || (typeof window !== 'undefined' && (s.ui.vh ?? window.innerHeight) >= 820 && (s.ui.vw ?? window.innerWidth) >= 900 ? 'normal' : 'strip'));   // §15.3
  // §15.3: the user's explicit `normal` wins, but as an overlay when it wouldn't leave 360 px for the main area
  // (top bar 44 + guide 32 + status bar 24 + dock 200/160 at < 1024 wide)
  const overlay = useStore((s) => {
    if (s.ui.dockSize !== 'normal' || typeof window === 'undefined') return false;
    const vh = s.ui.vh ?? window.innerHeight, vw = s.ui.vw ?? window.innerWidth;
    return vh - 100 - (vw < 1024 ? 160 : 200) < 360;
  });
  const open = useStore((s) => s.audio.status === 'open');
  const adapterKind = useStore((s) => s.audio.adapterKind);
  const hasSession = useStore((s) => !!s.session);
  const route = useStore((s) => s.route);
  const ctxKey = useStore((s) => `${s.route}|${s.design.selectedId}|${s.design.compareId}|${Object.keys(s.designs || {}).length}|${(s.session?.designIds || []).join(',')}|${Object.values(s.designs || {}).map((d) => d.result?.createdAt).join(',')}`);
  const [live, setLive] = useState(null);
  const [liveGen, setLiveGen] = useState(0);   // a new live pipeline per subscription (audio reopen)
  const splSetting = useStore((s) => s.ui.spl || SPL_DEFAULT);
  const splNow = useRef(splSetting); splNow.current = splSetting;   // the pipeline starts on the current choice; later changes go through select()
  const hidden = useRef(false);
  const flushRef = useRef({ cancel: () => {} }).current;   // the coalesced live flush (cancelled with the pipeline)
  useEffect(() => {
    if (!open || !services.audio.adapter) { setLive(null); return undefined; }
    let last = 0;
    let amb;   // BUG-044: the live worker's ambient status ('ok' | 'stale' | 'missing') for Setup §5, only on change
    // team-lead/AD (gate: heartbeat trips under load): the pipeline emits once per meter/RTA event; all of them are
    // coalesced into ONE flush per animation frame (dock ≤ 15 fps), so the main thread renders at most once per frame,
    // however many meters run. The receipt time (stale state, ux-spec v1.157) is taken per event, before coalescing.
    let pending = null, scheduled = 0, lastMeter = null, lastSlm = null, lastAt = 0;
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f) => setTimeout(f, 16);
    const caf = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : clearTimeout;
    const flush = () => {
      scheduled = 0;
      const x = pending; pending = null;
      if (!x) return;
      if (x.meter && x.meter !== lastMeter) { lastMeter = x.meter; for (const fn of liveMeterListeners) fn(x.meter); }
      if (x.slm && x.slm !== lastSlm) { lastSlm = x.slm; for (const fn of liveSlmListeners) fn(x.slm, x.rta || null); }
      const st = x.rta && x.rta.ambient ? x.rta.ambient.status : undefined;
      if (st !== undefined && st !== amb) { amb = st; store.set((s) => ({ ...s, audio: { ...s.audio, liveAmbient: st } })); }
      if (hidden.current) return;
      const t = performance.now();
      if (t - last < 66) { pending = pending || x; scheduled = raf(flush); return; }   // the dock: at most 15 renders per second
      last = t; setLive({ ...x, at: lastAt });
    };
    flushRef.cancel = () => { if (scheduled) caf(scheduled); scheduled = 0; pending = null; };
    const sub = subscribeLive(services.audio.adapter, (x) => {
      pending = x; lastAt = Date.now();
      if (!scheduled) scheduled = raf(flush);
    },   // one flush per animation frame at most
      { weighting: engineWeighting(splNow.current), time: splNow.current.time });
    services.live = sub;
    try { services.telemetry?.attach(sub.engineLive || null); } catch { /* D-059: observer only */ }
    setLiveGen((n) => n + 1);   // the new pipeline needs the mic cal again (SPL offset + calibrated RTA)
    const vis = () => { hidden.current = document.visibilityState === 'hidden'; };
    document.addEventListener('visibilitychange', vis);
    return () => { flushRef.cancel(); try { services.telemetry?.attach(null); } catch { /* observer only */ } sub.unsubscribe(); services.live = null; store.set((s) => ({ ...s, audio: { ...s.audio, liveAmbient: null } })); document.removeEventListener('visibilitychange', vis); };
  }, [open, adapterKind]);
  // BUG-100 follow-up: A/C/Z and Slow/Fast switch the running pipeline's figure at once (all combinations run already)
  useEffect(() => { if (services.live && services.live.select) services.live.select({ weighting: services.live.zWide && services.live.zWide() ? engineWeighting(splSetting) : splSetting.weighting, time: splSetting.time }); }, [splSetting.weighting, splSetting.time, splSetting.zBand]);
  // §12.4 Measure, idle: the last take of the selected position, per driver (1/6 oct), as the context lane
  const takeId = useStore((s) => {
    if (s.route !== 'measure' || s.measure.phase !== 'idle') return null;
    const pid = s.measure.activePositionId;
    return (s.session ? activeTakeMap(s.session, s.measurements || {})[pid] : null) ?? null;   // US-011: the active take
  });
  const [takeCtx, setTakeCtx] = useState(null);
  const micCalT = useStore((s) => (s.micCal && s.session && s.micCal.id === s.session.setup.micCalId ? s.micCal : null));
  useEffect(() => {
    let on = true; setTakeCtx(null);
    if (!takeId || !services.db) return undefined;
    Promise.all([services.db.measurements.get(takeId), engine()]).then(([m, e]) => {
      if (!on || !m || !e || !m.channels) return;
      const fHz = e.display.logGrid(20, 20000, 48);
      const series = m.channels.map((ch) => {
        try { const c = channelCurves(e.display, m, ch, { fHz, smoothing: '1/6', micCal: micCalT }); const k = ch.driverId || ch.role; return { id: `take-${ch.out}`, role: 'average', channelRole: k, source: 'measurement', x: fHz, y: c.magDb, label: `${ch.driverId ? channelName(k) : ch.role} ${m.positionId}` }; } catch { return null; }
      }).filter(Boolean);
      if (series.length) setTakeCtx({ label: `last take ${m.positionId}`, series });
    }).catch(() => {});
    return () => { on = false; };
  }, [takeId, micCalT && micCalT.id]);
  const progOpen = useStore((s) => !!(s.audio.programme && s.audio.programme.channels && !s.audio.programme.lost && !s.audio.programme.error));
  const [respDriver, setRespDriver] = useState('all');
  const [diffOn, setDiffOn] = useState(false);
  // ux-spec v1.94 §10.2.1b: "Colour · Plot", default Colour, remembered per browser; Plot keeps snapshots, room noise, readouts
  const look = useStore((s) => (s.ui.spectrumLook === 'plot' ? 'plot' : 'colour'));
  const setLook = (v) => { setUi({ spectrumLook: v }); services.db && services.db.setSetting('spectrumLook', v); };
  const traces = useStore((s) => s.traces);   // §14 snapshots (dashboard RTA / Diff)
  const [respShow, setRespShow] = useState({ measured: true, predicted: true, target: true });
  const ctx0 = useMemo(() => contextFor(store.get()), [ctxKey]);
  // §13.2: while a live TF runs, its response is the context on every view (selected automatically; a context change)
  const ltRun = useStore((s) => s.liveTf?.phase === 'running');
  const ltOut = useStore((s) => s.liveTf?.out);
  const [ltEv, setLtEv] = useState(null);
  useEffect(() => (services.liveTf ? services.liveTf.onTf(setLtEv) : undefined), []);
  const ltCtx = useMemo(() => {
    if (!ltRun || !ltEv || !ltEv.magDb) return null;
    const ch = (store.get().session?.setup?.channels || []).find((c) => c.out === ltOut);
    const role = ch ? ch.role : String((ltOut ?? 0) + 1);
    return { label: `Live TF ${ch ? ch.name : role}`, live: true,
      series: [{ id: 'ltf-ctx', role: 'average', channelRole: role, source: 'live', x: ltEv.fHz, y: ltEv.magDb, coherence: ltEv.coherence || undefined, label: `Live TF ${ch ? ch.name : role}` }] };
  }, [ltRun, ltEv, ltOut]);
  const ctx = (route === 'dashboard' ? ctx0 : ltCtx || ctx0) || takeCtx;
  const micCal = useStore((s) => (s.micCal && s.session && s.micCal.id === s.session.setup.micCalId ? s.micCal : null));
  const inLabel = useStore((s) => s.audio.openInfo?.inputLabel ?? null), inCh = useStore((s) => s.audio.selected?.inputChannel ?? 0);
  useEffect(() => { const l = services.live; if (l && l.setMicCal) { try { l.setMicCal(honouredCal(micCal) || null); } catch { /* cal is display-only */ } } }, [micCal, live && live.source, liveGen]);
  const runStimulus = useStore((s) => (s.measure.phase === 'playing' || s.measure.phase === 'countdown' ? s.measure.monitor?.stimulus : null));
  // UX R4: the playing output's "output (digital)" line also for pink programs (level check, identify, ladder steps)
  const pinkKey = useStore((s) => {
    const pl = s.audio.playing, ck = s.audio.checked;
    if (!pl || !['levelCheck', 'identify', 'ladder', 'liveTf'].includes(pl.kind)) return null;   // liveTf: periodic pink, same spectrum
    if (!ck || !ck.playing || !ck.outs.length) return null;   // BUG-047: the line follows the checked program only
    const out = ck.ladderStep ? ck.ladderStep.out : ck.outs[0];
    const lvl = ck.levelDbfsRms[out];
    const ch = (s.session?.setup?.channels || []).find((c) => c.out === out);
    return Number.isFinite(lvl) ? `${out}|${lvl}|${ch?.stimulusHpHz ?? ''}` : null;
  });
  const [eng, setEng] = useState(null);
  useEffect(() => { engine().then(setEng).catch(() => {}); }, []);
  // BUG-095: the shape comes from the engine worker (client.pinkSpectrum), once per output/HP/rate; each level only shifts
  // it. Without that op (an older engine): computed locally once, in an idle callback, as before.
  const shapeKey = pinkKey ? (([o, , hp]) => `${o}|${hp}`)(pinkKey.split('|')) : null;
  const [shape, setShape] = useState(null);   // { key, spec }
  const fsNow = useStore((s) => s.audio.openInfo?.sampleRate ?? 48000);
  useEffect(() => {
    if (!shapeKey) return undefined;
    const [o, hp] = shapeKey.split('|'), out = Number(o), hpHz = hp ? Number(hp) : null;
    let on = true;
    const client = services.measure && services.measure.engineClient ? services.measure.engineClient() : null;
    if (client) {
      Promise.resolve(client).then((c) => {
        if (!on) return undefined;
        if (c && typeof c.pinkSpectrum === 'function') return pinkShapeRemote(c, out, hpHz, fsNow).then((spec) => { if (on) setShape({ key: shapeKey, spec }); });
        return local();
      }).catch(() => { if (on) local(); });
      return () => { on = false; };
    }
    return local();
    function local() {   // an engine without client.pinkSpectrum
      if (!eng || !eng.programSpectrum || !eng.pinkProgram) return undefined;
      const have = cachedPinkShape(eng, out, hpHz);
      if (have) { setShape({ key: shapeKey, spec: have }); return undefined; }
      let alive = true;
      const run = () => { if (!alive || !on) return; try { setShape({ key: shapeKey, spec: pinkShape(eng, out, hpHz) }); } catch { setShape(null); } };
      const ric = globalThis.requestIdleCallback;
      const id = ric ? ric(run, { timeout: 1000 }) : setTimeout(run, 0);
      return () => { alive = false; if (ric) globalThis.cancelIdleCallback(id); else clearTimeout(id); };
    }
  }, [shapeKey, eng, fsNow]);
  const pinkStimulus = useMemo(() => {
    if (!pinkKey || !shape || shape.key !== shapeKey) return null;
    return shiftSpectrum(shape.spec, Number(pinkKey.split('|')[1]) - PINK_REF_DBFS);
  }, [pinkKey, shape, shapeKey]);
  const stimulus = runStimulus || pinkStimulus;
  // UX R4: the pre-roll ambient of the current run as a dashed grey reference (first block event)
  const runAmbient = useStore((s) => (s.measure.phase === 'playing' || s.measure.phase === 'analysing' ? s.measure.monitor?.ambient : null));
  // §11.2 / §12.4: before the pre-roll arrives (countdown, early run) and in Setup, the Setup room-noise recording stands in
  const setupNoise = useStore((s) => {
    const rn = s.session?.roomNoise;
    if (!rn || !rn.fHz || !rn.spectrum) return null;
    const ph = s.measure.phase;
    return s.route === 'setup' || ph === 'countdown' || ph === 'playing' ? rn : null;
  });
  const ambient = runAmbient || (setupNoise ? { fHz: setupNoise.fHz, dbfs: setupNoise.spectrum, calibrated: !!setupNoise.calibrated && !!setupNoise.micCalSha, setup: true } : null);
  const channels = useStore((s) => s.session?.setup?.channels || []);
  // live lane: mic RTA as delivered (calibrated in the worker after setMicCal, architecture §13.1) + output lines
  // owner 2026-12-24: with a cal loaded the live spectrum reads ≈ dB SPL per band = calibrated band dBFS (the worker applies
  // the cal curve, rta.calibrated) + the E-80 offset (one rule: engine splCalibration). Display only; without a cal: dBFS.
  const splAxis = useMemo(() => {
    if (!micCal || !eng || typeof eng.splCalibration !== 'function') return null;
    try { const sp = eng.splCalibration(micCal, { input: { label: inLabel, channel: inCh } }); return Number.isFinite(sp.offsetCalibratedDb) ? sp : null; } catch { return null; }
  }, [micCal, eng, inLabel, inCh]);
  // ux-spec v1.152/v1.153: the cal notes (18 dB assumed, no sensitivity) next to the SPL value
  const calNotesNow = useMemo(() => {
    if (!micCal) return [];
    let sp = null;
    try { sp = eng && typeof eng.splCalibration === 'function' ? eng.splCalibration(micCal, { input: { label: inLabel, channel: inCh } }) : null; } catch { sp = null; }
    return calNotes(micCal, sp);
  }, [micCal, eng, inLabel, inCh]);
  // ux-spec v1.154: the cal file's gain (badge) and the mic's gain from its device label (mismatch text)
  const calGainNow = splAxis && Number.isFinite(splAxis.gainDb) ? splAxis.gainDb : null;
  const micGainNow = (() => { try { return eng && typeof eng.micGainFromLabel === 'function' ? eng.micGainFromLabel(inLabel) : null; } catch { return null; } })();
  const livePanels = useMemo(() => {
    const rta = live?.rta;
    const off = splAxis && rta && rta.calibrated ? splAxis.offsetCalibratedDb : 0;
    const sh = (y) => (off && y ? Array.from(y, (v) => v + off) : y);
    const s = [];
    if (rta && rta.fHz) {
      const db = rta.dbfs;   // never applyCal on live series: the worker calibrates when setMicCal was given (team-lead ruling)
      s.push({ id: 'mic', role: 'live', channelRole: 'mic', source: 'live', x: rta.fHz, y: sh(db), label: 'mic' });
      if (rta.peakDbfs) {
        const pk = rta.peakDbfs;
        s.push({ id: 'mic-peak', role: 'peak-hold', channelRole: 'mic', source: 'live', x: rta.fHz, y: sh(pk), label: 'peak hold' });
      }
    }
    const pr = progOpen ? live?.programme?.rta : null;   // only while a programme input is open (the last event stays cached)
    // ux-spec v1.119 §12.2: no overlay across units: on the mic's SPL axis the dBFS programme / stimulus traces are left out
    if (pr && pr.fHz && !off) s.push({ id: 'programme', role: 'programme', channelRole: 'programme', source: 'live', x: pr.fHz, y: pr.dbfs, label: 'programme' });
    // BUG-044: the live worker's in-memory room noise on this RTA's own bands (current cal) wins over the stored history
    const liveAmb = ambient && ambient.setup && rta && rta.ambient && rta.ambient.dbfs && rta.ambient.status !== 'missing' ? { fHz: rta.fHz, dbfs: rta.ambient.dbfs, calibrated: !!rta.calibrated, setup: true, stale: rta.ambient.status === 'stale' } : null;
    const amb = liveAmb || ambient;
    if (amb && amb.fHz) {
      // same scale as the mic trace: calibrate an uncalibrated ambient exactly when the live RTA is calibrated (never twice)
      const y = !amb.calibrated && rta && rta.calibrated && micCal && eng && eng.display ? eng.display.applyCal({ db: amb.dbfs }, amb.fHz, micCal).db : amb.dbfs;
      s.push({ id: 'ambient', role: 'ambient-ref', channelRole: 'noise', source: 'live', x: amb.fHz, y: sh(y), label: amb.setup ? `room noise (Setup${amb.stale ? ', out of date' : ''})` : 'ambient (pre-roll)' });
    }
    const overlays = limitedBands(rta);
    if (stimulus && !off) {
      const seen = new Map();
      for (const [out, sp] of Object.entries(stimulus)) {
        const k = sp.dbfs ? Array.from(sp.dbfs).slice(0, 8).join(',') : out;
        const ch = channels.find((c) => String(c.out) === out);
        if (seen.has(k)) { seen.get(k).label += `, ${ch ? ch.name : out}`; continue; }
        const e = { id: `stim-${out}`, role: 'stimulus', channelRole: ch ? ch.role : out, source: 'live', x: sp.fHz, y: sp.dbfs, label: `output (digital): ${ch ? ch.name : out}` };
        seen.set(k, e); s.push(e);
      }
    }
    // UX P1: the mic (base layer) always in view — 60 → 80 dB → follow the mic, the programme marked as clipped above
    const mx = (y) => { let m = -Infinity; if (y) for (const v of y) if (Number.isFinite(v) && v > m) m = v; return Number.isFinite(m) ? m : NaN; };
    const win = liveWindow(rta && rta.dbfs ? mx(rta.dbfs) + off : NaN, pr && pr.dbfs && !off ? mx(pr.dbfs) : NaN);
    if (win && win.clipped) overlays.push({ type: 'hline', y: win.range[1] - 1, stroke: '#b39ddb', dash: [6, 3], label: 'programme above ↑', align: 'right' });
    return s.length ? [{ id: 'live', kind: 'mag', height: 1, window: 60, unit: off ? '≈ dB SPL' : 'dBFS', series: s, overlays, ...(win ? { yRange: win.range } : {}) }] : [];
  }, [live && live.rta, live && live.programme, progOpen, stimulus, ambient, micCal, eng, splAxis]);
  const panels = useMemo(() => (ctx ? [{ id: 'ctx', kind: 'mag', height: 1, window: 30, series: ctx.series }] : []), [ctx]);
  if (!hasSession) return null;
  const setSize = (v) => { setUi({ dockSize: v }); services.db && services.db.setSetting('dockSize', v); };
  if (route === 'dashboard') {
    // §10.2 Diff (P1, D-039): mic − programme, analysis only; needs an open programme input and ≥ τ of data
    const pd = progOpen ? live?.programme?.diff : null;
    const diffWhy = !progOpen ? 'Open a programme input in Setup first (analysis only: einmessen plays nothing).' : !pd ? 'Waiting for the programme analysis…' : null;
    const diffReady = pd && pd.status === 'running';
    const diffMode = diffOn && !diffWhy;
    const tau = pd ? Math.round(pd.tauS) : 15;
    const warns = (pd && pd.warnings) || [];
    // BUG-044 (architecture §13.2): the chip follows the live worker's in-memory ambient ('ok' | 'stale' | 'missing')
    const refChip = pd ? diffRefChip({ status: pd.ambient, warnings: warns, roomNoise: store.get().session?.roomNoise || null }) : null;
    // UX: the room noise is recorded with the music OFF, so the dashboard only links to Setup §5 and starts nothing
    const toNoise = () => { setUi({ disclosures: { ...store.get().ui.disclosures, 'setup.noise': true }, setupFocus: 'noise' }); location.hash = '#/setup'; };
    const diffAbout = 'Approximate magnitude from programme (power ratio): no phase, no coherence, biased by room noise and reverb.';   // ux-spec v1.28 §10.2.4, verbatim
    const diffPlot = !diffReady
      ? html`<div class="lane-empty dim small" data-testid="dash-diff-wait">Collecting (${tau} s average needed)… The difference needs at least ${tau} s of music on both the mic and the programme input.</div>`
      : html`<div class="diff-wrap"><div class="small diff-label" data-testid="dash-diff-label"><span class="dim">≈ magnitude from programme · not a measurement</span>
            <span class="info-i" data-tip="term.rta-diff" data-tip-value=${diffAbout} tabindex="0" aria-label="About the mic − programme curve">ⓘ</span>
            ${refChip ? html`<span class="status warn" data-tip="term.room-noise" tabindex="0" data-testid="dash-diff-noref">! ${refChip.text}</span>` : null}
            ${refChip && refChip.link ? html`<button type="button" class="btn quiet small" data-tip="term.room-noise" data-tip-value="Opens Setup → Room noise. Turn the music off first; nothing starts by itself." data-testid="dash-diff-to-noise" onClick=${toNoise}>${refChip.link}</button>` : null}</div>
          <${PlotStack} panels=${[{ id: 'diff', kind: 'mag', height: 1, yRange: diffYRange(pd.diffDb), unit: 'dB', series: [{ id: 'diff', role: 'rta-diff', channelRole: 'programme', source: 'live', x: pd.fHz, y: pd.diffDb, label: 'mic − programme' }, ...snapshotSeries(traces, 'diff')] }]}
            xRange=${FREQ_PRESETS.full} resetRange=${FREQ_PRESETS.full} fade=${false} syncKey="dash" heading="Mic − programme" testid="dash-diff-plot" /></div>`;
    const dashLive = livePanels.map((p, i) => ({ ...p, height: 1, ...(i === 0 ? { series: [...p.series, ...snapshotSeries(traces, 'rta')] } : {}) }));
    const livePlot = open && livePanels.length ? html`<${PlotStack} panels=${dashLive} xRange=${FREQ_PRESETS.full} resetRange=${FREQ_PRESETS.full} fade=${false} syncKey="dash" heading="RTA" testid="dash-rta" />`
      : html`<div class="lane-empty dim small">${open ? 'Waiting for the live spectrum…' : 'Audio not open — open it in Setup to see SPL and the live spectrum. The dashboard plays nothing.'}</div>`;
    // §10.2.5: driver selector, trace toggles, deviation readout
    const roles = ctx ? [...new Set(ctx.series.filter((x) => x.role === 'before').map((x) => x.channelRole))] : [];
    const keep = (x) => (x.role === 'target' ? respShow.target : x.role === 'prediction' ? respShow.predicted : respShow.measured && (respDriver === 'all' || x.channelRole === respDriver));
    const respPanels = ctx ? [{ id: 'resp', kind: 'mag', height: 1, window: 30, series: [...ctx.series.filter(keep), ...(ltCtx ? ltCtx.series : [])] }]
      : ltCtx ? [{ id: 'resp', kind: 'mag', height: 1, window: 30, series: ltCtx.series }] : [];   // §13.2: the dashboard response panel shows the live TF too
    const dr = ctx && ctx.designId ? fitRange(store.get().designs?.[ctx.designId]?.result) : null;
    const respPlot = respPanels.length && respPanels[0].series.length ? html`<${PlotStack} panels=${respPanels} xRange=${FREQ_PRESETS.full} resetRange=${FREQ_PRESETS.full} fade=${!!ltCtx} syncKey="dash" heading="Response" testid="dash-response" />`
      : html`<div class="lane-empty dim small">No design yet — the response (measured, predicted, target) appears here after Design.</div>`;
    return html`<section class="dock max dashboard" aria-label="Dashboard" data-testid="dashboard">
      <div class="dash-tiles">
        <div class="dash-tile spl-tile"><${SplBlock} live=${live} size="max" notes=${calNotesNow} gainDb=${calGainNow} micGainDb=${micGainNow} /><${DashCaption} id="spl" /></div>
        <div class="dash-tile"><div class="tile-title" data-tip="ctl.mic-meter" tabindex="0">Meters</div><${MicMeter} guide=${false} />
          <${ProgrammeMeter} live=${live} /><${DashCaption} id="meters" /></div>
        <div class="dash-tile"><div class="tile-title" data-tip="term.monitor-dock" tabindex="0">Status</div><${DashCaption} id="status" /><${DashStatus} /></div>
      </div>
      <div class="dash-body">
        <div class="dash-plots">
          <div class="dash-panel"><div class="tile-title diff-head">${diffMode
              ? html`<span data-tip="term.rta-diff" tabindex="0" data-testid="dash-diff-title">Mic − programme</span> <span class="dim small">· ≥ <span data-tip=${genTip('oct', '1/6 oct')}>1/6 oct</span> · ${tau} s avg · <span data-tip="term.db">dB</span></span>`
              : look === 'colour'
                ? html`<span data-tip="term.live-lane" tabindex="0" data-testid="dash-spectrum-title">Live spectrum</span> <span class="dim small">· <span data-tip=${genTip('oct', '1/24 oct')}>1/24 oct</span> · <span data-tip="term.time-weighting">Fast</span> · ${splAxis ? html`<span data-tip="term.spl-estimate" tabindex="0" data-testid="dash-spectrum-spl">${splAxis.status === 'verified' ? 'dB SPL (calibrator-checked)' : '≈ dB SPL (from the cal file)'}</span>` : html`<span data-tip=${genTip('unit', 'dBFS')}>dBFS</span>`}</span>`
                : html`<span data-tip="term.rta" tabindex="0">FFT RTA</span> <span class="dim small">· <span data-tip=${genTip('oct', '1/3 oct')}>1/3 oct</span> · <span data-tip="term.time-weighting">Slow</span> · <span data-tip="term.dbfs-rms">dBFS</span></span>`}
            ${!diffMode ? html`<${SpectrumLook} look=${look} onChange=${setLook} />` : null}
            <button type="button" class="chip toggle diff-chip" aria-pressed=${diffMode} data-tip="term.rta-diff" data-testid="dash-diff"
              aria-disabled=${diffWhy ? 'true' : undefined} data-tip-reason=${diffWhy || undefined}
              onClick=${() => { if (!diffWhy) setDiffOn(!diffOn); }}>Diff</button>
            ${diffMode || look === 'plot' ? html`<${SnapshotButton} mode=${diffMode ? 'diff' : 'rta'} source=${diffMode ? { layer: 'programme-diff', bands: 6, averaging: tau } : { layer: 'rta', bands: 3, weighting: 'Z', averaging: 'S' }}
              ev=${() => (diffMode ? pd : live?.rta)}
              why=${diffMode ? (diffReady ? null : 'Wait until the Diff is running.') : (open && live?.rta ? null : 'Open audio first: there is no live spectrum to freeze.')} />` : null}</div>
            ${diffMode || look === 'plot' ? html`<${SnapshotChips} mode=${diffMode ? 'diff' : 'rta'} />` : null}
            <${DashCaption} id=${diffMode ? 'diff' : 'rta'} />
            <div class="dash-plot">${diffMode ? diffPlot : look === 'colour' ? html`<${ColourSpectrum} open=${open} liveGen=${liveGen} testid="dash-spectrum-colour" splOffsetDb=${splAxis ? splAxis.offsetCalibratedDb : null} unitName=${!splAxis ? 'dBFS' : splAxis.status === 'verified' ? 'dB SPL' : '≈ dB SPL'} />` : livePlot}</div></div>
          <div class="dash-panel"><div class="tile-title resp-head"><span data-tip="term.context-lane" tabindex="0">Response</span><span class="dim small resp-of">· ${ctx ? ctx.label : '—'}</span>
            ${ctx ? html`<select class="select slim" aria-label="Response driver" data-tip="term.context-lane" value=${respDriver} onChange=${(e) => setRespDriver(e.target.value)}>
              <option value="all">Driver: all</option>${roles.map((r) => html`<option value=${r}>Driver: ${channelName(r)}</option>`)}</select>
              <div class="segmented mini" role="group" aria-label="Response traces">${[['measured', 'Measured avg'], ['predicted', 'Predicted'], ['target', 'Target']].map(([k, l]) => html`<button type="button" aria-pressed=${!!respShow[k]}
                data-tip="term.context-lane" onClick=${() => setRespShow({ ...respShow, [k]: !respShow[k] })}>${l}</button>`)}</div>
              ${dr ? html`<span class="num small resp-dev" data-tip="metric.fit" tabindex="0" data-testid="dash-deviation">Predicted vs target ±${num((dr.mx - dr.mn) / 2, 1)} dB (${freqRange(dr.lo, dr.hi)})</span>` : null}` : null}</div>
            <${DashCaption} id="response" />
            <div class="dash-plot">${respPlot}</div></div>
        </div>
        <aside class="dash-positions" aria-label="Positions"><${PositionList} caption=${html`<${DashCaption} id="positions" />`} /><${RemeasureButton} /></aside>
      </div>
    </section>`;
  }
  return html`<section ref=${dockRef} class=${`dock ${size}${overlay ? ' overlay' : ''}`} aria-label="Monitor dock" data-testid="dock" data-size=${size} data-overlay=${overlay ? 'true' : undefined}>
    <${SplBlock} live=${live} size=${size} notes=${calNotesNow} gainDb=${calGainNow} micGainDb=${micGainNow} />
    <div class="dock-pane">
      <div class="dock-head small">
        <span data-tip="term.monitor-dock" tabindex="0" class="dim">Spectrum</span>
        <span class="chip-toggle mini" aria-pressed="true" data-tip="term.live-lane">Mic</span>
        ${size !== 'strip' ? html`<${SpectrumLook} look=${look} onChange=${setLook} />` : null}
        ${live?.source === 'stand-in' ? html`<span class="status none" data-tip="term.live-lane" data-tip-value="The live analyser (engine §13.1) isn't available yet; the SPL figures come from the input meter, unweighted.">stand-in</span>` : null}
        <span class="dim" data-tip="term.context-lane" tabindex="0">context: ${ctx ? ctx.label : 'none'}</span>
        <span class="spacer"></span>
        <button type="button" class="btn quiet small" aria-label=${size === 'strip' ? 'Normal size' : 'Strip size'} data-tip="ctl.dock-size" onClick=${() => setSize(size === 'strip' ? 'normal' : 'strip')}>${size === 'strip' ? '▔' : '▁'}</button>
      </div>
      ${size !== 'strip' ? html`<div class="dock-lanes">
        <div class="live-lane">${open && look === 'colour' ? html`<${ColourSpectrum} open=${open} liveGen=${liveGen} splOffsetDb=${splAxis ? splAxis.offsetCalibratedDb : null} unitName=${!splAxis ? 'dBFS' : splAxis.status === 'verified' ? 'dB SPL' : '≈ dB SPL'} />` : open && livePanels.length ? html`<${PlotStack} panels=${livePanels} xRange=${FREQ_PRESETS.full} resetRange=${FREQ_PRESETS.full} fade=${false} syncKey="dock" heading="Live lane" testid="dock-live" />`
          : open ? html`<div class="lane-empty dim small">${live?.source === 'stand-in' ? 'Live spectrum needs the live analyser.' : 'Waiting for the live spectrum…'}</div>`
          : html`<div class="lane-empty small">Audio not open — the live spectrum and SPL appear here. <${Button} kind="small" tip="ctl.open-audio" testid="dock-open-audio"
            disabled=${adapterKind === 'off' ? 'Audio is off. Reload the page with ?audio=sim (simulated room) or ?audio=live (real devices) to enable it.' : adapterKind === 'engine-error' ? 'The measurement engine failed to load: reload with the cache cleared.' : false}
            onClick=${() => { location.hash = '#/setup'; }}>Open audio</${Button}></div>`}</div>
        ${ctx ? html`<div class="context-lane"><${PlotStack} panels=${panels} xRange=${FREQ_PRESETS.full} resetRange=${FREQ_PRESETS.full} fade=${!!(ctx && ctx.live)} heading="Context lane" /></div>` : null}
      </div>` : html`<div class="live-lane strip dim small" data-testid="dock-strip-hint" data-tip="ctl.dock-size" tabindex="0" data-tip-value=${open ? "Strip size: the spectrum is hidden. \\ or ▔ shows it." : "Audio not open — SPL and spectrum appear here."}>${open ? html`Strip size: the spectrum is hidden. <kbd>\\</kbd> or ▔ shows it.` : 'Audio not open — SPL and spectrum appear here.'}</div>`}
    </div>
  </section>`;
}

/** `\` toggles strip ↔ normal (ux-spec §12.2). */
export function dockKey(e) {
  if (e.key !== '\\') return false;
  const cur = store.get().ui.dockSize || (window.innerHeight >= 820 && window.innerWidth >= 900 ? 'normal' : 'strip');
  const v = cur === 'strip' ? 'normal' : 'strip';
  setUi({ dockSize: v }); services.db && services.db.setSetting('dockSize', v);
  return true;
}
