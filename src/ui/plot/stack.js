// Preact wrapper around PlotGroup: <PlotStack panels=… xRange=… />. Creates the group once; prop changes go through
// setPanels/setXRange/setState (never rebuilding instances, architecture §5.3).
import { html } from '../html.js';
import { useEffect, useRef } from 'preact/hooks';
import { PlotGroup } from './group.js';
import { FREQ_PRESETS, FREQ_PRESET_LABELS } from './data.js';

export function PlotStack({ panels, xKind = 'freq', xRange, resetRange, onXRange, onCursor, syncKey, fade = true, stale = false, computing = false, heading, readoutNote, testid, staggerBuild = false, class: cls = '' }) {
  const el = useRef(null), group = useRef(null), cb = useRef(onXRange), cc = useRef(onCursor);
  cb.current = onXRange; cc.current = onCursor;
  useEffect(() => {
    group.current = new PlotGroup(el.current, { xKind, xRange, resetRange, syncKey, title: heading, readoutNote, fade, staggerBuild, onXRange: (r) => cb.current && cb.current(r), onCursor: (c) => cc.current && cc.current(c) });
    return () => { group.current.destroy(); group.current = null; };
  }, []);
  useEffect(() => { group.current.setPanels(panels); }, [panels]);
  useEffect(() => { if (xRange) group.current.setXRange(xRange, { silent: true }); }, [xRange && xRange[0], xRange && xRange[1]]);
  useEffect(() => { group.current.opts.resetRange = resetRange; group.current.opts.readoutNote = readoutNote; }, [resetRange, readoutNote]);
  useEffect(() => { group.current.setFade(fade); }, [fade]);
  useEffect(() => { group.current.setState({ stale, computing }); }, [stale, computing]);
  return html`<div class=${`plot-host ${cls}`} ref=${el} data-testid=${testid}></div>`;
}

/** Range preset buttons (ux-spec §4.1). */
export function RangePresets({ value, onChange }) {
  return html`<div class="segmented" role="group" aria-label="Frequency range">
    ${Object.keys(FREQ_PRESETS).map((k) => html`<button type="button" aria-pressed=${value === k} data-tip="ctl.range-preset"
      onClick=${() => onChange(k, FREQ_PRESETS[k])}>${FREQ_PRESET_LABELS[k]}</button>`)}
  </div>`;
}
