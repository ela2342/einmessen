"""QE: independent parsers on src/store artifacts (P-WAV, P-ZIP, P-LONG, P-META; architecture A11/A12).
Artifacts are written by tests/sim/store-artifacts.test.js (sim tier, runs before py in `node tests/run.js all`)."""
import io, json, os, unittest, warnings, zipfile
import numpy as np
import helpers

U3 = os.path.join(helpers.TESTS, "reports", "u3")


def need(name):
    p = os.path.join(U3, name)
    if not os.path.exists(p):
        raise unittest.SkipTest(f"artifact missing: {os.path.relpath(p, helpers.REPO)} (run `node tests/run.js sim` first)")
    return p


def f32(name):
    return np.fromfile(need(name), dtype="<f4")


def read_wav(src):
    from scipy.io import wavfile
    with warnings.catch_warnings():
        warnings.simplefilter("error")          # any scipy warning (odd chunk, unknown format) is a failure
        sr, a = wavfile.read(src)
    return sr, a.reshape(len(a), -1)


def read_bytes(path):
    with open(path, "rb") as fh:
        return fh.read()


def header(path_or_bytes):
    b = read_bytes(path_or_bytes) if isinstance(path_or_bytes, str) else path_or_bytes
    assert b[:4] == b"RIFF" and b[8:12] == b"WAVE"
    riff = int.from_bytes(b[4:8], "little")
    i, ch = 12, {}
    while i + 8 <= len(b):
        cid, size = b[i:i + 4].decode("ascii"), int.from_bytes(b[i + 4:i + 8], "little")
        ch[cid] = b[i + 8:i + 8 + size]; i += 8 + size + (size & 1)
    fmt = ch["fmt "]
    return dict(riff=riff, total=len(b), tag=int.from_bytes(fmt[0:2], "little"), nch=int.from_bytes(fmt[2:4], "little"),
                sr=int.from_bytes(fmt[4:8], "little"), byterate=int.from_bytes(fmt[8:12], "little"),
                align=int.from_bytes(fmt[12:14], "little"), bits=int.from_bytes(fmt[14:16], "little"),
                fact=int.from_bytes(ch["fact"][:4], "little") if "fact" in ch else None, data=len(ch["data"]))


class Wav(unittest.TestCase):
    def check_header(self, h, nch, frames):
        self.assertEqual((h["tag"], h["nch"], h["sr"], h["bits"]), (3, nch, 48000, 32))
        self.assertEqual(h["byterate"], 48000 * nch * 4); self.assertEqual(h["align"], nch * 4)
        self.assertEqual(h["data"], frames * nch * 4); self.assertEqual(h["riff"], h["total"] - 8)
        if h["fact"] is not None:
            self.assertEqual(h["fact"], frames)

    def test_ea_tops_sub_bit_identical(self):
        sr, a = read_wav(need("EA_Tops.wav"))
        self.assertEqual(sr, 48000); self.assertEqual(a.dtype, np.float32); self.assertEqual(a.shape, (57600, 2))
        np.testing.assert_array_equal(a[:, 0], f32("EA_L.f32")); np.testing.assert_array_equal(a[:, 1], f32("EA_R.f32"))
        self.check_header(header(need("EA_Tops.wav")), 2, 57600)
        sr, s = read_wav(need("EA_Sub.wav"))
        np.testing.assert_array_equal(s[:, 0], f32("EA_Sub.f32")); self.check_header(header(need("EA_Sub.wav")), 1, 57600)
        # and against the rew-api originals (same taps, written by a different writer)
        sr, ref = read_wav(helpers.require_rew("ref", "FIR_EA_Tops.wav"))
        np.testing.assert_array_equal(a, ref)

    def test_long_and_tiny(self):
        sr, a = read_wav(need("long_mono.wav"))
        self.assertEqual(a.shape, (1 << 17, 1)); np.testing.assert_array_equal(a[:, 0], f32("long_mono.f32"))
        self.check_header(header(need("long_mono.wav")), 1, 1 << 17)
        sr, t = read_wav(need("tiny_3ch.wav"))
        np.testing.assert_array_equal(t, np.array([[0.5, -0.25, 0.0]], dtype=np.float32))


class Zip(unittest.TestCase):
    def test_misc_zip(self):
        with zipfile.ZipFile(need("misc.zip")) as z:
            self.assertIsNone(z.testzip(), "CRC mismatch")
            self.assertEqual(sorted(z.namelist()), ["a/bin.f32", "empty.bin", "text.txt"])
            self.assertEqual(np.frombuffer(z.read("a/bin.f32"), dtype="<f4").tobytes(), f32("misc_bin.f32").tobytes())
            self.assertEqual(z.read("text.txt"), read_bytes(need("misc_text.txt")))
            self.assertEqual(z.read("empty.bin"), b"")

    def test_filter_zip(self):
        exp = helpers.read_json(need("EA_filters_expected.json"))
        with zipfile.ZipFile(need("EA_filters.zip")) as z:
            self.assertIsNone(z.testzip(), "CRC mismatch")
            names = z.namelist()
            self.assertEqual(sorted(names), sorted(exp["files"]))
            self.assertIn("meta.json", names)
            wavs = [n for n in names if n.endswith(".wav")]
            self.assertEqual(sorted(wavs), ["FIR_EA_Sub.wav", "FIR_EA_Tops.wav"])
            sr, a = read_wav(io.BytesIO(z.read("FIR_EA_Tops.wav")))
            np.testing.assert_array_equal(a[:, 0], f32("EA_L.f32")); np.testing.assert_array_equal(a[:, 1], f32("EA_R.f32"))
            sr, s = read_wav(io.BytesIO(z.read("FIR_EA_Sub.wav")))
            np.testing.assert_array_equal(s[:, 0], f32("EA_Sub.f32"))
            meta = json.loads(z.read("meta.json"))
            print("\n  meta.json keys:", sorted(meta.keys()))
            text = json.dumps(meta)
            self.assertIn("500", text, "latency 500 ms should appear in meta.json (A12)")


if __name__ == "__main__":
    unittest.main()


class Rates(unittest.TestCase):
    """US-005 AC 3/6 at 44.1 and 96 kHz (D-035): WAV header rate, meta.sampleRate, taps bit-identical, cut-only up to fs/2."""

    def test_rates(self):
        for fs in (44100, 96000):
            with zipfile.ZipFile(need(f"rate_{fs}.zip")) as z:
                self.assertIsNone(z.testzip())
                meta = json.loads(z.read("meta.json"))
                self.assertEqual(meta["sampleRate"], fs)
                self.assertTrue(all(f["sampleRate"] == fs for f in meta["files"]))
                wavs = sorted(n for n in z.namelist() if n.endswith(".wav"))
                self.assertEqual(wavs, [f"FIR_R{fs}_Sub.wav", f"FIR_R{fs}_Tops.wav"])
                h = header(z.read(f"FIR_R{fs}_Tops.wav"))
                self.assertEqual((h["sr"], h["nch"], h["tag"], h["bits"]), (fs, 2, 3, 32))
                self.assertEqual(h["byterate"], fs * 2 * 4)
                sr, a = read_wav(io.BytesIO(z.read(f"FIR_R{fs}_Tops.wav")))
                self.assertEqual(sr, fs)
                np.testing.assert_array_equal(a[:, 0], f32(f"rate_{fs}_L.f32")); np.testing.assert_array_equal(a[:, 1], f32(f"rate_{fs}_R.f32"))
                sr, s = read_wav(io.BytesIO(z.read(f"FIR_R{fs}_Sub.wav")))
                np.testing.assert_array_equal(s[:, 0], f32(f"rate_{fs}_Sub.f32"))
                for col in (a[:, 0], a[:, 1], s[:, 0]):
                    n = 1 << int(np.ceil(np.log2(8 * len(col))))
                    g = 20 * np.log10(np.max(np.abs(np.fft.rfft(col.astype(float), n))))   # 0 … fs/2
                    self.assertLessEqual(g, 0.0, f"{fs} Hz: max gain {g:.4f} dB")
