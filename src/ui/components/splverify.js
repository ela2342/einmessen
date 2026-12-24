// E-80 SPL verification dialog (ux-spec §10.2.1, D-052/D-053): "Verify against REW…" (two rounds, the owner types REW's
// LCeq) and "Calibrate…" (94/114 dB acoustic calibrator, nothing plays). Only the owner's own reading can mark SPL as
// verified; the dialog never fills a value in. Every playback is the normal 30 s level check (governor, cap, ramp, STOP);
// the dialog adds no playback path. Cancel at any step leaves the ≈ state unchanged.

import { html } from '../html.js';
import { useState, useEffect, useRef } from 'preact/hooks';
import { useStore, services, store, setUi } from '../context.js';
import { Dialog } from './overlays.js';
import { Button } from './ui.js';
import { StartButton } from './safety.js';
import { onLiveSlm } from './dock.js';
import { engine } from '../services/engine.js';
import { num } from '../format.js';
import { rewVerdict, rewVerdictText, einForSigma, secondRoundLevelOk, buildSplVerification, linearityCheck, linearityText, calibratorToneHz, toneStable, CALIBRATOR_MIN_DBFS, SECOND_ROUND_DROP_DB } from '../state/splverify.js';

/** The latest live slm object (null until audio is open). */
function useLiveSlm() {
  const [slm, setSlm] = useState(null);
  useEffect(() => onLiveSlm((x) => setSlm(x)), []);
  return slm;
}
/** The latest live slm + RTA (the calibrator check needs the dominant band). */
function useLiveFrame() {
  const [f, setF] = useState({ slm: null, rta: null });
  useEffect(() => onLiveSlm((slm, rta) => setF({ slm, rta })), []);
  return f;
}

/** C-weighting + Slow while the dialog is open (REW's settings, §10.2.1 step 1); the previous setting comes back on close. */
function useCSlow() {
  useEffect(() => {
    const prev = store.get().ui.spl || null;
    setUi({ spl: { ...(prev || {}), weighting: 'C', time: 'S' } });
    return () => setUi({ spl: prev });
  }, []);
}

async function saveVerification(micCal, fields) {
  const a = store.get().audio;
  const label = a.openInfo?.inputLabel ?? null, channel = a.openInfo?.micChannel ?? 0;
  if (!label) throw new Error('Open audio with the measurement mic first.');
  const eng = await engine();
  const micGainDb = eng && eng.micGainFromLabel ? eng.micGainFromLabel(label) : null;
  const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `v-${Date.now()}`;
  const rec = buildSplVerification({ micCal, input: { label, channel }, micGainDb, id, ...fields });
  const next = { ...micCal, splVerified: rec };
  if (services.db) await services.db.micCals.put(next);
  store.set((s) => ({ ...s, micCal: next }));
  return rec;
}

export function SplVerifyDialog({ method = 'rew' }) {
  const micCal = useStore((s) => (s.micCal && s.session && s.micCal.id === s.session.setup.micCalId ? s.micCal : null));
  const close = () => setUi({ dialog: null });
  useCSlow();
  if (!micCal) {
    return html`<${Dialog} heading="SPL verification" onClose=${close} testid="spl-verify"><p>Load the mic's calibration file first (Setup → Microphone & calibration).</p></${Dialog}>`;
  }
  return method === 'calibrator' ? html`<${CalibratorFlow} micCal=${micCal} close=${close} />` : html`<${RewFlow} micCal=${micCal} close=${close} />`;
}

function RewFlow({ micCal, close }) {
  const slm = useLiveSlm();
  const a = useStore((s) => s.audio);
  const chans = useStore((s) => s.session?.setup?.channels || []);
  const [step, setStep] = useState('intro');   // intro → measure → done
  const [round, setRound] = useState(1);
  const [sigma, setSigma] = useState(1);        // the Sens Factor sign under test (provisional +1)
  const [out, setOut] = useState(chans[0] ? chans[0].out : 0);
  const [rew, setRew] = useState('');
  const [results, setResults] = useState([]);   // [{ round, level, ein, rew, verdict }]
  const [note, setNote] = useState(null);
  const [saved, setSaved] = useState(null);
  const playing = a.playing && a.playing.kind === 'levelCheck' ? a.playing : null;
  const sf = micCal.sensFactorDb;
  const einRaw = slm && slm.spl && Number.isFinite(slm.spl.leq10sDb) ? slm.spl.leq10sDb : null;
  const ein = einRaw === null ? null : einForSigma(einRaw, { provisionalSigma: 1, sigma, sensFactorDb: sf });
  const partial = !slm || slm.leq10sPartial !== false;
  const first = results.find((r) => r.round === 1 && r.verdict.kind === 'pass');
  const levelOk = round === 1 || (playing && secondRoundLevelOk(first?.level, playing.levelDbfs));
  const rewNum = Number(String(rew).replace(',', '.').replace('−', '-'));
  const canCompare = !!playing && !partial && ein !== null && rew.trim() !== '' && Number.isFinite(rewNum) && levelOk;
  const soFar = playing && playing.startedAt ? Math.max(0, Math.floor((Date.now() - playing.startedAt) / 1000)) : 0;
  const why = !playing || partial ? `Play the pink noise and keep it playing: einmessen needs 10 s to compare (${soFar} s so far).`
    : !levelOk ? `Lower the level by at least ${SECOND_ROUND_DROP_DB} dB first.` : rew.trim() === '' || !Number.isFinite(rewNum) ? 'Type in the LCeq that REW shows first.' : false;
  const compare = () => {
    const verdict = rewVerdict({ einDb: ein, rewDb: rewNum, sigma, sensFactorDb: sf });
    setResults((rs) => [...rs, { round, level: playing.levelDbfs, ein, rew: rewNum, verdict }]);
    setRew('');
    if (verdict.kind === 'flip') { setSigma(verdict.sigma); setRound(1); setResults([]); setNote(rewVerdictText(verdict)); return; }
    if (verdict.kind === 'deviation') { setNote(rewVerdictText(verdict)); return; }
    if (round === 1) { setRound(2); setNote(`${rewVerdictText(verdict)} Now the second check, at a lower level: set the level at least ${SECOND_ROUND_DROP_DB} dB lower (to ${num(playing.levelDbfs - SECOND_ROUND_DROP_DB, 0)} dBFS or below), then play and compare again.`); return; }
    // AE E-80 step 5: both rounds passed; their Δ must also agree within 0.3 dB (linearity), else nothing is stored
    const lin = linearityCheck(first.verdict.delta, verdict.delta);
    if (!lin.ok) { setRound(1); setResults([]); setNote(linearityText(lin.d)); return; }
    setNote(rewVerdictText(verdict)); setStep('done');
  };
  const save = async () => { try { setSaved(await saveVerification(micCal, { method: 'rew', sigma })); } catch (e) { setNote(String(e.message || e)); } };
  const ch = chans.find((c) => c.out === out);
  const startWhy = services.audio.blockReason({ outs: [out], kind: 'levelCheck' });
  return html`<${Dialog} heading="Verify SPL against REW" wide onClose=${close} testid="spl-verify"
    footer=${html`<${Button} kind="quiet" tip="ctl.close-dialog" onClick=${close}>${saved ? 'Close' : 'Cancel'}</${Button}>
      ${step === 'done' && !saved ? html`<${Button} kind="primary" tip="ctl.spl-verify" testid="spl-verify-save" onClick=${save}>Save as verified</${Button}>` : null}`}>
    ${step === 'intro' ? html`<p>Start REW's SPL meter by hand: same mic, same cal file, C-weighting, Leq over 10 s.</p>
      <p class="dim small">While this dialog is open, einmessen's own meter shows C-weighting and the Leq over 10 s, like REW's LCeq. Nothing plays until you press the start button.</p>
      <div class="row"><${Button} kind="primary" tip="ctl.spl-verify" testid="spl-verify-next" onClick=${() => setStep('measure')}>Next</${Button}></div>`
    : html`<p class="small dim">Check ${round} of 2${sigma === -1 ? ' · with the corrected sign' : ''}</p>
      <p>einmessen plays pink noise by the normal rules (ramp, cap) for at least 20 s.</p>
      <div class="row">
        <label class="small">Speaker <select class="select" value=${String(out)} onChange=${(e) => setOut(Number(e.target.value))} data-tip="ctl.spl-verify" aria-label="Speaker for the check">
          ${chans.map((c) => html`<option value=${String(c.out)}>${c.name}</option>`)}</select></label>
        <${StartButton} kind="" tip="ctl.level-check" testid="spl-verify-play" chainOuts=${[out]} reason=${playing ? 'Playing.' : startWhy}
          label=${html`Play pink · ${ch ? ch.name : `out ${out + 1}`} · ${num(store.get().session?.setup?.levelDbfsRms, 0)} dBFS · 30 s`} run=${() => services.audio.start('levelCheck', out)} />
      </div>
      <div class="kv-block">
        <div><span class="dim" data-tip="term.slm-figure" tabindex="0">einmessen LCeq,10 s:</span> <span class="num" data-testid="spl-verify-ein">${ein === null ? '—' : num(ein, 1)}</span> ${ein === null ? '' : 'dB(C)'}${partial && playing ? html` <span class="dim small">(measuring…)</span>` : ''}</div>
        <label class="row"><span>Type in REW's LCeq over the same 10 s:</span>
          <span class="field numeric slim"><input type="text" inputmode="decimal" value=${rew} onInput=${(e) => setRew(e.target.value)} aria-label="REW LCeq in dB" data-tip="ctl.spl-verify" data-testid="spl-verify-rew" /><span class="unit">dB</span></span>
          <${Button} kind="primary small" tip="ctl.spl-verify" testid="spl-verify-compare" disabled=${canCompare ? false : why} onClick=${compare}>Compare</${Button}></label>
      </div>
      ${results.length ? html`<ul class="small" data-testid="spl-verify-results">${results.map((r) => html`<li>Check ${r.round} at <span class="num">${num(r.level, 0)}</span> dBFS: einmessen <span class="num">${num(r.ein, 1)}</span>, REW <span class="num">${num(r.rew, 1)}</span> dB(C) → ${rewVerdictText(r.verdict)}</li>`)}</ul>` : null}`}
    ${note ? html`<p class=${saved ? 'ok' : 'small'} role="status" data-testid="spl-verify-note">${saved ? `Saved: dB SPL (verified against REW, ±1 dB) · ${saved.createdAt.slice(0, 10)}` : note}</p>` : null}
  </${Dialog}>`;
}

function CalibratorFlow({ micCal, close }) {
  const { slm, rta } = useLiveFrame();
  const samples = useRef([]);
  const playing = useStore((s) => !!s.audio.playing || !!s.audio.countdown);
  const open = useStore((s) => s.audio.status === 'open');
  const [level, setLevel] = useState(94);
  const [startedAt, setStartedAt] = useState(null);
  const [res, setRes] = useState(null);          // { kDb, toneDbfs } | { error }
  const [saved, setSaved] = useState(null);
  const [, tick] = useState(0);
  const timer = useRef(0);
  useEffect(() => () => clearInterval(timer.current), []);
  const elapsed = startedAt ? (Date.now() - startedAt) / 1000 : 0;
  useEffect(() => {   // during the reading: collect the Slow level for the stability check (AE: ±0.2 dB over the 10 s)
    if (startedAt && !res && slm && Number.isFinite(slm.ls)) samples.current.push(slm.ls);
  }, [slm]);
  useEffect(() => {   // after 10 s of the tone: take LCeq,10 s in dBFS and compute K (engine calibratorK)
    if (!startedAt || res || elapsed < 10 || !slm || slm.leq10sPartial !== false) return;
    clearInterval(timer.current);
    const tone = slm.leq10sDbfs;
    // AE: only a real calibrator tone counts: dominant band within ±10 % of 1 kHz / 250 Hz, level stable within ±0.2 dB
    const toneHz = rta ? calibratorToneHz(rta.fHz, rta.dbfs) : null;
    const stable = toneStable(samples.current);
    if (!Number.isFinite(tone) || tone < CALIBRATOR_MIN_DBFS || toneHz === null || !stable) {
      setRes({ error: `No calibrator tone detected (${Number.isFinite(tone) ? `${num(tone, 1)} dBFS` : 'no level'}). Check that it sits on the mic and is switched on, then read again.` }); return;
    }
    engine().then((eng) => {
      // the engine subtracts the cal file's value at the calibrator frequency (cal(f_cal), AE)
      try { setRes({ kDb: eng.calibratorK({ micCal, calibratorDbSpl: level, toneLevelDbfs: tone, toneHz }), toneDbfs: tone, toneHz }); }
      catch (e) { setRes({ error: String(e.message || e) }); }
    });
  });
  const read = () => { setRes(null); samples.current = []; setStartedAt(Date.now()); clearInterval(timer.current); timer.current = setInterval(() => tick((n) => n + 1), 500); };
  const save = async () => { try { setSaved(await saveVerification(micCal, { method: 'calibrator', kDb: res.kDb, note: `${level} dB @ ${res.toneHz === 250 ? '250 Hz' : '1 kHz'}` })); } catch (e) { setRes({ error: String(e.message || e) }); } };
  return html`<${Dialog} heading="Calibrate with an acoustic calibrator" onClose=${close} testid="spl-calibrate"
    footer=${html`<${Button} kind="quiet" tip="ctl.close-dialog" onClick=${close}>${saved ? 'Close' : 'Cancel'}</${Button}>
      ${res && Number.isFinite(res.kDb) && !saved ? html`<${Button} kind="primary" tip="ctl.spl-verify" testid="spl-calibrate-save" onClick=${save}>Save as verified</${Button}>` : null}`}>
    <p>Put the calibrator on the mic and switch it on. Nothing plays.</p>
    <div class="row"><span class="small">Calibrator level</span>
      <div class="segmented" role="group" aria-label="Calibrator level">${[94, 114].map((l) => html`<button type="button" aria-pressed=${level === l} data-tip="ctl.spl-verify" onClick=${() => { setLevel(l); setRes(null); }}>${l} dB</button>`)}</div></div>
    <div class="row"><${Button} kind="primary" tip="ctl.spl-verify" testid="spl-calibrate-read" disabled=${!open ? 'Open audio first.' : playing ? 'Stop the output first: the calibrator reading needs silence from the speakers.' : startedAt && !res ? 'Reading…' : false}
      onClick=${read}>${startedAt && !res ? `Reading… ${Math.max(0, Math.ceil(10 - elapsed))} s` : 'Read 10 s'}</${Button}></div>
    ${res && res.error ? html`<p class="warn small" role="status">${res.error}</p>` : null}
    ${res && Number.isFinite(res.kDb) ? html`<p class="small" data-testid="spl-calibrate-result">Calibrator tone at the mic: <span class="num">${num(res.toneDbfs, 1)}</span> dBFS(C), taken as ${level} dB SPL.</p>` : null}
    ${saved ? html`<p class="ok" role="status">Saved: dB SPL (calibrator, ${saved.note || `${level} dB @ 1 kHz`}) · ${saved.createdAt.slice(0, 10)}</p>` : null}
  </${Dialog}>`;
}
