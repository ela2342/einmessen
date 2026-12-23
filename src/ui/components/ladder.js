// Level ladder UI (ux-spec §5.6): the required step in Setup §4 (full) and a status row in Measure (compact).

import { html } from '../html.js';
import { useEffect, useState } from 'preact/hooks';
import { useStore, services, store } from '../context.js';
import { Button } from './ui.js';
import { StartButton } from './safety.js';
import { num, hhmm, clock } from '../format.js';
import { chClass } from '../state/selectors.js';

/** Ladder validity for the current setup (async engine check), re-evaluated when anything it depends on changes. */
export function useLadderStatus() {
  const key = useStore((s) => {
    const u = s.session?.setup;
    return `${s.audio.status}|${s.audio.openInfo?.sampleRate}|${u?.levelLadder?.at}|${u?.levelLadder?.invalidatedBy}|${(u?.channels || []).map((c) => `${c.out}:${c.trimDb || 0}:${c.stimulusHpHz ?? ''}:${c.driverId || ''}:${c.kind}`).join(',')}|${u?.topology ? JSON.stringify(u.topology.outProtection || {}) : ''}|${s.audio.governor.topoTick || 0}|${s.ladder?.phase}|${s.ladder?.tick}|${s.audio.openInfo?.sampleRate}|${s.audio.governor.armed}`;
  });
  const [st, setSt] = useState(null);
  const [tick, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 30000); return () => clearInterval(t); }, []);   // 30-min expiry shows up
  useEffect(() => { let on = true; services.measure.ladderStatus().then((x) => { if (on) setSt(x); }); return () => { on = false; }; }, [key, tick]);
  return st;
}

function LadderChip({ st }) {
  if (!st) return null;
  if (st.state === 'ok') {
    const left = st.at ? Math.max(0, Math.ceil((30 * 60 * 1000 - (Date.now() - Date.parse(st.at))) / 60000)) : null;   // §5.6 v1.21: 30-min expiry
    return html`<span class="status ok" data-tip="term.level-ladder" tabindex="0" data-testid="ladder-status" data-state="ok"
      data-tip-value=${left !== null ? `valid for another ${left} min` : undefined}>✓ Level ladder ok ${hhmm(st.at)} — valid for this setup</span>`;
  }
  if (st.state === 'stale') return html`<span class="status warn" data-tip="term.ladder-stale" tabindex="0" data-testid="ladder-status" data-state="stale">↻ ${st.reason}</span>`;
  const last = store.get().session?.setup?.levelLadder?.at;   // plain summary of the last ladder (reference only, WD-1)
  return html`<span class="status none" data-tip="term.level-ladder" tabindex="0" data-testid="ladder-status" data-state="none"
    data-tip-value=${last ? 'The ladder is valid for one audio session (and 30 min); the stored result is only a reference.' : undefined}>${last ? `— Level ladder needed for this audio session (last ok ${hhmm(last)})` : '— Level ladder not run yet'}</span>`;
}

/** Setup §4: start button, progress grid, result chip, abort text. */
export function LadderBlock() {
  const session = useStore((s) => s.session);
  const lad = useStore((s) => s.ladder || { phase: 'idle' });
  const learning = useStore((s) => !!s.ui.learning);
  useStore((s) => `${s.audio.status}|${s.audio.governor.armed}|${!!s.audio.playing}|${!!s.audio.countdown}`);
  const st = useLadderStatus();
  const [plan, setPlan] = useState(null);
  const chans = session.setup.channels;
  useEffect(() => { services.ladder.plannedInfo().then(setPlan); }, [store.get().audio.status, chans.map((c) => c.out).join(',')]);
  const outs = chans.map((c) => c.out);
  const running = lad.phase === 'running';
  const why = running ? 'The level ladder is running.' : services.audio.blockReason({ outs, kind: 'ladder' }) || (plan ? null : 'The measurement engine is not ready.');
  const steps = plan ? plan.steps : (lad.steps || []);
  const range = steps.length ? `${num(steps[0], 0)} → ${num(steps[steps.length - 1], 0)}` : '—';
  const repeat = lad.phase === 'failed' || (st && st.state !== 'none');
  const label = html`${repeat ? 'Repeat level ladder' : 'Level ladder'} · ${chans.map((c) => c.name).join(' ')} · <span class="num">${range}</span> dBFS · 2 s steps · <span class="num">${plan ? Math.round(plan.totalS) : '—'}</span> s`;
  const cur = lad.current;
  const curName = cur ? (chans.find((c) => c.out === cur.out) || {}).name : null;
  const left = running && lad.startedAt ? Math.max(0, lad.totalS - (Date.now() - lad.startedAt) / 1000) : 0;
  return html`<div class="ladder" data-testid="ladder" data-phase=${lad.phase}>
    <div class="row">
      <${StartButton} kind=${st && st.state === 'ok' ? '' : 'primary'} tip="term.level-ladder" reason=${why} testid="ladder-start" label=${label}
        value=${plan ? `Pink on one driver at a time (${chans.map((c) => `ch ${c.out + 1}`).join(', ')}), ${range} dBFS RMS in 2 s steps; stops if the mic doesn't follow` : undefined}
        run=${() => services.ladder.run()} />
      ${running ? null : html`<${LadderChip} st=${st} />`}
    </div>
    ${running ? html`<div class="ladder-head small num" role="status" data-testid="ladder-progress">Ladder · ${curName || '—'} · step ${cur ? cur.step : 0}/${steps.length} · ${clock(left)} left</div>` : null}
    ${lad.rows && lad.phase !== 'idle' ? html`<div class="ladder-caption dim small">mic level (dBFS) per step</div><div class="ladder-grid" role="table" aria-label="Level ladder steps: mic level (dBFS) per output step">
      <div class="lg-row lg-head" role="row"><span role="columnheader"></span>${(lad.steps || steps).map((l) => html`<span class="lg-cell num dim" role="columnheader">${num(l, 0)}</span>`)}<span role="columnheader"></span></div>
      ${chans.map((c) => {
        const r = lad.rows[c.out] || { steps: [], status: 'pending' };
        const isCur = running && cur && cur.out === c.out;
        return html`<div class="lg-row" role="row" key=${c.out} data-testid=${`ladder-row-${c.out}`} data-status=${r.status}>
          <span role="rowheader"><span class=${`chip ch ${chClass(c.role, c)}`}>${c.name}</span></span>
          ${(lad.steps || steps).map((l, i) => {
            const x = r.steps[i];
            const now = isCur && i === r.steps.length;
            return html`<span role="cell" class=${`lg-cell num${x ? ' done' : ''}${now ? ' now' : ''}`} data-tip="term.expected-level" tabindex="0"
              data-tip-value=${x ? `${num(l, 0)} dBFS out → mic ${num(x.rmsDbfs, 1)} dBFS RMS, peak ${num(x.peakDbfs, 1)}` : undefined}>${x ? num(x.rmsDbfs, 1) : now ? '…' : ''}</span>`;
          })}
          <span role="cell" class="lg-end small">${r.status === 'ok' ? html`<span class="ok">✓ ok</span>` : r.status === 'failed' ? html`<span class="err">✕ ${lad.error?.code || 'stopped'}</span>` : ''}</span>
        </div>`;
      })}
    </div>` : null}
    ${lad.phase === 'failed' && lad.error ? html`<div class="msg error" role="alert" data-tip="term.level-ladder" tabindex="0" data-tip-value=${`${lad.error.code}${lad.error.raw ? `: ${lad.error.raw}` : ''}`} data-testid="ladder-error">
      <span>${lad.error.text}</span></div>` : null}
    ${learning ? html`<div class="learn-caption">The app raises the level step by step and checks that the mic follows. If anything is louder or stranger than expected, it stops.</div>` : null}
  </div>`;
}

/** Measure: compact status row above the start button; the link only navigates. */
export function LadderStatusRow() {
  const st = useLadderStatus();
  if (!st) return null;
  return html`<div class="row ladder-row small" data-testid="ladder-row">
    <${LadderChip} st=${st} />
    ${st.state !== 'ok' ? html`<${Button} kind="quiet small" tip="term.level-ladder" testid="ladder-link" onClick=${() => { location.hash = '#/setup'; }}>Level ladder…</${Button}>` : null}
  </div>`;
}
