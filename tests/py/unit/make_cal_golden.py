#!/usr/bin/env python3
"""Generate the A21 golden for "mic calibration applied exactly once" (architecture §3.3, design-spec F-02, D-016).

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/make_cal_golden.py [OUT.json]   (default: stdout)

Python side = einmessen_design.spectra (the design's only cal code). Everything is synthetic and deterministic, so the
golden can be committed (real mic cal files are private, status.md S-4; BUG-079: no real header values here):
  cals          two cal files as text (one with a "Sens Factor" header, comma rows, irregular spacing;
                and a constant +3.000 dB one) + their parsed (f, db)
  interpolation cal(f) in dB at frequencies incl. both held edges, exact file points and mid-points (log2 f, linear dB)
  measurement   a deterministic IR (formula below, stored too) → raw |H| (rfft, nfft = len) and calibrated |H|·10^(−cal/20)
                at given bins; the JS display applyCal must map rawDb → calDb[cal] within tolDb
  design        the design's own path (spectra.spectrum: window, N = 2^18, cal after the window) at the same frequencies,
                with and without cal: Δ must equal −cal(f) exactly (the "+3 dB → −3.000 dB" hook)
"""
import json, os, sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(HERE))), "src", "design", "py"))
import einmessen_design as ed  # noqa: E402
from einmessen_design import spectra  # noqa: E402
from einmessen_design.grid import Grid  # noqa: E402

SR = 48000
TOL_DB = 0.001

CAL_TEXT = "\n".join(
    ['"Sens Factor =-2.000dB, AGain =20dB, SERNO: 0000000"'] +
    [f"{f:g}{sep}{d:.4f}" for f, d, sep in [
        (10.0, -5.7576, "\t"), (12.5, -4.9, "\t"), (20.0, -2.25, ", "), (31.7, -1.1, "\t"), (63.0, -0.4, " "),
        (125.0, -0.1, "\t"), (1000.0, 0.0, "\t"), (2500.0, 0.35, "\t"), (5000.0, 1.2, "\t"), (8000.0, 1.8, ","),
        (10000.0, 1.55, "\t"), (14000.0, 0.6, "\t"), (18000.0, -1.4, "\t"), (20000.0, -3.1, "\t")]]) + "\n"
PLUS3_TEXT = "* constant +3.000 dB (A21 exactly-once hook)\n" + "".join(
    f"{f:g}\t3.000\n" for f in (10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 24000))   # ≥ 10 rows (E-40)


def ir():
    """Deterministic test IR (float32): delayed click + two damped resonances (40 Hz, 2.5 kHz) + tilt."""
    n = 8192
    t = np.arange(n) / SR
    x = np.zeros(n)
    x[200] = 1.0
    x[201:] += 0.3 * np.exp(-t[:-201] / 0.15) * np.sin(2 * np.pi * 40 * t[:-201])
    x[201:] += 0.1 * np.exp(-t[:-201] / 0.004) * np.sin(2 * np.pi * 2500 * t[:-201])
    return x.astype(np.float32)


def main():
    cals = {"synthetic-mic": ed.parse_cal_text(CAL_TEXT), "plus3": ed.parse_cal_text(PLUS3_TEXT)}
    texts = {"synthetic-mic": CAL_TEXT, "plus3": PLUS3_TEXT}
    cf = cals["synthetic-mic"]["f"]
    mids = np.sqrt(cf[:-1] * cf[1:])
    freqs = np.unique(np.concatenate([[0.5, 1, 5, 9.9], cf, mids, [21000, 23000, 24000]]))
    interp = {k: spectra.cal_db_on(freqs, c).tolist() for k, c in cals.items()}

    y = ir()
    nfft = len(y)
    bins = np.unique(np.rint(np.geomspace(1, nfft // 2, 60)).astype(int))
    fb = bins * SR / nfft
    H = np.fft.rfft(y.astype(float), nfft)[bins]
    raw_db = 20 * np.log10(abs(H))
    meas_cal = {k: (raw_db - spectra.cal_db_on(fb, c)).tolist() for k, c in cals.items()}

    # the design's path: spectra.spectrum (window −20…+500 ms, N = 2^18, cal after the window)
    grid = Grid(262144, SR, 10, 23000, 96)
    win = ed.preset("dj")["irWindow"]
    t0 = -200 / SR                                        # click at t = 0
    X0 = spectra.spectrum(y, t0, grid, win, None)
    kd = np.rint(fb / (SR / grid.n)).astype(int)
    d_raw = 20 * np.log10(abs(X0[kd]))
    design = {"nfft": grid.n, "t0S": t0, "timeRefS": 0.0, "irWindow": win, "freqsHz": (kd * SR / grid.n).tolist(),
              "rawDb": d_raw.tolist(), "calDb": {}}
    for k, c in cals.items():
        Xc = spectra.spectrum(y, t0, grid, win, 10 ** (-spectra.cal_db_on(grid.f, c) / 20))
        design["calDb"][k] = (20 * np.log10(abs(Xc[kd]))).tolist()
        delta = np.array(design["calDb"][k]) - d_raw
        assert np.max(abs(delta + spectra.cal_db_on(kd * SR / grid.n, c))) < 1e-9, k
    assert np.max(abs(np.array(design["calDb"]["plus3"]) - d_raw + 3.0)) < 1e-9

    out = {
        "schemaVersion": 1, "kind": "a21-cal-golden", "designVersion": ed.__version__,
        "generator": "tests/py/unit/make_cal_golden.py (worker-design)",
        "rule": "H_true = H_meas * 10^(-cal(f)/20); cal linear in dB over log2 f, held constant outside the file range; "
                "rows count if >= 2 fields and the first starts with a digit; ',' is a separator",
        "tolDb": TOL_DB, "sampleRate": SR,
        "cals": {k: {"text": texts[k], "f": cals[k]["f"].tolist(), "db": cals[k]["db"].tolist()} for k in cals},
        "interpolation": {"freqsHz": freqs.tolist(), "calDb": interp},
        "measurement": {"ir": y.astype(float).tolist(), "nfft": nfft, "bins": bins.tolist(), "freqsHz": fb.tolist(),
                        "rawDb": raw_db.tolist(), "calDb": meas_cal},
        "design": design,
    }
    js = json.dumps(out, indent=1)
    if len(sys.argv) > 1:
        with open(sys.argv[1], "w", encoding="utf-8") as fh:
            fh.write(js + "\n")
    else:
        print(js)


if __name__ == "__main__":
    main()
