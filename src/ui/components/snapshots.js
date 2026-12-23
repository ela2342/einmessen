// §10.2.4 / §14 snapshots on the dashboard RTA: "📌 Snapshot" freezes the current curve (mic RTA, or the Diff in Diff mode)
// as a named reference trace (≤ 8), listed as legend chips: click = show/hide, double-click = rename, ✕ = delete (undo).
// Snapshots are drawn dashed in the palette; they never enter a design or a measurement.
import { html } from '../html.js';
import { useState, useRef, useEffect } from 'preact/hooks';
import { useStore, services, toast } from '../context.js';
import { traceCalState } from '../services/traces.js';
import { TRACES_PER_KIND_MAX } from '../../contracts/session.js';

// panel mode → trace kind + source layers (dBFS RTA, Diff dB and live-TF dB never share an axis)
const MODES = { rta: { kind: 'rta', layers: ['rta', 'programme-rta'] }, diff: { kind: 'rta', layers: ['programme-diff'] }, livetf: { kind: 'livetf', layers: ['tf'] } };
const PAL = 8;

/** Snapshot traces of this panel mode, oldest first, with their palette slot (stable across modes: by order of all). */
export function modeTraces(traces, mode) {
  const m = MODES[mode];
  const all = Object.values(traces || {}).filter((t) => t.kind === m.kind).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return all.map((t, i) => ({ t, palette: (i + 1) % PAL })).filter(({ t }) => m.layers.includes(t.source && t.source.layer));
}

/** Plot series for the visible snapshots of a mode (role 'snapshot', dashed, palette slot). */
export function snapshotSeries(traces, mode) {
  return modeTraces(traces, mode).filter(({ t }) => !t.hidden)
    .map(({ t, palette }) => ({ id: `snap-${t.id}`, role: 'snapshot', channelRole: `snap-${t.id}`, palette, source: 'live', x: t.fHz, y: t.db, label: t.name }));
}

function Chip({ t, palette, calState, onDeleted }) {
  const [editing, setEditing] = useState(false);
  const ref = useRef(null);
  useEffect(() => { if (editing && ref.current) { ref.current.focus(); ref.current.select(); } }, [editing]);
  const save = (v) => { setEditing(false); if (v && v.trim() && v.trim() !== t.name) services.traces.rename(t.id, v); };
  const calTip = calState === 'other-cal' ? 'Saved with a different mic calibration than the current one: compare with care.'
    : calState === 'uncalibrated' ? 'Saved without a mic calibration; the live curve is calibrated now.' : undefined;
  return html`<span class=${`snap-chip pal-${palette}${t.hidden ? ' off' : ''}`} data-testid=${`snap-${t.id}`}>
    <span class="swatch" aria-hidden="true"></span>
    ${editing
      ? html`<input ref=${ref} class="text-input slim snap-name" maxlength="64" value=${t.name} aria-label="Snapshot name" data-tip="term.snapshot"
          onKeyDown=${(e) => { if (e.key === 'Enter') save(e.target.value); if (e.key === 'Escape') setEditing(false); }} onBlur=${(e) => save(e.target.value)} />`
      : html`<button type="button" class="snap-toggle" aria-pressed=${!t.hidden} data-tip="term.snapshot"
          data-tip-value=${`${t.name} · ${t.at.slice(11, 16)} · click: show/hide · double-click: rename`}
          onClick=${() => services.traces.toggle(t.id)} onDblClick=${() => setEditing(true)}>${t.name}</button>`}
    ${calState !== 'ok' ? html`<span class="warn-glyph" data-tip="term.snapshot" data-tip-value=${calTip} tabindex="0" aria-label=${calTip}>≠ cal</span>` : null}
    <button type="button" class="snap-del" aria-label=${`Delete ${t.name}`} data-tip="term.snapshot" data-tip-value="Delete this snapshot (undo for 10 s)"
      onClick=${async () => onDeleted(await services.traces.remove(t.id))}>✕</button>
  </span>`;
}

/** The snapshot button (title row). `ev` = the curve to freeze now; `why` disables it with a reason. */
export function SnapshotButton({ mode, ev, source, why, onClick = null, label = '📌 Snapshot' }) {
  const traces = useStore((s) => s.traces);
  const kind = MODES[mode].kind;
  const full = Object.values(traces || {}).filter((t) => t.kind === kind).length >= TRACES_PER_KIND_MAX;
  const reason = why || (full ? `At most ${TRACES_PER_KIND_MAX} snapshots: delete one first.` : null);
  return html`<button type="button" class="chip snap-btn" data-tip="term.snapshot" data-testid=${`dash-snapshot-${mode}`}
    aria-disabled=${reason ? 'true' : undefined} data-tip-reason=${reason || undefined}
    onClick=${async () => { if (reason) return; if (onClick) onClick(); const r = await services.traces.snapshot({ ev: ev(), kind, source }); if (!r.ok) toast(r.reason); }}>${label}</button>`;
}

/** The legend-chip row of a mode's snapshots, with a 10 s undo after a delete. */
export function SnapshotChips({ mode, liveCalibrated = true }) {
  const traces = useStore((s) => s.traces);
  // the cal state of the LIVE curve this mode compares with: the RTA is calibrated with the current cal, the live TF never
  const curSha = useStore((s) => (s.micCal && s.session && s.micCal.id === s.session.setup.micCalId ? s.micCal.sha256 : null));
  const sha = liveCalibrated ? curSha : null;
  const [undo, setUndo] = useState(null);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const list = modeTraces(traces, mode);
  const onDeleted = (t) => { if (!t) return; setUndo(t); clearTimeout(timer.current); timer.current = setTimeout(() => setUndo(null), 10_000); };
  if (!list.length && !undo) return null;
  return html`<div class="snap-row small" role="group" aria-label="Snapshots" data-testid=${`snap-row-${mode}`}>
    ${list.map(({ t, palette }) => html`<${Chip} key=${t.id} t=${t} palette=${palette} calState=${traceCalState(t, sha)} onDeleted=${onDeleted} />`)}
    ${undo ? html`<button type="button" class="btn quiet small" data-tip="term.snapshot" data-testid="snap-undo"
      onClick=${() => { services.traces.restore(undo); setUndo(null); }}>↶ Undo delete ${undo.name}</button>` : null}
  </div>`;
}
