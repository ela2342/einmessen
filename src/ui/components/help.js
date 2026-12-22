// Help panel (ux-spec §3.5, D-038): right drawer, non-modal, never over the top bar/STOP. Tabs Glossary · Guides · Shortcuts.
// Opened by `?`, the top-bar `?`, a dotted term, or `? Explain` in a tooltip. Links only navigate, never start output.
import { html } from '../html.js';
import { useState, useEffect, useRef } from 'preact/hooks';
import { useStore, setUi } from '../context.js';
import { TIPS, GROUPS } from '../tips.js';
import { SHORTCUTS } from './overlays.js';
import { GUIDES, GROUP_VIEWS, VIEW_NAMES, searchGlossary } from '../help-data.js';

function Entry({ k, t, open }) {
  const ref = useRef(null);
  useEffect(() => { if (open && ref.current) ref.current.scrollIntoView({ block: 'start' }); }, [open]);
  const views = GROUP_VIEWS[t.group] || [];
  return html`<article class=${`help-entry${open ? ' open' : ''}`} ref=${ref} data-key=${k}>
    <h4>${t.title}${t.keys ? html` <kbd class="micro">${t.keys}</kbd>` : null}</h4>
    <p>${t.short}</p>
    ${t.why ? html`<p class="dim small">Why: ${t.why}</p>` : null}
    ${t.learn ? html`<p class="learn small">${t.learn}</p>` : null}
    ${t.related && t.related.length ? html`<p class="small">Related: ${t.related.filter((r) => TIPS[r]).map((r, i) => html`${i ? ', ' : ''}<button type="button" class="link" data-tip=${r} onClick=${() => setUi({ help: { tab: 'glossary', key: r } })}>${TIPS[r].title}</button>`)}</p>` : null}
    ${views.length ? html`<p class="small dim">Where you see it: ${views.map((v, i) => html`${i ? ' · ' : ''}<a href=${`#/${v}`}>${VIEW_NAMES[v]}</a>`)}</p>` : null}
  </article>`;
}

export function HelpPanel() {
  const help = useStore((s) => s.ui.help);
  const [q, setQ] = useState('');
  if (!help) return null;
  const tab = help.tab || 'glossary';
  const setTab = (t) => setUi({ help: { ...help, tab: t } });
  const close = () => setUi({ help: null });
  const list = searchGlossary(help.key && !q ? '' : q);
  return html`<aside class="help-panel" role="complementary" aria-label="Help" data-testid="help-panel">
    <header class="help-head">
      <div class="segmented" role="tablist">${[['glossary', 'Glossary'], ['guides', 'Guides'], ['shortcuts', 'Shortcuts']].map(([k, l]) => html`
        <button type="button" role="tab" aria-pressed=${tab === k} aria-selected=${tab === k} data-tip="ctl.help-tab" data-tip-value=${l} onClick=${() => setTab(k)}>${l}</button>`)}</div>
      <button type="button" class="btn quiet icon" aria-label="Close help" data-tip="ctl.close-dialog" onClick=${close}>✕</button>
    </header>
    <div class="help-body">
      ${tab === 'glossary' ? html`
        <input class="text-input help-search" type="search" placeholder="Search terms (e.g. RTA, SNR, latency)…" value=${q} aria-label="Search glossary"
          onInput=${(e) => { setQ(e.target.value); if (help.key) setUi({ help: { ...help, key: null } }); }} data-tip="ctl.glossary-search" />
        ${GROUPS.map((g) => {
          const items = list.filter(([, t]) => t.group === g);
          if (!items.length) return null;
          return html`<section class="help-group"><h3>${g}</h3>${items.map(([k, t]) => html`<${Entry} key=${k} k=${k} t=${t} open=${help.key === k} />`)}</section>`;
        })}
        ${list.length ? null : html`<p class="dim">No term matches “${q}”.</p>`}`
      : tab === 'guides' ? GUIDES.map((g) => html`<section class="help-group"><h3>${g.id} · ${g.title}</h3><ol class="guide-steps">
          ${g.steps.map(([v, t]) => html`<li><a href=${`#/${v}`}>${VIEW_NAMES[v]}</a>: ${t}</li>`)}</ol></section>`)
      : html`<div class="shortcuts">${SHORTCUTS.map(([k, d]) => html`<kbd>${k}</kbd><span>${d}</span>`)}</div>
          <p class="dim small" style="margin-top: var(--sp-3)">No shortcut starts any output.</p>`}
    </div>
  </aside>`;
}
