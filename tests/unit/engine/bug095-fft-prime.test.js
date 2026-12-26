// BUG-095: the governor's FFT plans are built in the engine worker and installed on the main thread (fft.js
// fftPlanTables → primeFftPlan), so the ladder start builds none there. Installed tables give bit-identical transforms;
// tampered or misshapen tables are refused (the plan is then built locally on first use); a cached plan is never replaced.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fftPlanTables } from '../../../src/engine/dsp/fft.js';

const fresh = (tag) => import(`../../../src/engine/dsp/fft.js?prime=${tag}`);   // a separate module instance = another thread's plan cache

function signal(n) { const x = new Float32Array(n); let s = 12345; for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) >>> 0; x[i] = s / 2 ** 32 - 0.5; } return x; }

test('primed plans give bit-identical rfft results to locally built ones', async () => {
  const n = 1 << 14, x = signal(n);
  const a = await fresh('a'), b = await fresh('b');
  for (const t of [fftPlanTables(n >> 1), fftPlanTables(n)]) assert.equal(a.primeFftPlan(t), true);
  assert.ok(a.hasFftPlan(n) && a.hasFftPlan(n >> 1));
  const ra = a.rfft(x, n), rb = b.rfft(x, n);
  assert.deepEqual(ra.re, rb.re); assert.deepEqual(ra.im, rb.im);
});

test('tampered or misshapen tables are refused; a cached plan is never replaced', async () => {
  const n = 1 << 12, m = await fresh('c');
  const cos = fftPlanTables(n); cos.cos[0] = 0.999;
  assert.equal(m.primeFftPlan(cos), false);
  const rev = fftPlanTables(n); rev.rev[0] = 1;
  assert.equal(m.primeFftPlan(rev), false);
  const short = fftPlanTables(n); short.sin = short.sin.subarray(1);
  assert.equal(m.primeFftPlan(short), false);
  assert.equal(m.primeFftPlan({ ...fftPlanTables(n), n: n + 1 }), false);
  assert.equal(m.hasFftPlan(n), false);
  assert.equal(m.primeFftPlan(fftPlanTables(n)), true);
  assert.equal(m.primeFftPlan(fftPlanTables(n)), false);   // already cached: kept
});

test('the engine RPC returns copies: the worker keeps its own plan intact after the transfer', async () => {
  const { createEngineCore, transferablesOf } = await import('../../../src/engine/rpc-core.js');
  const { rfft } = await import('../../../src/engine/dsp/fft.js');   // the instance rpc-core uses (the "worker" here)
  const core = createEngineCore(), n = 1 << 13, msgs = [];
  await core.handle({ id: 1, op: 'fftPlans', args: { sizes: [n >> 1, n] } }, (msg) => msgs.push(msg));
  const res = msgs.find((mm) => mm.id === 1 && mm.ok)?.result;
  assert.deepEqual(res.map((t) => t.n), [n >> 1, n]);
  for (const buf of transferablesOf(res)) structuredClone(buf, { transfer: [buf] });   // detach, as postMessage would
  const x = signal(n), ref = (await fresh('d')).rfft(x, n);
  const own = rfft(x, n);
  assert.deepEqual(own.re, ref.re); assert.deepEqual(own.im, ref.im);
});
