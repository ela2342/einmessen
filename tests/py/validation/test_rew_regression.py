"""QE regression of einmessen_design against rew-api (test-plan D-GOLD-EA/EA0, D-CUT, D-WIN, D-CAL; architecture A8–A10).

Deliberately independent of worker-design's tests (tests/py/unit):
  - inputs come from the QE fixtures (tests/fixtures/rew/*.f32 + manifest), not from the npz files;
  - the reference WAVs are read with scipy.io.wavfile, not with a project RIFF reader;
  - the reference values are the golden files written by tests/fixtures/make_fixtures.py;
  - cut-only is checked by our own zero-padded DFT over 0 Hz–24 kHz on the float32 taps;
  - cal "exactly once" is proven by showing that 0x and 2x cal give measurable differences.
"""
import functools, json, os, unittest
import numpy as np
import helpers

SHELF = 5.0
VARIANTS = {"EA": "dj", "EA0": "dj-lowlatency"}   # D-023 preset names


def ed():
    import einmessen_design
    return einmessen_design


# her rig's reference parameter set: private and git-ignored (team lead 2026-12-27); absent → SKIP, like the REW fixtures
REFERENCE_PARAMS = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "fixtures", "private",
                                "rew_reference_params.json")


def _merge(base, over):
    out = dict(base)
    for k, v in over.items():
        if not k.startswith("_"):
            out[k] = _merge(base[k], v) if isinstance(v, dict) and isinstance(base.get(k), dict) else v
    return out


def reference_preset(name):
    """A preset with the rew-api reference parameter set overlaid (tests/fixtures/private/rew_reference_params.json, private test
    data only): since BUG-081 / D-065 the product presets carry no rig values (CLAUDE.md). SKIP when it's absent."""
    import copy
    if not os.path.exists(REFERENCE_PARAMS):
        raise unittest.SkipTest("private A8 fixture missing (git-ignored, local only; CI skips it): "
                                "tests/fixtures/private/rew_reference_params.json")
    with open(REFERENCE_PARAMS, encoding="utf-8") as fh:
        prof = json.load(fh)
    return copy.deepcopy(_merge(ed().preset(name), prof))


@functools.lru_cache(maxsize=None)
def measurements(which):
    """Measurement dicts built from the .f32 fixtures through the mapping path of import_npz."""
    m = helpers.read_json(helpers.require_rew(which, "manifest.json"))
    mapping = {}
    for it in m["items"]:
        mapping[it["key"]] = np.fromfile(helpers.rew_path(which, it["file"]), dtype="<f4")
        mapping[it["key"] + "_t0"] = np.array(it["t0"])
    return tuple(ed().import_npz(mapping, session_id=f"qe-{which}"))


@functools.lru_cache(maxsize=None)
def cal(factor=1.0):
    with open(helpers.require_private("7161942.txt"), encoding="latin-1") as fh:
        c = ed().parse_cal_text(fh.read())
    c = dict(c)
    if factor != 1.0:
        c["db"] = np.asarray(c["db"]) * factor
    c["id"] = cal_id(factor)
    return c


def cal_id(factor):
    return None if factor == 0 else f"qe-umik1-7161942-x{factor:g}"


def select_cal(p, factor):
    """D-016: the cal is chosen by params.micCalId; uncalibrated only with the explicit allowUncalibrated flag."""
    p["micCalId"] = cal_id(factor)
    if factor == 0:
        p["allowUncalibrated"] = True
    return p


def params(variant, cal_factor=1.0):
    p = select_cal(reference_preset(VARIANTS[variant]), cal_factor)
    p["phaseCorrection"]["modelSource"] = "override"
    p["phaseCorrection"]["modelOverride"] = rolloff(cal_factor)
    return p


@functools.lru_cache(maxsize=None)
def rolloff(cal_factor=1.0):
    c = None if cal_factor == 0 else cal(cal_factor)
    return ed().rolloff_model(list(measurements("old")), select_cal(reference_preset("dj"), cal_factor), c)


@functools.lru_cache(maxsize=None)
def result(variant, cal_factor=1.0):
    c = None if cal_factor == 0 else cal(cal_factor)
    return ed().design(list(measurements("new")), params(variant, cal_factor), c)


def taps(res):
    return {f["role"]: np.asarray(f["taps"], dtype=float) for f in res["filters"]}


@functools.lru_cache(maxsize=None)
def golden(variant):
    g = np.load(helpers.require_rew(f"golden_{variant}.npz"))
    return {k: g[k] for k in g.files}, helpers.read_json(helpers.rew_path(f"golden_{variant}.json"))


def reference_wavs(variant):
    from scipy.io import wavfile
    out = {}
    for part, roles in (("Tops", ("L", "R")), ("Sub", ("Sub",))):
        sr, a = wavfile.read(helpers.require_rew("ref", f"FIR_{variant}_{part}.wav"))
        assert sr == 48000 and a.dtype == np.float32, (sr, a.dtype)
        a = a.reshape(len(a), -1)
        for i, r in enumerate(roles):
            out[r] = a[:, i].astype(float)
    return out


class RewRegression(unittest.TestCase):
    report = {}

    @classmethod
    def tearDownClass(cls):
        print("\nQE regression report:\n" + json.dumps(cls.report, indent=1, default=float))

    def test_taps_vs_rew_wavs(self):
        """D-GOLD: exported float32 taps vs the WAVs in use (scipy reader). Plan: <= 1e-6 x peak; length/pre-delay equal."""
        for v in VARIANTS:
            t, w, res = taps(result(v)), reference_wavs(v), result(v)
            for r in ("L", "R", "Sub"):
                self.assertEqual(len(t[r]), len(w[r]), f"{v} {r} length")
                d = float(np.max(np.abs(t[r] - w[r])) / np.max(np.abs(w[r])))
                self.report[f"{v} {r} taps vs WAV max|d|/peak"] = d
                self.assertLessEqual(d, 1e-6, f"{v} {r}")
            g = golden(v)[1]
            self.assertEqual(res["filters"][0]["preDelaySamples"], round(g["pre"] * 48000), f"{v} pre-delay")

    def test_taps_vs_golden_float64(self):
        for v in VARIANTS:
            t, (g, _) = taps(result(v)), golden(v)
            for r in ("L", "R", "Sub"):
                d = float(np.max(np.abs(t[r] - g[f"fir_{r}"])) / np.max(np.abs(g[f"fir_{r}"])))
                self.report[f"{v} {r} taps vs golden64 max|d|/peak"] = d
                self.assertLessEqual(d, 1e-6, f"{v} {r}")   # float32 rounding of the exported taps is ~6e-8

    def test_scalars(self):
        for v in VARIANTS:
            res, (_, g) = result(v), golden(v)
            self.assertEqual(res["alignment"]["subDelaySamples"], g["delay"], f"{v} sub delay")
            self.assertEqual(res["alignment"]["polarity"], g["pol"], f"{v} polarity")
            dl = abs(res["level"]["targetLevelDb"] - g["L0"])
            self.report[f"{v} |dL0| dB"] = dl
            self.assertLessEqual(dl, 0.001, f"{v} target level")
            for r, lv in g["lv"].items():
                self.assertLessEqual(abs(res["level"]["perChannelDb"][r] - lv), 0.001, f"{v} level {r}")

    def test_cut_only_full_band_float32(self):
        """D-CUT: windowed float32 taps, DFT zero-padded to 2^20 (>= 8x length), 0 Hz–24 kHz, <= 0.0 dB, no tolerance."""
        n = 1 << 20
        for v in VARIANTS:
            for r, h in taps(result(v)).items():
                self.assertGreaterEqual(n, 8 * len(h))
                g = 20 * np.log10(np.max(np.abs(np.fft.rfft(h, n))))
                self.report[f"{v} {r} max gain 0-24k dB"] = float(g)
                self.assertLessEqual(g, 0.0, f"{v} {r}: max gain {g:+.5f} dB")

    def test_fir_vs_ideal(self):
        """D-WIN / A10 (METHOD §9): float32 taps vs the golden ideal H, 28 Hz–20 kHz where |H| > −40 dB re max."""
        N, sr = 1 << 18, 48000
        f = np.fft.rfftfreq(N, 1 / sr)
        lim = {"EA": {"L": (0.02, 0.1), "R": (0.02, 0.1), "Sub": (0.09, 1.3)}}
        for v in lim:
            res, (g, gj) = result(v), golden(v)
            pre = res["filters"][0]["preDelaySamples"]
            for r, h in taps(res).items():
                H = g[f"H_{r}"]
                Hw = np.fft.rfft(h, N) * np.exp(2j * np.pi * f * pre / sr)
                sel = (f >= 28) & (f <= 20000) & (np.abs(H) > np.max(np.abs(H)) * 10 ** (-40 / 20))
                dm = float(np.max(np.abs(20 * np.log10(np.abs(Hw[sel]) / np.abs(H[sel])))))
                dp = float(np.max(np.abs(np.degrees(np.angle(Hw[sel] / H[sel])))))
                self.report[f"{v} {r} FIR vs ideal dB/deg"] = [dm, dp]
                self.assertLessEqual(dm, lim[v][r][0], f"{v} {r} magnitude")
                self.assertLessEqual(dp, lim[v][r][1], f"{v} {r} phase")

    def test_cal_applied_exactly_once(self):
        """D-CAL / AD T-4: golden (cal once) matches; cal 0x and 2x must each differ measurably (test is sensitive)."""
        N, sr = 1 << 18, 48000
        f = np.fft.rfftfreq(N, 1 / sr)
        band = (f >= 5000) & (f <= 10000)
        ref = np.abs(np.fft.rfft(taps(result("EA"))["L"], N))[band]
        for factor in (0, 2.0):
            other = np.abs(np.fft.rfft(taps(result("EA", factor))["L"], N))[band]
            d = float(np.max(np.abs(20 * np.log10(other / ref))))
            self.report[f"EA L 5-10 kHz |d| dB with cal x{factor:g}"] = d
            self.assertGreater(d, 0.3, f"cal x{factor:g} is indistinguishable from x1: test not sensitive")

    def test_deterministic(self):
        a = taps(result("EA"))
        b = taps(ed().design(list(measurements("new")), params("EA"), cal()))
        for r in a:
            np.testing.assert_array_equal(a[r], b[r], err_msg=f"EA {r} differs between two runs")


if __name__ == "__main__":
    unittest.main()
