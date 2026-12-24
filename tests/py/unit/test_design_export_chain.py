"""M5 (roadmap S3): the export chain end to end in sim, on the S2 rehearsal takes.

design (the design worker's wire: api.run_design loadMeasurements + run → (json, arrays)) → the SPA's marshal.decode and
buildFilterZip (src/store/export-filters.js, in node) → the zip on disk → reloaded here (WAVs, meta.json, README.txt) →
the prediction from the RELOADED taps equals the prediction from the designed taps, and matches the design's own curves.
Two setups: the session topology from the dump (2 mains + a shared sub) and the D-065 black box (no speaker setup: one
full-range channel per output). Skipped while the S2 dump doesn't exist.

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_export_chain.py -v
"""
import copy, hashlib, io, json, os, shutil, struct, subprocess, sys, tempfile, unittest, zipfile

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402
import einmessen_design as ed  # noqa: E402
from einmessen_design import api  # noqa: E402
import test_design_from_takes as ft  # noqa: E402

HELPER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "export_chain.mjs")
SESSION_KEY = "export-chain"


def _node():
    """node on PATH (tests/run.js runs under `nix shell nixpkgs#nodejs`), else via nix."""
    n = shutil.which("node")
    return [n] if n else ["nix", "shell", "nixpkgs#nodejs", "--command", "node"]


def wire_design(ms, params, cal):
    """Exactly the SPA's two worker ops; returns the wire (json, arrays) and the Python-side decoded result."""
    api.run_design({"op": "loadMeasurements", "sessionKey": SESSION_KEY, "measurements": ms, "micCal": cal}, [])
    js, arrays = api.run_design({"op": "run", "sessionKey": SESSION_KEY, "params": params}, [])
    return js, arrays, api.decode(json.loads(js), arrays)


def export_zip(tmp, js, arrays, design, session, measurements, layout, sub_feed):
    blob, index = io.BytesIO(), []
    for a in arrays:
        index.append({"t": api._TYPES[a.dtype], "offset": blob.tell(), "length": int(a.size)})
        blob.write(np.ascontiguousarray(a).astype(a.dtype.newbyteorder("<"), copy=False).tobytes())
    spec = {"wire": js, "arrays": index, "design": design, "session": session, "measurements": measurements,
            "export": {"layout": layout, "subFeed": sub_feed}}
    pj, pb, pz = (os.path.join(tmp, n) for n in ("in.json", "in.bin", "out.zip"))
    with open(pj, "w", encoding="utf-8") as fh:
        json.dump(spec, fh)
    with open(pb, "wb") as fh:
        fh.write(blob.getvalue())
    r = subprocess.run(_node() + [HELPER, c.REPO, pj, pb, pz], capture_output=True, text=True, stdin=subprocess.DEVNULL)
    if r.returncode != 0:
        raise AssertionError(f"export_chain.mjs failed:\n{r.stderr[-3000:]}")
    return json.loads(r.stdout.strip().splitlines()[-1]), pz


def read_wav(b):
    """RIFF → (format tag, channels, rate, bits, float32 frames[n, ch]); strict on the chunk layout."""
    assert b[:4] == b"RIFF" and b[8:12] == b"WAVE"
    assert struct.unpack("<I", b[4:8])[0] == len(b) - 8, "RIFF size"
    i, fmt, data = 12, None, None
    while i + 8 <= len(b):
        cid, size = b[i:i + 4], struct.unpack("<I", b[i + 4:i + 8])[0]
        if cid == b"fmt ":
            fmt = struct.unpack("<HHIIHH", b[i + 8:i + 24])
        elif cid == b"data":
            data = b[i + 8:i + 8 + size]
        i += 8 + size + (size & 1)
    tag, nch, sr, byte_rate, align, bits = fmt
    assert byte_rate == sr * nch * bits // 8 and align == nch * bits // 8
    return tag, nch, sr, bits, np.frombuffer(data, dtype="<f4").reshape(-1, nch)


def max_gain_db(taps, pad=8):
    H = np.abs(np.fft.rfft(np.asarray(taps, dtype=np.float64), pad * len(taps)))
    return 20 * np.log10(max(float(H.max()), 1e-30))


class ExportChain(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        f = ft.FromTakes
        f.setUpClass()                                   # loads/validates the dump (skips while it's missing or stale)
        cls.src = f
        cls.tmp = tempfile.mkdtemp(prefix="einmessen-m5-")

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(getattr(cls, "tmp", ""), ignore_errors=True)

    # ---- the two setups ------------------------------------------------------------------------------------------
    def topo_case(self, preset):
        f = self.src
        if preset in f.params:
            p = copy.deepcopy(f.params[preset])
        else:
            p = ed.preset(preset)
            p["topology"] = ft.resolved(f.topo, preset)
            p.update({"micCalId": f.cal["id"]} if f.cal else {"allowUncalibrated": True})
        session = {"id": "S-m5", "name": "Rehearsal S3",
                   "setup": {"topology": f.topo, "channels": [
                       {"out": d["out"], "role": d["name"], "kind": "sub" if d["way"] == "sub" else "main",
                        "name": d["name"], "group": d.get("group"), "chainGainDb": None, "trimDb": d.get("trimDb", 0)}
                       for d in f.topo["drivers"]]}}
        return p, session

    def blackbox_case(self, preset):
        f = self.src
        p = ed.preset(preset)                            # D-065: no topology, no channels
        p.update({"micCalId": f.cal["id"]} if f.cal else {"allowUncalibrated": True})
        outs = sorted({ch["out"] for m in f.ok for ch in m["channels"]})
        session = {"id": "S-m5-bb", "name": "Rehearsal S3 black box",
                   "setup": {"channels": [{"out": o, "name": f"Output {o + 1}", "chainGainDb": None, "trimDb": 0} for o in outs]}}
        return p, session

    # ---- the chain -----------------------------------------------------------------------------------------------
    def chain(self, case, preset, layout):
        f = self.src
        p, session = getattr(self, case)(preset)
        if f.use_anyway:
            p["measurementOverrides"] = {m["id"]: {"useUnverified": True} for m in f.ok}
        p["measurementIds"] = [m["id"] for m in f.ok]
        js, arrays, r = wire_design(f.ms, p, f.cal)
        self.assertTrue(r["checks"]["cutOnlyPass"], (case, preset))
        design = {"id": f"D-{case}-{preset}", "sessionId": session["id"], "label": preset, "template": preset, "params": p}
        mlist = [{"id": m["id"], "positionId": m["positionId"], "take": m.get("take"), "createdAt": m["createdAt"]} for m in f.ok]
        shared = case == "topo_case" and any(sum(rt["driver"] == d["id"] for rt in f.topo["routes"]) > 1
                                             for d in f.topo["drivers"])
        out, pz = export_zip(tempfile.mkdtemp(dir=self.tmp), js, arrays, design, session, mlist, layout,
                             "sum" if shared else None)
        with zipfile.ZipFile(pz) as z:
            self.assertIsNone(z.testzip())
            files = {n: z.read(n) for n in z.namelist()}
        return p, session, r, out, files

    def check(self, case, preset, layout):
        f = self.src
        p, session, r, out, files = self.chain(case, preset, layout)
        meta = json.loads(files["meta.json"].decode("utf-8"))
        readme = files["README.txt"].decode("utf-8")
        wavs = [n for n in files if n.endswith(".wav")]
        self.assertEqual(out["files"], wavs + ["meta.json", "README.txt"])
        by_driver = {(fl.get("driver") or fl["role"]): fl for fl in r["filters"]}
        sr = f.ms[0]["sampleRate"]

        # (1) one WAV per driver (per-driver) / per group; float32, session rate, length = taps; taps bit-identical
        self.assertEqual(sorted(x["name"] for x in meta["files"]), sorted(wavs))
        if layout == "per-driver":
            self.assertEqual(len(wavs), len(by_driver))
        reloaded = []
        for fm in meta["files"]:
            tag, nch, wsr, bits, frames = read_wav(files[fm["name"]])
            self.assertEqual((tag, bits, wsr, fm["sampleRate"]), (3, 32, sr, sr), fm["name"])
            self.assertEqual(nch, len(fm["channels"]))
            self.assertEqual(frames.shape[0], fm["lengthSamples"])
            self.assertEqual(hashlib.sha256(files[fm["name"]]).hexdigest(), fm["sha256"])
            for ch in fm["channels"]:
                d = ch["driverId"]
                taps = frames[:, ch["index"] - 1]
                self.assertTrue(np.array_equal(taps, np.asarray(by_driver[d]["taps"], dtype=np.float32)), d)   # bit-exact
                self.assertLessEqual(max_gain_db(taps), 0.0, d)                                               # cut only
                self.assertEqual(ch["preDelaySamples"], by_driver[d]["preDelaySamples"])
                self.assertEqual(ch["extraDelaySamples"], by_driver[d]["extraDelaySamples"])
                self.assertAlmostEqual(ch["latencyMs"], r["latencyMs"][d], places=9)
                self.assertEqual(ch["out"], by_driver[d]["out"])
                reloaded.append({"driver": d, "role": d, "out": ch["out"], "taps": taps.copy(), "sampleRate": wsr,
                                 "preDelaySamples": ch["preDelaySamples"], "extraDelaySamples": ch["extraDelaySamples"]})
        self.assertEqual(sorted(x["driver"] for x in reloaded), sorted(by_driver))

        # (2) meta ↔ session/design
        self.assertEqual((meta["format"], meta["formatVersion"]), ("einmessen-filters", 1))
        self.assertEqual((meta["sampleRate"], meta["template"], meta["label"]), (sr, preset, preset))
        self.assertEqual(meta["session"], {"id": session["id"], "name": session["name"]})
        self.assertAlmostEqual(meta["latencyMaxMs"], r["latencyMaxMs"], places=9)
        self.assertTrue(meta["checks"]["cutOnlyPass"])
        self.assertEqual(sorted(m["id"] for m in meta["measurements"]), sorted(m["id"] for m in f.ok))
        self.assertEqual(meta["warnings"], r["warnings"])
        mk = [g for g in meta["gains"]["playbackMustProvide"] if g["kind"] == "makeup"]
        self.assertEqual([g["gainDb"] for g in mk], [r["makeupDb"]] if r.get("makeupDb") is not None else [])
        routing = {g["driverId"]: g for g in meta["gains"]["playbackMustProvide"] if g["kind"] == "routing"}
        self.assertEqual(sorted(routing), sorted(by_driver))
        if case == "topo_case":
            self.assertEqual(meta["routingSource"], "topology")
            names = {i["id"]: i["name"] for i in f.topo["inputs"]}
            for d, g in routing.items():
                feeds = [names[rt["input"]] for rt in f.topo["routes"] if rt["driver"] == d]
                for n in feeds:
                    self.assertIn(n, g["text"], d)
                self.assertEqual(g.get("subFeed"), "sum" if len(feeds) > 1 else None, d)
        else:
            # D-065: every output is its own full-range channel: fed by exactly one input, nothing shared or summed
            self.assertNotEqual(meta["routingSource"], "assumed-legacy", "black box must not guess a mains → sub feed")
            for d, g in routing.items():
                self.assertNotIn("the sum", g["text"], d)
                self.assertNotIn("subFeed", g, d)
            self.assertIsNone(meta["alignment"])
            self.assertNotIn('"fcHz"', files["meta.json"].decode("utf-8"))      # no crossover anywhere (BUG-079/081)

        # (3) README names every file and the facts
        for n in wavs:
            self.assertIn(n, readme)
        self.assertIn("Cut-only check: PASS", readme)
        self.assertIn(f"Sample rate: {sr} Hz", readme)
        for line in readme.splitlines():
            if line.startswith(("Latency:", "Cut-only check:", "  FIR_")):
                self.assertNotIn("drv-", line, "README names drivers, never their ids (§11.2)")

        # (4) reload → the predicted response: identical to the designed taps' prediction, close to the design curves
        params_used = r["params"]
        for pos in sorted({m["positionId"] for m in f.ok}):
            a = ed.predict_at(f.ms, params_used, r["filters"], f.cal, pos)
            b = ed.predict_at(f.ms, params_used, reloaded, f.cal, pos)
            self.assertEqual(sorted(a["inputs"]), sorted(b["inputs"]), pos)
            for k in a["inputs"]:
                for which in ("magDb6", "magDb3"):
                    self.assertTrue(np.array_equal(a["inputs"][k][which], b["inputs"][k][which]), (pos, k, which))
                self.assertEqual(a["timing"][k]["tPeakS"], b["timing"][k]["tPeakS"], (pos, k))
            design_curves = r["curves"]["predicted"][pos]
            fl = np.asarray(a["grid"]["f"], dtype=float)
            sel = (fl >= 20) & (fl <= 20000)
            for k, v in b["inputs"].items():
                dv = np.asarray(v["magDb6"], dtype=float)[sel] - np.asarray(design_curves[k], dtype=float)[sel]
                self.stats.setdefault((case, preset), []).append(float(np.max(np.abs(dv))))
                self.assertLessEqual(float(np.median(np.abs(dv))), 0.05, (pos, k))
                self.assertLessEqual(float(np.max(np.abs(dv))), 0.25, (pos, k))
        return meta

    stats = {}

    def test_topology_per_driver(self):
        for preset in ("dj", "dj-lowlatency", "live"):
            with self.subTest(preset=preset):
                self.check("topo_case", preset, "per-driver")

    def test_topology_group(self):
        self.check("topo_case", "dj", "group")

    def test_blackbox_per_driver(self):
        for preset in ("dj", "dj-lowlatency", "live"):
            with self.subTest(preset=preset):
                meta = self.check("blackbox_case", preset, "per-driver")
                self.assertTrue(any(w.startswith("full-range-default") for w in meta["warnings"]))

    def test_blackbox_group(self):
        meta = self.check("blackbox_case", "dj", "group")
        self.assertEqual(sum(len(fm["channels"]) for fm in meta["files"]), len(meta["topology"]["drivers"]))


    @unittest.expectedFailure
    def test_blackbox_feed_statement_names_outputs_not_driver_ids(self):
        """Known gap (reported 2026-12-24): without a topology the export's feed statement falls back to the filter
        role, so the README says "Feed Output 1 with drv-1". architecture §11.2: names, never driver ids. Flips to an
        unexpected success (a failure) once the design or the export carries the black box's input names."""
        p, session, r, out, files = self.chain("blackbox_case", "dj", "per-driver")
        readme = files["README.txt"].decode("utf-8")
        for line in readme.splitlines():
            if line.lstrip().startswith("- Feed "):
                self.assertNotIn("drv-", line)


class BlackboxMatchesByOutput(unittest.TestCase):
    """D-065 regression without the S2 dump: takes from a session that HAD a speaker setup carry that setup's
    driverIds; the black box (drivers synthesised per output) must match them by output, not refuse."""

    def test_foreign_driver_ids_match_by_output(self):
        c.require(c.NEW_NPZ, c.CAL)
        plain = list(c.measurements("new"))
        tagged = copy.deepcopy(plain)
        for m in tagged:
            for ch in m["channels"]:
                ch["driverId"] = f"drv-setup-{ch['out']}"
        p = c.with_cal_params(ed.preset("dj"))
        a = ed.design(plain, p, c.cal())
        b = ed.design(tagged, copy.deepcopy(p), c.cal())
        self.assertEqual([f["role"] for f in a["filters"]], [f["role"] for f in b["filters"]])
        for fa, fb in zip(a["filters"], b["filters"]):
            self.assertTrue(np.array_equal(fa["taps"], fb["taps"]), fa["role"])
        pos = a["positions"][0]
        pa = ed.predict_at(plain, a["params"], a["filters"], c.cal(), pos)
        pb = ed.predict_at(tagged, b["params"], b["filters"], c.cal(), pos)
        for k in pa["inputs"]:
            self.assertTrue(np.array_equal(pa["inputs"][k]["magDb6"], pb["inputs"][k]["magDb6"]), k)


if __name__ == "__main__":
    unittest.main()
