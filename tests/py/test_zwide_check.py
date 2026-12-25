"""E-61d: tests/live/slm_compare/zwide_replay.mjs + zwide_check.py on a synthetic session. A room with strong infrasound
(pink 20 Hz–20 kHz + 4/√f at 1–10 Hz, slow drift); a synthetic "REW" = the REW-like wide Z (full cal + 1st-order HP 2 Hz +
BW4 LP 20 kHz, zero-phase) as an exact Slow level and a cumulative Leq, 0.3 s late, polled at 5 Hz, with a wall clock
offset. The check must find einmessen's Zwide within 0.1 dB (median, Leq windows) and IEC Z clearly low. Self-contained
(the committed mic fixture, synthetic audio; the einmessen side is the shipped LiveCore through node).

    nix develop ~/hacks/rew-api --command python3 -I tests/py/test_zwide_check.py -v
"""
import json, os, shutil, subprocess, sys, tempfile, unittest

import numpy as np
from scipy.signal import lfilter

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
RIG = os.path.join(REPO, "tests", "live", "slm_compare")
sys.path.insert(0, RIG)
import reference as R  # noqa: E402
import zwide_check as Z  # noqa: E402

FS = 48000
CALNAME = "7161942.txt"
CAL = R.parse_cal(open(os.path.join(REPO, "tests", "fixtures", "mic", CALNAME), encoding="latin-1").read())


def node():
    n = shutil.which("node")
    return [n] if n else ["nix", "shell", "nixpkgs#nodejs", "--command", "node"]


def room(seconds=150, seed=5):
    n = seconds * FS
    rng = np.random.default_rng(seed)
    f = np.fft.rfftfreq(n, 1 / FS)
    shape = np.zeros_like(f)
    m = (f >= 20) & (f <= 20000); shape[m] = 1 / np.sqrt(f[m])
    m = (f >= 1) & (f < 10); shape[m] = 4 / np.sqrt(f[m])
    x = np.fft.irfft(np.fft.rfft(rng.standard_normal(n)) * shape, n)
    x *= 1 + 0.5 * np.sin(2 * np.pi * np.arange(n) / FS / 40)
    return (0.02 * x / np.sqrt(np.mean(x ** 2))).astype("<f4")


def rew_like(x):
    """the wide Z at the capsule: full cal (no clamp needed for this mic), 1st-order HP 2 Hz, BW4 LP 20 kHz, zero-phase."""
    n = len(x); N = 1 << int(np.ceil(np.log2(n)))
    f = np.fft.rfftfreq(N, 1 / FS)
    g = np.zeros_like(f)
    g[1:] = R.g_db(CAL, f[1:], "iii") - 10 * np.log10(1 + (2.0 / f[1:]) ** 2) - 10 * np.log10(1 + (f[1:] / 20000.0) ** 8)
    return np.fft.irfft(np.fft.rfft(x.astype(float), N) * 10 ** (g / 20), N)[:n]


class ZwideCheck(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = tempfile.mkdtemp(prefix="zwide-")
        base = os.path.join(cls.d, "syn")
        x = room(); n = len(x); frame0 = 4800
        x.tofile(base + ".f32")
        with open(base + ".f32.jsonl", "w") as fh:
            for o in range(0, n, 4096 * 12):
                fh.write(json.dumps({"seq": o, "frame": frame0 + o, "offsetSamples": o, "n": min(4096 * 12, n - o)}) + "\n")
        meta = {"kind": "meta", "fs": FS, "calName": CALNAME, "input": {"label": "Synthetic mic", "channel": 0}, "splOffsetDb": None}
        with open(base + ".jsonl", "w") as fh:
            fh.write(json.dumps(meta) + "\n")
        cls.out = os.path.join(cls.d, "syn.zwide.json")
        r = subprocess.run(node() + [os.path.join(RIG, "zwide_replay.mjs"), base, cls.out], capture_output=True, text=True,
                           stdin=subprocess.DEVNULL)
        if r.returncode:
            raise AssertionError(r.stderr[-2000:])
        off = json.load(open(cls.out))["offsetDb"]
        # the synthetic REW: exact Slow + cumulative Leq of the wide Z, 0.3 s late, every 0.2 s; wall = audio ms + 1e12
        y = rew_like(x)
        a = 1 - np.exp(-1 / FS)
        ms = lfilter([a], [1, -(1 - a)], y * y)
        cum = np.cumsum(y * y)
        c = 1e12
        with open(base + ".jsonl", "a") as fh:
            for o in range(0, n, 4096):
                fh.write(json.dumps({"kind": "clock", "frame": frame0 + o, "wall": (frame0 + o) / FS * 1e3 + c}) + "\n")
            for tq in np.arange(1.0, n / FS, 0.2):
                k = int((tq - 0.3) * FS)
                fh.write(json.dumps({"kind": "rew", "wall": (frame0 / FS + tq) * 1e3 + c, "ok": True,
                                     "body": {"splWeighting": "Z", "leqWeighting": "Z", "filter": "Slow",
                                              "spl": float(10 * np.log10(ms[k]) + off), "leq": float(10 * np.log10(cum[k] / (k + 1)) + off),
                                              "elapsedTime": float((k + 1) / FS)}}) + "\n")
        cls.rep = Z.check(base + ".jsonl", cls.out)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.d, ignore_errors=True)

    def test_zwide_matches_the_rew_like_band_on_leq_windows(self):
        s = self.rep["series"]["Zwide"]
        self.assertEqual((s["weighting"], s["band"]), ("Zwide", "≈ 2 Hz–20 kHz"))
        self.assertGreaterEqual(s["leqWindows"]["n"], 3)
        self.assertLessEqual(abs(s["leqWindows"]["median"]), 0.1, s["leqWindows"])
        self.assertLessEqual(s["leqWindows"]["maxAbs"], 0.15, s["leqWindows"])
        self.assertTrue(s["pass"])
        self.assertAlmostEqual(s["rewLagS"], 0.3, delta=0.1)

    def test_iec_z_reads_low_on_infrasound(self):
        s = self.rep["series"]["Z"]
        self.assertEqual((s["weighting"], s["band"]), ("Z", "10 Hz–20 kHz"))
        self.assertLess(s["leqWindows"]["median"], -1.0, s["leqWindows"])
        self.assertFalse(s["pass"])


if __name__ == "__main__":
    unittest.main()
