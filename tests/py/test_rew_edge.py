"""BUG-106 / E-61d: tests/live/slm_compare/rew_edge.py recovers a known lower band edge. A synthetic session with strong
infrasound; the "REW" window Leq is the full-cal level behind a known Butterworth high-pass (1st order at 2 Hz, and 2nd order
at 5 Hz) + a fixed offset; the fit must return that order and fc (±10 %), a near-zero residual, and the right no-HP
excess. Self-contained (the committed mic fixture, synthetic audio).

    nix develop ~/hacks/rew-api --command python3 -I tests/py/test_rew_edge.py -v
"""
import os, sys, unittest

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(REPO, "tests", "live", "slm_compare"))
import rew_edge as E  # noqa: E402
import reference as R  # noqa: E402

FS = 48000
CAL = R.parse_cal(open(os.path.join(REPO, "tests", "fixtures", "mic", "7161942.txt"), encoding="latin-1").read())


def room(seconds=120, seed=4):
    """pink 20 Hz–20 kHz + strong infrasound 1–10 Hz, with a slow level drift (so windows differ)."""
    n = seconds * FS
    rng = np.random.default_rng(seed)
    f = np.fft.rfftfreq(n, 1 / FS)
    X = np.fft.rfft(rng.standard_normal(n))
    shape = np.zeros_like(f)
    m = (f >= 20) & (f <= 20000); shape[m] = 1 / np.sqrt(f[m])
    m = (f >= 1) & (f < 10); shape[m] = 4 / np.sqrt(f[m])
    x = np.fft.irfft(X * shape, n)
    t = np.arange(n) / FS
    x *= (1 + 0.5 * np.sin(2 * np.pi * t / 40))                          # slow drift
    return 0.02 * x / np.sqrt(np.mean(x ** 2))


class RecoversKnownEdge(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.f, cls.spans, cls.P = E.window_spectra(room(), FS, CAL, 0)

    def check(self, order, fc, off=120.0):
        rew = E.candidate_leq(self.f, self.P, off, fc, order) + 0.0
        r = E.fit_windows(self.f, self.P, off, rew)
        self.assertEqual(r["order"], order)
        self.assertAlmostEqual(r["fcHz"], fc, delta=0.1 * fc)
        self.assertLess(r["medianAbsDb"], 0.05)
        self.assertAlmostEqual(r["perWindowFcHz"]["median"], fc, delta=0.1 * fc)
        self.assertGreater(r["noHighPassMinusRewDb"], 0.1)                 # infrasound below fc is excluded by "REW"
        return r

    def test_first_order_2Hz(self):
        self.check(1, 2.0)

    def test_second_order_5Hz(self):
        self.check(2, 5.0)

    def test_no_rew_data(self):
        self.assertEqual(E.fit_windows(self.f, self.P, 0.0, np.full(len(self.spans), np.nan))["windows"], 0)


if __name__ == "__main__":
    unittest.main()
