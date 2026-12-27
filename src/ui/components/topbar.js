// Top bar (ux-spec §1.1): brand, session menu, step nav with badges, output panel, glossary, STOP.
import { html } from '../html.js';
import { useState, useEffect, useRef } from 'preact/hooks';
import { useStore, services, setUi, setLearning, store } from '../context.js';
import { guideActionPending, runGuideAction } from '../views/compare.js';
import { stepBadges, nextGuide } from '../state/selectors.js';
import { ROUTES } from '../state/store.js';
import { pageTitle, sessionBadge } from '../title.js';   // QE live finding (4)
import { OutputPanel, StopButton, OutputStatus } from './output.js';

const LABELS = { setup: 'Setup', measure: 'Measure', analyze: 'Analyze', design: 'Design', export: 'Export' };

function StepNav() {
  const route = useStore((s) => s.route);
  const badges = useStore(stepBadges);
  const hasSession = useStore((s) => !!s.session);
  if (!hasSession) return null;
  return html`<nav class="stepnav" aria-label="Steps">
    <a class="step dash" href="#/dashboard" aria-current=${route === 'dashboard' ? 'page' : undefined} aria-label="Step 0: Dashboard" data-tip="nav.dashboard" data-testid="nav-dashboard">
      <span class="n">0</span><span class="label">Dashboard</span></a>
    ${ROUTES.map((r, i) => {
      const b = badges[r];
      return html`<a class="step" href=${`#/${r}`} aria-current=${route === r ? 'page' : undefined} aria-label=${`Step ${i + 1}: ${LABELS[r]}${b && b.text ? ` (${b.text})` : ''}`} data-tip=${`nav.${r}`}
        data-tip-value=${b ? `Status: ${b.text}` : 'Status: not started'} data-testid=${`nav-${r}`}>
        <span class="n">${i + 1}</span><span class="label">${LABELS[r]}</span>
        ${b && b.glyph ? html`<span class=${`badge ${b.cls}`} aria-label=${b.text} data-tip="nav.step-badge" data-tip-value=${`${b.glyph}: ${b.text}`}>${b.glyph}</span>` : null}
      </a>`;
    })}
  </nav>`;
}

function SessionMenu() {
  const session = useStore((s) => s.session);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!ref.current || !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  if (!session) return null;
  const act = (fn) => () => { setOpen(false); fn(); };
  return html`<div class="menu-wrap" ref=${ref}>
    <button type="button" class="btn quiet session-btn" aria-haspopup="menu" aria-expanded=${open} data-tip="ctl.session-menu" data-tip-value=${session.name}
      onClick=${() => setOpen(!open)} data-testid="session-menu"><span class="session-name">${session.name}</span><span class="session-caret"> ▾</span></button>
    ${open ? html`<div class="menu" role="menu">
      <button role="menuitem" class="menu-item" data-tip="ctl.rename-session" onClick=${act(() => setUi({ dialog: { kind: 'rename' } }))}>Rename…</button>
      <button role="menuitem" class="menu-item" data-tip="ctl.export-session" onClick=${act(() => services.session.exportFile())}>Export session file…<kbd>Ctrl/Cmd+S</kbd></button>
      <button role="menuitem" class="menu-item" data-tip="ctl.guidance" onClick=${act(() => setLearning(!services.learningOn()))}>Guidance: toggle Pro / Learning</button>
      <button role="menuitem" class="menu-item" data-tip="ctl.close-session" onClick=${act(() => services.session.close())}>Close (all sessions)…</button>
      <div class="menu-sep"></div>
      <button role="menuitem" class="menu-item danger" data-tip="ctl.delete-session" onClick=${act(() => setUi({ dialog: { kind: 'delete', id: session.id } }))}>Delete session…</button>
    </div>` : null}
  </div>`;
}

const FAVICON_IDLE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Ccircle cx='8' cy='8' r='6' fill='none' stroke='%23b39ddb' stroke-width='2.5'/%3E%3C/svg%3E";
const FAVICON_LIVE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Ccircle cx='8' cy='8' r='6' fill='none' stroke='%23b39ddb' stroke-width='2.5'/%3E%3Ccircle cx='12' cy='4' r='4' fill='%23f0a030'/%3E%3C/svg%3E";

function LearningChip() {
  const on = useStore((s) => !!s.ui.learning);
  return html`<button type="button" class=${`btn quiet small learning-chip${on ? ' on' : ''}`} aria-pressed=${on} data-tip="ctl.guidance"
    data-tip-value=${on ? 'Learning: extra explanations are shown.' : 'Pro: no extra explanations.'} onClick=${() => setLearning(!on)}>
    <span class="lc-long">${on ? 'Learning' : 'Pro'}</span><span class="lc-short" aria-hidden="true">${on ? 'L' : 'P'}</span></button>`;   // §15.1: icon-only when the bar is full
}

/** §15.3: below 700 px tall the guide strip collapses into this button (hidden by the yield logic when there's no room). */
export const GUIDE_BUTTON_MAX_VH = 700;
const guideKey = (s) => { const g = s.session && !s.ui.guideDismissed ? nextGuide(s) : null; return g ? JSON.stringify(g) : null; };
function GuideNext() {
  const short = useStore((s) => (s.ui.vh ?? (typeof window !== 'undefined' ? window.innerHeight : 900)) < GUIDE_BUTTON_MAX_VH);
  const g = useStore(guideKey);
  useStore((s) => `${s.route}|${s.analyze?.compare?.positionId ?? ''}`);
  if (!short || !g) return null;
  const guide = JSON.parse(g);
  const text = (guide.full || guide.text).replace(/^Next: /, '');
  const go = guideActionPending(guide.action, store.get());
  return html`<button type="button" class="btn quiet small guide-next" data-testid="guide-next" data-tip="ctl.guide"
    data-tip-value=${`Next: ${text}${guide.why ? ` ${guide.why}` : ''}${go ? ` Click: ${guide.action.label}.` : ' Click: all guides.'}`}
    onClick=${() => { if (go) runGuideAction(guide.action); else setUi({ help: { tab: 'guides', key: null } }); }}>Next ▸</button>`;
}

/** §15.1 yield order (ux-spec v1.162): cumulative class sets, tried in order until the bar fits. */
export const YIELD_LEVELS = Object.freeze([
  [],
  ['guide-hide'],
  ['guide-hide', 'venue-short'],
  ['guide-hide', 'venue-icon'],
  ['guide-hide', 'venue-icon', 'logo-glyph'],
  ['guide-hide', 'venue-icon', 'logo-glyph', 'learn-icon'],
  ['guide-hide', 'venue-icon', 'logo-glyph', 'learn-icon', 'band-compact'],
  ['guide-hide', 'venue-icon', 'logo-glyph', 'learn-icon', 'band-compact', 'band-min'],
  ['guide-hide', 'venue-icon', 'logo-glyph', 'learn-icon', 'band-compact', 'band-min', 'nav-compact'],
].map((l) => Object.freeze(l)));
const YIELD_ALL = [...new Set(YIELD_LEVELS.flat())];

export function TopBar() {
  const live = useStore((s) => !!s.audio.playing);
  const loopback = useStore((s) => !!s.audio.loopback);   // QE loopback: WebAudio adapter, no output device
  const realAudio = useStore((s) => s.audio.adapterKind === 'webaudio' && !s.audio.loopback);
  const agent = useStore((s) => s.ui.agentSession === true);
  useEffect(() => {   // ux-spec §2.4: title + favicon amber dot while playing; QE (4): LIVE / agent session in the title
    document.title = pageTitle({ playing: live, live: realAudio, agent, loopback });
    const fav = document.getElementById('favicon');
    if (fav) fav.href = live ? FAVICON_LIVE : FAVICON_IDLE;
  }, [live, realAudio, agent, loopback]);
  const badge = sessionBadge({ live: realAudio, agent, loopback });
  const busy = useStore((s) => s.measure.phase === 'analysing' || s.design.workerStatus === 'running');
  // BUG-020 / UX L1 (generic): collapse the step names whenever the left group doesn't fit next to the output band at its
  // ACTUAL width (any band kind, any viewport). Measured on the expanded layout: expand again as soon as the full names fit.
  const left = useRef(null);
  // BUG-054 / §15.1 yield order (ux-spec v1.162), MEASURED on the live layout, never by breakpoint. Cumulative steps:
  // the Next ▸ button, the venue name (truncated, then ▾ only), the logo text, the Learning chip's text, the band's extras,
  // the band's level and cap, and LAST the inactive steps' names (the active step always keeps its name).
  // STOP and the band's state word never yield.
  const [yieldLevel, setYieldLevel] = useState(0);
  useEffect(() => {
    const el = left.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    // The nav can clip inside a left group that still "fits" (it shrinks): measure the overflow of the group AND the nav.
    const excess = () => {
      const nav = el.querySelector('.stepnav');
      return Math.max(el.scrollWidth - el.clientWidth, nav ? nav.scrollWidth - nav.clientWidth : 0);
    };
    // Decide from the EXPANDED layout every time (no remembered width: the cause can shrink, e.g. a band text or font change).
    // Each level is tried on the live layout (forced layout, no paint in between); the first that fits wins.
    const check = (setLevel = setYieldLevel) => {
      if (!el.isConnected) return;
      const header = el.parentElement;
      const had = YIELD_ALL.filter((c) => header.classList.contains(c));
      let pick = YIELD_LEVELS.length - 1;
      for (let i = 0; i < YIELD_LEVELS.length; i++) {
        for (const c of YIELD_ALL) header.classList.toggle(c, YIELD_LEVELS[i].includes(c));
        if (excess() <= 1) { pick = i; break; }
      }
      for (const c of YIELD_ALL) header.classList.toggle(c, had.includes(c));
      setLevel(pick);
    };
    // team-lead (ladder-end chain, worker-live ×4 on 0822573: widths() forced a 22–36 ms layout in its timer task): every
    // look runs in a ResizeObserver callback, i.e. after the browser's own layout, so widths() reads without forcing one (the
    // yield search itself, when the widths did change, still forces its layouts there; AD). A structural change re-arms the
    // observer (re-observed elements are reported once after the next layout), so text that grows inside a box that doesn't
    // change size is still looked at. When the deciding widths changed, the full search (its forced layouts) runs in a task
    // of its own, never inside the observer's callback: worker-live ×4 on 6a5fbb7 found it there, in the frame between the
    // engine's last ladder render and the result task (the band gives space back at the ladder's end, so the level really
    // changes). Outside the observer's loop the level is applied directly ("ResizeObserver loop completed with undelivered
    // notifications" can't happen: nothing changes size inside the callback).
    let sig = null, tmo = 0;
    const search = () => { tmo = 0; if (!el.isConnected) return; check(); };
    const look = () => { if (!el.isConnected) return; const w = widths(); if (w === sig) return; sig = w; if (!tmo) tmo = setTimeout(search, 0); };
    const ro = new ResizeObserver(() => look());
    const observeAll = () => {
      ro.observe(el);
      const band = el.parentElement && el.parentElement.querySelector('[data-testid=output-band]');
      if (band) { ro.observe(band); for (const c of band.children) ro.observe(c); }   // the band's parts: their text grows their own box
      for (const c of el.children) ro.observe(c);   // brand, session menu, nav, Next, Learning chip: a text change (even a
      // characterData one, which the MutationObserver ignores) grows the child's box although the group keeps its width
      for (const step of el.querySelectorAll('.stepnav, .stepnav .step')) ro.observe(step);   // label/font growth inside the nav
    };
    observeAll();
    // BUG-095 profile (worker-live, CPU ×4): the band's text changes every second while playing (clock, ramp level); a full
    // yield search (up to 9 forced layouts) per change made 51–80 ms tasks. Only structural (child-list) mutations are
    // observed; they re-arm the ResizeObserver (one look after the next layout), and the search runs only when the widths
    // that decide it changed.
    const widths = () => {
      const header = el.parentElement, band = header && header.querySelector('[data-testid=output-band]'), nav = el.querySelector('.stepnav');
      return `${el.clientWidth}|${el.scrollWidth}|${nav ? nav.scrollWidth : 0}|${band ? `${band.clientWidth}/${band.scrollWidth}` : 0}|${header ? header.clientWidth : 0}`;
    };
    const mo = new MutationObserver(() => {
      // re-arm: everything is observed afresh (removed nodes drop out; AD), one report after the next layout, read clean
      ro.disconnect(); observeAll();
    });   // band content changes (state, label) can change its width
    mo.observe(el.parentElement, { subtree: true, childList: true });   // team-lead: no characterData (the clock/ramp text ticks); width changes reach the ResizeObserver on the band and the steps
    check(); sig = widths();
    return () => { ro.disconnect(); mo.disconnect(); if (tmo) clearTimeout(tmo); };
  }, []);
  const yc = YIELD_LEVELS[yieldLevel] || [];
  return html`<header class=${`topbar${live ? ' live' : ''}${yc.map((c) => ` ${c}`).join('')}`} data-testid="topbar"
    data-nav-compact=${yc.includes('nav-compact') ? 'true' : 'false'} data-yield=${yieldLevel}>
    <div class="topbar-left" ref=${left}>   <!-- BUG-020: everything here gives way first (shrinks to nothing before STOP or the output state) -->
      <a class="brand" href="#/" data-tip="term.local-only"><span class="dot" aria-hidden="true"></span><span class="brand-name">einmessen</span></a>
      <${SessionMenu} />
      <${StepNav} />
      <${GuideNext} />
      <div class="spacer"></div>
      <${LearningChip} />
    </div>
    <${OutputPanel} />
    <div class="topbar-fixed">   <!-- reserved: never shrinks, never covered -->
      ${badge ? html`<span class=${`session-badge${realAudio ? ' live' : ''}`} data-testid="session-badge">${badge}</span>` : null}
      <button type="button" class="btn quiet icon help" aria-label="Glossary and shortcuts" data-tip="ctl.help"
        onClick=${() => setUi({ help: { tab: 'glossary', key: null } })} data-testid="help">?</button>
    </div>
    <${OutputStatus} />
    ${busy ? html`<div class="busy-line" aria-hidden="true"></div>` : null}
  </header>`;
}
