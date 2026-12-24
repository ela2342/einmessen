"""design-spec F-89b: correction under low SNR (engine takes with σ² only; REW imports and A8 unaffected).

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_lowsnr.py -v
"""
import copy, os, sys, unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402
import einmessen_design as ed  # noqa: E402
from einmessen_design import lowsnr, spectra  # noqa: E402
from einmessen_design.grid import make_grid  # noqa: E402


def with_noise(ms, band, factor, roles=("L", "R")):
    """Engine-like takes: σ² = factor·|H̄|² inside `band` (per bin), 1e-8·|H̄|² outside; B = 10 blocks."""
    out = copy.deepcopy(list(ms))
    for m in out:
        for ch in m["channels"]:
            ir = np.asarray(ch["ir"], float)
            f = np.fft.rfftfreq(len(ir), 1 / 48000)
            H2 = np.abs(np.fft.rfft(ir)) ** 2
            inb = (f >= band[0]) & (f <= band[1]) if ch["role"] in roles else np.zeros(len(f), bool)
            ch["sigma2Raw"] = (np.where(inb, factor, 1e-8) * H2).astype(np.float32)
            ch["blocks"] = 10
    return out


class Units(unittest.TestCase):
    def test_bias_free_power_exact_on_a_click(self):
        """|X| = 1 (a click inside the window), N̄ = c per bin, window share s → Ŝ = 1 − c·s exactly."""
        g = make_grid(c.owner_preset("dj") if hasattr(c, "owner_preset") else ed.preset("dj"), 48000)
        L, t0 = 65536, -0.01
        ir = np.zeros(L); ir[480] = 1.0                                      # t = 0
        cval = 0.2
        ch = {"ir": ir.astype(np.float32), "sigma2Raw": np.full(L // 2 + 1, cval * 10, np.float32), "blocks": 10}
        win = ed.preset("dj")["irWindow"]
        X = spectra.spectrum(ir, t0, g, win, None)
        s = float(np.sum(spectra.ir_window(t0 + np.arange(L) / 48000, win) ** 2) / L)
        S = lowsnr.bias_free_power(X, ch, t0, g, win, None)
        np.testing.assert_allclose(S, 1 - cval * s, rtol=1e-9)
        ch["sigma2Raw"] = np.full(L // 2 + 1, 1e6, np.float32)                # noise ≫ signal → floor 1e-6
        np.testing.assert_allclose(lowsnr.bias_free_power(X, ch, t0, g, win, None), 1e-6, rtol=1e-9)

    def test_hold_gain(self):
        fl = make_grid(ed.preset("dj"), 48000).fl
        snr = np.where((fl > 200) & (fl < 400), 5.0, 30.0)
        gain = lowsnr.hold_gain(snr, fl)
        self.assertTrue(np.all(gain[(fl > 200) & (fl < 400)] == 0))           # held exactly
        self.assertTrue(np.all(gain[(fl < 150) | (fl > 600)] == 1))           # untouched beyond the 1/3-oct ramp
        ramp = (fl > 400) & (fl < 400 * 2 ** (1 / 3))
        self.assertTrue(np.all((gain[ramp] > 0) & (gain[ramp] <= 1)))
        np.testing.assert_array_equal(lowsnr.hold_gain(np.full(len(fl), 30.0), fl), 1.0)


class OnTakes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)
        cls.ms = list(c.measurements("new"))

    def test_rew_unaffected(self):
        r = c.einmessen_result("EA0")
        self.assertFalse(any(w.startswith("correction-") for w in r["warnings"]))

    def test_good_snr_no_hold_no_warning(self):
        ms = with_noise(self.ms, (200, 400), 1e-8)                          # SNR everywhere huge
        r = ed.design(ms, c.params_for("EA0"), c.cal(), internal=True)
        self.assertFalse(any(w.startswith("correction-") for w in r["warnings"]))
        base = c.einmessen_result("EA0")
        for d in ("L", "R"):                                                 # bias-free with ~0 noise ≈ identical
            np.testing.assert_allclose(r["_internal"]["C"][d], base["_internal"]["C"][d], atol=1e-6)

    def test_tonight_like_low_margin(self):
        """Mains noisy in 200–400 Hz (like tonight's low-margin take): held there, warning names the band."""
        ms = with_noise(self.ms, (200, 400), 30.0)                          # per-bin SNR ≈ −15 dB there
        r = ed.design(ms, c.params_for("EA0"), c.cal(), internal=True)
        held = [w for w in r["warnings"] if w.startswith("correction-held-low-snr")]
        self.assertEqual(len(held), 2)                                       # L and R
        fl = r["_internal"]["grid"].fl
        inside = (fl > 230) & (fl < 360)
        for d in ("L", "R"):
            self.assertTrue(np.all(r["_internal"]["C"][d][inside] == 0), d)  # no cut where it can't hear
            self.assertLessEqual(float(np.max(r["_internal"]["C"][d])), 0.0)
        self.assertTrue(r["checks"]["cutOnlyPass"])
        self.assertLess(abs(r["level"]["targetLevelDb"] - c.einmessen_result("EA0")["level"]["targetLevelDb"]), 1.0)

    def test_warning_threshold(self):
        """'correction-low-snr' only if < 20 dB over > 25 % of the correction band (150 Hz–12 kHz = 6.3 oct)."""
        r = ed.design(with_noise(self.ms, (150, 400), 30.0), c.params_for("EA0"), c.cal())      # 1.4 oct = 22 %
        self.assertFalse(any(w.startswith("correction-low-snr") for w in r["warnings"]))
        r = ed.design(with_noise(self.ms, (150, 800), 30.0), c.params_for("EA0"), c.cal())      # 2.4 oct = 38 %
        w = [x for x in r["warnings"] if x.startswith("correction-low-snr")]
        self.assertEqual(len(w), 2)
        self.assertRegex(w[0], r"noisy in 15\d–")
        self.assertIn("Measure with more blocks", w[0])
        self.assertNotRegex(w[0], r"-\d+ dB above")                         # never a negative "dB above" in the text


if __name__ == "__main__":
    unittest.main()
