// App root (architecture §5): boot, hash router, layout, global keyboard (Esc = STOP first), overlays.
import { render } from 'preact';
import { useEffect } from 'preact/hooks';   // US-022 staged workspace
import { html } from './html.js';
import { store, useStore, services, setUi, toast, download } from './context.js';
import { parseRoute, ROUTES } from './state/store.js';
import { nextGuide } from './state/selectors.js';
const nextGuideKey = (s) => { const g = nextGuide(s); return g ? JSON.stringify(g) : null; };
import { installTooltips } from './tooltip.js';
import { openDb } from '../store/index.js';
import { createSessionService } from './services/session.js';
import { setHpRule, reprojectSetup } from './services/routing.js';
import { setDriverStyles, driverStyleMap } from './plot/styles.js';
import { createAudioService, resolveAdapter } from './services/audio.js';
import { createTelemetryPoster, createTelemetryService } from './services/telemetry.js';   // D-059
import { APP_VERSION } from './version.js';
import { TopBar, GUIDE_BUTTON_MAX_VH } from './components/topbar.js';
import { StopButton } from './components/output.js';

/** D-051 §15.2: below 800 × 600 a non-blocking, dismissible notice (CSS shows it only there). */
function MinSizeNotice() {
  const dismissed = useStore((s) => !!s.ui.minSizeNoticeDismissed);
  return html`<div class=${`min-size-notice${dismissed ? ' dismissed' : ''}`} role="status" data-testid="min-size-notice">
    <span>einmessen is made for at least 800 × 600; some panels are hidden or narrow.</span>
    <button type="button" class="btn quiet small" aria-label="Dismiss" data-tip="ctl.close-dialog" onClick=${() => setUi({ minSizeNoticeDismissed: true })}>✕</button></div>`;
}
import { StatusBar } from './components/statusbar.js';
import { Overlays, Banner } from './components/overlays.js';
import { ChainPause } from './components/chaincheck.js';   // D-056 (b) sequence pause (§5.6)
import { HelpPanel } from './components/help.js';
import { Dock, dockKey } from './components/dock.js';
import { Landing } from './views/landing.js';
import { Placeholder } from './views/placeholder.js';
import { SetupView } from './views/setup.js';
import { MeasureView } from './views/measure.js';
import { AnalyzeView, analyzeKey } from './views/analyze.js';
import { guideActionPending, runGuideAction } from './views/compare.js';
import { ladderHandleFor } from './services/ladder.js';
import { LadderBlock } from './components/ladder.js';   // US-022 stage header
import { RemeasureButton } from './views/measure.js';
import { nextPosition } from './services/measure.js';
import { setConfirmIdentity, setConfirmImported } from './state/topology.js';
import { DesignView } from './views/design.js';
import { ExportView } from './views/export.js';
import { createDesignService } from './services/design.js';
import { createMeasureService } from './services/measure.js';
import { createLadderService } from './services/ladder.js';
import { createRoomNoiseService } from './services/roomnoise.js';
import { createLiveTfService } from './services/livetf.js';
import { createMonitorService } from './services/monitor.js';   // US-024
import { createVerifyService } from './services/verify.js';
import { createTracesService } from './services/traces.js';
import { engine } from './services/engine.js';
import { Button } from './components/ui.js';

let tips = null;
const VIEWS = { setup: SetupView, measure: MeasureView, analyze: AnalyzeView, design: DesignView, export: ExportView };   // route → function returning { rail, main, inspector }; filled as views are built (U4–U8)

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
    else if (st.ui.help) setUi({ help: null });
    else if (st.ui.panelOpen) setUi({ panelOpen: false });   // US-022: close the drawer
    else if (st.ui.railOpen || st.ui.inspectorOpen) setUi({ railOpen: false, inspectorOpen: false });
    return;
  }
  if (e.key === ' ' && (st.audio.playing || st.audio.countdown)) {
    e.preventDefault();          // never activate a focused button
    services.audio.stopAll('space');
    return;
  }
  if (e.ctrlKey || e.metaKey) {
    if (e.key === 's' && st.session) { e.preventDefault(); services.session.exportFile(); }
    else if ((e.key === 'z' || e.key === 'Z') && st.route === 'design' && st.design.selectedId && !isTyping(e.target)) { e.preventDefault(); services.design.undo(st.design.selectedId, e.shiftKey); }
    else if (e.key === 'e' && st.session) { e.preventDefault(); location.hash = '#/export'; }
    return;
  }
  if (e.altKey || isTyping(e.target) || st.ui.dialog) return;
  if (e.key === '?') { e.preventDefault(); const k = tips && tips.currentKey(); setUi({ help: k ? { tab: 'glossary', key: k } : st.ui.help ? null : { tab: 'glossary', key: null } }); return; }
  if (st.ui.overlay) return;
  if (/^[1-5]$/.test(e.key) && st.session && !e.shiftKey) { location.hash = `#/${ROUTES[Number(e.key) - 1]}`; return; }
  if (e.key === '0' && st.session && !e.shiftKey) { location.hash = '#/dashboard'; return; }   // §10.2: the dock maximised
  const w = window.innerWidth;
  if (dockKey(e)) { e.preventDefault(); return; }
  if (st.route === 'analyze' && !e.ctrlKey && !e.metaKey && analyzeKey(e)) { e.preventDefault(); return; }
  if (e.key === '[') setUi(w < 1024 ? { railOpen: !st.ui.railOpen, inspectorOpen: false } : { railCollapsed: !st.ui.railCollapsed });
  else if (e.key === ']' && stagedLayout(st.route, w, st.ui.stageLayout)) setUi(drawerLayout(w) ? { panelOpen: !st.ui.panelOpen } : { panelCollapsed: !st.ui.panelCollapsed });   // US-022: the panel to its 48 px rail
  else if (e.key === ']') setUi(w < 1280 ? { inspectorOpen: !st.ui.inspectorOpen, railOpen: false } : { inspectorCollapsed: !st.ui.inspectorCollapsed });
}

/** US-022 (ux-spec v1.106 §12.7): Setup and Measure get the live stage (left, flex) + the control panel (right, resizable). */
const STAGE_ROUTES = new Set(['setup', 'measure']);
export function stagedLayout(route, vw, setting) { return STAGE_ROUTES.has(route) && vw >= 800 && setting !== 'off'; }
/** §12.7: below 1024 px the control panel is a right drawer over the stage (closed by default). */
export const drawerLayout = (vw) => vw < 1024;
/** Default panel width per breakpoint (§12.7): 30 / 35 / 38 % of the window, clamped to the breakpoint's range. */
export function panelDefaultW(vw) {
  const [f, lo, hi] = vw >= 1920 ? [0.30, 380, 520] : vw >= 1440 ? [0.35, 360, 480] : vw >= 1280 ? [0.38, 340, 440] : [0, 340, 340];
  return Math.round(Math.min(hi, Math.max(lo, vw * f)));
}
export function panelClampW(vw, w) {
  const [lo, hi] = vw >= 1920 ? [380, 520] : vw >= 1440 ? [360, 480] : vw >= 1280 ? [340, 440] : [340, 340];
  return Math.round(Math.min(hi, Math.max(lo, w)));
}
function Splitter() {
  const vw = useStore((s) => s.ui.vw ?? window.innerWidth);
  const down = (e) => {
    e.preventDefault();
    const move = (ev) => setUi({ panelW: panelClampW(vw, window.innerWidth - ev.clientX) });
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); const w = store.get().ui.panelW; if (services.db && Number.isFinite(w)) services.db.setSetting('panelW', w); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  return html`<div class="stage-splitter" role="separator" aria-orientation="vertical" aria-label="Resize the control panel" tabindex="0" data-tip="ctl.collapse-inspector" data-testid="stage-splitter"
    onPointerDown=${down} onDblClick=${() => { setUi({ panelW: null }); services.db && services.db.setSetting('panelW', null); }}
    onKeyDown=${(e) => { const w = store.get().ui.panelW ?? panelDefaultW(vw); if (e.key === 'ArrowLeft') setUi({ panelW: panelClampW(vw, w + 20) }); else if (e.key === 'ArrowRight') setUi({ panelW: panelClampW(vw, w - 20) }); }}></div>`;
}
function StagedWorkspace({ parts }) {
  const vw = useStore((s) => s.ui.vw ?? window.innerWidth);
  const w = useStore((s) => s.ui.panelW);
  const drawer = drawerLayout(vw);
  const drawerOpen = useStore((s) => !!s.ui.panelOpen);
  const collapsed = useStore((s) => (drawer ? !s.ui.panelOpen : !!s.ui.panelCollapsed));
  const pw = drawer ? 340 : collapsed ? 48 : panelClampW(vw, Number.isFinite(w) ? w : panelDefaultW(vw));
  const route = useStore((s) => s.route);
  // the Measure view picks the next position when it mounts; with the panel collapsed it isn't mounted, so do it here
  useEffect(() => { const st = store.get(); if (route === 'measure' && st.session && !st.measure.activePositionId) store.set((x) => ({ ...x, measure: { ...x.measure, activePositionId: nextPosition(x.session, x.measurements) } })); }, [route, collapsed]);
  // §12.7: the primary action never disappears: with the panel collapsed the stage header carries the current start button
  const primary = !collapsed ? null : route === 'measure' ? html`<${RemeasureButton} />` : route === 'setup' && store.get().session ? html`<${LadderBlock} compact=${true} />` : null;
  const toggle = () => setUi(drawer ? { panelOpen: !drawerOpen } : { panelCollapsed: !collapsed });
  return html`<div class=${`workspace staged${drawer ? ' drawer' : ''}${drawer && drawerOpen ? ' drawer-open' : ''}${collapsed ? ' panel-collapsed' : ''}`} style=${`--panel-w:${pw}px`} data-testid="staged-workspace">
    <section class="stage" aria-label="Live stage" data-testid="live-stage">
      ${collapsed ? html`<div class="stage-header row small" data-testid="stage-header">${primary}
        <button type="button" class="btn quiet small" data-tip="ctl.collapse-inspector" data-testid="stage-show-panel" onClick=${toggle}>Show controls ‹</button></div>` : null}
      <${Dock} stage=${true} /></section>
    ${collapsed || drawer ? null : html`<${Splitter} />`}
    <aside class="control-panel" aria-label="Control panel" data-testid="control-panel">
      <button type="button" class="btn quiet icon small collapse-btn" aria-label=${collapsed ? 'Show the control panel' : 'Collapse the control panel'} data-tip="ctl.collapse-inspector"
        data-testid="panel-collapse" onClick=${toggle}>${collapsed ? '‹' : '›'}</button>
      ${collapsed ? null : html`${parts.rail ? html`<div class="panel-rail">${parts.rail}</div>` : null}<main class="main" id="main">${parts.main}</main>${parts.inspector ? html`<div class="panel-inspector">${parts.inspector}</div>` : null}`}
    </aside>
  </div>`;
}

function Workspace({ route }) {
  const railCollapsed = useStore((s) => s.ui.railCollapsed);
  const inspCollapsed = useStore((s) => s.ui.inspectorCollapsed);
  const View = VIEWS[route] || null;
  const parts = View ? View() : Placeholder({ route });
  const railOpen = useStore((s) => s.ui.railOpen);
  const inspOpen = useStore((s) => s.ui.inspectorOpen);
  const single = !parts.rail && !parts.inspector;
  const staged = useStore((s) => stagedLayout(route, s.ui.vw ?? window.innerWidth, s.ui.stageLayout));
  if (staged) return html`<${StagedWorkspace} parts=${parts} />`;
  const cls = ['workspace', single && 'single', !single && !parts.rail && 'no-rail', !single && !parts.inspector && 'no-inspector', railCollapsed && 'rail-collapsed', inspCollapsed && 'inspector-collapsed', railOpen && 'rail-open', inspOpen && 'inspector-open'].filter(Boolean).join(' ');
  if (single) return html`<div class=${cls}><main class="main" id="main">${parts.main}</main></div>`;
  return html`<div class=${cls}>
    ${parts.rail ? html`<aside class="rail" aria-label="Left panel">
      <button type="button" class="btn quiet icon small collapse-btn" aria-label=${railCollapsed ? 'Show left panel' : 'Hide left panel'}
        data-tip="ctl.collapse-rail" onClick=${() => setUi({ railCollapsed: !railCollapsed })}>${railCollapsed ? '›' : '‹'}</button>
      ${railCollapsed ? null : parts.rail}
    </aside>` : null}
    <main class="main" id="main">
      <div class="drawer-toggles">
        ${parts.rail ? html`<${Button} kind="small rail-toggle" tip="ctl.collapse-rail" aria-expanded=${!!railOpen} onClick=${() => setUi({ railOpen: !railOpen, inspectorOpen: false })}>☰ Panel</${Button}>` : null}
        ${parts.inspector ? html`<${Button} kind="small" tip="ctl.collapse-inspector" aria-expanded=${!!inspOpen} onClick=${() => setUi({ inspectorOpen: !inspOpen, railOpen: false })}>Inspector ☰</${Button}>` : null}
      </div>
      ${parts.main}
    </main>
    ${parts.inspector ? html`<aside class="inspector" aria-label="Inspector">
      <button type="button" class="btn quiet icon small collapse-btn" aria-label=${inspCollapsed ? 'Show inspector' : 'Hide inspector'}
        data-tip="ctl.collapse-inspector" onClick=${() => setUi({ inspectorCollapsed: !inspCollapsed, ...(route === 'measure' ? { measureInspectorTouched: true } : {}) })}>${inspCollapsed ? '‹' : '›'}</button>
      ${inspCollapsed ? null : parts.inspector}
    </aside>` : null}
  </div>`;
}

function Guide() {
  const g = useStore(nextGuideKey);
  const dismissed = useStore((s) => s.ui.guideDismissed);
  const learning = useStore((s) => !!s.ui.learning);
  const pendingKey = useStore((s) => `${s.route}|${s.analyze?.compare?.positionId ?? ''}`);
  const short = useStore((s) => (s.ui.vh ?? window.innerHeight) < GUIDE_BUTTON_MAX_VH);   // §15.3: a `Next ▸` button in the top bar instead
  if (!g || dismissed || short) return null;
  const guide = JSON.parse(g);
  const pending = guideActionPending(guide.action, store.get());   // re-rendered via pendingKey
  const tipValue = guide.full ? `${guide.full}${guide.why ? ` ${guide.why}` : ''}` : learning && guide.why ? guide.why : undefined;   // §10.3.1: a long step's full text, always
  return html`<div class=${`guide${learning ? ' two' : ''}`} data-testid="guide"><span class="label" data-tip="ctl.guide" tabindex="0">Next</span>
    <span class="text" data-testid="guide-text" data-tip=${tipValue ? 'ctl.guide' : undefined} data-tip-value=${tipValue} tabindex=${guide.full ? '0' : undefined}>${guide.text.replace(/^Next: /, '')}${learning ? html`<span class="why dim small">${guide.why}</span>` : null}</span>
    ${pending ? html`<${Button} kind="small" tip="ctl.guide" testid="guide-action" onClick=${() => runGuideAction(guide.action)}>${guide.action.label}</${Button}>` : null}
    <${ScenarioMenu} />
    <${Button} kind="quiet small" tip="ctl.guide-dismiss" aria-label="Hide guide" onClick=${() => setUi({ guideDismissed: true })}>✕</${Button}></div>`;
}

/** ux-spec §10.3.1: "Do this next" per scenario: changes only the guidance texts, never the data. */
const SCENARIOS = [['S1', 'Full setup (S1)'], ['S2', 'Quick re-check (S2)'], ['S3', 'Verify filters (S3)']];
function ScenarioMenu() {
  const sc = useStore((s) => s.ui.guideScenario || 'S1');
  return html`<label class="guide-scenario small" data-tip="ctl.guide"><span class="dim">Do this next:</span>
    <select class="select slim" value=${sc} aria-label="Do this next" data-tip="ctl.guide" data-testid="guide-scenario" onChange=${(e) => setUi({ guideScenario: e.target.value })}>
      ${SCENARIOS.map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></label>`;
}

// D-051 §15.3: size-dependent defaults (dock strip/normal) follow window resizes; one store update per frame at most
if (typeof window !== 'undefined') {
  let raf = 0;
  const publish = () => { raf = 0; const u = store.get().ui; if (u.vw !== window.innerWidth || u.vh !== window.innerHeight) setUi({ vw: window.innerWidth, vh: window.innerHeight }); };
  window.addEventListener('resize', () => { if (!raf) raf = requestAnimationFrame(publish); });
}

function App() {
  const route = useStore((s) => s.route);
  const hasSession = useStore((s) => !!s.session);
  const showGuide = useStore((s) => !!s.session && !s.ui.guideDismissed && (s.ui.vh ?? window.innerHeight) >= GUIDE_BUTTON_MAX_VH);
  const booted = useStore((s) => !!s.ui.booted);
  const dash = hasSession && route === 'dashboard';   // D-041: the dashboard IS the monitor dock, maximised (no second copy)
  const staged = useStore((s) => !!s.session && stagedLayout(s.route, s.ui.vw ?? window.innerWidth, s.ui.stageLayout));   // US-022: the dock lives in the stage
  return html`<div class=${`app${showGuide ? '' : ' no-guide'}${dash ? ' route-dashboard' : ''}`}>
    <${StopButton} />   <!-- D-051: OUTSIDE the top bar (its container query and z-index would trap a fixed child); first tab stop -->
    <${TopBar} />
    <div><${MinSizeNotice} /><${Guide} /><${Banner} /><${ChainPause} /></div>
    ${dash ? null : hasSession && route ? html`<${Workspace} route=${route} />` : booted ? html`<${Landing} />` : html`<div class="boot" aria-busy="true"></div>`}
    ${staged ? null : html`<${Dock} />`}
    <${StatusBar} />
    <${HelpPanel} />
    <${Overlays} />
  </div>`;
}

async function boot() {
  if (new URLSearchParams(location.search).get('dev') === 'plots') {   // developer demo for the U2 screenshot review
    const { PlotsDemo } = await import('./dev/plots-demo.js');
    tips = installTooltips(document);
    render(html`<${PlotsDemo} />`, document.getElementById('root'));
    return;
  }
  services.audio = createAudioService({ store, toast });
  setConfirmIdentity(() => services.audio.outputIdentity());   // IC-2: protection confirmations are judged against the open output
  setConfirmImported(() => store.get().session?.importedUnconfirmed || []);   // BUG-068: "this session comes from a file"
  services.learningOn = () => store.get().ui.learning === true;
  window.addEventListener('keydown', onGlobalKey, true);   // once, at start, never removed (Esc = STOP)
  const q = new URLSearchParams(location.search);
  const simSpeed = Number(q.get('simspeed'));
  // AD ruling (architecture §3.1): ?audio=live → WebAudio, ?audio=sim → simulated room, nothing → audio off;
  // ?audio=loopback (QE, BUG-102) → the WebAudio adapter into an in-browser simulated room (the engine refuses it on :8765)
  const audioParam = q.get('audio');
  if (q.get('agent') === '1') setUi({ agentSession: true });   // QE (4): a label in the title/top bar only, never a mode
  const { adapter, source, error: engineError } = await resolveAdapter(audioParam === 'live' || audioParam === 'loopback' ? 'webaudio' : audioParam === 'sim' ? 'sim' : audioParam === 'mock' ? 'mock' : null,
    { speed: Number.isFinite(simSpeed) && simSpeed > 0 ? simSpeed : 1, room: q.get('room') || undefined, liveStream: 'audio' });   // sim: live stream on the audio clock (the dock and the live TF hear playback, US-007)
  services.audio.init(adapter, source);
  // D-059 (AD §64): telemetry to the page's own test server only (tests/serve.py), off without it; observer only
  try {
    const poster = createTelemetryPoster({ location: window.location, fetch: window.fetch.bind(window),
      page: () => ({ appVersion: APP_VERSION, sessionId: store.get().session?.id ?? null, ...(store.get().audio.loopback ? { audioMode: 'loopback' } : {}) }) });
    services.telemetry = createTelemetryService({ audio: services.audio, poster });
    services.telemetry.attach(null);
  } catch { services.telemetry = null; }
  // never a silent mock: a failed engine load is an error state with the fix
  if (source === 'engine-error') setUi({ banner: { kind: 'error', text: `The measurement engine failed to load (${engineError}). Reload with the cache cleared (Shift+Reload). No sound and no measurement until then.` } });
  let db = null;
  try { db = await openDb(); } catch (e) { setUi({ dbError: `${e.message} Work in this tab is not saved.` }); }
  services.db = db;
  services.design = createDesignService({ store, db, toast, loadClient: () => import('../design/client.js') });
  services.measure = createMeasureService({ store, audio: services.audio, db, toast, getEngine: engine, getLadder: () => services.ladder && services.ladder.current() });
  services.ladder = createLadderService({ store, audio: services.audio, getEngine: engine, planFor: (eng) => services.measure.planFor(eng) });
  services.roomNoise = createRoomNoiseService({ store, audio: services.audio, getEngine: engine, getLive: () => services.live });   // BUG-044: one capture via the live worker
  services.verify = createVerifyService({ store, audio: services.audio, getEngine: engine, design: services.design, db, toast, ladderHooks: (...a) => services.ladder.chainHooks(...a) });
  services.traces = createTracesService({ store, db, toast });   // §14 reference traces (snapshots)
  services.liveTf = createLiveTfService({ store, audio: services.audio, getEngine: engine, getLadder: () => services.ladder && services.ladder.current(),
    getLive: () => services.live && services.live.engineLive });
  services.monitor = createMonitorService({ store, audio: services.audio, design: services.design, getLive: () => services.live && services.live.engineLive });   // US-024: plays nothing
  services.audio.onWatchdog(() => services.ladder.invalidate('watchdog'));
  // level checks use the run handle when it's still valid for this channel (the engine re-checks it)
  services.audio.setLadderSource((kind, out) => ladderHandleFor(services.ladder.current(), out,
    (store.get().session?.setup?.channels || []).find((c) => c.out === out), services.audio.adapter && services.audio.adapter.raw));
  // AD §26 RT-2: never trust a stored projection — recompute setup.channels from the topology on every open/import and
  // again once the engine's stimulus-HP rule is loaded
  const reproject = () => { const s = store.get().session; if (s && s.setup.topology) { const u = reprojectSetup(s.setup); if (u !== s.setup) services.session.update((x) => ({ ...x, setup: reprojectSetup(x.setup) })); } };
  engine().then((e) => { if (e && typeof e.requiredStimulusHpHz === 'function') { setHpRule(e.requiredStimulusHpHz); reproject(); } }).catch(() => {});
  // §9.B: plot traces of topology drivers use their speaker's colour and their way's pattern (keyed by channel role)
  let lastChannels = null;
  store.subscribe((st) => {
    const ch = st.session && st.session.setup.channels;
    if (ch === lastChannels) return;
    lastChannels = ch;
    setDriverStyles(driverStyleMap(ch || []));   // by driver id and by role (architecture §11.2)
  });
  services.session = createSessionService({ store, db, toast, download, onOpened: () => { reproject(); services.audio.onSessionOpened(); } });

  const onHash = () => {
    const route = parseRoute(location.hash);
    // UX RM3: below 1440 px the Measure inspector starts collapsed so the run monitor gets the width (a default on entry,
    // never a resize during a run; the user's own toggle on this route wins)
    const narrowMeasure = route === 'measure' && window.innerWidth < 1440 && !store.get().ui.measureInspectorTouched;
    store.set((s) => ({ ...s, route, ui: { ...s.ui, railOpen: false, inspectorOpen: false, ...(narrowMeasure ? { inspectorCollapsed: true } : {}) } }));
  };
  window.addEventListener('hashchange', onHash);
  onHash();

  tips = installTooltips(document, { isLearning: () => store.get().ui.learning === true, onExplain: (key) => setUi({ help: { tab: 'glossary', key } }) });
  render(html`<${App} />`, document.getElementById('root'));

  if (db) {
    await services.session.refreshList();
    const r = parseRoute(location.hash);
    const lastId = await db.getSetting('lastSessionId');
    const dockSize = await db.getSetting('dockSize', null);
    if (dockSize) setUi({ dockSize });
    const spl = await db.getSetting('spl', null);   // SPL weighting/time: one per-browser setting for every view (ux-spec §12.2)
    if (spl && /^[ACZ]$/.test(spl.weighting) && /^[FS]$/.test(spl.time)) setUi({ spl });
    const spectrumShow = await db.getSetting('spectrumShow', null);   // US-023
    if (['heard', 'sent', 'both'].includes(spectrumShow)) setUi({ spectrumShow });
    const spectrumLook = await db.getSetting('spectrumLook', null);   // ux-spec v1.94 §10.2.1b: per browser, default Colour
    if (spectrumLook === 'plot' || spectrumLook === 'colour') setUi({ spectrumLook });
    const panelW = await db.getSetting('panelW', null);   // US-022: remembered per browser
    if (Number.isFinite(panelW)) setUi({ panelW });
    const dashCaptionsHidden = await db.getSetting('dashCaptionsHidden', null);   // ux-spec §10.2.6b: dismissed Learning captions
    if (dashCaptionsHidden && typeof dashCaptionsHidden === 'object') setUi({ dashCaptionsHidden });
    const guidance = await db.getSetting('guidance', null);   // per browser (ux-spec §3.6): 'pro' | 'learning' | null (not asked yet)
    setUi({ learning: guidance === 'learning', guidanceAsked: guidance !== null });
    if (r && lastId) await services.session.open(lastId).catch(() => {});   // deep link / reload into a step reopens the last session
  }
  setUi({ booted: true });
}

boot();
