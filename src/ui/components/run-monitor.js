// Run monitor (ux-spec §11, D-040): while a run is active the Measure main area shows the separated drivers (running
// average from the engine's `block` events) and the convergence strip; "Played & heard" lives in the monitor dock.
// Interim results are display only and never stored. Mic cal is applied as a view (display.applyCal, D-016).
import { html } from '../html.js';
import { sourceLine } from '../sourceline.js';   // ux-spec §3.9.1/§3.9.2
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useStore, store, services } from '../context.js';
import { PlotStack } from '../plot/stack.js';
import { FREQ_PRESETS } from '../plot/data.js';
import { MicMeter } from './meter.js';
import { num, clock } from '../format.js';
import { chClass } from '../state/selectors.js';
import { engine } from '../services/engine.js';
import { interimLabel, q10Trend, firstResultEtaS } from '../services/measure.js';
import { channelCurves } from '../analyze/compute.js';
import { genTip } from '../tips-gen.js';
import { activeTakeMap } from '../state/takes.js';

const WARN_CHIPS = { 'hf-preliminary': ['HF preliminary', 'term.hf-preliminary'], unsettled: ['unsettled', 'term.unsettled'], 'drift-provisional': ['drift provisional', 'term.drift-provisional'] };
const SNR_SOURCE = { ambient: 'SNR (est. from room noise)', blocks: 'SNR' };
const worstOrder = ['unsettled', 'preliminary', 'converging', 'stable'];

function useEngine() {
  const [eng, setEng] = useState(null);
  useEffect(() => { engine().then(setEng); }, []);
  return eng;
}

export function RunMonitor() {
  const mo = useStore((s) => s.measure.monitor);
  const phase = useStore((s) => s.measure.phase);
  const pr = useStore((s) => s.measure.progress);
  const pending = useStore((s) => s.measure.pendingResult);
  const session = useStore((s) => s.session);
  const micCal = useStore((s) => (s.micCal && s.micCal.id === s.session.setup.micCalId ? s.micCal : null));
  const learning = useStore((s) => !!s.ui.learning);
  const eng = useEngine();
  const chans = session.setup.channels;
  const last = mo?.blocks?.at(-1) || null;
  const B = last?.blocks ?? pr?.blocks ?? session.setup.blocks;
  const final = phase === 'review' && pending ? pending.measurement : null;
  // §11 / U2: in review, the take this run would replace (same position) as a dashed "previous take" reference
  const prevId = useStore((s) => {
    if (!final) return null;
    const id = s.session ? activeTakeMap(s.session, s.measurements || {})[final.positionId] : null;   // US-011: the current active take
    return id && id !== final.id ? id : null;
  });
  const [prev, setPrev] = useState(null);
  useEffect(() => {
    let on = true; setPrev(null);
    if (prevId && services.db) services.db.measurements.get(prevId).then((m) => { if (on) setPrev(m || null); }).catch(() => {});
    return () => { on = false; };
  }, [prevId]);

  const series = useMemo(() => {
    if (!eng) return [];
    const out = [];
    if (final && final.status !== 'aborted') {
      const fHz = mo?.grid || eng.display.logGrid(20, 20000, 48);
      for (const ch of final.channels) {
        const c = channelCurves(eng.display, final, ch, { fHz, smoothing: '1/6', micCal });
        out.push({ id: `final-${ch.out}`, role: 'final', channelRole: ch.role, source: 'measurement', x: fHz, y: c.magDb, snr: c.snrDb || undefined, label: `${ch.role} final` });
      }
      if (prev && prev.channels) for (const ch of prev.channels) {
        try {
          const c = channelCurves(eng.display, prev, ch, { fHz, smoothing: '1/6', micCal });
          out.push({ id: `prev-${ch.out}`, role: 'previous-take', channelRole: ch.role, source: 'measurement', x: fHz, y: c.magDb, label: `${ch.role} previous take` });
        } catch { /* an old record without the fields this needs: no overlay */ }
      }
      return out;
    }
    if (!last || !mo.grid) return out;
    for (const [out_, d] of Object.entries(last.perDriver || {})) {
      const ch = chans.find((c) => String(c.out) === out_);
      const role = ch ? ch.role : out_;
      const mag = micCal ? eng.display.applyCal({ db: d.magDb }, mo.grid, micCal).db : d.magDb;   // interim magnitudes are raw
      const lab = interimLabel({ block: last.block, deltaDb: d.deltaDb }, B);
      out.push({ id: `int-${out_}`, role: 'interim', alpha: lab.alpha, channelRole: role, source: 'measurement', x: mo.grid, y: mag, snr: last.block >= 2 ? d.snrDb : undefined, label: `${ch ? ch.name : role}` });
    }
    return out;
  }, [eng, last, final, micCal, mo && mo.grid, prev]);
  const panels = useMemo(() => (series.length ? [{ id: 'sep', kind: 'mag', height: 1, series,
    overlays: final ? [] : [{ type: 'xband', x0: 10000, x1: 24000, hatch: 'rgba(226,192,57,0.18)', label: 'preliminary' }] }] : []), [series, final]);

  if (!mo) return null;
  const labels = last ? Object.values(last.perDriver || {}).map((d) => interimLabel({ block: last.block, deltaDb: d.deltaDb }, B)) : [];
  const worst = final ? { text: 'final', cls: 'ok' } : labels.sort((a, b) => worstOrder.indexOf(a.key) - worstOrder.indexOf(b.key))[0];
  const eta = firstResultEtaS(pr, chans.length);
  const stopped = mo.stopped;
  return html`<section class=${`card run-monitor${stopped ? ' stopped' : ''}${learning ? ' learning' : ''}`} data-testid="run-monitor" aria-live="polite">
    <div class="rm-body">
      <div class="rm-main">
        <div class="plot-title small"><b data-tip="term.interim-result" data-term="term.interim-result" tabindex="0">Separated per driver</b>
          <span class="dim"><span data-tip=${genTip('oct', '1/6 oct')} tabindex="0">1/6 oct</span> · <span data-tip="term.magnitude" tabindex="0">magnitude</span></span>
          ${worst ? html`<span class=${`status ${worst.cls}`} data-tip=${final ? 'term.interim-result' : 'term.convergence'} tabindex="0">${worst.text}</span>` : null}
          ${stopped ? html`<span class="status error">Stopped — not saved</span>` : phase === 'analysing' ? html`<span class="dim">Analysing… (drift correction, final separation)</span>` : null}
          <span class="rm-tabs">${[['Phase', 'Phase'], ['Group delay', 'GD'], ['Impulse response', 'IR']].map(([t, sh]) => html`<button type="button" class="chip-toggle mini" aria-disabled="true" data-tip="term.interim-result"
            aria-label=${t} data-tip-value=${t} data-tip-reason=${final ? 'See them in Analyze after Keep.' : 'Available when the run is analysed.'}><span class="t-long">${t === 'Impulse response' ? 'IR' : t}</span><span class="t-short" aria-hidden="true">${sh}</span></button>`)}</span></div>
        ${learning ? html`<div class="learn-caption">Each speaker's response, pulled apart from the mix. It gets steadier with every block.</div>` : null}
        <div class=${`plot-area rm-plot${final ? ' rm-final' : ''}`} key=${final ? 'final' : 'interim'}>${panels.length ? html`<${PlotStack} panels=${panels} xRange=${FREQ_PRESETS.full} resetRange=${FREQ_PRESETS.full} fade=${!!final || (last && last.block >= 2)}
            heading="Separated per driver" readoutNote=${final ? 'final' : last ? `block ${last.block}/${B}` : ''} testid="run-monitor-plot" />`
          : html`<div class="rm-empty dim"><span class="spinner"></span> ${eta !== null && phase === 'playing' ? html`Separating after block 1 — <span class="num">${clock(eta)}</span>` : phase === 'countdown' ? 'Starts soon…' : 'Waiting for the first block…'}</div>`}</div>
        <${Convergence} mo=${mo} chans=${chans} B=${B} learning=${learning} />
      </div>
      <aside class="rm-side">
        <${MicMeter} guide=${false} />
        <div class="sub-title" style="margin-top: var(--sp-3)">Drivers</div>
        ${chans.map((c) => { const d = last?.perDriver?.[String(c.out)]; return html`<div class="rm-driver" key=${c.out}><span class=${`chip ch ${chClass(c.role, c)}`}>${c.name}</span>
          <span class="num" data-tip="term.q10" tabindex="0">Q10 ${d && Number.isFinite(d.q10Db) ? num(d.q10Db, 0) : '—'}</span>
          <span class="dim small" data-tip="term.snr-source" tabindex="0" data-tip-value=${sourceLine('snrSource')}>${d ? (last.block >= 3 ? 'SNR' : d.snrSource === 'ambient' ? 'SNR est. (room noise)' : `SNR prelim. (${last.block} blocks)`) : ''}</span></div>`; })}
        ${mo.driftPpm !== null && mo.driftPpm !== undefined ? html`<div class="small dim" data-tip="term.drift-provisional" tabindex="0">drift ${num(mo.driftPpm, 2)} ppm (provisional)</div>` : null}
      </aside>
    </div>
  </section>`;
}

function Convergence({ mo, chans, B, learning }) {
  const cells = Array.from({ length: B }, (_, i) => i + 1);
  return html`<div class="convergence">
    <div class="small dim conv-head" data-tip="term.convergence" data-term="term.convergence" tabindex="0">Convergence — Q10 should rise ~3 dB from block 1 to 2, ~1.8 dB from 2 to 3</div>
    ${learning ? html`<div class="learn-caption">Δ shrinking and Q10 rising means the result is settling. Big jumps suggest a noise event.</div>` : null}
    ${chans.map((c) => {
      const key = String(c.out);
      const evs = cells.map((b) => mo.blocks.find((x) => x.block === b)?.perDriver?.[key] ?? null);
      const lastIdx = evs.reduce((a, e, i) => (e ? i : a), -1);
      const lab = lastIdx >= 0 ? interimLabel({ block: lastIdx + 1, deltaDb: evs[lastIdx].deltaDb }, B) : null;
      return html`<div class="conv-row" key=${key} style=${`--conv-blocks:${B}`}><span class=${`chip ch ${chClass(c.role, c)}`}>${c.name}</span>
        ${cells.map((b, i) => { const e = evs[i]; const tr = e && i > 0 && evs[i - 1] ? q10Trend(evs[i - 1].q10Db, e.q10Db, b) : null;
          return html`<span class="conv-cell num" data-tip="metric.block-delta" tabindex="0" data-tip-value=${sourceLine('blockDelta', { value: tr ? tr.hint : null })}>b${b} ${e ? html`${Number.isFinite(e.deltaDb) ? `Δ ${num(e.deltaDb, 1)} dB` : 'Δ —'} · Q10 ${Number.isFinite(e.q10Db) ? num(e.q10Db, 0) : '—'} ${tr ? tr.arrow : ''}` : '…'}</span>`; })}
        ${lab ? html`<span class=${`status ${lab.cls}`} data-tip=${lab.key === 'unsettled' ? 'term.unsettled' : 'term.convergence'} tabindex="0"
          data-tip-value=${lab.key === 'unsettled' ? 'Disturbance or time variance? Someone walked through, the mic moved?' : undefined}>${lab.text}</span>` : null}
        ${lastIdx >= 0 ? (evs[lastIdx].warnings || []).map((w) => WARN_CHIPS[w] ? html`<span class=${`status ${w === 'unsettled' ? 'warn' : 'none'}`} data-tip=${WARN_CHIPS[w][1]} tabindex="0">${WARN_CHIPS[w][0]}</span>` : null) : null}
      </div>`;
    })}
  </div>`;
}
