// D-064 override UI components (ux-spec §5.7). WIP on lane/override: not mounted anywhere yet.
// Display + the grant dialog shell only; the registry and authenticate() come from the engine later (stub until then).
import { html } from '../html.js';
import { useState, useEffect, useRef } from 'preact/hooks';
import { Button } from './ui.js';
import { overrideView, grantDialog, grantAllDialog, OVERRIDE_TEXT, endToast } from '../override/model.js';

/** Subscribe to the registry; re-render on grant/end. */
export function useOverrides(registry) {
  const [st, setSt] = useState(() => ({ entries: registry ? registry.list() : [], all: registry ? registry.all() : false }));
  useEffect(() => {
    if (!registry) return undefined;
    const upd = () => setSt({ entries: registry.list(), all: registry.all() });
    upd();
    return registry.on(upd);
  }, [registry]);
  return st;
}

/** (1) frame + hatched top strip + title prefix: every view, every breakpoint (mounted once at the app root). */
export function OverrideFrame({ registry }) {
  const v = overrideView(useOverrides(registry));
  useEffect(() => {
    const base = document.title.replace(/^⚠ (ALL OVERRIDDEN|OVERRIDE) · /, '');
    document.title = v.titlePrefix + base;
  }, [v.titlePrefix]);
  if (!v.active) return null;
  return html`<div class=${`override-frame${v.all ? ' all' : ''}`} aria-hidden="true" data-testid="override-frame"></div>
    <div class="override-strip" aria-hidden="true"></div>`;
}

/** (1) banner under the top bar: not dismissable; chips with End (✕), End all. */
export function OverrideBanner({ registry, toast = () => {} }) {
  const v = overrideView(useOverrides(registry));
  if (!v.active) return null;
  const end = (rule) => { registry.end(rule); toast(endToast(rule)); };
  return html`<div class="override-banner" role="alert" data-testid="override-banner">
    <span class="override-banner-text">${v.all ? v.banner : '⚠ Safety override active:'}</span>
    ${v.chips.map((c) => html`<span class="override-chip" key=${c.rule} data-tip="ctl.override" data-tip-value=${c.hover} tabindex="0" data-testid=${`override-chip-${c.rule}`}>${c.label}
      <button type="button" class="btn quiet icon" aria-label=${`End override: ${c.label}`} data-tip="ctl.override-end" onClick=${() => end(c.rule)}>✕</button></span>`)}
    <${Button} kind="small" tip="ctl.override-end" testid="override-end-all" onClick=${() => { registry.endAll(); toast(v.all ? 'Override ended: all safety blocks.' : 'Overrides ended.'); }}>${v.all ? 'End' : 'End all'}</${Button}>
  </div>`;
}

/** (4) the quiet `Override…` button in a refusal/stop message: never default, never auto-focused. */
export function OverrideButton({ flow, rule, vars, onOpen }) {
  const why = flow.disabledReason();
  return html`<${Button} kind="quiet small override-link" tip="ctl.override" disabled=${why || false} testid=${`override-open-${rule}`}
    onClick=${() => { const r = flow.open(rule, vars); if (r.ok && onOpen) onOpen(); }}>${OVERRIDE_TEXT.button}</${Button}>`;
}

/** (2) grant dialog shell: Cancel has default focus; Enter never confirms; the accept button starts authenticate(). */
export function GrantDialog({ flow, onClose }) {
  const st = flow.state();
  const cancelRef = useRef(null);
  const [value, setValue] = useState('');
  const [, force] = useState(0);
  useEffect(() => { if (cancelRef.current) cancelRef.current.focus(); }, [st.open, st.rule]);
  if (!st.open) return null;
  const all = st.rule === '*';
  const d = all ? grantAllDialog(st.vars) : grantDialog(st.rule, st.vars);
  const confirm = async () => { await flow.confirm({ value: Number(String(value).replace('−', '-')) }); force((n) => n + 1); if (!flow.state().open && onClose) onClose(); };
  return html`<div class="dialog-backdrop" data-testid="override-dialog-backdrop">
    <div class="dialog override-dialog" role="dialog" aria-modal="true" aria-labelledby="override-title" data-testid="override-dialog"
      onKeyDown=${(e) => { if (e.key === 'Enter') e.preventDefault(); if (e.key === 'Escape') { flow.cancel(); onClose && onClose(); } }}>
      <h2 id="override-title">${d.title}</h2>
      ${all ? html`<ul class="override-all-list">${d.rules.map((r) => html`<li key=${r.code}><b>${r.name}:</b> ${r.risk}</li>`)}</ul>` : html`
        <p><b>What this rule does:</b> ${d.does}</p>
        <p><b>With the override:</b> ${d.allows}</p>
        ${d.field ? html`<label class="override-field">${d.field.label} <input class="input slim num" inputmode="decimal" data-tip="ctl.override" aria-label="New limit" value=${value} onInput=${(e) => setValue(e.target.value)} data-testid="override-value" /> ${d.field.unit}${d.field.ceiling ? html` <span class="dim">(${d.field.ceiling})</span>` : null}</label>` : null}
        <p class="override-risk"><b>The risk:</b> ${d.risk}</p>`}
      <p class="dim">${d.lasts}</p>
      ${st.error ? html`<div class="msg error" role="alert" data-testid="override-error">${st.error}</div>` : null}
      <div class="row dialog-actions">
        <button type="button" class="btn" ref=${cancelRef} data-tip="ctl.close-dialog" data-testid="override-cancel" onClick=${() => { flow.cancel(); onClose && onClose(); }}>Cancel</button>
        <button type="button" class="btn override-accept" data-tip="ctl.override" disabled=${st.busy} data-testid="override-accept" onClick=${confirm}>${d.accept}</button>
      </div>
      ${!all ? html`<button type="button" class="btn quiet small override-link" data-tip="ctl.override-all" data-testid="override-all-link" onClick=${() => { flow.openAll(st.vars); force((n) => n + 1); }}>${d.allLink}</button>` : null}
    </div></div>`;
}

/** "Override all safety blocks for this session" entry (safety chip menu). */
export function OverrideAllAction({ flow, onOpen }) {
  const why = flow.disabledReason();
  return html`<${Button} kind="quiet small override-link" tip="ctl.override-all" disabled=${why || false} testid="override-all"
    onClick=${() => { const r = flow.openAll(); if (r.ok && onOpen) onOpen(); }}>${OVERRIDE_TEXT.allTitle}…</${Button}>`;
}
