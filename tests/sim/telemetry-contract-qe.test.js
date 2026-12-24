// QE D-059: the telemetry record paths tests/live/telemetry_summary.py reads (tests/lib/telemetry-paths.json) exist in REAL
// engine records (src/engine/telemetry.js) during a sim ladder — so a schema rename turns this red, not the live diagnosis.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { runLevelLadder } from '../../src/engine/ladder.js';
import { createEngineClient } from '../../src/engine/client.js';
import { buildPlan } from '../../src/engine/index.js';
import { createTelemetry, TELEMETRY_VERSION } from '../../src/engine/telemetry.js';
import { armQe } from '../lib/topology.js';

const P = JSON.parse(readFileSync(new URL('../lib/telemetry-paths.json', import.meta.url), 'utf8'));
const has = (o, path) => {
  const [head, ...rest] = path.split('.');
  if (head === '*') return o && typeof o === 'object' && Object.values(o).some((v) => has(v, rest.join('.')));
  if (!o || typeof o !== 'object' || !(head in o)) return false;
  return rest.length ? has(o[head], rest.join('.')) : true;
};

test('D-059 contract: the paths the summary script reads exist in real telemetry records of a sim ladder', async () => {
  assert.equal(TELEMETRY_VERSION, 1);
  const a = createSimAdapter({ room: 'default', speed: 20 });
  await a.open(); armQe(a.governor, a.deviceKey());
  const recs = [];
  const tel = createTelemetry({ adapter: a, periodMs: 50 });
  const off = tel.subscribe((r) => recs.push(JSON.parse(JSON.stringify(r))));
  try {
    const plan = buildPlan({ channels: [{ out: 0, role: 'o0', kind: 'main' }] });
    await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels });
    await new Promise((r) => setTimeout(r, 200));
  } finally { off?.(); tel.close?.(); await a.close(); }
  assert.ok(recs.length > 5, `records ${recs.length}`);
  for (const p of P.always) assert.ok(recs.every((r) => has(r, p)), `every record has ${p}`);
  assert.ok(recs.every((r) => r.v === 1), 'v 1');
  const playing = recs.filter((r) => r.outputs && Object.keys(r.outputs).length);
  assert.ok(playing.length, 'some records while playing');
  for (const p of P.whilePlaying) assert.ok(playing.some((r) => has(r, p)), `a playing record has ${p}`);
  const lad = recs.filter((r) => r.ladder);
  assert.ok(lad.length, 'some records with a ladder check');
  for (const p of P.whileLadder) assert.ok(lad.some((r) => has(r, p)), `a ladder record has ${p}`);
  const kinds = new Set(recs.flatMap((r) => (r.events ?? []).map((e) => e.kind)));
  assert.ok(kinds.has('ladder-done') || kinds.has('ladder-stop'), `ladder end event (${[...kinds]})`);
  for (const k of [...kinds]) assert.ok(typeof k === 'string');
});
