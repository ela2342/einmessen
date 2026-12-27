"""QE verification of design D3 against docs/design-spec.md (F-11/F-12 bass blend, F-41/F-42 trim, F-50 makeup, F-60 pre-ringing,
D-016 cal refusal). Independent of worker-design's tests: makeup is recomputed with the rew-api oracle's fr()/smooth(), pre-ringing
with scipy.signal.hilbert on the exported float32 taps, the trim with our own zero-padded DFT.
"""
import functools, importlib.util, os, sys, unittest, warnings
import numpy as np
import helpers
import test_rew_regression as R

SR, N = 48000, 1 << 18
REWAPI = os.path.expanduser(os.environ.get("REW_API", "~/hacks/rew-api"))


def ed():
    return R.ed()


@functools.lru_cache(maxsize=None)
def oracle():
    """rew-api design_fir.py as a module (its import reads the cal file only; no REW/HTTP)."""
    path = os.path.join(REWAPI, "scripts", "design_fir.py")
    helpers.require_private("7161942.txt")
    if not os.path.exists(path):
        raise unittest.SkipTest(f"oracle missing: {path}")
    os.environ["MIC_CAL"] = helpers.require_private("7161942.txt")
    sys.path.append(os.path.dirname(path))
    spec = importlib.util.spec_from_file_location("qe_oracle_design_fir", path)
    mod = importlib.util.module_from_spec(spec)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", ResourceWarning)   # design_fir.load_cal leaves its file to the GC (rew-api code)
        spec.loader.exec_module(mod)
    return mod


def taps(res):
    return {f["role"]: np.asarray(f["taps"], dtype=float) for f in res["filters"]}


def max_gain_db(h):
    n = 1 << int(np.ceil(np.log2(8 * len(h))))
    return float(20 * np.log10(np.max(np.abs(np.fft.rfft(h.astype(np.float32).astype(float), n)))))


def run(variant, mutate=None, ms=None, cal_factor=1.0):
    p = R.params(variant, cal_factor)
    if mutate:
        mutate(p)
    c = None if cal_factor == 0 else R.cal(cal_factor)
    return ed().design(list(ms if ms is not None else R.measurements("new")), p, c)


class Makeup(unittest.TestCase):
    """F-50: makeupDb from smooth(|X·Hw|²)/smooth(|X|²) on FL 500–2000 Hz, mains, all positions; rounded to 0.5 dB; not in the taps."""

    def test_makeup_recomputed_with_oracle(self):
        helpers.require_rew("new", "manifest.json")      # BUG-145: skip, not error, without the generated REW fixtures
        D = oracle()
        z = {it["key"]: it for it in helpers.read_json(helpers.rew_path("new", "manifest.json"))["items"]}
        for v in R.VARIANTS:
            res = R.result(v)
            hw = {r: np.fft.rfft(h, N) for r, h in taps(res).items()}
            sel = (D.FL >= 500) & (D.FL <= 2000)
            num = den = 0.0
            for pos in res["positions"]:
                for ch in ("L", "R"):
                    it = z[f"{pos}_{ch}"]
                    x = np.fromfile(helpers.rew_path("new", it["file"]), dtype="<f4").astype(float)
                    X = D.fr(x, it["t0"])
                    num += D.smooth(np.abs(X * hw[ch]) ** 2)[sel].sum()
                    den += D.smooth(np.abs(X) ** 2)[sel].sum()
            raw = -10 * np.log10(num / den)
            self.assertAlmostEqual(res["diagnostics"]["makeupRawDb"], raw, delta=0.01, msg=f"{v} raw makeup")
            self.assertEqual(res["makeupDb"], round(raw / 0.5) * 0.5, f"{v} rounded makeup")
            self.assertEqual(res["makeupDb"], 7.5, f"{v}: matches the gains in use (Tops −27 → −19.5 wet)")
            print(f"\n  {v}: makeup raw {raw:.4f} dB → {res['makeupDb']} dB")


class PreRinging(unittest.TestCase):
    """F-60 on the final float32 taps; t relative to preDelaySamples; envelope from a ≥ 2× zero-padded analytic signal."""

    @staticmethod
    def metrics(y, pre):
        from scipy.signal import hilbert
        n = 1 << int(np.ceil(np.log2(2 * len(y))))
        e = np.abs(hilbert(np.concatenate([y, np.zeros(n - len(y))])))[: len(y)]
        t = (np.arange(len(y)) - pre) / SR
        tot = np.sum(y ** 2)
        db = lambda a: 10 * np.log10(max(a, 1e-300))
        return {"preEnergy5msDb": db(np.sum(y[t < -0.005] ** 2) / tot),
                "preEnergy30msDb": db(np.sum(y[t < -0.030] ** 2) / tot),
                "prePeakDb": 20 * np.log10(max(np.max(e[t < -0.005]), 1e-300) / np.max(e)),
                "onsetMs": float(t[np.argmax(e >= np.max(e) * 10 ** (-40 / 20))] * 1e3)}

    def test_pre_ringing_recomputed(self):
        for v in R.VARIANTS:
            res = R.result(v)
            pre = res["filters"][0]["preDelaySamples"]
            for r, y in taps(res).items():
                m, got = self.metrics(y, pre), res["preRinging"][r]
                for k in ("preEnergy5msDb", "preEnergy30msDb", "prePeakDb"):
                    if m[k] < -150 and got[k] < -150:
                        continue                     # both numerically zero
                    self.assertAlmostEqual(got[k], m[k], delta=0.01, msg=f"{v} {r} {k}")
                self.assertAlmostEqual(got["onsetMs"], m["onsetMs"], delta=1e3 / SR + 1e-9, msg=f"{v} {r} onset")
        sub = R.result("EA")["preRinging"]["Sub"]
        self.assertAlmostEqual(sub["onsetMs"], -157.8, delta=0.5, msg="EA Sub onset (orchestrator reference −158 ms)")


class BassBlend(unittest.TestCase):
    """F-11/F-12: power blend before smoothing, α = 1 below 106 Hz, 0 above 212 Hz, 0.5 at 150 Hz; M only."""
    CLUSTER = {"MLP": 1.0, "P2": 1.0, "P3": 1.0}

    def measured(self, mutate):
        return {r: np.asarray(v, dtype=float) for r, v in run("EA", mutate)["curves"]["measured"].items()}

    def test_all_positions_cluster_equals_off(self):
        allpos = {p: 1.0 for p in R.result("EA")["positions"]}
        def on(p):
            p["weighting"]["bass"].update(enabled=True, positions=dict(allpos))
        a, b = run("EA", on), R.result("EA")
        for r in ("L", "R", "Sub"):   # design-spec §9: identical to off within 1e-12 (float64 rounding of the blend allowed)
            d = np.max(np.abs(taps(a)[r] - taps(b)[r])) / np.max(np.abs(taps(b)[r]))
            self.assertLessEqual(d, 1e-12, f"{r}: cluster = all positions must equal off (max |Δ|/peak {d:.2e})")

    def test_blend_regions_and_midpoint(self):
        fl = np.asarray(R.result("EA")["grid"]["f"], dtype=float)
        def blend(p):
            p["weighting"]["bass"].update(enabled=True, positions=dict(self.CLUSTER))
        def cluster_only(p):
            p["weighting"]["positions"] = {q: (1.0 if q in self.CLUSTER else 0.0) for q in R.result("EA")["positions"]}
        mb, mo, mc = self.measured(blend), self.measured(lambda p: None), self.measured(cluster_only)
        lo, hi = fl <= 100, fl >= 230                          # clear of the 106–212 Hz transition incl. smoothing width
        for r in ("L", "R", "Sub"):
            self.assertLessEqual(np.max(np.abs(mb[r][lo] - mc[r][lo])), 1e-4, f"{r}: below 106 Hz M must be the cluster average")
            self.assertLessEqual(np.max(np.abs(mb[r][hi] - mo[r][hi])), 1e-4, f"{r}: above 212 Hz M must be the broad average")
            self.assertGreater(np.max(np.abs(mb[r][lo] - mo[r][lo])), 0.1, f"{r}: test not sensitive (cluster ≈ broad below 106 Hz)")
            i = int(np.argmin(np.abs(fl - 150)))
            mid = 10 * np.log10(0.5 * 10 ** (mc[r][i] / 10) + 0.5 * 10 ** (mo[r][i] / 10))
            self.assertAlmostEqual(mb[r][i], mid, delta=0.05, msg=f"{r}: α = 0.5 at 150 Hz (power blend)")

    def test_cluster_validation(self):
        # owner rule "a warning never blocks the next step" (team lead, AE audit 2026-12-26): an invalid bass cluster (< 3
        # positions, or no MLP) no longer refuses; the design falls back to unweighted bass, bit-exact, with a warning
        off = run("EA", lambda p: None)
        for bad in ({"MLP": 1.0, "P2": 1.0}, {"P2": 1.0, "P3": 1.0, "P4": 1.0}):
            def m(p, bad=bad):
                p["weighting"]["bass"].update(enabled=True, positions=bad)
            res = run("EA", m)
            self.assertTrue(any(str(w).startswith("bass-weighting-skipped") for w in res["warnings"]),
                            f"cluster {bad}: the 'bass-weighting-skipped' warning, got {res['warnings']}")
            for r in ("L", "R", "Sub"):
                a, b = np.asarray(res["curves"]["measured"][r], dtype=float), np.asarray(off["curves"]["measured"][r], dtype=float)
                self.assertTrue(np.array_equal(a, b), f"cluster {bad}, {r}: bit-exact to bass weighting off")


class CutOnlyTrim(unittest.TestCase):
    """F-41/F-42: after trim every channel ≤ 0.0 dB (float32, ≥ 8× DFT, 0–24 kHz); trim = −(G+0.01) ⇒ max channel ≈ −0.01 dB."""

    def check(self, res, label):
        trim = res["checks"]["cutOnlyTrimDb"]
        g = {r: max_gain_db(h) for r, h in taps(res).items()}
        self.assertTrue(all(v <= 0.0 for v in g.values()), f"{label}: gain above 0 dB after trim: {g}")
        if trim < 0:
            self.assertAlmostEqual(max(g.values()), -0.01, delta=2e-4, msg=f"{label}: trimmed set must peak at −0.01 dB: {g}")
        return trim, g

    def test_ea_ea0_trim_is_zero(self):
        for v in R.VARIANTS:
            trim, g = self.check(R.result(v), v)
            self.assertEqual(trim, 0.0, f"{v}: trim must be 0 (A8 / F-00)")

    def test_flat_room(self):
        """Every IR a unit impulse at t = 0: no correction needed; whatever the trim, the set ends ≤ 0 dB."""
        helpers.require_rew("new", "manifest.json")      # BUG-145
        m = {}
        for it in helpers.read_json(helpers.rew_path("new", "manifest.json"))["items"]:
            x = np.zeros(it["n"], dtype=np.float32); x[int(round(-it["t0"] * SR))] = 1.0
            m[it["key"]], m[it["key"] + "_t0"] = x, np.array(it["t0"])
        ms = ed().import_npz(m, session_id="qe-flat")
        for v in R.VARIANTS:
            trim, g = self.check(run(v, ms=ms), f"flat {v}")
            print(f"\n  flat room {v}: cutOnlyTrimDb {trim:+.4f} dB, max gain per channel {g}")

    @staticmethod
    @functools.lru_cache(maxsize=None)
    def target_room():
        """Every IR = minimum-phase realisation of the target shape S (shelf 5 dB): M − S is constant, so C = 0 everywhere
        (the real "needs no correction" case; a unit impulse is not, because the target is tilted)."""
        helpers.require_rew("new", "manifest.json")      # BUG-145 (both callers skip; a SkipTest is not cached by lru_cache)
        D = oracle()
        with np.errstate(divide="ignore"):         # D.shape evaluates log2(0) at DC (rew-api code); DC is masked by np.where
            S = D.shape(D.f, 5.0)
        H = D.minphase(10 ** (S / 20))
        h = np.fft.irfft(H, D.N)[: 1 << 16]
        m = {}
        for it in helpers.read_json(helpers.rew_path("new", "manifest.json"))["items"]:
            x = np.zeros(it["n"]); i0 = int(round(-it["t0"] * SR)); x[i0:i0 + len(h)] = h[: it["n"] - i0]
            m[it["key"]], m[it["key"] + "_t0"] = x.astype(np.float32), np.array(it["t0"])
        return tuple(ed().import_npz(m, session_id="qe-target-room"))

    def test_target_shaped_room(self):
        for v in R.VARIANTS:
            res = run(v, ms=self.target_room(), cal_factor=0)
            trim, g = self.check(res, f"target room {v}")
            c = {r: float(np.max(np.abs(np.asarray(x)))) for r, x in res["curves"]["correction"].items()}
            print(f"\n  target-shaped room {v}: trim {trim:+.4f} dB, max gain {g}, max |C| {c}, warnings {res['warnings']}")

    def test_short_pre_warns(self):
        """design-spec §9: an artificially short pre (0.1 s with AP) → F-42 warning; needs a room without cut headroom."""
        def short(p):
            p["fir"]["preS"] = 0.1
        res = run("EA", short, ms=self.target_room(), cal_factor=0)
        trim, g = self.check(res, "target room, EA, pre 0.1 s")
        print(f"\n  target room EA preS 0.1 s: trim {trim:+.3f} dB, warnings {res['warnings']}")
        if trim <= -0.5:
            self.assertTrue(any("cut-only-trim-large" in w for w in res["warnings"]), "trim ≤ −0.5 dB needs the F-42 warning")
        ea = run("EA", short)
        print(f"  real EA data, preS 0.1 s: trim {ea['checks']['cutOnlyTrimDb']:+.3f} dB, warnings {ea['warnings']}")


class CalRefusal(unittest.TestCase):
    """D-016 / F-02: no cal without explicit allowUncalibrated; the id must match the loaded cal."""

    def test_refusals(self):
        def no_id(p):
            p["micCalId"] = None; p.pop("allowUncalibrated", None)
        # owner rule "a warning never blocks the next step": no cal id → the design runs uncalibrated with a warning
        un = run("EA", no_id)
        self.assertTrue(any(str(w).startswith("uncalibrated") for w in un["warnings"]), f"the 'uncalibrated' warning, got {un['warnings']}")
        self.assertIsNone(un["micCal"], "no cal applied")
        self.assertIs(un["params"].get("allowUncalibrated"), True, "the result says it ran uncalibrated")
        def wrong(p):
            p["micCalId"] = "some-other-mic"
        # design-spec v1.40 §0a: a loaded cal of another mic is never applied, and never a refusal → uncalibrated
        wr = run("EA", wrong)
        self.assertIsNone(wr["micCal"], "a wrong mic's curve is never applied")
        self.assertTrue(any(str(w).startswith("uncalibrated: cal-mismatch: ") and "belongs to another mic" in str(w) for w in wr["warnings"]),
                        f"the 'uncalibrated' warning with the reason, got {wr['warnings']}")
        res = R.result("EA")
        self.assertEqual(res["micCal"]["id"], R.cal_id(1.0)); self.assertTrue(res["micCal"].get("sha256") is None or len(res["micCal"]["sha256"]) == 64)


if __name__ == "__main__":
    unittest.main()


class LivePreset(unittest.TestCase):
    """D-LIVE = design-spec v1.4 F-44 on the EA inputs (preset `live`, D-023; no rew-api reference)."""

    @staticmethod
    @functools.lru_cache(maxsize=None)
    def live():
        p = R.select_cal(R.reference_preset("live"), 1.0)
        p["phaseCorrection"]["modelSource"] = "override"; p["phaseCorrection"]["modelOverride"] = R.rolloff(1.0)
        return ed().design(list(R.measurements("new")), p, R.cal()), p

    def test_latency_causality_cutonly(self):
        res, p = self.live()
        lat = res["latencyMs"]
        for f in res["filters"]:
            r, pre, extra = f["role"], f["preDelaySamples"], f.get("extraDelaySamples", 0)
            self.assertAlmostEqual(lat[r], (pre + extra) / SR * 1e3, delta=1e-9, msg=f"{r}: latency = pre + alignment share (F-34)")
            self.assertLessEqual(lat[r], 10.0, f"{r}: latency ≤ 10 ms")
            self.assertEqual(pre, round(p["fir"]["preS"] * SR))
            y = np.asarray(f["taps"], dtype=float)
            t = (np.arange(len(y)) - pre) / SR
            e = 10 * np.log10(max(np.sum(y[t < -0.0005] ** 2), 1e-300) / np.sum(y ** 2))
            self.assertLessEqual(e, -80, f"{r}: energy before −0.5 ms {e:.1f} dB (F-44.2)")
            print(f"\n  live {r}: latency {lat[r]:.3f} ms, energy before −0.5 ms {e:.1f} dB, max gain {max_gain_db(y):+.4f} dB")
        self.assertEqual(res["latencyMaxMs"], max(lat.values()))
        self.assertEqual(res["checks"]["cutOnlyTrimDb"], 0.0)
        for r, h in taps(res).items():
            self.assertLessEqual(max_gain_db(h), 0.0, f"{r}: cut-only")

    def test_fir_error_reported(self):
        """F-44.4 binding ≤ 0.05 dB / 0.5°. Note: the design's own check values (the QE has no independent ideal H for live)."""
        res, _ = self.live()
        for r in ("L", "R", "Sub"):
            self.assertLessEqual(res["checks"]["firErrorDb"][r], 0.05, r); self.assertLessEqual(res["checks"]["firErrorDeg"][r], 0.5, r)

    def test_summation_vs_dj_lowlatency(self):
        res, _ = self.live()
        ref = R.result("EA0")
        self.assertGreaterEqual(res["alignment"]["lossDb"], ref["alignment"]["lossDb"] - 0.5)
        self.assertGreaterEqual(res["alignment"]["worstDb"], ref["alignment"]["worstDb"] - 1.0)
        fl = np.asarray(res["grid"]["f"], dtype=float); sel = (fl >= 35) & (fl <= 12500)
        a, b = (np.asarray(x["curves"]["predictedAverage"], dtype=float) for x in (res, ref))
        d = float(np.max(np.abs(a[sel] - b[sel])))
        print(f"\n  live vs dj-lowlatency: loss {res['alignment']['lossDb']:.3f} vs {ref['alignment']['lossDb']:.3f} dB, "
              f"worst {res['alignment']['worstDb']:.3f} vs {ref['alignment']['worstDb']:.3f}, predictedAverage max |Δ| {d:.3f} dB")
        self.assertLessEqual(d, 1.0)

    def test_min_phase_lr4_sums_flat(self):
        """F-44.1 as a property of the method, computed with the oracle's cepstrum (independent of einmessen_design)."""
        D = oracle()
        with np.errstate(divide="ignore"):
            x4 = (D.f / 200.0) ** 4
        hp, lp = D.minphase(x4 / (1 + x4)), D.minphase(1 / (1 + x4))
        sel = (D.f >= 10) & (D.f <= 20000)
        dev = float(np.max(np.abs(20 * np.log10(np.abs(hp[sel] + lp[sel])))))
        self.assertLessEqual(dev, 0.01, f"|HP_min + LP_min| deviates {dev:.4f} dB")

    def test_pre_ringing_none_means_no_taps_before_5ms(self):
        res, _ = self.live()
        for f in res["filters"]:
            pr = res["preRinging"][f["role"]]
            if pr["preEnergy5msDb"] is None:
                self.assertLess(f["preDelaySamples"], 0.005 * SR, "None only when the filter has no taps before −5 ms")
