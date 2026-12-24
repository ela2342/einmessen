// D-063 / ux-spec v1.103 §10.2.1a: "Measurement loudness" + "Venue" in Setup → Safety & level (display + the target value).
import { html } from '../html.js';
import { useState } from 'preact/hooks';
import { useStore, services } from '../context.js';
import { loudnessState, parseLoudness, louderVenueReason, VENUES, LOUDNESS_TEXT } from '../state/loudness.js';
import { sessionMicCal } from '../services/ladder.js';

export function useLoudness() {
  const micCal = useStore((s) => sessionMicCal(s));
  const micCheck = useStore((s) => (s.ladder && s.ladder.result ? s.ladder.result.micCheck : null) || (s.ladder && s.ladder.micCheck) || null);
  const target = useStore((s) => s.session?.setup?.loudnessTargetSplDb);
  return loudnessState({ micCal, micCheck, setup: { loudnessTargetSplDb: target } });
}

export function LoudnessControl() {
  const st = useLoudness();
  const micCal = useStore((s) => sessionMicCal(s));
  const busy = useStore((s) => !!s.audio.playing || s.ladder?.phase === 'running');
  const [draft, setDraft] = useState(null);
  const commit = (txt) => {
    const v = parseLoudness(txt, st.maxDb);
    setDraft(null);
    if (v === null) return;
    services.session.update((x) => ({ ...x, setup: { ...x.setup, loudnessTargetSplDb: v } }));
  };
  const why = louderVenueReason({ micCal });
  return html`<div class="loudness" data-testid="loudness">
    ${st.mode === 'spl' ? html`<label class="row small" data-tip="ctl.loudness-target">
        <span class="sub-title">${LOUDNESS_TEXT.label}</span>
        <input class="input slim num" inputmode="numeric" aria-label="Measurement loudness in dB SPL at the mic" data-testid="loudness-target" disabled=${busy}
          value=${draft ?? String(st.targetDb)} onInput=${(e) => setDraft(e.target.value)} onBlur=${(e) => commit(e.target.value)}
          onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(e.target.value); } }} />
        <span>${LOUDNESS_TEXT.unit}</span>
        <span class="status none" data-tip="term.spl-estimate" tabindex="0" data-testid="loudness-chip">${st.chip}</span>
        <span class="dim">(up to ${st.maxDb})</span></label>
      <div class="dim small">${LOUDNESS_TEXT.below}</div>`
    : html`<div class="small" data-tip="term.above-room" tabindex="0" data-testid="loudness-relative"><span class="sub-title">${LOUDNESS_TEXT.relative}</span></div>
      <div class="dim small" data-testid="loudness-relative-hint">${LOUDNESS_TEXT.relativeHint}</div>`}
    <div class="row small venue" data-testid="venue">
      <span data-tip="ctl.loudness-target" tabindex="0" data-tip-value=${LOUDNESS_TEXT.venueTip}>Venue:</span>
      <div class="segmented mini" role="group" aria-label="Venue profile">
        ${Object.entries(VENUES).map(([k, v]) => html`<button type="button" aria-pressed=${k === 'room'} data-tip="ctl.loudness-target" data-tip-value=${v.text}
          aria-disabled=${k !== 'room' ? 'true' : undefined} data-tip-reason=${k !== 'room' ? LOUDNESS_TEXT.louderUnavailable(why) : undefined} data-testid=${`venue-${k}`}
          onClick=${(e) => { if (k !== 'room') e.preventDefault(); }}>${v.name}</button>`)}</div>
      <span class="dim" data-testid="venue-unavailable">${LOUDNESS_TEXT.louderUnavailable(why)}</span>
    </div>
  </div>`;
}
