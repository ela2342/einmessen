// US-021 / ux-spec v1.94 §10.2.1b: the dock's "Colour" look — a fast, colourful live spectrum (renderer ported from mugge,
// plot/spectrum-renderer.js). Fed from the dock's existing live pipeline (services.live.engineLive): one extra 1/24-octave
// Fast RTA subscription while the canvas is mounted and the tab visible; no new capture. Display only.
import { html } from '../html.js';
import { useEffect, useRef } from 'preact/hooks';
import { services } from '../context.js';
import { createSpectrumRenderer } from '../plot/spectrum-renderer.js';

export const SPECTRUM_TEXT = Object.freeze({
  noSignal: 'No sound from the mic yet. Open audio in Setup, or check that the mic is connected.',
  unit: 'dBFS', freqUnit: 'Hz', splUnit: '≈ dB SPL',
  splCaption: '≈ dB SPL (cal file, not yet verified)',
  aria: (unit) => `Live spectrum of the mic, coloured by level, 1/24 octave, in ${unit}`,   // ux-spec v1.119
  segTip: 'Colour: a fast overview, coloured by level. Plot: the measuring view with snapshots, room noise and exact readouts.',
});
export const SPECTRUM_LOOKS = Object.freeze(['colour', 'plot']);

/** Subscribe the fine RTA on a live client; returns an unsubscribe (never throws). */
export function subscribeFine(live, cb) {
  if (!live || typeof live.subscribe !== 'function') return () => {};
  try { const off = live.subscribe({ layer: 'rta', bands: 24, weighting: 'Z', averaging: 'F' }, cb); return typeof off === 'function' ? off : () => {}; }
  catch { return () => {}; }
}

export function ColourSpectrum({ open, liveGen = 0, testid = 'spectrum-colour', splOffsetDb = null, unitName = 'dBFS' }) {
  const ref = useRef(null);
  const rRef = useRef(null);
  useEffect(() => { if (rRef.current) rRef.current.setAxis(splOffsetDb, Number.isFinite(splOffsetDb) ? SPECTRUM_TEXT.splUnit : null); }, [splOffsetDb]);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || typeof canvas.getContext !== 'function') return undefined;
    const r = createSpectrumRenderer({ canvas, labels: SPECTRUM_TEXT, colors: { bg: getComputedStyle(document.documentElement).getPropertyValue('--bg-plot').trim() || undefined } });
    let off = () => {};
    const attach = () => { off(); off = open && services.live ? subscribeFine(services.live.engineLive, (e) => r.setData(e)) : () => {}; if (!open) r.setData(null); };
    const vis = () => { if (document.visibilityState === 'hidden') { r.stop(); off(); off = () => {}; } else { attach(); r.start(); } };
    rRef.current = r; r.setAxis(splOffsetDb, Number.isFinite(splOffsetDb) ? SPECTRUM_TEXT.splUnit : null);
    attach(); r.start();
    document.addEventListener('visibilitychange', vis);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => r.invalidate()) : null;
    if (ro) ro.observe(canvas);
    return () => { document.removeEventListener('visibilitychange', vis); if (ro) ro.disconnect(); off(); r.destroy(); rRef.current = null; };
  }, [open, liveGen]);
  return html`<canvas ref=${ref} class="spectrum-colour" role="img" aria-label=${SPECTRUM_TEXT.aria(unitName)} data-tip="term.live-lane" tabindex="0" data-testid=${testid}></canvas>`;
}

/** The segmented "Colour · Plot" control (default Colour, remembered per browser). */
export function SpectrumLook({ look, onChange }) {
  return html`<div class="segmented mini" role="group" aria-label="Spectrum look" data-tip="term.live-lane" data-tip-value=${SPECTRUM_TEXT.segTip} data-testid="spectrum-look">
    ${[['colour', 'Colour'], ['plot', 'Plot']].map(([k, l]) => html`<button type="button" aria-pressed=${look === k} data-tip="term.live-lane" data-tip-value=${SPECTRUM_TEXT.segTip} data-testid=${`spectrum-look-${k}`} onClick=${() => onChange(k)}>${l}</button>`)}</div>`;
}
