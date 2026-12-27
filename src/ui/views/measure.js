// Step 2 — Measure (ux-spec §1.5, §5.5): position list, guidance, meter, explicit start, segmented progress, result card.
import { html } from '../html.js';
import { sourceLine } from '../sourceline.js';   // ux-spec §3.9.1/§3.9.2
import { canCompare, openCompare, oneTakeText } from './compare.js';   // U6
import { useState, useEffect, useRef } from 'preact/hooks';
import { useStore, services, setUi, store } from '../context.js';
import { levelAboveConfirmedText } from '../services/ladder.js';
import { Button, KV, Msg, Empty } from '../components/ui.js';
import { StartButton, SafetyLink } from '../components/safety.js';
import { LadderStatusRow, useLadderStatus } from '../components/ladder.js';
import { deferUntilPressEnds } from '../press.js';
import { LiveTfMain, LiveTfInspector } from '../components/livetf-view.js';
import { VerifyMain } from '../components/verify-view.js';
import { MicMeter } from '../components/meter.js';
import { readyToMeasure, setupStatus, chClass, channelProblems } from '../state/selectors.js';
import { num, ms as fmtMs, ppm, clock, hhmm, freq, freqRange, samples as fmtSamples } from '../format.js';
import { gradeInfo, lagSpread, likelyCause, makePositions, nextPosition, runVerdict, isUnverified, verificationReasonText, positionSequence, sequenceNextText, sequenceDoneText } from '../services/measure.js';
import { MEASUREMENT_CODES } from '../../contracts/measurement.js';
import { measurementCodeText, measurementCodeShort, invalidTakeText, invalidKeepTip } from '../measurement-texts.js';
import { isContTake, snrFromText, NOT_USED_IN_CONT, loopReadout, CONT_METHOD_NOTE, SHORT_TAKE_NOTE, contPeriods, measureMethod, plannedLoopText, contFailedText } from '../state/cont.js';
import { startVerb, NO_POSITION_LABEL, NO_POSITION_WHY } from '../state/start-label.js';   // dashboard start label
import { activeMeasurements, positionTakeInfo, takeValidity, takeInvalidText, takeNoteTexts, takeNotes, chainGainNoteText } from '../state/takes.js';
import { RunMonitor } from '../components/run-monitor.js';
import { ContLive } from '../components/cont-view.js';
import { engine } from '../services/engine.js';

const updateSession = (fn) => services.session.update(fn);
/** ux-spec v1.103 M3: the sequence over the active takes (one hook for the list, the card and the run panel). */
function useSequence() {
  const session = useStore((s) => s.session);
  const measurements = useStore((s) => s.measurements);
  const byPos = {};
  for (const m of Object.values(activeMeasurements(session, measurements))) byPos[m.positionId] = m;
  return positionSequence(session.positions, byPos);
}

function GradeDots({ m, channels }) {
  if (m && isUnverified(m)) {   // D-047: ◐ unverified (amber) instead of the grades; used in designs like any take (owner, 2026-12-26)
    const why = m.verificationReasons?.length ? `: ${verificationReasonText(m.verificationReasons)}` : '';
    return html`<span class="grade-dots"><span class="gd warn unverified" data-tip="term.unverified-take" tabindex="0" data-testid=${`unverified-${m.positionId}`}
      data-tip-value=${`Unverified${why}. Used in designs like any other take; the design notes it.`}>◐</span></span>`;
  }
  return html`<span class="grade-dots">${channels.map((c) => {
    const ch = m ? m.channels.find((x) => x.out === c.out) : null;
    const g = gradeInfo(ch ? ch.grade : null);
    return html`<span class=${`gd ${g.cls}`} data-tip="term.grade" tabindex="0"
      data-tip-value=${ch ? sourceLine('grade', { value: `${c.name}: ${g.text}${ch.q10Db !== null ? `, Q10 ${num(ch.q10Db, 1)} dB` : ''}` }) : `${c.name}: not measured`}>${g.glyph}</span>`;
  })}</span>`;
}

function PositionMenu({ p, take = null, onClose }) {
  const act = (fn) => () => { onClose(); fn(); };
  const measurements = useStore((s) => s.measurements);
  const setPos = (patch) => updateSession((s) => ({ ...s, positions: s.positions.map((q) => (q.id === p.id ? { ...q, ...patch } : q)) }));
  return html`<div class="menu pos-menu" role="menu">
    <button class="menu-item" role="menuitem" data-tip="ctl.pos-rename" onClick=${act(() => setUi({ dialog: { kind: 'rename-position', id: p.id } }))}>Rename…</button>
    <button class="menu-item" role="menuitem" data-tip="term.mlp" aria-disabled=${p.isMlp ? 'true' : undefined}
      onClick=${act(() => { if (!p.isMlp) updateSession((s) => ({ ...s, positions: s.positions.map((q) => ({ ...q, isMlp: q.id === p.id, bassCluster: q.id === p.id ? true : q.bassCluster })) })); })}>Set as MLP ★</button>
    <button class="menu-item" role="menuitem" data-tip="term.cluster" aria-disabled=${p.isMlp ? 'true' : undefined}
      onClick=${act(() => { if (!p.isMlp) setPos({ bassCluster: !p.bassCluster }); })}>${p.bassCluster ? 'Remove from cluster' : 'Add to cluster ◎'}</button>
    <button class="menu-item" role="menuitem" data-tip="ctl.pos-exclude" onClick=${act(() => setPos({ excluded: !p.excluded }))}>${p.excluded ? 'Include in average' : 'Exclude from average'}</button>
    ${take ? html`<button class="menu-item" role="menuitem" data-tip="ctl.compare-takes" data-testid=${`compare-takes-${p.id}`}
      aria-disabled=${canCompare(measurements, p.id) ? undefined : 'true'} data-tip-reason=${canCompare(measurements, p.id) ? undefined : oneTakeText(p.id)}
      onClick=${act(() => { if (canCompare(measurements, p.id)) openCompare(p.id); })}>Compare takes</button>` : null}
    ${take ? html`<button class="menu-item" role="menuitem" data-tip="term.pin-take" data-testid=${`pin-take-${p.id}`}
      onClick=${act(() => services.measure.pinTake(take.id, !take.pinned))}>${take.pinned ? 'Unpin take' : 'Pin take 📌'}</button>` : null}
    <div class="menu-sep"></div>
    <button class="menu-item danger" role="menuitem" data-tip="ctl.pos-delete" aria-disabled=${p.isMlp ? 'true' : undefined}
      onClick=${act(() => { if (!p.isMlp) setUi({ dialog: { kind: 'delete-position', id: p.id } }); })}>Delete…</button>
  </div>`;
}

export function PositionList({ caption = null } = {}) {
  const session = useStore((s) => s.session);
  const measurements = useStore((s) => s.measurements);
  const active = useStore((s) => s.measure.activePositionId);
  const takeChecks = useStore((s) => s.measure.takeChecks || {});   // US-011 notes of the last kept take per position
  const [menu, setMenu] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    if (!menu) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setMenu(null); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menu]);
  const byPos = {};
  for (const m of Object.values(activeMeasurements(session, measurements))) byPos[m.positionId] = m;   // US-011: the active take
  const chans = session.setup.channels;
  const positions = [...session.positions].sort((a, b) => a.order - b.order);
  const add = () => updateSession((s) => {
    const n = Math.max(0, ...s.positions.map((p) => Number(String(p.id).replace(/^P/, '')) || 0)) + 1;
    return { ...s, positions: [...s.positions, { id: `P${n}`, label: 'custom', order: s.positions.length, weight: 1, bassCluster: false, isMlp: s.positions.length === 0, excluded: false, patternSlot: null, note: '' }] };
  });
  const seq = positionSequence(session.positions, byPos);
  return html`<div class="section-title">Positions</div>${caption}
    ${seq.progress ? html`<div class="small dim seq-progress" role="status" data-testid="seq-progress">${seq.progress}</div>` : null}
    <div class="pos-list" ref=${ref} role="listbox" aria-label="Positions">
      ${positions.map((p) => {
        const m = byPos[p.id];
        const ti = positionTakeInfo(session, measurements, p.id);   // US-011: take n of count; fallback when activeTakeId points nowhere
        return html`<div class=${`pos-row${p.id === active ? ' active' : ''}${p.excluded ? ' excluded' : ''}`} key=${p.id} role="option" aria-selected=${p.id === active}
          tabindex="0" data-tip="ctl.position" data-tip-value=${`${p.id} · ${p.label}${p.note ? ` — ${p.note}` : ''}${m ? ` · measured ${hhmm(m.createdAt)}` : ' · not measured'}${ti.count > 1 ? ` · take ${ti.takeNo} of ${ti.count} active` : ''}`}
          onClick=${() => store.set((s) => (s.measure.phase === 'idle' ? { ...s, measure: { ...s.measure, activePositionId: p.id } } : s))}
          onContextMenu=${(e) => { e.preventDefault(); setMenu(p.id); }}>
          <span class="star" aria-label=${p.isMlp ? 'MLP' : undefined}>${p.isMlp ? '★' : ''}</span>
          <span class="pid num">${p.id}</span>
          <span class="plabel">${p.label}${p.bassCluster && !p.label.startsWith('◎') ? html` <span class="cluster" data-tip="term.cluster" data-term="term.cluster" tabindex="0" aria-label="cluster">◎</span>` : null}</span>
          <${GradeDots} m=${m} channels=${chans} />
          <span class="ptime num">${m ? hhmm(m.createdAt) : ''}${ti.count > 1 ? html` <span class="take-no dim" data-tip="term.take" tabindex="0" data-testid=${`take-no-${p.id}`}
            data-tip-value=${`Take ${ti.takeNo} is active; ${ti.count - 1} older take${ti.count > 2 ? 's are' : ' is'} kept in this session.`}>t${ti.takeNo}</span>` : null}</span>
          ${(() => { const v = m ? takeValidity(session, m) : null; const why = takeInvalidText(v, session); return why ? html`<span class="take-fallback take-invalid small" data-tip="term.take" tabindex="0" data-testid=${`take-invalid-${p.id}`}
            data-tip-value=${`Left out of designs and averages: ${why}. Measure this position again, or restore the setup.`}>✕ invalid: ${why}</span>` : null; })()}
          ${m ? takeNotes(session, m).map((n) => chainGainNoteText(n, session)).filter(Boolean).map((t, i) => html`<span class="take-fallback small dim" key=${`cg-${i}`} data-tip="term.take" tabindex="0" data-tip-value=${t} data-testid=${`take-chain-gain-${p.id}`}>ⓘ chain gain changed</span>`) : null}
          ${m && m.pinned ? html`<span class="small" data-tip="term.pin-take" tabindex="0" data-testid=${`pinned-${p.id}`} data-tip-value="This take keeps its raw recording when a newer take replaces it.">📌</span>` : null}
          ${takeNoteTexts(takeChecks[p.id], p.id).map((n) => html`<span class=${`take-fallback small ${n.kind === 'warn' ? 'warn-text' : 'dim'}`} key=${n.code} data-tip="term.take" tabindex="0" data-testid=${`take-note-${p.id}`}>${n.text}</span>`)}
          ${ti.fallback ? html`<span class="take-fallback warn-text small" data-tip="term.take" tabindex="0" data-testid=${`take-fallback-${p.id}`}
            data-tip-value="The chosen take of this position is gone, so the newest take is used. Designs that used the old take are out of date.">ⓘ newest take used</span>` : null}
          <button type="button" class="btn quiet icon small" aria-label=${`Options for ${p.id}`} data-tip="ctl.pos-menu" onClick=${(e) => { e.stopPropagation(); setMenu(menu === p.id ? null : p.id); }}>⋯</button>
          ${menu === p.id ? html`<${PositionMenu} p=${p} take=${m || null} onClose=${() => setMenu(null)} />` : null}
        </div>`;
      })}
    </div>
    <div class="panel-pad"><${Button} kind="small" tip="ctl.add-position" onClick=${add} testid="add-position">+ Add position</${Button}></div>`;
}

function Schematic({ positions, done, active }) {
  // top-down, head at centre (ux-spec §1.5): cluster at ±10 cm, wide ring at ~45 cm; slots from the default pattern
  // not to scale: the 10 cm cluster is drawn at 1/3 of the wide ring so the points stay readable
  const slotXY = [[0, 0], [-1.5, 0], [1.5, 0], [0, -1.5], [0, 1.5], [-4.5, 0], [4.5, 0], [0, -4.5], [0, 4.5]];
  const sc = 20, c = 110;
  return html`<svg class="schematic" viewBox="0 0 220 220" width="220" height="220" role="img" aria-label="Measurement positions, top view" data-tip="ctl.pattern" tabindex="0">
    <circle cx=${c} cy=${c} r=${4.5 * sc} class="ring" />
    <circle cx=${c} cy=${c} r=${1.5 * sc} class="ring inner" />
    <text x=${c} y="12" class="lbl" text-anchor="middle">speakers ↑</text><text x="4" y="216" class="lbl">not to scale</text>
    ${positions.map((p) => {
      const xy = p.patternSlot !== null && p.patternSlot !== undefined && slotXY[p.patternSlot] ? slotXY[p.patternSlot] : null;
      if (!xy) return null;
      const x = c + xy[0] * sc, y = c + xy[1] * sc;
      const cls = `pt${done.has(p.id) ? ' done' : ''}${p.id === active ? ' next' : ''}${p.excluded ? ' excluded' : ''}`;
      return html`<g class=${cls} key=${p.id}><circle cx=${x} cy=${y} r=${p.isMlp ? 7 : 5.5} />
        <text x=${x} y=${y - 10} text-anchor="middle">${p.id}</text></g>`;
    })}
  </svg>`;
}

function Guidance() {
  const session = useStore((s) => s.session);
  const measurements = useStore((s) => s.measurements);
  const active = useStore((s) => s.measure.activePositionId);
  const done = new Set(Object.values(measurements).map((m) => m.positionId));
  const p = session.positions.find((x) => x.id === active);
  const mlp = session.positions.find((x) => x.isMlp);
  const live = session.positions.filter((x) => !x.excluded);
  const seq = useSequence();
  const all = seq.all;   // P1-10: never "all measured" for an empty list (active takes, US-011)
  const nx = p && !all ? sequenceNextText(p) : null;
  return html`<section class="card guidance">
    <div class="guidance-text">
      <h2 class="guide-heading" tabindex="-1" id="guide-heading" data-testid="seq-heading">${all ? sequenceDoneText(seq) : nx ? nx.heading : 'Choose a position'}</h2>
      ${seq.progress && !all ? html`<p class="small dim" data-testid="seq-progress-card">${seq.progress}</p>` : null}
      ${nx ? html`<p data-testid="seq-next">${nx.body}</p>` : null}
      <p class="dim">Mic: same orientation as ${mlp ? mlp.id : 'P1'} (${session.setup.micOrientation}°), ear height, nothing within 50 cm.</p>
      ${all ? html`<p><${Button} kind="primary small" tip="nav.design" testid="seq-next-design" onClick=${() => { location.hash = '#/design'; }}>Next: Design</${Button}> <span class="dim small">or re-measure any position from the list.</span></p>` : null}
      <p class="small dim"><span class="term" tabindex="0" data-tip="ctl.pattern" data-term="ctl.pattern">Pattern</span>: head cluster + wide (${session.positions.length})</p>
    </div>
    <${Schematic} positions=${session.positions} done=${done} active=${active} />
  </section>`;
}

/** Guidance collapsed to one line while a run is active (ux-spec §11.1). */
function GuidanceLine() {
  const session = useStore((s) => s.session);
  const active = useStore((s) => s.measure.activePositionId);
  const p = session.positions.find((x) => x.id === active);
  return html`<div class="guidance-line small"><b>${p ? p.id : ''}</b> — ${p ? p.note || p.label : ''} · mic ${session.setup.micOrientation}°, ear height</div>`;
}

function Progress({ pr, what = null }) {
  const total = pr.blocks * pr.M;
  const pre = Number.isFinite(pr.preambleS) ? pr.preambleS : 0;   // E-70: the strictRamp preamble comes before the pre-roll
  const ramping = pr.elapsedS < pre;
  const played = Math.max(0, pr.elapsedS - pre - pr.prerollS);
  const seg = Math.min(total, Math.floor(played / pr.segS));
  const left = Math.max(0, pr.totalS - pr.elapsedS);
  const blk = Math.min(pr.blocks, Math.floor(seg / pr.M) + 1), sIn = (seg % pr.M) + 1;
  return html`<div class="progress" data-testid="measure-progress">
    <div class="progress-head" data-testid=${what ? 'run-header' : undefined}><span class="progress-what">${what ? html`${what} · ` : null}${ramping ? html`<span class="ramp-up" data-testid="measure-ramping" data-tip="term.level-ladder" tabindex="0" data-tip-value=${sourceLine('ramp', { value: 'The level rises slowly (0.6 dB/s) before the measurement starts, so there is time to react' })}>ramping up… <span class="num">${Math.ceil(pre - pr.elapsedS)}</span> s</span>${' · '}` : null}<span class="term" tabindex="0" data-tip="term.block" data-term="term.block">Block</span> <span class="num" data-tip="term.block" data-tip-value=${sourceLine('runTime', { value: `block ${blk} of ${pr.blocks}` })}>${blk}/${pr.blocks}</span>${' · '}<span class="term" tabindex="0" data-tip="term.segment" data-term="term.segment">segment</span> <span class="num" data-tip="term.segment" data-tip-value=${sourceLine('runTime', { value: `segment ${Math.min(sIn, pr.M)} of ${pr.M}` })}>${Math.min(sIn, pr.M)}/${pr.M}</span></span>
      <span><span class="num" data-tip="metric.time-left" tabindex="0" data-tip-value=${sourceLine('runTime', { value: `${clock(left)} left of ${clock(pr.totalS)}` })}>${clock(left)} left</span>${what ? html` · <span class="dim">Esc stops</span>` : null}</span></div>
    <div class="segments" role="progressbar" aria-valuemin="0" aria-valuemax=${total} aria-valuenow=${seg} aria-label="Captured segments">
      ${Array.from({ length: total }, (_, i) => html`<span class=${`seg${i < seg ? ' done' : i === seg ? ' current' : ''}${i % pr.M === 0 ? ' block-start' : ''}`}></span>`)}
    </div>
  </div>`;
}

/** ux-spec v1.52: E-90 refusal at the start; numbers from the engine's details, else the stored ladder summary. */
function levelAboveText(err) {
  const d = err.details || {};
  const s = store.get().session;
  const out = Number.isFinite(d.out) ? d.out : null;
  const ch = out !== null ? (s?.setup?.channels || []).find((c) => c.out === out) : null;
  const lad = out !== null ? s?.setup?.levelLadder?.channels?.[out] : null;
  return levelAboveConfirmedText({ levelDbfs: d.levelDbfs, driver: ch ? ch.name : 'this driver', confirmedDbfs: Number.isFinite(d.confirmedDbfs) ? d.confirmedDbfs : lad?.confirmedDbfs, marginDb: d.marginDb });
}

function codeText(code, m = null) { return measurementCodeText(code, m, MEASUREMENT_CODES[code]); }


function ResultCard({ pr }) {
  const m = pr.measurement;
  const learning = useStore((s) => !!s.ui.learning);
  const session = useStore((s) => s.session);
  const [left, setLeft] = useState(null);
  const keepRef = useRef(null);
  const unv = isUnverified(m);   // D-047: shown as information; the take is used like any other (owner, 2026-12-26)
  useEffect(() => {   // default focus: Keep (starts nothing), and in view once the view around it has settled (1366×768)
    const el = keepRef.current; if (!el) return undefined;
    el.focus({ preventScroll: true });
    const show = () => { if (el.isConnected && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); };
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
    raf(() => raf(show)); const t = setTimeout(show, 400);
    return () => clearTimeout(t);
  }, [m]);
  useEffect(() => {
    if (!pr.autoKeepAt) { setLeft(null); return undefined; }
    const t = setInterval(() => setLeft(Math.max(0, Math.ceil((pr.autoKeepAt - Date.now()) / 1000))), 200);
    return () => clearInterval(t);
  }, [pr.autoKeepAt]);
  const ref = m.channels.find((c) => c.out === m.plan?.timingRef?.out) || m.channels[0];
  const cause = likelyCause(m);
  const invalid = m.status === 'invalid';
  // ux-spec v1.53 §10.3.2: tell now (not later in Design) when other positions' takes no longer match this setup
  const measurements = useStore((s) => s.measurements);
  const others = Object.values(activeMeasurements(session, measurements)).filter((x) => x.positionId !== m.positionId)
    .map((x) => ({ x, why: takeInvalidText(takeValidity(session, x), session) })).filter((o) => o.why);
  return html`<section class=${`card result-card${invalid ? ' invalid' : ''}`} data-testid="result-card" onPointerDown=${(e) => pr.autoKeepAt && deferUntilPressEnds(() => services.measure.cancelAutoKeep(), e)}>
    <header class="result-head"><h3>Result ${m.positionId}</h3>
      ${invalid ? html`<span class="status error">✕ invalid</span>` : null}</header>
    ${invalid ? html`<${Msg} kind="error" text=${invalidTakeText(m)} />` : null}
    <table class="table result-table">
      <thead><tr><th></th><th data-tip="term.grade" tabindex="0">Grade</th><th data-tip="term.q10" tabindex="0" class="r">Q10</th>
        <th data-tip="term.lag-spread" tabindex="0" class="r">Lag spread</th><th data-tip="term.arrival" tabindex="0" class="r">Arrival</th>
        <th data-tip="term.re-ref" tabindex="0" class="r">re ${ref ? ref.role : 'ref'}</th></tr></thead>
      <tbody>${m.channels.map((c) => {
        const g = gradeInfo(c.quality?.grade), band = c.quality?.usefulBandHz;
        const ls = lagSpread(c), arr = c.tPeakS !== null && c.tPeakS !== undefined ? c.tPeakS * 1000 : null;
        const rel = ref && arr !== null && ref.tPeakS !== null ? (c.tPeakS - ref.tPeakS) * 1000 : null;
        const ch = session.setup.channels.find((x) => x.out === c.out);
        return html`<tr key=${c.out}>
          <td><span class=${`chip ch ${chClass(c.role)}`}>${ch ? ch.name : c.role}</span></td>
          <td><span class=${`grade ${g.cls}`} data-tip="term.grade" tabindex="0" data-tip-value=${sourceLine('grade', { value: `${g.text}${c.quality ? ` (Q10 ${num(c.quality.q10Db, 1)} dB)` : ''}` })}>${g.glyph} ${g.text}</span></td>
          <td class="r num" data-tip="term.q10" data-tip-value=${c.quality ? sourceLine('q10', { value: `Q10 ${num(c.quality.q10Db, 2)} dB in ${band ? `${freq(band[0])}–${freq(band[1])}` : '—'} · Q50 ${num(c.quality.q50Db, 1)} dB` }) : undefined}>
            ${c.quality ? html`${num(c.quality.q10Db, 0)} dB <span class="dim small">${band ? freqRange(band[0], band[1]) : ''}</span>` : '—'}</td>
          <td class="r num" data-tip="term.lag-spread" data-tip-value=${sourceLine('lagSpread', { value: ls !== null ? fmtSamples(ls) : '—' })}>${ls !== null ? fmtSamples(ls) : '—'}</td>
          <td class="r num" data-tip="term.arrival" data-tip-value=${c.quality?.arrival === 'no-signal' ? 'No test signal from this speaker reached the mic: check its routing and amplifier.' : arr !== null ? sourceLine('arrival', { value: `${num(arr, 4)} ms after playback start` }) : undefined}>${c.quality?.arrival === 'no-signal' ? html`<span class="err-glyph" data-testid=${`arrival-no-signal-${c.out}`}>no signal</span>` : arr !== null ? fmtMs(arr, { sign: true }) : '—'}</td>
          <td class="r num" data-tip="term.re-ref" data-tip-value=${rel !== null && c !== ref ? sourceLine('arrival', { value: `${num(rel, 4)} ms re ${ref.role}` }) : undefined}>${c === ref ? html`<span class="dim">ref</span>` : rel !== null ? fmtMs(rel, { sign: true }) : '—'}</td></tr>`;
      })}</tbody>
    </table>
    <div class="run-row small">
      <span data-tip="term.drift" tabindex="0" data-tip-value=${m.analysis?.driftPpm !== undefined ? sourceLine('drift', { value: ppm(m.analysis.driftPpm) }) : undefined}>Drift <span class="num">${m.analysis?.driftPpm !== undefined ? ppm(m.analysis.driftPpm) : '—'}</span></span>
      <span data-tip="term.residual-drift" tabindex="0" data-tip-value=${m.analysis?.residualDriftPpm !== undefined ? sourceLine('drift', { value: `residual ${ppm(m.analysis.residualDriftPpm)}` }) : undefined}>residual <span class="num">${m.analysis?.residualDriftPpm !== undefined ? ppm(m.analysis.residualDriftPpm) : '—'}</span></span>
      <span data-tip="term.clipping" tabindex="0">clipping ${m.capture?.clipped ? html`<span class="err-glyph">yes</span>` : 'none'}</span>
      ${snrFromText(m) ? html`<span data-tip="term.snr-source" tabindex="0" data-testid="result-snr-from">${snrFromText(m)}</span>` : null}
      ${(m.analysis?.warnings || []).map((w) => html`<span class="status warn" data-tip="ctl.measure-warning" tabindex="0" data-tip-value=${codeText(w, m)} data-code=${w}>! ${measurementCodeShort(w)}</span>`)}
    </div>
    ${others.length ? html`<p class="small dim" data-tip="term.take" tabindex="0" data-testid="result-others-invalid">ⓘ ${others.length} take${others.length > 1 ? 's' : ''} of other positions no longer match this setup (${[...new Set(others.map((o) => o.why))][0]}) and are left out of designs. Re-measure them, or restore the setup.</p>` : null}
    ${Object.values(activeMeasurements(session, measurements)).filter((x) => x.positionId !== m.positionId).flatMap((x) => takeNotes(session, x).map((n) => chainGainNoteText(n, session)).filter(Boolean).map((t) => `${x.positionId}: ${t}`)).map((t) => html`<p class="small dim" data-tip="term.take" tabindex="0" data-testid="result-chain-gain">${t}</p>`)}
    ${learning ? html`<p class="verdict">${runVerdict(m, (c) => (session.setup.channels.find((x) => x.out === c.out) || {}).name || c.role)}</p>` : null}
    ${cause ? html`<p class="cause">${cause}</p>` : null}
    ${isContTake(m) && m.status !== 'invalid' && !(contPeriods(m) >= 2) ? html`<p class="small dim" data-tip="ctl.finish-take" tabindex="0" data-testid="result-short-take">${SHORT_TAKE_NOTE}</p>` : null}
    ${unv && !invalid ? html`<div class="msg warn" role="status" data-testid="result-unverified"><span class="glyph" aria-hidden="true">◐</span><span>
      <span data-tip="term.unverified-take" data-term="term.unverified-take" tabindex="0">unverified</span>${m.analysis?.verificationReasons?.length ? `: ${verificationReasonText(m.analysis.verificationReasons)}` : ''}. The take is used in designs; measuring again would confirm it.</span></div>` : null}
    <div class="result-actions">
      <button type="button" ref=${keepRef} class="btn primary" data-tip="ctl.keep" data-tip-value=${invalid ? invalidKeepTip(m) : undefined} data-testid="keep" onClick=${() => services.measure.keep().then(() => document.getElementById('guide-heading')?.focus())}>
        Keep${left !== null ? html` <span class="num">(${left})</span>` : null}</button>
      <${Button} tip="ctl.redo" onClick=${() => services.measure.redo()} testid="redo">Redo</${Button}>
      <${Button} kind="quiet" tip="ctl.discard" onClick=${() => services.measure.discard()} testid="discard">Discard</${Button}>
    </div>
    ${isContTake(m) ? html`<p class="small dim" data-tip="term.cont-take" tabindex="0" data-testid="result-method-note">${CONT_METHOD_NOTE}</p>` : null}
  </section>`;
}

/** UX §14 P1-6: what the last kept run gave, so an auto-kept result doesn't vanish (in memory; cleared by the next run). */
function LastRun({ r }) {
  const learning = useStore((s) => !!s.ui.learning);
  const g = gradeInfo(r.grade);
  return html`<div class="last-run small" data-testid="last-run">
    <span class="dim">Last run</span> <b>${r.positionId}</b>:
    ${r.unverified && r.status !== 'invalid' ? html`<span class="grade warn" data-tip="term.unverified-take" tabindex="0">◐ unverified</span>`
      : html`<span class=${`grade ${g.cls}`} data-tip="term.grade" tabindex="0" data-tip-value=${sourceLine('grade', { value: r.status === 'invalid' ? 'invalid' : g.text })}>${g.glyph} ${r.status === 'invalid' ? 'invalid' : g.text}</span>`}
    · <span data-tip="term.q10" tabindex="0" data-tip-value=${sourceLine('q10', { value: r.q10.map((q) => `${q.name} ${q.q10Db !== null ? num(q.q10Db, 1) : '—'} dB`).join(' · ') })}>Q10 <span class="num">${r.q10.map((q) => (q.q10Db !== null ? num(q.q10Db, 0) : '—')).join(' / ')}</span></span>
    ${r.driftPpm !== null ? html` · <span data-tip="term.drift" tabindex="0" data-tip-value=${sourceLine('drift', { value: `${num(r.driftPpm, 2)} ppm` })}>drift <span class="num">${num(r.driftPpm, 1)}</span> ppm</span>` : null}
    ${learning ? html`<div class="verdict">${r.verdict}</div>` : null}
  </div>`;
}

/** The run monitor (with its own mic meter) is shown while running, in review and after a stop. */
function monitorShown(meas) {
  const running = meas.phase === 'countdown' || meas.phase === 'playing' || meas.phase === 'analysing';
  return !!meas.monitor && (running || meas.phase === 'review' || !!meas.monitor.stopped);
}

/**
 * The one set of start rules for a measurement (§5.3/§5.5): Measure's start button and the dashboard's re-measure button
 * both use it, so neither can bypass the safety check, the ladder or the confirmed level (the engine checks again).
 */
function useMeasureStart() {
  const session = useStore((s) => s.session);
  const meas = useStore((s) => s.measure);
  useStore((s) => `${s.audio.status}|${s.audio.governor.armed}|${!!s.audio.playing}|${!!s.audio.countdown}|${s.session.setup.levelDbfsRms}`);
  const [durS, setDurS] = useState(null);
  const p = session.positions.find((x) => x.id === meas.activePositionId);
  useEffect(() => { services.measure.plannedDurationS().then(setDurS); }, [session.setup.blocks, session.setup.channels, store.get().audio.status, store.get().audio.openInfo]);
  const chans = session.setup.channels;
  const lad = useLadderStatus();
  const why = !p ? 'Choose a position first.' : services.audio.blockReason({ outs: chans.map((c) => c.out), kind: 'measure' })
    || (lad && lad.state !== 'ok' ? lad.reason : null) || (durS === null ? 'The measurement engine is not ready.' : null);
  const method = measureMethod(session);
  const run = async () => { const r = method === 'cont' && services.cont ? await services.cont.start(p.id) : await services.measure.start(p.id); if (!r.ok) store.set((s) => ({ ...s, measure: { ...s.measure, errors: { ...s.measure.errors, [p.id]: { code: 'refused', message: r.reason } } } })); };
  return { session, meas, durS, p, chans, why, run, method };
}

/** ux-spec §10.2.6 (P1): the dashboard's labelled re-measure button; same rules as Measure, compact progress, result in Measure. */
export function RemeasureButton() {
  const { session, meas, durS, p, chans, why, run, method } = useMeasureStart();
  const contPhase = useStore((s) => (s.cont ? s.cont.phase : 'idle'));
  if (!session.positions.length) return null;
  const running = meas.phase === 'countdown' || meas.phase === 'playing' || meas.phase === 'analysing' || contPhase !== 'idle';
  const err = p ? meas.errors[p.id] : null;
  // team-lead: "Re-measure" only for a position that has an active take, else "Measure"; no position → say so (ux-spec v1.152)
  const verb = startVerb(session, store.get().measurements, p);
  const label = !p ? NO_POSITION_LABEL : method === 'cont'
    ? html`${verb} ${p.id} · continuous · ${chans.map((c) => c.name).join(' ')} · <span class="num">${num(session.setup.levelDbfsRms, 0)}</span> dBFS`
    : html`${verb} ${p.id} · ${chans.map((c) => c.name).join(' ')} · <span class="num">${num(session.setup.levelDbfsRms, 0)}</span> dBFS · <span class="num">${durS !== null ? Math.round(durS) : '—'}</span> s`;
  const frac = meas.progress && meas.progress.totalS > 0 && Number.isFinite(meas.progress.elapsedS) ? Math.min(1, meas.progress.elapsedS / meas.progress.totalS) : null;
  return html`<div class="dash-remeasure panel-pad" data-testid="dash-remeasure" data-phase=${meas.phase}>
    ${running ? html`<div class="small" role="status"><span class="live-dot" aria-hidden="true">●</span> ${meas.phase === 'analysing' ? 'Analysing' : meas.phase === 'countdown' ? 'Starting' : 'Measuring'} ${p ? p.id : ''}
        ${frac !== null ? html`<span class="num"> · ${Math.round(frac * 100)} %</span>` : null} <span class="dim">· Esc stops</span></div>
      ${frac !== null ? html`<div class="dash-progress" aria-hidden="true"><span style=${`width:${Math.round(frac * 100)}%`}></span></div>` : null}`
    : meas.phase === 'review' ? html`<div class="small">Result ${meas.pendingResult?.measurement?.positionId || ''} ready.
        <${Button} kind="primary small" tip="nav.measure" testid="dash-open-result" onClick=${() => { location.hash = '#/measure'; }}>Open the result in Measure</${Button}></div>`
    : html`<${StartButton} kind="" label=${label} reason=${!p ? NO_POSITION_WHY : why} tip="ctl.measure-start" testid="dash-remeasure-start" chainOuts=${chans.map((c) => c.out)}
        value=${durS !== null ? `Multi-noise on ${chans.map((c) => `ch ${c.out + 1}`).join(', ')}, ${num(session.setup.levelDbfsRms, 1)} dBFS RMS per channel, ${num(durS, 1)} s` : undefined} run=${run} />`}
    ${err && !running ? html`<${Msg} kind="error" text=${err.code === 'level-above-confirmed' ? levelAboveText(err) : err.code === 'refused' ? err.message : `Measurement ${p.id} failed: ${codeText(err.code, err)}`} />` : null}
  </div>`;
}

/** "Skip P{n}": the following not-yet-measured position in pattern order (the skipped one stays unmeasured). */
function skipTo(s, id) {
  const list = [...s.session.positions].sort((a, b) => a.order - b.order).filter((x) => !x.excluded);
  const done = new Set(Object.values(activeMeasurements(s.session, s.measurements)).map((m) => m.positionId));
  const i = list.findIndex((x) => x.id === id);
  const rest = [...list.slice(i + 1), ...list.slice(0, i)];
  return (rest.find((x) => !done.has(x.id)) || list[i] || {}).id ?? id;
}

function RunPanel() {
  const { session, meas, durS, p, chans, why, run, method } = useMeasureStart();
  const seq = useSequence();
  const contPhase = useStore((s) => (s.cont ? s.cont.phase : 'idle'));
  // ux-spec v1.206: `▶ Measure P{n} · continuous · L R Sub · −40 dBFS`, or as before with blocks and duration
  const label = method === 'cont'
    ? html`Measure ${p ? p.id : '—'} · continuous · ${chans.map((c) => c.name).join(' ')} · <span class="num">${num(session.setup.levelDbfsRms, 0)}</span> dBFS`
    : html`Measure ${p ? p.id : '—'} · ${session.setup.blocks} blocks · <span class="num">${durS !== null ? Math.round(durS) : '—'}</span> s · ${chans.map((c) => c.name).join(' ')} · <span class="num">${num(session.setup.levelDbfsRms, 0)}</span> dBFS`;
  const err = p ? meas.errors[p.id] : null;
  const running = meas.phase === 'countdown' || meas.phase === 'playing' || meas.phase === 'analysing';
  // UX §14 P1-5: one header line while running (what plays + progress); the ladder chip is hidden then
  const runWhat = html`<span class="run-what"><span class="live-dot" aria-hidden="true">●</span> ${meas.phase === 'analysing' ? 'Analysing' : meas.phase === 'countdown' ? 'Starting' : 'Measuring'} ${p ? p.id : ''}${' · '}${chans.map((c) => c.name).join(' ')} · <span class="num">${num(session.setup.levelDbfsRms, 0)}</span> dBFS</span>`;
  if (contPhase !== 'idle') return null;   // a continuous take: ContLive holds the controls, the mic meter and the status
  return html`<section class="card run-panel" data-testid="run-panel" data-phase=${meas.phase}>
    ${monitorShown(meas) || contPhase !== 'idle' ? null : html`<${MicMeter} />`}
    ${running || contPhase !== 'idle' ? null : html`<${LadderStatusRow} />`}
    ${running && !(meas.phase === 'playing' && meas.progress) ? html`<div class="run-header small" data-testid="run-header">${runWhat}<span class="dim">Esc stops</span></div>` : null}
    ${!running && contPhase === 'idle' && p && !seq.all ? html`<div class="small" data-testid="seq-confirm">${sequenceNextText(p).confirm}</div>` : null}
    <div class=${`row start-row${meas.phase === 'countdown' || meas.phase === 'playing' || meas.phase === 'analysing' || contPhase !== 'idle' ? ' hidden' : ''}`}>
      <${StartButton} label=${label} reason=${why} tip="ctl.measure-start" testid="measure-start" chainOuts=${chans.map((c) => c.out)}
        value=${durS !== null ? `Multi-noise on ${chans.map((c) => `ch ${c.out + 1}`).join(', ')}, ${num(session.setup.levelDbfsRms, 1)} dBFS RMS per channel, ${num(durS, 1)} s` : undefined}
        run=${run} />
      ${p && !seq.all && meas.phase === 'idle' ? html`<button type="button" class="btn quiet small" data-tip="ctl.position" data-testid="seq-skip"
        onClick=${() => store.set((s) => (s.measure.phase === 'idle' ? { ...s, measure: { ...s.measure, activePositionId: skipTo(s, p.id) } } : s))}>Skip ${p.id}</button>` : null}
      <label class="lbl small" data-tip="ctl.start-delay">Start delay</label>
      <select class="select slim" value=${meas.startDelayS} data-tip="ctl.start-delay" aria-label="Start delay" disabled=${meas.phase !== 'idle'}
        onChange=${(e) => store.set((s) => ({ ...s, measure: { ...s.measure, startDelayS: Number(e.target.value) } }))}>
        ${[0, 3, 5, 10].map((v) => html`<option value=${v}>${v} s</option>`)}</select>
      <${SafetyLink} />
    </div>
    ${meas.phase === 'idle' && meas.lastRun ? html`<${LastRun} r=${meas.lastRun} />` : null}
    ${meas.phase === 'countdown' ? html`<p class="countdown-note">Starts in <span class="num">${Math.max(0, Math.ceil((meas.countdownEndsAt - Date.now()) / 1000))}</span> s · <span class="dim">Esc cancels</span></p>` : null}
    ${meas.phase === 'playing' && meas.progress ? html`<${Progress} pr=${meas.progress} what=${runWhat} />` : null}
    ${meas.phase === 'analysing' ? html`<p class="analysing"><span class="spinner" aria-hidden="true"></span> Analysing… <span class="dim small">Esc cancels</span></p>` : null}
    ${err ? html`<${Msg} kind="error" text=${err.code === 'level-above-confirmed' ? levelAboveText(err) : err.code === 'refused' ? err.message : `Measurement ${p.id} failed: ${codeText(err.code, err)}`} fix=${err.code === 'refused' || err.code === 'level-above-confirmed' ? null : err.message} />` : null}
  </section>`;
}

/** §13.2: Measure | Verify | Live. Switching is disabled while something plays (a run or a live TF is in progress). */
function ModeSwitch() {
  const mode = useStore((s) => s.measure.mode || 'measure');
  const busy = useStore((s) => !!s.audio.playing || !!s.audio.countdown || (s.measure.phase !== 'idle'));
  const set = (m) => store.set((s) => ({ ...s, measure: { ...s.measure, mode: m } }));
  return html`<div class="segmented mode-switch" role="group" aria-label="Measure mode" data-testid="measure-mode">
    ${[['measure', 'Measure'], ['verify', 'Verify'], ['live', 'Live']].map(([k, l]) => html`<button type="button" aria-pressed=${mode === k} data-tip="ctl.measure-mode"
      aria-disabled=${busy && mode !== k ? 'true' : undefined}
      data-tip-reason=${busy && mode !== k ? 'Stop the current output or finish the run first.' : undefined}
      onClick=${() => { if (busy && mode !== k) return; set(k); }} data-testid=${`mode-${k}`}>${l}</button>`)}
  </div>`;
}

function MeasureMain() {
  const mode = useStore((s) => s.measure.mode || 'measure');
  if (mode === 'live') return html`<div class="measure live-mode"><${ModeSwitch} /><${LiveTfMain} /></div>`;
  if (mode === 'verify') return html`<${VerifyMain} ModeSwitch=${ModeSwitch} />`;
  return html`<${MeasureMainExact} />`;
}

function MeasureMainExact() {
  const contPhase = useStore((s) => (s.cont ? s.cont.phase : 'idle'));
  const contState = useStore((s) => s.cont || null);
  const ready = useStore(readyToMeasure);
  const st = useStore(setupStatus);
  const session = useStore((s) => s.session);
  const meas = useStore((s) => s.measure);
  const measurements = useStore((s) => s.measurements);
  const prevPhase = useRef(meas.phase);
  useEffect(() => {   // UX Q3: after Keep / auto-keep focus goes to the guidance heading, never to the start button
    if (prevPhase.current === 'review' && meas.phase === 'idle') { const a = document.activeElement; if (!a || a === document.body || !a.isConnected) document.getElementById('guide-heading')?.focus(); }
    prevPhase.current = meas.phase;
  }, [meas.phase]);
  useEffect(() => {
    if (!session.positions.length) updateSession((s) => ({ ...s, positions: makePositions() }));
    else if (!meas.activePositionId) store.set((s) => ({ ...s, measure: { ...s.measure, activePositionId: nextPosition(s.session, s.measurements) } }));
  }, [session.positions.length]);
  if (!ready && meas.phase === 'idle') {
    // BUG-032: name the routing (and its first problem) instead of the old "channel map"
    const routingProblem = st.channels !== 'ok' ? (channelProblems(session)[0] || null) : null;
    const missing = [st.devices !== 'ok' && 'audio devices', st.safety !== 'ok' && 'safety check'].filter(Boolean).join(', ');
    const line = st.channels === 'none' ? `Set up speakers & routing first: choose a template, or let Guide me build it.${missing ? ` Also: ${missing}.` : ''}`   // UX P0-1
      : routingProblem ? `Fix speakers & routing first: ${routingProblem.text}${missing ? ` Also: ${missing}.` : ''}` : `Finish setup first: ${missing}.`;
    return html`<${Empty} icon="◎" line=${line} action=${html`<${Button} kind="primary" tip="nav.setup" onClick=${() => { location.hash = '#/setup'; }}>Go to Setup</${Button}>`} />`;
  }
  void measurements;
  // UX §14 P1-10: a new session gets its positions in the effect above; until then a neutral state, not "All positions measured"
  if (!session.positions.length) return html`<div class="measure"><${ModeSwitch} /><div class="dim small measure-loading" data-testid="measure-loading" role="status"><span class="spinner" aria-hidden="true"></span> Preparing positions…</div></div>`;
  const running = meas.phase === 'countdown' || meas.phase === 'playing' || meas.phase === 'analysing' || contPhase !== 'idle';
  const showMonitor = monitorShown(meas);
  const contShown = contPhase !== 'idle';
  const contFailed = contFailedText(contState);
  return html`<div class="measure"><${ModeSwitch} />
    ${running ? html`<${GuidanceLine} />` : html`<${Guidance} />`}
    <${RunPanel} />
    ${showMonitor ? html`<${RunMonitor} />` : null}
    ${contShown ? html`<${ContLive} />` : null}
    ${!contShown && contFailed && meas.phase === 'idle' ? html`<div class="card err small" role="alert" data-testid="cont-failed">${contFailed}</div>` : null}
    ${meas.phase === 'review' && meas.pendingResult ? html`<${ResultCard} pr=${meas.pendingResult} />` : null}
  </div>`;
}

function MeasureInspector() {
  const mode = useStore((s) => s.measure.mode || 'measure');
  if (mode === 'live') return html`<${LiveTfInspector} />`;
  return html`<${MeasureInspectorExact} />`;
}

function MeasureInspectorExact() {
  const session = useStore((s) => s.session);
  const meas = useStore((s) => s.measure);
  const last = meas.pendingResult?.measurement;
  const locked = meas.phase !== 'idle' ? 'Locked while a run is in progress or under review.' : false;
  const setBlocks = (b) => services.session.update((s) => ({ ...s, setup: { ...s.setup, blocks: Math.max(1, Math.min(10, b)) } }));
  const contPhase = useStore((s) => (s.cont ? s.cont.phase : 'idle'));
  const lockedAll = locked || (contPhase !== 'idle' ? 'Locked while a take is in progress.' : false);
  const method = measureMethod(session);
  const [engMod, setEngMod] = useState(null);
  useEffect(() => { engine().then(setEngMod).catch(() => {}); }, []);
  const setMethod = (v) => { if (!lockedAll) services.session.update((s) => ({ ...s, setup: { ...s.setup, measureMethod: v } })); };
  return html`<div class="section-title">Run parameters</div>
    <div class="kv"><span class="k" data-tip="ctl.measure-method" tabindex="0">Method</span>
      <span class="v"><div class="segmented mini" role="group" aria-label="Method" data-testid="measure-method">${[['cont', 'Continuous'], ['blocks', 'Blocks']].map(([k, l]) => html`<button type="button" aria-pressed=${method === k} data-tip="ctl.measure-method" data-tip-reason=${lockedAll || undefined} aria-disabled=${lockedAll ? 'true' : undefined} data-testid=${`measure-method-${k}`} onClick=${() => setMethod(k)}>${l}</button>`)}</div></span></div>
    ${method === 'cont' ? html`<${KV} k="Loop" v=${(isContTake(last) && loopReadout(last)) || plannedLoopText(session.setup.channels.length, store.get().audio.openInfo?.sampleRate || 48000, engMod && engMod.contSizes)} tip="term.cont-take" />
      <div class="panel-pad small" data-testid="cont-run-lines"><div data-tip="term.cont-take" tabindex="0"><span class="dim">Stimulus</span> Periodic pink noise (shifted copies, continuous)</div>
        <div data-tip="ctl.finish-take" tabindex="0"><span class="dim">Duration</span> Runs until you press Finish take</div></div>` : null}
    ${method === 'cont' ? null : html`<div class="panel-pad">
      <div class="kv"><span class="k" data-tip="term.block" tabindex="0">Blocks</span>
        <span class="v"><label class="field numeric" data-tip="ctl.blocks" data-tip-reason=${locked || undefined}>
          <input type="number" min="1" max="10" step="1" value=${session.setup.blocks} readOnly=${!!locked} aria-label="Blocks" data-testid="blocks"
            onChange=${(e) => setBlocks(parseInt(e.target.value, 10) || 3)} /></label></span></div>
    </div>`}
    <${KV} k="Channels in run" v=${session.setup.channels.map((c) => c.name).join(' ')} tip="term.multi-noise" />
    ${method === 'cont' ? null : html`<${KV} k="Stimulus" v="Periodic pink (multi-noise + Hadamard)" tip="term.periodic-noise" />`}
    ${isContTake(last) && method !== 'cont' ? html`<${KV} k="Loop" v=${loopReadout(last) || '—'} tip="term.cont-take" />` : null}
    ${isContTake(last) || method === 'cont' ? null : html`<${KV} k="Period" v=${last?.plan ? `${last.plan.periodSamples} samples` : 'auto (per rate)'} tip="term.period" value=${sourceLine('runTime', { value: last?.plan ? `${last.plan.periodSamples} samples` : null })} />`}
    <${KV} k="Hadamard order" v=${isContTake(last) || method === 'cont' ? '—' : last?.plan ? String(last.plan.hadamardOrder) : '—'} tip="term.hadamard" value=${isContTake(last) || method === 'cont' ? NOT_USED_IN_CONT : sourceLine('runTime', { value: last?.plan ? `order ${last.plan.hadamardOrder}` : null })} />
    <${KV} k="Log sweep" v="planned" tip="term.log-sweep" cls="dim" />
    ${last ? html`<div class="section-title">Last run (raw)</div>
      <${KV} k="Status" v=${last.status} tip="ctl.measure-warning" />
      <${KV} k="Engine" v=${last.analysis?.engineVersion ?? '—'} tip="status.engine" />
      <${KV} k="Drift" v=${last.analysis?.driftPpm !== undefined ? ppm(last.analysis.driftPpm) : '—'} tip="term.drift" value=${sourceLine('drift')} />
      <${KV} k="Residual drift" v=${last.analysis?.residualDriftPpm !== undefined ? ppm(last.analysis.residualDriftPpm) : '—'} tip="term.residual-drift" value=${sourceLine('drift')} />
      <${KV} k="Ambient" v=${last.analysis?.ambientDbfs !== undefined ? `${num(last.analysis.ambientDbfs, 1)} dBFS` : '—'} tip="term.room-noise" />
      <${KV} k="Input peak" v=${last.capture?.peakDbfs !== undefined ? `${num(last.capture.peakDbfs, 1)} dBFS` : '—'} tip="term.clipping" />
      ${last.channels.map((c) => html`<${KV} k=${`${c.role} IR peak/noise`} v=${c.quality?.irPeakToNoiseDb !== undefined ? `${num(c.quality.irPeakToNoiseDb, 1)} dB` : '—'} tip="term.noise-floor" />`)}` : null}`;
}

export function MeasureView() {
  return { rail: html`<${PositionList} />`, main: html`<${MeasureMain} />`, inspector: html`<${MeasureInspector} />` };
}
