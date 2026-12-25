// US-024 "We're live" monitor in Measure (ux-spec §12.8): einmessen plays nothing, it only listens. Start/stop, the
// programme input, `Compare with: Design · Target`, the quality indicator (glyph + words) and the lower lane
// `How it sounds` (the live TF of the mic against the programme, faded by coherence, with the comparison curve ± 3 dB).

import { html } from '../html.js';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useStore, services } from '../context.js';
import { Button, Msg } from './ui.js';
import { PlotStack } from '../plot/stack.js';
import { FREQ_PRESETS, interpLog } from '../plot/data.js';
import { ProgrammeInput } from '../views/setup.js';
import { MONITOR_TEXT, compareCurve } from '../services/monitor.js';
import { qualityLine, QUALITY_TEXT } from '../services/live-quality.js';
import { store } from '../context.js';

/** Latest programme-reference TF event (outside the store; ≤ 10 Hz). */
export function useMonitorTf() {
  const [ev, setEv] = useState(() => (services.monitor ? services.monitor.latest() : null));
  useEffect(() => (services.monitor ? services.monitor.onTf(setEv) : undefined), []);
  return ev;
}

/** The lane panels: live TF (coherence fade) + the comparison curve level-aligned by the engine (alignDb) ± 3 dB. */
export function monitorPanels(ev, cmp, alignDb) {
  if (!ev || !ev.magDb || !ev.fHz) return [];
  const series = [{ id: 'mon-tf', role: 'average', channelRole: 'sum', source: 'live', x: ev.fHz, y: ev.magDb, coherence: ev.coherence || undefined, label: 'mic against programme' }];
  if (cmp && Number.isFinite(alignDb)) {
    const y = Float32Array.from(ev.fHz, (f) => interpLog(cmp.fHz, cmp.db, f) + alignDb);
    series.push({ id: 'mon-cmp', role: 'target', channelRole: 'target', source: 'design', x: ev.fHz, y, label: cmp.label });
    series.push({ id: 'mon-hi', role: 'previous-take', channelRole: 'target', source: 'design', x: ev.fHz, y: Float32Array.from(y, (v) => v + 3), label: '+3 dB' });
    series.push({ id: 'mon-lo', role: 'previous-take', channelRole: 'target', source: 'design', x: ev.fHz, y: Float32Array.from(y, (v) => v - 3), label: '−3 dB' });
  }
  return [{ id: 'mon-mag', kind: 'mag', height: 5, window: 40, series, overlays: [{ type: 'vline', x: 200, dash: [4, 4], label: '200 Hz' }] }];
}

/** The indicator line (readout row and the Measure card). */
export function QualityIndicator({ size = 'normal' }) {
  const m = useStore((s) => s.monitor || {});
  const progOpen = useStore((s) => !!(s.audio.programme && s.audio.programme.channels && !s.audio.programme.lost && !s.audio.programme.error));
  if (m.phase !== 'running') return null;
  const q = !progOpen ? { status: 'cant-judge', reasons: [{ code: 'no-programme' }] } : m.quality || { status: 'collecting', reasons: [{ code: 'collecting' }] };
  const l = qualityLine(q, { compareWith: m.compareWith });
  return html`<div class=${`live-quality ${size} q-${l.state}`} role="status" data-testid="live-quality" data-state=${l.state}>
    <div class="q-line" data-tip="metric.live-quality" tabindex="0">${l.text}</div>
    ${(l.notes || []).map((n) => html`<div key=${n.code} class="q-note small dim" data-tip="metric.live-quality" data-tip-value=${n.value} tabindex="0">${n.text}</div>`)}
    ${l.action === 'choose-programme' && size !== 'readout' ? html`<${Button} kind="small" tip="term.programme-input" testid="monitor-choose-programme"
      onClick=${() => document.querySelector('[data-testid="programme-input"]')?.scrollIntoView({ block: 'nearest' })}>${QUALITY_TEXT.chooseProgramme}</${Button}>` : null}
  </div>`;
}

export function LiveMonitorMain() {
  const m = useStore((s) => s.monitor || { phase: 'idle', compareWith: 'design' });
  const audioOpen = useStore((s) => s.audio.status === 'open');
  const progOpen = useStore((s) => !!(s.audio.programme && s.audio.programme.channels && !s.audio.programme.lost && !s.audio.programme.error));
  const hasDesign = useStore((s) => !!compareCurve(s, 'design'));
  const [err, setErr] = useState(null);
  const ev = useMonitorTf();
  const running = m.phase === 'running';
  const cmp = useMemo(() => compareCurve(store.get(), m.compareWith), [m.compareWith, hasDesign]);
  const panels = useMemo(() => monitorPanels(ev, cmp, m.quality ? m.quality.alignDb : null), [ev, cmp, m.quality && m.quality.alignDb]);
  const why = services.monitor ? services.monitor.blockReason() : 'Not ready.';
  return html`<section class="card live-monitor" data-testid="live-monitor" data-phase=${m.phase}>
    <div class="plot-title small live-head">
      <b data-tip="ctl.live-monitor" data-term="ctl.live-monitor" tabindex="0">Live monitor</b>
      <span class="dim">· einmessen plays nothing</span>
      <span class="spacer"></span>
      <label class="small" data-tip="ctl.live-monitor">Compare with: <select class="select slim" aria-label="Compare with" data-testid="monitor-compare" value=${m.compareWith}
        onChange=${(e) => services.monitor.setCompare(e.target.value)}>
        <option value="design" disabled=${!hasDesign}>Design</option><option value="target" disabled=${!hasDesign}>Target</option></select></label>
    </div>
    ${audioOpen ? html`<${ProgrammeInput} />` : null}
    ${audioOpen && !progOpen ? html`<div class="small dim" data-tip="term.programme-input" tabindex="0">${MONITOR_TEXT.programmeHint}</div>` : null}
    <${QualityIndicator} />
    ${running && m.state === 're-syncing' ? html`<div class="small dim" role="status">${MONITOR_TEXT.resync}</div>` : null}
    <div class="sub-title" data-tip="term.live-tf" tabindex="0">${MONITOR_TEXT.lane}</div>
    <div class="plot-area live-plot">${panels.length ? html`<${PlotStack} panels=${panels} xRange=${FREQ_PRESETS.full} resetRange=${FREQ_PRESETS.full} fade=${true} syncKey="monitor" heading=${MONITOR_TEXT.lane} testid="monitor-plot" />`
      : html`<div class="lane-empty dim small">${running ? (!progOpen ? QUALITY_TEXT.noProgramme : 'Collecting: not enough music analysed yet…') : 'Start monitoring to compare what goes out with what the mic hears. einmessen plays nothing.'}</div>`}</div>
    ${panels.length ? html`<div class="small dim" data-tip="metric.live-quality" tabindex="0">${MONITOR_TEXT.bassInfo} ${m.compareWith === 'design' ? MONITOR_TEXT.areaNote : ''}</div>` : null}
    <div class="row start-row">
      ${running ? html`<${Button} kind="" tip="ctl.live-monitor" testid="monitor-stop" onClick=${() => services.monitor.stop()}>${MONITOR_TEXT.stop}</${Button}>`
        : html`<${Button} kind="primary" tip="ctl.live-monitor" testid="monitor-start" disabled=${why || false}
          onClick=${() => { const r = services.monitor.start(); setErr(r.ok ? null : r.reason); }}>${MONITOR_TEXT.start}</${Button}>`}
    </div>
    ${err ? html`<${Msg} kind="error" text=${err} />` : null}
  </section>`;
}
