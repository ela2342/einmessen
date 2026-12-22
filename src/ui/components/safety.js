// Before-any-sound checklist (ux-spec §5.2) and start buttons (§5.3). Tier A, reviewed by UX/AE/QE.
import { html } from '../html.js';
import { useState, useRef } from 'preact/hooks';
import { useStore, services, setUi } from '../context.js';
import { Dialog } from './overlays.js';
import { Button } from './ui.js';
import { num } from '../format.js';

const ITEMS = [
  { id: 'gain', text: 'The amp chain is set to a safe gain (e.g. DAW/mixer attenuation in place).', required: true },
  { id: 'limiter', text: 'A limiter is in the chain (recommended).', required: false },
  { id: 'people', text: 'Nobody is next to a speaker; hearing protection at hand.', required: true },
];

export function SafetyDialog() {
  const session = useStore((s) => s.session);
  const gov = useStore((s) => s.audio.governor);
  const [ticks, setTicks] = useState({});          // always unticked on open (never pre-ticked)
  const close = () => setUi({ dialog: null });
  if (!session) return null;
  const chans = session.setup.channels;
  const ok = ITEMS.every((i) => !i.required || ticks[i.id]);
  const noChainGain = chans.every((c) => c.chainGainDb === null || c.chainGainDb === undefined);
  const confirm = () => { if (!ok) return; services.audio.arm(); close(); };
  return html`<${Dialog} heading="Before any sound" onClose=${close} testid="safety-dialog" footer=${html`
      <${Button} kind="quiet" tip="ctl.close-dialog" onClick=${close} testid="safety-cancel">Cancel</${Button}>
      <${Button} kind="primary" tip="ctl.safety-confirm" disabled=${ok ? false : 'Tick the first and the third box first.'} onClick=${confirm} testid="safety-confirm">I've checked — enable output</${Button}>`}>
    <div class="checklist">
      ${ITEMS.map((i) => html`<label class="check-row" key=${i.id}>
        <input type="checkbox" checked=${!!ticks[i.id]} data-testid=${`safety-${i.id}`}
          onChange=${(e) => setTicks({ ...ticks, [i.id]: e.target.checked })} onKeyDown=${(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
        <span>${i.text}</span></label>`)}
    </div>
    <div class="kv-block">
      <div><span class="dim">Output:</span> ${session.setup.outputLabel || '—'} → channels ${chans.map((c) => c.out + 1).join(', ')} (${chans.map((c) => c.name).join(', ')})</div>
      <div><span class="dim" data-tip="term.hard-cap" tabindex="0">Hard cap:</span> <span class="num">${num(gov.capDbfs, 0)}</span> dBFS RMS per channel (${gov.policy === 'strict' ? 'strict' : 'owner unlock'}).${' '}
        <span class="dim">Start level:</span> <span class="num">${num(session.setup.levelDbfsRms, 1)}</span> dBFS RMS.</div>
    </div>
    ${noChainGain ? html`<div class="msg warn" style="margin-top: var(--sp-3)"><span class="glyph">!</span><span><span class="term" tabindex="0" data-tip="term.direct-output" data-term="term.direct-output">Direct output</span> to an interface bypasses DAW attenuation.</span></div>` : null}
    <p class="dim small" style="margin-top: var(--sp-3)">Confirming enables the start buttons. It never starts any sound by itself.</p>
  </${Dialog}>`;
}

/** Small link-button next to disarmed start buttons (UX #7). */
export function SafetyLink() {
  const armed = useStore((s) => s.audio.governor.armed);
  const open = useStore((s) => s.audio.status === 'open');
  if (armed || !open) return null;
  return html`<${Button} kind="quiet small" tip="ctl.safety-check" onClick=${() => setUi({ dialog: { kind: 'safety' } })} testid="safety-link">Safety check…</${Button}>`;
}

/**
 * Start button: label states what plays, where, how loud, how long. aria-disabled with the reason; 1 s double-
 * activation guard; never auto-focused. `run()` returns { ok, reason }.
 */
export function StartButton({ label, reason, run, tip, testid, value, kind = 'primary' }) {
  const last = useRef(0);
  const click = () => {
    const t = performance.now();
    if (t - last.current < 1000) return;
    last.current = t;
    run();
  };
  return html`<${Button} kind=${kind} tip=${tip} value=${value} disabled=${reason || false} onClick=${click} testid=${testid}
    data-start="true"><span aria-hidden="true">▶</span> ${label}</${Button}>`;
}
