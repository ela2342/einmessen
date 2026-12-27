// Live mic input meter (ux-spec §1.5): RMS bar, peak-hold tick, room-noise and clip marks, target zone, numbers.
import { html } from '../html.js';
import { sourceLine } from '../sourceline.js';
import { useState, useEffect, useRef, useMemo } from 'preact/hooks';
import { useStore, services } from '../context.js';
import { num } from '../format.js';
import { onLiveMeter } from './dock.js';
import { engine } from '../services/engine.js';
import { gaugeSpl, GAUGE_SPL_TIP, meterOnZWide } from '../state/spl.js';   // BUG-098

export function MicMeter({ guide = true } = {}) {
  const open = useStore((s) => s.audio.status === 'open');
  const roomNoise = useStore((s) => s.session?.roomNoise);
  const kind = useStore((s) => s.audio.adapterKind);
  const splSetting = useStore((s) => s.ui.spl || null);   // ux-spec v1.211: (Z, IEC) while the meter is on Z wide
  const [m, setM] = useState(null);
  const [lv, setLv] = useState(null);
  const peakHold = useRef({ v: -120, at: 0 });
  // BUG-098 (ux-spec v1.139): with a cal file (sensitivity) the main figure is ≈ dB SPL (Z) from the engine's one rule
  // (splCalibration().offsetDb on the raw Z level); the bar and its marks stay dBFS (D-052: the safety limits are electrical)
  const micCal = useStore((s) => (s.micCal && s.session && s.micCal.id === s.session.setup.micCalId ? s.micCal : null));
  const inLabel = useStore((s) => s.audio.openInfo?.inputLabel ?? null), inCh = useStore((s) => s.audio.selected?.inputChannel ?? 0);
  const [eng, setEng] = useState(null);
  useEffect(() => { engine().then(setEng).catch(() => {}); }, []);
  const splCal = useMemo(() => {
    if (!micCal || !eng || typeof eng.splCalibration !== 'function') return null;
    try { const sp = eng.splCalibration(micCal, { input: { label: inLabel, channel: inCh } }); return Number.isFinite(sp.offsetDb) ? sp : null; } catch { return null; }
  }, [micCal, eng, inLabel, inCh]);
  // RMS: the engine live pipeline (same source as the dock, Z/Fast). Peak: the adapter's sample peak where it is real
  // (WebAudio); the sim adapter's meter is a fixed stand-in, so the sim shows no peak rather than a wrong one.
  useEffect(() => onLiveMeter((x) => setLv(x)), []);
  useEffect(() => {
    if (!open || !services.audio.adapter?.meter) return undefined;
    return services.audio.adapter.meter((x) => setM(x));
  }, [open]);
  if (!open) return html`<div class="meter off" data-tip="ctl.mic-meter" tabindex="0"><span class="dim small">Mic meter: open audio first.</span></div>`;
  const liveFresh = lv && Date.now() - lv.at < 1000;
  const rms = liveFresh ? lv.rmsDbfs : m ? m.rmsDbfs : -120;
  // peak: the live pipeline's unweighted ~100 ms sample peak (every adapter); the adapter meter only as a fallback
  const livePeak = liveFresh && Number.isFinite(lv.peakDbfs) ? lv.peakDbfs : null;
  const peakReal = livePeak !== null || kind === 'webaudio' || kind === 'mock';
  const peak = livePeak !== null ? livePeak : peakReal && m ? m.peakDbfs : NaN;
  const nowT = Date.now();
  if (Number.isFinite(peak) && (peak > peakHold.current.v || nowT - peakHold.current.at > 1500)) peakHold.current = { v: peak, at: nowT };
  const lo = -90, hi = 0, pos = (v) => `${(100 * (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)).toFixed(2)}%`;
  const noise = roomNoise ? roomNoise.dbfsRms : null;
  const above = noise !== null ? rms - noise : null;
  return html`<div class="meter-wrap">
    <div class="meter" data-tip="ctl.mic-meter" tabindex="0" data-tip-value=${sourceLine('micMeter', { value: `RMS ${num(rms, 2)} dBFS · peak ${num(peak, 2)} dBFS${noise !== null ? ` · room noise ${num(noise, 1)} dBFS` : ''}` })} data-testid="mic-meter">
      ${noise !== null ? html`<div class="zone" style=${`left:${pos(noise + 25)}; right:${`calc(100% - ${pos(-12)})`}`}></div>` : null}
      <div class="rms" style=${`width:${pos(rms)}`}></div>
      ${peakReal ? html`<div class="peak" style=${`left:${pos(peakHold.current.v)}`}></div>` : null}
      ${noise !== null ? html`<div class="mark noise" style=${`left:${pos(noise)}`}><span>room</span></div>` : null}
      <div class="mark clip" style=${`left:${pos(-1)}`}><span>clip</span></div>
    </div>
    ${(() => {
      const g = gaugeSpl(rms, splCal, { meterZWide: meterOnZWide(splSetting, (() => { try { return !!(services.live && services.live.zWide && services.live.zWide()); } catch { return false; } })()) });
      if (!g) return html`<div class="meter-num"><span class="num big">${num(rms, 1)}</span><span class="unit"> dBFS RMS</span> <span class="dim">/</span> <span class="num">${Number.isFinite(peak) ? num(peak, 1) : '—'}</span><span class="unit"> peak</span></div>`;
      return html`<div class="meter-num" data-tip="ctl.mic-meter" data-tip-value=${g.prefix ? GAUGE_SPL_TIP : undefined} tabindex="0" data-testid="mic-meter-spl"><span class="num big">${g.prefix}${num(g.value, 1)}</span><span class="unit"> ${g.unit}</span></div>
        <div class="small dim meter-dbfs" data-testid="mic-meter-dbfs">mic input <span class="num">${num(rms, 1)}</span> dBFS RMS · peak <span class="num">${Number.isFinite(peak) ? num(peak, 1) : '—'}</span> dBFS</div>`;
    })()}
    ${!guide ? (noise !== null ? html`<div class="small dim meter-guide">room <span class="num">${num(noise, 0)}</span> dBFS · <span class="num">${num(above, 0, { sign: true })}</span> dB above room</div>` : null) : html`<div class="small meter-guide">Mic <span class="num">${num(rms, 0)}</span> dBFS${noise !== null ? html` · room <span class="num">${num(noise, 0)}</span> → <span class="num">${num(above, 0, { sign: true })}</span> dB above room ${above >= 25 ? html`<span class="ok-glyph">✓</span>` : html`<span class="warn-glyph">!</span>`}` : html` · <span class="dim">record room noise for the SNR guide</span>`}${' '}
      · peak <span class="num">${Number.isFinite(peak) ? num(peak, 0) : '—'}</span> ${!Number.isFinite(peak) ? '' : peak <= -12 ? html`<span class="ok-glyph">✓</span>` : html`<span class="warn-glyph">!</span>`}
      <span class="dim"> (rough guide: ≥ +25 dB above room, peak ≤ −12 dBFS)</span></div>`}
  </div>`;
}

