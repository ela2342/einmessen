// Output panel (live band), STOP, level control (ux-spec §5.1, §5.4; Tier A, reviewed: UX PROCEED WITH NOTES, AE, QE).
import { html } from '../html.js';
import { sourceLine } from '../sourceline.js';   // ux-spec §3.9.1/§3.9.2
import { useState, useEffect, useRef } from 'preact/hooks';
import { useStore, services, setUi } from '../context.js';
import { num, clock, hhmm } from '../format.js';
import { chClass } from '../state/selectors.js';
import { effective, LEVEL_MIN } from '../services/level.js';
import { Button } from './ui.js';
import { bandNow, bandLabel, bandOutsText } from '../services/ladder.js';
import { MONITOR_TEXT } from '../services/monitor.js';   // US-024

const SLIDER_MAX = -20;

export function StopButton() {
  // D-051 (ux-spec §15.1): fixed top-left, above everything, the first tab stop; Esc/Space unchanged
  return html`<button type="button" class="stop-btn" data-tip="ctl.stop" data-testid="stop" aria-keyshortcuts="Escape" aria-label="STOP all output"
    onClick=${() => services.audio.stopAll('button')}><span aria-hidden="true">■</span> STOP</button>`;
}

function useNow(active, ms = 250) {
  const [, set] = useState(0);
  useEffect(() => { if (!active) return undefined; const id = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(id); }, [active]);
  return Date.now();
}

/** Machine-readable output status for tests + aria-live announcements (QE hook, UX #3). */
export function OutputStatus() {
  const a = useStore((s) => s.audio);
  const chans = useStore((s) => s.session?.setup?.channels || []);
  // BUG-047 LD-2: announce only the governor-checked level (max over outputs), never the UI's intended one
  const b = bandNow(a.playing, a.checked, chans);
  // E-70: announce the ramp once (static text), never every level tick
  const rp = a.checked && a.checked.playing && a.checked.ramp && a.checked.ramp.rampS > 0 ? a.checked.ramp : null;
  const lvlText = b && b.checked ? (rp ? `, ramping up from ${num(rp.fromDbfs, 0)} to ${num(b.levelDbfs, 1)} dBFS RMS over ${Math.round(rp.rampS)} s` : `, ${num(b.levelDbfs, 1)} dBFS RMS`) : '';
  const text = b && (a.outputState === 'playing' || b.checked) ? `Output started: ${b.label}${lvlText}${a.playing ? `, ${Math.round(a.playing.durationS)} s` : ''}`
    : a.outputState === 'stopped' ? 'Stopped' : a.outputState === 'refused' ? `Output refused: ${a.refusalText || a.refusal}` : '';
  return html`<div class="sr-only" role="status" aria-live="polite" data-testid="output-status" data-output-state=${a.outputState || 'idle'}
    data-refusal=${a.outputState === 'refused' ? a.refusal : undefined}>${text}</div>`;
}

export function OutputPanel() {
  const a = useStore((s) => s.audio);
  const session = useStore((s) => s.session);
  const chans = useStore((s) => s.session?.setup?.channels || []);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const now = useNow(!!a.playing || !!a.countdown);
  const monitoring = useStore((s) => s.monitor && s.monitor.phase === 'running');
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const g = a.governor;
  const capLine = html`<span class="cap" data-tip="term.hard-cap" tabindex="0" data-tip-value=${`Cap ${num(g.capDbfs, 1)} dBFS RMS per channel · policy ${g.policy === 'strict' ? 'strict' : 'owner unlock'} (from the engine)`}>
    Cap <span class="num">${num(g.capDbfs, 0)}</span> · ${g.policy === 'strict' ? 'strict' : 'owner unlock'}</span>`;

  // BUG-047 (AD §35): the band shows ONLY the governor-checked program (adapter 'playing' event); the cap separately.
  // It also appears when the engine reports output the UI didn't register (never hide sound).
  const b = bandNow(a.playing, a.checked, chans, services.audio.nowFrame ? services.audio.nowFrame() : null, a.openInfo?.sampleRate || 48000);
  if (b) {
    const p = a.playing, el = p ? Math.min(p.durationS, (now - p.startedAt) / 1000) : null;
    const outsTip = bandOutsText(b, (x) => num(x, 1));
    return html`<div class="output-panel live" data-testid="output-band" data-state="playing" data-checked=${b.checked ? 'true' : 'false'} data-tip="status.output-band" tabindex="0"
      data-tip-value=${sourceLine(b.ramp ? 'ramp' : 'outputLevel', { value: `${b.label}${b.stepText ? ` (${b.stepText}${b.hpHz ? `, high-passed at ${num(b.hpHz, 0)} Hz` : ''})` : ''}: ${outsTip}${p ? `, ${clock(el)} of ${clock(p.durationS)}` : ''}` })}>
      <span class="state"><span aria-hidden="true">●</span> PLAYING</span><span class="state-label">· ${bandLabel(b)}</span>
      <span class=${`chips${b.roles.length > 1 ? ' multi' : ''}`}>${b.roles.map((r, i) => html`<span class=${`chip ch ${chClass(r)}`}>${b.names[i]}</span>`)}</span>
      ${b.ramp ? html`<span class="ramp-up" data-testid="output-band-ramp" data-tip="term.level-ladder" tabindex="0"
        data-tip-value=${`The level rises slowly (0.6 dB/s) to ${num(b.ramp.toDbfs, 1)} dBFS RMS, ${Math.ceil(b.ramp.leftS)} s left, so there is time to react. STOP or Esc stops at once.`}>ramping up…<span class="ramp-left"> <span class="num">${Math.ceil(b.ramp.leftS)}</span> s left</span></span>` : null}
      <span class="lvl" data-testid="output-band-level">${b.checked ? html`<span class="num">${num(b.levelDbfs, 1)}</span><span class="unit"> dBFS RMS</span>${b.ramp ? html` <span class="dim small lvl-extra">→ ${num(b.ramp.toDbfs, 0)}</span>` : b.perOut.length > 1 ? html` <span class="dim small lvl-max lvl-extra">max</span>` : null}${b.stepText ? html` <span class="dim small lvl-extra">(${b.stepText})</span>` : null}`
        : html`<span class="num">—</span><span class="dim small"> between steps</span>`}</span>
      <span class="dim small cap-sep" data-tip="term.hard-cap" tabindex="0">cap <span class="num">${num(g.capDbfs, 0)}</span></span>
      ${a.checked && a.checked.chainAttestation ? html`<span class="dim small" data-testid="output-band-attest" data-tip="term.chain-attestation" tabindex="0">started ${hhmm(p ? new Date(p.startedAt) : new Date())} · chain checked by ${a.checked.chainAttestation.source === 'operator' ? 'you' : 'the test rig'}</span>` : null}
      ${p ? html`<span class="bar" aria-hidden="true"><span style=${`width:${(100 * el / p.durationS).toFixed(1)}%`}></span></span>
      <span class="num clock">${clock(el)} / ${clock(p.durationS)}</span>` : null}
    </div>`;
  }
  // US-024 (§12.8): monitoring is its own state, never PLAYING; shown only when nothing plays (a program always wins)
  if (monitoring && !a.countdown) {
    return html`<div class="output-panel listening" data-testid="output-band" data-state="listening" data-tip="ctl.live-monitor" tabindex="0">
      <span class="state">${MONITOR_TEXT.band}</span></div>`;
  }
  if (a.countdown) {
    const left = Math.max(0, Math.ceil((a.countdown.endsAt - now) / 1000));
    return html`<div class="output-panel live countdown" data-testid="output-band" data-state="countdown" data-tip="ctl.start-delay" tabindex="0">
      <span class="state"><span aria-hidden="true">◔</span> Starts in <span class="num">${left}</span>…</span><span class="dim small">Esc cancels</span></div>`;
  }
  const level = session ? session.setup.levelDbfsRms : null;
  return html`<div class="output-panel" data-testid="output-band" data-state=${a.outputState === 'stopped' ? 'stopped' : 'idle'} ref=${ref}>
    ${a.outputState === 'stopped' ? html`<span class="state stopped" data-tip="status.output-band" tabindex="0"><span aria-hidden="true">■</span> Stopped</span>`
      : html`<span class="state" data-tip="status.output-band" tabindex="0"><span aria-hidden="true">○</span> <span class="state-long">Output off</span><span class="state-short">Off</span></span>`}
    ${session ? html`<button type="button" class="btn quiet small lvl-btn" aria-haspopup="dialog" aria-expanded=${open} data-tip="ctl.level"
        data-tip-value=${sourceLine('outputLevel', { value: `${num(level, 2)} dBFS RMS per channel (before trims)` })} data-testid="level-open" onClick=${() => setOpen(!open)}>
        Level <span class="num">${num(level, 1)}</span><span class="unit"> dBFS</span> ▾</button>` : null}
    ${capLine}
    ${open && session ? html`<div class="popover level-popover" role="dialog" aria-label="Output level">
      <div class="popover-head"><b>Output level</b><span class="dim small" data-tip="term.hard-cap" data-term="term.hard-cap" tabindex="0">Cap <span class="num">${num(g.capDbfs, 0)}</span> dBFS RMS · ${g.policy === 'strict' ? 'strict' : 'owner unlock'}</span></div>
      <${LevelControl} /></div>` : null}
  </div>`;
}

/** Level control: slider (−80…−20 with the hatched region above the cap), field, step buttons, trims (ux-spec §5.4). */
export function LevelControl({ compact = false }) {
  const session = useStore((s) => s.session);
  const a = useStore((s) => s.audio);
  const flash = useStore((s) => s.ui.levelFlash);
  useStore((s) => `${s.ladder?.phase}|${s.ladder?.tick}|${s.ladder?.invalidated}`);   // pre-ladder −50 display follows the ladder
  const ladLevels = useStore((s) => (s.ladder && !s.ladder.invalidated ? s.ladder.levels : null));   // AE Q1: the ladder set the levels
  const restore = useStore((s) => s.ui.levelRestore);
  const [draft, setDraft] = useState(null);
  const [flashOn, setFlashOn] = useState(false);
  useEffect(() => {
    if (!flash) return undefined;
    setFlashOn(true); const t = setTimeout(() => setFlashOn(false), 600); return () => clearTimeout(t);
  }, [flash && flash.at]);
  if (!session) return null;
  const level = session.setup.levelDbfsRms, cap = a.governor.capDbfs;
  const locked = a.playing && (a.playing.kind === 'measure' || a.playing.kind === 'identify')
    ? (a.playing.kind === 'measure' ? 'Locked during a measurement run (it would change the stimulus). STOP is the only way to change anything.' : 'Identify uses a fixed level.')
    : null;
  const set = (v) => services.audio.setLevel(v);
  const span = SLIDER_MAX - LEVEL_MIN, pct = (v) => `${(100 * (v - LEVEL_MIN) / span).toFixed(2)}%`;
  const rateTip = flash && (flash.reason === 'rate' || flash.reason === 'step') ? 'Raise limited to +3 dB per 0.5 s while playing.'
    : flash && flash.reason === 'cap' ? `Clamped to the cap (${num(cap, 1)} dBFS RMS).` : flash && flash.reason === 'confirmed' ? flash.text : undefined;
  const onKey = (e) => {
    if (locked) return;
    const st = e.shiftKey ? 3 : 1;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); set(level + st); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); set(level - st); }
  };
  const commit = () => { if (draft !== null) { const v = parseFloat(String(draft).replace('−', '-')); setDraft(null); if (Number.isFinite(v)) set(v); } };
  return html`<div class=${`level-control${compact ? ' compact' : ''}`} data-testid="level-control" aria-disabled=${locked ? 'true' : undefined}>
    <div class="level-row">
      <div class="level-slider" role="slider" tabindex="0" aria-label="Output level" aria-valuemin=${LEVEL_MIN} aria-valuemax=${cap}
        aria-valuenow=${level} aria-valuetext=${`${num(level, 1)} dBFS RMS`} aria-disabled=${locked ? 'true' : undefined}
        data-tip="ctl.level" data-tip-value=${sourceLine('outputLevel', { value: `${num(level, 1)} dBFS RMS` })} data-tip-reason=${locked || rateTip} onKeyDown=${onKey}
        onPointerDown=${(e) => {
          if (locked) return;
          const r = e.currentTarget.getBoundingClientRect();
          const toVal = (x) => LEVEL_MIN + span * Math.min(1, Math.max(0, (x - r.left) / r.width));
          const move = (ev) => set(Math.round(toVal(ev.clientX)));
          move(e);
          const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
          window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
        }}>
        <div class="track"></div>
        <div class="above-cap" style=${`left:${pct(cap)}`} aria-hidden="true"></div>
        <div class="cap-line" style=${`left:${pct(cap)}`} aria-hidden="true"><span>cap ${num(cap, 0)}</span></div>
        <div class="fill" style=${`width:${pct(level)}`}></div>
        <div class="handle" style=${`left:${pct(level)}`}></div>
      </div>
      <label class=${`field numeric${flashOn ? ' flash' : ''}`} data-tip="ctl.level" data-tip-reason=${locked || rateTip}>
        <input type="text" inputmode="decimal" aria-label="Output level in dBFS RMS" data-testid="level-field"
          data-level-dbfs=${level} data-cap-dbfs=${cap} value=${draft !== null ? draft : num(level, 1)}
          readOnly=${!!locked} onInput=${(e) => setDraft(e.target.value)} onBlur=${commit} onKeyDown=${(e) => { if (e.key === 'Enter') commit(); else if (draft === null) onKey(e); }} />
        <span class="unit">dBFS</span>
      </label>
    </div>
    <div class="level-row steps">
      ${[-6, -1, 1, 3].map((d) => html`<${Button} kind="small" tip="ctl.level-step" value=${`${d > 0 ? '+' : '−'}${Math.abs(d)} dB`}
        disabled=${locked || (d > 0 && level >= cap ? `Already at the cap (${num(cap, 0)} dBFS RMS).` : false)}
        onClick=${() => set(level + d)}>${d > 0 ? '+' : '−'}${Math.abs(d)}</${Button}>`)}
      <span class="dim small" data-tip="term.hard-cap" tabindex="0">Cap <span class="num">${num(cap, 0)}</span> · ${a.governor.policy === 'strict' ? 'strict' : 'owner unlock'}</span>
    </div>
    ${ladLevels && (ladLevels.text || ladLevels.block) ? html`<div class=${`small ${ladLevels.block ? 'warn-text' : 'dim'}`} data-testid="level-from-ladder" data-tip="term.level-ladder" tabindex="0">${ladLevels.block || ladLevels.text}</div>` : null}
    ${flash && flash.reason === 'confirmed' && Date.now() - flash.at < 8000 ? html`<div class="small warn-text" role="status" data-testid="level-confirmed-stop">${flash.text}</div>` : null}
    ${restore ? html`<div class="level-restore small"><span>Level reset to <span class="num">${num(level, 1)}</span> after reload (was <span class="num">${num(restore.from, 1)}</span>)</span>
      <${Button} kind="small quiet" tip="ctl.restore-level" disabled=${locked} onClick=${() => services.audio.restoreLevel()}>Restore ${num(restore.from, 1)}</${Button}></div>` : null}
    <div class="trims">
      <div class="trims-head"><span class="dim small" data-tip="ctl.trim" tabindex="0">Trim</span><span class="dim small">Effective</span></div>
      ${session.setup.channels.map((c) => html`<div class="trim-row" key=${c.out}>
        <span class=${`chip ch ${chClass(c.role, c)}`}>${c.name}</span>
        <label class="field numeric" data-tip="ctl.trim" data-tip-reason=${locked || undefined}>
          <input type="number" step="0.5" min="-20" max="0" value=${c.trimDb} aria-label=${`Trim ${c.name}`} readOnly=${!!locked}
            data-testid=${`trim-${c.out}`} onChange=${(e) => services.audio.setTrim(c.out, parseFloat(e.target.value) || 0)} /><span class="unit">dB</span></label>
        ${services.audio.hasLadder(c.out) ? html`<span class="num eff" data-tip="ctl.effective-level" tabindex="0" data-tip-value=${`${num(effective(level, c.trimDb), 2)} dBFS RMS = level ${num(level, 1)} + trim ${num(c.trimDb, 1)}`}>${num(effective(level, c.trimDb), 1)}</span>`
          : html`<span class="num eff pre-ladder" data-tip="term.level-ladder" tabindex="0" data-testid=${`eff-pre-ladder-${c.out}`}
            data-tip-value=${`Until the level ladder has run, every output on this channel is limited to −50 dBFS RMS (then ${num(effective(level, c.trimDb), 1)}).`}>${num(Math.min(-50, effective(level, c.trimDb)), 1)}*</span>`}
      </div>`)}
      ${session.setup.channels.some((c) => !services.audio.hasLadder(c.out)) ? html`<div class="pre-ladder-note dim small" data-testid="pre-ladder-note">* −50 until the level ladder has run</div>` : null}
    </div>
  </div>`;
}
