// Step 5 — Export (ux-spec §1.8, architecture §6 v1.1): filter zips per variant (cut-only valid only), layout per group /
// per driver, required feed choice for shared drivers (no default), metadata preview as a key list with tooltips,
// gains statement in the inspector, session file. Exports never run while output plays. Export records (§13.4).
import { html } from '../html.js';
import { sourceLine } from '../sourceline.js';   // ux-spec §3.9.1/§3.9.2
import { useState, useMemo, useEffect } from 'preact/hooks';
import { useStore, services, store, toast, download } from '../context.js';
import { Button, Empty, Msg } from '../components/ui.js';
import { buildFilterZip, buildMeta, planFiles, sharedDrivers, gainsStatement, SUB_FEED, SAFETY_NOTE } from '../../store/index.js';
import { APP_VERSION, gitInfo } from '../version.js';   // architecture §6 provenance
import { int, bytes, ms as fmtMs, num } from '../format.js';

const plain = (k, v) => (ArrayBuffer.isView(v) ? `[${v.length} values]` : v);

/** Tooltip key per metadata key (UX E2). */
const META_TIPS = { latencyMs: 'metric.latency', latencyMaxMs: 'metric.latency', preDelaySamples: 'term.pre-delay', extraDelaySamples: 'term.sub-align',
  sampleRate: 'term.sample-rate', files: 'Files and their channels', gains: 'term.gains-statement', playbackMustProvide: 'term.playback-must-provide',
  checks: 'Checks einmessen ran on the filters', alignment: 'Sub delay and polarity', micCal: 'Mic calibration file', measurements: 'term.spatial-average', preRinging: 'Pre-ringing figures',
  params: 'term.variant', weighting: 'How the positions were weighted', designFingerprint: 'Fingerprint of these files (tells exports apart)', topology: 'term.route', template: 'Template it started from',
  allowUncalibrated: 'term.uncalibrated', conditions: 'What your playback system must do', safetyNote: 'term.hard-cap' };

/**
 * ux-spec v1.71 §3.10 (9): metadata keys shown as "Human label (key)".
 */
export const META_LABELS = {
  format: 'Metadata format', formatVersion: 'Format version', generator: 'Made with (einmessen and engine versions)', variant: 'Variant (internal id)', label: 'Variant name',
  template: 'Template', createdAt: 'Exported at', designedAt: 'Designed at', session: 'Session', sampleRate: 'Sample rate, Hz',
  designFingerprint: 'Fingerprint of this filter set', latencyMs: 'Latency per driver, ms', latencyMaxMs: 'Largest latency, ms', files: 'Files',
  topology: 'Speakers and outputs', routingSource: 'Where the routing comes from', gains: 'Gains statement', notes: 'Notes',
  conditions: 'Conditions for your playback system', safetyNote: 'Safety note', alignment: 'Sub alignment', checks: 'Checks',
  preRinging: 'Pre-ringing', weighting: 'Position weighting', micCal: 'Mic calibration', allowUncalibrated: 'Designed without a cal file',
  measurements: 'Measurements used', warnings: 'Warnings',
  preDelaySamples: "Pre-delay in samples, = the filter's latency", extraDelaySamples: 'Extra delay in samples (alignment)', lengthSamples: 'Filter length in taps',
};
const metaKey = (k) => (META_LABELS[k] ? `${META_LABELS[k]} (${k})` : k);

const exportUi = { layout: 'group', subFeed: null };   // shared between main + inspector (view-local, not persisted)
const setExportUi = (p) => { Object.assign(exportUi, p); store.set((s) => ({ ...s, ui: { ...s.ui, exportTick: (s.ui.exportTick || 0) + 1 } })); };

function ctxOf(st) {
  const s = st.session;
  return { session: s, measurements: Object.values(st.measurements), micCal: st.micCal && st.micCal.id === s.setup.micCalId ? st.micCal : null };
}

const fmtScalar = (v) => (v === null || v === undefined ? '—' : typeof v === 'number' ? num(v, Number.isInteger(v) ? 0 : 3) : typeof v === 'boolean' ? String(v) : String(v));
const isObjLike = (v) => v !== null && typeof v === 'object' && !ArrayBuffer.isView(v);

/** UX S3: objects/arrays expand into an indented sub-list (click), scalars inline. */
function MetaValue({ v, depth = 0 }) {
  if (!isObjLike(v)) return ArrayBuffer.isView(v) ? html`<span class="dim">${v.length} values</span>` : html`<span>${fmtScalar(v)}</span>`;
  const entries = Array.isArray(v) ? v.map((x, i) => [String(i), x]) : Object.entries(v);
  if (!entries.length) return html`<span class="dim">${Array.isArray(v) ? '0 items' : '{}'}</span>`;
  const summary = Array.isArray(v) ? `${entries.length} item${entries.length === 1 ? '' : 's'}` : `{ ${entries.slice(0, 3).map(([k]) => k).join(', ')}${entries.length > 3 ? ', …' : ''} }`;
  if (depth > 3) return html`<span class="dim">${summary}</span>`;
  return html`<${MetaSub} summary=${summary} entries=${entries} depth=${depth} />`;
}

/** Collapsed by default; children render only when open (nothing hidden leaks into the accessibility tree). */
function MetaSub({ summary, entries, depth }) {
  const [open, setOpen] = useState(false);
  return html`<div class="meta-sub">
    <button type="button" class="meta-toggle" aria-expanded=${open} data-tip="term.metadata" onClick=${() => setOpen(!open)}><span aria-hidden="true">${open ? '▾' : '▸'}</span> ${summary}</button>
    ${open ? html`<dl class="meta-kv">${entries.slice(0, 50).map(([k, x]) => html`<dt>${metaKey(k)}</dt><dd><${MetaValue} v=${x} depth=${depth + 1} /></dd>`)}</dl>` : null}
  </div>`;
}

function MetaList({ meta, pending }) {
  const [raw, setRaw] = useState(false);
  // driver names for the per-driver maps (latencyMs keys are driver ids)
  const names = {};
  for (const f of meta.files || []) for (const c of f.channels || []) names[c.driverId] = c.driverName;
  const computed = (k) => pending && (k === 'designFingerprint');
  return html`<div class="meta-list">
    <label class="small" data-tip="term.metadata"><input type="checkbox" checked=${raw} onChange=${(e) => setRaw(e.target.checked)} /> Raw JSON</label>
    ${raw ? html`<pre class="meta-preview mono small" data-testid="meta-preview">${JSON.stringify({ ...meta, params: '…full design parameters…' }, plain, 2)}</pre>`
      : html`<dl class="meta-kv mono small" data-testid="meta-preview">${Object.entries(meta).filter(([k]) => k !== 'params').map(([k, v]) => html`
        <dt data-tip=${META_TIPS[k] || 'term.metadata'} tabindex="0">${metaKey(k)}</dt><dd>${computed(k) ? html`<span class="dim">computing…</span>`
          : k === 'files' ? v.map((f) => html`<div>${f.name} <span class="dim">· ${f.channels.map((c) => `ch${c.index} ${c.driverName}`).join(', ')} · ${int(f.lengthSamples)} taps${f.sha256 ? ` · sha256 ${f.sha256.slice(0, 12)}…` : pending ? ' · sha256 computing…' : ''}</span></div>`)
          : k === 'latencyMs' && isObjLike(v) ? Object.entries(v).map(([d, x]) => html`<span>${names[d] || `driver ${d}`} ${fmtMs(x)}${'  '}</span>`)
          : html`<${MetaValue} v=${v} />`}</dd>`)}</dl>`}
  </div>`;
}

function ExportMain() {
  const st = useStore((s) => s);
  const playing = !!(st.audio.playing || st.audio.countdown);
  const designs = (st.session.designIds || []).map((id) => st.designs[id]).filter((d) => d && d.result);
  const valid = designs.filter((d) => d.result.checks?.cutOnlyPass);
  const [sel, setSel] = useState(() => new Set(valid.map((d) => d.id)));
  const [preview, setPreview] = useState(valid[0]?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const { layout, subFeed } = exportUi;
  const rate = st.session.setup.sampleRate || 48000;
  const ctx = ctxOf(st);
  const shared = valid.length ? sharedDrivers(valid[0], st.session) : [];
  const plans = useMemo(() => Object.fromEntries(valid.map((d) => {
    try { return [d.id, { ok: true, ...planFiles(d, { layout, session: st.session }) }]; } catch (e) { return [d.id, { ok: false, error: e.message }]; }
  })), [valid.map((d) => d.id).join(','), layout, JSON.stringify(st.session.setup.channels)]);
  const meta = useMemo(() => {
    const d = valid.find((x) => x.id === preview);
    if (!d || (shared.length && !subFeed) || !plans[d.id]?.ok) return null;
    try { return buildMeta(d, { ...ctx, layout, subFeed, appVersion: APP_VERSION }); } catch { return null; }
  }, [preview, layout, subFeed, valid.length, plans]);
  // the full meta (file sha256s + designFingerprint) needs the WAV bytes: computed in the background, exactly as at download
  const [full, setFull] = useState(null);
  useEffect(() => {
    setFull(null);
    const d = valid.find((x) => x.id === preview);
    if (!meta || !d) return undefined;
    let on = true;
    const t = setTimeout(() => {
      buildFilterZip(d, { ...ctx, layout, subFeed, appVersion: APP_VERSION, newId: () => 'preview' })
        .then((x) => { if (on) setFull(x.meta); }).catch(() => {});
    }, 150);
    return () => { on = false; clearTimeout(t); };
  }, [meta]);

  if (!designs.length || !valid.length) {
    return html`<${Empty} icon="⇩" line="No variant passes the cut-only check yet."
      action=${html`<${Button} kind="primary" tip="nav.design" onClick=${() => { location.hash = '#/design'; }}>Go to Design</${Button}>`} />`;
  }
  const chosen = valid.filter((d) => sel.has(d.id));
  const why = playing ? 'Stop the output first: exports never run while sound is playing.'
    : !chosen.length ? 'Select at least one variant.'
      : shared.length && !subFeed ? `Choose how your playback system feeds ${shared.map((d) => d.driverName).join(', ')} first.`
        : chosen.some((d) => !plans[d.id]?.ok) ? 'One selected variant can\'t be written with this layout (see the message below it).' : false;
  const go = async () => {
    setBusy(true); setErr(null);
    try {
      for (const d of chosen) {
        const { blob, name, files, record } = await buildFilterZip(d, { ...ctx, layout, subFeed, appVersion: APP_VERSION, ...(await gitInfo()) });
        download(blob, name);
        if (services.db) await services.db.exports.put(record);   // export record (architecture §13.4)
        store.set((s) => ({ ...s, ui: { ...s.ui, exportTick: (s.ui.exportTick || 0) + 1 } }));   // dashboard export line refreshes
        toast(`Saved ${name} (${files.length} files, ${bytes(blob.size)})`);
      }
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const kHz = (rate / 1000).toLocaleString('en', { maximumFractionDigits: 1 });
  return html`<div class="export">
    <section class="card export-left">
      <h2 class="card-title">Filter sets</h2>
      <div class="variant-checks">${designs.map((d) => {
        const ok = d.result.checks?.cutOnlyPass, plan = plans[d.id];
        return html`<div class=${`exp-variant${ok ? '' : ' disabled'}`} key=${d.id}>
          <label data-tip=${ok ? 'term.variant' : 'term.cut-only'} data-tip-reason=${ok ? undefined : 'Export is blocked: this variant does not pass the cut-only check.'}>
            <input type="checkbox" checked=${ok && sel.has(d.id)} aria-disabled=${ok ? undefined : 'true'} data-testid=${`export-${d.template}`}
              onClick=${(e) => { if (!ok) e.preventDefault(); }} onChange=${(e) => { const n = new Set(sel); if (e.target.checked) n.add(d.id); else n.delete(d.id); setSel(n); setPreview(d.id); }} />
            <b>${d.label}</b> <span class="dim small" data-tip="metric.latency" data-tip-value=${sourceLine('latency', { value: `${num(d.result.latencyMaxMs ?? 0, 3)} ms (largest)` })}>· latency ${fmtMs(d.result.latencyMaxMs ?? 0)}</span></label>
          ${plan?.ok ? html`<ul class="files mono small">${plan.files.map((f) => html`<li data-tip="term.wav-float" tabindex="0" data-tip-value=${sourceLine('taps', { value: `${f.name}: ${int(f.drivers[0].f.lengthSamples)} taps` })}>${f.name} <span class="dim">(${f.drivers.length === 1 ? 'mono' : `${f.drivers.length} ch: ${f.drivers.map((x) => x.driverName).join(', ')}`}, ${int(f.drivers[0].f.lengthSamples)} taps)</span></li>`)}
            <li>meta.json</li><li>README.txt</li></ul>` : ok ? html`<${Msg} kind="error" text=${plan?.error} />` : null}
        </div>`;
      })}</div>
      <div class="exp-row"><span class="lbl" data-tip="ctl.export-layout" tabindex="0">Layout</span>
        <div class="segmented" role="group" aria-label="Layout">
          <button type="button" aria-pressed=${layout === 'group'} data-tip="ctl.export-layout" onClick=${() => setExportUi({ layout: 'group' })}>One file per group</button>
          <button type="button" aria-pressed=${layout === 'per-driver'} data-tip="ctl.export-layout" onClick=${() => setExportUi({ layout: 'per-driver' })}>One mono file per driver</button>
        </div></div>
      ${shared.length ? html`<div class="exp-row sub-feed" role="radiogroup" aria-label="Shared driver feed" data-testid="sub-feed">
        <span class="lbl" data-tip="ctl.sub-feed" tabindex="0">Your system feeds ${shared.map((d) => d.driverName).join(', ')} with</span>
        ${Object.entries(SUB_FEED).map(([k, v]) => html`<label class="radio" data-tip="ctl.sub-feed" data-tip-value=${k === 'average' ? 'e.g. a DAW summing stereo to a mono output: the filters assume the sum, so this adds +6.02 dB for 2 inputs.' : 'The filters assume the sum: no extra gain.'}>
          <input type="radio" name="subfeed" checked=${subFeed === k} onChange=${() => setExportUi({ subFeed: k })} data-testid=${`sub-feed-${k}`} /> ${v.label}</label>`)}
        ${!subFeed ? html`<span class="warn-glyph small">! required</span>` : null}
        <details class="small how" data-testid="sub-feed-how"><summary data-tip="ctl.sub-feed">? How do I find out?</summary>Look at how your DAW, mixer or processor sends L and R to the sub's output. Both at full level into one bus = Sum. Each at half level, or a “mono (L+R)/2” setting = Average. Not sure? Choose Sum, load the filters and run Verify: a sub about 6 dB too quiet usually means your system averages (about 3 dB means a −3 dB pan law: add +3.01 dB).</details></div>` : null}
      <div class="exp-row"><span class="lbl" data-tip="term.wav-float" tabindex="0">Format</span>
        <span class="mono">WAV · ${kHz} kHz · 32-bit float</span>
        <span class="dim small">Your playback system must run at ${kHz} kHz.</span></div>
      ${err ? html`<${Msg} kind="error" text=${err} />` : null}
      <div class="exp-actions">
        <${Button} kind="primary" tip="ctl.export-filters" disabled=${why || (busy ? 'Exporting…' : false)} onClick=${go} testid="download-filters">Download selected (.zip)</${Button}>
        <${Button} tip="ctl.export-session" disabled=${playing ? 'Stop the output first: exports never run while sound is playing.' : false} onClick=${() => services.session.exportFile()} testid="download-session">Download session file (.einmessen.zip)</${Button}>
      </div>
    </section>
    <section class="card export-right">
      <div class="exp-row"><h2 class="card-title" data-tip="term.metadata" tabindex="0">Metadata preview</h2>
        <select class="select slim" value=${preview} onChange=${(e) => setPreview(e.target.value)} aria-label="Variant to preview" data-tip="term.metadata">
          ${valid.map((d) => html`<option value=${d.id}>${d.label}</option>`)}</select></div>
      <p class="note small">Gains in the metadata are proposals for the target system; they're not applied inside the WAV.</p>
      <p class="note small warn-text">${SAFETY_NOTE}</p>
      ${meta ? html`<${MetaList} meta=${full || meta} pending=${!full} />` : html`<p class="dim small">${shared.length && !subFeed ? 'Choose the feed of the shared driver to see the gains statement.' : 'Select a variant.'}</p>`}
    </section>
  </div>`;
}

/** Inspector: the gains statement as two lists (UX E3). */
function ExportInspector() {
  const st = useStore((s) => s);
  const d = (st.session.designIds || []).map((id) => st.designs[id]).find((x) => x?.result?.checks?.cutOnlyPass);
  if (!d) return html`<div class="section-title">Gains</div><div class="panel-pad dim small">No exportable variant.</div>`;
  let g = null;
  try { g = gainsStatement(d, st.session, { subFeed: exportUi.subFeed }); } catch (e) { return html`<div class="section-title">Gains</div><div class="panel-pad small">${e.message}</div>`; }
  return html`<div class="section-title" data-tip="term.gains-statement" tabindex="0">Contained in the files</div>
    <div class="panel-pad small">${g.carriedByFiles.note}${g.carriedByFiles.cutOnlyTrimDb ? ` Cut-only trim ${num(g.carriedByFiles.cutOnlyTrimDb, 2)} dB.` : ''}</div>
    <div class="section-title" data-tip="term.playback-must-provide" tabindex="0">Your playback system must provide</div>
    <ul class="gains-list small">${g.playbackMustProvide.map((x) => html`<li><span class="dim">${x.kind}</span> ${x.text}${x.gainDb ? html` <b class="num">${num(x.gainDb, 2, { sign: true })} dB</b>` : ''}</li>`)}</ul>`;
}

export function ExportView() {
  return { rail: null, main: html`<${ExportMain} />`, inspector: html`<${ExportInspector} />` };
}
