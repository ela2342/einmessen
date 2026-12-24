// Tooltip dictionary (architecture §5.4, ux-spec §3.2): glossary verbatim from ux-spec §3.3; every key used by the UI exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLOSSARY, UI_TIPS, TIPS, GROUPS } from '../../../src/ui/tips.js';
import { placeTip, renderTip } from '../../../src/ui/tooltip.js';
import { buildGlossary, parseLearn } from '../../../src/ui/tools/sync-glossary.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');

const SPEC = readFileSync(join(ROOT, 'docs/ux-spec.md'), 'utf8');

test('GLOSSARY equals ux-spec §3.3 + §3.4 verbatim (keys, groups, texts, learn, related) and GROUPS follow the spec order', () => {
  const { entries, groups } = buildGlossary(SPEC);
  assert.ok(entries.length > 90, 'spec table parsed');
  assert.deepEqual(Object.keys(GLOSSARY).sort(), entries.map(([k]) => k).sort());
  for (const [k, e] of entries) assert.deepEqual(GLOSSARY[k], e, k);
  assert.deepEqual(GROUPS, [...new Set([...groups, 'App'])]);
});

test('learn level (ux-spec §3.7): learn rows refer to existing keys, related keys exist, learn ≤ 900 characters (D-054, §3.4/§3.7 v1.37)', () => {
  const learn = parseLearn(SPEC);
  assert.ok(learn.size > 0, 'learn table parsed');
  for (const [k, l] of learn) {
    assert.ok(k in TIPS, `learn row for unknown key ${k}`);
    assert.ok(l.learn.length <= 900, `${k}: learn ${l.learn.length} > 900 characters`);
    for (const r of l.related) assert.ok(r in TIPS, `${k}: related key ${r} does not exist`);
  }
});

const REQUIRED_LEARN_GROUPS = ['Safety and level', 'Measurement method', 'Analysis', 'Design', 'Routing', 'Live analysis'];
test('learn present for every key of the required groups (ux-spec §3.4, §3.7)', () => {
  const missing = Object.entries(GLOSSARY).filter(([, t]) => REQUIRED_LEARN_GROUPS.includes(t.group) && !t.learn).map(([k]) => k);
  assert.deepEqual(missing, []);
});

test('UI_TIPS do not override glossary keys; every entry is well-formed', () => {
  for (const k of Object.keys(UI_TIPS)) assert.ok(!(k in GLOSSARY), `${k} shadows a glossary key`);
  for (const [k, t] of Object.entries(TIPS)) {
    assert.ok(GROUPS.includes(t.group), `${k}: group ${t.group}`);
    assert.ok(t.title && t.short, `${k}: title + short`);
  }
  const VERBATIM = new Set(['term.local-only']);   // text given verbatim elsewhere in ux-spec (§1.2)
  for (const [k, t] of Object.entries(TIPS)) if (!VERBATIM.has(k)) assert.ok(t.short.length <= 90, `${k}: short line > 90 characters (ux-spec §3.2): ${t.short.length}`);
});

function srcFiles(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) srcFiles(p, out); else if (n.endsWith('.js') && n !== 'tips.js') out.push(p);
  }
  return out;
}

test('every data-tip / tip key referenced in src/ui exists', () => {
  const used = new Set();
  for (const f of srcFiles(join(ROOT, 'src/ui'))) {
    const s = readFileSync(f, 'utf8');
    for (const m of s.matchAll(/(?:data-tip|data-term|tip)=\\?"([a-z][a-z0-9.-]+)"/g)) used.add(m[1]);
    for (const m of s.matchAll(/tip:\s*'([a-z][a-z0-9.-]+)'/g)) used.add(m[1]);
    assert.ok(!/\stitle=/.test(s), `${f}: title= attribute (ux-spec §3: tooltips only)`);
  }
  assert.ok(used.size > 10);
  for (const k of used) if (!/^(nav|ctl|term|metric|status)\./.test(k)) used.delete(k);
  for (const k of used) assert.ok(k in TIPS, `unknown tip key ${k}`);
});

test('placement: above by default, flips below at the top edge, clamps horizontally', () => {
  const vp = { width: 1000, height: 800 }, tip = { width: 300, height: 60 };
  assert.deepEqual(placeTip({ top: 400, bottom: 420, left: 100, width: 100 }, tip, vp), { left: 4, top: 332, side: 'top' });
  assert.equal(placeTip({ top: 10, bottom: 30, left: 500, width: 20 }, tip, vp).side, 'bottom');
  assert.equal(placeTip({ top: 400, bottom: 420, left: 950, width: 40 }, tip, vp).left, 696);
});

test('renderTip escapes and shows reason/value lines', () => {
  const h = renderTip('ctl.stop', { value: '<b>', reason: 'x & y' });
  assert.ok(h.includes('STOP') && h.includes('&lt;b&gt;') && h.includes('x &amp; y'));
  assert.ok(renderTip('nope.key').includes('Missing tooltip'));
});

test('autoLabel: accessible name = visible text + tip title (QE pass 4 a11y)', async () => {
  const { autoLabel } = await import('../../../src/ui/tooltip.js');
  assert.equal(autoLabel('Q10 63', 'metric.measured-full-period'), 'Q10 63 — Measured (steady state, full period)');
  assert.equal(autoLabel('', 'metric.measured-full-period'), 'Measured (steady state, full period)');
  assert.equal(autoLabel('  x ', 'no.such.key'), 'x');
});

test('D-051: a tooltip never overlaps the STOP rect (moves below it, else right of it)', () => {
  const vp = { width: 1440, height: 900 }, tip = { width: 300, height: 60 };
  const stop = { left: 8, top: 4, right: 128, bottom: 40 };
  const p = placeTip({ top: 4, bottom: 40, left: 8, width: 120 }, tip, vp, stop);   // STOP's own tip
  assert.ok(p.top >= stop.bottom, JSON.stringify(p));
  const q = placeTip({ top: 50, bottom: 70, left: 10, width: 40 }, tip, vp, stop);   // something just below STOP: top would hit it
  const overlap = q.left < stop.right && q.left + 300 > stop.left && q.top < stop.bottom && q.top + 60 > stop.top;
  assert.equal(overlap, false, JSON.stringify(q));
  assert.deepEqual(placeTip({ top: 400, bottom: 420, left: 700, width: 100 }, tip, vp, stop), placeTip({ top: 400, bottom: 420, left: 700, width: 100 }, tip, vp), 'no change far away');
});

test('Learning inline tooltip (§3.2/§3.4, D-054): only the first 2 sentences of learn, then ? Explain; abbreviations never end a sentence', async () => {
  const { firstSentences } = await import('../../../src/ui/tooltip.js');
  assert.deepEqual(firstSentences('One. Two. Three.'), { text: 'One. Two.', more: true });
  assert.deepEqual(firstSentences('Only one sentence.'), { text: 'Only one sentence.', more: false });
  assert.equal(firstSentences('Typical values, e.g. 85 dB. Higher is louder. More here.').text, 'Typical values, e.g. 85 dB. Higher is louder.');
  assert.equal(firstSentences('It is 0.6 dB/s. Then −35 dBFS is reached. Rest.').text, 'It is 0.6 dB/s. Then −35 dBFS is reached.');
  for (const [k, t] of Object.entries(TIPS)) if (t.learn) {
    const html = renderTip(k, { learning: true });
    const f = firstSentences(t.learn);
    assert.ok(f.text.length <= t.learn.length && f.text.length > 0, k);
    assert.ok(html.includes('? Explain'), `${k}: ? Explain missing`);
  }
});

test('firstSentences: sentences starting with "+6 dB" or the lower-case product name still count', async () => {
  const { firstSentences } = await import('../../../src/ui/tooltip.js');
  assert.equal(firstSentences('A ratio. +6 dB is double. More.').text, 'A ratio. +6 dB is double.');
  assert.equal(firstSentences('It sums (see export). einmessen aligns it. More.').text, 'It sums (see export). einmessen aligns it.');
});

// D-054 batch 2: groups whose ctl.* / status.* / nav.* entries moved into the glossary (§3.3), one per UX sync
const MIGRATED_GROUPS = ['Analysis', 'Safety and level', 'Devices and calibration', 'Measurement method', 'App', 'Design', 'Live analysis'];   // v1.67: Design + Live analysis (complete, incl. term.spl)

test('migrated glossary groups (D-054 batch 2): short starts with the title, a why line, learn 200–900 characters', () => {
  for (const [k, t] of Object.entries(GLOSSARY)) {
    if (!MIGRATED_GROUPS.includes(t.group)) continue;
    const head = t.title.split(' (')[0];
    assert.ok(t.short.startsWith(head), `${k}: short must start with "${head}": ${t.short}`);
    assert.ok(t.why && t.why.trim(), `${k}: why missing`);
    assert.ok(t.learn && t.learn.length >= 200 && t.learn.length <= 900, `${k}: learn ${t.learn ? t.learn.length : 0} not in 200–900`);
  }
  for (const k of Object.keys(UI_TIPS)) assert.ok(!(k in GLOSSARY), `${k}: in UI_TIPS and the glossary (shadowing)`);
});
