// QE US-007 v1 live TF, stimulus mode: the session layer (startLiveTf) on the sim, against QE conditions 1–5 and 7.
// Independent of tests/unit/engine/livetf.test.js: no stimulus regeneration here; the oracle is the stimulus's own
// periodicity (y[n] = y[n+L] across every seam), the gain envelope, and the timing rules CC-2…CC-4 as written in the spec.
// Pure Node, sim adapter, no device, nothing under local/.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { startLiveTf } from '../../src/engine/livetf.js';
import { runLevelLadder } from '../../src/engine/ladder.js';
import { createEngineClient } from '../../src/engine/client.js';
import { buildPlan } from '../../src/engine/plan.js';
import { armQe } from '../lib/topology.js';
import { attestedGovernor } from '../lib/attest.js';
import { RAMP_ROOM } from '../unit/engine/_ladder.js';

const opened = [];
after(async () => { for (const a of opened) { try { a.stopAll(); await a.close(); } catch { /* closed */ } } });

async function sim({ speed = 20, outs = [0], governor } = {}) {
  let active = true;
  // step (c): RAMP_ROOM — the ladder ramps to and confirms the planned −35 (the ideal room stops early at −50), so the live-TF
  // session tests at −50/−45 run unchanged
  const a = createSimAdapter({ room: RAMP_ROOM, speed, liveStream: 'audio', userActivation: () => active, ...(governor ? { governor } : {}) });
  opened.push(a);
  await a.open(); armQe(a.governor, a.deviceKey());
  const plan = buildPlan({ channels: outs.map((o) => ({ out: o, role: `o${o}`, kind: 'main' })) });
  const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels });
  assert.equal(r.ok, true, `sim ladder: ${r.code} ${r.message}`);
  return { a, ladder: r.handle, setActive: (v) => { active = v; } };
}
const code = (fn) => { try { fn(); } catch (e) { return e.code ?? e.name; } return 'ok'; };
const waitFrame = (a, f) => new Promise((res) => { const t = () => (a.nowFrame() >= f ? res() : setTimeout(t, 2)); t(); });
// owner 2026-12-25 (worker-engine's change set): the live TF runs until STOP; the engine schedules each continuation itself
// (LIVE_TF_CONTINUE_LEAD_S before the chunk ends). These wait for the engine's own continuations instead of clicking Extend.
const waitFor = (pred, ms = 60000) => new Promise((res, rej) => { const t0 = Date.now(); const t = () => (pred() ? res() : Date.now() - t0 > ms ? rej(new Error('timeout')) : setTimeout(t, 5)); t(); });
const seamsOf = (s) => s.reference?.seams || [];
// E-70 (strictRamp default): a start above the −50 dBFS floor ramps. The session-layer tests below play AT the floor (no
// ramp) so they test what they are about; the ramp case is its own test.
const LV = -50;

test('E-70: live TF at −45 ramps from −50 (≤ 0.6 dB/s); the engine continuation B starts at the end of A, at constant gain 1', async () => {
  const { a, ladder } = await sim();
  const s = startLiveTf({ adapter: a, ladder, out: 0, levelDbfsRms: -45, durationS: 20 });
  try {
    const pb = a.lastPlayback, fs = a.openInfo.sampleRate;
    const env = pb.envelope;
    assert.ok(env && Number.isFinite(env.rampEndFrame), 'chunk A carries a ramp envelope');
    const rampEnd = env.rampEndFrame >= pb.startFrame ? env.rampEndFrame : pb.startFrame + env.rampEndFrame;
    // applied level (target −45 + gain) every 10 ms: starts ≤ −50, never rises faster than 0.6 dB/s (+1 %), reaches −45
    const lv = []; for (let f = pb.startFrame + Math.round(0.05 * fs); f < rampEnd + fs; f += 480) { const g = a.outputGainAt(f); if (g > 0) lv.push(-45 + 20 * Math.log10(g)); }
    assert.ok(lv[0] <= -50 + 0.05, `starts at ${lv[0].toFixed(2)} dBFS`);
    let worst = 0; for (let i = 100; i < lv.length; i++) worst = Math.max(worst, lv[i] - lv[i - 100]);   // rise per 1 s
    assert.ok(worst <= 0.6 * 1.01 + 1e-9, `rise ${worst.toFixed(3)} dB per s`);
    assert.ok(Math.abs(lv[lv.length - 1] + 45) < 0.01, `reaches −45 (${lv[lv.length - 1].toFixed(3)})`);
    await waitFor(() => s.status.chunks.length >= 2);
    const ch = s.status.chunks, seam = ch[1].startFrame;
    assert.equal(seam, ch[0].endFrame, 'B starts exactly at A\'s end');
    for (const f of [seam - 1, seam, seam + 1, seam + fs]) assert.equal(a.outputGainAt(f), 1, `B at constant gain 1 (frame ${f - seam} from the seam)`);
  } finally { s.stop(); }
});
test('QE #1: three chunks (two engine continuations) form ONE periodic signal: y[n] = y[n+L] bit-exactly across both seams; gain 1 at the seams', async () => {
  const { a, ladder } = await sim({ speed: 20 })   /* 20×: at 200× the engine's 5 s continuation lead is under timer jitter (extend-too-late) */;
  const s = startLiveTf({ adapter: a, ladder, out: 0, levelDbfsRms: LV, durationS: 6 });
  try {
    await waitFor(() => seamsOf(s).length >= 2 && s.status.chunks.length >= 3);
    const ref = s.reference, L = ref.L, seams = ref.seams.slice(0, 2);
    const chunks = s.status.chunks;
    for (let i = 1; i < 3; i++) assert.equal(chunks[i].startFrame, chunks[i - 1].endFrame, `chunk ${i} starts exactly at the previous end`);
    const fs = a.openInfo.sampleRate, fade = Math.round(0.05 * fs);
    const from = chunks[0].startFrame + fade + 1;
    let mism = 0, first = null;
    for (const seam of seams) for (let n = Math.max(from, seam - L - 2000); n < seam + 2000; n++) {
      if (a.outputSample(0, n) !== a.outputSample(0, n + L)) { mism++; first ??= n; }
    }
    assert.equal(mism, 0, `periodicity broken at frame ${first}`);
    for (const seam of seams) for (const f of [seam - 2, seam - 1, seam, seam + 1]) assert.equal(a.outputGainAt(f), 1, `gain at seam ${seam}, frame ${f}`);
    let e = 0; for (let n = from; n < from + L; n++) e += a.outputSample(0, n) ** 2;
    assert.ok(Math.abs(10 * Math.log10(e / L) - LV) < 0.05, `steady level ${(10 * Math.log10(e / L)).toFixed(3)} dBFS = the chosen ${LV}`);
  } finally { s.stop(); }
});
test('QE #2: stop() cancels an engine-scheduled continuation; output is 0 after the stop ramp', async () => {
  const { a, ladder } = await sim();
  const s = startLiveTf({ adapter: a, ladder, out: 0, levelDbfsRms: LV, durationS: 8 });
  await waitFor(() => seamsOf(s).length >= 1);
  const seam = seamsOf(s)[0];
  s.stop();
  const fs = a.openInfo.sampleRate, stopAt = a.nowFrame();
  assert.ok(stopAt < seam, 'stopped before the seam');
  await waitFrame(a, stopAt + Math.round(0.2 * fs));
  for (const f of [stopAt + Math.round(0.06 * fs), seam, seam + 1000, seam + fs]) assert.equal(a.outputGainAt(f), 0, `gain at ${f} after the stop`);
  assert.equal(s.status.running, false); assert.equal(s.status.reason, 'user');
});
test('QE #5 + level rules: one output in v1; an output not in the ladder, a missing level, a level above the cap → refused (never clamped)', async () => {
  const { a, ladder } = await sim({ outs: [0] });
  const start = (o) => code(() => { const s = startLiveTf({ adapter: a, ladder, levelDbfsRms: -45, durationS: 3, ...o }); s.stop(); });
  for (const out of [[0, 1], '0', 0.5, -1, null]) assert.equal(start({ out }), 'live-tf-outputs', `out ${JSON.stringify(out)}`);
  const c1 = start({ out: 1 });
  assert.ok(['ladder-stale', 'preview-needs-ladder', 'ladder-required'].includes(c1), `output 2 was not in the ladder: ${c1}`);
  assert.ok(['channel-not-allowed', 'output-not-in-topology'].includes(start({ out: 5 })), 'output 6: not in the policy or the topology → refused');
  assert.equal(code(() => startLiveTf({ adapter: a, ladder, out: 0, durationS: 3 })), 'level-missing');
  // step (c): above −35 a start first needs an attestation; with one, above the confirmed −35 → level-above-confirmed;
  // above the cap −20 → level-above-cap (refused, never clamped, whatever the attestation)
  assert.equal(start({ out: 0, levelDbfsRms: -34.9 }), 'chain-attestation-required', '−34.9 without an attestation');
  assert.equal(start({ out: 0, durationS: 121 }), 'duration');
});

test('step (c) live TF with an attestation: −34.9 above the confirmed −35 → level-above-confirmed; −19.9 → level-above-cap', async () => {
  const { a, ladder } = await sim({ outs: [0], governor: attestedGovernor() });
  const start = async (lv) => { await a.governor.pullChainAttestation(); return code(() => { const s = startLiveTf({ adapter: a, ladder, out: 0, levelDbfsRms: lv, durationS: 3 }); s.stop(); }); };
  assert.equal(await start(-34.9), 'level-above-confirmed');
  assert.equal(await start(-19.9), 'level-above-cap');
  assert.equal(await start(-35), 'ok', 'at the confirmed level');
});

test('QE #7: the live TF yields no takes: the session API and its events carry no Measurement, recording or export', async () => {
  const { a, ladder } = await sim({ speed: 20 });
  const s = startLiveTf({ adapter: a, ladder, out: 0, levelDbfsRms: LV, durationS: 6 });
  const events = [];
  for (const ev of ['chunk', 'stopped']) s.on(ev, (x) => events.push([ev, x]));
  await waitFor(() => s.status.chunks.length >= 2);               // one engine continuation
  const stopped = new Promise((r) => s.on('stopped', r)); s.stop(); await stopped;
  const keys = Object.keys(s).sort();
  assert.deepEqual(keys, ['on', 'reference', 'status', 'stop', 'subscribeTf'], 'session API: no take/save/export/recording member, no Extend/keep-alive');
  for (const forbidden of ['measurement', 'save', 'export', 'recording', 'take']) assert.ok(!keys.some((k) => k.toLowerCase().includes(forbidden)), `session API has ${forbidden}: ${keys}`);
  const big = (x) => x && typeof x === 'object' && Object.values(x).some((v) => ArrayBuffer.isView(v) && v.length > 4096);
  assert.ok(events.length >= 2 && !events.some(([, x]) => big(x)), 'events carry display fields only');
  assert.ok(!JSON.stringify(s.status).match(/schemaVersion|capture|recording/), 'status has no Measurement fields');
});
