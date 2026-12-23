// Measure → Verify (US-012, ux-spec §10.3.5, architecture §13.5): measure THROUGH the user's playback system with the
// exported filters of one variant loaded. einmessen's outputs feed the playback system's INPUTS (feed map), not drivers.
// Never used for the design. Live verify runs only with the owner present (D-039); agents test on the sim only.
import { html } from '../html.js';
import { useStore, store, services } from '../context.js';
import { Button, Msg, Empty } from './ui.js';
import { StartButton } from './safety.js';
import { verifyInputs, verifiableDesigns, verifyPrecondition } from '../state/verify.js';

const setMeasure = (fn) => store.set((s) => ({ ...s, measure: { ...s.measure, ...fn(s.measure) } }));
function updateSetup(fn) { services.session.update((s) => ({ ...s, setup: { ...s.setup, ...fn(s.setup) } })); }

export function VerifyMain({ ModeSwitch }) {
  const session = useStore((s) => s.session);
  const designs = useStore((s) => s.designs);
  const meas = useStore((s) => s.measure);
  const gov = useStore((s) => s.audio.governor);
  useStore((s) => `${!!s.audio.playing}|${s.audio.governor.armed}|${s.audio.status}`);
  const list = verifiableDesigns(session, designs);
  const designId = meas.verifyDesignId && designs[meas.verifyDesignId] ? meas.verifyDesignId : null;
  const filtersLoaded = !!(designId && meas.verifyFiltersLoaded === designId);
  const inputs = verifyInputs(session.setup);
  const feed = session.setup.verifyFeed || {};
  const together = !!meas.verifyTogether;
  const allowed = gov && gov.allowed ? Object.keys(gov.allowed).map(Number).filter((o) => gov.allowed[o].allowed) : (gov && gov.channels && gov.channels.length ? gov.channels : null);
  const maxOut = useStore((s) => (s.audio.openInfo ? s.audio.openInfo.maxOutChannels : 8));
  const pre = verifyPrecondition({ designId, filtersLoaded, feed, inputs, together, allowed });
  const position = session.positions.find((p) => p.id === meas.activePositionId) || session.positions[0] || null;
  const takes = Object.values(useStore((s) => s.measurements)).filter((m) => m && m.kind === 'verify' && (!position || m.positionId === position.id));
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
            ${Array.from({ length: maxOut }, (_, o) => html`<option value=${String(o)}>out ${o + 1}${allowed && !allowed.includes(o) ? ' · blocked' : ''}</option>`)}
          </select></label>`)}
        <label class="check-row" data-tip="ctl.verify-together"><input type="checkbox" checked=${together} data-testid="verify-together"
          onChange=${(e) => setMeasure(() => ({ verifyTogether: e.target.checked }))} /><span>${inputs.map((i) => i.name).join('+')} together</span></label>
      </div>
      ${together ? html`<${Msg} kind="info" text="At one point L+R shows HF comb filtering that isn't a filter error." />` : null}
      <div class="row">
        <${StartButton} tip="ctl.verify-start" testid="verify-start"
          label=${`Verify ${position ? position.label || position.id : ''} · ${together ? inputs.map((i) => i.name).join('+') : inputs.map((i) => i.name).join(', then ')}`} reason=${pre || 'Verify runs are being finished (US-012): the run path waits for the audio engineer’s safety rule.'}
          value=${`Pink noise into your playback system's inputs, one ${together ? 'run with all inputs' : 'input at a time'}`} run=${() => {}} />
      </div>
    </div>
    <div class="verify-results">
      ${takes.length ? takes.map((m) => html`<div class="kv" key=${m.id}>${m.id}</div>`)
        : html`<div class="dim small">No verify takes at ${position ? position.label || position.id : 'this position'} yet. Verify takes are tagged with their variant and never used in the design.</div>`}
    </div>
  </div>`;
}
