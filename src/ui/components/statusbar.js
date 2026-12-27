// Status bar (ux-spec §1.1): system facts, each with a tooltip; click jumps to where it is configured.
import { html } from '../html.js';
import { useState, useEffect } from 'preact/hooks';
import { useStore } from '../context.js';
import { int, ppm, hhmm } from '../format.js';
import { storageUsage } from '../state/selectors.js';
import { sourceLine } from '../sourceline.js';   // ux-spec §3.9.1/§3.9.2: every value says where it comes from

const go = (hash) => () => { location.hash = hash; };

/** navigator.storage.estimate(), refreshed after every save and once a minute (null where unsupported). */
function useStorageEstimate(savedAt) {
  const [est, setEst] = useState(null);
  const [tick, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 60000); return () => clearInterval(t); }, []);
  useEffect(() => {
    let on = true;
    const st = typeof navigator !== 'undefined' ? navigator.storage : null;
    if (st && typeof st.estimate === 'function') st.estimate().then((e) => { if (on) setEst(e); }).catch(() => {});
    return () => { on = false; };
  }, [savedAt, tick]);
  return est;
}

export function StatusBar() {
  const a = useStore((s) => s.audio);
  const session = useStore((s) => s.session);
  const savedAt = useStore((s) => s.ui.savedAt);
  const storage = useStore((s) => s.ui.storage);
  const dsp = useStore((s) => s.design.workerStatus);
  const telFailing = useStore((s) => s.ui.telemetryFailing === true);   // BUG-133 (ux-spec v1.209): only while the diagnostic log can't be written
  const drift = useStore((s) => s.ui.lastDriftPpm);
  const [more, setMore] = useState(false);   // hooks before the early return (same order on every render)
  const est = useStorageEstimate(savedAt);
  if (!session) return html`<footer class="statusbar"><span class="item" data-tip="term.local-only" tabindex="0">Runs entirely in your browser. Nothing is uploaded.</span></footer>`;
  const open = a.status === 'open', info = a.openInfo;
  // interim until BUG-055: real devices only at 48 kHz (sim/mock keep the D-035 rates)
  const rateOk = info && [44100, 48000, 96000].includes(info.sampleRate) && (!Array.isArray(a.governor?.sampleRates) || a.governor.sampleRates.includes(info.sampleRate));   // v1.51: supported and allowed by the profile
  const nCh = session.setup.channels.length;
  const sep = html`<span class="sep" aria-hidden="true">·</span>`;
  const su = storageUsage(est);
  return html`<footer class="statusbar" data-testid="statusbar">
    <button class="item" data-tip="status.engine" data-tip-value=${sourceLine('audioPath', { value: a.adapterKind === 'sim' ? 'sim' : a.loopback ? 'webaudio (loopback)' : a.adapterKind === 'webaudio' ? 'WebAudio' : a.adapterKind })} onClick=${go('#/setup')}>${a.loopback ? html`<span class="warn" data-testid="loopback-banner">◆ Loopback test (no sound): simulated room ${a.loopback.label || a.loopback.room}</span>` : a.adapterKind === 'off' ? html`<span class="dim">○ Audio off</span>` : a.adapterKind === 'sim' ? html`<span class="warn">◆ Simulated room (no sound)</span>` : a.adapterKind === 'mock' ? html`<span class="warn">◆ UI mock (no sound)</span>` : a.adapterKind === 'engine-error' ? html`<span class="error" data-testid="engine-error">✕ Engine failed to load</span>` : 'WebAudio'}</button>${sep}
    <button class="item" data-tip="status.sample-rate" data-tip-value=${sourceLine('sampleRate', { value: info ? `${int(info.sampleRate)} Hz` : 'Audio not open' })} onClick=${go('#/setup')}>
      <span class=${open ? (rateOk ? 'ok' : 'error') : ''}>●</span> <span class="num">${info ? int(info.sampleRate) : '—'}</span> Hz</button>${sep}
    <button class="item" data-tip="status.output" data-tip-value=${sourceLine('outputChannels', { value: info ? `${session.setup.outputLabel || '—'} (${nCh}/${info.maxOutChannels})` : session.setup.outputLabel || null })} onClick=${go('#/setup')}>Out: ${session.setup.outputLabel || '—'}${info ? html` <span class="num">(${nCh}/${info.maxOutChannels})</span>` : null}</button>${sep}
    <span class="lp"><button class="item" data-tip="status.input" data-tip-value=${sourceLine('deviceNames', { value: session.setup.inputLabel || null })} onClick=${go('#/setup')}>In: ${session.setup.inputLabel || '—'}</button>${sep}</span>
    <button class="item" data-tip="status.cal" onClick=${go('#/setup')}>Cal ${session.setup.micCalId ? html`<span class="ok">✓</span>` : html`<span class="warn">! none</span>`}</button>${sep}
    <span class="lp"><button class="item" data-tip="status.drift" data-tip-value=${sourceLine('drift', { value: drift !== undefined && drift !== null ? ppm(drift) : null })} onClick=${go('#/measure')}>Drift <span class="num">${drift !== undefined && drift !== null ? ppm(drift) : '—'}</span></button>${sep}
    <button class="item" data-tip="status.dsp" data-tip-value=${dsp === 'idle' ? `Normal until you open Design: it loads by itself then, in a few seconds. ${sourceLine('dsp')}` : sourceLine('dsp', { value: dsp })} onClick=${go('#/design')}>DSP ${dsp === 'ready' ? html`<span class="ok">ready</span>` : dsp === 'error' ? html`<span class="error">✕ error</span>` : dsp === 'idle' ? 'engine not loaded' : `${dsp}…`}</button>${sep}</span>
    <span class="item" data-tip="status.saved" tabindex="0">${savedAt ? `Saved ${hhmm(savedAt)}` : 'Not saved yet'}</span>
    ${storage && storage.supported && !storage.persisted ? html`<span class="lp">${sep}<span class="item warn" data-tip="status.storage" data-tip-value=${`The browser may delete einmessen's data when the disk gets full. Export a session file after each venue; some browsers let you allow it in the site settings. ${sourceLine('storage')}`} tabindex="0">! storage not persistent</span></span>` : null}
    ${su ? html`<span class="lp">${sep}<span class=${`item${su.warn ? ' warn' : ''}`} data-tip="status.storage" data-tip-value=${su.tip} tabindex="0" data-testid="storage-usage">${su.warn ? '! ' : ''}${su.text}</span></span>` : null}
    ${telFailing ? html`<span class="lp">${sep}<span class="item warn" data-tip="status.telemetry" tabindex="0" data-testid="telemetry-failing">! Diagnostics not saving · retrying</span></span>` : null}
    <button class="item more" aria-expanded=${more} aria-label="More status" data-tip="ctl.status-more" onClick=${() => setMore(!more)}>…</button>
    ${more ? html`<div class="status-more popover" role="dialog" aria-label="Status">
      <div>In: ${session.setup.inputLabel || '—'}</div><div>Drift: ${drift !== undefined && drift !== null ? ppm(drift) : '—'}</div>
      <div>DSP: ${dsp}</div>${storage && storage.supported && !storage.persisted ? html`<div class="warn">! storage not persistent</div>` : null}${telFailing ? html`<div class="warn">! Diagnostics not saving · retrying</div>` : null}</div>` : null}
  </footer>`;
}
