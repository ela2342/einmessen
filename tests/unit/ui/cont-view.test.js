// ux-spec v1.200 §10.3.6: the continuous take's live view, pure parts (status line, settling, rows, panels, frame drop).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHORT_TAKE_NOTE, loopSeconds, contStatusText, settleText, contRows, contPanels, latestPerFrame, reverbText, isContTake, CONT_METHOD_NOTE, CONT_AVERAGING_CHOICES, CONT_DEFAULT_AVERAGING } from '../../../src/ui/state/cont.js';

const f = Float32Array.from([100, 1000, 10000]);
const out = (o, over = {}) => ({ out: o, magDb: Float32Array.from([-30, -31, -32]), latestDb: Float32Array.from([-29, -31, -33]), phaseDeg: Float32Array.from([0, 10, 20]),
  coherence: Float32Array.from([0.9, 0.95, 0.8]), delayMs: 3.456, polarity: 1, tailDb: -42.4, ...over });

test('status line and settling: loops, mm:ss, loop length from the plan', () => {
  assert.equal(loopSeconds({ L: 131072, sampleRate: 48000 }).toFixed(2), '2.73');
  assert.equal(contStatusText({ loops: 7, elapsedS: 75.4, loopS: 2.73 }), 'Continuous · 7 loops · 01:15 · changes show within 2.7 s');
  assert.equal(contStatusText({ loops: 1, elapsedS: 3, loopS: 11 }), 'Continuous · 1 loop · 00:03 · changes show within 11 s');
  assert.equal(settleText(2, 2.73), 'settles in about 16 s');
  assert.equal(settleText('inf', 2.73), null);
  assert.deepEqual([...CONT_AVERAGING_CHOICES], [1, 2, 4, 8, 16, 'inf']); assert.equal(CONT_DEFAULT_AVERAGING, 2);
});

test('right column: delay, polarity, collecting before 2 loops, SNR after, the reverb line', () => {
  const names = (o) => ['Main L', 'Main R', 'Sub'][o];
  const c = contRows({ status: 'collecting', outputs: [out(0), out(2, { polarity: -1, delayMs: null, tailDb: null })] }, names);
  assert.deepEqual(c.map((r) => [r.name, r.delay, r.polarity, r.quality]), [['Main L', '3.46 ms', '+', 'collecting'], ['Sub', '—', '−', 'collecting']]);
  assert.equal(c[0].reverb, "ⓘ The room's reverb from Main L reaches the next speaker's slot at about 42 dB below Main L's direct sound."); assert.equal(c[1].reverb, null);
  const r = contRows({ status: 'running', outputs: [out(1, { q10Db: 27.6 })] }, names);
  assert.equal(r[0].quality, 'Q10 28 dB', 'ux-spec v1.201: Q10, not a bare SNR');
  assert.equal(contRows({ status: 'running', outputs: [out(1)] }, names)[0].quality, '—');
  assert.equal(reverbText(NaN), null);
  assert.equal(SHORT_TAKE_NOTE, 'No quality figure: the take is shorter than 2 loops.');
});

test('panels: one magnitude plot (average faded by coherence, newest loop thin behind), phase on demand, one strip per output', () => {
  const outs = [{ out: 0, name: 'Main L', role: 'L' }, { out: 1, name: 'Sub', role: 'Sub' }];
  const p = contPanels({ status: 'running', fHz: f, outputs: [out(0), out(1)] }, outs);
  assert.deepEqual(p.map((x) => x.kind), ['mag', 'coh', 'coh']);
  assert.deepEqual(p[0].series.map((s) => s.id), ['cont-l-0', 'cont-m-0', 'cont-l-1', 'cont-m-1']);
  assert.ok(p[0].series[1].coherence, 'the average fades by coherence');
  assert.equal(p[0].series[0].role, 'interim'); assert.ok(p[0].series[0].alpha < 1);
  assert.deepEqual(p.slice(1).map((x) => x.unit), ['Main L', 'Sub']);
  assert.deepEqual(contPanels({ status: 'running', fHz: f, outputs: [out(0)] }, outs, { phase: true }).map((x) => x.kind), ['mag', 'phase', 'coh']);
  const col = contPanels({ status: 'collecting', fHz: f, outputs: [out(0, { coherence: null })] }, outs);
  assert.deepEqual(col.map((x) => x.kind), ['mag', 'coh'], 'BUG-095: the strip exists from the start (the panel set never changes mid-take)');
  assert.ok(Array.from(col[1].series[0].y).every((v) => Number.isNaN(v)), 'empty while collecting');
  assert.deepEqual(contPanels(null, outs), []);
});

test('≤ 60 fps, frames dropped rather than queued', () => {
  const seen = []; const q = [];
  const l = latestPerFrame((e) => seen.push(e), { raf: (fn) => { q.push(fn); return q.length; }, caf: () => {} });
  l.push(1); l.push(2); l.push(3);
  assert.equal(q.length, 1, 'one animation frame requested');
  q.shift()();
  assert.deepEqual(seen, [3]); assert.equal(l.dropped, 2);
  l.push(4); q.shift()(); assert.deepEqual(seen, [3, 4]);
});

test('method: absent ⇒ hadamard; the method note text', () => {
  assert.equal(isContTake({ plan: { method: 'cont' } }), true);
  assert.equal(isContTake({ plan: {} }), false); assert.equal(isContTake(null), false);
  assert.match(CONT_METHOD_NOTE, /^How this was measured: all speakers played at once/);
});

test('ux-spec v1.203: SNR source for a cont take, the Loop readout, "—" with its tooltip', async () => {
  const { snrFromText, loopReadout, NOT_USED_IN_CONT, contPeriods } = await import('../../../src/ui/state/cont.js');
  const m = { plan: { method: 'cont', periodSamples: 131072, sampleRate: 48000 }, analysis: { cont: { periods: 9 } }, channels: [{ noiseSource: 'periods', blocks: 9 }] };
  assert.equal(snrFromText(m), 'SNR from: loop-to-loop variation (9 loops)');
  assert.equal(snrFromText({ ...m, analysis: { cont: { periods: 1 } }, channels: [{ noiseSource: null, blocks: 1 }] }), null, 'from loop 2');
  assert.equal(snrFromText({ plan: {}, channels: [{ noiseSource: 'blocks' }] }), null, 'Hadamard takes keep their own texts');
  assert.equal(loopReadout(m), 'Loop 2.7 s');
  assert.equal(loopReadout({ plan: { method: 'cont', periodSamples: 524288, sampleRate: 48000 } }), 'Loop 11 s');
  assert.equal(NOT_USED_IN_CONT, 'Not used in a continuous take.');
  assert.equal(contPeriods({ channels: [{ blocks: 4 }] }), 4);
});

test('ux-spec v1.204/v1.205: the two cont-take notes and their chips', async () => {
  const { measurementCodeText: T, measurementCodeShort: S } = await import('../../../src/ui/measurement-texts.js');
  assert.equal(T('clock-slip-repaired'), 'ⓘ A clock slip (one or more audio samples lost or doubled) was found and repaired. The loop during which it happened was left out; the rest of the take is used.');
  assert.match(T('lag-unreliable'), /^ⓘ The timing could only be followed reliably in part of the take \(under 80 %\)/);
  assert.equal(S('clock-slip-repaired'), 'slip repaired'); assert.equal(S('lag-unreliable'), 'timing partly tracked');
});

test('ux-spec v1.206: Method Continuous · Blocks (default Continuous, per session), the planned loop from the engine', async () => {
  const { measureMethod, plannedLoopText } = await import('../../../src/ui/state/cont.js');
  const { contSizes } = await import('../../../src/engine/cont/stimulus.js');
  assert.equal(measureMethod({ setup: {} }), 'cont');
  assert.equal(measureMethod({ setup: { measureMethod: 'blocks' } }), 'blocks');
  assert.equal(measureMethod(null), 'cont');
  assert.equal(plannedLoopText(3, 48000, contSizes), 'Loop 2.7 s');
  assert.equal(plannedLoopText(1, 48000, contSizes), 'Loop 1.4 s');
  assert.equal(plannedLoopText(3, 48000, null), '—', 'until the engine module is loaded');
  const fs = await import('node:fs');
  const mv = fs.readFileSync(new URL('../../../src/ui/views/measure.js', import.meta.url), 'utf8');
  assert.match(mv, /· continuous · \$\{chans\.map/, 'the start label names the method');
  assert.match(mv, /Runs until you press Finish take/);
  assert.match(mv, /Periodic pink noise \(shifted copies, continuous\)/);
});

test('UX v1.206 review: strips stay visible — magnitude gives way to 180 px, then strips 40 → 28 px; one legend chip per output', async () => {
  const { contPlotFit, contPanels } = await import('../../../src/ui/state/cont.js');
  assert.deepEqual(contPlotFit(600, 3), { heightPx: 56 + 300 + 123, stripPx: 40 }, 'room enough: the ideal 300 px');
  assert.deepEqual(contPlotFit(380, 3), { heightPx: 380, stripPx: 40 }, 'the magnitude panel gives way');
  assert.deepEqual(contPlotFit(300, 3), { heightPx: 56 + 180 + 87, stripPx: 28 }, 'below 180 px + 40 px strips: 28 px strips');
  assert.equal(contPlotFit(null, 2).stripPx, 40);
  const p = contPanels({ status: 'running', fHz: Float32Array.from([100, 1000]), outputs: [{ out: 0, magDb: Float32Array.from([0, 0]), latestDb: Float32Array.from([0, 0]), coherence: Float32Array.from([1, 1]) }] }, [{ out: 0, name: 'Main L', role: 'L' }], { stripPx: 28 });
  assert.deepEqual(p[0].series.map((s) => [s.legendGroup, !!s.legendHidden]), [['cont:0', true], ['cont:0', false]]);
  assert.equal(p[1].minPx, 28);
  assert.deepEqual([p[1].series[0].legendGroup, p[1].series[0].legendHidden], ['cont:0', true], 'the strip toggles with its output');
  const { groupKey } = await import('../../../src/ui/plot/styles.js');
  assert.equal(groupKey(p[0].series[0]), groupKey(p[0].series[1]), 'one toggle for both lines');
});

test('BUG-141: the plot exists before the first event — a placeholder feed with the same panels and series', async () => {
  const { placeholderFeed, contPanels } = await import('../../../src/ui/state/cont.js');
  const outs = [{ out: 0, name: 'Main L', role: 'L' }, { out: 2, name: 'Sub', role: 'Sub' }];
  const ph = contPanels(placeholderFeed(outs), outs);
  const real = contPanels({ status: 'running', fHz: f, outputs: [out(0), out(2)] }, outs);
  assert.deepEqual(ph.map((p) => p.id), real.map((p) => p.id), 'the same panels');
  assert.deepEqual(ph.map((p) => p.series.map((s) => s.id)), real.map((p) => p.series.map((s) => s.id)), 'the same series: the first event only changes data');
  assert.ok(Array.from(ph[0].series[1].y).every(Number.isNaN), 'empty');
});

test('BUG-141 (×4: 135 ms plot build in the start click): the continuous plot builds its panels one per frame', async () => {
  const fs = await import('node:fs');
  const g = fs.readFileSync(new URL('../../../src/ui/plot/group.js', import.meta.url), 'utf8');
  assert.match(g, /if \(!p\.u && this\.opts\.staggerBuild\) \{ this\._queueBuild\(p\); continue; \}/, 'first builds are queued');
  assert.match(g, /if \(p2\) \{ this\._rebuild\(p2, \{ deferDraw: true \}\); \}\n\s+if \(this\._buildQ\.length\) \{ this\._buildPending = true; raf\(step\); \}/, 'one build per animation frame, its first draw in the next');
  assert.match(g, /raf\(\(\) => raf\(step\)\)/, 'the first build waits one frame for the new view\'s layout');
  assert.match(g, /new uPlot\(opts, p\.data, \(u, init\) => \{/, 'deferred first draw (uPlot init in the next frame)');
  const v = fs.readFileSync(new URL('../../../src/ui/components/cont-view.js', import.meta.url), 'utf8');
  assert.match(v, /staggerBuild=\$\{true\}/);
});

test('BUG-141 (AD): the deferred first draw replays what changed while it waited (series, legend visibility, data)', async () => {
  const { finishDeferredInit } = await import('../../../src/ui/plot/deferred-init.js');
  const order = [];
  const u = {}, p = { u, initPending: true, hidden: new Set() };
  // a legend toggle arrives between the build and the init frame: the group only records it (setSeries is skipped)
  p.hidden.add('cont:1');
  const ran = finishDeferredInit(p, u, () => order.push('init'), (q) => order.push(['sync', [...q.hidden]]));
  assert.equal(ran, true); assert.equal(p.initPending, false);
  assert.deepEqual(order, ['init', ['sync', ['cont:1']]], 'init first, then the sync that applies series, visibility and data');
  // rebuilt or destroyed meanwhile: the stale init does nothing
  const p2 = { u: {}, initPending: true };
  assert.equal(finishDeferredInit(p2, {}, () => { throw new Error('must not run'); }, () => { throw new Error('must not run'); }), false);
  const fs = await import('node:fs');
  const g = fs.readFileSync(new URL('../../../src/ui/plot/group.js', import.meta.url), 'utf8');
  assert.match(g, /raf\(\(\) => setTimeout\(\(\) => finishDeferredInit\(p, u, init, \(q\) => this\._syncSeries\(q\)\), 0\)\)/, 'group.js replays through _syncSeries, in its own task after the frame (heartbeat slot)');
  assert.match(g, /_syncSeries\(p\) \{\n\s+if \(p\.initPending\) return;/, 'skipped while pending, so the replay is the one place');
});

test('BUG-141 (worker-live ×4 on 77a4a7f): no DOM churn per feed event; the header keeps its layout at the take\'s end', async () => {
  const { readFileSync } = await import('node:fs');
  const g = readFileSync(new URL('../../../src/ui/plot/group.js', import.meta.url), 'utf8');
  // the panels are re-appended only when the panel list changes, the legend only when a chip would change
  assert.match(g, /if \(orderKey !== this\._orderKey\) \{ this\._orderKey = orderKey; panels\.forEach\(\(cfg\) => this\.panelsEl\.appendChild/);
  assert.doesNotMatch(g.slice(g.indexOf('setPanels(panels) {'), g.indexOf('this._layout();', g.indexOf('setPanels(panels) {'))).replace(/if \(orderKey[^\n]*/, ''), /appendChild\(p\.el\)/);
  assert.match(g, /if \(legendKey === this\._legendKey\) return;\n\s+this\._legendKey = legendKey;\n\s+this\.legendEl\.replaceChildren\(\);/);
  assert.match(g, /legendKey = [^\n]*!this\.hidden\.has\(g\.k\)/, 'a toggle (pressed state) still re-renders the chips');
  // ■ Finish take stays in the layout (hidden while preparing / analysing), so the header can't re-wrap
  const v = readFileSync(new URL('../../../src/ui/components/cont-view.js', import.meta.url), 'utf8');
  assert.match(v, /<span class=\$\{running \? 'cont-finish-slot' : 'cont-finish-slot off'\}[^\n]*\n\s+disabled=\$\{running \? false : /);
  assert.doesNotMatch(v, /\$\{running \? html`<\$\{Button\}[^`]*cont-finish/);
  const css = readFileSync(new URL('../../../src/styles/views.css', import.meta.url), 'utf8');
  assert.match(css, /\.cont-live \.cont-finish-slot\.off \{ visibility: hidden; \}/);
});

test('BUG-141 (×4 on 3231793, a viewport change while the take runs): the re-lay is split over frames and tasks', async () => {
  const { readFileSync } = await import('node:fs');
  const g = readFileSync(new URL('../../../src/ui/plot/group.js', import.meta.url), 'utf8');
  assert.match(g, /this\._ro = new ResizeObserver\(\(\) => \{\n\s+if \(this\._roPending\) return;\n\s+this\._roPending = true;[\s\S]{0,200}raf\(\(\) => \{ this\._roPending = false; if \(this\.panels\.size\) this\._resize\(\); \}\);/, 'one _resize per frame, in the next frame');
  const v = readFileSync(new URL('../../../src/ui/components/cont-view.js', import.meta.url), 'utf8');
  assert.match(v, /const later = \(\) => \{ if \(pend \|\| tmo\) return; pend = requestAnimationFrame\(\(\) => \{ pend = 0; tmo = setTimeout\(\(\) => \{ tmo = 0; measure\(\); \}, 0\); \}\); \};/);
  assert.match(v, /window\.addEventListener\('resize', later\);/);
  assert.match(v, /new ResizeObserver\(later\)/);
});

test('ux-spec v1.211: the status line counts completeLoops (loops played, counts up), never nEff or loops', async () => {
  const { readFileSync } = await import('node:fs');
  const v = readFileSync(new URL('../../../src/ui/components/cont-view.js', import.meta.url), 'utf8');
  assert.match(v, /const loops = feed && Number\.isFinite\(feed\.completeLoops\) \? feed\.completeLoops : 0;/);
  assert.doesNotMatch(v, /feed\.nEff\)|feed\.loops\b/, 'no averaging count in the status line');
  // a saturated averaging count with more loops played shows the loops played
  assert.equal(contStatusText({ loops: 12, elapsedS: 44, loopS: 2.73 }), 'Continuous · 12 loops · 00:44 · changes show within 2.7 s');
});
