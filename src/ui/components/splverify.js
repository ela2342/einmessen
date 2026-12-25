// E-80 SPL check dialog (ux-spec §10.2.1 v1.159, D-052/D-053): "Calibrate…" with a 94/114 dB acoustic calibrator;
// nothing plays. Only the owner's own reading can mark SPL as checked; the dialog never fills a value in. Cancel leaves
// the ≈ state unchanged.

import { html } from '../html.js';
import { useState, useEffect, useRef } from 'preact/hooks';
import { useStore, services, store, setUi } from '../context.js';
import { Dialog } from './overlays.js';
import { Button } from './ui.js';
import { onLiveSlm } from './dock.js';
import { engine } from '../services/engine.js';
import { num } from '../format.js';
import { buildSplVerification, calibratorToneHz, toneStable, CALIBRATOR_MIN_DBFS } from '../state/splverify.js';

/** The latest live slm + RTA (the calibrator check needs the dominant band). */
function useLiveFrame() {
  const [f, setF] = useState({ slm: null, rta: null });
  useEffect(() => onLiveSlm((slm, rta) => setF({ slm, rta })), []);
  return f;
}

/** C-weighting + Slow while the dialog is open (the calibrator reading is a C-weighted Leq); the previous setting comes back on close. */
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

export function SplVerifyDialog() {
  const micCal = useStore((s) => (s.micCal && s.session && s.micCal.id === s.session.setup.micCalId ? s.micCal : null));
  const close = () => setUi({ dialog: null });
  useCSlow();
  if (!micCal) {
    return html`<${Dialog} heading="Calibrate the SPL reading" onClose=${close} testid="spl-verify"><p>Load the mic's calibration file first (Setup → Microphone & calibration).</p></${Dialog}>`;
  }
  return html`<${CalibratorFlow} micCal=${micCal} close=${close} />`;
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
      ${res && Number.isFinite(res.kDb) && !saved ? html`<${Button} kind="primary" tip="ctl.spl-verify" testid="spl-calibrate-save" onClick=${save}>Save calibration check</${Button}>` : null}`}>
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
