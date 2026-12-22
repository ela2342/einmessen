// Developer demo of the plot wrapper with synthetic data (index.html?dev=plots). For screenshot reviews (UX gate U2)
// only; never linked from the app, produces no sound.
import { html } from '../html.js';
import { useState, useMemo } from 'preact/hooks';
import { PlotStack, RangePresets } from '../plot/stack.js';
import { FREQ_PRESETS } from '../plot/data.js';

function grid(n = 1070) { return Float64Array.from({ length: n }, (_, i) => 10 * 2300 ** (i / (n - 1))); }
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function synth(role, seed) {
  const f = grid(), u = rng(seed);
  const isSub = role === 'Sub';
  const mag = new Float64Array(f.length), snr = new Float64Array(f.length), ph = new Float64Array(f.length);
  const modes = [[47, 9, 6], [71, -7, 9], [118, 5, 8]];
  for (let i = 0; i < f.length; i++) {
    const x = Math.log2(f[i]);
    let m = isSub ? -55 - 24 * Math.max(0, Math.log2(f[i] / 140)) ** 2 * 1.2 - 40 * Math.max(0, Math.log2(28 / f[i])) : -58 - 18 * Math.max(0, Math.log2(90 / f[i])) - 1.2 * Math.max(0, x - 11);
    for (const [fc, g, q] of modes) m += g / (1 + (q * Math.log2(f[i] / fc)) ** 2);
    m += 1.5 * Math.sin(x * 9 + seed) + (u() - 0.5) * (f[i] > 2000 ? 2 : 0.6);
    mag[i] = m;
    snr[i] = Math.max(-5, (isSub ? 42 - 30 * Math.max(0, Math.log2(f[i] / 300)) - 25 * Math.max(0, Math.log2(25 / f[i])) : 48 - 22 * Math.max(0, Math.log2(60 / f[i])) - 6 * Math.max(0, x - 13.5)) + (u() - 0.5) * 6);
    ph[i] = ((((-360 * f[i] * 0.0007 + 90 * Math.sin(x)) % 360) + 540) % 360) - 180;
  }
  return { f, mag, snr, ph };
}

export function PlotsDemo() {
  const [range, setRange] = useState(FREQ_PRESETS.full);
  const [preset, setPreset] = useState('full');
  const [fade, setFade] = useState(true);
  const panels = useMemo(() => {
    const chans = [['L', 1], ['R', 2], ['Sub', 3]].map(([r, s]) => [r, synth(r, s)]);
    const pos = [];
    for (const [r] of chans) for (let p = 1; p <= 7; p++) { const d = synth(r, p * 10 + r.length); pos.push({ id: `${r}-P${p}`, role: p === 1 ? 'mlp' : 'position', channelRole: r, positionId: `P${p}`, source: 'measurement', x: d.f, y: d.mag.map((v) => v + (p - 4) * 0.8) }); }
    return [
      { id: 'mag', kind: 'mag', height: 3, series: [...pos, ...chans.map(([r, d]) => ({ id: `${r}-avg`, role: 'average', channelRole: r, source: 'measurement', x: d.f, y: d.mag, snr: d.snr }))] },
      { id: 'snr', kind: 'snr', height: 1, series: chans.map(([r, d]) => ({ id: `${r}-snr`, role: 'average', channelRole: r, source: 'measurement', x: d.f, y: d.snr })) },
    ];
  }, []);
  return html`<div style="padding: 16px; height: 100vh; display:flex; flex-direction:column; gap: 8px">
    <div class="plot-toolbar"><b>Plot wrapper demo (synthetic data)</b>
      <${RangePresets} value=${preset} onChange=${(k, r) => { setPreset(k); setRange(r); }} />
      <label class="small"><input type="checkbox" checked=${fade} onChange=${(e) => setFade(e.target.checked)} /> Fade by coherence</label></div>
    <div style="flex:1; min-height:0"><${PlotStack} panels=${panels} xRange=${range} resetRange=${FREQ_PRESETS[preset]} fade=${fade}
      onXRange=${(r) => { setPreset(null); setRange(r); }} readoutNote="Var smoothing" heading="Magnitude and SNR" /></div>
  </div>`;
}
