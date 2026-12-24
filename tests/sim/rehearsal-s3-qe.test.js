// QE S3 dress rehearsal (roadmap 2026-12-24: M5 + M6; docs/test-plan.md §9.3). The gate before the S3 live session: the export,
// a Verify run in the sim (live Verify needs the owner, D-046), the dB SPL target path (relative and SPL mode) and the mic-vs-mic
// procedure with its repeat gate and uncertainty. Assertion numbers: design/export agreed with worker-design, SPL/mic-vs-mic
// with the AE (pending; the todos name what each waits for).
import test from 'node:test';

const T = (why) => ({ todo: why });
const WD = 'assertions agreed with worker-design (pending)';
const AE = 'numbers from the AE (u, v, r, band, repeats; pending)';

// ---- M5: export ----------------------------------------------------------------------------------------------------------
test('S3 M5 export: one WAV per driver (format, rate, length = taps), cut-only on the exported taps', T(WD));
test('S3 M5 export: meta.json ↔ session consistency (variant, rates, driver map, design version) and the README naming the files', T(WD));
test('S3 M5 export: no rig value in the export beyond the session/profile data (BUG-079 class)', T(WD));

// ---- M5: Verify in the sim -----------------------------------------------------------------------------------------------
test('S3 M5 verify: plausibility at −50 first (F-114), then the verify ladder and run → measured vs predicted within the verdict bound', T('US-012 sim path + the S2 design output'));
test('S3 M5 verify fault: the filter not loaded (sim plays uncorrected) → the verdict says so, never "verified"', T('US-012'));

// ---- M6: the dB SPL target path (E-93 v1.90, E-95; agreed with the AE) ----------------------------------------------------
// SPL mode needs a mic UNIT with a measured selfNoiseHfDbfs (unit data in the local mic profile; until then v1.90 forces relative mode)
test('S3 M6 SPL mode: a plausible cal + a unit hiss value, a loud coupling → stop at 75 dB SPL (limitedBy target-spl), HOLD-1, Z-based', T('E-93 (1) + a sim unit hiss'));
test("S3 M6 SPL mode: m ≥ +30 reached before the target → stops earlier and quieter (limitedBy 'margin')", T('E-93 (1)'));
test('S3 M6 SPL mode: a quiet coupling → runs to the cap; the SPL target never raises any dBFS value (LS-1)', T('E-93 (1)'));
test("S3 M6 every mode: broadband window RMS ≥ the active (b) threshold − 6 dB → 'mic-headroom' stop", T('E-93 (1b)'));
test('S3 M6 relative mode: no cal / no unit hiss (v1.90) → limitedBy margin (m ≥ +30) or the top; SPL shown "may read low"', T('E-93 v1.90'));
test('S3 M6 hearing limit: total SPL + 3 dB ≥ 85 (81 provisional) → stop, outcome hearing-limit', T('E-93 (1)(e)'));
// REW SPL cross-check (E-95; live: the owner operates REW, agents read only) — the comparison logic in the sim
test('S3 M6 REW cross-check: |Δ| ≤ 0.5 dB → verified; Δ ≈ +2.76 dB → sign flip named; a repeat 10 dB lower agreeing within 0.3 dB (linearity)', T('E-95'));

// ---- M6: mic-vs-mic calibration (US-016, E-95, architecture §15.9) — sim, then LIVE in S3 (R = UMIK, D = her second mic) ----
// R1 → D → R2, one driver alone, B ≥ 3, m ≥ +30; assert over 100 Hz–10 kHz at 1/6 oct (the computed valid band must contain it)
test('S3 mic-vs-mic clean: sensitivity error ≤ 0.1 dB (u), response ≤ 0.2 dB per 1/6-oct band (v); stated u_S, u(f) ≥ the actual error', T('E-95 build'));
test('S3 mic-vs-mic placement: D 1 cm off R (HF comb) → |error| ≤ u(f) where u ≤ 1 dB; bands with u > 1 dB flagged and held', T('E-95 build'));
test('S3 mic-vs-mic repeat gate r = 0.5 dB (R1 vs R2, mean 500 Hz–2 kHz): 0.7 dB → refused, no result; 0.3 dB → accepted', T('E-95 build'));
test('S3 mic-vs-mic provisional R: u_S ≈ √(u_place² + 4²) ≈ 4 dB and marked provisional; a calibrator-verified R → u_K,R = 0.3', T('E-95 build'));
test('S3 mic-vs-mic formulas: cal_D = cal_R + d(f) (powers smoothed before the ratio), K_D = K_R − ΔS (mean d over 500 Hz–2 kHz), valid only at D\'s gain', T('E-95 build'));
// architect §15.9 (the owner's D is an analog mic on an interface input; no interface model in fixtures or texts)
test('S3 mic-vs-mic (a): R and D on different input devices (clock ppm offset, latency) → each take analysed alone, cal = truth, timing never enters', T('§15.9 build + sim two-input hook'));
test('S3 mic-vs-mic (b): inside the sequence an input swap keeps the output armed — no new checklist, attestation or ladder', T('§15.9 build'));
test("S3 mic-vs-mic (h) MS-1: a chain change between R1 and R2 (sim chain gain raised while silent) → 'chain-changed-during-run', D discarded", T('§15.9 build'));
test('S3 mic-vs-mic (i) MS-2: a more sensitive D (k > 0) never loosens the thresholds; a less sensitive D (k < 0) lowers them by |k|', T('§15.9 build'));
test('S3 mic-vs-mic (j) MS-3: swapInput outside the sequence → refused and disarms', T('§15.9 build'));
test('S3 mic-vs-mic (k) WD-2 on swap: a loopback / virtual input as D → refused', T('§15.9 build'));
test("S3 mic-vs-mic (c): D's take replays R1's exact per-channel levels; a plan for D above R1's final level is refused", T('§15.9 build'));
test('S3 mic-vs-mic (d): D on input channel 2 selected correctly; an input beyond what the browser delivers → a clear refusal', T('§15.9 build'));
test('S3 mic-vs-mic (e/f/g): R1 vs R2 > 0.5 dB (sim mic moved) → no result; D\'s gain recorded, "valid only at this gain"; u > 1 dB bands held', T('§15.9 build'));
