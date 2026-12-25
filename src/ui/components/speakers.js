// Setup section 2 — Speakers & routing (ux-spec §9, architecture §11.2). Two editors of the SAME Topology:
// Speakers (cards, default) and Matrix (dense driver table + routing matrix). Edits write session.setup.topology plus the
// derived legacy projection (setup.channels, timingRefOut) so measure / ladder / identify / live keep working.
import { html } from '../html.js';
import { useState, useEffect, useMemo, useRef } from 'preact/hooks';
import { useStore, services, store } from '../context.js';
import { Button, Msg } from './ui.js';
import { StartButton } from './safety.js';
import { sourceLine } from '../sourceline.js';   // ux-spec §3.9.1
import { bindConfirmation } from '../../contracts/session.js';   // IC-2: only StimConfirm's click
import { setupPatchFor, hpRule } from '../services/routing.js';
import { engine } from '../services/engine.js';
import { effective } from '../services/level.js';
import { num } from '../format.js';
import { validateTopology } from '../../contracts/session.js';
import * as T from '../state/topology.js';
import { genTip } from '../tips-gen.js';
import { markEditedDrivers, describedGaps, gapLine, GAP_TEXT } from '../state/described.js';   // AD §108 BB3-1…BB3-4

const VIEW_KEY = 'einmessen.routingView';
const IDENTIFY_ASK_MS = 60_000;

// exact enough for safety values: 1250 Hz → 1.25 kHz (never rounded up to 1.3)
const fmtHz = (f) => (f >= 1000 ? `${num(f / 1000, f % 100 ? 2 : f % 1000 ? 1 : 0)} kHz` : `${Math.round(f)} Hz`);
const PHASE_SHORT = { zero: 'zero', minimum: 'min' };

function updateSetup(fn) {
  services.session.update((s) => ({ ...s, setup: { ...s.setup, ...fn(s.setup) } }));
}

/** Write a topology (and its projection, RT-2) into the session. */
export function writeTopology(t, opts) {
  updateSetup((u) => setupPatchFor(t, u, opts));
}

/** Identification results stay valid only for the same output and device (§9.E). */
const identifyState = (setup, d) => T.identifyValid(setup, d);

/**
 * §9.E "Check all outputs…": one driver at a time; each burst needs its own click on "▶ Play output n" (no auto-advance into
 * sound, §5.3); after an answer the next unchecked driver is highlighted. Progress "3/5 checked".
 */
function CheckAll({ topo, setup, commit, asking, setAsking, skipped, setSkipped, onClose }) {
  const p = T.checkProgress(topo, setup, skipped);
  const d = p.current;
  const why = d ? services.audio.blockReason({ outs: [d.out], kind: 'identify' }) : null;
  const hasLadder = d ? services.audio.hasLadder(d.out) : false;
  const lvl = d ? (hasLadder ? effective(setup.levelDbfsRms, d.trimDb) : Math.min(effective(setup.levelDbfsRms, d.trimDb), -50)) : null;
  const sp = d ? T.speakerOf(topo, d.id) : null;
  const label = d ? (sp && sp.drivers.length > 1 ? `${sp.name} ${T.WAY_LABEL[d.way]}` : d.name) : '';
  const isAsking = d && asking && asking.driverId === d.id && Date.now() - asking.at < IDENTIFY_ASK_MS;
  const play = () => { const r = services.audio.start('identify', d.out); if (r && r.ok !== false) setAsking({ driverId: d.id, at: Date.now() }); };
  return html`<div class="check-all" role="region" aria-label="Check all outputs" data-testid="check-all">
    <div class="row small">
      <span class=${`status ${p.checked === p.total ? 'ok' : 'none'}`} data-tip="ctl.check-outputs" tabindex="0" data-testid="check-progress">${p.checked}/${p.total} checked</span>
      ${d ? html`<span>Next: <b>${label}</b> on ${T.outLabel(d.out, setup.outputNames)}</span>
        <${StartButton} kind="small" label=${`Play output ${d.out + 1}`} tip="ctl.check-outputs" reason=${why} testid="check-play" chainOuts=${[d.out]}
          value=${`Pink noise, ${num(lvl, 1)} dBFS RMS, output ${d.out + 1} only, 1 s. Each output needs its own click.`} run=${play} />
        <${Button} kind="quiet small" tip="ctl.check-outputs" testid="check-skip" onClick=${() => { setAsking(null); setSkipped([...skipped, d.id]); }}>Skip</${Button}>`
      : p.skippedLeft.length ? (() => {
        const sev = (x) => T.identifyValid(setup, x)?.result === 'several';
        return html`<span class="warn-text" data-testid="check-left">${p.skippedLeft.length} to check: ${p.skippedLeft.map((x) => `${x.name} (${sev(x) ? 'several speakers played' : 'skipped'})`).join(', ')}</span>
          <${Button} kind="small" tip="ctl.check-outputs" testid="check-skipped" onClick=${() => setSkipped([])}>Check these again</${Button}>
          ${p.skippedLeft.every(sev) ? html`<div class="small warn-text" data-testid="check-several-note">Several speakers playing from one output means the signal is split somewhere in your playback system or cabling. Fix that first.</div>` : null}`;
      })()
      : html`<span class="ok-text" data-testid="check-done">✓ Every output checked</span>`}
      <span class="spacer"></span>
      <${Button} kind="quiet small" tip="ctl.check-outputs" testid="check-close" onClick=${onClose}>Close</${Button}>
    </div>
    ${isAsking ? html`<${HeardQuestion} d=${d} topo=${topo} setup=${setup} commit=${commit} done=${() => setAsking(null)} onFlag=${() => { setAsking(null); setSkipped([...skipped, d.id]); }} />` : null}
  </div>`;
}


export function SpeakersRouting() {
  const session = useStore((s) => s.session);
  const info = useStore((s) => s.audio.openInfo);
  const gov = useStore((s) => s.audio.governor);
  useStore((s) => `${!!s.audio.playing}|${s.audio.governor.armed}|${s.audio.status}|${!!s.audio.countdown}|${s.ladder?.phase}|${s.ladder?.tick}`);   // start-button reasons
  const setup = session.setup;
  const stored = setup.topology || null;
  const presets = useStore((s) => s.design.presets);
  const legacy = useMemo(() => legacyEdges(presets), [presets]);
  const topo = useMemo(() => stored || T.topologyFromChannels(setup.channels, setup.timingRefOut, legacy), [stored, setup.channels, setup.timingRefOut, legacy]);
  const maxOut = info ? info.maxOutChannels : Math.max(8, ...topo.drivers.map((d) => d.out + 1));
  // governor.allowedOutputs() of the open device when available (display only), else the policy's channels
  const allowed = gov && gov.allowed ? Object.keys(gov.allowed).map(Number).filter((o) => gov.allowed[o].allowed)
    : gov && Array.isArray(gov.channels) && gov.channels.length ? gov.channels : null;
  const blockedWhy = (o) => (gov && gov.allowed && gov.allowed[o] && !gov.allowed[o].allowed ? gov.allowed[o].reason : allowed && !allowed.includes(o) ? `output ${o + 1} is not allowed by the ${(gov && gov.policy) || 'strict'} profile` : null);
  const policyKind = (gov && gov.policy) || 'strict';
  const issues = useMemo(() => validateTopology(topo, { maxOutChannels: maxOut }), [topo, maxOut]);
  const [view, setView] = useState(() => { try { return localStorage.getItem(VIEW_KEY) || 'speakers'; } catch { return 'speakers'; } });
  const [undo, setUndo] = useState(null);          // { topology, label, at }
  const [confirmTpl, setConfirmTpl] = useState(null);
  const [asking, setAsking] = useState(null);      // { driverId, at } after an Identify burst
  const [checking, setChecking] = useState(false);  // §9.E "Check all outputs…" walkthrough open
  const [skipped, setSkipped] = useState([]);
  const [guiding, setGuiding] = useState(false);   // §9.C "Guide me…" panel open
  const [guideDone, setGuideDone] = useState(null);
  const [edgeOpen, setEdgeOpen] = useState(null);  // edge id or `${driverId}:low|high` for an open side
  const undoTimer = useRef(0);
  useEffect(() => () => clearTimeout(undoTimer.current), []);

  const opts = { allowed, maxOut };
  const commit = (next, label) => {
    if (label) {
      setUndo({ topology: topo, label });
      clearTimeout(undoTimer.current);
      undoTimer.current = setTimeout(() => setUndo(null), 15_000);
    }
    // D-065 / AD §108: the described marker is PER DRIVER: set on the drivers this edit assigned or changed, cleared
    // where a way or protection HP was removed (BB3-4); never globally. topologyDescribed() judges each output.
    writeTopology(markEditedDrivers(topo, next));
  };
  const doUndo = () => { if (undo) { writeTopology(undo.topology); setUndo(null); } };
  const pickView = (v) => { setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* private mode */ } };
  const applyTemplate = (id) => {
    if (topo.drivers.length && !confirmTpl) { setConfirmTpl(id); return; }
    setConfirmTpl(null);
    commit(T.fromTemplate(id, opts), `template ${T.TEMPLATES.find((x) => x.id === id).label}`);
  };
  const summary = T.issueSummary(issues);
  const notStarted = !stored && !topo.drivers.length;   // UX P0-1: a new session; no validation noise until something is set up
  // AD §27 RT-3b: the template confirmation names the outputs whose protection floor carries over
  const tplFloors = confirmTpl ? T.floorsAffected(stored, setup.channels, T.fromTemplate(confirmTpl, opts)) : [];
  const onBlocked = allowed ? topo.drivers.filter((d) => !allowed.includes(d.out)) : [];   // UX B1
  const runs = T.runsPerPosition(topo.drivers.length);
  const played = usePlayedLevels(setup);   // §9.D: what HP-limited ways actually play (engine's describeStimulus)
  const checkCurrent = checking ? (T.checkProgress(topo, setup, skipped).current || {}).id || null : null;
  const ctx = { topo, issues, setup, opts, commit, asking, setAsking, edgeOpen, setEdgeOpen, maxOut, allowed, blockedWhy, played, checkCurrent };

  return html`<div class="routing" data-testid="routing">
    <div class="routing-head">
      <div class="segmented" role="group" aria-label="Routing view" data-tip="ctl.view-speakers-matrix">
        ${[['speakers', 'Speakers'], ['matrix', 'Matrix']].map(([k, l]) => html`<button type="button" aria-pressed=${view === k} data-tip="ctl.view-speakers-matrix"
          data-testid=${`routing-view-${k}`} onClick=${() => pickView(k)}>${l}</button>`)}
      </div>
      <label class="tpl" data-tip="ctl.template"><span class="dim small">Template</span>
        <select class="select slim" aria-label="Template" data-testid="routing-template" value=""
          onChange=${(e) => { const v = e.target.value; e.target.value = ''; if (v) applyTemplate(v); }}>
          <option value="">choose…</option>
          ${T.TEMPLATES.map((x) => html`<option value=${x.id}>${x.label}</option>`)}
        </select></label>
      <${Button} kind="small" tip="ctl.guide-me" testid="gm-open" aria-expanded=${guiding} onClick=${() => { setGuiding(!guiding); setGuideDone(null); }}>Guide me…</${Button}>
      ${topo.drivers.length ? html`<${Button} kind="small" tip="ctl.check-outputs" testid="check-all-open" aria-expanded=${checking}
        onClick=${() => { setChecking(!checking); setSkipped([]); setAsking(null); }}>▶ Check all outputs…</${Button}>` : null}
      ${undo ? html`<${Button} kind="quiet small" tip="ctl.routing-undo" value=${`Undo ${undo.label}`} testid="routing-undo" onClick=${doUndo}>↶ Undo ${undo.label}</${Button}>` : null}
      <span class="spacer"></span>
      ${allowed ? html`<span class="chip profile-limit" tabindex="0" data-tip="term.profile-limit"
        data-tip-value=${`${policyKind} profile: outputs ${allowed.map((o) => o + 1).join(', ')}`}>Profile limit: outputs ${rangeText(allowed)} (${policyKind})</span>` : null}
      ${notStarted ? html`<span class="status none" data-testid="routing-summary" data-tip="status.routing" tabindex="0">— not started</span>` : html`<span class=${`status ${summary.ok ? (onBlocked.length || issues.some((i) => i.severity === 'warning') ? 'warn' : 'ok') : 'error'}`} tabindex="0" data-tip="status.routing"
        data-testid="routing-summary" data-tip-value=${issues.filter((i) => i.severity !== 'info').map((i) => T.topologyIssueText(i, topo).text).join(' · ') || undefined}
        onClick=${() => jumpToFirstIssue()}>${summary.ok && onBlocked.length ? `! ${summary.text.replace(/^✓ /, '')}` : summary.text} · ${topo.drivers.length} driver${topo.drivers.length === 1 ? '' : 's'}${onBlocked.length ? ` (${onBlocked.length} on blocked output${onBlocked.length === 1 ? '' : 's'})` : ''} · ${runs} run${runs === 1 ? '' : 's'}</span>`}
    </div>
    ${confirmTpl ? html`<div class="msg warn routing-confirm" role="alertdialog" aria-label="Replace routing">
      <span class="glyph" aria-hidden="true">!</span>
      <span>Replace the current routing (${topo.drivers.length} driver${topo.drivers.length === 1 ? '' : 's'}, ${topo.inputs.length} input${topo.inputs.length === 1 ? '' : 's'})? Existing takes stay in the session but become invalid (left out of designs) until you measure again.
        ${tplFloors.length ? html` <b data-testid="routing-template-floors">${tplFloors.length === 1 ? 'Output' : 'Outputs'} ${tplFloors.map((x) => `${x.out + 1} (${T.fmtHpHz(x.hz)})`).join(', ')} keep their protection floor: test noise there stays high-passed until you lower it under Outputs.</b>` : null}</span>
      <span class="action"><${Button} kind="small" tip="ctl.template" testid="routing-template-cancel" autofocus onClick=${() => setConfirmTpl(null)}>Cancel</${Button}>
        <${Button} kind="small danger" tip="ctl.template" testid="routing-template-replace" onClick=${() => applyTemplate(confirmTpl)}>Replace</${Button}></span>
    </div>` : null}
    ${notStarted && !guiding ? html`<div class="routing-empty" data-testid="routing-empty">
      <span>Choose a template, or let Guide me build it.</span>
      <${Button} kind="small primary" tip="ctl.guide-me" testid="gm-open-empty" onClick=${() => { setGuiding(true); setGuideDone(null); }}>Guide me…</${Button}>
      <span class="dim small">Nothing plays until you set it up and confirm the safety check.</span></div>` : null}
    ${!stored && topo.drivers.length ? html`<div class="dim small" data-testid="routing-from-legacy">From the channel map of this session${legacyNote(topo)}. Saved as speakers & routing on your first change.</div>` : null}
    ${guiding ? html`<${GuideMe} topo=${topo} opts=${opts} setup=${setup} allowed=${allowed} maxOut=${maxOut} blockedWhy=${blockedWhy} onClose=${() => setGuiding(false)}
      onApply=${(t, check) => { commit(t, 'guided setup'); setGuiding(false); setGuideDone(T.guideSummary(t)); setAsking(null); setSkipped([]); setChecking(!!check); }} />` : null}
    ${guideDone ? html`<${Msg} kind="ok" text=${`Done — ${guideDone}. Crossovers are defaults: adjust or measure them.`}
      action=${html`<${Button} kind="quiet small" tip="ctl.guide-me" testid="gm-done-close" onClick=${() => setGuideDone(null)}>✕</${Button}>`} />` : null}
    ${checking ? html`<${CheckAll} topo=${topo} setup=${setup} commit=${commit} asking=${asking} setAsking=${setAsking} skipped=${skipped} setSkipped=${setSkipped}
      onClose=${() => { setChecking(false); setAsking(null); }} />` : null}
    <${InputsBar} ...${ctx} />
    ${view === 'matrix' ? html`<${MatrixView} ...${ctx} />` : html`<${SpeakerCards} ...${ctx} />`}
    <${BandsPerInput} topo=${topo} />
    <${OutputsBar} topo=${topo} maxOut=${maxOut} allowed=${allowed} blockedWhy=${blockedWhy} />
    <div class="row small"><span class="dim" data-tip="status.runs" tabindex="0">${topo.drivers.length} driver${topo.drivers.length === 1 ? '' : 's'} → ${runs} run${runs === 1 ? '' : 's'} per position${runs > 1 ? ' — several runs per position not yet supported' : ''}${topo.timingRefDriver ? ` · every run includes ${(topo.drivers.find((d) => d.id === topo.timingRefDriver) || {}).name}` : ''}</span></div>
    ${(notStarted ? [] : issues).filter((i) => i.entity === 'topology' && i.severity !== 'info').map((i) => html`<${Msg} kind=${i.severity === 'error' ? 'error' : 'warn'} text=${T.topologyIssueText(i, topo).text} />`)}
    ${issues.filter((i) => i.code === 'xo-mismatch').map((i) => {   // UX G3: one-click fixes, undoable
      const f = T.mismatchFix(topo, i);
      if (!f || !f.fLower || !f.fUpper) return null;
      const opts2 = [...new Set([f.fUpper, f.fLower])];
      return html`<${Msg} kind="error" text=${T.topologyIssueText(i, topo).text} action=${html`${opts2.map((fc) => html`<${Button} kind="small" tip="ctl.edge-edit" testid=${`xo-fix-${fc}`}
        onClick=${() => commit(f.apply(fc), `crossover ${fmtHz(fc)} for ${f.lower.name} + ${f.upper.name}`)}>Use ${fmtHz(fc)} for both</${Button}>`)}`} />`;
    })}
  </div>`;
}

/** The legacy design's crossover and sub HP (design presets), so the bridged topology keeps the design unchanged. */
function legacyEdges() {
  // D-065 (architect §11.2): a session without a stored topology is a black box; the editor never adds preset edges
  return null;
}
/** All four edge values from design params (crossover + sub HP), or null (no defaults, D-065 / BUG-079). */
export function designEdges(p) {
  const x = p && p.crossover, h = p && p.subHighpass;
  const ok = (v) => Number.isFinite(v);
  return x && h && ok(x.fcHz) && ok(x.order) && ok(h.fcHz) && ok(h.order) ? { xoHz: x.fcHz, xoOrder: x.order, hpHz: h.fcHz, hpOrder: h.order } : null;
}

function legacyNote(t) {
  const xo = t.edges.find((e) => e.kind === 'crossover'), hp = t.edges.find((e) => e.kind === 'protect-hp');
  if (!xo) return '';
  return `; crossover ${fmtHz(xo.fcHz)} LR${xo.order}${hp ? ` and sub high-pass ${fmtHz(hp.fcHz)} LR${hp.order}` : ''} from the design defaults (examples, check them)`;
}

/**
 * Played level per output after the stimulus HP, from the engine (describeStimulus on a one-channel plan per HP output,
 * so a blocked output elsewhere doesn't hide the others). → { [out]: { playedDbfsRms, requestedDbfsRms } }.
 */
function usePlayedLevels(setup) {
  const [res, setRes] = useState({});
  const rate = useStore((s) => (s.audio.openInfo ? s.audio.openInfo.sampleRate : null));
  const key = JSON.stringify([rate, setup.levelDbfsRms, (setup.channels || []).filter((c) => c.stimulusHpHz != null).map((c) => [c.out, c.trimDb, c.stimulusHpHz])]);
  useEffect(() => {
    let alive = true;
    engine().then((eng) => {
      if (!alive || !eng || typeof eng.describeStimulus !== 'function' || !rate) return;
      const out = {};
      for (const c of setup.channels || []) {
        if (c.stimulusHpHz == null) continue;
        try {
          const plan = eng.buildPlan({ sampleRate: rate, blocks: 1, levelDbfsRms: setup.levelDbfsRms,
            channels: [{ out: c.out, role: c.role, kind: 'main', trimDb: c.trimDb || 0, stimulusHpHz: c.stimulusHpHz }], timingRef: { out: c.out } });
          const d = eng.describeStimulus(plan)[0];
          out[c.out] = { playedDbfsRms: d.playedDbfsRms, requestedDbfsRms: d.requestedDbfsRms };
        } catch { /* no number for this output */ }
      }
      setRes(out);
    }).catch(() => {});
    return () => { alive = false; };
  }, [key]);
  return res;
}

function jumpToFirstIssue() {
  const el = document.querySelector('.routing [data-issue="error"], .routing [data-issue="warning"]');
  if (el) { el.scrollIntoView({ block: 'nearest' }); const f = el.matches('input,select,button') ? el : el.querySelector('input,select,button'); if (f) f.focus(); }
}

function rangeText(outs) {
  const s = [...outs].sort((a, b) => a - b).map((o) => o + 1);
  if (!s.length) return '—';
  const contiguous = s.every((v, i) => i === 0 || v === s[i - 1] + 1);
  return contiguous && s.length > 2 ? `${s[0]}–${s.at(-1)}` : s.join(', ');
}

const issuesFor = (issues, entity, id) => issues.filter((i) => i.id === id && (entity ? i.entity === entity : true));
const worst = (list) => (list.some((i) => i.severity === 'error') ? 'error' : list.some((i) => i.severity === 'warning') ? 'warning' : list.length ? 'info' : null);

function IssueMark({ list, topo }) {
  const w = worst(list);
  if (!w || w === 'info') return null;
  return html`<span class=${`issue-mark ${w}`} tabindex="0" role="img" aria-label=${w} data-tip="status.routing"
    data-tip-value=${list.map((i) => T.topologyIssueText(i, topo).text).join(' · ')}>${w === 'error' ? '✕' : '!'}</span>`;
}

// ------------------------------------------------------------------------------------------------------- inputs bar

function InputsBar({ topo, issues, commit }) {
  const rename = (id, name) => {
    const clean = name.trim();
    if (!clean || topo.inputs.some((i) => i.id !== id && i.name === clean)) return;
    const t = JSON.parse(JSON.stringify(topo));
    t.inputs.find((i) => i.id === id).name = clean;
    commit(t);
  };
  const add = () => {
    const t = JSON.parse(JSON.stringify(topo));
    const base = ['L', 'R', 'C'].find((n) => !t.inputs.some((i) => i.name === n)) || `In ${t.inputs.length + 1}`;
    t.inputs.push({ id: T.freshId(t, 'in'), name: base, refDriver: null });
    commit(T.fixRefs(t));
  };
  const remove = (id) => {
    const t = JSON.parse(JSON.stringify(topo));
    t.inputs = t.inputs.filter((i) => i.id !== id);
    t.routes = t.routes.filter((r) => r.input !== id);
    commit(T.fixRefs(t), `remove input ${topo.inputs.find((i) => i.id === id).name}`);
  };
  return html`<div class="routing-inputs" role="group" aria-label="Inputs">
    <span class="dim small" data-tip="term.input" tabindex="0">Inputs</span>
    ${topo.inputs.map((i) => {
      const list = issuesFor(issues, 'input', i.id);
      return html`<span class="input-chip" data-issue=${worst(list) || undefined} key=${i.id}>
        <input class="text-input slim" size="4" value=${i.name} aria-label=${`Input ${i.name} name`} data-tip="ctl.input-name"
          data-testid=${`input-name-${i.name}`} onChange=${(e) => rename(i.id, e.target.value)} />
        <${IssueMark} list=${list} topo=${topo} />
        <button type="button" class="icon-btn" aria-label=${`Remove input ${i.name}`} data-tip="ctl.input-remove" onClick=${() => remove(i.id)}>×</button>
      </span>`;
    })}
    <${Button} kind="quiet small" tip="ctl.input-add" testid="input-add" onClick=${add}>+ input</${Button}>
  </div>`;
}

// ----------------------------------------------------------------------------------------------- guided setup (§9.C)

const GUIDE_STEPS = ['Programme', 'Main speakers', 'Subs', 'Outputs', 'Check'];

/** One segmented choice row of the guide. */
function Choice({ label, value, options, onPick, testid }) {
  return html`<div class="gm-choice"><span class="dim small">${label}</span>
    <div class="segmented" role="group" aria-label=${label} data-tip="ctl.guide-me">${options.map(([k, l]) => html`<button type="button" aria-pressed=${value === k}
      data-tip="ctl.guide-me" data-testid=${`${testid}-${k}`} onClick=${() => onPick(k)}>${l}</button>`)}</div></div>`;
}

const Count = ({ label, value, min, max, onSet, testid }) => html`<label class="gm-count" data-tip="ctl.guide-me"><span class="dim small">${label}</span>
  <input type="number" class="text-input slim num" min=${min} max=${max} step="1" value=${value} aria-label=${label} data-testid=${testid}
    onChange=${(e) => { const v = parseInt(e.target.value, 10); if (Number.isFinite(v)) onSet(Math.min(max, Math.max(min, v))); }} /></label>`;

/**
 * §9.C "Guide me…": a 5-step panel inside Setup §2 (no modal; dock and STOP stay visible). Back / Skip / Next on every step,
 * a live preview of the resulting speakers and band strip. Applying writes a normal Topology (undoable like a template).
 */
function GuideMe({ topo, opts, setup, allowed, maxOut, blockedWhy, onApply, onClose }) {
  const [step, setStep] = useState(0);
  const [a, setA] = useState({ ...T.GUIDE_DEFAULTS, outs: {} });
  const set = (patch) => setA((x) => ({ ...x, ...patch, ...(('outs' in patch) ? {} : { outs: {} }) }));   // a structural change re-assigns the outputs
  const t = useMemo(() => T.guidedTopology(a, opts), [a, opts.maxOut, (opts.allowed || []).join(',')]);
  const onBlocked = allowed ? t.drivers.filter((d) => !allowed.includes(d.out)) : [];
  const last = step === GUIDE_STEPS.length - 1;
  const next = () => setStep(Math.min(GUIDE_STEPS.length - 1, step + 1));
  const body = [
    () => html`<${Choice} label="Programme" value=${a.programme} testid="gm-programme" onPick=${(k) => set({ programme: k })}
        options=${[['stereo', 'Stereo (L, R)'], ['mono', 'Mono'], ['lcr', 'L C R'], ['custom', 'Custom']]} />
      ${a.programme === 'custom' ? html`<${Count} label="Inputs" value=${a.customInputs} min=${1} max=${8} testid="gm-inputs" onSet=${(v) => set({ customInputs: v })} />` : null}`,
    () => html`<${Choice} label="Kind" value=${a.mainKind} testid="gm-kind" onPick=${(k) => set({ mainKind: k })}
        options=${[['full', 'full-range'], ['2way', '2-way active'], ['3way', '3-way active']]} />
      <${Count} label="Per input" value=${a.mainsPerInput} min=${1} max=${4} testid="gm-per" onSet=${(v) => set({ mainsPerInput: v })} />
      <div class="dim small learn-line">Active = each way has its own amplifier output. If your boxes have one input each, choose full-range.</div>`,
    () => html`<${Choice} label="Subs" value=${a.subs} testid="gm-subs" onPick=${(k) => set({ subs: k })}
        options=${[['none', 'none'], ['shared', '1 shared (all inputs summed)'], ['perSide', '1 per side'], ['custom', 'custom']]} />
      ${a.subs === 'custom' ? html`<${Count} label="Subs (all inputs summed)" value=${a.customSubs} min=${1} max=${4} testid="gm-subs-n" onSet=${(v) => set({ customSubs: v })} />` : null}`,
    () => html`<div class="gm-outs">${t.drivers.map((d) => html`<label class="gm-out" key=${d.id}><span>${d.name}</span>
        <select class="select slim" aria-label=${`${d.name} output`} data-tip="ctl.driver-out" data-testid=${`gm-out-${d.name}`} value=${String(d.out)}
          onChange=${(e) => set({ outs: { ...a.outs, [d.name]: Number(e.target.value) } })}>
          ${Array.from({ length: maxOut }, (_, o) => html`<option value=${String(o)}>${T.outLabel(o, setup.outputNames)}${allowed && !allowed.includes(o) ? ' · blocked' : ''}</option>`)}
        </select></label>`)}</div>
      ${allowed ? html`<div class="dim small">${onBlocked.length
        ? html`<span class="warn-text">${onBlocked.map((d) => d.name).join(', ')} ${onBlocked.length === 1 ? 'is' : 'are'} on outputs the safety profile blocks: nothing will play there.</span>`
        : `Outputs the safety profile blocks were skipped (allowed: ${allowed.map((o) => o + 1).join(', ')}).`}</div>` : null}`,
    () => html`<div class="small">${T.guideSummary(t)}. Crossovers and the sub high-pass are defaults — adjust or measure them afterwards.</div>
      ${topo.drivers.length ? html`<div class="warn-text small">Applying replaces the current routing (${topo.drivers.length} driver${topo.drivers.length === 1 ? '' : 's'}); ↶ Undo brings it back. Existing takes stay in the session but become invalid (left out of designs) until you measure again.</div>` : null}
      <div class="row"><${Button} kind="small primary" tip="ctl.check-outputs" testid="gm-apply-check" onClick=${() => onApply(t, true)}>▶ Apply and check all outputs…</${Button}>
        <${Button} kind="small" tip="ctl.guide-me" testid="gm-apply" onClick=${() => onApply(t, false)}>Apply, check later</${Button}></div>`,
  ][step];
  return html`<div class="gm" role="region" aria-label="Guided setup" data-testid="gm">
    <div class="gm-main">
      <div class="gm-steps small" role="list">${GUIDE_STEPS.map((s, i) => html`<span role="listitem" class=${`gm-step${i === step ? ' on' : i < step ? ' done' : ''}`}>${i + 1} ${s}</span>`)}</div>
      <div class="gm-body" data-testid=${`gm-step-${step + 1}`}>${body()}</div>
      <div class="row guide-nav">
        <${Button} kind="quiet small" tip="ctl.guide-me" testid="gm-back" disabled=${step === 0 ? 'This is the first step.' : false} onClick=${() => setStep(step - 1)}>Back</${Button}>
        ${!last ? html`<${Button} kind="quiet small" tip="ctl.guide-me" value="Keep the defaults for this step and go on." testid="gm-skip" onClick=${next}>Skip</${Button}>
          <${Button} kind="small" tip="ctl.guide-me" testid="gm-next" onClick=${next}>Next</${Button}>` : null}
        <span class="spacer"></span>
        <${Button} kind="quiet small" tip="ctl.guide-me" testid="gm-close" onClick=${onClose}>Close</${Button}>
      </div>
    </div>
    <div class="gm-preview" aria-label="Preview">
      <div class="dim small">Preview · ${T.guideSummary(t)}</div>
      <ul class="gm-list small">${t.speakers.map((sp) => html`<li key=${sp.id}><span class=${`swatch pal-${T.speakerPalette(t)[sp.id]}`} aria-hidden="true"></span><b>${sp.name}</b>
        ${sp.drivers.map((id) => { const d = t.drivers.find((x) => x.id === id); return html` <span class="dim">${sp.drivers.length > 1 ? T.WAY_LABEL[d.way] : ''} ${T.outLabel(d.out, setup.outputNames)}</span>`; })}
        ${(() => { const rs = t.routes.filter((r) => r.driver === sp.drivers[0]); return rs.length > 1 || rs.some((r) => r.gainDb) ? html` <span class="dim">· plays ${rs.map((r) => `${(t.inputs.find((i) => i.id === r.input) || {}).name}${r.gainDb ? ` ${num(r.gainDb, 0)} dB` : ''}`).join(' + ')}</span>` : null; })()}</li>`)}</ul>
      <${BandsPerInput} topo=${t} />
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------------------------------- speaker cards

function SpeakerCards(ctx) {
  const { topo, commit, opts } = ctx;
  const pal = T.speakerPalette(topo);
  const gaps = describedGaps(topo, T.confirmIdentity());   // ux-spec v1.134 §9.0 / AD §108: what each output still needs
  return html`<div class="speaker-cards">
    ${(topo.speakers || []).map((sp) => html`<${SpeakerCard} key=${sp.id} sp=${sp} palette=${pal[sp.id]} gaps=${gaps} ...${ctx} />`)}
    <div class="speaker-card add-card" data-testid="speaker-add">
      <div class="card-title dim">+ Speaker</div>
      ${Object.keys(T.WAYS_BY_KIND).map((k) => html`<${Button} kind="quiet small" tip="ctl.speaker-add" value=${`${T.KIND_LABEL[k]}: ${T.WAYS_BY_KIND[k].map((w) => T.WAY_LABEL[w]).join(' + ')}`}
        testid=${`speaker-add-${k}`} onClick=${() => commit(T.addSpeaker(topo, k, opts))}>${T.KIND_LABEL[k]}</${Button}>`)}
    </div>
  </div>`;
}

function SpeakerCard({ sp, palette, gaps = {}, topo, issues, commit, setup, asking, setAsking, edgeOpen, setEdgeOpen, allowed, maxOut, blockedWhy, played, checkCurrent }) {
  const drivers = sp.drivers.map((id) => topo.drivers.find((d) => d.id === id)).filter(Boolean);
  const plays = new Set(drivers.length ? T.inputsOf(topo, drivers[0].id) : []);
  const cardIssues = issuesFor(issues, null, sp.id);
  const shared = plays.size > 1;
  const togglePlay = (inputId) => {
    const next = new Set(plays);
    if (next.has(inputId)) next.delete(inputId); else next.add(inputId);
    commit(T.setSpeakerInputs(topo, sp.id, topo.inputs.filter((i) => next.has(i.id)).map((i) => i.id)));
  };
  const first = drivers[0];
  const [nameClash, setNameClash] = useState(null);   // ux-spec v1.68: never refuse a rename silently
  const rename = (e) => {
    const v = String(e.target.value || '').trim();
    if (v && topo.speakers.some((s) => s.id !== sp.id && s.name === v)) { setNameClash(v); e.target.value = sp.name; return; }
    setNameClash(null); commit(T.renameSpeaker(topo, sp.id, e.target.value));
  };
  return html`<div class=${`speaker-card pal-${palette}`} data-testid=${`speaker-${sp.name}`} data-issue=${worst(cardIssues) || undefined}>
    <div class="speaker-head">
      <span class="swatch" aria-hidden="true"></span>
      <input class="text-input slim name" value=${sp.name} aria-label="Speaker name" data-tip="ctl.speaker-name"
        onChange=${rename} />
      <span class="dim small" data-tip="term.speaker" tabindex="0">${T.KIND_LABEL[sp.kind]}${shared ? html` · <span data-tip="term.shared-driver" tabindex="0">shared Σ</span>` : ''}</span>
      <${IssueMark} list=${cardIssues} topo=${topo} />
    </div>
    ${nameClash ? html`<div class="small warn-text" role="status" data-testid=${`speaker-name-clash-${sp.name}`}>A speaker named “${nameClash}” already exists. Choose another name.</div>` : null}
    <div class="speaker-plays" role="group" aria-label=${`${sp.name} plays`}>
      <span class="dim small">plays</span>
      ${topo.inputs.map((i) => html`<button type="button" class="chip toggle" aria-pressed=${plays.has(i.id)} data-tip="ctl.speaker-plays"
        data-testid=${`plays-${sp.name}-${i.name}`} onClick=${() => togglePlay(i.id)}>${i.name}</button>`)}
      ${shared ? html`<span class="dim small" data-tip="term.shared-driver" tabindex="0">Σ ${[...plays].map((id) => topo.inputs.find((i) => i.id === id)?.name).join(' + ')}</span>` : null}
    </div>
    ${(() => {   // §9.0: "at most −35 dBFS until described · Low: choose what it is · …"; each part focuses the field it names
      const g = gapLine(drivers, gaps, (d) => T.WAY_LABEL[d.way]);
      if (!g) return null;
      const focus = (id) => {
        const row = document.querySelector(`[data-driver-id="${CSS.escape(id)}"]`);
        if (!row) return;
        const f = row.querySelector('input:not([type=hidden]), select, button') || row;
        row.scrollIntoView({ block: 'nearest' }); f.focus();
      };
      return html`<div class="small dim described-gap" role="note" data-testid=${`described-gap-${sp.name}`}>${GAP_TEXT.lead}${g.parts.map((p) => html` · <button type="button" class="link small" key=${p.driverId} data-missing=${p.missing} data-tip="term.black-box" onClick=${() => focus(p.driverId)}>${p.text}</button>`)}</div>`;
    })()}
    ${drivers.map((d) => html`<${WayRow} key=${d.id} d=${d} sp=${sp} topo=${topo} issues=${issues} commit=${commit} setup=${setup}
      asking=${asking} setAsking=${setAsking} edgeOpen=${edgeOpen} setEdgeOpen=${setEdgeOpen} allowed=${allowed} maxOut=${maxOut} blockedWhy=${blockedWhy} played=${played} checkCurrent=${checkCurrent} />`)}
    <${MiniStrip} topo=${topo} drivers=${drivers} />
    <div class="speaker-foot">
      <label data-tip="term.driver-group"><span class="dim small">group</span>
        <input class="text-input slim" size="6" list="group-suggestions" value=${first ? first.group : ''} maxlength="64" aria-label=${`${sp.name} group`}
          onChange=${(e) => { const g = e.target.value.trim(); if (!g) return; let t = topo; for (const d of drivers) t = T.setDriver(t, d.id, { group: g }); commit(t); }} /></label>
      <label class="field numeric slim" data-tip="ctl.trim"><input type="number" step="0.5" min="-20" max="0" value=${first ? first.trimDb : 0} aria-label=${`${sp.name} trim`}
        onChange=${(e) => { const v = parseFloat(e.target.value); if (!(v <= 0 && v >= -20)) return; let t = topo; for (const d of drivers) t = T.setDriver(t, d.id, { trimDb: v }); commit(t); }} /><span class="unit">dB trim</span></label>
      <span class="spacer"></span>
      <${Button} kind="quiet small" tip="ctl.speaker-delete" testid=${`speaker-delete-${sp.name}`} onClick=${() => commit(T.removeSpeaker(topo, sp.id), `delete ${sp.name}`)}>Delete</${Button}>
    </div>
  </div>`;
}

function OutSelect({ d, topo, allowed, maxOut, commit, issue, blockedWhy }) {
  const users = new Map(topo.drivers.map((x) => [x.out, x]));
  const outNames = useStore((s) => s.session.setup.outputNames) || {};
  const why = blockedWhy ? blockedWhy(d.out) : null;
  const [all, setAll] = useState(false);   // §9.F many channels: used + next 8 unused, then "More…"
  const list = T.outputsForSelect(maxOut, [...users.keys()], d.out, all);
  return html`<select class="select slim out" value=${String(d.out)} aria-label=${`${d.name} output`} data-tip="ctl.driver-out" data-issue=${issue || (why ? 'warning' : undefined)}
    data-tip-value=${why ? `Output ${d.out + 1} is blocked: ${why}.` : undefined}
    data-testid=${`out-${d.name}`} onChange=${(e) => { if (e.target.value === 'more') { e.target.value = String(d.out); setAll(true); return; } commit(T.assignOutput(topo, d.id, Number(e.target.value)), `output change ${d.name}`); }}>
    ${list.outs.map((o) => {
      const u = users.get(o);
      const blocked = allowed && !allowed.includes(o);
      return html`<option value=${String(o)}>${T.outLabel(o, outNames)}${u && u.id !== d.id ? ` ⇄ ${u.name}` : ''}${blocked ? ' · blocked' : ''}</option>`;
    })}
    ${list.more ? html`<option value="more">More… (${list.more} outputs)</option>` : null}
  </select>`;
}

function WayRow({ d, sp, topo, issues, commit, setup, asking, setAsking, edgeOpen, setEdgeOpen, allowed, maxOut, blockedWhy, played, checkCurrent }) {
  const list = issuesFor(issues, 'driver', d.id);
  const outIssue = worst(list.filter((i) => i.field === 'out'));
  const level = setup.levelDbfsRms;
  const ch = (setup.channels || []).find((c) => c.out === d.out);
  const why = services.audio.blockReason({ outs: [d.out], kind: 'identify' });
  const hasLadder = services.audio.hasLadder(d.out);
  const lvl = hasLadder ? effective(level, d.trimDb) : Math.min(effective(level, d.trimDb), -50);
  const idState = identifyState(setup, d);
  const confirmHp = T.stimulusConfirmNeeded(topo, d);
  const hp = ch && ch.stimulusHpHz != null ? ch.stimulusHpHz : null;
  const isAsking = asking && asking.driverId === d.id && Date.now() - asking.at < IDENTIFY_ASK_MS;
  const identify = () => { const r = services.audio.start('identify', d.out); if (r && r.ok !== false) setAsking({ driverId: d.id, at: Date.now() }); };
  return html`<div class=${`way-row way-${d.way}${checkCurrent === d.id ? ' check-current' : ''}`} data-testid=${`way-${d.name}`} data-driver-id=${d.id} tabindex="-1" data-issue=${worst(list.filter((i) => i.code !== 'shared-driver')) || undefined}>
    <div class="way-main">
      <span class=${`way-swatch pattern-${T.wayPattern(d.way)}`} aria-hidden="true"></span>
      <span class="way-name" data-tip="term.way" tabindex="0">${sp.drivers.length > 1 ? T.WAY_LABEL[d.way] : d.name}</span>
      <${OutSelect} d=${d} topo=${topo} allowed=${allowed} blockedWhy=${blockedWhy} maxOut=${maxOut} commit=${commit} issue=${outIssue} />
      <${StartButton} kind="small" label=${hasLadder ? '1 s' : '1 s · −50'} tip="ctl.identify" reason=${why} testid=${`identify-${d.out}`} chainOuts=${[d.out]}
        value=${`Pink noise, ${num(lvl, 1)} dBFS RMS, output ${d.out + 1} only, 1 s${hp ? `, high-passed at ${T.fmtHpHz(hp)}` : ''}`} run=${identify} />
      <span class=${`id-state ${idState ? (idState.result === 'expected' ? 'ok' : 'warn') : 'none'}`} data-tip="ctl.identify-heard" tabindex="0"
        data-testid=${`id-state-${d.out}`}>${!idState ? '— not yet' : idState.result === 'expected' ? '✓ heard' : idState.result === 'nothing' ? '! nothing' : idState.result === 'several' ? '! several' : '✕ mismatch'}</span>
      <${IssueMark} list=${list.filter((i) => i.code !== 'shared-driver')} topo=${topo} />
    </div>
    <div class="way-edges">
      <${EdgeChip} d=${d} side="low" topo=${topo} issues=${issues} edgeOpen=${edgeOpen} setEdgeOpen=${setEdgeOpen} />
      <${EdgeChip} d=${d} side="high" topo=${topo} issues=${issues} edgeOpen=${edgeOpen} setEdgeOpen=${setEdgeOpen} />
      ${(d.way === 'mid' || d.way === 'high' || hp || d.protectionHpHz != null) ? html`<span class="stim-chip" data-tip="term.stimulus-protection" tabindex="0"
        data-tip-value=${sourceLine('stimLimit', { value: hp ? `Test noise to ${d.name} is high-passed at ${T.fmtHpHz(hp)} (LR4). The level isn't renormalised: it plays quieter than the set level` : null })}>
        stim HP ${hp ? T.fmtHpHz(hp) : confirmHp ? T.fmtHpHz(confirmHp) : '—'}${(() => { const st = T.protectionStatus(d); return st.state === 'confirmed' ? ' ✓ confirmed' : st.state === 'reconfirm' ? ' ! needs re-confirmation' : ''; })()}${hp ? (played && played[d.out] ? ` · plays ${num(played[d.out].playedDbfsRms, 1)} dBFS RMS at level ${num(played[d.out].requestedDbfsRms, 1)}` : ' · plays quieter (stimulus HP)') : ''}</span>` : null}
      <${ProtectionHp} d=${d} topo=${topo} commit=${commit} confirmHp=${confirmHp} />
      <${PowerData} d=${d} topo=${topo} commit=${commit} />
    </div>
    ${edgeOpen && (edgeOpen === d.band.low || edgeOpen === d.band.high || edgeOpen.startsWith(`${d.id}:`)) && (edgeOpen.startsWith(`${d.id}:`) || isFirstUser(topo, edgeOpen, d.id))
      ? html`<${EdgeEditor} key=${edgeOpen} edgeKey=${edgeOpen} d=${d} topo=${topo} commit=${commit} close=${() => setEdgeOpen(null)} />` : null}
    ${isAsking && checkCurrent !== d.id ? html`<${HeardQuestion} d=${d} topo=${topo} setup=${setup} commit=${commit} done=${() => setAsking(null)} />` : null}
  </div>`;
}

/** Only the first driver (in card order) using an edge shows its editor, so a shared edge opens once. */
function isFirstUser(topo, edgeId, driverId) {
  const order = (topo.speakers || []).flatMap((s) => s.drivers);
  const users = T.edgeUsers(topo, edgeId).map((u) => u.driver.id).sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return users[0] === driverId;
}

function EdgeChip({ d, side, topo, issues, edgeOpen, setEdgeOpen }) {
  const id = d.band[side];
  const e = id ? topo.edges.find((x) => x.id === id) : null;
  const names = T.edgeNames(topo);
  const list = e ? issuesFor(issues, 'edge', e.id) : [];
  const key = e ? e.id : `${d.id}:${side}`;
  const open = edgeOpen === key;
  const label = !e ? (side === 'low' ? 'low open' : 'high open')
    : e.kind === 'crossover' ? `⇄ ${fmtHz(e.fcHz)} LR${e.order} ${PHASE_SHORT[e.phase]}`
      : `⛨ ${e.kind === 'protect-hp' ? 'HP' : 'LP'} ${fmtHz(e.fcHz)} LR${e.order} ${PHASE_SHORT[e.phase]}`;
  const users = e ? T.edgeUsers(topo, e.id) : [];
  return html`<button type="button" class=${`edge-chip ${e ? e.kind : 'open'}${open ? ' open' : ''}`} aria-expanded=${open}
    data-tip=${e ? genTip('xo', label) : side === 'low' ? 'term.xo-low' : 'term.xo-high'} data-edge=${e ? e.id : undefined} data-issue=${worst(list) || undefined}
    data-tip-value=${e && e.kind === 'crossover' ? `${names[e.id]}${users.length > 1 ? ` · shared by ${users.map((u) => `${u.driver.name} (${u.side})`).join(', ')}` : ''}.` : undefined}
    data-testid=${`edge-${d.name}-${side}`}
    onMouseEnter=${() => e && highlightEdge(e.id, true)} onMouseLeave=${() => e && highlightEdge(e.id, false)}
    onClick=${() => setEdgeOpen(open ? null : key)}>${label}</button>`;
}

function highlightEdge(id, on) {
  for (const el of document.querySelectorAll(`.routing [data-edge="${id}"]`)) el.classList.toggle('hl', on);
}

function EdgeEditor({ edgeKey, d, topo, commit, close }) {
  const e = topo.edges.find((x) => x.id === edgeKey) || null;
  const [confirmRemove, setConfirmRemove] = useState(false);
  const ch = useStore((s) => (s.session.setup.channels || []).find((c) => c.out === d.out));
  const curHp = ch && ch.stimulusHpHz != null ? ch.stimulusHpHz : (d.way === 'mid' || d.way === 'high') && e ? e.fcHz : null;
  const side = e ? (d.band.low === e.id ? 'low' : 'high') : edgeKey.split(':')[1];
  const users = e ? T.edgeUsers(topo, e.id) : [];
  const set = (patch) => e && commit(T.setEdge(topo, e.id, patch));
  if (!e) {
    return html`<div class="edge-editor" role="group" aria-label=${`${d.name} ${side} edge`}>
      <span class="dim small">${side === 'low' ? 'Lower' : 'Upper'} edge open (no filter).</span>
      <${Button} kind="small" tip="ctl.edge-protect" testid=${`edge-add-${d.name}-${side}`}
        onClick=${() => { commit(T.setProtection(topo, d.id, side, side === 'low' ? (d.way === 'sub' ? 25 : 80) : 20000)); close(); }}>+ ${side === 'low' ? 'high-pass' : 'low-pass'}</${Button}>
      <${Button} kind="quiet small" tip="ctl.dismiss" onClick=${close}>Close</${Button}>
    </div>`;
  }
  return html`<div class="edge-editor" role="group" aria-label=${`${e.kind === 'crossover' ? 'Crossover' : 'Protection filter'} ${fmtHz(e.fcHz)}`}>
    <label class="field numeric slim" data-tip="ctl.edge-edit"><input type="number" min="10" max="20000" step="1" value=${e.fcHz} aria-label="Frequency"
      data-testid="edge-fc" onChange=${(ev) => { const v = parseFloat(ev.target.value); if (v >= 10 && v <= 20000) set({ fcHz: v }); }} /><span class="unit">Hz</span></label>
    <label data-tip="ctl.edge-edit"><span class="dim small">order</span>
      <select class="select slim" value=${String(e.order)} aria-label="Order" onChange=${(ev) => set({ order: Number(ev.target.value) })}>
        ${[2, 4, 8].map((o) => html`<option value=${String(o)}>LR${o}</option>`)}</select></label>
    <label data-tip="ctl.xo-phase"><span class="dim small">phase</span>
      <select class="select slim" value=${e.phase} aria-label="Phase" onChange=${(ev) => set({ phase: ev.target.value })}>
        <option value="zero">zero</option><option value="minimum">minimum</option></select></label>
    ${e.kind === 'crossover'
      ? html`<span class="dim small" data-tip="term.crossover-edge" tabindex="0">${T.edgeNames(topo)[e.id]} · shared by ${users.map((u) => `${u.driver.name} (${u.side})`).join(', ')}.</span>`
      : confirmRemove
        ? html`<span class="small warn-text" role="alert">Remove the high-pass of ${d.name}? Its test noise stays high-passed at ${T.fmtHpHz(curHp)} (kept as its stimulus limit).</span>
          <${Button} kind="small danger" tip="ctl.edge-protect" testid="edge-remove-confirm" onClick=${() => { commit(T.removeLowerEdgeKeepingLimit(topo, d.id, curHp), `remove high-pass of ${d.name}`); close(); }}>Remove</${Button}>
          <${Button} kind="quiet small" tip="ctl.dismiss" onClick=${() => setConfirmRemove(false)}>Cancel</${Button}>`
        : html`<${Button} kind="quiet small" tip="ctl.edge-protect" testid="edge-remove" onClick=${() => {
            if (side === 'low' && curHp != null) { setConfirmRemove(true); return; }   // RT-3: explicit confirmation, limit kept
            commit(T.setProtection(topo, d.id, side, null), `remove ${e.kind === 'protect-hp' ? 'high' : 'low'}-pass of ${d.name}`); close(); }}>Remove filter</${Button}>`}
    <${Button} kind="quiet small" tip="ctl.dismiss" onClick=${close}>Close</${Button}>
  </div>`;
}

/**
 * D-058 SAFE-3: a protection high-pass for EVERY driver kind, entered and confirmed in one deliberate step (same field and
 * texts as the tweeter confirm). An entered but unconfirmed value (import, old session) shows the confirm at once; the
 * engine refuses such a driver ('protection-unconfirmed'). Tweeters keep their mandatory confirm; mid/high can't drop it.
 */
function ProtectionHp({ d, topo, commit, confirmHp }) {
  const [editing, setEditing] = useState(false);
  const confirmed = d.protectionHpHz != null && T.protectionConfirmedNow(d);   // IC-2: valid for THIS output and value
  const lo = topo.edges.find((e) => e.id === d.band.low);
  const suggest = confirmHp ?? d.protectionHpHz ?? (lo ? Math.round(lo.fcHz / 2) : null);
  const re = T.reconfirmText(T.protectionStatus(d));   // ux-spec §5.6 (AD §54): why it must be confirmed again
  if (confirmHp != null || editing) {
    return html`${re ? html`<div class="small warn-text" role="status" data-testid=${`reconfirm-${d.name}`}>${re}</div>` : null}<${StimConfirm} d=${d} suggested=${suggest} topo=${topo} commit=${(t) => { setEditing(false); commit(t); }}
      onCancel=${confirmHp == null ? () => setEditing(false) : null} />`;
  }
  const mandatory = d.way === 'mid' || d.way === 'high';
  if (!confirmed) {
    return html`<${Button} kind="quiet small" tip="ctl.protection-hp" testid=${`protection-add-${d.name}`} onClick=${() => setEditing(true)}>+ protection HP</${Button}>`;
  }
  return html`<span class="protection-actions">
    <${Button} kind="quiet small" tip="ctl.protection-hp" value=${`Confirmed at ${T.fmtHpHz(d.protectionHpHz)}. Change it (confirm again).`} testid=${`protection-edit-${d.name}`} onClick=${() => setEditing(true)}>change</${Button}>
    ${mandatory ? null : html`<${Button} kind="quiet small" tip="ctl.protection-hp" value="Removes this driver's protection high-pass: test noise reaches it full-band again." testid=${`protection-remove-${d.name}`}
      onClick=${() => commit(T.setProtectionHp(topo, d.id, null))}>remove</${Button}>`}</span>`;
}

/**
 * SAFE-2 power data (BUG-069, AE E-90 v1.63, ux-spec §5.6): rated power (thermal Pe) and minimum impedance (Re), entered and
 * confirmed together in one deliberate step, bound to this output (IC-2/IC-4). A confirmed value only ever LOWERS what
 * may play (min(cap, L_max)), and only once the test rig's chain check supplies the output's chain gain.
 */
function PowerData({ d, topo, commit }) {
  const st = T.powerStatus(d);
  const [editing, setEditing] = useState(false);
  const [pe, setPe] = useState(d.peMaxW ?? '');
  const [z, setZ] = useState(d.zMinOhm ?? '');
  const [err, setErr] = useState(null);
  const [askRemove, setAskRemove] = useState(false);
  // architecture §3.1 (frozen): the engine's estimate from the approved reference chain gain (display/ceiling only; the governor guards)
  const gov = services.audio && services.audio.adapter && services.audio.adapter.governor;
  const est = gov && typeof gov.driverLimitEstimate === 'function' ? (() => { try { return gov.driverLimitEstimate(d.out); } catch { return null; } })() : null;
  const referenceSet = !!(est && !est.refused && Number.isFinite(est.limitDbfs));   // { refused } = no reference / below floor
  const lMax = st.state === 'confirmed' && referenceSet ? est.limitDbfs : null;
  const cap = store.get().audio.governor?.capDbfs;
  const p = typeof pe === 'number' ? pe : NaN, zz = typeof z === 'number' ? z : NaN;
  const why = T.powerInputWhy(p, zz);
  // IC-2/IC-4 (AD §54), QE rule: the ONE place that binds a 'power' confirmation, on the user's own click; the SAME p and z are bound and committed
  const confirmPower = () => {
    const identity = services.audio && services.audio.outputIdentity ? services.audio.outputIdentity() : null;
    if (!identity) { setErr('Open audio on the output device first, then confirm (the confirmation belongs to that output).'); return; }
    try { const b = bindConfirmation({ identity, driver: { ...d, peMaxW: p, zMinOhm: zz }, kind: 'power' }); commit(T.setPowerData(topo, d.id, { peMaxW: p, zMinOhm: zz }, b)); setErr(null); setEditing(false); }
    catch (e) { setErr(e.code === 'confirmation-weak-output' ? 'Choose a specific output device to confirm (not the system default).' : e.message); }
  };
  const warnings = T.powerWarnings(editing ? { ...d, peMaxW: p, zMinOhm: zz } : d);
  if (st.state === 'none' && !editing) return html`<span class="power-data"><${Button} kind="quiet small" tip="ctl.pe-max" testid=${`power-add-${d.name}`} onClick=${() => setEditing(true)}>+ power data</${Button}></span>`;
  return html`<span class="power-data" data-testid=${`power-${d.name}`}>
    ${editing || st.state !== 'confirmed' ? html`<span class="power-edit">
      <label class="power-field" data-tip="ctl.pe-max"><span class="dim small">Rated power (Pe)</span><span class="field numeric slim"><input type="number" min="0.5" max="5000" step=${Number.isFinite(p) && p >= 10 ? 1 : 0.1} value=${pe} aria-label=${`${d.name} rated power (Pe)`}
        data-testid=${`power-pe-${d.name}`} onInput=${(e) => { const v = parseFloat(e.target.value); setPe(Number.isFinite(v) ? v : ''); setEditing(true); }} /><span class="unit">W</span></span></label>
      <label class="power-field" data-tip="ctl.z-min"><span class="dim small">Minimum impedance</span><span class="field numeric slim"><input type="number" min="1" max="32" step="0.1" value=${z} aria-label=${`${d.name} minimum impedance`}
        data-testid=${`power-z-${d.name}`} onInput=${(e) => { const v = parseFloat(e.target.value); setZ(Number.isFinite(v) ? v : ''); setEditing(true); }} /><span class="unit">Ω</span></span></label>
      <${Button} kind="small" tip="term.power-limit" testid=${`power-confirm-${d.name}`} disabled=${why || false} onClick=${confirmPower}>Confirm power data</${Button}>
      ${editing ? html`<${Button} kind="quiet small" tip="ctl.pe-max" value="Closes the fields; nothing changes." onClick=${() => { setEditing(false); setPe(d.peMaxW ?? ''); setZ(d.zMinOhm ?? ''); setErr(null); }}>cancel</${Button}>` : null}
    </span>` : html`<${Button} kind="quiet small" tip="ctl.pe-max" testid=${`power-edit-${d.name}`} onClick=${() => setEditing(true)}>change</${Button}>`}
    ${(editing || st.state !== 'confirmed') && !referenceSet ? html`<span class="small warn-text" data-testid=${`power-confirm-blocks-${d.name}`}>${T.POWER_CONFIRM_BLOCKS}</span>` : null}
    <span class=${`small ${st.state === 'confirmed' ? 'ok-text' : st.state === 'none' ? 'dim' : 'warn-text'}`} data-tip="term.power-limit" tabindex="0" data-testid=${`power-state-${d.name}`}>${T.powerStateText(st, d)}</span>
    ${st.state !== 'none' ? html`<span class=${`small ${st.state === 'confirmed' && lMax === null ? 'warn-text' : 'dim'}`} data-tip="term.power-limit" tabindex="0" data-testid=${`power-limit-${d.name}`}>${st.state === 'confirmed' && est && est.refused === 'driver-limit-below-floor' ? T.driverLimitText('driver-limit-below-floor', { driver: d.name }) : T.powerLimitText(lMax, st.state, { cap, driver: d.name })}</span>` : null}
    ${st.state !== 'none' && !askRemove ? html`<${Button} kind="quiet small" tip="term.power-limit" testid=${`power-remove-${d.name}`} onClick=${() => setAskRemove(true)}>Remove power data</${Button}>` : null}
    ${askRemove ? html`<span class="small" role="group" aria-label="Confirm removal" data-testid=${`power-remove-confirm-${d.name}`}>Removes ${d.name}'s rated power and impedance. It then plays with the level cap only.
      <${Button} kind="small danger" tip="term.power-limit" testid=${`power-remove-yes-${d.name}`} onClick=${() => { setAskRemove(false); setPe(''); setZ(''); setEditing(false); commit(T.setPowerData(topo, d.id, { peMaxW: null, zMinOhm: null }, null), `remove power data of ${d.name}`); }}>Remove power data</${Button}>
      <${Button} kind="quiet small" tip="ctl.dismiss" onClick=${() => setAskRemove(false)}>Cancel</${Button}></span>` : null}
    ${warnings.map((w) => html`<span class="small warn-text" data-testid=${`power-warn-${d.name}`}>${w}</span>`)}
    ${err ? html`<span class="small warn-text" role="status">${err}</span>` : null}
  </span>`;
}

function StimConfirm({ d, suggested, topo, commit, onCancel = null }) {
  const [v, setV] = useState(suggested ?? '');
  const [err, setErr] = useState(null);
  // IC-2/IC-4 (AD §54): the ONE place in src/ that binds a confirmation, on the user's own click (QE 5)
  const confirm = () => {
    const identity = services.audio && services.audio.outputIdentity ? services.audio.outputIdentity() : null;
    if (!identity) { setErr('Open audio on the output device first, then confirm (the confirmation belongs to that output).'); return; }
    try { commit(T.setProtectionHp(topo, d.id, v, bindConfirmation({ identity, driver: { ...d, protectionHpHz: v }, kind: 'protection' }))); setErr(null); }
    catch (e) { setErr(e.code === 'confirmation-weak-output' ? 'Choose a specific output device to confirm (not the system default).' : e.message); }
  };
  return html`<span class="stim-confirm" data-issue="warning">
    <span class="small">confirm: manufacturer's minimum crossover?</span>
    <label class="field numeric slim wide" data-tip="term.stimulus-protection"><input type="number" min="20" max="10000" step="10" value=${v} aria-label=${`${d.name} stimulus limit`}
      onInput=${(e) => setV(parseFloat(e.target.value))} /><span class="unit">Hz</span></label>
    <${Button} kind="small" tip="ctl.stim-confirm" testid=${`stim-confirm-${d.name}`} disabled=${!(v >= 20 && v <= 10000) ? 'Enter 20–10 000 Hz.' : false}
      onClick=${confirm}>Confirm</${Button}>
    ${onCancel ? html`<${Button} kind="quiet small" tip="ctl.protection-hp" value="Closes the field; nothing changes." onClick=${onCancel}>cancel</${Button}>` : null}
    ${err ? html`<span class="small warn-text" role="status" data-testid=${`stim-confirm-error-${d.name}`}>${err}</span>` : null}
  </span>`;
}

function HeardQuestion({ d, topo, setup, commit, done, onFlag = null }) {
  const [other, setOther] = useState('');
  const [hint, setHint] = useState(null);
  const save = (result) => services.session.update((s) => ({ ...s, setup: { ...s.setup,
    identify: { ...(s.setup.identify || {}), [d.id]: { result, at: new Date().toISOString(), out: d.out, way: d.way, name: d.name, device: s.setup.outputLabel || null } } } }));
  const o = other ? topo.drivers.find((x) => x.id === other) : null;
  return html`<div class="heard" role="group" aria-label=${`What did you hear after output ${d.out + 1}?`} data-testid=${`heard-${d.out}`}>
    <span class="small" data-tip="ctl.identify-heard" tabindex="0">What did you hear?</span>
    <${Button} kind="small" tip="ctl.heard-answer" testid=${`heard-yes-${d.out}`} onClick=${() => { save('expected'); done(); }}>${d.name} ✓</${Button}>
    <select class="select slim" aria-label="Another speaker" data-tip="ctl.heard-answer" value=${other} onChange=${(e) => { setOther(e.target.value); setHint(null); }}>
      <option value="">another speaker ▾</option>
      ${topo.drivers.filter((x) => x.id !== d.id).map((x) => html`<option value=${x.id}>${x.name} (out ${x.out + 1})</option>`)}
    </select>
    <${Button} kind="quiet small" tip="ctl.heard-answer" onClick=${() => { save('nothing'); setHint('nothing'); }}>nothing</${Button}>
    <${Button} kind="quiet small" tip="ctl.heard-answer" onClick=${() => { save('several'); setHint('several'); if (onFlag) onFlag(); }}>several</${Button}>
    ${o ? html`<span class="small">You heard ${o.name}: output ${d.out + 1} reaches it.</span>
      <${Button} kind="small" tip="ctl.swap-outputs" testid=${`swap-${d.out}-${o.out}`} onClick=${() => { save('other'); commit(T.swapOutputs(topo, d.out, o.out), `swap outputs ${d.out + 1} ↔ ${o.out + 1}`); done(); }}>Swap outputs ${d.out + 1} ↔ ${o.out + 1}</${Button}>` : null}
    ${hint === 'nothing' ? html`<span class="small dim">Nothing played: is the amp on? Check the routing in the playback chain and any mute. The row stays “not yet”.</span>` : null}
    ${hint === 'several' ? html`<span class="small dim">This output feeds more than one box, or a crossover outside einmessen is in the chain.</span>` : null}
  </div>`;
}

// --------------------------------------------------------------------------------------------------- band strips

const F_LO = 20, F_HI = 20000;
const xOf = (f, w) => (Math.log10(Math.min(F_HI, Math.max(F_LO, f)) / F_LO) / Math.log10(F_HI / F_LO)) * w;

function MiniStrip({ topo, drivers }) {
  const W = 220, H = 14;
  return html`<svg class="mini-strip" viewBox=${`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Bands of this speaker" data-tip="term.band" tabindex="0">
    ${drivers.map((d, i) => {
      const b = T.driverBand(topo, d);
      const x0 = xOf(b.lo || F_LO, W), x1 = xOf(b.hi === Infinity ? F_HI : b.hi, W);
      const y = d.way === 'high' ? 1 : d.way === 'mid' ? 4 : 7;
      return html`<rect key=${d.id} class=${`bar way-${d.way}`} x=${x0} y=${y} width=${Math.max(1, x1 - x0)} height=${H - 8} rx="1" />`;
    })}
  </svg>`;
}

/** §9.1 / §9.B band strip: one lane per input on log f, gaps and overlaps hatched with a label. */
function BandsPerInput({ topo }) {
  const lanes = T.bandsPerInput(topo);
  const pal = T.speakerPalette(topo);
  // drawn at its real pixel width (no non-uniform scaling)
  const host = useRef(null);
  const [cw, setCw] = useState(900);
  useEffect(() => {
    const el = host.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => setCw(Math.max(320, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // UX G1/G2: per lane a 12 px label row (gap/overlap labels in --warn, with a leader) above a 16 px bar row;
  // 11 px labels inside a bar only when they fit (otherwise the name is in the bar's tooltip)
  const W = cw - 56, ROW = 12, BAR = 16, LANE = ROW + BAR + 4;
  if (!lanes.length) return null;
  const ticks = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
  const H = lanes.length * LANE + 14;
  const fits = (txt, w) => txt.length * 6.6 + 8 <= w;
  return html`<div class="bands-per-input" data-testid="bands-per-input" ref=${host}>
    <div class="dim small" data-tip="term.band" tabindex="0">Bands per input</div>
    <svg viewBox=${`0 0 ${W + 56} ${H}`} width=${W + 56} height=${H} class="band-strip" role="img"
      aria-label=${lanes.map((l) => `${l.input.name}: ${l.bars.map((b) => `${b.driver.name} ${b.lo ? fmtHz(b.lo) : 'open'}–${b.hi === Infinity ? 'open' : fmtHz(b.hi)}`).join(', ')}`).join('; ')}>
      <defs><pattern id="hatch-warn" width="6" height="6" patternTransform="rotate(45)" patternUnits="userSpaceOnUse"><rect width="3" height="6" class="hatch" /></pattern></defs>
      ${ticks.map((f) => html`<g key=${f}><line class="tick" x1=${40 + xOf(f, W)} x2=${40 + xOf(f, W)} y1="0" y2=${lanes.length * LANE} />
        <text class="tick-label" x=${40 + xOf(f, W)} y=${lanes.length * LANE + 11} text-anchor=${f === 20 ? 'start' : f === 20000 ? 'end' : 'middle'}>${f >= 1000 ? `${f / 1000}k` : f}</text></g>`)}
      ${lanes.map((l, li) => {
        const y0 = li * LANE, y = y0 + ROW;
        const marks = [];
        for (let i = 0; i + 1 < l.bars.length; i++) {
          const a = l.bars[i], b = l.bars[i + 1];
          if (a.driver.band.high && a.driver.band.high === b.driver.band.low) continue;
          // parallel units sharing the same edges (e.g. C into both side subs, two shared subs) aren't an overlap
          if (a.driver.band.high === b.driver.band.high && a.driver.band.low === b.driver.band.low) continue;
          if (a.lo === b.lo && a.hi === b.hi && a.driver.way === b.driver.way) continue;
          if (a.hi === Infinity) { marks.push({ kind: 'overlap', f1: b.lo, f2: F_HI }); continue; }
          if (b.lo > a.hi) marks.push({ kind: 'gap', f1: a.hi, f2: b.lo });
          else if (b.lo < a.hi) marks.push({ kind: 'overlap', f1: b.lo, f2: a.hi });
        }
        return html`<g key=${l.input.id}>
          <text class="lane-label" x="0" y=${y + BAR - 4}>${l.input.name}</text>
          ${l.bars.map((b) => {
            const sp = T.speakerOf(topo, b.driver.id);
            const x0 = 40 + xOf(b.lo || F_LO, W), x1 = 40 + xOf(b.hi === Infinity ? F_HI : b.hi, W);
            const slopeL = b.loOrder ? Math.max(3, 30 / b.loOrder) : 0, slopeR = b.hiOrder ? Math.max(3, 30 / b.hiOrder) : 0;
            const pts = `${x0 - slopeL},${y + BAR} ${x0},${y} ${x1},${y} ${x1 + slopeR},${y + BAR}`;
            const tip = `${b.driver.name}: ${b.lo ? fmtHz(b.lo) : 'open'} – ${b.hi === Infinity ? 'open' : fmtHz(b.hi)}`;
            return html`<g key=${b.driver.id} class=${`band pal-${sp ? pal[sp.id] : 7} way-${b.driver.way}`} data-edge=${b.driver.band.high || undefined}>
              <title>${tip}</title>
              <polygon points=${pts} class=${`band-bar pattern-${T.wayPattern(b.driver.way)}`} />
              ${fits(b.driver.name, x1 - x0) ? html`<text class="band-label" x=${x0 + 4} y=${y + BAR - 4}>${b.driver.name}</text>` : null}</g>`;
          })}
          ${marks.map((m) => {
            const xa = 40 + xOf(m.f1, W), xb = 40 + xOf(m.f2, W), xm = (xa + xb) / 2;
            return html`<g class=${`band-mark ${m.kind}`}>
              <rect x=${xa} y=${y} width=${Math.max(2, xb - xa)} height=${BAR} fill="url(#hatch-warn)" />
              <line class="mark-leader" x1=${xm} x2=${xm} y1=${y0 + ROW - 2} y2=${y} />
              <text class="mark-label" x=${xm} y=${y0 + ROW - 3} text-anchor="middle">${m.kind} ${fmtHz(m.f1)}${m.f2 >= F_HI ? '+' : `–${fmtHz(m.f2)}`}</text></g>`;
          })}
        </g>`;
      })}
    </svg>
  </div>`;
}

/** §9.F: name the outputs ("Amp 1 A"). Inline list; a name is saved on Enter / leaving the field; empty removes it. */
function OutputNames({ topo, maxOut, onClose }) {
  const names = useStore((s) => s.session.setup.outputNames) || {};
  const [all, setAll] = useState(false);
  const users = new Map(topo.drivers.map((d) => [d.out, d]));
  const { outs, more } = T.namesEditorOutputs(maxOut, [...users.keys()], all);
  const save = (o, v) => { if ((names[String(o)] || '') !== T.withOutputName({}, o, v)[String(o)]) updateSetup((u) => ({ outputNames: T.withOutputName(u.outputNames, o, v) })); };
  return html`<div class="out-names" role="group" aria-label="Output names" data-testid="output-names">
    <div class="row small"><span class="dim" data-tip="term.output-name" tabindex="0">Name the outputs of this device, e.g. Amp 1 A. Names appear next to the number in every list.</span>
      <${Button} kind="quiet small" tip="term.output-name" testid="output-names-done" onClick=${onClose}>Done</${Button}></div>
    <div class="out-names-grid">${outs.map((o) => html`<label class="out-name" key=${o} data-tip="term.output-name">
      <span class="num">out ${o + 1}${users.has(o) ? ` → ${users.get(o).name}` : ' · unused'}</span>
      <input type="text" class="text-input slim" maxlength=${T.OUTPUT_NAME_MAX} value=${names[String(o)] || ''} placeholder="name…"
        aria-label=${`Name of output ${o + 1}`} data-testid=${`output-name-${o}`}
        onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); save(o, e.target.value); } if (e.key === 'Escape') { e.target.value = names[String(o)] || ''; e.target.blur(); } }}
        onBlur=${(e) => save(o, e.target.value)} /></label>`)}</div>
    ${more ? html`<${Button} kind="quiet small" tip="ctl.show-all-channels" onClick=${() => setAll(true)}>More… (${more})</${Button}>` : null}
  </div>`;
}

function OutputsBar({ topo, maxOut, allowed, blockedWhy }) {
  const [showUnused, setShowUnused] = useState(false);
  const [naming, setNaming] = useState(false);
  const outNames = useStore((s) => s.session.setup.outputNames) || {};
  const many = maxOut > 16;   // §9.F: Used / Unused / All + search; default "used only" once more than 16 outputs exist
  const [mode, setMode] = useState(many ? 'used' : 'all');
  const [query, setQuery] = useState('');
  const [lowering, setLowering] = useState(null);
  const floors = topo.outProtection || {};
  // UX F2: what the current routing itself needs on that output (without the floor), else full range
  const lowerTarget = (o) => {
    const d = topo.drivers.find((x) => x.out === o);
    const ch = d ? T.channelsFromTopology({ ...topo, outProtection: undefined }, (dd, tt) => { const r = hpRule(); return r ? r(dd, tt) : null; }).channels.find((c) => c.out === o) : null;
    return ch && ch.stimulusHpHz != null ? T.fmtHpHz(ch.stimulusHpHz) : 'full range';
  };
  const shownOuts = many ? new Set(T.filterOutputs(maxOut, topo.drivers.map((d) => d.out), outNames, mode, query)) : null;
  const used = [...topo.drivers].sort((a, b) => a.out - b.out).filter((d) => !shownOuts || shownOuts.has(d.out));
  const usedSet = new Set(topo.drivers.map((d) => d.out));
  const unused = Array.from({ length: maxOut }, (_, o) => o).filter((o) => !usedSet.has(o) && (!shownOuts || shownOuts.has(o)));
  return html`<div class="outputs-bar small" role="group" aria-label="Outputs">
    <span class="dim" data-tip="term.discrete-channel" tabindex="0">Outputs</span>
    ${many ? html`<div class="segmented mini" role="group" aria-label="Show outputs" data-tip="ctl.show-all-channels">${[['used', 'Used'], ['unused', 'Unused'], ['all', 'All']].map(([k, l]) => html`<button type="button"
        aria-pressed=${mode === k} data-tip="ctl.show-all-channels" data-testid=${`outs-filter-${k}`} onClick=${() => setMode(k)}>${l}</button>`)}</div>
      <input type="search" class="text-input slim outs-search" placeholder="number or name" aria-label="Find an output" data-tip="ctl.show-all-channels"
        data-testid="outs-search" value=${query} onInput=${(e) => setQuery(e.target.value)} />` : null}
    ${used.map((d) => {
      const blocked = allowed && !allowed.includes(d.out);
      const fl = floors[String(d.out)];
      return html`<span class="out-wrap" key=${d.id}><span class=${`out-item${blocked ? ' blocked' : ''}`} tabindex="0" data-tip="ctl.driver-out"
        data-tip-value=${blocked ? `Blocked: ${blockedWhy(d.out)}. Nothing plays there.` : undefined}><b>${d.out + 1}</b> ${d.name}${outNames[String(d.out)] ? html` <span class="dim">· ${outNames[String(d.out)]}</span>` : null}${blocked ? ' ⊘' : ''}</span>
        ${typeof fl === 'number' ? html`<button type="button" class="floor-chip" data-tip="ctl.out-floor" data-tip-value=${sourceLine('outFloor', { value: `Test noise on output ${d.out + 1} stays high-passed at ${T.fmtHpHz(fl)} or above, whatever is routed there now` })}
          data-testid=${`floor-${d.out}`} onClick=${() => setLowering(lowering === d.out ? null : d.out)}>floor ${T.fmtHpHz(fl)}</button>` : null}</span>`;
    })}
    ${lowering !== null && typeof floors[String(lowering)] === 'number' ? html`<span class="floor-lower" role="alertdialog" aria-label=${`Lower the protection floor of output ${lowering + 1}`}>
      <span class="warn-text">Lower the protection floor of output ${lowering + 1} (${T.fmtHpHz(floors[String(lowering)])})? Only if no tweeter or mid driver is connected there any more.</span>
      <${Button} kind="small" tip="ctl.out-floor" testid=${`floor-keep-${lowering}`} autofocus onClick=${() => setLowering(null)}>Keep floor</${Button}>
      <${Button} kind="small danger" tip="ctl.out-floor" testid=${`floor-lower-${lowering}`} onClick=${() => { writeTopology(topo, { lowerOuts: [lowering] }); setLowering(null); }}>Lower to ${lowerTarget(lowering)}</${Button}></span>` : null}
    ${many && mode !== 'used' && unused.length ? html`<span class="dim small" data-testid="outs-unused-list">${unused.slice(0, 48).map((o) => (outNames[String(o)] ? `${o + 1} · ${outNames[String(o)]}` : `${o + 1}`)).join(', ')}${unused.length > 48 ? ` … +${unused.length - 48}` : ''} unused</span>`
      : many ? null
      : unused.length ? (showUnused
      ? html`<span class="dim">${unused.map((o) => o + 1).join(', ')} unused</span>`
      : html`<span class="dim">${unused.length === 1 ? `${unused[0] + 1}` : `${unused[0] + 1}–${unused.at(-1) + 1}`} unused</span>`) : null}
    ${!many && unused.length > 1 ? html`<${Button} kind="quiet small" tip="ctl.show-all-channels" onClick=${() => setShowUnused(!showUnused)}>${showUnused ? 'Less' : 'List'}</${Button}>` : null}
    ${many && shownOuts && !shownOuts.size ? html`<span class="dim small">No output matches.</span>` : null}
    <${Button} kind="quiet small" tip="term.output-name" testid="output-names-open" aria-expanded=${naming} onClick=${() => setNaming(!naming)}>Names…</${Button}>
    ${naming ? html`<${OutputNames} topo=${topo} maxOut=${maxOut} onClose=${() => setNaming(false)} />` : null}
  </div>`;
}

// ------------------------------------------------------------------------------------------------------ matrix (pro)

function MatrixView({ topo, issues, commit, setup, allowed, maxOut, asking, setAsking, edgeOpen, setEdgeOpen, blockedWhy }) {
  const pal = T.speakerPalette(topo);
  const names = T.edgeNames(topo);
  const grid = useRef(null);
  const routeOf = (inputId, driverId) => topo.routes.find((r) => r.input === inputId && r.driver === driverId) || null;
  const toggleRoute = (inputId, driverId) => {
    const t = JSON.parse(JSON.stringify(topo));
    const has = t.routes.some((r) => r.input === inputId && r.driver === driverId);
    t.routes = has ? t.routes.filter((r) => !(r.input === inputId && r.driver === driverId)) : [...t.routes, { input: inputId, driver: driverId, gainDb: 0 }];
    commit(T.fixRefs(t));
  };
  const setGain = (inputId, driverId, v) => {
    const t = JSON.parse(JSON.stringify(topo));
    const r = t.routes.find((x) => x.input === inputId && x.driver === driverId);
    if (r && Number.isFinite(v)) { r.gainDb = v; commit(t); }
  };
  // §9.5: one grid; arrows move between cells
  const onKey = (e) => {
    const cell = e.target.closest('[data-cell]');
    if (!cell || !grid.current) return;
    const [r, c] = cell.dataset.cell.split(',').map(Number);
    const go = (rr, cc) => { const n = grid.current.querySelector(`[data-cell="${rr},${cc}"]`); if (n) { e.preventDefault(); (n.matches('input,select,button') ? n : n.querySelector('input,select,button') || n).focus(); } };
    if (e.target.tagName === 'INPUT' && e.target.type !== 'radio' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;   // caret moves in text
    if (e.target.tagName === 'SELECT' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return;
    if (e.key === 'ArrowUp') go(r - 1, c); else if (e.key === 'ArrowDown') go(r + 1, c);
    else if (e.key === 'ArrowLeft') go(r, c - 1); else if (e.key === 'ArrowRight') go(r, c + 1);
  };
  const order = (topo.speakers || []).flatMap((s) => s.drivers);
  const drivers = [...topo.drivers].sort((a, b) => (order.indexOf(a.id) - order.indexOf(b.id)) || (a.out - b.out));
  const edgeCell = (d, side) => {
    const e = d.band[side] ? topo.edges.find((x) => x.id === d.band[side]) : null;
    return e ? (e.kind === 'crossover' ? `⇄ ${fmtHz(e.fcHz)} LR${e.order}` : `⛨ ${e.kind === 'protect-hp' ? 'HP' : 'LP'} ${fmtHz(e.fcHz)} LR${e.order} ${PHASE_SHORT[e.phase]}`) : 'open';
  };
  return html`<div class="matrix-wrap">
    <table class="table routing-matrix" ref=${grid} onKeyDown=${onKey} role="grid" aria-label="Drivers and routing">
      <thead><tr>
        <th data-tip="term.driver" tabindex="0">Driver</th><th data-tip="ctl.driver-out" tabindex="0">Out</th>
        <th data-tip="term.xo-low" tabindex="0">Low (HP)</th><th data-tip="term.xo-high" tabindex="0">High (LP)</th>
        <th data-tip="ctl.trim" tabindex="0" class="r">Trim</th><th data-tip="term.driver-group" tabindex="0">Group</th>
        <th data-tip="term.timing-ref-driver" tabindex="0">⏱</th><th data-tip="ctl.identify" tabindex="0">Identify</th>
        ${topo.inputs.map((i) => html`<th class="input-col" data-tip="term.input" tabindex="0">${i.name}</th>`)}
      </tr></thead>
      <tbody>${drivers.map((d, ri) => {
        const sp = T.speakerOf(topo, d.id);
        const list = issuesFor(issues, 'driver', d.id);
        const shared = T.inputsOf(topo, d.id).length > 1;
        const why = services.audio.blockReason({ outs: [d.out], kind: 'identify' });
        const hasLadder = services.audio.hasLadder(d.out);
        const lvl = hasLadder ? effective(setup.levelDbfsRms, d.trimDb) : Math.min(effective(setup.levelDbfsRms, d.trimDb), -50);
        return html`<tr key=${d.id} class=${`pal-${sp ? pal[sp.id] : 7}`} data-issue=${worst(list.filter((i) => i.code !== 'shared-driver')) || undefined}>
          <td data-cell=${`${ri},0`}><span class=${`way-swatch pattern-${T.wayPattern(d.way)}`} aria-hidden="true"></span>
            <input class="text-input slim" size="10" value=${d.name} aria-label="Driver name" data-tip="term.driver"
              onChange=${(e) => { const n = e.target.value.trim(); if (n && !topo.drivers.some((x) => x.id !== d.id && x.name === n)) commit(T.setDriver(topo, d.id, { name: n })); }} />
            ${shared ? html`<span class="chip sigma" data-tip="term.shared-driver" tabindex="0">Σ</span>` : null}
            <${IssueMark} list=${list.filter((i) => i.code !== 'shared-driver')} topo=${topo} /></td>
          <td data-cell=${`${ri},1`}><${OutSelect} d=${d} topo=${topo} allowed=${allowed} blockedWhy=${blockedWhy} maxOut=${maxOut} commit=${commit} issue=${worst(list.filter((i) => i.field === 'out'))} /></td>
          <td data-cell=${`${ri},2`}><button type="button" class="edge-chip" data-tip=${d.band.low ? genTip('xo', edgeCell(d, 'low')) : 'term.xo-low'} data-edge=${d.band.low || undefined}
            onClick=${() => setEdgeOpen(edgeOpen === (d.band.low || `${d.id}:low`) ? null : (d.band.low || `${d.id}:low`))}>${edgeCell(d, 'low')}</button></td>
          <td data-cell=${`${ri},3`}><button type="button" class="edge-chip" data-tip=${d.band.high ? genTip('xo', edgeCell(d, 'high')) : 'term.xo-high'} data-edge=${d.band.high || undefined}
            onClick=${() => setEdgeOpen(edgeOpen === (d.band.high || `${d.id}:high`) ? null : (d.band.high || `${d.id}:high`))}>${edgeCell(d, 'high')}</button></td>
          <td class="r" data-cell=${`${ri},4`}><input class="text-input slim num" type="number" step="0.5" min="-20" max="0" value=${d.trimDb} aria-label=${`${d.name} trim`} data-tip="ctl.trim"
            onChange=${(e) => { const v = parseFloat(e.target.value); if (v <= 0 && v >= -20) commit(T.setDriver(topo, d.id, { trimDb: v })); }} /></td>
          <td data-cell=${`${ri},5`}><input class="text-input slim" size="6" list="group-suggestions" value=${d.group} maxlength="64" aria-label=${`${d.name} group`} data-tip="term.driver-group"
            onChange=${(e) => { const g = e.target.value.trim(); if (g) commit(T.setDriver(topo, d.id, { group: g })); }} /></td>
          <td data-cell=${`${ri},6`}><input type="radio" name="timing-ref" checked=${topo.timingRefDriver === d.id} aria-label=${`${d.name} is the timing reference`} data-tip="term.timing-ref-driver"
            onChange=${() => { const t = JSON.parse(JSON.stringify(topo)); t.timingRefDriver = d.id; commit(t); }} /></td>
          <td data-cell=${`${ri},7`}><${StartButton} kind="small" label="1 s" tip="ctl.identify" reason=${why} testid=${`m-identify-${d.out}`} chainOuts=${[d.out]}
            value=${`Pink noise, ${num(lvl, 1)} dBFS RMS, output ${d.out + 1} only, 1 s`}
            run=${() => { const r = services.audio.start('identify', d.out); if (r && r.ok !== false) setAsking({ driverId: d.id, at: Date.now() }); }} /></td>
          ${topo.inputs.map((inp, ci) => {
            const r = routeOf(inp.id, d.id);
            return html`<td class="route-cell" data-cell=${`${ri},${8 + ci}`} key=${inp.id}>${r
              ? html`<input class="text-input slim num route" type="number" step="0.5" value=${r.gainDb} aria-label=${`Route ${inp.name} → ${d.name}, gain dB`} data-tip="ctl.route-cell"
                  onKeyDown=${(e) => { if ((e.key === 'Delete' || e.key === 'Backspace') && e.target.value === '') { e.preventDefault(); toggleRoute(inp.id, d.id); } }}
                  onChange=${(e) => { if (e.target.value === '') toggleRoute(inp.id, d.id); else setGain(inp.id, d.id, parseFloat(e.target.value)); }} />`
              : html`<button type="button" class="route-empty" aria-label=${`Add route ${inp.name} → ${d.name}`} data-tip="ctl.route-cell"
                  onClick=${() => toggleRoute(inp.id, d.id)}>·</button>`}</td>`;
          })}
        </tr>`;
      })}</tbody>
    </table>
    ${edgeOpen ? (() => {
      const d = drivers.find((x) => x.band.low === edgeOpen || x.band.high === edgeOpen || edgeOpen.startsWith(`${x.id}:`));
      return d ? html`<${EdgeEditor} key=${edgeOpen} edgeKey=${edgeOpen} d=${d} topo=${topo} commit=${commit} close=${() => setEdgeOpen(null)} />` : null;
    })() : null}
    ${asking ? (() => { const d = topo.drivers.find((x) => x.id === asking.driverId); return d ? html`<${HeardQuestion} d=${d} topo=${topo} setup=${setup} commit=${commit} done=${() => setAsking(null)} />` : null; })() : null}
    <div class="routing-refs small" role="group" aria-label="Input references">
      ${topo.inputs.map((i) => {
        const ds = topo.routes.filter((r) => r.input === i.id).map((r) => topo.drivers.find((d) => d.id === r.driver)).filter(Boolean);
        const list = issuesFor(issues, 'input', i.id).filter((x) => x.field === 'refDriver' || x.code === 'ref-driver-not-routed');
        return html`<label key=${i.id} data-tip="term.ref-driver" data-issue=${worst(list) || undefined}><span class="dim">${i.name} ref</span>
          <select class="select slim" value=${i.refDriver} aria-label=${`${i.name} reference driver`}
            onChange=${(e) => { const t = JSON.parse(JSON.stringify(topo)); t.inputs.find((x) => x.id === i.id).refDriver = e.target.value; commit(t); }}>
            ${ds.length ? ds.map((d) => html`<option value=${d.id}>${d.name}</option>`) : html`<option value="">—</option>`}
          </select></label>`;
      })}
      <span class="dim edges-list" data-tip="term.crossover-edge" tabindex="0">${topo.edges.map((e) => `${e.kind === 'crossover' ? names[e.id] : (e.kind === 'protect-hp' ? 'HP' : 'LP')} ${fmtHz(e.fcHz)} LR${e.order} ${PHASE_SHORT[e.phase]} · used by ${T.edgeUsers(topo, e.id).length}`).join(' · ')}</span>
    </div>
  </div>`;
}
