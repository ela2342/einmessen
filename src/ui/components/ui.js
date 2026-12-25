// Small shared components: buttons with tips and aria-disabled guards, key/value rows, status chips, messages.
import { html } from '../html.js';
import { reportParts } from '../report.js';   // ux-spec v1.149: the issue tracker as a link

/**
 * Button. `disabled` = reason string (or true): rendered aria-disabled (native disabled swallows the tooltip events,
 * architecture §5.4) and clicks are ignored. `tip` = tips.js key, `value` = generated value line.
 */
export function Button({ tip, value, disabled, onClick, kind = '', children, testid, ...rest }) {
  const reason = typeof disabled === 'string' ? disabled : undefined;
  const off = !!disabled;
  const click = (e) => { if (off) { e.preventDefault(); return; } onClick && onClick(e); };
  return html`<button type="button" class=${`btn ${kind}`} data-tip=${tip} data-tip-value=${value} data-tip-reason=${reason}
    aria-disabled=${off ? 'true' : undefined} data-testid=${testid} onClick=${click} ...${rest}>${children}</button>`;
}

export function KV({ k, v, tip, value, cls = '' }) {
  return html`<div class=${`kv ${cls}`}><span class="k" data-tip=${tip} tabindex=${tip ? 0 : undefined}>${k}</span><span class="v" data-tip=${tip} data-tip-value=${value}>${v}</span></div>`;
}

const GLYPH = { ok: '✓', warn: '!', error: '✕', none: '—', stale: '↻', info: 'ⓘ' };
export function Status({ kind = 'none', text, tip }) {
  return html`<span class=${`status ${kind}`} data-tip=${tip} tabindex=${tip ? 0 : undefined}><span aria-hidden="true">${GLYPH[kind]}</span> ${text}</span>`;
}

/** Inline message: glyph + cause + fix + optional action (ux-spec §6.2). */
/** A UI text with the issue tracker as a link (opens in a new tab); other texts pass through. */
export function WithLinks({ text }) {
  if (typeof text !== 'string') return text ?? null;
  const parts = reportParts(text);
  if (parts.length === 1 && typeof parts[0] === 'string') return text;
  return html`${parts.map((p) => (typeof p === 'string' ? p : html`<a href=${p.link} target="_blank" rel="noopener noreferrer" data-tip="ctl.report-issue">${p.text}<span class="sr-only"> (opens in a new tab)</span></a>`))}`;
}

export function Msg({ kind = 'warn', text, fix, action }) {
  return html`<div class=${`msg ${kind}`} role=${kind === 'error' ? 'alert' : 'status'}>
    <span class="glyph" aria-hidden="true">${GLYPH[kind]}</span><span><${WithLinks} text=${text} /></span>${action ? html`<span class="action">${action}</span>` : null}
    ${fix ? html`<span class="fix"><${WithLinks} text=${fix} /></span>` : null}</div>`;
}

/** A technical term in running text: dotted underline, focusable, tooltip. */
export function Term({ tip, children }) {
  return html`<span class="term" tabindex="0" data-tip=${tip} data-term=${tip}>${children}</span>`;
}

export function Empty({ icon = '○', line, action }) {
  return html`<div class="empty"><div class="icon" aria-hidden="true">${icon}</div><div class="line">${line}</div>${action || null}</div>`;
}

/** Learning-mode plot captions, verbatim from ux-spec §3.6. */
export const PLOT_CAPTIONS = {
  mag: 'Peaks: frequencies the room boosts. Dips: cancellations. The dashed line is the target.',
  phase: 'Where sub and mains overlap, their phases should match.',
  gd: 'How late each frequency arrives; flatter is tighter.',
  snr: 'Above 30 dB is solid; faded curve parts are unreliable.',
  ir: 'First peak = direct sound, then reflections and decay.', etc: 'First peak = direct sound, then reflections and decay.',
  rta: 'What the mic hears right now; pink noise reads flat.',
  prediction: 'What the filters will do; compare with the dashed target.',
  // UX §14 P1-7: Analyze shows no target, so its magnitude caption leaves the target sentence out
  magNoTarget: 'Peaks: frequencies the room boosts. Dips: cancellations.',
};

/** Dashboard Learning captions, verbatim from ux-spec §10.2.6b (one per tile/panel, dismissible, remembered). */
export const DASH_CAPTIONS = {
  spl: 'How loud it is at the mic right now. "relative" means it\'s not calibrated to real sound pressure yet.',
  meters: 'The mic\'s level (and the programme input\'s, if set). Keep peaks below −12 dBFS.',
  status: 'What\'s ready and what needs attention. Click a line to go where you can fix it.',
  rta: 'What the mic hears right now; pink noise reads flat.',
  diff: 'Music at the mic compared with the mix: a rough idea of what the room adds. Not a measurement.',
  response: 'The measured average, what the filters will do, and the target. Close to the dashed line is good.',
  positions: 'Where you\'ve measured. Green dots: clean measurements. Click a row to highlight it.',
};
