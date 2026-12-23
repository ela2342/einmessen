// Setup §5 "Record room noise (10 s, silent)": capture only, no output (engine recordRoomNoise). The result goes into
// session.roomNoise and feeds the mic meter's "dB above room", the SNR guide, the countdown reference "room noise (Setup)"
// and the Setup live-lane trace. Uncalibrated dBFS (the same scale as the mic meter and the live RTA without a cal).

export function createRoomNoiseService({ store, audio, getEngine }) {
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
    if (!eng || !eng.recordRoomNoise || !audio.adapter.raw) return { ok: false, reason: 'The measurement engine is not available.' };
    if (!client) client = eng.createEngineClient({ mode: typeof Worker === 'function' ? 'worker' : 'inline' });
    if (!durationS) durationS = eng.ROOM_NOISE_DEFAULT_S || 10;   // AE: 10 s (steady low-bass bands)
    const my = new AbortController(); ctl = my;
    const offStop = audio.onStop(() => my.abort());   // STOP/Esc also cancels a recording
    setRn({ phase: 'recording', startedAt: Date.now(), durationS, error: null });
    let r;
    try { r = await eng.recordRoomNoise({ adapter: audio.adapter.raw, client, durationS, bands: 3, signal: my.signal }); }
    catch (e) { r = { ok: false, code: e && e.code, message: e && e.message ? e.message : String(e) }; }
    finally { offStop(); if (ctl === my) ctl = null; }
    if (!r || !r.ok) { setRn({ phase: 'failed', error: r?.code === 'aborted' ? 'Stopped — nothing saved.' : `Recording failed: ${r?.message || r?.code || 'unknown'}` }); return { ok: false, reason: r?.message }; }
    const rn = { dbfsRms: r.dbfsRms, spectrum: Float32Array.from(r.spectrum), fHz: Float32Array.from(r.fHz), bands: r.bands, at: r.at || new Date().toISOString(), calibrated: !!r.calibrated };
    store.set((s) => (s.session ? { ...s, session: { ...s.session, roomNoise: rn } } : s));
    setRn({ phase: 'done', error: null });
    return { ok: true, roomNoise: rn };
  }

  function stop() { if (ctl) ctl.abort(); }
  return { record, stop, blockReason };
}
