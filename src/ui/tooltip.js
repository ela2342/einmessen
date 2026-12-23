// Tooltip system (architecture §5.4, ux-spec §3.1): one delegated listener, one tooltip element.
// Triggers carry data-tip="<key>" (tips.js) and optionally data-tip-value="<generated value line>" and
// data-tip-reason="<why disabled>". No native title attributes anywhere.
// Esc closes the tip but is never stopped from propagating (the global handler stops output first).

import { tipFor, explainKey } from './tips-gen.js';   // TIPS plus §3.8 generated tips (gen:<family>|<label>)

const HOVER_DELAY = 350, WARM_WINDOW = 500, GRACE = 100, LONG_PRESS = 400, OFFSET = 8;

/** Focusable generic elements with a tip and no own name (controls get theirs from content/labels). */
const AUTO_BASE = '[data-tip][tabindex]:not(button):not(input):not(select):not(textarea):not(a):not([aria-hidden="true"])';
export const AUTO_LABEL_SELECTOR = `${AUTO_BASE}:not([role]):not([aria-label]), [data-auto-label]`;

/** Accessible name for a tip trigger: visible text plus the tip title (pure; exported for tests). */
export function autoLabel(text, key) {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  const title = tipFor(key)?.title || '';
  if (!t) return title;
  if (!title || t.toLowerCase() === title.toLowerCase()) return t;
  return `${t} — ${title}`;
}

function applyAutoLabel(n) {
  // Preact reuses DOM nodes: a node we labelled may since have become something else → take our attributes back
  const label = n.matches(AUTO_BASE) ? autoLabel(n.textContent, n.dataset.tip) : '';
  if (!label) {
    if (n.hasAttribute('data-auto-label')) { n.removeAttribute('data-auto-label'); n.removeAttribute('aria-label'); n.removeAttribute('role'); }
    return;
  }
  n.dataset.autoLabel = '';
  if (n.getAttribute('aria-label') !== label) n.setAttribute('aria-label', label);
  if (!n.hasAttribute('role')) n.setAttribute('role', 'note');
}

/**
 * Pure placement: above by default, flip below if no room, clamp horizontally. `avoid` (D-051 §15.1: the STOP rect) is a
 * forbidden area: a tip that would overlap it moves below it, else to its right. Returns {left, top, side}.
 */
export function placeTip(anchor, tip, viewport, avoid = null) {
  let side = 'top';
  let top = anchor.top - tip.height - OFFSET;
  if (top < 4) { side = 'bottom'; top = anchor.bottom + OFFSET; }
  if (side === 'bottom' && top + tip.height > viewport.height - 4) { side = 'top'; top = Math.max(4, anchor.top - tip.height - OFFSET); }
  let left = anchor.left + anchor.width / 2 - tip.width / 2;
  left = Math.max(4, Math.min(left, viewport.width - tip.width - 4));
  if (avoid) {
    const hits = (l, t) => l < avoid.right && l + tip.width > avoid.left && t < avoid.bottom && t + tip.height > avoid.top;
    if (hits(left, top)) {
      const below = avoid.bottom + OFFSET;
      if (below + tip.height <= viewport.height - 4 && !hits(left, below)) { top = below; side = 'bottom'; }
      else left = Math.min(Math.max(left, avoid.right + OFFSET), viewport.width - tip.width - 4);
    }
  }
  return { left: Math.round(left), top: Math.round(top), side };
}

function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }

/** HTML for one tip (title [keys], short, why, value, disabled reason). Exported for tests. */
/**
 * ux-spec §3.2/§3.4 (D-054 batch 1): Learning mode shows only the first `n` sentences of a learn text inline; the help panel
 * shows it all. A sentence ends at . ! ? followed by space and an upper-case letter, digit or opening mark; abbreviations
 * (e.g., i.e., approx., vs., etc.) and decimals never end one. Returns { text, more } (more = something was cut).
 */
const NO_END = /(?:^|[\s(])(?:e\.g|i\.e|approx|vs|etc|ca|cf|incl|re|no|min|max|Fig|Dr|St)\.$/i;
export function firstSentences(text, n = 2) {
  const s = String(text ?? '');
  let count = 0;
  const re = /[.!?](?:["”’)\]]*)(?=\s+["“‘(]?(?:[A-Z0-9−\-+±≈★◎Σ⇄⛨Δγτ]|einmessen\b))/g;   // the product name is lower-case
  let m;
  while ((m = re.exec(s))) {
    const end = m.index + m[0].length;
    if (m[0][0] === '.' && NO_END.test(s.slice(Math.max(0, m.index - 8), m.index + 1))) continue;
    if (++count === n) { const rest = s.slice(end).trim(); return { text: s.slice(0, end), more: rest.length > 0 }; }
  }
  return { text: s, more: false };
}

export function renderTip(key, { value, reason, learning = false } = {}) {
  const t = tipFor(key);
  if (!t) return `<div class="tip-title">${esc(key)}</div><div class="tip-short">Missing tooltip text (bug).</div>`;
  let h = `<div class="tip-head"><span class="tip-title">${esc(t.title)}</span>${t.keys ? `<kbd>${esc(t.keys)}</kbd>` : ''}</div>`;
  if (reason) h += `<div class="tip-reason">${esc(reason)}</div>`;
  h += `<div class="tip-short">${esc(t.short)}</div>`;
  if (t.why) h += `<div class="tip-why">Why: ${esc(t.why)}</div>`;
  if (value) h += `<div class="tip-value">${esc(value)}</div>`;
  if (t.learn && learning) { const f = firstSentences(t.learn, 2); h += `<div class="tip-learn">${esc(f.text)}${f.more ? ' …' : ''}</div>`; }
  if (t.learn) h += `<div class="tip-more">? Explain</div>`;
  return h;
}

export function installTooltips(doc = document, { isLearning = () => false, onExplain = () => {} } = {}) {
  const el = doc.createElement('div');
  el.className = 'tooltip'; el.id = 'tooltip'; el.setAttribute('role', 'tooltip'); el.hidden = true;
  doc.body.appendChild(el);
  let lastHtml = '';
  let current = null, showTimer = 0, hideTimer = 0, pressTimer = 0, lastHiddenAt = 0;

  const trigger = (node) => (node && node.closest ? node.closest('[data-tip]') : null);

  function show(t) {
    clearTimeout(showTimer); clearTimeout(hideTimer);
    if (current && current !== t) current.removeAttribute('aria-describedby');
    current = t;
    lastHtml = renderTip(t.dataset.tip, { value: t.dataset.tipValue, reason: t.dataset.tipReason, learning: isLearning() });
    el.innerHTML = lastHtml;
    el.hidden = false;
    t.setAttribute('aria-describedby', 'tooltip');
    position();
  }
  function position() {
    if (!current) return;
    const a = current.getBoundingClientRect();
    el.style.left = '0px'; el.style.top = '0px';
    const r = el.getBoundingClientRect();
    const stop = doc.querySelector('[data-testid=stop]');   // D-051: never over STOP
    const p = placeTip(a, r, { width: doc.documentElement.clientWidth, height: doc.documentElement.clientHeight }, stop ? stop.getBoundingClientRect() : null);
    el.style.left = `${p.left}px`; el.style.top = `${p.top}px`; el.dataset.side = p.side;
  }
  function hide() {
    clearTimeout(showTimer); clearTimeout(hideTimer);
    if (!current) return;
    current.removeAttribute('aria-describedby');
    current = null; el.hidden = true; lastHiddenAt = performance.now();
  }
  function scheduleShow(t) {
    clearTimeout(showTimer); clearTimeout(hideTimer);
    const warm = current || performance.now() - lastHiddenAt < WARM_WINDOW;
    if (warm) show(t); else showTimer = setTimeout(() => show(t), HOVER_DELAY);
  }

  doc.addEventListener('mouseover', (e) => {
    let t = trigger(e.target);
    if (t && 'tipFocusOnly' in t.dataset) t = null;   // plots: tooltip on keyboard focus only (ux-spec §3.1: plots use the readout)
    if (!t) return;
    if (t === current) { clearTimeout(hideTimer); return; }
    scheduleShow(t);
  });
  doc.addEventListener('mouseout', (e) => {
    const t = trigger(e.target);
    if (!t) return;
    if (e.relatedTarget && t.contains(e.relatedTarget)) return;
    clearTimeout(showTimer);
    if (t === current) hideTimer = setTimeout(hide, GRACE);
  });
  doc.addEventListener('focusin', (e) => {
    const t = trigger(e.target);
    if (t && t.matches(':focus-visible')) show(t);
  });
  doc.addEventListener('focusout', (e) => { if (trigger(e.target) === current) hide(); });
  doc.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') { hide(); return; }
    const t = trigger(e.target);
    clearTimeout(pressTimer);
    if (!t) { hide(); return; }
    if (t.classList.contains('term')) { show(t); return; }      // dotted terms: tap
    pressTimer = setTimeout(() => show(t), LONG_PRESS);         // controls: long-press
  }, true);
  doc.addEventListener('pointerup', () => clearTimeout(pressTimer), true);
  doc.addEventListener('scroll', () => hide(), true);
  // Esc: close, never stopPropagation (the app's capture-phase handler has already stopped output)
  doc.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });

  // keep the tip in sync with re-rendered triggers (value lines that change while shown)
  const mo = new MutationObserver(() => {
    if (!current) return;
    if (!current.isConnected) { hide(); return; }
    const html = renderTip(current.dataset.tip, { value: current.dataset.tipValue, reason: current.dataset.tipReason, learning: isLearning() });
    if (html !== lastHtml) { lastHtml = html; el.innerHTML = html; position(); }   // compare first: no observer loop
  });
  mo.observe(doc.body, { subtree: true, attributes: true, attributeFilter: ['data-tip', 'data-tip-value', 'data-tip-reason'], childList: true });

  // a11y (QE pass 4): focusable non-control tip triggers (value chips, swatches, labels) get an accessible name
  let labelQueued = false;
  const labelAll = () => { labelQueued = false; for (const n of doc.querySelectorAll(AUTO_LABEL_SELECTOR)) applyAutoLabel(n); };
  const queueLabels = () => { if (!labelQueued) { labelQueued = true; (doc.defaultView?.requestAnimationFrame || setTimeout)(labelAll); } };
  new MutationObserver(queueLabels).observe(doc.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-tip', 'data-tip-value', 'tabindex', 'aria-hidden', 'class'] });
  queueLabels();

  // a click on a dotted term opens the help panel at that entry (ux-spec §3.1)
  doc.addEventListener('click', (e) => { const t = e.target.closest && e.target.closest('.term[data-tip]'); if (t) onExplain(explainKey(t.dataset.tip)); });
  return { hide, isOpen: () => !!current, currentKey: () => (current ? explainKey(current.dataset.tip) : null), element: el };
}
