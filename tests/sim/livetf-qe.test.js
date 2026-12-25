// QE US-007 v1 live TF, stimulus mode: the session layer (startLiveTf) on the sim, against QE conditions 1–5 and 7.
// Independent of tests/unit/engine/livetf.test.js: no stimulus regeneration here; the oracle is the stimulus's own
// periodicity (y[n] = y[n+L] across every seam), the gain envelope, and the timing rules CC-2…CC-4 as written in the spec.
// Pure Node, sim adapter, no device, nothing under local/.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { startLiveTf } from '../../src/engine/livetf.js';
import { runLevelLadder, _setLadderClock, LADDER_MAX_AGE_MS } from '../../src/engine/ladder.js';
import { createEngineClient } from '../../src/engine/client.js';
import { buildPlan } from '../../src/engine/plan.js';
import { armQe } from '../lib/topology.js';
import { attestedGovernor } from '../lib/attest.js';
import { RAMP_ROOM } from '../unit/engine/_ladder.js';
const RETIRED_TIMERS = 'RETIRED (owner 2026-12-25: the live TF 10-min stop, the 120 s Extend, the 10-min sequence lapse and the 30-min ladder staleness are deleted) — kept as todo until the removal lands, then deleted';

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
// E-70 (strictRamp default): a start above the −50 dBFS floor ramps, and Extend is refused during the ramp (RA-3). The
// session-layer tests below play AT the floor (no ramp) so they test what they are about; the ramp case is its own test.
const LV = -50;

test('E-70 / RA-3: live TF at −45 ramps from −50 (≤ 0.6 dB/s); Extend during the ramp → extend-during-ramp; after it ok, B at constant gain', async () => {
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
    assert.equal(code(() => s.extend({ durationS: 4 })), 'extend-during-ramp', 'Extend during the ramp');
    await waitFrame(a, rampEnd + Math.round(0.1 * fs));
    assert.equal(code(() => s.extend({ durationS: 4 })), 'ok', 'Extend after the ramp');
    const ch = s.status.chunks, seam = ch[1].startFrame;
    assert.equal(seam, ch[0].endFrame, 'B starts exactly at A\'s end');
    for (const f of [seam - 1, seam, seam + 1, seam + fs]) assert.equal(a.outputGainAt(f), 1, `B at constant gain 1 (frame ${f - seam} from the seam)`);
  } finally { s.stop(); }
});

test('QE #1: three chunks (two Extends) form ONE periodic signal: y[n] = y[n+L] bit-exactly across both seams; gain 1 at the seams', async () => {
  const { a, ladder } = await sim();
  const s = startLiveTf({ adapter: a, ladder, out: 0, levelDbfsRms: LV, durationS: 6 });
  try {
    s.extend({ durationS: 4 });
    s.extend({ durationS: 4 });
    const ref = s.reference, L = ref.L;
    assert.equal(ref.seams.length, 2, 'two seams');
    const chunks = s.status.chunks;
    for (let i = 1; i < chunks.length; i++) assert.equal(chunks[i].startFrame, chunks[i - 1].endFrame, `chunk ${i} starts exactly at the previous end`);
    const fs = a.openInfo.sampleRate, fade = Math.round(0.05 * fs);
    const from = chunks[0].startFrame + fade + 1, to = chunks[2].endFrame - fade - L - 1;
    let mism = 0, first = null;
    for (const seam of ref.seams) for (let n = Math.max(from, seam - L - 2000); n < Math.min(to, seam + 2000); n++) {
      if (a.outputSample(0, n) !== a.outputSample(0, n + L)) { mism++; first ??= n; }
    }
    assert.equal(mism, 0, `periodicity broken at frame ${first}`);
    for (const seam of ref.seams) for (const f of [seam - 2, seam - 1, seam, seam + 1]) assert.equal(a.outputGainAt(f), 1, `gain at seam ${seam}, frame ${f}`);
    let e = 0; for (let n = from; n < from + L; n++) e += a.outputSample(0, n) ** 2;
    assert.ok(Math.abs(10 * Math.log10(e / L) - LV) < 0.05, `steady level ${(10 * Math.log10(e / L)).toFixed(3)} dBFS = the chosen ${LV}`);
    assert.ok(a.outputGainAt(chunks[2].endFrame - 5) < 0.01, 'only the last chunk fades out');
  } finally { s.stop(); }
});

test('QE #4: Extend needs a user action; no activation → refused, the running chunk is unaffected and still ends on time', { todo: RETIRED_TIMERS }, async () => {
  const { a, ladder, setActive } = await sim();
  const s = startLiveTf({ adapter: a, ladder, out: 0, levelDbfsRms: LV, durationS: 4 });
  try {
    setActive(false);
    assert.equal(code(() => s.extend({ durationS: 3 })), 'extend-needs-user-action');
    assert.equal(s.status.chunks.length, 1, 'no chunk was added');
    setActive(true);
    assert.equal(code(() => s.extend({ durationS: 3 })), 'ok', 'with activation');
  } finally { s.stop(); }
  // without any Extend the session ends by itself at its scheduled end (≤ 120 s): no auto-extend path
  const b = await sim({ speed: 200 });
  const s2 = startLiveTf({ adapter: b.a, ladder: b.ladder, out: 0, levelDbfsRms: LV, durationS: 3 });
  const stopped = new Promise((r) => s2.on('stopped', r));
  const ev = await stopped;
  assert.equal(ev.reason, 'ended'); assert.equal(s2.status.chunks.length, 1);
});

test('CC-4: Extends can never schedule the stop more than 120 s ahead; the cap is cumulative over chains', { todo: RETIRED_TIMERS }, async () => {
  const { a, ladder } = await sim({ speed: 1 });                      // real time: "now" stays ≈ the start
  const s = startLiveTf({ adapter: a, ladder, out: 0, levelDbfsRms: LV, durationS: 60 });
  try {
    const fs = a.openInfo.sampleRate;
    assert.equal(code(() => s.extend({ durationS: 70 })), 'duration', '60 + 70 > 120');
    assert.equal(code(() => s.extend({ durationS: 55 })), 'ok', '60 + 55 ≤ 120');
    const ahead = (s.status.endFrame - a.nowFrame()) / fs;
    assert.ok(ahead <= 120 + 1e-6, `scheduled end ${ahead.toFixed(2)} s ahead`);
    const c = code(() => s.extend({ durationS: 10 }));
    assert.equal(c, 'duration', `a third chunk at ~115 s ahead: ${c}`);
    const c2 = code(() => s.extend({}));                              // the default length must respect the cap as well
    assert.ok(c2 === 'duration' || (c2 === 'ok' && (s.status.endFrame - a.nowFrame()) / fs <= 120 + 1e-6), `default Extend: ${c2}`);
  } finally { s.stop(); }
});

test('QE #2: stop() cancels a pre-scheduled chunk; Extend after stop → live-tf-stopped; output is 0 after the stop ramp', async () => {
  const { a, ladder } = await sim();
  const s = startLiveTf({ adapter: a, ladder, out: 0, levelDbfsRms: LV, durationS: 4 });
  s.extend({ durationS: 4 });
  const seam = s.reference.seams[0];
  s.stop();
  const fs = a.openInfo.sampleRate, stopAt = a.nowFrame();
  assert.ok(stopAt < seam, 'stopped before the seam');
  await waitFrame(a, stopAt + Math.round(0.2 * fs));
  for (const f of [stopAt + Math.round(0.06 * fs), seam, seam + 1000, seam + fs]) assert.equal(a.outputGainAt(f), 0, `gain at ${f} after the stop`);
  assert.equal(code(() => s.extend({ durationS: 2 })), 'live-tf-stopped');
  assert.equal(s.status.running, false); assert.equal(s.status.reason, 'user');
});

test('QE #3: Extend re-checks the ladder age: 29:59 ok, 30:01 → ladder-stale (nothing added)', { todo: RETIRED_TIMERS }, async () => {
  let now = Date.now();
  _setLadderClock(() => now);
  try {
    const { a, ladder } = await sim({ speed: 1 });
    const s = startLiveTf({ adapter: a, ladder, out: 0, levelDbfsRms: LV, durationS: 30 });
    try {
      now += LADDER_MAX_AGE_MS - 1000;
      assert.equal(code(() => s.extend({ durationS: 5 })), 'ok', '29:59');
      now += 2000;
      assert.equal(code(() => s.extend({ durationS: 5 })), 'ladder-stale', '30:01');
      assert.equal(s.status.chunks.length, 2);
    } finally { s.stop(); }
  } finally { _setLadderClock(null); }
});

test('QE #5 + level rules: one output in v1; an output not in the ladder, a missing level, a level above the cap → refused (never clamped)', async () => {
  const { a, ladder } = await sim({ outs: [0] });
  const start = (o) => code(() => { const s = startLiveTf({ adapter: a, ladder, levelDbfsRms: -45, durationS: 3, ...o }); s.stop(); });
  for (const out of [[0, 1], '0', 0.5, -1, null]) assert.equal(start({ out }), 'live-tf-outputs', `out ${JSON.stringify(out)}`);
  const c1 = start({ out: 1 });
  assert.ok(['ladder-stale', 'preview-needs-ladder', 'ladder-required'].includes(c1), `output 2 was not in the ladder: ${c1}`);
  assert.equal(start({ out: 5 }), 'channel-not-allowed', 'output 6 is outside the policy (channels 1–3)');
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
  const { a, ladder } = await sim({ speed: 200 });
  const s = startLiveTf({ adapter: a, ladder, out: 0, levelDbfsRms: LV, durationS: 3 });
  const events = [];
  for (const ev of ['chunk', 'stopped', 'live-stop-warning']) s.on(ev, (x) => events.push([ev, x]));
  s.extend({ durationS: 2 });
  await new Promise((r) => s.on('stopped', r));
  const keys = Object.keys(s).sort();
  assert.deepEqual(keys, ['extend', 'keepAlive', 'on', 'reference', 'status', 'stop', 'subscribeTf'], 'session API: no take/save/export/recording member');
  for (const forbidden of ['measurement', 'save', 'export', 'recording', 'take']) assert.ok(!keys.some((k) => k.toLowerCase().includes(forbidden)), `session API has ${forbidden}: ${keys}`);
  const big = (x) => x && typeof x === 'object' && Object.values(x).some((v) => ArrayBuffer.isView(v) && v.length > 4096);
  assert.ok(events.length >= 2 && !events.some(([, x]) => big(x)), 'events carry display fields only');
  assert.ok(!JSON.stringify(s.status).match(/schemaVersion|capture|recording/), 'status has no Measurement fields');
});
