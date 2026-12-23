#!/usr/bin/env python3
"""US-004 offline comparison report: einmessen design vs rew-api (design_fir.py and the FIR_EA*/FIR_EA0* WAVs in use).

    nix develop ~/hacks/rew-api --command python3 -I -B tests/tools/us004_report.py < /dev/null

Writes tests/reports/us004-offline-comparison.md (regenerable; also run by tests/py/validation/test_us004_report.py inside
`node tests/run.js py`). Inputs are the QE fixtures (tests/fixtures/make_fixtures.py) and, if present, the D-PAR native
reference (tests/fixtures/rew/parity). Tolerances: test-plan D-GOLD-EA/EA0, D-WIN (METHOD §9), D-CUT, AE sign-off 2026-12-22.
Every row states value, tolerance and verdict; the exit code is 1 if any row fails.
"""
import datetime, os, platform, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(TESTS, "py")); sys.path.insert(0, os.path.join(TESTS, "py", "validation"))
import helpers                    # noqa: E402
import test_rew_regression as R   # noqa: E402

OUT = os.path.join(TESTS, "reports", "us004-offline-comparison.md")
N, SR = 1 << 18, 48000
rows, fails = [], []


def row(variant, what, value, tol, ok, unit=""):
    rows.append((variant, what, value, tol, "pass" if ok else "**FAIL**", unit))
    if not ok:
        fails.append(f"{variant} {what}")


def fmt(v):
    if isinstance(v, str):
        return v
    if isinstance(v, (int, np.integer)) and not isinstance(v, bool):
        return str(int(v))
    if v == 0:
        return "0"
    return f"{v:.3g}" if abs(v) < 1e-3 or abs(v) >= 1e4 else f"{v:.4f}"


def taps(res):
    return {f["role"]: np.asarray(f["taps"], dtype=float) for f in res["filters"]}


def main():
    f = np.fft.rfftfreq(N, 1 / SR)
    for v, preset in R.VARIANTS.items():
        res, (g, gj) = R.result(v), R.golden(v)
        t, w = taps(res), R.reference_wavs(v)
        for ch in ("L", "R", "Sub"):
            d = float(np.max(np.abs(t[ch] - w[ch])) / np.max(np.abs(w[ch])))
            row(v, f"{ch} taps vs rew-api WAV in use (max abs diff / peak)", d, "≤ 1e-6", d <= 1e-6)
            d = float(np.max(np.abs(t[ch] - g[f"fir_{ch}"])) / np.max(np.abs(g[f"fir_{ch}"])))
            row(v, f"{ch} taps vs design_fir.py float64 (max abs diff / peak)", d, "≤ 1e-6", d <= 1e-6)
            row(v, f"{ch} filter length", len(t[ch]), str(len(w[ch])), len(t[ch]) == len(w[ch]), "taps")
        pre = res["filters"][0]["preDelaySamples"]
        row(v, "pre-delay (latency)", pre / SR * 1e3, f"{gj['pre'] * 1e3:g}", pre == round(gj["pre"] * SR), "ms")
        row(v, "sub delay", res["alignment"]["subDelaySamples"], str(gj["delay"]), res["alignment"]["subDelaySamples"] == gj["delay"], "samples")
        row(v, "sub polarity", res["alignment"]["polarity"], str(gj["pol"]), res["alignment"]["polarity"] == gj["pol"])
        dl = abs(res["level"]["targetLevelDb"] - gj["L0"])
        row(v, "target level L0 (|Δ|)", dl, "≤ 0.001", dl <= 0.001, "dB")
        fl = np.asarray(res["grid"]["f"], dtype=float)
        sel = (fl >= 20) & (fl <= 20000)
        for ch in ("L", "R", "Sub"):
            for key, gkey, label in (("measured", "M", "spatial average M"), ("correction", "C", "correction C")):
                d = float(np.max(np.abs(np.asarray(res["curves"][key][ch], dtype=float)[sel] - g[f"{gkey}_{ch}"][sel])))
                row(v, f"{ch} {label} vs design_fir.py, 20 Hz–20 kHz (max |Δ|)", d, "≤ 1e-4 (float32 curves)", d <= 1e-4, "dB")
        d = float(np.max(np.abs(np.asarray(res["curves"]["target"], dtype=float)[sel] - g["T"][sel])))
        row(v, "target curve T vs design_fir.py (max |Δ|)", d, "≤ 1e-4", d <= 1e-4, "dB")
        nfft = 1 << 20
        for ch, h in t.items():
            gmax = float(20 * np.log10(np.max(np.abs(np.fft.rfft(h, nfft)))))
            row(v, f"{ch} max gain of exported taps, 0–24 kHz (cut only)", gmax, "≤ 0.0", gmax <= 0.0, "dB")
        if v == "EA":
            lim = {"L": (0.02, 0.1), "R": (0.02, 0.1), "Sub": (0.09, 1.3)}
            for ch, h in t.items():
                H = g[f"H_{ch}"]
                Hw = np.fft.rfft(h, N) * np.exp(2j * np.pi * f * pre / SR)
                m = (f >= 28) & (f <= 20000) & (np.abs(H) > np.max(np.abs(H)) * 10 ** (-40 / 20))
                dm = float(np.max(np.abs(20 * np.log10(np.abs(Hw[m]) / np.abs(H[m])))))
                dp = float(np.max(np.abs(np.degrees(np.angle(Hw[m] / H[m])))))
                row(v, f"{ch} FIR vs ideal, 28 Hz–20 kHz, magnitude", dm, f"≤ {lim[ch][0]}", dm <= lim[ch][0], "dB")
                row(v, f"{ch} FIR vs ideal, 28 Hz–20 kHz, phase", dp, f"≤ {lim[ch][1]}", dp <= lim[ch][1], "°")
        mk = res.get("makeupDb")
        row(v, "make-up proposal (METHOD §10 hand-chosen gain 7.5 dB)", mk, "7.5", mk == 7.5, "dB")

    par = helpers.rew_path("parity", "EA.json")
    parity = "D-PAR (Pyodide vs native): last browser run 2026-12-22, float64 taps max |Δ|/peak ≤ 5.9e-16, dip and level masks identical " \
             "(0 of 1073 points differ), delay/polarity/L0 identical. Native reference: tests/fixtures/rew/parity/ " + \
             ("(present)." if os.path.exists(par) else "(not generated on this machine).")
    import scipy
    now = datetime.datetime.now().astimezone().isoformat(timespec="seconds")
    lines = [
        "# US-004 offline comparison: einmessen vs rew-api",
        "",
        f"Generated {now} by `tests/tools/us004_report.py` (regenerate: `node tests/run.js py`, or run the script directly).",
        f"Environment: CPython {platform.python_version()}, numpy {np.__version__}, scipy {scipy.__version__}.",
        "",
        "**Inputs:** rew-api `design/irs.npz` (new seat, 7 positions) with the roll-off model from `design/old_position_1/irs.npz` (8 positions),",
        "UMIK-1 cal `7161942.txt`; einmessen presets `dj` (= EA) and `dj-lowlatency` (= EA0). **References:** rew-api `scripts/design_fir.py`",
        "re-run in-process (float64, `tests/fixtures/rew/golden_*.npz`) and the float32 WAVs in use (`design/FIR_EA*_{Tops,Sub}.wav`, read with scipy).",
        "",
        f"**Result: {'all rows pass' if not fails else str(len(fails)) + ' row(s) FAIL: ' + ', '.join(fails)}** ({len(rows)} checks).",
        "",
        "| Variant | Check | Value | Tolerance | Unit | Verdict |",
        "|---|---|---|---|---|---|",
    ]
    for v, what, val, tol, verdict, unit in rows:
        lines.append(f"| {v} | {what} | {fmt(val)} | {tol} | {unit} | {verdict} |")
    lines += ["", parity, "",
              "Not in this report: the live comparison against a REW measurement (US-004 AC 3), which needs the owner (REW measurement + mic placement).", ""]
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines))
    print(f"wrote {OUT}: {len(rows)} checks, {len(fails)} failed")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
