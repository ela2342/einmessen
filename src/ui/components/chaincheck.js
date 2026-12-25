// D-056 step (b), ux-spec v1.61 §5.6, AD OA-1…OA-6: the operator's "I have just checked the amplifier chain", shown next to
// a start only while that start's program goes above the attestation level (−35 dBFS). It is the ONLY place in src/ui
// that calls governor.attestChain. Never pre-ticked or persisted (the countdown follows the governor's own event), never
// reachable by a key or a bulk action. Agents never click it (CLAUDE.md): automated runs attest through the chain-check file.
import { html } from '../html.js';
import { useEffect, useState } from 'preact/hooks';
import { useStore, services, store } from '../context.js';
import { setIn } from '../state/store.js';
import { sequenceText } from '../services/audio.js';   // US-020

const left = (cc) => Math.max(0, Math.ceil((cc.atMs + 60000 - Date.now()) / 1000));


/** outs: the outputs the start plays (their effective levels decide); level: an explicit program level instead. */
export function ChainCheck({ outs = null, level = null, testid = 'chain-checked', scope = null }) {
  const cc = useStore((s) => s.audio.chainCheck);
  const note = useStore((s) => s.audio.chainCheckNote);
  useStore((s) => `${s.audio.governor.armed}|${s.session?.setup?.levelDbfsRms}|${(s.session?.setup?.channels || []).map((c) => c.trimDb).join(',')}|${s.audio.sequenceTick || 0}`);
  const [, tick] = useState(0);
  const seq = services.audio && services.audio.sequenceAttestation ? services.audio.sequenceAttestation() : null;
  useEffect(() => { if (!cc && !seq) return undefined; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [cc, !!seq]);
  const a = services.audio;
  const lv = Number.isFinite(level) ? level : a && a.maxLevel ? a.maxLevel(outs || []) : null;
  if (!a || !a.needsAttestation || !a.needsAttestation(lv) || !store.get().audio.governor.armed) return null;
  const gov = a.adapter && a.adapter.raw && a.adapter.raw.governor;
  if (!gov || typeof gov.attestChain !== 'function') return null;
  const covered = seq && (outs && outs.length ? outs.every((o) => seq.outs.includes(o)) : true);
  if (covered) return html`<span class="chain-check ok small" data-testid=${`${testid}-sequence`} data-tip="ctl.chain-checked" tabindex="0">${sequenceText(seq)}</span>`;
  if (cc && left(cc) > 0) return html`<span class="chain-check ok small" data-testid=${`${testid}-valid`} data-tip="ctl.chain-checked" tabindex="0">✓ chain checked · <span class="num">${left(cc)}</span> s</span>`;
  const fail = (e) => store.set((s) => setIn(s, ['ui', 'banner'], { kind: 'error', text: `The chain check couldn't be recorded: ${e.message}` }));
  const onClick = () => { try { gov.attestChain({ source: 'operator', verdict: 'GO', ...(scope ? { scope } : {}) }); } catch (e) { fail(e); } };   // qe-allow-operator-attest: the operator's own click on this control, nothing else (OA-1/OA-2)
  return html`<span class="chain-check">
    <button type="button" class="btn small" data-tip="ctl.chain-checked" data-testid=${testid} onClick=${onClick}>I have just checked the amplifier chain</button>
    ${note === 'cancelled' ? html`<span class="dim small" data-testid=${`${testid}-cancelled`}>chain check cancelled</span>` : null}</span>`;
}

/**
 * The sequence pause (ux-spec v1.62 §5.6, OA-5/OA-6): names what starts next; Continue only with a fresh check; Cancel or
 * STOP ends the sequence. Never a "for the whole sequence" option, never an automatic continue.
 */
export function ChainPause() {
  const p = useStore((s) => s.audio.chainPause);
  const cc = useStore((s) => s.audio.chainCheck);
  if (!p) return null;
  const a = services.audio;
  const lv = `${Number(p.levelDbfs).toFixed(1).replace('-', '−')}`;
  return html`<div class="chain-pause" role="dialog" aria-label="Chain check before the next program" data-testid="chain-pause">
    <div>Next: ${p.driver} on output ${p.out}, up to <span class="num">${lv}</span> dBFS (above −35 dBFS). Check the chain, then continue.</div>
    <div class="row"><${ChainCheck} level=${p.levelDbfs} testid="chain-pause-check" scope=${p.scope || null} />
      <button type="button" class="btn primary small" data-tip="term.chain-attestation" data-testid="chain-pause-continue" aria-disabled=${cc ? undefined : 'true'}
        data-tip-reason=${cc ? undefined : 'Click “I have just checked the amplifier chain” first.'} onClick=${() => { if (cc) a.continueChainPause(); }}>Continue</button>
      <button type="button" class="btn quiet small" data-tip="term.chain-attestation" data-testid="chain-pause-cancel" onClick=${() => a.cancelChainPause()}>Cancel</button></div>
  </div>`;
}
