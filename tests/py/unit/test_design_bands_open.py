"""F-81c (design-spec v1.38): open band edges. Core = the 1-oct maximum inside the preliminary band; two passes (pass 1
threshold M1(core) − 6, pass 2 the median of M3 between pass 1's edges − 6); the first point below that stays below for
½ octave, interpolated; never found → the preliminary edge. Open high edge → correction min(12 k, f6_hi), level
min(10 k, f6_hi/1.08). Crossover / HP edges unchanged.

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_bands_open.py -v
"""
import os, sys, unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402,F401  (puts the design package on sys.path)
import einmessen_design as ed  # noqa: E402
from einmessen_design import bands  # noqa: E402
from einmessen_design.grid import make_grid  # noqa: E402

FL = make_grid(ed.preset("dj"), 48000).fl


def sub_like(lo=30.0, hi=120.0, slope=24.0):
    """0 dB between lo and hi, `slope` dB/oct outside (a sub output measured without its crossover)."""
    M = np.zeros_like(FL)
    M = np.where(FL < lo, -slope * np.log2(lo / FL), M)
    return np.where(FL > hi, -slope * np.log2(FL / hi), M)


class OpenEdges(unittest.TestCase):
    def test_sub_like_both_edges_open(self):
        """The case v1.37 got wrong: the prelim median (20 Hz–12 kHz) sits in the sub's stop band."""
        M = sub_like()
        sel = (FL >= 20) & (FL <= 12000)
        self.assertLess(np.median(M[sel]), -40)                              # the old reference level: useless
        lvl, lo, hi = bands.f6_points(M, FL, 20, 12000, open_low=True, open_high=True)
        self.assertAlmostEqual(lvl, 0.0, delta=0.5)                          # pass 2: the in-band median
        self.assertAlmostEqual(lo, 30 * 2 ** (-6 / 24), delta=1.0)           # ≈ 25.2 Hz
        self.assertAlmostEqual(hi, 120 * 2 ** (6 / 24), delta=3.0)           # ≈ 142.7 Hz
        der = bands.derive(None, None, M, FL)
        self.assertAlmostEqual(der["correction"][1], hi, delta=1e-9)
        self.assertAlmostEqual(der["level"][1], hi / 1.08, delta=1e-9)
        self.assertEqual(der["inBandDb"], lvl)

    def test_full_range_keeps_the_caps(self):
        flat = np.zeros_like(FL)
        lvl, lo, hi = bands.f6_points(flat, FL, 20, 12000, open_low=True, open_high=True)
        self.assertEqual((lo, hi), (20.0, 12000.0))                          # never crossed → the preliminary edges
        der = bands.derive(None, None, flat, FL)
        self.assertEqual((der["correction"], der["level"][1]), ((20.0, 12000.0), 10000.0))

    def test_passband_null_and_hf_dip_are_skipped(self):
        """½-oct persistence upward: a narrow 15 dB dip at 3 kHz doesn't end the band; the real roll-off does."""
        M = np.where(FL > 8000, -24 * np.log2(FL / 8000), 0.0)
        M = M - 15 * np.exp(-((np.log2(FL / 3000)) / 0.05) ** 2)
        _, _, hi = bands.f6_points(M, FL, 20, 12000, open_low=True, open_high=True)
        self.assertAlmostEqual(hi, 8000 * 2 ** (6 / 24), delta=150)

    def test_room_gain_bump_does_not_set_the_level(self):
        """Why pass 2: a +8 dB bump at 60 Hz is the 1-oct maximum (the core), but the level is the in-band median, so a
        flat top's band isn't narrowed to 'bump − 6 dB'."""
        M = np.where(FL < 50, -24 * np.log2(50 / FL), 0.0) + 8 * np.exp(-((np.log2(FL / 60)) / 0.4) ** 2)
        lvl, lo, hi = bands.f6_points(M, FL, 20, 12000, open_low=True, open_high=True)
        self.assertLess(lvl, 2.0)
        self.assertEqual(hi, 12000.0)

    def test_closed_edges_unchanged(self):
        """No open edge: the v1.11 rule exactly (prelim median, search from the prelim edges)."""
        M = sub_like(30, 250)
        a, b = 1.36 * 22, 1.25 * 200
        sel = (FL >= a) & (FL <= b)
        lvl, lo, hi = bands.f6_points(M, FL, a, b)
        self.assertEqual(lvl, float(np.median(M[sel])))
        i0 = int(np.flatnonzero(sel)[0])
        self.assertEqual(lo, next((float(FL[i]) for i in range(i0, -1, -1) if M[i] < lvl - 6), float(FL[0])))

    def test_m1_on_grid_is_a_power_mean(self):
        M = np.zeros_like(FL)
        self.assertTrue(np.allclose(bands._m1_on_grid(M, FL), 0.0))
        M[len(FL) // 2] = 10 * np.log10(1 + 99)                              # one point at +20 dB
        m1 = bands._m1_on_grid(M, FL)
        self.assertGreater(m1[len(FL) // 2], 0.0)
        self.assertLess(m1[len(FL) // 2], 20.0)


class RewBlackBox(unittest.TestCase):
    """The AE's check on real data (REW, no speaker setup): the sub output lands within a few dB of the tops."""

    def test_levels_and_makeup(self):
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)
        for seat in ("new", "old"):
            r = ed.design(list(c.measurements(seat)), c.with_cal_params(ed.preset("dj")), c.cal())
            lv = r["level"]["perChannelDb"]
            self.assertLess(max(lv.values()) - min(lv.values()), 6.0, (seat, lv))     # no outlier
            self.assertLessEqual(r["makeupDb"], 12.0, seat)
            self.assertLess(r["bands"]["drv-3"]["f6Hz"][1], 2000, seat)       # the sub's own upper −6 dB point


if __name__ == "__main__":
    unittest.main()
