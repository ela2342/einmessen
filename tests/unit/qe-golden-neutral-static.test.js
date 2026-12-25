// QE BUG-079 (architecture §19.2, team-lead 2026-12-25): the goldens under src/contracts/golden/ carry NO rig values.
// (a) Committed and purely structural: every speaker setup in a golden uses the generic example's ids and its frequencies only
//     (topology-example.json), and every mic-sensitivity value equals the synthetic golden mic (mic-cal.json). This file names
//     no owner value on purpose: a committed list of them would itself be the leak (the repo is public).
// (b) Optional: a private deny-list (tests/fixtures/private/rig-denylist.json, git-ignored, QE-owned) of the owner's actual
//     values; checked when present against src/contracts/golden/ (fails) and reported for src/ and docs/ (info). Skipped
//     when the file is absent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const GOLDEN = join(ROOT, 'src', 'contracts', 'golden');
const DENY = join(ROOT, 'tests', 'fixtures', 'private', 'rig-denylist.json');
const goldens = readdirSync(GOLDEN).filter((f) => f.endsWith('.json')).map((f) => [f, JSON.parse(readFileSync(join(GOLDEN, f), 'utf8'))]);
const example = JSON.parse(readFileSync(join(GOLDEN, 'topology-example.json'), 'utf8'));
const mic = JSON.parse(readFileSync(join(GOLDEN, 'mic-cal.json'), 'utf8'));

// frequency fields that describe a RIG (edge corners, protection HPs, roll-off anchors, stimulus HPs); tiltFromHz is a method
// value (rew-api METHOD.md: HF tilt above 200 Hz), not rig data, so it is not checked here
const RIG_FREQ_KEYS = new Set(['fcHz', 'protectionHpHz', 'rolloffTopHz', 'fitLoHz', 'fitHiHz', 'stimulusHpHz', 'xoHz', 'hpHz', 'subHpHz', 'f6LoHz']);
const MIC_KEYS = new Set(['sensFactorDb', 'serial', 'againDb']);
function* walk(o, path = '') {
  if (Array.isArray(o)) { for (let i = 0; i < o.length; i++) yield* walk(o[i], `${path}[${i}]`); return; }
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { yield [k, v, `${path}.${k}`]; yield* walk(v, `${path}.${k}`); }
}
const exampleFreqs = new Set([...walk(example)].filter(([k, v]) => RIG_FREQ_KEYS.has(k) && v !== null && typeof v !== 'object').map(([, v]) => v));
const exampleIds = new Set([...example.drivers.map((d) => d.id), ...example.inputs.map((i) => i.id), ...example.edges.map((e) => e.id), ...(example.speakers || []).map((s) => s.id)]);
const isTopology = (o) => o && typeof o === 'object' && Array.isArray(o.drivers) && Array.isArray(o.edges);

test('BUG-079 (a): every rig frequency field in a golden holds a value of the generic example topology (or null)', () => {
  const bad = [];
  for (const [f, g] of goldens) for (const [k, v, p] of walk(g)) {
    if (!RIG_FREQ_KEYS.has(k) || v === null || typeof v === 'object') continue;
    if (!exampleFreqs.has(v)) bad.push(`${f}${p} = ${v}`);
  }
  assert.deepEqual(bad, [], `rig frequencies outside the example (${[...exampleFreqs].join('/')}): ${bad.slice(0, 8).join('; ')}`);
});

test('BUG-079 (a): every speaker setup in a golden uses only the example\'s ids (drivers, inputs, edges, speakers)', () => {
  const bad = [];
  for (const [f, g] of goldens) {
    const tops = [g, ...[...walk(g)].map(([, v]) => v)].filter(isTopology);
    for (const t of tops) for (const id of [...t.drivers.map((d) => d.id), ...(t.inputs || []).map((i) => i.id), ...t.edges.map((e) => e.id), ...(t.speakers || []).map((s) => s.id)]) {
      if (!exampleIds.has(id)) bad.push(`${f}: ${id}`);
    }
  }
  assert.deepEqual(bad, [], `ids not in topology-example.json: ${bad.slice(0, 8).join('; ')}`);
});

test('BUG-079 (a): every mic-sensitivity / serial / gain value in a golden is the synthetic golden mic\'s', () => {
  const bad = [];
  for (const [f, g] of goldens) for (const [k, v, p] of walk(g)) {
    if (!MIC_KEYS.has(k) || v === null || typeof v === 'object') continue;
    if (mic[k] !== undefined && v !== mic[k]) bad.push(`${f}${p} = ${v} (synthetic: ${mic[k]})`);
  }
  assert.deepEqual(bad, [], bad.join('; '));
});

// ---- (b) the private deny-list --------------------------------------------------------------------------------------------
// format: { strings: ["…"], numbers: { "<key>": [values…] } } — strings as whole words (case-sensitive), numbers only under their key
const deny = existsSync(DENY) ? JSON.parse(readFileSync(DENY, 'utf8')) : null;
const SKIP = deny ? {} : { skip: 'no private deny-list (tests/fixtures/private/rig-denylist.json) on this machine' };
// whole-word, case-sensitive ("Tops" must not match "stops" or "laptops")
const esc = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const denyRes = (deny?.strings || []).map((x) => new RegExp(`(^|[^A-Za-z0-9])${esc(x)}($|[^A-Za-z0-9])`));
function textFiles(dir, exts) {
  const out = [];
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (n === 'node_modules' || n.startsWith('.') || n === 'vendor') continue;
    const st = statSync(p);
    if (st.isDirectory()) out.push(...textFiles(p, exts)); else if (exts.some((e) => n.endsWith(e))) out.push(p);
  }
  return out;
}
function hits(files) {
  const out = [];
  for (const p of files) {
    const txt = readFileSync(p, 'utf8');
    for (const [i, re] of denyRes.entries()) if (re.test(txt)) out.push(`${p.slice(ROOT.length + 1)}: string #${i}`);
    if (p.endsWith('.json')) {
      let j = null; try { j = JSON.parse(txt); } catch { /* not JSON */ }
      if (j) for (const [k, v] of walk(j)) if ((deny.numbers || {})[k]?.includes(v)) out.push(`${p.slice(ROOT.length + 1)}: ${k} value #${deny.numbers[k].indexOf(v)}`);
    }
  }
  return out;
}

test('BUG-079 (b): no deny-listed owner value in src/contracts/golden/', SKIP, () => {
  // the report names only the list index, never the value (the test output may be shared)
  assert.deepEqual(hits(textFiles(GOLDEN, ['.json'])), []);
});

test('BUG-079 (b, info): deny-listed owner values in src/ and docs/ (reported, not failing)', SKIP, (t) => {
  const h = hits([...textFiles(join(ROOT, 'src'), ['.js', '.json', '.py', '.css', '.html']), ...textFiles(join(ROOT, 'docs'), ['.md'])]);
  t.diagnostic(`${h.length} hit(s)${h.length ? ': ' + h.slice(0, 30).join('; ') : ''}`);
});
