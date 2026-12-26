"""BUG-106 / E-61d (AE, engine-spec v1.124): the candidate-cost table A–E of tests/live/slm_compare/z_candidates.py,
reproduced within 0.05 dB, plus the emulated einmessen G checked against einmessen's REAL code (LiveCore LZeq through the
shipped cal-shape filter) on scenarios D and E. Self-contained (the committed mic fixture, synthetic spectra, node).

    nix develop ~/hacks/rew-api --command python3 -I tests/py/test_z_candidates.py -v
"""
import json, os, shutil, subprocess, sys, tempfile, unittest

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(REPO, "tests", "live", "slm_compare"))
import z_candidates as Z  # noqa: E402

CAL = os.path.join(REPO, "tests", "fixtures", "mic", "7161942.txt")
# the table reported to the AE (2026-12-25): einmessen−IEC | cost HP | clamp | hold | all three removed (dB)
TABLE = {"A": (-0.07, 0.02, 0.00, 0.00, 0.02), "B": (-0.27, 0.24, 0.00, 0.00, 0.24), "C": (-0.43, 0.42, 0.00, 0.00, 0.42),
         "D": (-0.13, 1.96, 0.00, 0.14, 4.35), "E": (-0.45, 0.48, 0.00, 0.00, 0.51)}
KEYS = ("einmessen_minus_IEC", "cost_HP", "cost_clamp", "cost_hold", "all_three_removed")


def node():
    n = shutil.which("node")
    return [n] if n else ["nix", "shell", "nixpkgs#nodejs", "--command", "node"]


class Table(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.m = Z.Model(CAL)

    def test_mic_model(self):
        self.assertAlmostEqual(self.m.f0, 10.054, places=3)
        self.assertAlmostEqual(self.m.d0, -5.75, delta=0.01)
        self.assertAlmostEqual(self.m.fc_mic, 13.0, delta=0.1)

    def test_table_A_to_E(self):
        for k, want in TABLE.items():
            r = self.m.scenario(k)
            for key, w in zip(KEYS, want):
                self.assertAlmostEqual(r[key], w, delta=0.05, msg=(k, key))
        self.assertGreater(self.m.scenario("D")["share_below_10Hz"], 0.6)

    def test_reading(self):
        """The conclusion the table supports: ≤ 0.5 dB vs IEC in every case; the clamp never acts with this file."""
        for k in TABLE:
            r = self.m.scenario(k)
            self.assertLess(abs(r["einmessen_minus_IEC"]), 0.5, k)
            self.assertLess(abs(r["cost_clamp"]), 1e-9, k)


class AgainstEinmessenCode(unittest.TestCase):
    """The emulated G (z_candidates.Model.g_db) equals what einmessen's shipped LiveCore + cal-shape filter computes."""

    def test_lzeq_matches_the_code(self):
        m = Z.Model(CAL)
        fs, n = 48000, 48000 * 60
        fk = np.fft.rfftfreq(n, 1 / fs)
        d = tempfile.mkdtemp(prefix="zcand-")
        try:
            for key in ("D", "E"):
                psd_mic = Z.SCENARIOS[key][1]() + m.m_db
                p = 10 ** (np.interp(np.log10(np.maximum(fk, 0.5)), np.log10(Z.F), psd_mic) / 10); p[0] = 0
                x = np.fft.irfft(np.sqrt(p) * np.exp(2j * np.pi * np.random.default_rng(5).random(len(fk))), n)
                x *= 0.02 / np.sqrt(np.mean(x ** 2))
                gb = 10 ** (np.interp(np.log10(np.maximum(fk, 0.5)), np.log10(Z.F), m.g_db()) / 10)
                want = 10 * np.log10((p / p.sum() * 0.02 ** 2 * gb).sum())
                xp = os.path.join(d, f"{key}.f32"); x.astype("<f4").tofile(xp)
                js = os.path.join(d, "run.mjs")
                with open(js, "w") as fh:
                    fh.write(f"""
import {{ readFileSync }} from 'node:fs';
import {{ LiveCore }} from '{REPO}/src/engine/live/live.js';
import {{ parseMicCal }} from '{REPO}/src/engine/cal.js';
const b = readFileSync('{xp}'), x = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
let last = null; const core = new LiveCore({{ fs: {fs}, emit: (id, e) => {{ last = e; }} }});
core.subscribe('z', {{ layer: 'slm', weighting: 'Z', timeWeighting: 'S' }});
core.setMicCal(parseMicCal(readFileSync('{CAL}', 'latin1'), 'c'));
for (let f = 0; f < x.length; f += 4096) core.push(f, x.subarray(f, Math.min(x.length, f + 4096)));
console.log(JSON.stringify({{ leqDbfs: last.leqDbfs }}));
""")
                r = subprocess.run(node() + [js], capture_output=True, text=True, stdin=subprocess.DEVNULL)
                self.assertEqual(r.returncode, 0, r.stderr[-1500:])
                got = json.loads(r.stdout.strip().splitlines()[-1])["leqDbfs"]
                self.assertAlmostEqual(got, want, delta=0.1, msg=key)
        finally:
            shutil.rmtree(d, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
