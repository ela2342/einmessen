"""design-spec v1.2 F-32/F-34/F-44: preset `live` (everything minimum phase, 2 ms pre, ≤ 10 ms per filter).

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_live.py -v     (prints the F-44 numbers)

Same inputs as A8 (rew-api EA data, UMIK cal, roll-off override from the old seat — unused here since AP is off).
"""
import functools, os, sys, unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402
import einmessen_design as ed  # noqa: E402
from einmessen_design import correction, crossover  # noqa: E402
from einmessen_design.grid import make_grid  # noqa: E402

REPORT = []


@functools.lru_cache(maxsize=None)
def live():
    p = c.with_cal_params(c.reference_preset("live"))
    return ed.design(list(c.measurements("new")), p, c.cal(), internal=True)


def need():
    c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)


class Crossover(unittest.TestCase):
    def test_minphase_lr4_sums_to_allpass(self):
        """F-44.1 / F-32: |HP_min + LP_min| = 1 ± 0.01 dB over 10 Hz–20 kHz; both minimum phase (≤ −100 dB before t=0)."""
        p = c.neutral_preset("live")                                      # synthetic: neutral 120 Hz (BUG-079)
        g = make_grid(p, 48000)
        hp, lp = crossover.lr_zero_phase(g.f, float(p["crossover"]["fcHz"]), 4)
        HP, LP = correction.minphase(hp, g.n), correction.minphase(lp, g.n)
        sel = (g.f >= 10) & (g.f <= 20000)
        dev = float(np.max(abs(20 * np.log10(abs(HP + LP)[sel]))))
        REPORT.append(f"F-44.1 |HP+LP| deviation 10 Hz–20 kHz: {dev:.4f} dB")
        self.assertLessEqual(dev, 0.01)
        for X in (HP, LP):
            h = np.fft.irfft(X, g.n)
            pre = np.sum(h[g.n // 2:] ** 2) / np.sum(h ** 2)              # second half = negative time
            self.assertLess(10 * np.log10(pre + 1e-300), -100)


class Live(unittest.TestCase):
    def test_causality_latency_cut_only(self):
        """F-44.2/3/5: energy before −0.5 ms ≤ −80 dB, every filter ≤ 10 ms = preS + its alignment share, trim 0."""
        need()
        r = live()
        sr = 48000
        al = r["alignment"]
        k = al["subDelaySamples"]
        REPORT.append(f"live alignment: sub {'inverted' if al['polarity'] < 0 else 'normal'} {k} samples "
                      f"({al['subDelayMs']:.3f} ms), loss {al['lossDb']:.3f} dB (worst {al['worstDb']:.3f}), "
                      f"latency {r['latencyMs']} max {r['latencyMaxMs']:.3f} ms")
        for flt in r["filters"]:
            role, y, pre = flt["role"], flt["taps"].astype(float), flt["preDelaySamples"]
            t = (np.arange(len(y)) - pre) / sr
            e_pre = 10 * np.log10(max(np.sum(y[t < -0.5e-3] ** 2) / np.sum(y ** 2), 1e-300))
            pe5 = r["preRinging"][role]["preEnergy5msDb"]                    # None: no taps earlier than −5 ms (pre 2 ms)
            REPORT.append(f"live {role:3}: energy t < −0.5 ms {e_pre:.1f} dB, preEnergy5ms "
                          f"{'none (pre < 5 ms)' if pe5 is None else f'{pe5:.1f} dB'}, latency {r['latencyMs'][role]:.3f} ms, "
                          f"extra {flt['extraDelaySamples']} samples, max gain {r['checks']['maxGainDbFloat32'][role]:+.3f} dB")
            self.assertLessEqual(e_pre, -80, role)
            self.assertTrue(pe5 is None or pe5 <= -80, role)
            self.assertLessEqual(r["latencyMs"][role], 10.0, role)
            want = (pre + max(0, flt["extraDelaySamples"])) / sr * 1e3
            self.assertAlmostEqual(r["latencyMs"][role], want, places=12)
        self.assertEqual(pre, 96)
        if k < 0:                                                           # F-34: mains carry |k|, sub none
            for flt in r["filters"]:
                self.assertEqual(flt["extraDelaySamples"], 0 if flt["role"] == "Sub" else -k)
        self.assertLessEqual(-8 * 48, k); self.assertLessEqual(k, 8 * 48)
        self.assertEqual(r["checks"]["cutOnlyTrimDb"], 0.0)
        self.assertTrue(r["checks"]["cutOnlyPass"])

    def test_fir_error(self):
        """F-44.4 (design-spec v1.4, binding): FIR vs ideal ≤ 0.05 dB / ≤ 0.5° per filter."""
        need()
        ck = live()["checks"]
        REPORT.append("live FIR vs ideal (28 Hz–20 kHz, |H| > −40 dB): " + ", ".join(
            f"{r} {ck['firErrorDb'][r]:.3f} dB / {ck['firErrorDeg'][r]:.2f}°" for r in ck["firErrorDb"])
            + "; truncation " + ", ".join(f"{r} {v:.1f} dB" for r, v in ck["truncationDb"].items()))
        for r in ck["firErrorDb"]:
            self.assertLessEqual(ck["firErrorDb"][r], 0.05, r)
            self.assertLessEqual(ck["firErrorDeg"][r], 0.5, r)

    def test_summation_vs_dj_lowlatency(self):
        """F-44.6: score ≥ dj-lowlatency − 0.5 dB, worst ≥ worst − 1 dB, predictedAverage within ±1 dB, 35 Hz–12.5 kHz."""
        need()
        r, b = live(), c.einmessen_result("EA0")
        self.assertGreaterEqual(r["alignment"]["lossDb"], b["alignment"]["lossDb"] - 0.5)
        self.assertGreaterEqual(r["alignment"]["worstDb"], b["alignment"]["worstDb"] - 1.0)
        fl = r["_internal"]["grid"].fl
        sel = (fl >= 35) & (fl <= 12500)
        d = r["curves"]["predictedAverage"][sel].astype(float) - b["curves"]["predictedAverage"][sel]
        i = int(np.argmax(abs(d)))
        REPORT.append(f"F-44.6 score live {r['alignment']['lossDb']:.3f} vs dj-lowlatency {b['alignment']['lossDb']:.3f} dB; "
                      f"worst {r['alignment']['worstDb']:.3f} vs {b['alignment']['worstDb']:.3f}; predictedAverage "
                      f"max |Δ| {abs(d[i]):.3f} dB at {fl[sel][i]:.1f} Hz")
        self.assertLessEqual(float(np.max(abs(d))), 1.0)

    def test_group_delay_report(self):
        """F-44.7 (informational): system group delay vs dj-lowlatency."""
        need()
        r, b = live(), c.einmessen_result("EA0")
        g = r["_internal"]["grid"]
        bands = [32, 40, 50, 100, 150, 200, 300]
        REPORT.append("F-44.7 system GD ms live / dj-lowlatency: " + " ".join(
            f"{x}:{g.at(r['curves']['systemGroupDelayMedianMs'], x):.1f}/{g.at(b['curves']['systemGroupDelayMedianMs'], x):.1f}"
            for x in bands))

    def test_alignment_range_limit_warning(self):
        """F-34: optimum at a range limit → alignment-at-range-limit."""
        need()
        p = c.with_cal_params(c.reference_preset("live"))
        k = live()["alignment"]["subDelaySamples"]
        # shrink the range so the true optimum lies outside it
        lim = max(1, abs(k) // 2) / 48
        p["alignment"]["delayRangeMs"] = [-lim, lim]
        r = ed.design(list(c.measurements("new")), p, c.cal())
        if k != 0:
            self.assertTrue(any(w.startswith("alignment-at-range-limit") for w in r["warnings"]), r["warnings"])
        self.assertFalse(any(w.startswith("alignment-at-range-limit") for w in live()["warnings"]))

    def test_dj_presets_unchanged(self):
        """F-00: dj / dj-lowlatency latency = preS (+ sub delay inside the sub filter, which pre covers)."""
        need()
        for v in ("EA", "EA0"):
            r = c.einmessen_result(v)
            k = r["alignment"]["subDelaySamples"]
            pre = r["filters"][0]["preDelaySamples"]
            # extraDelaySamples ≥ 0 (contract): a negative sub delay is an advance inside pre, not carried as extra
            self.assertEqual([f["extraDelaySamples"] for f in r["filters"]], [0, 0, max(0, k)])
            self.assertAlmostEqual(r["latencyMs"]["L"], pre / 48)
            self.assertAlmostEqual(r["latencyMaxMs"], (pre + max(0, k)) / 48)


if __name__ == "__main__":
    prog = unittest.main(exit=False)
    print("\n== live (F-44) report ==\n" + "\n".join(REPORT))
    sys.exit(not prog.result.wasSuccessful())
