"""A8/A9/A10 (architecture §7): einmessen-design on the rew-api data reproduces FIR_EA_* (preset dj) and
FIR_EA0_* (preset live), plus parity with the original design_fir.py run in-process.

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_reproduce_rew.py -v

Tolerances (set by the audio-engineer, 2026-12-22; numbers in the report printed with -v):
  taps        max |Δ| ≤ 1e-6 · max |tap|  (WAV is float32)
  spectrum    ≤ 0.01 dB / ≤ 0.1° over 28 Hz–20 kHz where |H_wav| > −40 dB (exact DFT, N = 2^18)
  alignment   sub delay (samples) and polarity identical; target level ±0.01 dB
  length      same number of taps and pre-delay; maxGainDb ≤ 0
"""
import os, sys, unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402

TAP_REL = 1e-6
MAG_DB, PH_DEG = 0.01, 0.1
LEVEL_DB = 0.01
REPORT = []


def spec_diff(y_a, y_b, grid, pre):
    from einmessen_design.fir import spectrum_of_taps
    A = spectrum_of_taps(y_a, grid, pre)
    B = spectrum_of_taps(y_b, grid, pre)
    f = grid.f
    sel = (f >= 28) & (f <= 20000) & (abs(B) > 10 ** (-40 / 20))
    dm = 20 * np.log10(abs(A[sel]) / abs(B[sel]))
    dp = np.degrees(np.angle(A[sel] / B[sel]))
    return float(abs(dm).max()), float(abs(dp).max())


class ReproduceWav(unittest.TestCase):
    """einmessen vs the WAV files actually in use in REAPER."""

    def check_variant(self, variant):
        tops, subw = c.WAV[variant]
        c.require(tops, subw, c.NEW_NPZ, c.OLD_NPZ, c.CAL)
        sr1, t = c.read_wav_f32(tops)
        sr2, s = c.read_wav_f32(subw)
        self.assertEqual((sr1, sr2), (48000, 48000))
        ref = {"L": t[:, 0], "R": t[:, 1], "Sub": s[:, 0]}
        res = c.einmessen_result(variant)
        grid = res["_internal"]["grid"]
        self.assertTrue(res["checks"]["cutOnlyPass"], res["checks"])
        for flt in res["filters"]:
            role, y = flt["role"], flt["taps"]
            w = ref[role].astype(np.float32)
            with self.subTest(variant=variant, role=role):
                self.assertEqual(len(y), len(w), "length")
                rel = float(np.max(abs(y.astype(float) - w)) / np.max(abs(w)))
                dm, dp = spec_diff(y, w, grid, flt["preDelaySamples"])
                REPORT.append(f"{variant} {role:3}: taps {len(y)} pre {flt['preDelaySamples']} | max|Δtap|/peak "
                              f"{rel:.2e} | spectrum Δ {dm:.2e} dB / {dp:.2e}° (28 Hz–20 kHz, |H|>−40 dB)")
                self.assertLessEqual(rel, TAP_REL)
                # orchestrator gate: bit-exact float32 taps (stricter than the AE tolerance; catches last-bit drift)
                self.assertTrue(np.array_equal(y, w), f"{variant} {role}: taps not bit-identical to the WAV")
                self.assertLessEqual(dm, MAG_DB)
                self.assertLessEqual(dp, PH_DEG)

    def test_EA_dj(self):
        self.check_variant("EA")

    def test_EA0_live(self):
        self.check_variant("EA0")


class ParityWithOriginal(unittest.TestCase):
    """einmessen vs design_fir.py run in-process on the same data (intermediate values)."""

    def compare(self, variant, with_cal=True):
        c.require(c.ORACLE, c.NEW_NPZ, c.OLD_NPZ, c.CAL)
        H0, info, firs = c.oracle_result(variant, with_cal)
        res = c.einmessen_result(variant, with_cal)
        al, lv = res["alignment"], res["level"]
        tag = f"{variant}{'' if with_cal else ' (no cal)'}"
        REPORT.append(f"{tag}: target level {lv['targetLevelDb']:.6f} vs orig {info['L0']:.6f} dB | sub "
                      f"{'inverted' if al['polarity'] < 0 else 'normal'} {al['subDelaySamples']} samples "
                      f"({al['subDelayMs']:.3f} ms) vs orig pol {info['pol']} {info['delay']} | loss {al['lossDb']:.3f} "
                      f"(worst {al['worstDb']:.3f}, no align {al['lossNoAlignDb']:.3f}) vs orig {info['loss']:.3f} "
                      f"({info['worst']:.3f}, {info['loss0']:.3f}) dB")
        self.assertEqual(al["subDelaySamples"], info["delay"])
        self.assertEqual(al["polarity"], info["pol"])
        self.assertAlmostEqual(lv["targetLevelDb"], info["L0"], delta=LEVEL_DB)
        for ch, v in info["lv"].items():
            self.assertAlmostEqual(lv["perChannelDb"][ch], v, delta=LEVEL_DB)
        self.assertAlmostEqual(al["lossDb"], info["loss"], delta=1e-6)
        self.assertAlmostEqual(al["worstDb"], info["worst"], delta=1e-6)
        self.assertAlmostEqual(al["lossNoAlignDb"], info["loss0"], delta=1e-6)
        R = res["_internal"]["R"]
        self.assertLess(float(np.max(abs(R - info["R"]))), 1e-9, "roll-off model")
        for flt in res["filters"]:
            y0 = firs[flt["role"]]
            rel = float(np.max(abs(flt["taps"].astype(float) - y0)) / np.max(abs(y0)))
            self.assertLessEqual(rel, TAP_REL, flt["role"])

    def test_EA(self):
        self.compare("EA")

    def test_EA0(self):
        self.compare("EA0")

    def test_EA_without_cal(self):
        """micCal = null path (D* behaviour) agrees with the original with its cal disabled."""
        self.compare("EA", with_cal=False)


class Checks(unittest.TestCase):
    """A9 cut-only after windowing; A10 FIR vs ideal (METHOD §9)."""

    def test_checks(self):
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)
        lim = {"EA": {"main": (0.02, 0.1), "sub": (0.09, 1.3)}}
        for variant in ("EA", "EA0"):
            res = c.einmessen_result(variant)
            ck = res["checks"]
            for flt in res["filters"]:
                role = flt["role"]
                kind = "sub" if role == "Sub" else "main"
                REPORT.append(f"{variant} {role:3}: max gain {ck['maxGainDb'][role]:+.3f} dB (float32 taps "
                              f"{ck['maxGainDbFloat32'][role]:+.3f}) | FIR vs ideal {ck['firErrorDb'][role]:.3f} dB / "
                              f"{ck['firErrorDeg'][role]:.2f}° | truncation {ck['truncationDb'][role]:.1f} dB")
                with self.subTest(variant=variant, role=role):
                    self.assertLessEqual(ck["maxGainDb"][role], 0.0)
                    self.assertLessEqual(ck["maxGainDbFloat32"][role], 0.0)
                    if variant in lim:
                        mdb, mdeg = lim[variant][kind]
                        self.assertLessEqual(ck["firErrorDb"][role], mdb)
                        self.assertLessEqual(ck["firErrorDeg"][role], mdeg)
            self.assertTrue(ck["cutOnlyPass"])
            self.assertEqual(res["warnings"], [])
            for role, cdb in res["_internal"]["C"].items():                 # cut-only before windowing (hard)
                self.assertLessEqual(float(np.max(cdb)), 0.0, f"{variant} {role}: correction > 0 dB")


if __name__ == "__main__":
    prog = unittest.main(exit=False)
    if REPORT:
        print("\n== reproduction report ==")
        print("\n".join(REPORT))
    sys.exit(not prog.result.wasSuccessful())
