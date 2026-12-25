// Level ladder UI (ux-spec §5.6): the required step in Setup §4 (full) and a status row in Measure (compact).

import { html } from '../html.js';
import { sourceLine } from '../sourceline.js';   // ux-spec §3.9.1/§3.9.2
import { useEffect, useState } from 'preact/hooks';
import { useStore, services, store } from '../context.js';
import { Button, WithLinks } from './ui.js';
import { StartButton } from './safety.js';
import { useLoudness } from './loudness.js';   // D-063
import { ladderTargetLabel } from '../state/loudness.js';
import { num, hhmm, clock } from '../format.js';
import { chClass } from '../state/selectors.js';
import { ladderStopShort, ladderVerdictText, referenceResetText, ladderWarningText, ladderDriverNotes, DRIVER_NOTE_CODES, ladderLimitedText, ladderStopText, ladderOuts, LADDER_NONE_CHOSEN, LADDER_FOR_TIP, ladderReplacesText } from '../services/ladder.js';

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
    return html`<span class="status ok" data-tip="term.ladder-stale" tabindex="0" data-testid="ladder-status" data-state="ok"
      data-tip-value=${sourceLine('ladderExpiry', { value: left !== null ? `valid for another ${left} min` : null })}>✓ Level ladder ok ${hhmm(st.at)} — valid for this setup</span>`;
  }
  if (st.state === 'stale') return html`<span class="status warn" data-tip="term.ladder-stale" tabindex="0" data-testid="ladder-status" data-state="stale">↻ ${st.reason}</span>`;
  const last = store.get().session?.setup?.levelLadder?.at;   // plain summary of the last ladder (reference only, WD-1)
  return html`<span class="status none" data-tip="term.level-ladder" tabindex="0" data-testid="ladder-status" data-state="none"
    data-tip-value=${last ? 'The ladder is valid for one audio session; the stored result is only a reference.' : undefined}>${last ? `— Level ladder needed for this audio session (last ok ${hhmm(last)})` : '— Level ladder not run yet'}</span>`;
}

/** Setup §4: start button, progress grid, result chip, abort text. */
export function LadderBlock({ compact = false } = {}) {
  const session = useStore((s) => s.session);
  const lad = useStore((s) => s.ladder || { phase: 'idle' });
  const learning = useStore((s) => !!s.ui.learning);
  useStore((s) => `${s.audio.status}|${s.audio.governor.armed}|${!!s.audio.playing}|${!!s.audio.countdown}`);
  const st = useLadderStatus();
  const [plan, setPlan] = useState(null);
  const allChans = session.setup.channels;
  const chosen = ladderOuts(session.setup);
  const chans = allChans.filter((c) => chosen.includes(c.out));   // BUG-088: only the chosen speakers
  // QE live finding (2): the label's top ("up to …") follows the planned level, trims and cap, not only the outputs
  const planKey = `${store.get().audio.status}|${session.setup.levelDbfsRms}|${chans.map((c) => `${c.out}:${c.trimDb || 0}`).join(',')}|${store.get().audio.governor.capDbfs}`;
  useEffect(() => { let on = true; services.ladder.plannedInfo().then((x) => { if (on) setPlan(x); }); return () => { on = false; }; }, [planKey]);
  const outs = chans.map((c) => c.out);
  const running = lad.phase === 'running';
  const why = running ? 'The level ladder is running.' : !outs.length ? LADDER_NONE_CHOSEN : services.audio.blockReason({ outs, kind: 'ladder' }) || (plan ? null : 'The measurement engine is not ready.');
  const steps = plan ? plan.steps : (lad.steps || []);
  const range = steps.length ? `${num(steps[0], 0)} → up to ${num(steps[steps.length - 1], 0)}` : '—';   // ux-spec v1.47: only as high as needed
  const repeat = lad.phase === 'failed' || (st && st.state !== 'none');
  // E-70: per driver a hold at −50, a slow ramp (0.6 dB/s), a hold at the top; then all drivers together
  const tgt = ladderTargetLabel(useLoudness());   // D-063 §10.2.1a: "to ≈ 75 dB SPL (or the safe limit)"
  const label = tgt ? html`${repeat ? 'Repeat level ladder' : 'Level ladder'} · ${chans.map((c) => c.name).join(' ')} · ${tgt}`
    : html`${repeat ? 'Repeat level ladder' : 'Level ladder'} · ${chans.map((c) => c.name).join(' ')} · <span class="num">${range}</span> dBFS · rising 0.6 dB/s · up to <span class="num">${plan ? Math.round(plan.totalS) : '—'}</span> s`;
  if (compact) {   // US-022: the stage header's copy of the primary action while the control panel is collapsed (same label and rules)
    return html`<div class="ladder compact" data-testid="ladder-compact"><${StartButton} kind="primary" tip="term.level-ladder" reason=${why} testid="ladder-start" label=${label}
      run=${() => services.ladder.run()} /></div>`;
  }
  const cur = lad.current;
  const rp = lad.ramp || null;
  const curOut = rp && rp.out !== null && rp.out !== undefined ? rp.out : cur ? cur.out : null;
  const curName = rp && (rp.out === null || rp.out === undefined) ? 'all together' : curOut !== null ? (chans.find((c) => c.out === curOut) || {}).name : null;
  const phaseText = rp ? (rp.phase === 'ramp' ? `ramping ${num(rp.levelDbfs, 0)} dBFS` : `${rp.phase === 'top' ? 'top' : 'hold'} ${num(rp.levelDbfs, 0)} dBFS`) : 'starting';
  const left = running && lad.startedAt ? Math.max(0, lad.totalS - (Date.now() - lad.startedAt) / 1000) : 0;
  const ended = lad.phase === 'done' || lad.phase === 'failed';
  // engine warningOuts names the speaker(s) of a run-level warning; else "A speaker" (or the only driver)
  const warnDriver = (w) => {
    const outs = lad.result && lad.result.warningOuts && Array.isArray(lad.result.warningOuts[w]) ? lad.result.warningOuts[w] : [];
    const names = outs.map((o) => (chans.find((c) => c.out === o) || {}).name).filter(Boolean);
    return names.length ? names : chans.length === 1 ? [chans[0].name] : [];
  };
  const armed = store.get().audio.governor.armed === true;
  const micName = (() => { const a = store.get().audio, id = a.selected && a.selected.inputId; const d = (a.devices.inputs || []).find((x) => x.id === id); return d ? d.label : null; })();   // GOAL (2): Audio MIDI Setup → {mic}
  const toggle = (o) => services.session.update((x) => { const cur = ladderOuts(x.setup); const next = cur.includes(o) ? cur.filter((v) => v !== o) : [...cur, o];
    return { ...x, setup: { ...x.setup, ladderOuts: next.length === x.setup.channels.length ? null : next } }; });
  return html`<div class="ladder" data-testid="ladder" data-phase=${lad.phase}>
    ${allChans.length > 1 ? html`<div class="row small ladder-for" data-testid="ladder-for"><span data-tip="term.level-ladder" data-tip-value=${LADDER_FOR_TIP} tabindex="0">Level ladder for:</span>
      ${allChans.map((c) => html`<button type="button" class=${`chip toggle ch ${chClass(c.role, c)}`} aria-pressed=${chosen.includes(c.out)} disabled=${running}
        data-tip="term.level-ladder" data-tip-value=${LADDER_FOR_TIP} data-testid=${`ladder-for-${c.out}`} onClick=${() => toggle(c.out)}>${c.name}</button>`)}</div>` : null}
    <div class="row">
      <${StartButton} kind=${st && st.state === 'ok' ? '' : 'primary'} tip="term.level-ladder" reason=${why} testid="ladder-start" label=${label}
        value=${plan ? `Pink on one driver at a time (${chans.map((c) => `ch ${c.out + 1}`).join(', ')}): ${num(steps[0], 0)} dBFS RMS, rising at 0.6 dB/s to ${num(steps[steps.length - 1], 0)}${chans.length > 1 ? ', then all together' : ''}; stops if the mic doesn't follow` : undefined}
        run=${() => services.ladder.run()} />
      ${running ? null : html`<${LadderChip} st=${st} />`}
    </div>
    ${(() => { if (running || !services.ladder) return null; const t = ladderReplacesText(services.ladder.current(), chosen, (o) => (allChans.find((c) => c.out === o) || {}).name || `output ${o + 1}`);
      return t ? html`<div class="small warn-text" role="status" data-testid="ladder-replaces">${t}</div>` : null; })()}
    ${running ? html`<div class="ladder-head small num" role="status" data-testid="ladder-progress">Ladder · ${curName || '—'} · ${phaseText} → ${num(steps[steps.length - 1], 0)} · up to ${clock(left)} left</div>` : null}
    ${lad.rows && lad.phase !== 'idle' ? (() => {
      const hs = lad.steps || steps;   // E-70: the two holds; the ramp runs between them
      const holdCell = (r, i, isCur) => {
        const x = r.steps[i];
        // the engine reports a hold's result when the driver's whole hold → ramp → hold program has ended; meanwhile the
        // live mic level of the running hold (onRamp, every 0.5 s) is shown in its cell, marked as in progress
        const holdNow = isCur && rp && ((i === 0 && rp.phase === 'hold') || (i === hs.length - 1 && rp.phase === 'top'));
        const now = !x && (holdNow || (isCur && i === r.steps.length && !(rp && rp.phase === 'ramp')));
        return html`<span role="cell" class=${`lg-cell num${x ? ' done' : ''}${now ? ' now' : ''}${!x && holdNow ? ' live' : ''}`} data-tip="term.level-ladder" tabindex="0"
          data-testid=${`ladder-cell-${r.out ?? ''}-${i}`}
          data-tip-value=${sourceLine('ladderMic', { value: x ? `${num(hs[i], 0)} dBFS out → mic ${num(x.rmsDbfs, 1)} dBFS RMS, peak ${num(x.peakDbfs, 1)}`
            : holdNow && Number.isFinite(rp.micDbfs) ? `holding ${num(hs[i], 0)} dBFS: mic now ${num(rp.micDbfs, 1)} dBFS RMS (measuring…)`
            : r.live && Number.isFinite(r.live[i]) ? `mic about ${num(r.live[i], 1)} dBFS RMS during the hold; the checked value follows when this driver's ramp is done` : null })}>${x ? num(x.rmsDbfs, 1)
            : holdNow && Number.isFinite(rp.micDbfs) ? html`<span class="dim">${num(rp.micDbfs, 1)}…</span>`
            : r.live && Number.isFinite(r.live[i]) ? html`<span class="dim" data-testid=${`ladder-live-${r.out}-${i}`}>${num(r.live[i], 1)}~</span>` : now ? '…' : ''}</span>`;
      };
      const rampCell = (r, isCur) => {
        const ramping = isCur && rp && rp.phase === 'ramp';
        const passed = r.steps.length >= 2 || r.status === 'ok';
        return html`<span role="cell" class=${`lg-cell lg-ramp num${ramping ? ' now' : passed ? ' done' : ''}`} data-tip="term.level-ladder" tabindex="0"
          data-tip-value=${sourceLine('ladderMic', { value: ramping ? `out ${num(rp.levelDbfs, 1)} dBFS → mic ${num(rp.micDbfs, 1)} dBFS RMS` : null })}>${ramping ? html`↗ ${num(rp.levelDbfs, 0)}` : passed ? '↗' : ''}</span>`;
      };
      return html`<div class="ladder-caption dim small">mic level (dBFS) at each hold; the ramp in between rises 0.6 dB/s</div><div class="ladder-grid ramps" role="table" aria-label="Level ladder: mic level (dBFS) per hold">
      <div class="lg-row lg-head" role="row"><span role="columnheader"></span>${hs.map((l, i) => html`${i > 0 ? html`<span class="lg-cell dim" role="columnheader">ramp</span>` : null}<span class="lg-cell num dim" role="columnheader">${num(l, 0)}</span>`)}<span role="columnheader"></span></div>
      ${chans.map((c) => {
        const r = { out: c.out, ...(lad.rows[c.out] || { steps: [], status: 'pending' }) };
        const isCur = running && curOut === c.out && !(rp && (rp.out === null || rp.out === undefined));
        return html`<div class="lg-row" role="row" key=${c.out} data-testid=${`ladder-row-${c.out}`} data-status=${r.status}>
          <span role="rowheader"><span class=${`chip ch ${chClass(c.role, c)}`}>${c.name}</span></span>
          ${hs.map((l, i) => html`${i > 0 ? rampCell(r, isCur) : null}${holdCell(r, i, isCur)}`)}
          <span role="cell" class="lg-end small">${(() => {
            const v = ladderVerdictText(lad.result?.channels?.[c.out]);   // E-70c: the full chip is in the result list below
            return v ? html`<span class=${v.ok ? 'ok' : 'err'}>${v.ok ? '✓' : '✕'}</span>`
              : r.status === 'ok' ? html`<span class="ok">✓ ok</span>` : r.status === 'failed' ? html`<span class="err" data-tip="term.level-ladder" data-tip-value=${lad.error?.text || undefined} tabindex="0" data-testid=${`ladder-row-stop-${c.out}`}>✕ ${ladderStopShort(lad.error?.code)}</span>` : '';
          })()}</span>
        </div>`;
      })}
      ${lad.joint ? html`<div class="lg-row lg-joint" role="row" data-testid="ladder-row-joint" data-status=${lad.joint.status}>
        <span role="rowheader" class="small" data-tip="term.level-ladder" tabindex="0" data-tip-value="All drivers together at the top level: checks the sum in the room.">All together</span>
        <span role="cell" class=${`lg-cell lg-joint-cell num${lad.joint.status === 'running' ? ' now' : lad.joint.status === 'ok' ? ' done' : ''}`}>${lad.joint.status === 'running' && rp && (rp.out === null || rp.out === undefined) ? html`${rp.phase === 'ramp' ? '↗ ' : ''}${num(rp.levelDbfs, 0)} → mic ${num(rp.micDbfs, 1)}` : lad.joint.status === 'ok' ? '✓' : ''}</span>
        <span role="cell" class="lg-end small">${lad.joint.status === 'ok' ? html`<span class="ok">✓ ok</span>` : lad.joint.status === 'failed' ? html`<span class="err" data-tip="term.level-ladder" data-tip-value=${lad.error?.text || undefined} tabindex="0" data-testid="ladder-row-stop-joint">✕ ${ladderStopShort(lad.error?.code)}</span>` : ''}</span>
      </div>` : null}
    </div>`; })() : null}
    ${lad.phase === 'running' && lad.micCheck && !(lad.result && (lad.result.warnings.includes('mic-implausibly-quiet') || lad.result.warnings.includes('mic-reads-low'))) ? html`<div class="small warn-text" role="status" data-testid="ladder-mic-check">${ladderWarningText('mic-implausibly-quiet', [], { ...lad.micCheck, micLabel: micName })}</div>` : null}
    ${lad.phase === 'running' && lad.chainWait ? html`<div class="small warn-text" role="status" data-testid="ladder-chain-wait">Waiting in silence for the test rig's chain check before ${lad.chainWait.driver} (output ${lad.chainWait.outs.map((o) => o + 1).join(', ')}, up to ${num(lad.chainWait.levelDbfs, 1)} dBFS). Nothing plays. You can also check it yourself.</div>` : null}
    ${ended && lad.levels && (lad.levels.text || lad.levels.block) ? html`<div class=${`small ladder-levels${lad.levels.block ? ' warn-text' : ''}`} data-testid="ladder-levels" role="status">${lad.levels.block || lad.levels.text}
      ${(lad.levels.notes || []).map((n) => html`<div class="dim">${n}</div>`)}</div>` : null}
    ${ended && lad.result && Object.keys(lad.result.channels || {}).length ? html`<ul class="ladder-results small" data-testid="ladder-results" aria-label="Level ladder result per driver">
      ${chans.filter((c) => lad.result.channels[c.out]).map((c) => {
        const vr = lad.result.channels[c.out], v = ladderVerdictText(vr);
        const full = !v ? undefined : v.ok ? `In-band level at the top hold minus the room noise: ${num(vr.marginDb, 1)} dB (measured).` : lad.error && lad.error.channel === c.out ? `${lad.error.text} (${vr.verdict})` : vr.verdict;
        const lim = ladderLimitedText(vr, c.name);
        const stopLine = ladderStopText(vr, { capDbfs: store.get().audio.governor.capDbfs, plannedDbfs: session.setup.levelDbfsRms + Math.max(-20, Math.min(0, c.trimDb || 0)) });   // GOAL (1): an additional line (AD LS-2/LS-4)
        return html`<li key=${c.out}><span class=${`chip ch ${chClass(c.role, c)}`}>${c.name}</span>
          ${lim ? html`<span class="dim" data-tip="term.power-limit" tabindex="0" data-testid=${`ladder-limited-${c.out}`}>${lim}</span>` : null}
          ${stopLine ? html`<span class="ok" data-tip="term.level-ladder" tabindex="0" data-testid=${`ladder-stop-${c.out}`}>${stopLine}</span>` : null}
          ${v ? html`<span class=${v.ok ? 'ok' : 'err'} data-tip="term.expected-level" tabindex="0" data-tip-value=${sourceLine('ladderVerdict', { value: full })} data-testid=${`ladder-verdict-${c.out}`}>${v.text}</span>` : null}
          <${AmpGainNote} out=${c.out} name=${c.name} lad=${lad} armed=${armed} /></li>`;
      })}</ul>` : null}
    ${ended && lad.result && lad.result.warnings.length ? html`<div class="ladder-notes small" data-testid="ladder-warnings">${lad.result.warnings.map((w) => DRIVER_NOTE_CODES.includes(w)
      // ux-spec v1.145: per-driver notes with that driver's numbers (never the raw code)
      ? ladderDriverNotes(w, lad.result.warningOuts?.[w] || [], lad.result.channels, (o) => (chans.find((c) => c.out === o) || {}).name || `output ${o + 1}`).map((n) => html`<div key=${`${w}-${n.out}`} class=${n.sev === 'info' ? 'dim' : 'warn'} data-tip="term.level-ladder" tabindex="0" data-code=${w}>${n.text}</div>`)
      : html`<div key=${w} class=${w === 'silent-at-start' ? 'dim' : 'warn'}
      data-tip="term.level-ladder" tabindex="0" data-code=${w}>${ladderWarningText(w, warnDriver(w), { ...(lad.result.micCheck || lad.micCheck || {}), micLabel: micName })}</div>`)}</div>` : null}
    ${ended && lad.result && (lad.result.info || []).some((w) => DRIVER_NOTE_CODES.includes(w)) ? html`<div class="ladder-notes small dim" data-testid="ladder-infos">${lad.result.info.filter((w) => DRIVER_NOTE_CODES.includes(w)).map((w) =>
      ladderDriverNotes(w, lad.result.infoOuts?.[w] || [], lad.result.channels, (o) => (chans.find((c) => c.out === o) || {}).name || `output ${o + 1}`).map((n) => html`<div key=${`i-${w}-${n.out}`} data-tip="term.level-ladder" tabindex="0" data-code=${w}>${n.text}</div>`))}</div>` : null}
    ${ended && lad.result && lad.result.referenceInvalidated.length ? html`<div class="ladder-notes small dim" data-testid="ladder-reference-reset">${lad.result.referenceInvalidated.map((e) => html`<div key=${`${e.out}-${e.by}`}
      data-tip="term.level-ladder" tabindex="0">${referenceResetText(e, (o) => (chans.find((c) => c.out === o) || {}).name || `output ${o + 1}`)}</div>`)}</div>` : null}
    ${lad.phase === 'failed' && lad.error ? html`<div class="msg error" role="alert" data-tip="term.level-ladder" tabindex="0" data-tip-value=${`${lad.error.value ? `${lad.error.value} · ` : ''}${lad.error.code}${lad.error.raw ? `: ${lad.error.raw}` : ''}`} data-testid="ladder-error">
      <span><${WithLinks} text=${lad.error.text} /></span></div>` : null}
    ${learning ? html`<div class="learn-caption">The app raises the level slowly, one speaker at a time, and checks that the mic follows. If anything is louder or stranger than expected, it stops.</div>` : null}
  </div>`;
}

/**
 * E-70c AG-2 (AD §40): "I changed the amplifier gain" for one channel. A separate deliberate control, never pre-set; it only
 * queues the option for that channel's NEXT ladder run in the current arming (memory only, nothing persisted). Agents never
 * click it (CLAUDE.md, AD AG-1). This is the one place in src/ui that names the engine option.
 */
function AmpGainNote({ out, name, lad, armed }) {
  const queued = Object.values(lad.next || {}).some((v) => v.includes(out));
  if (queued) {
    return html`<span class="ok" data-testid=${`amp-gain-noted-${out}`}>✓ Noted for the next level ladder on ${name}: it won't be compared with the previous session. Only for that one run.</span>
      <${Button} kind="quiet small" tip="ctl.gain-changed" value="Takes the note back; nothing else changes." onClick=${() => services.ladder.unqueueNext(out)}>undo</${Button}>`;
  }
  return html`<${Button} kind="quiet small" tip="ctl.gain-changed" testid=${`amp-gain-changed-${out}`}
    disabled=${armed ? false : 'Enable output (safety check) first: the note only applies within the current arming.'}
    onClick=${() => services.ladder.queueNext({ gainChangedOuts: [out] })   // qe-allow-gainchange: AG-2, the single deliberate per-channel action; next run only, never stored
    }>I changed the amplifier gain</${Button}>`;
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
