// Step 5 — Export (ux-spec §1.8): filter zips per variant (cut-only valid only), required sub-feed choice (AE), layout,
// metadata preview, session file export/import. Exports never run while output plays (architecture §6).
import { html } from '../html.js';
import { useState, useMemo } from 'preact/hooks';
import { useStore, services, store, toast, download } from '../context.js';
import { Button, Empty, Msg } from '../components/ui.js';
import { buildFilterZip, buildMeta, planFiles, SUB_FEED, SAFETY_NOTE } from '../../store/index.js';
import { APP_VERSION } from '../services/session.js';
import { int, bytes, ms as fmtMs } from '../format.js';

const plain = (k, v) => (ArrayBuffer.isView(v) ? `[${v.length} values]` : v);

function exportCtx(st) {
  const s = st.session;
  return { session: s, measurements: Object.values(st.measurements), micCal: st.micCal && st.micCal.id === s.setup.micCalId ? st.micCal : null };
}

export function ExportView() {
  return { rail: null, main: html`<${ExportMain} />`, inspector: null };
}

function ExportMain() {
  const st = useStore((s) => s);
  const playing = !!(st.audio.playing || st.audio.countdown);
  const designs = (st.session.designIds || []).map((id) => st.designs[id]).filter((d) => d && d.result);
  const valid = designs.filter((d) => d.result.checks?.cutOnlyPass);
  const [sel, setSel] = useState(() => new Set(valid.map((d) => d.id)));
  const [layout, setLayout] = useState('tops-sub');
  const [subFeed, setSubFeed] = useState(null);           // required choice, never pre-selected (AE / QE)
  const [preview, setPreview] = useState(valid[0]?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const hasSub = st.session.setup.channels.some((c) => c.kind === 'sub');
  const rate = st.session.setup.sampleRate || 48000;
  const ctx = exportCtx(st);
  const plans = useMemo(() => Object.fromEntries(valid.map((d) => {
    try { return [d.id, { ok: true, ...planFiles(d, { layout }) }]; } catch (e) { return [d.id, { ok: false, error: e.message }]; }
  })), [valid.map((d) => d.id).join(','), layout]);
  const meta = useMemo(() => {
    const d = valid.find((x) => x.id === preview);
    if (!d || (hasSub && !subFeed) || !plans[d.id]?.ok) return null;
    try { return buildMeta(d, { ...ctx, layout, subFeed, appVersion: APP_VERSION }); } catch { return null; }
  }, [preview, layout, subFeed, valid.length]);

  if (!designs.length || !valid.length) {
    return html`<${Empty} icon="⇩" line="No variant passes the cut-only check yet."
      action=${html`<${Button} kind="primary" tip="nav.design" onClick=${() => { location.hash = '#/design'; }}>Go to Design</${Button}>`} />`;
  }
  const chosen = valid.filter((d) => sel.has(d.id));
  const why = playing ? 'Stop the output first: exports never run while sound is playing.'
    : !chosen.length ? 'Select at least one variant.'
      : hasSub && !subFeed ? 'Choose how your playback system feeds the sub first.'
        : chosen.some((d) => !plans[d.id]?.ok) ? 'One selected variant does not fit this layout; use “One file per channel”.' : false;
  const go = async () => {
    setBusy(true); setErr(null);
    try {
      for (const d of chosen) {
        const { blob, name, files } = await buildFilterZip(d, { ...ctx, layout, subFeed, appVersion: APP_VERSION });
        download(blob, name);
        toast(`Saved ${name} (${files.length} files, ${bytes(blob.size)})`);
      }
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  return html`<div class="export">
    <section class="card export-left">
      <h2 class="card-title">Filter sets</h2>
      <div class="variant-checks">${designs.map((d) => {
        const ok = d.result.checks?.cutOnlyPass, plan = plans[d.id];
        return html`<div class=${`exp-variant${ok ? '' : ' disabled'}`} key=${d.id}>
          <label data-tip=${ok ? 'term.variant' : 'term.cut-only'} data-tip-reason=${ok ? undefined : 'Export is blocked: this variant does not pass the cut-only check.'}>
            <input type="checkbox" checked=${ok && sel.has(d.id)} aria-disabled=${ok ? undefined : 'true'} data-testid=${`export-${d.template}`}
              onClick=${(e) => { if (!ok) e.preventDefault(); }} onChange=${(e) => { const n = new Set(sel); if (e.target.checked) n.add(d.id); else n.delete(d.id); setSel(n); setPreview(d.id); }} />
            <b>${d.label}</b> <span class="dim small" data-tip="metric.latency">· latency ${fmtMs(d.result.latencyMaxMs ?? 0)}</span></label>
          ${plan?.ok ? html`<ul class="files mono small">${plan.files.map((f) => html`<li>${f.name} <span class="dim">(${f.filters.length === 1 ? 'mono' : `${f.filters.length} ch: ${f.filters.map((x) => x.role).join(', ')}`}, ${int(f.filters[0].lengthSamples)} taps)</span></li>`)}
            <li>meta.json</li><li>README.txt</li></ul>
            <div class="dim small mono">→ einmessen_${(st.session.name || 'session').replace(/[^A-Za-z0-9._-]+/g, '_')}_${plan.variant}.zip</div>` : ok ? html`<${Msg} kind="warn" text=${plan?.error} />` : null}
        </div>`;
      })}</div>
      <div class="exp-row"><span class="lbl" data-tip="ctl.export-layout" tabindex="0">Layout</span>
        <div class="segmented" role="group" aria-label="Layout">
          <button type="button" aria-pressed=${layout === 'tops-sub'} data-tip="ctl.export-layout" onClick=${() => setLayout('tops-sub')}>Tops stereo + Sub mono</button>
          <button type="button" aria-pressed=${layout === 'per-channel'} data-tip="ctl.export-layout" onClick=${() => setLayout('per-channel')}>One file per channel</button>
        </div></div>
      ${hasSub ? html`<div class="exp-row sub-feed" role="radiogroup" aria-label="Sub feed" data-testid="sub-feed">
        <span class="lbl" data-tip="ctl.sub-feed" tabindex="0">Your system feeds the sub with</span>
        ${Object.entries(SUB_FEED).map(([k, v]) => html`<label class="radio" data-tip="ctl.sub-feed" data-tip-value=${v.reason}>
          <input type="radio" name="subfeed" checked=${subFeed === k} onChange=${() => setSubFeed(k)} data-testid=${`sub-feed-${k}`} /> ${v.label}
          <span class="dim small">${k === 'average' ? '→ +6.02 dB on the sub' : '→ no extra sub gain'}</span></label>`)}
        ${!subFeed ? html`<span class="warn-glyph small">! required</span>` : null}</div>` : null}
      <div class="exp-row"><span class="lbl" data-tip="term.wav-float" tabindex="0">Format</span>
        <span class="mono">WAV · ${(rate / 1000).toLocaleString('en', { maximumFractionDigits: 1 })} kHz · 32-bit float</span>
        <span class="dim small">Your playback system must run at ${(rate / 1000).toLocaleString('en', { maximumFractionDigits: 1 })} kHz.</span></div>
      ${err ? html`<${Msg} kind="error" text=${err} />` : null}
      <div class="exp-actions">
        <${Button} kind="primary" tip="ctl.export-filters" disabled=${why || (busy ? 'Exporting…' : false)} onClick=${go} testid="download-filters">Download selected (.zip)</${Button}>
        <${Button} tip="ctl.export-session" disabled=${playing ? 'Stop the output first: exports never run while sound is playing.' : false} onClick=${() => services.session.exportFile()} testid="download-session">Download session file (.einmessen.zip)</${Button}>
        <${Button} tip="ctl.send-mugge" disabled="Needs the mugge adapter (F-037). Not available yet.">Send to mugge</${Button}>
      </div>
    </section>
    <section class="card export-right">
      <div class="exp-row"><h2 class="card-title" data-tip="term.metadata" tabindex="0">Metadata preview</h2>
        <select class="select slim" value=${preview} onChange=${(e) => setPreview(e.target.value)} aria-label="Variant to preview" data-tip="term.metadata">
          ${valid.map((d) => html`<option value=${d.id}>${d.label}</option>`)}</select></div>
      <p class="note small">Gains in the metadata are proposals for the target system; they're not applied inside the WAV.</p>
      <p class="note small warn-text">${SAFETY_NOTE}</p>
      ${meta ? html`<pre class="meta-preview mono small" data-testid="meta-preview">${JSON.stringify({ ...meta, params: '…full design parameters…' }, plain, 2)}</pre>`
        : html`<p class="dim small">${hasSub && !subFeed ? 'Choose the sub feed to see the gains statement.' : 'Select a variant.'}</p>`}
    </section>
  </div>`;
}
