// Measure → Verify (US-012, ux-spec §10.3.5, architecture §13.5): measure THROUGH the user's playback system with the
// exported filters of one variant loaded. einmessen's outputs feed the playback system's INPUTS (feed map), not drivers.
// Never used for the design. Live verify runs only with the owner present (D-039); agents test on the sim only.
import { html } from '../html.js';
import { useStore, store, services } from '../context.js';
import { Button, Msg, Empty } from './ui.js';
import { StartButton } from './safety.js';
import { verifyInputs, verifiableDesigns, verifyPrecondition, verifyInputName } from '../state/verify.js';
import { VERIFY_TEXT } from '../services/verify.js';
import { num } from '../format.js';
import { outLabel } from '../state/topology.js';

const PHASE_TEXT = { predicting: 'Computing the prediction…', ladder: 'Verify ladder (checks the filters are loaded)', playing: 'Measuring through your playback system', comparing: 'Comparing with the prediction…', 'chain-pause': 'Paused before measuring input {input}: nothing plays. Check the chain, then continue.' };

/** One verify take: per input the deviation vs predicted (1/3 oct, level-aligned), pass, timing; ↻ after a design change. */
function VerifyTake({ t, designs, session }) {
  const d = designs[t.designId];
  const older = d && t.designFingerprint && d.inputsFingerprint && d.inputsFingerprint !== t.designFingerprint;
  const c = t.comparison;
  const inName = (id) => verifyInputName(session.setup, id);   // BUG-045: same source as the feed map (legacy sessions too)
  return html`<div class="verify-take card" data-testid=${`verify-take-${t.id}`}>
    <div class="row small"><b>${d ? d.label || d.id : t.designId}</b><span class="dim">${t.at.slice(11, 16)}</span>
      ${older ? html`<span class="status stale" data-tip="term.verify" tabindex="0">↻ verified against an older design</span>` : null}</div>
    ${c && Object.keys(c.inputs || {}).length ? Object.entries(c.inputs || {}).map(([id, r]) => html`<div class="row small" key=${id} data-tip="term.verify" tabindex="0"
        data-tip-value=${`1/3 oct, level-aligned at 500 Hz–2 kHz (offset ${num(r.levelOffsetDb, 1)} dB), ${r.bandHz ? `${Math.round(r.bandHz[0])} Hz–${Math.round(r.bandHz[1] / 100) / 10} kHz` : ''}`}>
        <span class="num">${inName(id)}</span>
        <span class=${`status ${r.pass ? 'ok' : 'warn'}`}>Verified vs ${c.source === 'average' ? 'target' : 'predicted'} ±${num(r.maxAbsDeviationDb, 1)} dB ${r.pass ? '✓' : `(guide ±${num(r.toleranceDb, 1)})`}</span>
        ${(r.timing || []).map((tm) => html`<span class=${`dim${tm.informational ? ' info' : ''}`}>timing ${num(tm.deltaGdMs, 2)} ms (±${num(tm.toleranceMs, 2)}) · polarity ${tm.polarityOk ? '✓' : '✕'}${tm.informational ? ' · info — mic not at a measured position' : ''}</span>`)}
      </div>`)
      : html`<div class="small warn-text">${t.cmpError ? `Comparison failed: ${t.cmpError}` : 'Comparison pending.'}</div>`}
    ${c && c.source === 'average' ? html`<div class="dim small">No design take at this position: verified vs target only.</div>` : null}
  </div>`;
}

const setMeasure = (fn) => store.set((s) => ({ ...s, measure: { ...s.measure, ...fn(s.measure) } }));
function updateSetup(fn) { services.session.update((s) => ({ ...s, setup: { ...s.setup, ...fn(s.setup) } })); }

export function VerifyMain({ ModeSwitch }) {
  const session = useStore((s) => s.session);
  const designs = useStore((s) => s.designs);
  const meas = useStore((s) => s.measure);
  const gov = useStore((s) => s.audio.governor);
  const checked = useStore((s) => s.audio.checked);   // BUG-047 LD-4: the level shown is the governor-checked one
  useStore((s) => `${!!s.audio.playing}|${s.audio.governor.armed}|${s.audio.status}`);
  const list = verifiableDesigns(session, designs);
  const designId = meas.verifyDesignId && designs[meas.verifyDesignId] ? meas.verifyDesignId : null;
  const filtersLoaded = !!(designId && meas.verifyFiltersLoaded === designId);
  const inputs = verifyInputs(session.setup);
  const feed = session.setup.verifyFeed || {};
  const together = !!meas.verifyTogether;
  const allowed = gov && gov.allowed ? Object.keys(gov.allowed).map(Number).filter((o) => gov.allowed[o].allowed) : (gov && gov.channels && gov.channels.length ? gov.channels : null);
  const maxOut = useStore((s) => (s.audio.openInfo ? s.audio.openInfo.maxOutChannels : 8));
  const position = session.positions.find((p) => p.id === meas.activePositionId) || session.positions[0] || null;
  const pre = verifyPrecondition({ designId, filtersLoaded, feed, inputs, together, allowed });
  const vs = useStore((s) => s.verify) || { phase: 'idle' };
  const adapterKind = useStore((s) => s.audio.adapterKind);
  // D-046: the engine refuses every live Verify ('verify-supervised-only'); say so calmly up front
  const outs = inputs.map((i) => feed[i.id]).filter(Number.isInteger);
  const audioWhy = adapterKind === 'webaudio' ? VERIFY_TEXT['verify-supervised-only'] : (outs.length ? services.audio.blockReason({ outs, kind: 'verify', ignoreChain: true }) : null);
  const startReason = pre || audioWhy || (vs.phase && vs.phase !== 'idle' ? 'Verify is running.' : null) || (!position ? 'Choose a position on the left.' : null);
  const takes = Object.values(useStore((s) => s.session.verifyResults) || {}).filter((t) => t && (!position || t.positionId === position.id)).sort((a, b) => (a.at < b.at ? 1 : -1));
  if (!list.length) {
    return html`<div class="measure verify-mode"><${ModeSwitch} />
      <${Empty} icon="◇" line="Verify needs a designed variant: design one, export its filters and load them into your playback system."
        action=${html`<${Button} kind="primary" tip="nav.design" onClick=${() => { location.hash = '#/design'; }}>Go to Design</${Button}>`} /></div>`;
  }
  const label = (d) => d.label || d.name || d.id;
  return html`<div class="measure verify-mode" data-testid="verify-view"><${ModeSwitch} />
    <div class="verify-setup card">
      <div class="row">
        <label data-tip="term.verify"><span class="dim small">Variant</span>
          <select class="select slim" aria-label="Variant whose filters are loaded" data-testid="verify-variant" value=${designId || ''}
            onChange=${(e) => setMeasure(() => ({ verifyDesignId: e.target.value || null, verifyFiltersLoaded: null }))}>
            <option value="">choose…</option>
            ${list.map((d) => html`<option value=${d.id}>${label(d)}</option>`)}
          </select></label>
        <label class="check-row" data-tip="ctl.verify-filters-loaded">
          <input type="checkbox" checked=${filtersLoaded} disabled=${!designId} data-testid="verify-filters-loaded"
            onChange=${(e) => setMeasure(() => ({ verifyFiltersLoaded: e.target.checked ? designId : null }))} />
          <span>Filters loaded: ${designId ? label(designs[designId]) : '—'} in your playback system</span></label>
      </div>
      <div class="row feed-map" role="group" aria-label="Feed map">
        <span class="dim small" data-tip="ctl.verify-feed" tabindex="0">Feed</span>
        ${inputs.map((i) => html`<label key=${i.id} data-tip="ctl.verify-feed"><span class="num">${i.name}</span> →
          <select class="select slim" aria-label=${`Output that feeds input ${i.name}`} data-testid=${`verify-feed-${i.name}`} value=${Number.isInteger(feed[i.id]) ? String(feed[i.id]) : ''}
            onChange=${(e) => { const v = e.target.value; updateSetup((u) => ({ verifyFeed: { ...(u.verifyFeed || {}), [i.id]: v === '' ? null : Number(v) } })); }}>
            <option value="">choose…</option>
            ${Array.from({ length: maxOut }, (_, o) => html`<option value=${String(o)}>${outLabel(o, session.setup.outputNames)}${allowed && !allowed.includes(o) ? ' · blocked' : ''}</option>`)}
          </select></label>`)}
        <label class="check-row" data-tip="ctl.verify-together"><input type="checkbox" checked=${together} data-testid="verify-together"
          onChange=${(e) => setMeasure(() => ({ verifyTogether: e.target.checked }))} /><span>${inputs.map((i) => i.name).join('+')} together</span></label>
      </div>
      ${together ? html`<${Msg} kind="info" text="At one point L+R shows HF comb filtering that isn't a filter error." />` : null}
      <div class="row">
        <${StartButton} tip="ctl.verify-start" testid="verify-start"
          label=${`Verify ${position ? position.label || position.id : ''} · ${together ? inputs.map((i) => i.name).join('+') : inputs.map((i) => i.name).join(', then ')}`}
          reason=${startReason} value=${`Pink noise into your playback system's inputs, one ${together ? 'run with all inputs' : 'input at a time'}; starts at −50 dBFS with a check that the filters are loaded`}
          run=${() => services.verify.start({ designId, positionId: position.id, inputs, together })} />
        ${vs.phase && vs.phase !== 'idle' ? html`<span class="small" role="status" data-testid="verify-phase">${(PHASE_TEXT[vs.phase] || vs.phase).replace('{input}', vs.step && vs.step.inputs ? vs.step.inputs : '')}${vs.step && vs.step.inputs && vs.phase !== 'chain-pause' ? ` · ${vs.step.inputs}` : ''}${(() => { const ck = checked; const lv = ck && ck.playing ? Math.max(...ck.outs.map((o) => ck.levelDbfsRms[o])) : null; return Number.isFinite(lv) ? ` · ${num(lv, 1)} dBFS` : ''; })()}</span>` : null}
      </div>
      ${vs.error && vs.error.text ? html`<${Msg} kind=${vs.error.code === 'verify-supervised-only' ? 'info' : 'error'} text=${vs.error.text} />` : null}
    </div>
    <div class="verify-results">
      ${takes.length ? takes.map((t) => html`<${VerifyTake} key=${t.id} t=${t} designs=${designs} session=${session} />`)
        : html`<div class="dim small">No verify takes at ${position ? position.label || position.id : 'this position'} yet. Verify takes are tagged with their variant and never used in the design.</div>`}
    </div>
  </div>`;
}
