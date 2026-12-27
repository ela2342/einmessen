// The SLM comparison rig (tests/live/slm_compare/rigcore.js), team-lead-approved page additions after BUG-106/E-61d:
// Z wide series next to REW's Z, and Leq over the last 30 s from the meters' running Leq (WindowLeq).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RigCore, SERIES, WIDE_SERIES, WindowLeq, rowsHtml } from '../../live/slm_compare/rigcore.js';
import { mulberry32 } from '../../lib/rng.js';

const calText = readFileSync(new URL('../../fixtures/mic/7161942.txt', import.meta.url), 'latin1');

test('rig: WindowLeq is the exact Leq over the last window from cumulative (t, Leq, count) samples', () => {
  const w = new WindowLeq(30);
  // 1 s steps: 40 s at power 1, then 30 s at power 100 → the last 30 s are 20 dB; earlier windows mix
  let e = 0, n = 0;
  for (let t = 1; t <= 70; t++) {
    e += (t <= 40 ? 1 : 100) * 1000; n += 1000;
    w.push(t, 10 * Math.log10(e / n), n);
    if (t === 20) assert.equal(w.value(), null, 'no value before the history spans 30 s');
    if (t === 40) assert.ok(Math.abs(w.value() - 0) < 1e-9, `${w.value()}`);
  }
  assert.ok(Math.abs(w.value() - 20) < 1e-9, `${w.value()}`);
  w.push(71, 0, 10);                                                    // a restart (count went down) clears the history
  assert.equal(w.value(), null);
});

test('rig: the cal-shaped core also runs Z wide (ZwS/ZwF), records carry the meter count, the window Leq matches the meter', () => {
  const fs = 48000, core = new RigCore({ fs, calText, calName: '7161942.txt', input: { label: 'Synthetic mic', channel: 0 } });
  assert.deepEqual([...WIDE_SERIES], ['ZwS', 'ZwF']);
  const u = mulberry32(3), recs = [];
  for (let f = 0; f < fs * 40; f += 4096) {
    core.push(f, Float32Array.from({ length: 4096 }, () => (u() - 0.5) * (f < fs * 5 ? 0.02 : 0.2)), f / fs * 1000);
    recs.push(...core.drain());
  }
  const em = recs.filter((r) => r.kind === 'em');
  for (const s of WIDE_SERIES) {
    assert.ok(em.some((r) => r.g === 'on' && r.s === s), `${s} on`);
    assert.ok(!em.some((r) => r.g === 'off' && r.s === s), `${s} not on the uncorrected core`);
  }
  assert.ok(em.every((r) => Number.isInteger(r.n) && r.n >= 0), 'every record carries the meter count');
  assert.ok(SERIES.every((s) => em.some((r) => r.s === s && r.g === 'off')), 'the six IEC series unchanged on both cores');
  // after the step at 5 s the last 30 s are steady: the window Leq ≈ the latest Slow level (both of the same meter)
  const w = new WindowLeq(30);
  for (const r of em) if (r.g === 'on' && r.s === 'ZwS' && r.leq !== null) w.push(r.at, r.leq, r.n);
  const last = em.filter((r) => r.g === 'on' && r.s === 'ZwS').pop();
  assert.ok(Math.abs(w.value() - last.level) < 0.3, `window Leq ${w.value()} vs LZwS ${last.level}`);
});

test('rig: the table puts REW in the row it measures (both Z rows for its Z), names its mode elsewhere, and adds 30 s Leq rows', () => {
  const w = () => { const x = new WindowLeq(30); x.push(0, 50, 1); x.push(30, 50, 31); return x; };
  const leqEm = { AS: w(), CS: w(), ZS: w(), ZwS: w() }, leqRew = w();
  const lastLv = { ASon: 40.04, ASoff: 40.5, ZSon: 45, ZwSon: 50.2 };
  const html = rowsHtml({ lastLv, lastRew: { splWeighting: 'Z', filter: 'Slow', spl: 50.3, leqWeighting: 'Z' }, leqEm, leqRew });
  const row = (label) => html.split('</tr>').find((r) => r.includes(`<th>${label}`));
  assert.match(row('LZS'), /<td>50\.3 <span class="dim">\(REW's Z = Z wide\)<\/span><\/td>/);
  assert.match(row('LZeq, last 30 s'), /REW's Z = Z wide/);
  assert.match(row('LZwS (Z wide)'), /<td>50\.2<\/td><td><\/td><td>50\.3<\/td>/);
  assert.match(row('LAS'), /<td>40\.0<\/td><td>40\.5<\/td><td><span class="dim">REW is set to Z Slow<\/span><\/td>/);
  assert.match(row('LZweq (Z wide), last 30 s'), /<td>50\.0<\/td><td><\/td><td>50\.0<\/td>/);
  assert.match(row('LAeq, last 30 s'), /REW's Leq is Z-weighted/);
  assert.match(html, /<td colspan="4" class="dim leq-caption" style="text-align: left">Leq over the last 30 s/);   // reads left-aligned
  assert.match(rowsHtml({ lastLv, lastRew: null, leqEm, leqRew }), /not readable/);
});
