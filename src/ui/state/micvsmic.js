// US-016 / architecture §15.9: "Calibrate this mic against a calibrated one" (R1 → D → R2 at the same spot). UI flow model
// only — pure, no DOM. The engine does the measuring, the input swap and the calibration maths (stubbed via `deps`):
//   deps.measure({ role: 'R1'|'D'|'R2', inputId, inputChannel }) → Promise<take | { failed, code }>
//   deps.swapInput({ inputId, inputChannel }) → Promise<{ ok } | { ok: false, reason }>   (only while silent, keeps arming)
//   deps.compute({ r1, d, r2, refCal, gain }) → { ok, micCal, validBandHz, sensitivityDb, uncertaintyDb, uDb } | { ok: false, code: 'repeat-mismatch' | … }
// Texts are placeholders until the UX writes them (ux-spec §15.9 UI flow [UX]).

export const MVM_STEPS = Object.freeze(['choose', 'place', 'measure-r1', 'swap-to-d', 'gain', 'measure-d', 'swap-to-r', 'measure-r2', 'result']);

export function initialMicVsMic() {
  return { step: 'choose', ref: null, dev: null, gain: null, takes: {}, result: null, error: null, busy: false };
}

const next = (step) => MVM_STEPS[Math.min(MVM_STEPS.length - 1, MVM_STEPS.indexOf(step) + 1)];

/** What the current step needs before "Next" is allowed (null = ready). */
export function mvmBlocked(st) {
  if (st.busy) return 'busy';
  if (st.step === 'choose') {
    if (!st.ref || !st.ref.calSha) return 'choose-reference';
    if (!st.dev || !st.dev.inputId) return 'choose-device';
    if (st.ref.inputId === st.dev.inputId && (st.ref.inputChannel ?? 0) === (st.dev.inputChannel ?? 0)) return 'same-input';
  }
  if (st.step === 'gain' && !(st.gain && (Number.isFinite(st.gain.db) || (typeof st.gain.note === 'string' && st.gain.note.trim())))) return 'note-gain';
  return null;
}

/**
 * One controller for the wizard: advance() runs the step's engine action; a failed take stays on its step with the error;
 * R1 vs R2 mismatch (repeat gate) sends the flow back to measure-r1 with no result; cancel() ends without a cal.
 */
export function createMicVsMicFlow(deps, onChange = () => {}) {
  let st = initialMicVsMic();
  const set = (p) => { st = { ...st, ...p }; onChange(st); return st; };
  const measure = async (role, input) => {
    set({ busy: true, error: null });
    let t;
    try { t = await deps.measure({ role, ...input }); } catch (e) { t = { failed: true, code: e && e.code ? e.code : 'error' }; }
    if (!t || t.failed) return set({ busy: false, error: { code: (t && t.code) || 'error' } });
    return set({ busy: false, takes: { ...st.takes, [role]: t }, step: next(st.step) });
  };
  const swap = async (input) => {
    set({ busy: true, error: null });
    let r;
    try { r = await deps.swapInput(input); } catch (e) { r = { ok: false, reason: e && e.message }; }
    if (!r || r.ok === false) return set({ busy: false, error: { code: 'swap-failed', reason: r && r.reason } });
    return set({ busy: false, step: next(st.step) });
  };
  return {
    state: () => st,
    choose(ref, dev) { if (st.step === 'choose') set({ ref, dev, error: null }); return st; },
    setGain(gain) { if (st.step === 'gain') set({ gain }); return st; },
    async advance() {
      if (mvmBlocked(st)) return st;
      const inR = { inputId: st.ref.inputId, inputChannel: st.ref.inputChannel ?? 0 }, inD = { inputId: st.dev.inputId, inputChannel: st.dev.inputChannel ?? 0 };
      switch (st.step) {
        case 'choose': case 'place': case 'gain': return set({ step: next(st.step) });
        case 'measure-r1': return measure('R1', inR);
        case 'swap-to-d': return swap(inD);
        case 'measure-d': return measure('D', inD);
        case 'swap-to-r': return swap(inR);
        case 'measure-r2': {
          await measure('R2', inR);
          if (st.error) return st;
          let res;
          try { res = deps.compute({ r1: st.takes.R1, d: st.takes.D, r2: st.takes.R2, refCal: st.ref, gain: st.gain }); } catch (e) { res = { ok: false, code: 'compute-error' }; }
          if (!res || !res.ok) {
            if (res && res.code === 'repeat-mismatch') return set({ step: 'measure-r1', takes: {}, error: { code: 'repeat-mismatch' } });
            return set({ step: 'result', result: null, error: { code: (res && res.code) || 'compute-error' } });
          }
          return set({ step: 'result', result: res });
        }
        default: return st;
      }
    },
    cancel() { st = initialMicVsMic(); onChange(st); return st; },
  };
}

/** Result card line (placeholder wording until the UX): "good to ±x dB between a and b Hz; sensitivity ±y dB". */
export function mvmResultLine(res) {
  if (!res || !res.ok || !res.validBandHz) return null;
  const hz = (f) => (f >= 1000 ? `${Math.round(f / 100) / 10} kHz` : `${Math.round(f)} Hz`);
  const u = Number.isFinite(res.uDb) ? res.uDb : null, us = Number.isFinite(res.uSensitivityDb) ? res.uSensitivityDb : null;
  return `Good to ±${u !== null ? u.toFixed(1) : '?'} dB between ${hz(res.validBandHz[0])} and ${hz(res.validBandHz[1])}; sensitivity ±${us !== null ? us.toFixed(1) : '?'} dB.`;
}
