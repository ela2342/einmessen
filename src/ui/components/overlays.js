// Overlays: glossary + shortcuts (ux-spec §3.2, §6.3), dialogs, toasts, banner.
import { html } from '../html.js';
import { useState, useEffect, useRef } from 'preact/hooks';
import { useStore, setUi, services } from '../context.js';
import { TIPS, GROUPS } from '../tips.js';
import { Button } from './ui.js';
import { SafetyDialog } from './safety.js';

export const SHORTCUTS = [
  ['Esc', 'STOP all output; cancel countdown; close tooltip/menu/dialog'],
  ['Space', 'STOP (only while output is active)'],
  ['1–5', 'Go to step Setup…Export'],
  ['?', 'Shortcuts and glossary'],
  ['[ / ]', 'Collapse left rail / inspector'],
  ['Ctrl/Cmd+S', 'Save session file'],
  ['Ctrl/Cmd+E', 'Go to Export'],
];

/** Modal shell: backdrop starts below the top bar so STOP stays reachable (ux-spec §5.1). */
export function Dialog({ heading, wide, children, footer, onClose, testid }) {
  const ref = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    const first = ref.current && ref.current.querySelector('input, select, textarea, [tabindex="0"], button:not(.dialog-x)');
    if (first) first.focus();
    return () => { if (prev && prev.focus && prev.isConnected) prev.focus(); };
  }, []);
  return html`<div class="backdrop" onPointerDown=${(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div class=${`dialog${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label=${heading} ref=${ref} data-testid=${testid}>
      <header><h2>${heading}</h2><button type="button" class="btn quiet icon dialog-x" aria-label="Close" data-tip="ctl.close-dialog" onClick=${onClose}>✕</button></header>
      <div class="body">${children}</div>
      ${footer ? html`<footer>${footer}</footer>` : null}
    </div></div>`;
}

function Glossary() {
  const [q, setQ] = useState('');
  const [tab, setTab] = useState('glossary');
  const ql = q.trim().toLowerCase();
  const entries = Object.entries(TIPS).filter(([k, t]) => !ql || k.includes(ql) || t.title.toLowerCase().includes(ql) || t.short.toLowerCase().includes(ql));
  const close = () => setUi({ overlay: null });
  return html`<${Dialog} heading="Glossary and shortcuts" wide onClose=${close} testid="glossary">
    <div class="tabs" role="tablist" style="margin-bottom: var(--sp-3)">
      <div class="segmented">
        <button role="tab" aria-pressed=${tab === 'glossary'} aria-selected=${tab === 'glossary'} onClick=${() => setTab('glossary')}>Glossary</button>
        <button role="tab" aria-pressed=${tab === 'keys'} aria-selected=${tab === 'keys'} onClick=${() => setTab('keys')}>Shortcuts</button>
      </div>
    </div>
    ${tab === 'glossary' ? html`
      <input class="text-input glossary-search" type="search" placeholder="Search terms…" value=${q} onInput=${(e) => setQ(e.target.value)}
        data-tip="ctl.glossary-search" aria-label="Search glossary" />
      ${GROUPS.map((g) => {
        const list = entries.filter(([, t]) => t.group === g);
        if (!list.length) return null;
        return html`<section class="glossary-group"><h3>${g}</h3>${list.map(([k, t]) => html`
          <div class="glossary-entry" data-key=${k}><span class="t">${t.title}${t.keys ? html` <kbd class="micro">${t.keys}</kbd>` : null}</span><span>${t.short}</span>
          ${t.why ? html`<span class="w">Why: ${t.why}</span>` : null}</div>`)}</section>`;
      })}
      ${entries.length ? null : html`<p class="dim">No term matches “${q}”.</p>`}` : html`
      <div class="shortcuts">${SHORTCUTS.map(([k, d]) => html`<kbd>${k}</kbd><span>${d}</span>`)}</div>
      <p class="dim small" style="margin-top: var(--sp-3)">No shortcut starts any output. Single-key shortcuts are ignored while typing in a field, except Esc.</p>`}
  </${Dialog}>`;
}

function RenameDialog() {
  const session = useStore((s) => s.session);
  const [name, setName] = useState(session ? session.name : '');
  const close = () => setUi({ dialog: null });
  const ok = () => { const n = name.trim(); if (n) services.session.update((s) => ({ ...s, name: n })); close(); };
  return html`<${Dialog} heading="Rename session" onClose=${close} footer=${html`
      <${Button} kind="quiet" tip="ctl.close-dialog" onClick=${close}>Cancel</${Button}>
      <${Button} kind="primary" tip="ctl.rename-session" disabled=${name.trim() ? false : 'Enter a name first.'} onClick=${ok}>Rename</${Button}>`}>
    <input class="text-input" style="width:100%" value=${name} onInput=${(e) => setName(e.target.value)} data-tip="ctl.session-name"
      aria-label="Session name" onKeyDown=${(e) => { if (e.key === 'Enter') ok(); }} />
  </${Dialog}>`;
}

function DeleteDialog({ id }) {
  const sessions = useStore((s) => s.sessions);
  const current = useStore((s) => s.session);
  const target = (current && current.id === id) ? current : sessions.find((x) => x.id === id);
  const close = () => setUi({ dialog: null });
  return html`<${Dialog} heading="Delete session" onClose=${close} footer=${html`
      <${Button} kind="quiet" tip="ctl.close-dialog" onClick=${close}>Cancel</${Button}>
      <${Button} kind="danger" tip="ctl.delete-session" onClick=${async () => { close(); await services.session.remove(id); }}>Delete</${Button}>`}>
    <p>Delete <b>${target ? target.name : 'this session'}</b> with all its measurements and variants from this browser? This can't be undone.</p>
    <p class="dim small" style="margin-top: var(--sp-2)">Export a session file first if you might need it again.</p>
  </${Dialog}>`;
}

export function Overlays() {
  const overlay = useStore((s) => s.ui.overlay);
  const dialog = useStore((s) => s.ui.dialog);
  const toasts = useStore((s) => s.ui.toasts);
  return html`
    ${overlay === 'glossary' ? html`<${Glossary} />` : null}
    ${dialog && dialog.kind === 'rename' ? html`<${RenameDialog} />` : null}
    ${dialog && dialog.kind === 'delete' ? html`<${DeleteDialog} id=${dialog.id} />` : null}
    ${dialog && dialog.kind === 'safety' ? html`<${SafetyDialog} />` : null}
    <div class="toasts" role="status" aria-live="polite">${toasts.map((t) => html`<div class="toast" key=${t.id}>${t.text}</div>`)}</div>`;
}

export function Banner() {
  const b = useStore((s) => s.ui.banner);
  if (!b) return null;
  return html`<div class=${`banner ${b.kind}`} role="alert" data-testid="banner"><span class="glyph" aria-hidden="true">${b.kind === 'error' ? '✕' : '!'}</span>
    <span class="text">${b.text}</span><${Button} kind="quiet small" tip="ctl.dismiss" onClick=${() => setUi({ banner: null })}>Dismiss</${Button}></div>`;
}
