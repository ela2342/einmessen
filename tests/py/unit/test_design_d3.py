"""D3: head-position (bass cluster) weighting, makeup, pre-ringing, prediction/filter curves, cut-only trim.

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_d3.py -v

Reference figures come from rew-api METHOD.md / README (EA in use: Tops −19.5 dB wet with the chain measured at −27 dB
→ makeup +7.5 dB; sub pre-ringing "starting about 150 ms early"; 28–30 Hz over-corrected by −30…−50 ms).
"""
import os, sys, unittest
from unittest import mock

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402
import einmessen_design as ed  # noqa: E402
from einmessen_design import average, fir  # noqa: E402

dmod = sys.modules["einmessen_design.design"]


def need():
    c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)


class Alpha(unittest.TestCase):
    def test_raised_cosine_106_to_212(self):
        bass = c.neutral_preset("dj")["weighting"]["bass"]              # the preset's (not overlaid)
        self.assertEqual(bass["transitionOct"], 1)
        self.assertFalse(bass["enabled"])                               # off by default (EA reproducibility)
        f = np.array([50.0, 150 / 2 ** 0.5, 150.0, 150 * 2 ** 0.5, 400.0])
        np.testing.assert_allclose(average.bass_alpha(f, bass), [1, 1, 0.5, 0, 0], atol=1e-12)

    def test_power_blend_and_normalisation(self):
        P = [np.full(4, 1.0), np.full(4, 4.0)]
        a = average.Averager(["A", "B"], {"positions": {"A": 2, "B": 2},
                                          "bass": {"enabled": True, "belowHz": 150, "transitionOct": 1,
                                                   "positions": {"B": 5}}}, np.array([10.0, 150.0, 300.0, 1000.0]))
        np.testing.assert_allclose(a.mean(P), [4.0, 0.5 * 4 + 0.5 * 2.5, 2.5, 2.5])   # power, not dB


class D3OnEA(unittest.TestCase):
    def test_defaults_add_nothing_to_the_taps(self):
        """Everything new is metadata: default EA taps are still bit-identical to the WAV (see reproduce test)."""
        need()
        r = c.einmessen_result("EA")
        self.assertEqual(r["checks"]["cutOnlyTrimDb"], 0.0)
        self.assertNotIn("predictedAverageWeighted", r["curves"])

    def test_makeup_matches_the_gains_in_use(self):
        need()
        for v in ("EA", "EA0"):
            r = c.einmessen_result(v)
            self.assertEqual(r["makeupDb"], 7.5, v)                     # METHOD §10: Tops −27 → −19.5 dB wet
            self.assertAlmostEqual(r["diagnostics"]["makeupRawDb"], 7.64, delta=0.05)

    def test_pre_ringing(self):
        need()
        ea, ea0 = c.einmessen_result("EA")["preRinging"], c.einmessen_result("EA0")["preRinging"]
        for pr in list(ea.values()) + list(ea0.values()):
            self.assertEqual(set(pr), {"preEnergy5msDb", "preEnergy30msDb", "prePeakDb", "onsetMs"})
            self.assertLess(pr["onsetMs"], 0)
        self.assertLess(ea["Sub"]["onsetMs"], -120)                     # "starting about 150 ms early"
        self.assertGreater(ea["Sub"]["onsetMs"], -200)
        self.assertGreater(ea["Sub"]["preEnergy30msDb"], -20)           # phase correction: substantial pre-energy
        self.assertLess(ea0["Sub"]["preEnergy30msDb"], -100)            # live: none beyond the crossover's few ms
        for role in ("L", "R"):
            self.assertLess(ea[role]["preEnergy30msDb"], -80)
            self.assertGreater(ea[role]["onsetMs"], -5)                 # crossover pre-ringing only

    def test_pre_ringing_definition(self):
        sr, pre = 48000, 4800
        y = np.zeros(9600); y[pre] = 1.0; y[pre - 960] = 0.1           # echo 20 ms early at −20 dB
        pr = fir.pre_ringing(y, pre, sr)
        self.assertAlmostEqual(pr["preEnergy5msDb"], 10 * np.log10(0.01 / 1.01), places=9)
        self.assertLess(pr["preEnergy30msDb"], -250)
        self.assertAlmostEqual(pr["onsetMs"], -20.0, delta=0.2)         # the analytic envelope of a click spreads ±few samples
        self.assertAlmostEqual(pr["prePeakDb"], -20.0, delta=0.1)

    def test_prediction_and_group_delay(self):
        need()
        r = c.einmessen_result("EA")
        g = r["_internal"]["grid"]
        cv = r["curves"]
        self.assertEqual(set(cv["predicted"]), set(r["positions"]))
        self.assertEqual(set(cv["predicted"]["MLP"]), {"L+Sub", "R+Sub"})
        for b in (40, 50, 63, 100, 160, 1000, 4000):                     # METHOD §11: within ±1.7 dB, except nulls
            self.assertLess(abs(g.at(cv["predictedMinusTarget"], b)), 1.7, b)
        gd = cv["systemGroupDelayMedianMs"]
        self.assertLess(abs(g.at(gd, 32)), 10)                         # phase correction flattens 32 Hz
        self.assertLess(g.at(gd, 30), -25)                              # METHOD §8: 28–30 Hz over-corrected
        r0 = c.einmessen_result("EA0")
        self.assertGreater(g.at(r0["curves"]["systemGroupDelayMedianMs"], 32), 50)   # live: natural ~70–90 ms
        for k in ("filterMagDb", "filterPhaseDeg", "filterGroupDelayMs"):
            self.assertEqual(set(cv[k]), {"L", "R", "Sub"})
            self.assertEqual(cv[k]["L"].shape, g.fl.shape)
        self.assertLessEqual(float(np.max(cv["filterMagDb"]["Sub"])), 0.0)
        self.assertEqual(cv["measuredPerPosition"]["Sub"]["P3"].dtype, np.float32)

    def test_bass_weighting(self):
        need()
        p = c.params_for("EA")
        p["weighting"]["bass"].update(enabled=True, positions={"MLP": 1, "P5": 1, "P6": 1})
        r = ed.design(list(c.measurements("new")), p, c.cal(), internal=True)
        base = c.einmessen_result("EA")
        fl = r["_internal"]["grid"].fl
        hi = fl > 260                                                   # beyond α and the smoothing reach
        for role in ("L", "R", "Sub"):                                  # (cumsum smoothing → equal to rounding only)
            np.testing.assert_allclose(r["_internal"]["M"][role][hi], base["_internal"]["M"][role][hi], atol=1e-9)
        self.assertGreater(float(np.max(abs(r["_internal"]["M"]["Sub"][fl < 100] - base["_internal"]["M"]["Sub"][fl < 100]))), 1.0)
        self.assertIn("predictedAverageWeighted", r["curves"])
        self.assertEqual(r["alignment"]["scan"]["lossDb"].shape, base["alignment"]["scan"]["lossDb"].shape)
        self.assertTrue(r["checks"]["cutOnlyPass"])
        # cluster = every position with equal weight → same M as the broad average (power blend of equal terms)
        p2 = c.params_for("EA")
        p2["weighting"]["bass"].update(enabled=True, positions={q: 1 for q in r["positions"]})
        r2 = ed.design(list(c.measurements("new")), p2, c.cal(), internal=True)
        for role in ("L", "R", "Sub"):
            np.testing.assert_allclose(r2["_internal"]["M"][role], base["_internal"]["M"][role], atol=1e-12, rtol=0)

    def _boosted(self, boost_db, variant="EA0"):
        real = fir.to_fir
        g = 10 ** (boost_db / 20)

        def boosted(H, grid, fp):
            y, hw, lost = real(H, grid, fp)
            return y * g, hw * g, lost
        with mock.patch.object(dmod.fir, "to_fir", boosted):
            return ed.design(list(c.measurements("new")), c.params_for(variant), c.cal(), internal=True)

    def test_cut_only_trim(self):
        """F-41: if any channel exceeds 0 dB (float32 taps, ≥ 8× padded DFT, 0–24 kHz), all channels are trimmed by
        −(max + 0.01 dB); relations between channels unchanged."""
        need()
        base = c.einmessen_result("EA0")
        r = self._boosted(0.5)
        worst = max(base["checks"]["maxGainDbFloat32"].values()) + 0.5      # Sub ≈ −0.156 + 0.5 dB
        self.assertAlmostEqual(r["checks"]["cutOnlyTrimDb"], -(worst + 0.01), places=5)
        self.assertTrue(r["checks"]["cutOnlyPass"])
        self.assertLessEqual(max(r["checks"]["maxGainDbFloat32"].values()), 0.0)
        self.assertAlmostEqual(max(r["checks"]["maxGainDbFloat32"].values()), -0.01, places=5)
        bt = base["_internal"]["taps"]
        for role, y in r["_internal"]["taps"].items():                      # Δ relation ≤ 1e-12 dB (spec §9)
            ratio_db = 20 * np.log10(np.dot(y, bt[role]) / np.dot(bt[role], bt[role]))
            self.assertAlmostEqual(ratio_db, 0.5 + r["checks"]["cutOnlyTrimDb"], delta=1e-12)
        self.assertFalse(any(w.startswith("cut-only-trim") for w in r["warnings"]))   # F-42: ≥ −0.5 dB is silent
        self.assertFalse(any("trim-large" in w for w in r["warnings"]))

    def test_cut_only_trim_thresholds(self):
        """F-42: trim < −0.5 dB → warning cut-only-trim-large; < −3 dB → warning cut-only-trim-excessive, export still
        allowed (AE audit #36: cutOnlyPass is the gain check only; the trimmed filters are cut-only)."""
        need()
        r = self._boosted(1.5)
        self.assertTrue(r["checks"]["cutOnlyPass"])
        self.assertTrue(any(w.startswith("cut-only-trim-large") for w in r["warnings"]))
        r = self._boosted(4.0)
        self.assertLess(r["checks"]["cutOnlyTrimDb"], -3.0)
        self.assertTrue(r["checks"]["cutOnlyPass"])
        self.assertTrue(all(v <= 0.0 for v in r["checks"]["maxGainDb"].values()))
        self.assertTrue(any(w.startswith("cut-only-trim-excessive: -") for w in r["warnings"]))
        self.assertFalse(any(w.startswith("cut-only-violated") for w in r["warnings"]))

    def test_gain_check_is_padded_full_band(self):
        need()
        r = c.einmessen_result("EA")
        for role, flt in zip(r["checks"]["maxGainDb"], r["filters"]):
            g, _ = fir.max_gain_padded(flt["taps"], 48000, (0, 24000))
            self.assertEqual(g, r["checks"]["maxGainDbFloat32"][flt["role"]])
        self.assertEqual(len(r["diagnostics"]["tapsFloat64Sha256"]["Sub"]), 64)

    def test_bass_cluster_needs_three_incl_mlp(self):
        need()
        for cl in ({"MLP": 1, "P5": 1}, {"P2": 1, "P5": 1, "P6": 1}):
            p = c.params_for("EA")
            p["weighting"]["bass"].update(enabled=True, positions=cl)
            r = ed.design(list(c.measurements("new")), p, c.cal())         # AE audit #33: unweighted + warning
            self.assertTrue(any(w.startswith("bass-weighting-skipped: The bass weighting needs at least 3 positions")
                                for w in r["warnings"]), cl)
            q = c.params_for("EA"); q["weighting"]["bass"]["enabled"] = False
            ref = ed.design(list(c.measurements("new")), q, c.cal())        # = the design without bass weighting
            for a, b in zip(r["filters"], ref["filters"]):
                np.testing.assert_array_equal(a["taps"], b["taps"])


class Truncation(unittest.TestCase):
    def test_short_pre_warns_fir_truncation(self):
        """F-45 (v1.8: > 0.3 dB or > 2°): EA with preS 0.3 s → fir-truncation-large (sub ≈ 0.41 dB), no trim; EA/EA0 don't warn."""
        need()
        p = c.params_for("EA"); p["fir"]["preS"] = 0.3
        r = ed.design(list(c.measurements("new")), p, c.cal())
        self.assertEqual(r["checks"]["cutOnlyTrimDb"], 0.0)
        self.assertGreater(r["checks"]["firErrorDb"]["Sub"], 0.3)
        self.assertTrue(any(w.startswith("fir-truncation-large") for w in r["warnings"]))
        for v in ("EA", "EA0"):                       # v1.8: EA0 (mains 0.195 dB) must not warn in normal use
            self.assertFalse(any(w.startswith("fir-truncation-large") for w in c.einmessen_result(v)["warnings"]), v)


class Synthetic(unittest.TestCase):
    """design-spec §9 test ideas on synthetic inputs."""

    def setUp(self):
        from einmessen_design.grid import make_grid
        self.grid = make_grid(c.neutral_preset("dj"), 48000)
        rng = np.random.default_rng(3)
        n = len(self.grid.f)
        self.X = {(p, m): rng.normal(size=n) + 1j * rng.normal(size=n) for p in ("A", "B") for m in ("L", "R")}
        self.widths = dmod.width_oct(self.grid.fl, c.neutral_preset("dj")["smoothing"])

    def test_makeup_unity_and_minus_6(self):
        from einmessen_design import predict
        n = len(self.grid.f)
        for h_db, want in ((0.0, 0.0), (-6.0, 6.0)):
            Hw = {m: np.full(n, 10 ** (h_db / 20), dtype=complex) for m in ("L", "R")}
            mk, raw = predict.makeup_db(self.X, Hw, ["A", "B"], ["L", "R"], self.grid, self.widths, (500, 2000), 0.5)
            self.assertEqual(mk, want)
            self.assertAlmostEqual(raw, -h_db, places=9)

    def test_pre_ringing_pure_delay(self):
        y = np.zeros(4800); y[2400] = 1.0
        pr = fir.pre_ringing(y, 2400, 48000)
        self.assertLess(pr["preEnergy5msDb"], -200)
        self.assertLess(pr["preEnergy30msDb"], -200)
        # F-60 (design-spec v1.3): the Hilbert tail 2/(πk) of a click stays ≥ −40 dB up to k = 63 → −1.31 ms
        self.assertAlmostEqual(pr["onsetMs"], -63 / 48, places=9)


if __name__ == "__main__":
    unittest.main()
