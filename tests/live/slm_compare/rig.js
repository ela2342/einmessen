// SLM comparison rig, browser glue (team-lead task 2026-12-25). Opens the mic exactly like the app (raw: echo
// cancellation / noise suppression / auto gain reported off; einmessen's own capture worklet, live port), feeds the chunks
// to RigCore (einmessen's shipped LiveCore + cal, G on and off), keeps the raw samples, polls REW through rig_server.py
// (read-only proxy, every 200 ms; backs off to 5 s when REW answers slowly or not at all, so it never weighs on the
// owner's REW session) and ships everything to the server once a second. PLAYS NOTHING: no source node but the mic, nothing
// connected to the destination, and the context has no output device (sinkId 'none' where supported).
// URL parameters: ?mic=<regex on the device label, default umik> &cal=<repo path of the cal file>.
import { RigCore, SERIES, WIDE_SERIES, WindowLeq, LEQ_WINDOW_S } from './rigcore.js';
import { CAPTURE_PROCESSOR_NAME } from '../../../src/engine/io/gate-constants.js';

const P = new URLSearchParams(location.search);
const MIC_RE = new RegExp(P.get('mic') || 'umik', 'i');
const CAL_PATH = P.get('cal') || 'tests/fixtures/mic/7161942.txt';
const REW_POLL_MS = 200, REW_MAX_POLL_MS = 5000, REW_SLOW_MS = 300, SHIP_MS = 1000;
const $ = (id) => document.getElementById(id);
const say = (t, cls = 'dim') => { $('state').textContent = t; $('state').className = cls; };
const logLine = (t) => { $('log').textContent = `${new Date().toISOString().slice(11, 19)} ${t}\n` + $('log').textContent.slice(0, 4000); };
const wallNow = () => performance.timeOrigin + performance.now();
const session = `slm-${new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '')}`;

async function post(path, body, type) {
  const r = await fetch(`/rig/${path}?session=${encodeURIComponent(session)}`, { method: 'POST', headers: { 'Content-Type': type }, body });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${await r.text()}`);
}

async function start() {
  $('start').disabled = true;
  say('asking for the microphone…');
  const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
  probe.getTracks().forEach((t) => t.stop());
  const inputs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default');
  const dev = inputs.find((d) => MIC_RE.test(d.label));
  if (!dev) { say(`no input matches /${MIC_RE.source}/i: ${inputs.map((d) => d.label).join(' | ')}`, 'bad'); return; }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: dev.deviceId }, echoCancellation: false,
    noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 1 } } });
  const track = stream.getAudioTracks()[0], st = track.getSettings();
  if (!(st.echoCancellation === false && st.noiseSuppression === false && st.autoGainControl === false)) {
    say(`the browser does not report raw input: ${JSON.stringify(st)}`, 'bad'); stream.getTracks().forEach((t) => t.stop()); return;
  }
  let ctx, sinkNone = true;
  try { ctx = new AudioContext({ sinkId: { type: 'none' } }); } catch { ctx = new AudioContext(); sinkNone = false; }
  await ctx.resume();
  await ctx.audioWorklet.addModule(new URL('../../../src/engine/io/capture-worklet.js', import.meta.url));
  const src = new MediaStreamAudioSourceNode(ctx, { mediaStream: stream });
  const cap = new AudioWorkletNode(ctx, CAPTURE_PROCESSOR_NAME, { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1,
    channelCountMode: 'explicit', channelInterpretation: 'discrete' });
  src.connect(cap);                                                  // the only connection: mic → capture (no outputs)

  const calText = await (await fetch(`/${CAL_PATH}`, { cache: 'no-store' })).text();
  const core = new RigCore({ fs: ctx.sampleRate, calText, calName: CAL_PATH.split('/').pop(), input: { label: dev.label, channel: 0 } });
  const version = await (await fetch('/rig/version', { cache: 'no-store' })).json().catch(() => null);
  const rewSession = await (await fetch('/rig/rew-session', { cache: 'no-store' })).json().catch((e) => ({ ok: false, error: String(e) }));
  const head = [{ ...core.meta, session, startedAt: new Date().toISOString(), device: dev.label, settings: st, sinkNone,
                  baseLatencyS: ctx.baseLatency ?? null, userAgent: navigator.userAgent, rigVersion: version },
                { kind: 'rew-session', wall: wallNow(), ...rewSession }];
  await post('log', JSON.stringify({ records: head }), 'application/json');
  logLine(`${dev.label} @ ${ctx.sampleRate} Hz; cal ${CAL_PATH}; SPL offset ${core.meta.splOffsetDb?.toFixed(2)} dB (${core.meta.splStatus}); output ${sinkNone ? 'none' : 'device (nothing connected)'}`);

  let audio = [], audioFrame = null, seq = 0, rew = [], lastLv = {}, lastRew = null, sent = 0;
  const leqEm = Object.fromEntries([...SERIES, ...WIDE_SERIES].filter((s) => s[s.length - 1] === 'S').map((s) => [s, new WindowLeq()]));
  const leqRew = new WindowLeq();
  const { port1, port2 } = new MessageChannel();
  cap.port.postMessage({ type: 'port', role: 'live', port: port2 }, [port2]);
  port1.onmessage = ({ data }) => {
    if (data.type !== 'chunk') { core.records.push({ kind: data.type, frame: data.frame ?? null, reason: data.reason ?? null }); return; }
    if (audioFrame === null) audioFrame = data.frame;
    audio.push(data.data.slice());
    core.push(data.frame, data.data, wallNow());
  };

  let pollMs = REW_POLL_MS;
  const pollRew = async () => {                                     // REW, read-only, through the server's whitelist
    let slow = false;
    try {
      const r = await (await fetch('/rig/rew', { cache: 'no-store' })).json();
      if (!r.cached) rew.push({ kind: 'rew', wall: r.tMidMs, ok: r.ok, error: r.error, rttMs: r.rttMs, body: r.body, pollMs });
      lastRew = r.ok ? r.body : null;
      if (lastRew) leqRew.push(r.tMidMs / 1000, lastRew.leq, lastRew.elapsedTime);
      slow = !r.ok || r.rttMs > REW_SLOW_MS;
    } catch (e) { rew.push({ kind: 'rew', wall: wallNow(), ok: false, error: String(e), pollMs }); slow = true; }
    pollMs = slow ? Math.min(REW_MAX_POLL_MS, pollMs * 2) : REW_POLL_MS; // back off, never faster than 5 Hz
    setTimeout(pollRew, pollMs);
  };
  pollRew();

  setInterval(async () => {                                          // ship log + raw audio once a second
    const recs = core.drain().concat(rew.splice(0));
    for (const r of recs) if (r.kind === 'em') {
      lastLv[`${r.s}${r.g}`] = r.level;
      if (r.g === 'on' && leqEm[r.s] && r.leq !== null) leqEm[r.s].push(r.at, r.leq, r.n);
    }
    const chunks = audio.splice(0), n = chunks.reduce((s, c) => s + c.length, 0);
    const buf = new Float32Array(n); let p = 0; for (const c of chunks) { buf.set(c, p); p += c.length; }
    const f0 = audioFrame; audioFrame = null;
    try {
      if (n) await fetch(`/rig/audio?session=${encodeURIComponent(session)}&seq=${seq++}&frame=${f0}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: buf.buffer })
        .then((r) => { if (!r.ok) throw new Error(`audio: HTTP ${r.status}`); });
      if (recs.length) await post('log', JSON.stringify({ records: recs }), 'application/json');
      sent += n;
      say(`running · ${(sent / ctx.sampleRate / 60).toFixed(1)} min recorded · REW ${lastRew ? `${lastRew.splWeighting}${lastRew.filter[0]} ${lastRew.spl.toFixed(1)}` : 'not readable'}`, 'ok');
    } catch (e) { say(`could not write the log: ${e.message}`, 'bad'); }
    const tb = $('levels').tBodies[0];
    tb.innerHTML = rowsHtml({ lastLv, lastRew, leqEm, leqRew });
  }, SHIP_MS);
  say('running', 'ok');
}

const MODE = (b) => (b ? `${b.splWeighting} ${b.filter}` : null);
/** The table: einmessen's meters (IEC and Z wide), REW's value only in the row it measures (REW's Z next to both Z rows,
 *  since REW's Z is the wide one, E-61d) and, in the other rows, what REW is set to; then 30 s Leq rows (REW: its Leq in
 *  its own Leq weighting, from its running Leq). */
function rowsHtml({ lastLv, lastRew, leqEm, leqRew }) {
  const f = (v) => (Number.isFinite(v) ? v.toFixed(1) : '–');
  const rewMode = lastRew ? `${lastRew.splWeighting}${lastRew.filter[0]}` : null;
  const rewCell = (s) => {
    if (!lastRew) return '<span class="dim">not readable</span>';
    const same = s === rewMode || (s.startsWith('Zw') && rewMode === `Z${s[2]}`);
    return same ? f(lastRew.spl) : `<span class="dim">REW is set to ${MODE(lastRew)}</span>`;
  };
  const name = (s) => (s.startsWith('Zw') ? `LZw${s[2]} (Z wide)` : `L${s}`);
  const order = ['AS', 'AF', 'CS', 'CF', 'ZS', 'ZwS', 'ZF', 'ZwF'];
  const spl = order.map((s) => `<tr><th>${name(s)}</th><td>${f(lastLv[`${s}on`])}</td><td>${s.startsWith('Zw') ? '' : f(lastLv[`${s}off`])}</td><td>${rewCell(s)}</td></tr>`);
  const rewLeqW = lastRew?.leqWeighting ?? null;
  const leq = ['AS', 'CS', 'ZS', 'ZwS'].map((s) => {
    const w = s.startsWith('Zw') ? 'Z' : s[0], lbl = s.startsWith('Zw') ? 'LZweq (Z wide)' : `L${s[0]}eq`;
    const r = !lastRew ? '<span class="dim">not readable</span>' : rewLeqW === w ? f(leqRew.value())
      : `<span class="dim">REW's Leq is ${rewLeqW}-weighted</span>`;
    return `<tr><th>${lbl}, last ${LEQ_WINDOW_S} s</th><td>${f(leqEm[s].value())}</td><td></td><td>${r}</td></tr>`;
  });
  return [...spl, `<tr><td colspan="4" class="dim">Leq over the last ${LEQ_WINDOW_S} s (the figure the two meters agree on best; the moment-to-moment values differ by about ±0.5 dB because REW is read only every 0.2 s)</td></tr>`, ...leq].join('');
}

$('start').addEventListener('click', () => start().catch((e) => { say(`failed: ${e.message}`, 'bad'); $('start').disabled = false; }));
