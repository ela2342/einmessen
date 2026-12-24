// Setup §5 "Record room noise (10 s, silent)": capture only, no output. BUG-044 (architecture §13.2, AE): ONE capture
// through the live pipeline (live.captureAmbient) feeds both the 1/3-oct SNR baseline and the Diff's 1/6-oct noise
// reference; the per-bin ambient stays in the live worker's memory for this audio session only. session.roomNoise keeps
// only the small summary (1/3-oct dB, at, micCalSha, dbfsRms) as history. Without a live pipeline: engine recordRoomNoise.

export function createRoomNoiseService({ store, audio, getEngine, getLive = () => null }) {
  let ctl = null, client = null;
  const get = () => store.get();
  const setRn = (patch) => store.set((s) => ({ ...s, roomNoiseRec: { ...(s.roomNoiseRec || {}), ...patch } }));

  /** Why recording isn't possible now (null = ok). Capture only, but never while something plays. */
  function blockReason() {
    const a = get().audio;
    if (!audio.adapter || a.status !== 'open') return 'Open audio first.';
    if (a.playing || a.countdown || (audio.adapter.raw && audio.adapter.raw.isPlaying)) return 'Stop the current output first.';
    if (get().roomNoiseRec?.phase === 'recording') return 'Recording room noise…';
    return null;
  }

  async function record(durationS) {
    const why = blockReason();
    if (why) return { ok: false, reason: why };
    const eng = await getEngine();
    if (!eng || !eng.recordRoomNoise || !audio.adapter.raw) return { ok: false, reason: "The measurement engine didn't load. Reload the page (Shift+Reload); if it stays, the banner above says why." };
    if (!client) client = eng.createEngineClient({ mode: typeof Worker === 'function' ? 'worker' : 'inline' });
    if (!durationS) durationS = eng.ROOM_NOISE_DEFAULT_S || 10;   // AE: 10 s (steady low-bass bands)
    const my = new AbortController(); ctl = my;
    const offStop = audio.onStop(() => my.abort());   // STOP/Esc also cancels a recording
    setRn({ phase: 'recording', startedAt: Date.now(), durationS, error: null });
    let r;
    const live = getLive();
    const cap = live && live.engineLive && typeof live.engineLive.captureAmbient === 'function' ? live.engineLive : null;
    try {
      if (cap) {
        // STOP/Esc aborts the live capture at once (engine: resolves { cancelled: true }, the held ambient is untouched)
        const res = await cap.captureAmbient(durationS, { signal: my.signal });
        r = !res || res.cancelled || my.signal.aborted ? { ok: false, code: 'aborted' } : { ok: true, ...res, spectrum: res.db || res.spectrum, live: true };
      } else r = await eng.recordRoomNoise({ adapter: audio.adapter.raw, client, durationS, bands: 3, signal: my.signal });
    } catch (e) { r = { ok: false, code: e && e.code, message: e && e.message ? e.message : String(e) }; }
    finally { offStop(); if (ctl === my) ctl = null; }
    // a cancel is neutral (the previous room noise stays as it was); only a real error is 'failed'
    if (r && !r.ok && (r.code === 'aborted' || my.signal.aborted)) { setRn({ phase: 'cancelled', error: null }); return { ok: false, cancelled: true }; }
    if (!r || !r.ok) { setRn({ phase: 'failed', error: `Recording failed: ${r?.message || r?.code || 'unknown'}` }); return { ok: false, reason: r?.message }; }
    const rn = { dbfsRms: r.dbfsRms, spectrum: Float32Array.from(r.spectrum), fHz: Float32Array.from(r.fHz), bands: r.bands || 3, at: r.at || new Date().toISOString(),
      calibrated: !!r.calibrated && !!r.micCalSha, micCalSha: r.calibrated ? r.micCalSha || null : null, ...(r.live ? { live: true } : {}),
      // E-80 (display only): A-weighted broadband in dBFS, and ≈ dB(A) SPL when a cal file gives an offset
      ...(Number.isFinite(r.dbaFs) ? { dbaFs: r.dbaFs } : {}), ...(r.spl && Number.isFinite(r.spl.dbA) ? { spl: { dbA: r.spl.dbA, status: r.spl.status || 'provisional' } } : {}) };
    store.set((s) => (s.session ? { ...s, session: { ...s.session, roomNoise: rn } } : s));
    setRn({ phase: 'done', error: null });
    return { ok: true, roomNoise: rn };
  }

  function stop() { if (ctl) ctl.abort(); }
  return { record, stop, blockReason };
}
