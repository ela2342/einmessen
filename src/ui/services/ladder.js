// Level ladder (E-14b, engine runLevelLadder; ux-spec §5.6): pink on one driver at a time, −50 dBFS up to the cap in
// E-70: per driver a hold at −50, a 0.6 dB/s ramp, a hold at the top, then all together; the mic must follow. Required before any measurement; the result is stored in the session
// (session.setup.levelLadder) and checked for staleness by the engine (expectedMicDbfs → 'ladder-stale').
// Output goes through the audio service as an external playback, so STOP/Esc/hidden tab abort it like any other.

const STEP_S = 2, GAP_S = 0.5, LEAD_S = 0.3, AMBIENT_S = 1;

/** Ladder steps under the active cap (the engine's LADDER_STEPS_DBFS when available). */
export function ladderSteps(capDbfs, steps = [-50, -45, -40, -35]) {
  return steps.filter((l) => l <= capDbfs + 1e-9);
}

/** Planned duration in s: per driver 1 s ambient + per step (0.3 s lead + 2 s + 0.5 s gap). */
export function ladderDurationS(nChannels, nSteps, k = {}) {
  const step = (k.leadS ?? LEAD_S) + (k.stepS ?? STEP_S) + (k.gapS ?? GAP_S);
  return nChannels * ((k.ambientS ?? AMBIENT_S) + nSteps * step);
}

const r1 = (x) => (Number.isFinite(x) ? (Math.round(x * 10) / 10).toFixed(1).replace('-', '−') : '—');

/**
 * Abort text per ux-spec §5.6 (cause + action). `fail` = the engine's { code, message, channel, levelDbfs, partial };
 * `nameOf(out)` → driver name. Returns { text, code, raw }.
 */
export function ladderAbortText(fail, nameOf = (o) => `output ${o + 1}`, { lastLevelDbfs = null, lastOut = null } = {}) {
  const out = fail.channel ?? lastOut;
  const driver = out === null || out === undefined ? 'the speakers' : nameOf(out);
  const steps = fail.partial?.channels?.[out]?.steps || [];
  const last = steps[steps.length - 1];
  // the level that played when it stopped: the engine's, else the last level the checked ramp reported (never "—")
  const lv = Number.isFinite(fail.levelDbfs) ? fail.levelDbfs : Number.isFinite(lastLevelDbfs) ? lastLevelDbfs : null;
  const level = r1(lv);
  const atLevel = lv !== null ? ` at ${level} dBFS` : '';
  let text;
  switch (fail.code) {
    case 'ladder-peak':
      text = `✕ Stopped: the mic peaked at ${r1(last?.peakDbfs)} dBFS on ${driver} at ${level} dBFS. Lower the amp gain or move the mic away, then repeat.`; break;
    case 'ladder-loud':
      text = `✕ Stopped: ${driver} was louder at the mic than expected at ${level} dBFS (${r1(last ? last.rmsDbfs + 25 : NaN)} dB over). Check the amplifier gain before going on.`; break;
    case 'ladder-nonlinear': {
      const a = steps[steps.length - 2], b = last;
      const dOut = a && b ? b.inBandDbfs - a.inBandDbfs : NaN, dIn = a && b ? b.levelDbfs - a.levelDbfs : 5;
      text = `✕ Stopped: ${driver} didn't get louder in step with the level (${r1(dIn)} dB more in, ${r1(dOut)} dB at the mic). Something in the chain may limit or switch. Check it, then repeat.`; break;
    }
    case 'ladder-no-signal':
      text = `✕ Stopped: no sound from ${driver} at the mic. Check routing, amplifier and mute, then repeat.`; break;
    case 'watchdog-tripped':
      text = `✕ Stopped by the acoustic watchdog on ${driver}${atLevel}. Check the chain, then repeat the level ladder.`; break;
    case 'capture-late':   // BUG-056: einmessen's own timing, not the computer or the chain (UX final text)
      text = `✕ Stopped${atLevel}: einmessen started the recording too late. That's on our side, not your computer; nothing else plays. Repeat the level ladder. If it repeats, keep the session file and report it.`; break;
    case 'capture-gap':   // a real dropout in the audio stream (or the mic disappeared)
      text = /microphone track ended/i.test(String(fail.message || ''))
        ? `✕ Stopped${atLevel}: the microphone disappeared (unplugged or switched off). Reconnect it, choose it again in Setup, then repeat the level ladder.`
        : `✕ Stopped${atLevel}: the recording lost audio for a moment (a dropout in the audio stream). Close heavy apps or browser tabs, check the cable, then repeat the level ladder. If it repeats, keep the session file and report it.`; break;
    case 'ladder-no-acoustic-input':
      text = '✕ Stopped: the input hears no room at all (digital loopback or dead input?). Choose the measurement mic as input, then repeat.'; break;
    case 'ladder-stale':
      text = '✕ Stopped: the audio session changed during the ladder. Repeat it.'; break;
    case 'aborted':
      text = '✕ Level ladder stopped. Nothing else plays; repeat it when ready.'; break;
    default:
      text = `✕ Level ladder stopped on ${driver}${atLevel} (${fail.code || 'error'}). Repeat it; if it happens again, keep the session file.`;
  }
  return { text, code: fail.code, raw: fail.message || '' };
}

/** Watchdog trip reasons (adapter 'error' { code: 'watchdog-tripped', reason }) → banner text (ux-spec §5.6). */
export function watchdogText(reason, driver, levelDbfs = null) {
  const on = `${driver ? ` on ${driver}` : ''}${Number.isFinite(levelDbfs) ? ` at ${r1(levelDbfs)} dBFS` : ''}`;
  const what = {
    'mic-peak': `the mic peaked near full scale${on}`,
    'mic-rms-abs': `the mic got far too loud${on}`,
    'mic-rms-expected': `the mic got much louder than expected${on}`,
    'mic-lost': 'the mic signal was lost',
    'mic-silent': `the mic heard nothing${on}`,
  }[reason] || `the mic level was out of range${on}`;
  return `Stopped by the acoustic watchdog: ${what}. Nothing saved. Check the chain, then repeat the level ladder.`;
}

/**
 * createLadderService({ store, audio, getEngine, planFor }) → { run(), stop(), durationS(eng) }.
 * State in store.ladder: { phase: 'idle'|'running'|'done'|'failed', rows: { [out]: { steps: [], status } }, current, error, startedAt, totalS }.
 */
export function createLadderService({ store, audio, getEngine, planFor }) {
  let ctl = null, client = null;
  // WD-1: the engine handle stays in memory, bound to the audio session; only its plain summary goes into the session
  let cur = null;   // { handle, token, policy, summary, atMs, invalidatedBy? }
  const current = () => cur;
  const invalidate = (by) => { if (cur && !cur.invalidatedBy) { cur = { ...cur, invalidatedBy: by }; setL((l) => ({ ...l, invalidated: by, tick: (l.tick || 0) + 1 })); } };
  // a closed/reopened audio session renews the engine token: the handle is gone with it
  let lastStatus = store.get().audio?.status;
  store.subscribe((s) => {
    const st = s.audio?.status;
    if (st !== lastStatus) { lastStatus = st; if (st !== 'open' && cur) invalidate('audio closed'); }
  });
  const get = () => store.get();
  const setL = (fn) => store.set((s) => ({ ...s, ladder: fn(s.ladder || { phase: 'idle' }) }));

  function info(eng) {
    const plan = planFor(eng);
    const cap = audio.adapter.governor.policy.capDbfsRms;
    const steps = ladderSteps(cap, eng.LADDER_STEPS_DBFS ? [...eng.LADDER_STEPS_DBFS] : undefined);
    // E-70: the engine's own duration (ramp per channel + the joint step); the old step formula made the backstop fire early
    const totalS = typeof eng.ladderDurationS === 'function' ? eng.ladderDurationS(plan.channels.length, cap)
      : ladderDurationS(plan.channels.length, steps.length, { stepS: eng.LADDER_STEP_S, gapS: eng.LADDER_GAP_S, ambientS: eng.LADDER_AMBIENT_S });
    return { plan, steps, totalS };
  }

  async function plannedInfo() {
    const eng = await getEngine();
    if (!eng || !eng.runLevelLadder || get().audio.status !== 'open') return null;
    try { const x = info(eng); return { steps: x.steps, totalS: x.totalS, channels: x.plan.channels.map((c) => c.out) }; } catch { return null; }
  }

  async function run() {
    const s = get().session;
    const outs = s.setup.channels.map((c) => c.out);
    const why = audio.blockReason({ outs, kind: 'ladder' });
    if (why) return { ok: false, reason: why };
    const eng = await getEngine();
    if (!eng || !eng.runLevelLadder || !audio.adapter.raw) return { ok: false, reason: 'The measurement engine is not available.' };
    let x;
    try { x = info(eng); } catch (e) { return { ok: false, reason: e.message }; }
    if (!client) client = eng.createEngineClient({ mode: typeof Worker === 'function' ? 'worker' : 'inline' });
    const nameOf = (o) => (s.setup.channels.find((c) => c.out === o) || {}).name || `output ${o + 1}`;
    const myCtl = new AbortController();
    ctl = myCtl;
    cur = null;   // a new ladder replaces the old handle, whatever its outcome
    const handle = audio.beginExternal({ kind: 'ladder', label: 'Level ladder', outs, levelDbfs: x.steps[x.steps.length - 1], durationS: x.totalS,
      outputEndsS: x.totalS + 1 }, () => myCtl.abort());
    setL(() => ({ phase: 'running', invalidated: null, rows: Object.fromEntries(outs.map((o) => [o, { steps: [], status: 'pending' }])), current: { out: outs[0], step: 0 },
      steps: x.steps, error: null, startedAt: Date.now(), totalS: x.totalS, ramp: null, joint: outs.length > 1 ? { status: 'pending' } : null }));
    let res;
    try {
      res = await eng.runLevelLadder({ adapter: audio.adapter.raw, client, channels: x.plan.channels, signal: myCtl.signal,
        // E-70: the ramp between the two holds (every 0.5 s); out null = the joint step with all channels
        onRamp: (rp) => {
          if (ctl !== myCtl) return;
          setL((l) => {
            const rows = { ...l.rows };
            if (rp.out === null || rp.out === undefined) { for (const o of outs) if (rows[o].status === 'running') rows[o] = { ...rows[o], status: 'ok' }; }
            else {
              for (const o of outs) if (o !== rp.out && rows[o].status === 'running') rows[o] = { ...rows[o], status: 'ok' };
              // the live mic level of the running hold (index 0 = start hold, last = top hold), kept until the engine's
              // onStep result for that hold arrives (it reports both when the driver's program ends)
              const live = [...(rows[rp.out].live || [])];
              if (rp.phase === 'hold' && Number.isFinite(rp.rmsDbfs)) live[0] = rp.rmsDbfs;
              if (rp.phase === 'top' && Number.isFinite(rp.rmsDbfs)) live[Math.max(1, (l.steps || []).length - 1)] = rp.rmsDbfs;
              rows[rp.out] = { ...rows[rp.out], status: 'running', live };
            }
            const joint = rp.out === null || rp.out === undefined ? { status: 'running', levelDbfs: rp.levelDbfs, micDbfs: rp.rmsDbfs, phase: rp.phase } : l.joint || null;
            return { ...l, rows, joint, ramp: { out: rp.out ?? null, outs: rp.outs, levelDbfs: rp.levelDbfs, micDbfs: rp.rmsDbfs, phase: rp.phase } };
          });
        },
        onStep: (st) => {
          if (ctl !== myCtl) return;
          setL((l) => {
            const rows = { ...l.rows, [st.out]: { ...l.rows[st.out], steps: [...(l.rows[st.out]?.steps || []), st], status: 'running' } };
            for (const o of outs) if (o !== st.out && rows[o].status === 'running') rows[o] = { ...rows[o], status: 'ok' };
            return { ...l, rows, current: { out: st.out, step: rows[st.out].steps.length, levelDbfs: st.levelDbfs, micDbfs: st.rmsDbfs } };
          });
        } });
    } catch (e) {
      res = { ok: false, code: e && e.code ? e.code : 'error', message: e && e.message ? e.message : String(e), channel: null, levelDbfs: null };
    } finally {
      if (handle.active()) handle.end();
      if (ctl === myCtl) ctl = null;
    }
    if (res.ok) {
      const raw = audio.adapter.raw;
      cur = { handle: res.handle, token: raw.sessionToken, policy: raw.governor && raw.governor.policy, summary: res.summary, atMs: Date.now() };
      // the summary is the reference for the next session (AE); never accepted back as a handle
      store.set((st) => (st.session ? { ...st, session: { ...st.session, setup: { ...st.session.setup, levelLadder: { ...res.summary, at: new Date(cur.atMs).toISOString() } } } } : st));
      setL((l) => ({ ...l, phase: 'done', rows: Object.fromEntries(Object.entries(l.rows).map(([o, r]) => [o, { ...r, status: 'ok' }])), current: null, ramp: null,
        joint: l.joint ? { ...l.joint, status: 'ok' } : (outs.length > 1 ? { status: 'ok' } : null) }));
      return { ok: true };
    }
    const lr = get().ladder && get().ladder.ramp;
    const err = ladderAbortText(res, nameOf, { lastLevelDbfs: lr ? lr.levelDbfs : null, lastOut: lr && lr.out !== null && lr.out !== undefined ? lr.out : null });
    setL((l) => ({ ...l, phase: 'failed', current: null, ramp: null, joint: l.joint && l.joint.status === 'running' && res.channel === null ? { ...l.joint, status: 'failed' } : l.joint, error: err,
      rows: Object.fromEntries(Object.entries(l.rows).map(([o, r]) => [o, Number(o) === res.channel ? { ...r, status: 'failed' } : r])) }));
    return { ok: false, reason: err.text, code: res.code };
  }

  function stop() { if (ctl) ctl.abort(); }

  return { run, stop, plannedInfo, current, invalidate };
}

const KIND_LABEL = { plan: 'Measurement', pink: 'Pink noise', 'live-tf': 'Live TF', 'preview-render': 'Preview' };

/**
 * BUG-047 (AD §35 LD-1/2/4): what the safety display shows = ONLY the adapter's governor-checked 'playing' event
 * (`checked`, src/engine/io/playing-event.js), never UI intent and never inferred from progress callbacks. `playing` (the UI
 * registration) only supplies the label and the duration. Level = max over the outputs; the list goes in the tooltip.
 * Between ladder steps (or before the first chunk) nothing is checked → levelDbfs null ("—").
 * → { label, levelDbfs, perOut: [{ out, name, levelDbfs }], outs, names, roles, stepText, hpHz, checked } | null
 */
/**
 * E-70: where the strictRamp preamble stands NOW, from the governor-checked program's `ramp` (playing event) and the
 * adapter's frame clock: { ramping, levelDbfs, leftS, toDbfs } | null (no ramp, or already at the target).
 */
export function rampNow(checked, nowFrame, fs = 48000) {
  const r = checked && checked.playing ? checked.ramp : null;
  if (!r || !Number.isFinite(r.rampEndFrame) || !Number.isFinite(nowFrame) || !(fs > 0)) return null;
  if (nowFrame >= r.rampEndFrame) return null;
  const rampStart = r.rampEndFrame - (r.rampS || 0) * fs;
  const t = Math.max(0, (nowFrame - rampStart) / fs);
  const lv = Math.min(r.toDbfs, r.fromDbfs + (r.rateDbPerS || 0) * t);
  return { ramping: true, levelDbfs: nowFrame < rampStart ? r.fromDbfs : lv, leftS: Math.max(0, (r.rampEndFrame - nowFrame) / fs), toDbfs: r.toDbfs };
}

export function bandNow(playing, checked, channels = [], nowFrame = null, fs = 48000) {
  const live = !!(checked && checked.playing);
  if (!playing && !live) return null;
  const ch = (o) => channels.find((c) => c.out === o);
  const nameOf = (o) => (ch(o) && ch(o).name) || `out ${o + 1}`;
  const roleOf = (o) => (ch(o) && ch(o).role) || String(o + 1);
  const label0 = playing ? playing.label : (KIND_LABEL[checked.kind] || 'Output');
  if (!live) return { label: label0, levelDbfs: null, perOut: [], outs: [], names: [], roles: [], stepText: null, hpHz: null, checked: false, ramp: null };
  const outs = [...checked.outs];
  const perOut = outs.map((o) => ({ out: o, name: nameOf(o), levelDbfs: checked.levelDbfsRms[o] }));
  const lv = perOut.map((x) => x.levelDbfs).filter(Number.isFinite);
  const st = checked.ladderStep || null;
  const ramp = rampNow(checked, nowFrame, fs);   // E-70: during the preamble the band shows the level playing now
  return {
    ramp,
    label: st ? `${st.verify ? 'Verify ladder' : 'Level ladder'} ${nameOf(st.out)}` : label0,
    levelDbfs: ramp ? ramp.levelDbfs : lv.length ? Math.max(...lv) : null, perOut, outs, names: outs.map(nameOf), roles: outs.map(roleOf),
    stepText: st ? (st.probe ? 'tweeter probe' : `step ${st.index}`) : null, hpHz: st && Number.isFinite(st.hpHz) ? st.hpHz : null, checked: true,
  };
}

/** Tooltip line: every output's checked level ("Main L −50.0 · Sub −50.0 dBFS RMS"). */
export function bandOutsText(b, fmt = (x) => String(x)) {
  return b && b.perOut.length ? `${b.perOut.map((x) => `${x.name} ${fmt(x.levelDbfs)}`).join(' · ')} dBFS RMS` : 'nothing playing right now';
}

/** The band label without the channel name the chip next to it already shows ("Level ladder Main L" + [Main L] → "Level ladder"). */
export function bandLabel(b) {
  const n = b.names && b.names.length === 1 ? String(b.names[0]) : null;
  return n && b.label.endsWith(` ${n}`) ? b.label.slice(0, -n.length - 1) : b.label;
}
