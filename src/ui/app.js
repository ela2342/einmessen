// App root (architecture §5): boot, hash router, layout, global keyboard (Esc = STOP first), overlays.
import { render } from 'preact';
import { html } from './html.js';
import { store, useStore, services, setUi, toast, download } from './context.js';
import { parseRoute, ROUTES } from './state/store.js';
import { installTooltips } from './tooltip.js';
import { openDb } from '../store/index.js';
import { createSessionService } from './services/session.js';
import { createAudioService, resolveAdapter } from './services/audio.js';
import { TopBar } from './components/topbar.js';
import { StatusBar } from './components/statusbar.js';
import { Overlays, Banner } from './components/overlays.js';
import { Landing } from './views/landing.js';
import { Placeholder } from './views/placeholder.js';
import { SetupView } from './views/setup.js';
import { Button } from './components/ui.js';

const VIEWS = { setup: SetupView };   // route → function returning { rail, main, inspector }; filled as views are built (U4–U8)

function isTyping(el) {
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

/**
 * Global keyboard (ux-spec §5.1, §6.3). Capture phase on window, so it runs before anything else; it never stops
 * propagation of Esc. Order for Esc: stop output (always) → cancel countdown → close the topmost dialog/overlay.
 */
export function onGlobalKey(e) {
  const st = store.get();
  if (e.key === 'Escape') {
    services.audio.stopAll('esc');
    if (st.ui.dialog) setUi({ dialog: null });
    else if (st.ui.overlay) setUi({ overlay: null });
    return;
  }
  if (e.key === ' ' && (st.audio.playing || st.audio.countdown)) {
    e.preventDefault();          // never activate a focused button
    services.audio.stopAll('space');
    return;
  }
  if (e.ctrlKey || e.metaKey) {
    if (e.key === 's' && st.session) { e.preventDefault(); services.session.exportFile(); }
    else if (e.key === 'e' && st.session) { e.preventDefault(); location.hash = '#/export'; }
    return;
  }
  if (e.altKey || isTyping(e.target) || st.ui.dialog) return;
  if (e.key === '?') { e.preventDefault(); setUi({ overlay: st.ui.overlay === 'glossary' ? null : 'glossary' }); return; }
  if (st.ui.overlay) return;
  if (/^[1-5]$/.test(e.key) && st.session && !e.shiftKey) { location.hash = `#/${ROUTES[Number(e.key) - 1]}`; return; }
  if (e.key === '[') setUi({ railCollapsed: !st.ui.railCollapsed });
  else if (e.key === ']') setUi({ inspectorCollapsed: !st.ui.inspectorCollapsed });
}

function Workspace({ route }) {
  const railCollapsed = useStore((s) => s.ui.railCollapsed);
  const inspCollapsed = useStore((s) => s.ui.inspectorCollapsed);
  const View = VIEWS[route] || null;
  const parts = View ? View() : Placeholder({ route });
  const cls = ['workspace', railCollapsed && 'rail-collapsed', inspCollapsed && 'inspector-collapsed'].filter(Boolean).join(' ');
  return html`<div class=${cls}>
    <aside class="rail" aria-label="Left panel">
      <button type="button" class="btn quiet icon small collapse-btn" aria-label=${railCollapsed ? 'Show left panel' : 'Hide left panel'}
        data-tip="ctl.collapse-rail" onClick=${() => setUi({ railCollapsed: !railCollapsed })}>${railCollapsed ? '›' : '‹'}</button>
      ${railCollapsed ? null : parts.rail}
    </aside>
    <main class="main" id="main">
      <div class="drawer-toggles">
        <${Button} kind="small rail-toggle" tip="ctl.collapse-rail" onClick=${() => setUi({ railCollapsed: !railCollapsed })}>☰ Panel</${Button}>
        <${Button} kind="small" tip="ctl.collapse-inspector" onClick=${() => setUi({ inspectorCollapsed: !inspCollapsed })}>Inspector ☰</${Button}>
      </div>
      ${parts.main}
    </main>
    <aside class="inspector" aria-label="Inspector">
      <button type="button" class="btn quiet icon small collapse-btn" aria-label=${inspCollapsed ? 'Show inspector' : 'Hide inspector'}
        data-tip="ctl.collapse-inspector" onClick=${() => setUi({ inspectorCollapsed: !inspCollapsed })}>${inspCollapsed ? '‹' : '›'}</button>
      ${inspCollapsed ? null : parts.inspector}
    </aside>
  </div>`;
}

function Guide() {
  const g = useStore((s) => s.ui.guide);
  const dismissed = useStore((s) => s.ui.guideDismissed);
  if (!g || dismissed) return null;
  return html`<div class="guide" data-testid="guide"><span class="label" data-tip="ctl.guide" tabindex="0">Next</span>
    <span class="text">${g.text}</span>
    ${g.action ? html`<${Button} kind="small" tip="ctl.guide" onClick=${g.action.run}>${g.action.label}</${Button}>` : null}
    <${Button} kind="quiet small" tip="ctl.guide-dismiss" aria-label="Hide guide" onClick=${() => setUi({ guideDismissed: true })}>✕</${Button}></div>`;
}

function App() {
  const route = useStore((s) => s.route);
  const hasSession = useStore((s) => !!s.session);
  const showGuide = useStore((s) => !!s.ui.guide && !s.ui.guideDismissed && !!s.session);
  return html`<div class=${`app${showGuide ? '' : ' no-guide'}`}>
    <${TopBar} />
    <div><${Guide} /><${Banner} /></div>
    ${hasSession && route ? html`<${Workspace} route=${route} />` : html`<${Landing} />`}
    <${StatusBar} />
    <${Overlays} />
  </div>`;
}

async function boot() {
  if (new URLSearchParams(location.search).get('dev') === 'plots') {   // developer demo for the U2 screenshot review
    const { PlotsDemo } = await import('./dev/plots-demo.js');
    installTooltips(document);
    render(html`<${PlotsDemo} />`, document.getElementById('root'));
    return;
  }
  services.audio = createAudioService({ store, toast });
  window.addEventListener('keydown', onGlobalKey, true);   // once, at start, never removed (Esc = STOP)
  const { adapter, source } = await resolveAdapter(new URLSearchParams(location.search).get('audio') === 'sim' ? 'sim' : 'webaudio');
  services.audio.init(adapter, source);
  let db = null;
  try { db = await openDb(); } catch (e) { setUi({ dbError: `${e.message} Work in this tab is not saved.` }); }
  services.db = db;
  services.session = createSessionService({ store, db, toast, download, onOpened: () => services.audio.onSessionOpened() });

  const onHash = () => {
    const route = parseRoute(location.hash);
    store.set((s) => ({ ...s, route }));
  };
  window.addEventListener('hashchange', onHash);
  onHash();

  installTooltips(document);
  render(html`<${App} />`, document.getElementById('root'));

  if (db) {
    await services.session.refreshList();
    const r = parseRoute(location.hash);
    const lastId = await db.getSetting('lastSessionId');
    if (r && lastId) await services.session.open(lastId);   // deep link / reload into a step reopens the last session
  }
}

boot();
