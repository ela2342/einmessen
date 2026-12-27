"""D-035 / design-spec F-90…F-93: design at 44.1 / 48 / 96 kHz.

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_rates.py -v      (prints the per-rate numbers)

F-92 per-rate check: the SAME simulated room (an analytic, continuous-time transfer function per position and channel,
sampled at each rate — not resampled IRs) designed at 44.1 and 96 kHz vs 48 kHz:
  1/6-oct filter magnitude ≤ 0.1 dB over 28 Hz–19 kHz; sub delay equal within ±1 sample of the coarser rate (in ms);
  polarity identical; L0 ±0.05 dB; FIR error per F-43/F-45 (dj, dj-lowlatency) and F-44.4 (live) at every rate;
  cut-only over 0…fs/2 (F-41/F-91).
"""
import functools, os, sys, unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402,F401  (puts the package on sys.path)
import einmessen_design as ed  # noqa: E402
from einmessen_design.grid import fft_size, make_grid  # noqa: E402
from einmessen_design.smoothing import db_pow, smooth  # noqa: E402

RATES = (44100, 48000, 96000)
# synthetic room, so neutral parameters (c.neutral_preset: 120 Hz crossover, 30 Hz sub HP), never the owner's (BUG-079)
REPORT = []

# --- analytic sim room (continuous-time H(f), identical at every rate) ---------------------------------------------
POS = {  # positionId: (main delay ms, R extra delay ms, sub extra delay ms, mode gain scale)
    "MLP": (3.00, 0.15, 1.10, 1.00), "P2": (3.20, 0.05, 0.95, 0.80), "P3": (3.45, 0.25, 1.30, 1.20),
    "P4": (3.10, 0.10, 1.05, 0.90)}


def _bp(f, f0, q, g):
    """Additive resonance g·(jf/(Q f0)) / (1 − (f/f0)² + jf/(Q f0)): a peak of 1+g at f0 when added to 1."""
    s = 1j * f / (q * f0)
    return g * s / (1 - (f / f0) ** 2 + s)


def _hp2(f, fc, q):
    s = 1j * f / fc
    return s ** 2 / (1 + s / q + s ** 2)


def _lp2(f, fc, q):
    s = 1j * f / fc
    return 1 / (1 + s / q + s ** 2)


def h_main(f, pos, right):
    d, dr, _, gs = POS[pos]
    tau = (d + (dr if right else 0.0)) * 1e-3
    room = 1 + _bp(f, 310, 4, 1.2 * gs) + _bp(f, 1250, 6, 0.8 * gs) + _bp(f, 4200, 3, 0.5) + _bp(f, 9000, 2, -0.3)
    return 0.5 * _hp2(f, 70, 0.7) ** 2 * _lp2(f, 19000, 0.7) * room * np.exp(-2j * np.pi * f * tau)


def h_sub(f, pos):
    d, _, ds, gs = POS[pos]
    room = 1 + _bp(f, 45, 8, 2.0 * gs) + _bp(f, 63, 7, 1.2 * gs) + _bp(f, 85, 6, -0.5)
    return 0.6 * _lp2(f, 140, 0.7) ** 2 * _hp2(f, 26, 0.7) ** 4 * room * np.exp(-2j * np.pi * f * (d + ds) * 1e-3)


@functools.lru_cache(maxsize=None)
def room(fs):
    """Measurements at fs: IR = irfft of H on the length-L grid, t0S = −0.5 s (so t = 0 is the timing reference)."""
    L = int(round(1.5 * fs)) // 2 * 2
    f = np.fft.rfftfreq(L, 1 / fs)
    t0 = -0.5
    pre = np.exp(-2j * np.pi * f * (-t0))                         # place t = 0 at sample 0.5·fs
    out = []
    for p in POS:
        chans = []
        for role, out_i, kind, H in (("L", 0, "main", h_main(f, p, False)), ("R", 1, "main", h_main(f, p, True)),
                                     ("Sub", 2, "sub", h_sub(f, p))):
            ir = np.fft.irfft(H * pre, L).astype(np.float32)
            chans.append({"out": out_i, "role": role, "kind": kind, "ir": ir, "t0S": t0, "sigma2Raw": None,
                          "ambientNoiseRaw": None, "blocks": 0, "quality": None})
        out.append({"schemaVersion": 1, "id": f"sim{fs}:{p}", "sessionId": f"sim{fs}", "positionId": p,
                    "source": "sim", "status": "ok", "sampleRate": fs, "micCalId": None, "timeRefS": 0.0,
                    "channels": chans})
    return out


@functools.lru_cache(maxsize=None)
def result(preset, fs):
    p = c.neutral_preset(preset)
    p["allowUncalibrated"] = True
    p["phaseCorrection"]["modelSource"] = "self"
    return ed.design(room(fs), p, None, internal=True)


def mag16(res):
    """1/6-oct power-smoothed filter magnitude on the 48 kHz FL, from the exact DTFT of the float32 taps sampled at
    ≈ 0.011 Hz (zero-padded FFT 2^22 / 2^23 at 96 kHz), so the box edges don't quantise differently per rate (the
    plain rfft grid, 0.168 vs 0.183 Hz, alone gives ≈ 0.11 dB on the steep 30 Hz slopes)."""
    fl = make_grid(c.neutral_preset("dj"), 48000).fl
    out = {}
    for flt in res["filters"]:
        sr = flt["sampleRate"]
        n = 1 << 22 if sr < 96000 else 1 << 23
        f = np.fft.rfftfreq(n, 1 / sr)
        out[flt["role"]] = db_pow(smooth(abs(np.fft.rfft(flt["taps"].astype(float), n)) ** 2, f, fl, 1 / 6))
    return out, fl


class Grid(unittest.TestCase):
    def test_fft_size_and_grid_per_rate(self):
        p = c.neutral_preset("dj")
        self.assertEqual([fft_size(p, r) for r in RATES], [2 ** 18, 2 ** 18, 2 ** 19])
        for r in RATES:
            g = make_grid(p, r)
            self.assertLess(g.fl[-1], min(23000, 0.96 * r / 2))                      # F-90 (v1.7)
            self.assertAlmostEqual(g.sr / g.n, {44100: 0.168, 48000: 0.183, 96000: 0.183}[r], places=3)
        self.assertEqual(len(make_grid(p, 48000).fl), 1073)                          # 48 kHz = the A8 grid
        with self.assertRaisesRegex(ValueError, "not supported"):
            make_grid(p, 88200)

    def test_tap_length_limit_every_rate(self):
        """F-93: pre + post ≤ 2.0 s → 88 200 / 96 000 / 192 000 taps."""
        for r in RATES:
            p = c.neutral_preset("dj"); p["allowUncalibrated"] = True; p["fir"]["postS"] = 1.6
            with self.assertRaisesRegex(ValueError, "F-93"):
                ed.design(room(r), p, None)


class PerRate(unittest.TestCase):
    def test_lengths_and_cut_only(self):
        for preset in ("dj", "dj-lowlatency", "live"):
            for r in RATES:
                res = result(preset, r)
                fp = c.neutral_preset(preset)["fir"]
                flt = res["filters"][0]
                self.assertEqual(flt["sampleRate"], r)
                self.assertEqual(flt["lengthSamples"], round((fp["preS"] + fp["postS"]) * r))
                self.assertEqual(flt["preDelaySamples"], round(fp["preS"] * r))
                self.assertEqual(res["_internal"]["gainBandHz"][1], r / 2)                # F-91
                self.assertTrue(res["checks"]["cutOnlyPass"], (preset, r))
                self.assertEqual(res["checks"]["cutOnlyTrimDb"], 0.0, (preset, r))
                ck = res["checks"]
                REPORT.append(f"{preset:13} {r:5d}: N {res['_internal']['grid'].n}, taps {flt['lengthSamples']}, sub "
                              f"{'inv' if res['alignment']['polarity'] < 0 else 'norm'} {res['alignment']['subDelayMs']:+.3f} ms, "
                              f"L0 {res['level']['targetLevelDb']:.3f} dB, FIR err "
                              + ", ".join(f"{k} {ck['firErrorDb'][k]:.3f}/{ck['firErrorDeg'][k]:.2f}°" for k in ck["firErrorDb"])
                              + f", max gain {max(ck['maxGainDbFloat32'].values()):+.3f} dB, {res['runtimeMs'] / 1e3:.1f} s")
                lim = (0.05, 0.5) if preset == "live" else (0.3, 2.0)                # F-44.4 / F-45 (v1.8)
                ref = result(preset, 48000)["checks"]
                for k in ck["firErrorDb"]:
                    # the truncation error is a property of the latency vs the filters' length (fc), not of the rate:
                    # every rate equals 48 kHz within 0.02 dB / 0.1° (F-92)
                    self.assertAlmostEqual(ck["firErrorDb"][k], ref["firErrorDb"][k], delta=0.02, msg=(preset, r, k))
                    self.assertAlmostEqual(ck["firErrorDeg"][k], ref["firErrorDeg"][k], delta=0.1, msg=(preset, r, k))
                    over = ck["firErrorDb"][k] > lim[0] or ck["firErrorDeg"][k] > lim[1]
                    if preset == "live":                                             # F-44.4 is binding for live
                        self.assertFalse(over, (preset, r, k, ck["firErrorDb"][k], ck["firErrorDeg"][k]))
                    elif over:
                        # F-45 is a warning: dj-lowlatency's 50 ms pre truncates the zero-phase 120 Hz LR4 of the neutral
                        # mains (≈ 0.49 dB; the time extent scales with 1/fc, so the owner's 200 Hz stayed below 0.3 dB)
                        self.assertTrue(any(w.startswith("fir-truncation-large") for w in res["warnings"]), (preset, r, k))

    def test_consistency_vs_48k(self):
        """F-92 for every preset: 44.1 and 96 kHz vs 48 kHz on the same analytic room."""
        for preset in ("dj", "dj-lowlatency", "live"):
            ref = result(preset, 48000)
            mref, fl = mag16(ref)
            sel = (fl >= 28) & (fl <= 19000)
            for r in (44100, 96000):
                res = result(preset, r)
                m, _ = mag16(res)
                # where the filter passes signal (> −40 dB, the F-43 floor); the sub at 7 kHz is −120 dB numerical floor
                dmax = max(float(np.max(abs(m[k] - mref[k])[sel & (mref[k] > -40)])) for k in m)
                coarse = min(r, 48000)
                dd = abs(res["alignment"]["subDelayMs"] - ref["alignment"]["subDelayMs"])
                dl0 = abs(res["level"]["targetLevelDb"] - ref["level"]["targetLevelDb"])
                REPORT.append(f"F-92 {preset:13} {r} vs 48k: |Δ mag 1/6 oct| {dmax:.4f} dB, Δ delay {dd * 1e3:.1f} µs "
                              f"(limit {1e6 / coarse:.1f}), polarity {res['alignment']['polarity']}/{ref['alignment']['polarity']}, "
                              f"ΔL0 {dl0:.4f} dB")
                self.assertLessEqual(dmax, 0.1, (preset, r))
                self.assertLessEqual(dd, 1e3 / coarse + 1e-9, (preset, r))
                self.assertEqual(res["alignment"]["polarity"], ref["alignment"]["polarity"], (preset, r))
                self.assertLessEqual(dl0, 0.05, (preset, r))

    def test_mixed_rates_refused(self):
        with self.assertRaisesRegex(ValueError, "mixed sample rates"):
            p = c.neutral_preset("dj"); p["allowUncalibrated"] = True
            ed.design(room(48000)[:2] + room(96000)[2:], p, None)


if __name__ == "__main__":
    prog = unittest.main(exit=False)
    print("\n== per-rate report ==\n" + "\n".join(REPORT))
    sys.exit(not prog.result.wasSuccessful())
