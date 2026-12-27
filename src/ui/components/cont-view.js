// ux-spec v1.200–v1.205 §10.3.6: the continuous take's live view (main area while a 'cont' take plays). One magnitude plot
// with all outputs (average faded by coherence, the newest loop thin behind), P toggles phase, one coherence strip per
// output; status line, averaging, Reset averaging; right column per output; ■ Finish take. Display only: it adds no stop,
// warning, threshold, hold or confirmation (E-108).
import { html } from '../html.js';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useStore, services } from '../context.js';
import { Button } from './ui.js';
import { MicMeter } from './meter.js';
import { PlotStack } from '../plot/stack.js';
import { FREQ_PRESETS } from '../plot/data.js';
import { placeholderFeed, contPlotFit, contPanels, contRows, contStatusText, settleText, CONT_AVERAGING_CHOICES, CONT_DEFAULT_AVERAGING, averagingLabel, cohCollecting } from '../state/cont.js';

/** The latest feed event (outside the store; drawn at the frame rate, older events dropped by the service). */
export function useContFeed() {
  const [ev, setEv] = useState(() => (services.cont ? services.cont.latest() : null));
  useEffect(() => (services.cont ? services.cont.onFeed(setEv) : undefined), []);
  return ev;
}

export function ContLive() {
  const session = useStore((s) => s.session);
  const c = useStore((s) => s.cont || { phase: 'idle', averaging: CONT_DEFAULT_AVERAGING });
  const feed = useContFeed();
  const [phase, setPhase] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => { if (c.phase !== 'running') return undefined; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [c.phase]);
  useEffect(() => {   // P toggles the phase panel (as in the live TF), not while typing
    const on = (e) => { if ((e.key === 'p' || e.key === 'P') && !e.metaKey && !e.ctrlKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) setPhase((v) => !v); };
    window.addEventListener('keydown', on); return () => window.removeEventListener('keydown', on);
  }, []);
  const chans = session.setup.channels;
  const outs = chans.map((ch) => ({ out: ch.out, name: ch.name, role: ch.role }));
  const name = (o) => (chans.find((ch) => ch.out === o) || {}).name || `output ${o + 1}`;
  const plotRef = useRef(null);
  const [avail, setAvail] = useState(null);
  useLayoutEffect(() => {   // the px from the plot's top to the bottom of the visible scrolling area (the dock stays where it is)
    const el = plotRef.current; if (!el) return undefined;
    const scroller = (() => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowY; if (o === 'auto' || o === 'scroll') return p; } return null; })();
    const measure = () => { const top = el.getBoundingClientRect().top, bottom = scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight; setAvail(Math.floor(bottom - top - 8)); };
    // BUG-141: a window resize and the scroller's observer measure once, after the next frame as a task of its own, so the
    // plot's own re-lay (its observer, next frame) and this re-render (setPanels) don't share one long task
    let pend = 0, tmo = 0;
    const later = () => { if (pend || tmo) return; pend = requestAnimationFrame(() => { pend = 0; tmo = setTimeout(() => { tmo = 0; measure(); }, 0); }); };
    measure();
    window.addEventListener('resize', later);
    const ro = typeof ResizeObserver === 'function' && scroller ? new ResizeObserver(later) : null; if (ro) ro.observe(scroller);
    return () => { window.removeEventListener('resize', later); if (ro) ro.disconnect(); if (pend) cancelAnimationFrame(pend); if (tmo) clearTimeout(tmo); };
  }, [c.phase]);
  const fit = contPlotFit(avail, outs.length, { phase });
  const placeholder = useMemo(() => placeholderFeed(outs), [chans]);
  const panels = useMemo(() => contPanels(feed || placeholder, outs, { phase, stripPx: fit.stripPx }), [feed, placeholder, phase, chans, fit.stripPx]);
  const rows = contRows(feed, name);
  const avg = c.averaging ?? CONT_DEFAULT_AVERAGING;
  // ux-spec v1.211: {k} = the complete loops played since the start (the engine's completeLoops; counts up), never nEff
  const loops = feed && Number.isFinite(feed.completeLoops) ? feed.completeLoops : 0;
  const loopS = feed && Number.isFinite(feed.periodS) ? feed.periodS : c.loopS;
  const elapsedS = c.startedAt ? (Date.now() - c.startedAt) / 1000 : 0;
  const settle = settleText(avg, loopS);
  const running = c.phase === 'running';
  // BUG-141 (worker-live ×4 on 77a4a7f): ■ Finish take keeps its place while preparing and analysing (hidden, not removed),
  // so the header never re-wraps at the take's end and the plot isn't re-measured and re-laid while the gate still runs
  return html`<section class="card cont-live" data-testid="cont-live" data-phase=${c.phase}>
    <div class="row cont-head small">
      <span data-tip="term.cont-take" tabindex="0" data-testid="cont-status">${contStatusText({ loops, elapsedS, loopS })}</span>
      <span class="lbl" data-tip="ctl.cont-averaging">Averaging</span>
      <div class="segmented mini" role="group" aria-label="Averaging">${CONT_AVERAGING_CHOICES.map((v) => html`<button type="button" aria-pressed=${avg === v} data-tip="ctl.cont-averaging"
        data-testid=${`cont-avg-${v}`} onClick=${() => services.cont && services.cont.setAveraging(v)}>${averagingLabel(v)}${v === 'inf' ? '' : v === 16 ? ' loops' : ''}</button>`)}</div>
      ${settle ? html`<span class="dim" data-tip="ctl.cont-averaging" tabindex="0" data-testid="cont-settle">${settle}</span>` : null}
      <${Button} kind="small" tip="ctl.cont-averaging" testid="cont-reset-avg" disabled=${running ? false : 'Starts with the take.'} onClick=${() => services.cont.resetAveraging()}>Reset averaging</${Button}>
      <span class=${running ? 'cont-finish-slot' : 'cont-finish-slot off'} aria-hidden=${running ? undefined : 'true'}><${Button} kind="primary small" tip="ctl.finish-take" testid="cont-finish"
        disabled=${running ? false : 'Only while the take runs.'} onClick=${() => running && services.cont.finish()}>■ Finish take</${Button}></span>
    </div>
    <div class="cont-body">
      <div class="plot-area cont-plot" ref=${plotRef} style=${`height:${fit.heightPx}px`} data-strip-px=${fit.stripPx}>${panels.length ? html`<${PlotStack} panels=${panels} xRange=${FREQ_PRESETS.full} resetRange=${FREQ_PRESETS.full} fade=${true} syncKey="cont" heading="Continuous take" testid="cont-plot" staggerBuild=${true} />`
        : html`<div class="dim small panel-pad" data-testid="cont-waiting">${running ? 'collecting' : ''}</div>`}
        ${cohCollecting(feed) && running ? html`<div class="dim small" data-tip="term.coherence" tabindex="0" data-testid="cont-coh-collecting">collecting</div>` : null}</div>
      <aside class="cont-rows small" aria-label="Per output"><div class="cont-mic" data-testid="cont-mic"><${MicMeter} guide=${false} /></div>${rows.map((r) => html`<div class="cont-row" key=${r.out} data-testid=${`cont-row-${r.out}`}>
        <b>${r.name}</b>
        <span data-tip="term.arrival" tabindex="0">${r.delay}</span>
        <span data-tip="term.polarity" tabindex="0" data-testid=${`cont-polarity-${r.out}`}>polarity ${r.polarity}</span>
        <span data-tip="term.q10" tabindex="0">${r.quality}</span>
        ${r.reverb ? html`<div class="dim">${r.reverb}</div>` : null}</div>`)}</aside>
    </div>
  </section>`;
}
