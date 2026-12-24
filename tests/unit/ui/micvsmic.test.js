// US-016 / architecture §15.9: mic-vs-mic wizard flow (engine stubbed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMicVsMicFlow, mvmBlocked, mvmResultLine, MVM_STEPS } from '../../../src/ui/state/micvsmic.js';

const REF = { inputId: 'umik', inputChannel: 0, calSha: 'abc' }, DEV = { inputId: 'iface', inputChannel: 1 };
function deps({ fail = null, compute = () => ({ ok: true, validBandHz: [40, 16000], uDb: 0.6, uSensitivityDb: 0.4 }) } = {}) {
  const calls = [];
  return { calls,
    measure: async (x) => { calls.push(['measure', x.role, x.inputId, x.inputChannel]); return fail === x.role ? { failed: true, code: 'capture-gap' } : { id: x.role }; },
    swapInput: async (x) => { calls.push(['swap', x.inputId, x.inputChannel]); return { ok: true }; },
    compute: (x) => { calls.push(['compute', x.r1.id, x.d.id, x.r2.id, x.gain.db]); return compute(x); } };
}
async function runTo(flow, step) { for (let i = 0; i < 20 && flow.state().step !== step; i++) await flow.advance(); return flow.state(); }

test('the happy path: R1 → swap → gain → D → swap back → R2 → result; input-only swaps; one compute', async () => {
  const d = deps(), f = createMicVsMicFlow(d);
  assert.equal(mvmBlocked(f.state()), 'choose-reference');
  f.choose(REF, { inputId: 'umik', inputChannel: 0 });
  assert.equal(mvmBlocked(f.state()), 'same-input');
  f.choose(REF, DEV);
  await runTo(f, 'gain');
  assert.equal(mvmBlocked(f.state()), 'note-gain');
  f.setGain({ db: 32, note: 'knob at 2 o\'clock' });
  const st = await runTo(f, 'result');
  assert.equal(st.error, null);
  assert.deepEqual(d.calls, [['measure', 'R1', 'umik', 0], ['swap', 'iface', 1], ['measure', 'D', 'iface', 1], ['swap', 'umik', 0], ['measure', 'R2', 'umik', 0], ['compute', 'R1', 'D', 'R2', 32]]);
  assert.equal(mvmResultLine(st.result), 'Good to ±0.6 dB between 40 Hz and 16 kHz; sensitivity ±0.4 dB.');
  assert.deepEqual(MVM_STEPS.slice(-1), ['result']);
});

test('a failed take stays on its step with the error; the repeat gate sends the flow back to R1 with no result', async () => {
  const f = createMicVsMicFlow(deps({ fail: 'D' }));
  f.choose(REF, DEV); await runTo(f, 'gain'); f.setGain({ note: 'max' });
  await runTo(f, 'measure-d'); await f.advance();
  assert.equal(f.state().step, 'measure-d'); assert.equal(f.state().error.code, 'capture-gap');
  const g = createMicVsMicFlow(deps({ compute: () => ({ ok: false, code: 'repeat-mismatch' }) }));
  g.choose(REF, DEV); await runTo(g, 'gain'); g.setGain({ db: 0 });
  for (let i = 0; i < 6 && !g.state().error; i++) await g.advance();
  assert.equal(g.state().step, 'measure-r1'); assert.equal(g.state().error.code, 'repeat-mismatch'); assert.deepEqual(g.state().takes, {});
  g.cancel(); assert.equal(g.state().step, 'choose');
});
