// Before-any-sound checklist (ux-spec §5.2) and start buttons (§5.3). Tier A, reviewed by UX/AE/QE.
import { html } from '../html.js';
import { ChainCheck } from './chaincheck.js';   // D-056 (b)
import { useState, useRef, useEffect } from 'preact/hooks';
import { guardAccepts } from '../press.js';
import { useStore, services, setUi } from '../context.js';
import { Dialog } from './overlays.js';
import { Button } from './ui.js';
import { num } from '../format.js';
import { fmtHpHz, unconfirmedProtection, protectionStatus, reconfirmText } from '../state/topology.js';
import { startLevelLine } from '../state/selectors.js';
import { PRE_LADDER_MAX_DBFS } from '../services/audio.js';
import { useLadderStatus } from './ladder.js';

const ITEMS = [
  { id: 'gain', text: 'The amplifier chain is at a safe gain (any DAW, mixer or amp attenuation in place).', required: true },
  { id: 'limiter', text: 'A limiter is in the chain (recommended).', required: false },
  { id: 'people', text: 'Nobody is next to a speaker; hearing protection at hand.', required: true },
];

export function SafetyDialog() {
  const session = useStore((s) => s.session);
  const gov = useStore((s) => s.audio.governor);
  const armError = useStore((s) => s.audio.armError);
  const ladderSt = useLadderStatus();
  const [ticks, setTicks] = useState({});          // always unticked on open (never pre-ticked)
  // E-70 / AD §37 ST-1: a SEPARATE control (not part of the checklist), unticked on every open, never persisted (ST-2)
  const [atRig, setAtRig] = useState(false);
  const close = () => setUi({ dialog: null });
  const verify = useStore((s) => (s.measure.mode === 'verify' && s.measure.verifyDesignId ? (s.designs[s.measure.verifyDesignId] || null) : null));
  if (!session) return null;
  const chans = session.setup.channels;
  const topoDrivers = session.setup.topology?.drivers || [];
  const unconfirmed = unconfirmedProtection(session.setup.topology);   // D-058 SAFE-3: these never play until confirmed
  // ux-spec §10.3.5: in Verify mode the chain changes (the playback system runs the filters) → one more required line
  const items = verify ? [...ITEMS, { id: 'filters', text: `Filters loaded: ${verify.label || verify.id} in your playback system.`, required: true }] : ITEMS;
  const ok = items.every((i) => !i.required || ticks[i.id]);
  const start = startLevelLine(session.setup.levelDbfsRms, ladderSt && ladderSt.state === 'ok', PRE_LADDER_MAX_DBFS);
  const noChainGain = chans.every((c) => c.chainGainDb === null || c.chainGainDb === undefined);
  const confirm = () => { if (!ok) return; if (services.audio.arm({ atRig }) !== false) close(); };   // RT-1: the governor may refuse (shown below)
  return html`<${Dialog} heading="Before any sound" onClose=${close} testid="safety-dialog" footer=${html`
      <${Button} kind="quiet" tip="ctl.close-dialog" onClick=${close} testid="safety-cancel">Cancel</${Button}>
      <${Button} kind="primary" tip="ctl.safety-confirm" disabled=${ok ? false : verify ? 'Tick every required box first.' : 'Tick the first and the third box first.'} onClick=${confirm} testid="safety-confirm">I've checked — enable output</${Button}>`}>
    <div class="checklist">
      ${items.map((i) => html`<label class="check-row" key=${i.id} data-tip="ctl.safety-item" data-tip-value=${i.required ? "Required before output can be enabled." : "Recommended."}>
        <input type="checkbox" checked=${!!ticks[i.id]} data-testid=${`safety-${i.id}`}
          onChange=${(e) => { const v = e.target.checked; setTicks((t) => ({ ...t, [i.id]: v })); }} onKeyDown=${(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
        <span>${i.text}</span></label>${i.id === 'gain' ? html`<details class="small how" data-testid="safety-how-check"><summary data-tip="ctl.safety-item">? How do I check this?</summary>Turn every amplifier's gain well down (e.g. about a quarter of the knob's travel), or to the setting you know is safe for this rig; the level ladder finds the rest. Make sure no limiter is bypassed and no fader (DAW, mixer, processor) sits above where it normally is. Then start: einmessen ramps up slowly from −50 dBFS, and STOP (Esc or Space) works at any time.</details>` : null}`)}
    </div>
    <div class="kv-block">
      <div><span class="dim">Output:</span> ${session.setup.outputLabel || '—'} → channels ${chans.map((c) => c.out + 1).join(', ')} (${chans.map((c) => c.name).join(', ')})</div>
      ${session.setup.topology || chans.some((c) => c.stimulusHpHz != null) ? html`<ul class="hp-list" data-testid="safety-hp-list" aria-label="Stimulus per output">
        ${chans.map((c) => html`<li key=${c.out}><span class="num">${c.out + 1}</span> ${c.name}: <span data-tip="term.stimulus-protection" tabindex="0">${c.stimulusHpHz != null
          ? html`test noise high-passed at <span class="num">${fmtHpHz(c.stimulusHpHz)}</span>`
          : 'full-band test noise'}</span>${(() => {
            const d = topoDrivers.find((x) => x.out === c.out);
            if (!d || d.protectionHpHz == null) return null;
            const st = protectionStatus(d);   // IC-2: valid for this output and value
            return st.state === 'confirmed'
              ? html` <span class="dim" data-tip="ctl.protection-hp" tabindex="0">· protection HP <span class="num">${fmtHpHz(d.protectionHpHz)}</span> ✓ confirmed</span>`
              : html` <span class="warn" data-tip="ctl.protection-hp" tabindex="0" data-testid=${`safety-protection-unconfirmed-${c.out}`}>· ! protection HP <span class="num">${fmtHpHz(d.protectionHpHz)}</span> ${st.state === 'reconfirm' ? 'needs re-confirmation' : 'not confirmed'}</span>`;
          })()}</li>`)}
      </ul>` : null}
      ${(() => { const texts = [...new Set(topoDrivers.map((d) => reconfirmText(protectionStatus(d))).filter(Boolean))]; return texts.map((t) => html`<div class="warn small" data-testid="safety-reconfirm">${t}</div>`); })()}
      ${unconfirmed.length ? html`<div class="warn small" data-testid="safety-protection-unconfirmed">! ${unconfirmed.map((d) => d.name).join(', ')}: protection high-pass entered but not confirmed. ${unconfirmed.length > 1 ? 'They' : 'It'} won't play until you confirm it in Setup → Speakers & routing.</div>` : null}
      <div><span class="dim" data-tip="term.hard-cap" data-term="term.hard-cap" tabindex="0">Limit:</span> <span class="num">${num(gov.capDbfs, 0)}</span> dBFS RMS per channel.${' '}
        <span class="dim" data-tip="term.level-ladder" tabindex="0">Start level:</span> <span class="num" data-testid="safety-start-level">${num(start.value, start.note ? 0 : 1)}</span> dBFS RMS${start.note ? ` ${start.note}` : ''}.</div>
    </div>
    <div class="at-rig" data-testid="safety-at-rig-box">
      <label class="check-row" data-tip="ctl.at-rig">
        <input type="checkbox" checked=${atRig} data-testid="safety-at-rig" onChange=${(e) => setAtRig(e.target.checked)} onKeyDown=${(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
        <span>I'm at the rig and can reach STOP</span></label>
      <div class="dim small">${atRig ? 'Starts use the normal short fade after a confirmed level ladder.' : 'Unticked: every start ramps up slowly from −50 dBFS (0.6 dB/s), so there is time to react.'}</div>
    </div>
    ${noChainGain ? html`<div class="msg warn" style="margin-top: var(--sp-3)"><span class="glyph">!</span><span>Output goes straight to this device: any <span class="term" tabindex="0" data-tip="term.chain-gain" data-term="term.chain-gain">attenuation</span> must come after it.</span></div>` : null}
    ${armError ? html`<div class="msg error" role="alert" data-testid="arm-error"><span class="glyph" aria-hidden="true">✕</span><span>${armError}</span></div>` : null}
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
/** chainOuts / chainLevel (D-056 (b), §5.6): the start's outputs or program level; above −35 the chain-check control follows. */
export function StartButton({ label, reason, run, tip, testid, value, kind = 'primary', chainOuts = null, chainLevel = null }) {
  const last = useRef(-Infinity);   // BUG-022: from −∞, not page time 0 (the first click right after load counts)
  const [ignored, setIgnored] = useState(false);
  // live bug 2026-12-24: a start that run() refuses before any output ({ ok:false, refused:true, reason }) shows why next to
  // the button, so a click never "does nothing"; failures after the start keep their own texts (ladder abort, measure error)
  const [refused, setRefused] = useState(null);
  useEffect(() => { setRefused(null); }, [reason]);
  const click = () => {
    const t = performance.now();
    if (!guardAccepts(last.current, t)) {   // visible feedback instead of silently dropping the click
      setIgnored(true); setTimeout(() => setIgnored(false), 1200);
      return;
    }
    last.current = t;
    setRefused(null);
    const r = run();   // synchronously in the click (user activation); a Promise result is shown when it settles
    const show = (x) => { if (x && x.ok === false && x.refused === true && typeof x.reason === 'string' && x.reason) setRefused(x.reason); };
    if (r && typeof r.then === 'function') r.then(show, () => {}); else show(r);
  };
  return html`<span class="start-wrap"><${Button} kind=${kind} tip=${tip} value=${value} disabled=${reason || false} onClick=${click} testid=${testid}
    data-start="true"><span aria-hidden="true">▶</span> <span class="start-label">${label}</span></${Button}>${ignored ? html`<span class="start-ignored small" role="status" data-testid=${testid ? `${testid}-ignored` : undefined}>Already started — wait a moment</span>` : null}${refused ? html`<span class="start-refused small" role="status" data-testid=${testid ? `${testid}-refused` : undefined}>✕ ${refused}</span>` : null}${chainOuts || Number.isFinite(chainLevel) ? html`<${ChainCheck} outs=${chainOuts} level=${chainLevel} testid=${testid ? `${testid}-chain` : 'chain-checked'} />` : null}</span>`;
}
