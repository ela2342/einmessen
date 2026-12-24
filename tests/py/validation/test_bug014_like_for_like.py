"""BUG-014 / A21 like-for-like (AE ruling 2026-12-23).

(2) The spatial average of the same positions, computed independently with the design IR window (rew-api oracle fr() + smooth(),
    no cal), must equal einmessen_design curves.measured within 0.01 dB. That verifies the cause of BUG-014.
(3) Informational: the full-period average (no IR window, what Analyze shows) vs Design, expected ≤ 0.1 dB below 2 kHz.
Inputs: engine measurements written by tests/sim/bug014-artifacts.test.js (sim tier runs before py).
"""
import os, unittest
import numpy as np
import helpers
import test_rew_regression as R
from test_design_d3_qe import oracle

BUG = os.path.join(helpers.TESTS, "reports", "bug014")


def need(name):
    p = os.path.join(BUG, name)
    if not os.path.exists(p):
        raise unittest.SkipTest(f"artifact missing: {os.path.relpath(p, helpers.REPO)} (run `node tests/run.js sim` first)")
    return p


class LikeForLike(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.m = helpers.read_json(need("manifest.json"))
        cls.irs = {it["key"]: np.fromfile(need(it["file"]), dtype="<f4") for it in cls.m["items"]}
        mapping = {}
        for it in cls.m["items"]:
            mapping[it["key"]], mapping[it["key"] + "_t0"] = cls.irs[it["key"]], np.array(it["t0"])
        ed = R.ed()
        ms = ed.import_npz(mapping, session_id="qe-bug014")
        p = R.reference_preset("dj"); p["micCalId"] = None; p["allowUncalibrated"] = True
        cls.res = ed.design(ms, p, None)
        cls.fl = np.asarray(cls.res["grid"]["f"], dtype=float)
        D = oracle()
        cls.D = D
        no_cal = np.ones_like(D.CAL_INV)
        cls.win, cls.full = {}, {}
        for ch in ("L", "R", "Sub"):
            Pw, Pf = 0.0, 0.0
            for pos in ("MLP", "P2", "P3"):
                it = next(i for i in cls.m["items"] if i["key"] == f"{pos}_{ch}")
                x, t0 = cls.irs[it["key"]].astype(float), it["t0"]
                Xw = D.fr(x, t0) / D.CAL_INV * no_cal                       # oracle window −20…+500 ms, cal removed
                Xf = np.fft.rfft(x, D.N) * np.exp(-2j * np.pi * D.f * t0)   # full period, no window (Analyze-like)
                Pw, Pf = Pw + np.abs(Xw) ** 2 / 3, Pf + np.abs(Xf) ** 2 / 3
            cls.win[ch] = D.db(D.smooth(Pw))
            cls.full[ch] = D.db(D.smooth(Pf))

    def test_design_measured_equals_windowed_average(self):
        """A21 (2): like-for-like ≤ 0.01 dB over 20 Hz–20 kHz on the FL grid."""
        sel = (self.fl >= 20) & (self.fl <= 20000)
        for ch in ("L", "R", "Sub"):
            d = np.asarray(self.res["curves"]["measured"][ch], dtype=float)
            ref = np.interp(np.log2(self.fl), np.log2(self.D.FL), self.win[ch])
            err = float(np.max(np.abs(d[sel] - ref[sel])))
            print(f"\n  {ch}: Design measured vs independent windowed average: max |Δ| {err:.5f} dB")
            self.assertLessEqual(err, 0.01, f"{ch}: {err:.4f} dB")

    def test_full_period_vs_design_informational(self):
        """A21 (3): full period vs Design, a pure report with no bound (AE 2026-12-23). Reported next to the room's
        tail energy after +500 ms (the part the design window deliberately ignores); this simulated room has RT60 0.8 s."""
        for ch in ("L", "R", "Sub"):
            tails = []
            for it in (i for i in self.m["items"] if i["channel"] == ch):
                x = self.irs[it["key"]].astype(float); t = it["t0"] + np.arange(len(x)) / 48000
                tails.append(10 * np.log10(np.sum(x[t > 0.5] ** 2) / np.sum(x ** 2)))
            print(f"  {ch}: room RT60 0.8 s (simulated), energy after +500 ms re total: {np.mean(tails):.1f} dB (mean of 3 positions)")
            d = np.asarray(self.res["curves"]["measured"][ch], dtype=float)
            full = np.interp(np.log2(self.fl), np.log2(self.D.FL), self.full[ch])
            for lo, hi in ((20, 200), (200, 2000), (2000, 20000)):
                sel = (self.fl >= lo) & (self.fl <= hi)
                print(f"  {ch} {lo}-{hi} Hz: full period vs Design max |Δ| {float(np.max(np.abs(full[sel] - d[sel]))):.3f} dB")


if __name__ == "__main__":
    unittest.main()
