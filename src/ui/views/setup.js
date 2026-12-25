// Step 1 — Setup (ux-spec §1.4): devices, speakers & routing, mic & calibration, safety & level, room noise.
import { html } from '../html.js';
import { policyLabel } from '../state/selectors.js';   // never 'owner unlock' for the loopback test policy
import { sourceLine } from '../sourceline.js';   // ux-spec §3.9.1/§3.9.2
import { genTip } from '../tips-gen.js';
import { useState, useEffect, useMemo, useRef } from 'preact/hooks';
import { useStore, services, setUi, store } from '../context.js';
import { Button, KV, Msg, Status, Term } from '../components/ui.js';
import { LadderBlock } from '../components/ladder.js';
import { deferUntilPressEnds } from '../press.js';
import { LevelControl } from '../components/output.js';
import { LoudnessControl } from '../components/loudness.js';   // D-063 §10.2.1a
import { StartButton } from '../components/safety.js';
import { setupStatus, deviceProblems, channelProblems, readyToMeasure, chClass, agoText, allowedRatesText } from '../state/selectors.js';
import { honouredCal } from '../state/splverify.js';
import { num, ms as fmtMs, int, hhmm, dbfs } from '../format.js';
import { effective } from '../services/level.js';
import { DURATION } from '../services/audio.js';
import { engine } from '../services/engine.js';
import { PlotStack } from '../plot/stack.js';
import { MicMeter } from '../components/meter.js';
import { SpeakersRouting } from '../components/speakers.js';

const STATUS_TEXT = { ok: 'ok', warn: 'check', error: 'needed', none: 'not started' };

function updateSetup(patch) {
  services.session.update((s) => ({ ...s, setup: { ...s.setup, ...(typeof patch === 'function' ? patch(s.setup) : patch) } }));
}

// UX Q1: ✓ sections collapse to their summary when the user works in another section; Safety & level stays open,
// sections with ! stay open; a click re-expands any section.
function Section({ n, id, heading, tip, status, summary, children, stayOpen = false }) {
  const disc = useStore((s) => s.ui.disclosures[`setup.${id}`]);
  const focus = useStore((s) => s.ui.setupFocus);
  const auto = stayOpen || status === 'warn' || status === 'error' || status === 'none' || (status === 'ok' && focus === id);
  const open = disc === undefined ? auto : disc;
  const toggle = () => setUi({ disclosures: { ...store.get().ui.disclosures, [`setup.${id}`]: !open }, setupFocus: id });
  const apply = () => {
    if (store.get().ui.setupFocus === id) return;
    const d = { ...store.get().ui.disclosures };
    for (const k of Object.keys(d)) if (k.startsWith('setup.') && k !== `setup.${id}` && d[k] === true) delete d[k];   // let ✓ sections collapse again
    setUi({ setupFocus: id, disclosures: d });
  };
  // BUG-019: collapsing the other sections moves this one up. Never do it between press and release, or the release
  // lands on another element and the click is lost: on a pointer press, apply only after the click has happened.
  const work = (e) => { if (store.get().ui.setupFocus === id) return; deferUntilPressEnds(apply, e); };
  return html`<section class=${`setup-section card${open ? ' open' : ''}`} id=${`setup-${id}`} data-testid=${`setup-${id}`} onPointerDown=${work} onFocusIn=${work}>
    <header class="setup-head">
      <button type="button" class="setup-toggle" aria-expanded=${open} onClick=${toggle} data-tip=${tip}>
        <span class="n num">${n}</span><span class="title">${heading}</span></button>
      <${Status} kind=${status === 'none' ? 'none' : status} text=${STATUS_TEXT[status]} />
      ${!open && summary ? html`<span class="summary">${summary}</span>` : null}
    </header>
    ${open ? html`<div class="setup-body">${children}</div>` : null}
  </section>`;
}

// ---------------------------------------------------------------------------------------------------- 1 devices

/** WD-2 refusals of adapter.open (architecture §3.1): cause + fix. Pending UX wording. */
const OPEN_ERROR_TEXT = {
  'input-required': { text: 'No measurement mic chosen.', fix: 'Choose the measurement mic as input, then Open audio.' },
  // UX §6.2: no device-type concepts (D-039); the reason comes from what the engine reports
  'input-not-allowed': { text: (msg) => `This input can\u2019t be used as the measurement mic (${/output device/.test(msg || '') ? 'same device as the output' : 'not allowed by the safety profile'}).`, fix: 'Choose your measurement mic as input, then Open audio.' },
  'input-not-verified': { text: 'The browser opened a different input than the one you chose.', fix: 'Choose the mic again (check the system\u2019s audio settings), then Open audio.' },
  // ux-spec v1.51 §6.2: the rate from the engine's message, the allowed list from the safety profile; never the raw string
  'sample-rate': { text: (msg) => { const m = /(\d{4,6})\s*Hz/.exec(msg || ''); const pr = services.audio?.adapter?.governor?.policy?.sampleRates; const allowed = Array.isArray(pr) ? allowedRatesText(pr) : '48 kHz';
    return m ? `The device runs at ${Number(m[1]).toLocaleString('en').replace(/,/g, '\u2009')} Hz; the safety profile currently allows ${allowed}.` : `The device's rate isn't allowed by the safety profile (it allows ${allowed}).`; },
    fix: 'Set the device to an allowed rate in your system\u2019s audio settings (on macOS: Audio MIDI Setup → your device → Format), then Re-open audio.' },
};

/** §13.2 refusals of openProgrammeInput: cause + fix (pending UX wording). */
const PROGRAMME_ERROR_TEXT = {
  'programme-overlaps-mic': { text: 'These channels include the mic\u2019s channel on the same device.', fix: 'Choose other channels for the programme (the mic keeps its own).' },
  'input-channels-unavailable': { text: (m) => `The browser delivers only ${/delivers (\d+)/.test(m || '') ? /delivers (\d+)/.exec(m)[1] : 'a few'} channels from this device.`, fix: 'Choose lower channel numbers, or another device.' },
  'programme-channels': { text: 'Choose one or two programme channels.', fix: 'Select channels, then Open programme input.' },
  'input-not-verified': { text: 'The browser opened a different device than the one you chose, or it\u2019s gone.', fix: 'Choose it again (list the devices again if needed), then Open programme input.' },
  'input-required': { text: 'No programme device chosen.', fix: 'Choose the device that carries your mix.' },
};

/**
 * §10.2.4 / §13.2: optional programme input = an input device + 1–2 channels (the mic device too, on other channels).
 * Analysis only: nothing of it plays. Opened only on a user action; the last choice is offered again on reopen.
 */
function ProgrammeInput() {
  const a = useStore((s) => s.audio);
  const saved = useStore((s) => s.session?.setup?.programmeInput || null);
  const ins = a.devices.inputs;
  const sel = a.selected || {};
  const savedDev = saved ? ins.find((d) => d.label === saved.deviceLabel) : null;
  const [dev, setDev] = useState(null), [chs, setChs] = useState(null);
  const d = dev ?? savedDev?.id ?? '';
  const c = chs ?? (saved ? saved.channels : []);
  const p = a.programme;
  const isOpen = p && !p.error && !p.opening && !p.lost && p.channels;
  const sameAsMic = d && d === sel.inputId;
  const sameAsOut = d && ins.find((x) => x.id === d)?.label === a.devices.outputs.find((x) => x.id === sel.outputId)?.label;
  const toggle = (i) => { const n = c.includes(i) ? c.filter((x) => x !== i) : [...c, i].sort((x, y) => x - y); setChs(n.slice(-2)); };
  const err = p && p.error ? PROGRAMME_ERROR_TEXT[p.code] : null;
  const why = !d ? 'Choose the programme device first.' : !c.length ? 'Choose one or two channels.' : sameAsMic && c.includes(sel.inputChannel ?? 0) ? 'These channels include the mic\u2019s channel.' : false;
  return html`<div class="programme-input" data-testid="programme-input">
    <div class="sub-title" data-tip="term.programme-input" tabindex="0">Programme input <span class="dim">(optional, analysis only)</span></div>
    ${isOpen ? html`<div class="row"><span class="status ok" data-tip="term.programme-input" tabindex="0" data-testid="programme-state">✓ ${p.label} · ch ${p.channels.map((x, i) => `${x + 1}${p.ownOutput && p.ownOutput[i] ? ' · also an einmessen output' : ''}`).join(', ')}</span>
        <${Button} kind="small" tip="term.programme-input" onClick=${() => services.audio.closeProgramme()} testid="programme-close">Close</${Button}></div>`
      : html`<div class="form-grid">
        <label class="lbl" data-tip="term.programme-input">Device</label>
        <select class="select" value=${d} onChange=${(e) => setDev(e.target.value)} data-tip="term.programme-input" aria-label="Programme device" data-testid="programme-device">
          <option value="" disabled>Choose the device that carries your mix…</option>
          ${ins.map((x) => html`<option value=${x.id}>${x.label}${x.id === sel.inputId ? ' (also the mic)' : ''}</option>`)}</select>
        <label class="lbl" data-tip="term.programme-input">Channels</label>
        <div class="segmented" role="group" aria-label="Programme channels">${[0, 1, 2, 3].map((i) => html`<button type="button" aria-pressed=${c.includes(i)}
          data-tip="term.programme-input" disabled=${sameAsMic && i === (sel.inputChannel ?? 0)} onClick=${() => toggle(i)}>${i + 1}${sameAsMic && i === (sel.inputChannel ?? 0) ? ' · mic' : ''}</button>`)}</div>
      </div>
      ${sameAsOut ? html`<${Msg} kind="info" text="This device is also your output." fix="Pick programme channels that carry your mix, not einmessen\u2019s test signal." />` : null}
      <div class="row"><${Button} kind="" tip="term.programme-input" disabled=${p && p.opening ? 'Opening…' : why} onClick=${() => services.audio.openProgramme({ inputId: d, channels: c })} testid="programme-open">Open programme input</${Button}>
        <span class="dim small">Analysis only: einmessen never plays this input.</span></div>`}
    ${p && p.lost ? html`<${Msg} kind="warn" text="Programme input lost." fix="Nothing stopped. Reconnect the device, then open the programme input again." />` : null}
    ${err ? html`<${Msg} kind="error" text=${typeof err.text === 'function' ? err.text(p.error) : err.text} fix=${err.fix} />` : p && p.error ? html`<${Msg} kind="error" text=${p.error} fix="Check the device and channels, then try again." />` : null}
  </div>`;
}

function DevicesSection({ status }) {
  const a = useStore((s) => s.audio);
  const problems = useStore(deviceProblems);
  const [outId, setOut] = useState(null), [inId, setIn] = useState(null), [inCh, setInCh] = useState(0), [permBusy, setPermBusy] = useState(false);
  // BUG-051: the permission as the adapter knows it (no device access; the request itself only on the button)
  useEffect(() => { if (a.adapterKind === 'webaudio') services.audio.refreshPermission().catch(() => {}); }, [a.adapterKind]);
  // sim/mock list devices on their own; real WebAudio only on an explicit click (no device access without the user)
  useEffect(() => { if (a.adapterKind !== 'webaudio') services.audio.listDevices().catch(() => {}); }, [a.adapterKind]);
  const outs = a.devices.outputs, ins = a.devices.inputs;
  // WD-2: the measurement mic is an explicit choice on real devices (no default input); the sim keeps its fixed ids
  // BUG-052: the output is an explicit choice on real devices too (no pre-selected first entry); the sim keeps its fixed ids
  const o = outId ?? a.selected?.outputId ?? (a.adapterKind === 'webaudio' ? '' : outs[0]?.id ?? ''), i = inId ?? a.selected?.inputId ?? (a.adapterKind === 'webaudio' ? '' : ins[0]?.id ?? '');
  const info = a.openInfo;
  const busy = a.playing ? 'Stop the current output first.' : a.status === 'opening' ? 'Opening…' : false;
  const summary = info ? `${a.devices.outputs.find((d) => d.id === a.selected?.outputId)?.label ?? ''} · ${int(info.sampleRate)} Hz` : '';
  return html`<${Section} n="1" id="devices" heading="Audio devices" tip="term.discrete-channel" status=${status} summary=${summary}>
    ${a.adapterKind === 'webaudio' && a.permission === 'prompt' ? html`<div class="row" data-testid="mic-permission-prompt"><${Button} kind="primary" tip="ctl.mic-permission" testid="allow-mic"
        disabled=${permBusy ? 'Waiting for your answer in the browser prompt…' : false} onClick=${async () => { setPermBusy(true); const r = await services.audio.requestPermission(); setPermBusy(false); if (!r.ok && r.reason === 'not-available') services.audio.listDevices().catch(() => {}); }}>Allow microphone access</${Button}>
      <span class="dim small">Microphone access is needed to list devices by name and to record.</span></div>` : null}
    ${a.adapterKind === 'webaudio' && a.permission === 'denied' ? html`<${Msg} kind="error" text="Microphone access was blocked. Allow it in the address bar's site settings, then reload."
      action=${html`<${Button} kind="small" tip="ctl.reload" onClick=${() => location.reload()} testid="reload-after-denied">Reload</${Button}>`} />` : null}
    ${a.adapterKind === 'off' ? html`<${Msg} kind="warn" text="Audio is off: no device is touched." fix="To measure, reload the page with ?audio=live in the address (real devices), or ?audio=sim for the simulated room." />` : null}
    ${a.adapterKind === 'engine-error' ? html`<${Msg} kind="error" text="The measurement engine failed to load, so nothing can play or be measured." fix="Reload with the cache cleared (Shift+Reload). If it keeps failing, report the message in the banner." />` : null}
    ${a.adapterKind === 'webaudio' && !outs.length ? html`<div class="row"><${Button} tip="ctl.list-devices" onClick=${() => services.audio.listDevices().catch(() => {})} testid="list-devices">List audio devices</${Button}>
      <span class="dim small">Reads the device list from the browser. Produces no sound.</span></div>` : null}
    <div class="form-grid">
      <label class="lbl" data-tip="ctl.output-device">Output device</label>
      <div class="field-col"><select class="select" value=${o} onChange=${(e) => setOut(e.target.value)} data-tip="ctl.output-device" data-tip-value=${sourceLine('deviceNames')} data-testid="output-device" aria-label="Output device">
        ${a.adapterKind === 'webaudio' ? html`<option value="" disabled>Choose the output device…</option>` : null}
        ${outs.map((d) => html`<option value=${d.id}>${d.label || 'Unnamed device (allow microphone access to see names)'}</option>`)}</select>
        <span class="dim small hint" data-testid="hint-output">The interface whose outputs go to your amplifiers (or to your playback system's inputs), not the computer's own speakers.</span></div>
      <label class="lbl" data-tip="ctl.input-device">Input device</label>
      <select class="select" value=${i} onChange=${(e) => setIn(e.target.value)} data-tip="ctl.input-device" data-tip-value=${sourceLine('deviceNames')} data-testid="input-device" aria-label="Input device">
        ${a.adapterKind === 'webaudio' ? html`<option value="" disabled>Choose the measurement mic…</option>` : null}
        ${ins.map((d) => html`<option value=${d.id}>${d.label || 'Unnamed device (allow microphone access to see names)'}</option>`)}</select>
      <label class="lbl" data-tip="ctl.input-channel">Input channel</label>
      <div class="field-col"><div class="segmented" role="group" aria-label="Input channel">${[0, 1].map((c) => html`<button type="button" aria-pressed=${inCh === c} data-tip="ctl.input-channel" onClick=${() => setInCh(c)}>${c + 1}</button>`)}</div>
        <span class="dim small hint" data-testid="hint-input-channel">The input your measurement mic is plugged into (1 = the first mic input). Speak near the mic: the meter should move.</span></div>
    </div>
    <div class="row">
      <${Button} kind=${a.status === 'open' ? '' : 'primary'} tip="ctl.open-audio" disabled=${busy || (a.adapterKind === 'engine-error' ? 'The measurement engine failed to load: reload with the cache cleared.' : !o ? 'Choose an output device first.' : !i ? 'Choose the measurement mic as input first.' : false)}
        onClick=${() => services.audio.open({ outputId: o, inputId: i, inputChannel: inCh })} testid="open-audio">${a.status === 'open' ? 'Re-open audio' : 'Open audio'}</${Button}>
      ${a.status === 'open' ? html`<${Button} kind="quiet" tip="ctl.close-audio" onClick=${() => services.audio.closeAudio()} testid="close-audio">Close audio</${Button}>` : null}
      ${info ? html`<span class="result-row">
        <span class="num" data-tip="term.sample-rate" tabindex="0" data-tip-value=${sourceLine('sampleRate', { value: `${int(info.sampleRate)} Hz` })}>${int(info.sampleRate)} Hz</span>
        ${problems.length === 0 ? html`<span class="ok-glyph">✓</span>` : html`<span class="err-glyph">✕</span>`}
        <span class="sep">·</span><span data-tip="term.discrete-channel" tabindex="0" data-tip-value=${sourceLine('outputChannels', { value: `${info.maxOutChannels} output channels` })}><span class="num">${info.maxOutChannels}</span> output channels</span>
        <span class="sep">·</span><span data-tip="term.base-latency" tabindex="0" data-tip-value=${sourceLine('baseLatency', { value: `${num(info.baseLatencyS * 1000, 3)} ms`, vars: { frames: Math.round(info.baseLatencyS * info.sampleRate), rate: `${int(info.sampleRate)} Hz` } })}>base latency <span class="num">${fmtMs(info.baseLatencyS * 1000)}</span></span>
      </span>` : null}
    </div>
    ${a.status === 'open' ? html`<${ProgrammeInput} />` : null}
    ${a.status === 'error' ? html`<${Msg} kind="error" text=${(() => { const t = OPEN_ERROR_TEXT[a.errorCode]?.text; return typeof t === 'function' ? t(a.error) : t || a.error; })()} fix=${OPEN_ERROR_TEXT[a.errorCode]?.fix || 'Check the device selection, then Open audio again.'} />` : null}
    ${problems.map((p) => html`<${Msg} kind="error" text=${p.text} fix=${p.fix} />`)}
  </${Section}>`;
}

// ------------------------------------------------------------------------------------------ 2 speakers & routing

function ChannelMapSection({ status }) {
  const session = useStore((s) => s.session);
  const problems = channelProblems(session);
  const t = session.setup.topology;
  const summary = t && t.speakers && t.speakers.length
    ? t.speakers.map((sp) => `${sp.name}: ${sp.drivers.map((id) => { const d = t.drivers.find((x) => x.id === id); return d ? `out ${d.out + 1}` : ''; }).join('/')}`).join(' · ')
    : session.setup.channels.length ? session.setup.channels.map((c) => `${c.out + 1}→${c.name}`).join(' · ') : 'Choose a template, or let Guide me build it.';
  return html`<${Section} n="2" id="channels" heading="Speakers & routing" tip="term.speaker" status=${status} summary=${summary}>
    <datalist id="group-suggestions"><option value="Mains"></option><option value="Sub"></option></datalist>
    <${SpeakersRouting} />
    ${status === 'none' ? null : problems.filter((p) => p.code !== 'xo-mismatch').map((p) => html`<${Msg} kind="error" text=${p.text} fix=${p.fix} />`)}
  </${Section}>`;
}

// ---------------------------------------------------------------------------------------------------- 3 mic & cal

/** Live bug 2026-12-24 (ux-spec v1.117 Setup §3): some browsers (e.g. a test-automation one) swallow the file dialog. */
export const CAL_NO_DIALOG = 'No file dialog? Some browsers block it. Drag the calibration file onto the box above, or paste its text below.';
export const CAL_PASTE_SUMMARY = "Paste the calibration file's text instead";
export const CAL_PASTE_PLACEHOLDER = 'Open the cal file in a text editor, select all, copy, and paste it here: a list of frequencies and dB values, often with a “Sens Factor” line at the top.';
export const CAL_PASTE_ERROR = "This doesn't look like a calibration file: einmessen needs lines with a frequency and a dB value. Check that you copied the whole file.";
const PASTED_NAME = 'pasted text';

function MicSection({ status }) {
  const session = useStore((s) => s.session);
  const cal = useStore((s) => s.micCal);
  const [err, setErr] = useState(null), [drag, setDrag] = useState(false), [engineOk, setEngineOk] = useState(null);
  const [clicked, setClicked] = useState(false), [paste, setPaste] = useState('');   // live bug 2026-12-24: a browser may swallow the file dialog
  const file = useRef(null);
  useEffect(() => { engine().then((e) => setEngineOk(!!(e && e.parseMicCal))); }, []);
  useEffect(() => {
    const id = session.setup.micCalId;
    if (id && (!cal || cal.id !== id) && services.db) services.db.micCals.get(id).then((c) => c && store.set((s) => ({ ...s, micCal: honouredCal(c) })));
  }, [session.setup.micCalId]);
  const load = async (f) => {
    setErr(null);
    try {
      const e = await engine();
      if (!e || !e.parseMicCal) throw new Error('Calibration files are parsed by the measurement engine, which is not available yet.');
      const text = await f.text();
      const parsed = e.parseMicCal(text, f.name);
      const rec = { schemaVersion: 1, id: globalThis.crypto.randomUUID(), name: parsed.name || f.name, serial: parsed.serial ?? null, sensFactorDb: parsed.sensFactorDb ?? null,
        f: parsed.f, db: parsed.db, filename: f.name, text, sha256: parsed.sha256 ?? (e.sha256Hex ? await e.sha256Hex(text) : null) };
      if (services.db) await services.db.micCals.put(rec);
      store.set((s) => ({ ...s, micCal: rec }));
      updateSetup({ micCalId: rec.id });
      return true;
    } catch (x) { setErr(f && f.pasted ? CAL_PASTE_ERROR : x.message); return false; }
  };
  const has = !!session.setup.micCalId && cal && cal.id === session.setup.micCalId;
  const panels = useMemo(() => (has ? [{ id: 'cal', kind: 'scan', height: 1, yRange: [-5, 5], unit: 'dB',
    series: [{ id: 'cal', role: 'target', channelRole: 'cal', source: 'measurement', label: 'Cal', x: cal.f, y: cal.db }] }] : []), [has && cal.id]);
  const summary = has ? `${cal.name}${cal.serial && cal.serial !== cal.name ? ` · ${cal.serial}` : ''} · ${session.setup.micOrientation}°` : 'No calibration';
  const noEngine = engineOk === false ? 'Calibration files are parsed by the measurement engine, which is not available yet.' : false;
  return html`<${Section} n="3" id="mic" heading="Microphone & calibration" tip="term.cal-file" status=${status} summary=${summary}>
    <div class=${`dropzone${drag ? ' drag' : ''}`} onDragOver=${(e) => { e.preventDefault(); setDrag(true); }} onDragLeave=${() => setDrag(false)}
      onDrop=${(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) load(f); }}>
      <${Button} tip="ctl.load-cal" disabled=${noEngine} onClick=${() => { setClicked(true); file.current.click(); }} testid="load-cal">Load calibration file…</${Button}>
      <span class="dim small">or drop it here (REW / miniDSP .txt)</span>
      <input type="file" accept=".txt,.cal,.frd,text/plain" hidden ref=${file} onChange=${(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) { setClicked(false); load(f); } }} />
    </div>
    ${clicked && !has ? html`<div class="dim small" role="status" data-testid="cal-no-dialog">${CAL_NO_DIALOG}</div>` : null}
    <details class="cal-paste" data-testid="cal-paste" open=${clicked && !has ? true : undefined}><summary class="small" data-tip="ctl.load-cal" tabindex="0">${CAL_PASTE_SUMMARY}</summary>
      <textarea class="input mono small" rows="4" aria-label="Calibration file text" data-tip="ctl.load-cal" data-testid="cal-paste-text" placeholder=${CAL_PASTE_PLACEHOLDER} value=${paste} onInput=${(e) => setPaste(e.target.value)}></textarea>
      <${Button} kind="small" tip="ctl.load-cal" testid="cal-paste-use" disabled=${noEngine || (paste.trim() ? false : 'Paste the file\'s text first.')}
        onClick=${() => { const txt = paste; load({ name: PASTED_NAME, pasted: true, text: async () => txt }).then((ok) => { if (ok) setPaste(''); }); }}>Use this text</${Button}>
    </details>
    ${err ? html`<${Msg} kind="error" text=${err} fix="Use the manufacturer's file for this mic's serial number." />` : null}
    ${has ? html`<div class="cal-info">
      <div class="kv-inline"><span class="dim">File</span> <span class="mono">${cal.filename}</span>
        ${cal.sensFactorDb !== null && cal.sensFactorDb !== undefined ? html`<span class="dim">·</span> <${Term} tip="term.sensitivity">Sens Factor</${Term}> = <span class="num" data-tip="term.sensitivity" tabindex="0" data-tip-value=${sourceLine('sensFactor', { value: `${num(cal.sensFactorDb, 2)} dB` })}>${num(cal.sensFactorDb, 2)} dB</span>` : null}
        <span class="dim">·</span> <span class="num">${int(cal.f.length)}</span> points</div>
      <div class="cal-plot"><${PlotStack} panels=${panels} xRange=${[20, 20000]} resetRange=${[20, 20000]} fade=${false} heading="Calibration curve" /></div>
    </div>` : html`<${Msg} kind="warn" text="No calibration — highs will be off by the mic's own response." fix="Load the cal file for this mic, or continue: bass work is fine without it." />`}
    <div class="row">
      <span class="lbl" data-tip="term.orientation" tabindex="0">Orientation</span>
      <div class="segmented" role="group" aria-label="Mic orientation">${[[0, '0° on-axis'], [90, '90° pointing up']].map(([v, l]) => html`
        <button type="button" aria-pressed=${session.setup.micOrientation === v} data-tip="term.orientation" onClick=${() => updateSetup({ micOrientation: v })}>${l}</button>`)}</div>
    </div>
    <div class="dim small hint" data-testid="hint-orientation">0° = the mic points at the speakers. 90° = the mic points straight up, the usual choice with speakers around you. Use the cal file that matches the way you point it (the 0° and 90° files differ mainly above about 5 kHz): its file name (e.g. “_90deg”) or the maker's download page says which.</div>
  </${Section}>`;
}

// ---------------------------------------------------------------------------------------------------- 4 safety & level

function SafetySection({ status }) {
  const session = useStore((s) => s.session);
  useStore((s) => `${s.ladder?.phase}|${s.ladder?.tick}|${s.ladder?.invalidated}`);
  const a = useStore((s) => s.audio);
  const level = session.setup.levelDbfsRms;
  const ack = session.safety;
  const summary = a.governor.armed && ack ? `Checked ${hhmm(ack.ackAt)} · level ${num(level, 1)} dBFS` : '';
  return html`<${Section} n="4" id="safety" heading="Safety & level" tip="term.hard-cap" status=${status} summary=${summary} stayOpen>
    <div class="row">
      ${a.governor.armed && ack ? html`<${Status} kind="ok" text=${`Checked ${hhmm(ack.ackAt)}`} tip="ctl.safety-check" />
          <${Button} kind="small" tip="ctl.disarm" onClick=${() => services.audio.disarm()} testid="disarm">Disable output</${Button}>`
        : html`<${Button} kind="primary" tip="ctl.safety-check" disabled=${a.status !== 'open' ? 'Open audio first.' : false}
          onClick=${() => setUi({ dialog: { kind: 'safety' } })} testid="run-safety-check">Run safety check…</${Button}>`}
      ${a.status === 'open' ? html`<${Button} kind="quiet small" tip="ctl.close-audio" onClick=${() => services.audio.closeAudio()} testid="close-audio-safety">Close audio</${Button}>` : null}
      <span class="dim small" data-tip="term.hard-cap" tabindex="0">Hard cap <span class="num">${num(a.governor.capDbfs, 0)}</span> dBFS RMS per channel · ${policyLabel(a.governor.policy)} (not editable in the app)</span>
      ${a.unlockFileIgnored ? html`<div class="warn small" role="status" data-tip="term.hard-cap" tabindex="0" data-testid="unlock-ignored">! A safety-unlock file (local/safety-unlock.json) is present, but einmessen ignores it: no file can loosen the safety limits. Delete it to remove this note.</div>` : null}
    </div>
    ${!a.governor.armed && a.armError ? html`<${Msg} kind="error" text=${a.armError} fix="Then run the safety check again." />` : null}
    <div class="two-col">
      <div><${LoudnessControl} />
        <details class="highest-level" data-testid="highest-level"><summary class="sub-title" data-tip="ctl.level" tabindex="0">Highest digital level: <span class="num">${num(level, 0)}</span> dBFS</summary>
          <div class="dim small">The level ladder never goes above this, even if the target or the room margin isn't reached yet.</div>
          <${LevelControl} /></details>
        <div class="sub-title ladder-title" data-tip="term.level-ladder" tabindex="0">Level ladder</div><${LadderBlock} /></div>
      <div><div class="sub-title">Level check <span class="dim">(optional)</span></div>
        <div class="level-checks">${session.setup.channels.map((c) => {
          const eff = effective(level, c.trimDb);
          const why0 = services.audio.blockReason({ outs: [c.out], kind: 'levelCheck' });
          const why = why0 === 'Complete the safety check first.' ? 'Complete the safety check first (button above).' : why0;
          const note = a.levelCheckNote && a.levelCheckNote.out === c.out ? a.levelCheckNote : null;
          return html`<div class="lc-row" key=${c.out}><span class=${`chip ch ${chClass(c.role, c)}`}>${c.name}</span>
            <${StartButton} kind="" tip="ctl.level-check" reason=${why} testid=${`level-check-${c.out}`} chainOuts=${[c.out]}
              label=${html`Level check ${c.name.length <= 8 ? c.name : `out ${c.out + 1}`} · <span class="num">${num(eff, 1)}</span> dBFS · <span class="num">${DURATION.levelCheck}</span> s`}
              value=${`Continuous pink noise on channel ${c.out + 1} only, ${num(eff, 1)} dBFS RMS, stops after ${DURATION.levelCheck} s`}
              run=${() => services.audio.start('levelCheck', c.out)} />
            ${note ? html`<span class="lc-note small" role="status" data-testid=${`level-check-note-${c.out}`}>Stopped: level changed to <span class="num">${num(note.levelDbfs, 1)}</span> dBFS. Start again to hear it.</span>` : null}</div>`;
        })}</div>
        <${MicMeter} />
      </div>
    </div>
  </${Section}>`;
}

// ---------------------------------------------------------------------------------------------------- 5 room noise

function NoiseSection({ status }) {
  const session = useStore((s) => s.session);
  const rec = useStore((s) => s.roomNoiseRec);
  useStore((s) => `${s.audio.status}|${!!s.audio.playing}|${!!s.audio.countdown}`);
  const liveAmb = useStore((s) => (s.audio.status === 'open' ? s.audio.liveAmbient : null));   // BUG-044: 'ok' | 'stale' | 'missing'
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), rec?.phase === 'recording' ? 250 : 30_000); return () => clearInterval(t); }, [rec?.phase]);   // countdown; the age ticks per 30 s
  const rn = session.roomNoise;
  const summary = !rn ? 'Not recorded'
    : rn.spl && Number.isFinite(rn.dbaFs) ? `Room noise ${num(rn.spl.dbA, 0)} ${rn.spl.status === 'verified' ? '' : '≈ '}dB(A) · ${hhmm(rn.at)}`
    : Number.isFinite(rn.dbaFs) ? `Room noise ${num(rn.dbaFs, 1)} dBFS(A) · ${hhmm(rn.at)}`
    : `Room noise ${dbfs(rn.dbfsRms, { rms: true })} · ${hhmm(rn.at)}`;   // same priority as the expanded line
  return html`<${Section} n="5" id="noise" heading="Room noise" tip="term.room-noise" status=${status} summary=${summary}>
    <div class="row">
      ${rec?.phase === 'recording'
        ? html`<${Button} kind="" tip="ctl.room-noise" testid="record-noise-stop" value="Esc or a click cancels; nothing is saved."
            onClick=${() => { if (Date.now() - rec.startedAt > 1000) services.roomNoise.stop(); }}><span class="spinner" aria-hidden="true"></span> Recording… <span class="num" data-testid="noise-recording">${Math.max(0, Math.ceil((rec.startedAt + rec.durationS * 1000 - Date.now()) / 1000))}</span> s</${Button}>
          <span class="dim small">Stay quiet · Esc cancels</span>`
        : html`<${Button} tip="ctl.room-noise" disabled=${services.roomNoise ? services.roomNoise.blockReason() || false : "The measurement engine didn't load. Reload the page (Shift+Reload); if it stays, the banner above says why."}
            onClick=${() => services.roomNoise.record()} testid="record-noise">${rn ? 'Record room noise again (10 s, silent)' : 'Record room noise (10 s, silent)'}</${Button}>`}
      ${rn ? html`<span data-tip="term.room-noise" tabindex="0" data-tip-value=${sourceLine('roomNoise', { value: Number.isFinite(rn.dbaFs) ? `${num(rn.dbaFs, 1)} dBFS(A)` : `${num(rn.dbfsRms, 1)} dBFS RMS` })}>Room noise ${rn.spl && Number.isFinite(rn.dbaFs) ? html`<span class="num" data-testid="noise-spl">${num(rn.spl.dbA, 0)}</span><span class="unit" data-tip=${genTip('unit', `${rn.spl.status === 'verified' ? '' : '≈ '}dB(A)`)}> ${rn.spl.status === 'verified' ? '' : '≈ '}dB(A)</span>
        <span class="dim small" data-tip=${rn.spl.status === 'verified' ? 'term.db-spl' : 'term.spl-estimate'} tabindex="0">${rn.spl.status === 'verified' ? '(calibrator-checked)' : '(from the cal file)'}</span> · <span class="num">${num(rn.dbaFs, 1)}</span><span class="unit" data-tip=${genTip('unit', 'dBFS(A)')}> dBFS(A)</span> `
        : Number.isFinite(rn.dbaFs) ? html`<span class="num" data-testid="noise-dba">${num(rn.dbaFs, 1)}</span><span class="unit" data-tip=${genTip('unit', 'dBFS(A)')}> dBFS(A)</span> <span class="dim small" data-tip="term.db-rel" tabindex="0">(relative, no SPL calibration)</span> `
        : html`<span class="num">${num(rn.dbfsRms, 1)}</span><span class="unit"> dBFS RMS</span> `}<span class="dim small" data-testid="noise-age">· ${hhmm(rn.at)} (${agoText(rn.at)})</span></span>` : rec?.phase === 'recording' ? null : html`<span class="dim small">No output; records the mic only.</span>`}
    </div>
    ${rn && rec?.phase !== 'recording' && (liveAmb === 'missing' || liveAmb === 'stale') ? html`<div class="small warn-text" data-testid="noise-rerecord" data-tip="term.room-noise" tabindex="0">
      ! ${liveAmb === 'stale' ? 'Older than 30 min: record it again (music off), the room may have changed.' : 'Recorded in an earlier audio session: record it again (music off) so the dashboard Diff can hide noisy bands.'}</div>` : null}
    ${rec?.phase === 'cancelled' ? html`<div class="dim small" role="status" data-testid="noise-cancelled">Cancelled — nothing saved.${rn ? ' The previous room noise is kept.' : ''}</div>` : null}
    ${rec?.phase === 'failed' && rec.error ? html`<${Msg} kind="warn" text=${rec.error} fix="Make sure audio is open and nothing plays, then record again." />` : null}
    ${rn ? null : html`<${Msg} kind="warn" text="No room-noise reference yet." fix="SNR displays fall back to the measurement's own noise estimate. Record it once the room is quiet." />`}
  </${Section}>`;
}

// ---------------------------------------------------------------------------------------------------- view

function SetupMain() {
  const st = useStore(setupStatus);
  const ready = useStore(readyToMeasure);
  return html`<div class="setup">
    <${DevicesSection} status=${st.devices} />
    <${ChannelMapSection} status=${st.channels} />
    <${MicSection} status=${st.mic} />
    <${SafetySection} status=${st.safety} />
    <${NoiseSection} status=${st.noise} />
    <div class="setup-footer">
      ${ready && (st.mic !== 'ok' || st.noise !== 'ok') ? html`<span class="dim small">${[st.mic !== 'ok' && 'no calibration', st.noise !== 'ok' && 'no room noise'].filter(Boolean).join(' · ')} — you can measure anyway.</span>` : null}
      <${Button} kind="primary" tip="ctl.ready-to-measure" testid="ready-to-measure"
        disabled=${ready ? false : 'Finish sections 1, 2 and 4 first (devices, speakers & routing, safety check).'}
        onClick=${() => { location.hash = '#/measure'; }}>Ready to measure →</${Button}>
    </div>
  </div>`;
}

function SetupRail() {
  const st = useStore(setupStatus);
  const items = [['devices', 'Audio devices'], ['channels', 'Speakers & routing'], ['mic', 'Microphone & calibration'], ['safety', 'Safety & level'], ['noise', 'Room noise']];
  const glyph = { ok: '✓', warn: '!', error: '✕', none: '—' };
  return html`<div class="section-title">Setup</div>
    <nav class="rail-list">${items.map(([id, t], i) => html`<a class="rail-item" href=${`#/setup`} data-tip="ctl.setup-jump"
      onClick=${(e) => { e.preventDefault(); setUi({ disclosures: { ...store.get().ui.disclosures, [`setup.${id}`]: true } }); setTimeout(() => document.getElementById(`setup-${id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 0); }}>
      <span class="num dim">${i + 1}</span><span class="t">${t}</span><span class=${`badge ${st[id] === 'none' ? '' : st[id]}`}>${glyph[st[id]]}</span></a>`)}</nav>`;
}

function SetupInspector() {
  const a = useStore((s) => s.audio);
  const info = a.openInfo, st = info?.inputSettings || {};
  const yesNo = (v) => (v === false ? 'off ✓' : v === true ? 'ON ✕' : '—');
  return html`<div class="section-title">System facts</div>
    <${KV} k="Sample rate" v=${info ? `${int(info.sampleRate)} Hz` : '—'} tip="term.sample-rate" value=${info ? sourceLine('sampleRate', { value: `${int(info.sampleRate)} Hz` }) : undefined} />
    <${KV} k="Base latency" v=${info ? fmtMs(info.baseLatencyS * 1000) : '—'} tip="term.base-latency" value=${info ? sourceLine('baseLatency', { value: `${num(info.baseLatencyS * 1000, 3)} ms`, vars: { frames: Math.round(info.baseLatencyS * info.sampleRate), rate: `${int(info.sampleRate)} Hz` } }) : undefined} />
    <${KV} k="Output latency" v=${info && info.outputLatencyS !== undefined ? fmtMs(info.outputLatencyS * 1000) : '—'} tip="term.output-latency" value=${info && info.outputLatencyS !== undefined ? sourceLine('outputLatency', { value: `${num(info.outputLatencyS * 1000, 3)} ms` }) : undefined} />
    <${KV} k="Output channels" v=${info ? String(info.maxOutChannels) : '—'} tip="term.discrete-channel" value=${info ? sourceLine('outputChannels', { value: `${info.maxOutChannels} output channels` }) : undefined} />
    <div class="section-title">Input track</div>
    <${KV} k="Echo cancellation" v=${yesNo(st.echoCancellation)} tip="term.input-processing" value=${info ? sourceLine('inputProcessing') : undefined} />
    <${KV} k="Noise suppression" v=${yesNo(st.noiseSuppression)} tip="term.input-processing" value=${info ? sourceLine('inputProcessing') : undefined} />
    <${KV} k="Auto gain" v=${yesNo(st.autoGainControl)} tip="term.input-processing" value=${info ? sourceLine('inputProcessing') : undefined} />
    <${KV} k="Track channels" v=${st.channelCount ?? '—'} tip="term.input-processing" value=${info ? sourceLine('inputProcessing', { value: st.channelCount != null ? `${st.channelCount} channel${st.channelCount === 1 ? '' : 's'}` : null }) : undefined} />
    <div class="section-title">Safety</div>
    <${KV} k="Policy" v=${policyLabel(a.governor.policy)} tip="term.hard-cap" />
    <${KV} k="Cap" v=${`${num(a.governor.capDbfs, 1)} dBFS`} tip="term.hard-cap" />
    <${KV} k="Output enabled" v=${a.governor.armed ? 'yes ✓' : 'no'} tip="ctl.safety-check" />
    <${KV} k="Audio path" v=${a.adapterKind === 'mock' ? 'UI mock (no sound)' : a.adapterKind} tip="status.engine" value=${sourceLine('audioPath', { value: a.adapterKind })} />`;
}

export function SetupView() {
  return { rail: html`<${SetupRail} />`, main: html`<${SetupMain} />`, inspector: html`<${SetupInspector} />` };
}
