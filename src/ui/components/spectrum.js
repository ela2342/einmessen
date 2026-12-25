// US-021 / ux-spec v1.94 §10.2.1b: the dock's "Colour" look — a fast, colourful live spectrum (renderer ported from mugge,
// plot/spectrum-renderer.js). Fed from the dock's existing live pipeline (services.live.engineLive): one extra 1/24-octave
// Fast RTA subscription while the canvas is mounted and the tab visible; no new capture. Display only.
import { html } from '../html.js';
import { useEffect, useRef } from 'preact/hooks';
import { services, store } from '../context.js';
import { sentCurve, sentSpectraFor, SENT_TEXT } from '../services/sent.js';   // US-023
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

/** US-023: "Show: Heard · Sent · Both" (ux-spec §12.7; default Heard, remembered per browser). */
export const SHOW_TEXT = Object.freeze({ tip: 'Heard: the mic. Sent: the test signal einmessen sends to the speakers. Compare shapes, not numbers: one is the digital level at your interface, the other what the mic picks up.' });
export function SpectrumShow({ show, onChange }) {
  return html`<div class="segmented mini" role="group" aria-label="Show" data-tip="term.live-lane" data-tip-value=${SHOW_TEXT.tip} data-testid="spectrum-show">
    ${[['heard', 'Heard'], ['sent', 'Sent'], ['both', 'Both']].map(([k, l]) => html`<button type="button" aria-pressed=${show === k} data-tip="term.live-lane" data-tip-value=${SHOW_TEXT.tip} data-testid=${`spectrum-show-${k}`} onClick=${() => onChange(k)}>${l}</button>`)}</div>`;
}

/**
 * US-023: the "Sent to the speakers" pane: the same renderer and axes as the mic, fed from the playing program's stimulus
 * spectrum shifted to the level playing now (adapter.outputLevelNow, polled at 10 Hz). Display only.
 */
export function SentSpectrum({ testid = 'spectrum-sent', programme = null, programmeLabel = null }) {
  // US-024: programme() → the programme input's RTA ({ fHz, dbfs }) while the live monitor runs, else null (test signal)
  const progRef = useRef(programme); progRef.current = programme;
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || typeof canvas.getContext !== 'function') return undefined;
    const r = createSpectrumRenderer({ canvas, labels: { noSignal: SENT_TEXT.nothing, unit: 'dBFS', freqUnit: 'Hz' } });
    let key = null, per = null;
    const tick = () => {
      const a = services.audio, checked = store.get().audio.checked, eng = a && a.adapter && a.adapter.engine;
      const k = checked && checked.playing ? JSON.stringify([checked.kind, checked.outs, checked.levelDbfsRms, checked.stimulusHpHz]) : null;
      if (k !== key) { key = k; per = k ? sentSpectraFor(checked, eng, { planFor: services.measure ? services.measure.planFor : null }) : null; }
      let now = null; try { now = a && a.adapter && a.adapter.raw && typeof a.adapter.raw.outputLevelNow === 'function' ? a.adapter.raw.outputLevelNow() : null; } catch { now = null; }
      const pg = typeof progRef.current === 'function' ? progRef.current() : null;
      if (pg) { r.setData(pg && pg.fHz && pg.dbfs ? { fHz: pg.fHz, dbfs: pg.dbfs } : null); return; }
      r.setData(per && now ? sentCurve(per, now) : null);
    };
    tick(); const t = setInterval(tick, 100); r.start();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => r.invalidate()) : null;
    if (ro) ro.observe(canvas);
    return () => { clearInterval(t); if (ro) ro.disconnect(); r.destroy(); };
  }, []);
  return html`<div class="sent-pane"><div class="pane-label small dim" data-tip="term.live-lane" data-tip-value=${SENT_TEXT.axis} tabindex="0">${programme ? SENT_TEXT.programme(programmeLabel) : SENT_TEXT.testSignal}</div>
    <canvas ref=${ref} class="spectrum-colour" role="img" aria-label=${programme ? "Spectrum of the programme input (what goes to the PA), in dBFS" : "Spectrum of the test signal sent to the speakers, in dBFS"} data-tip="term.live-lane" tabindex="0" data-testid=${testid}></canvas></div>`;
}
