// Landing (ux-spec §1.2): new session, continue, recent sessions, import.
import { html } from '../html.js';
import { useState, useRef } from 'preact/hooks';
import { useStore, services, setUi, setLearning } from '../context.js';
import { Button, Term } from '../components/ui.js';
import { defaultSessionName, sessionSummary } from '../services/session.js';

const date = (iso) => { const d = new Date(iso); if (isNaN(d)) return ''; const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };   // local time

export function Landing() {
  const sessions = useStore((s) => s.sessions);
  const dbError = useStore((s) => s.ui.dbError);
  const asked = useStore((s) => s.ui.guidanceAsked !== false);
  const [name, setName] = useState(defaultSessionName());
  const file = useRef(null);
  const [last, ...recent] = sessions;
  const create = () => services.session.create(name);
  return html`<div class="landing" data-testid="landing"><div class="landing-card">
    <div><h1>einmessen</h1><p class="tagline">Measure a PA in a room and compute cut-only correction filters for it.</p></div>
    ${!asked ? html`<section class="card learn-ask" data-testid="guidance-ask"><p>New to measuring PA systems?</p><div class="row">
      <${Button} kind="primary small" tip="ctl.guidance" onClick=${() => setLearning(true)}>Turn on learning mode</${Button}>
      <${Button} kind="small" tip="ctl.guidance" onClick=${() => setLearning(false)}>I know this</${Button}></div>
      <p class="dim small">You can change this any time (session menu or the chip in the top bar).</p></section>` : null}
    ${dbError ? html`<div class="msg error" role="alert"><span class="glyph">✕</span><span>${dbError}</span></div>` : null}
    <section class="card">
      <h2 class="card-title" style="margin-bottom: var(--sp-2)">New venue session</h2>
      <div class="row">
        <input class="text-input" value=${name} onInput=${(e) => setName(e.target.value)} aria-label="Session name" data-tip="ctl.session-name"
          onKeyDown=${(e) => { if (e.key === 'Enter') create(); }} data-testid="new-session-name" />
        <${Button} kind="primary" tip="ctl.new-session" onClick=${create} testid="create-session">Create</${Button}>
      </div>
    </section>
    ${last ? html`<section class="card">
      <h2 class="card-title" style="margin-bottom: var(--sp-2)">Continue</h2>
      <button type="button" class="session-row" data-tip="ctl.continue" onClick=${() => services.session.open(last.id)} data-testid="continue-session">
        <span class="name">${last.name}</span><span class="meta">${sessionSummary(last)}</span><span class="date">${date(last.updatedAt)}</span>
      </button>
    </section>` : null}
    <section class="card">
      <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom: var(--sp-2)">
        <h2 class="card-title">Recent sessions</h2>
        <${Button} kind="small" tip="ctl.import-session" onClick=${() => file.current.click()} testid="import-session">Import session file…</${Button}>
        <input type="file" accept=".zip,.einmessen.zip,application/zip" hidden ref=${file}
          onChange=${(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) services.session.importFile(f).catch((err) => setUi({ banner: { kind: 'error', text: err.message } })); }} />
      </div>
      <div class="session-list">
        ${recent.length ? recent.map((s) => html`<button type="button" class="session-row" key=${s.id} data-tip="ctl.open-session" onClick=${() => services.session.open(s.id)}>
          <span class="name">${s.name}</span><span class="meta">${sessionSummary(s)}</span><span class="date">${date(s.updatedAt)}</span></button>`)
          : html`<p class="dim small">${last ? 'No other sessions.' : 'No sessions yet.'}</p>`}
      </div>
    </section>
    <p class="footer"><${Term} tip="term.local-only">Runs entirely in your browser. Nothing is uploaded.</${Term}></p>
  </div></div>`;
}
