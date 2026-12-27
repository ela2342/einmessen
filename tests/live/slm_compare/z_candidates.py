#!/usr/bin/env python3
"""BUG-106 / E-61d: what each element of einmessen's E-61a Z band costs in LZ versus the IEC reference, on synthetic room
spectra with LF content (team-lead/AE 2026-12-25; a test tool, not a product feature). Exact frequency-domain integration.

    nix develop ~/hacks/rew-api --command python3 -I tests/live/slm_compare/z_candidates.py [cal file]   # prints JSON

Model: capsule pressure PSD S(f) → mic response M(f) (the cal file within its range; below its first point a 2nd-order
high-pass fitted to the file's edge, since a real UMIK keeps rolling off) → correction G(f) → Z.
einmessen (E-61a, calshape.js calShapeDb): G = −clamp(cal(f) − cal(1 kHz), ±12 dB) with cal held below the file's first
point, × LR4 HP 10 Hz × Butterworth-4 LP 20 kHz. Variants remove one element at a time:
  HP     without the LR4 10 Hz high-pass (the LP stays)   → the HP's cost
  clamp  without the ±12 dB clamp                         → the clamp's cost
  hold   the true inverse of M below the file's range      → the hold's cost (capped at +30 dB)
IEC reference: the capsule level, flat 10 Hz–20 kHz (the Z band, ideal edges); for comparison also flat from 1 Hz.
"""
import json, sys

import numpy as np

DEFAULT_CAL = "tests/fixtures/mic/7161942.txt"
F = np.geomspace(0.5, 24000, 200000)                    # a dense log grid; ∫ PSD df as Σ PSD·Δf
DF = np.gradient(F)


def parse_cal(path):
    rows = []
    with open(path, encoding="latin-1") as fh:
        lines = fh.read().splitlines()
    for line in lines:
        p = line.replace(",", " ").split()
        try:
            rows.append((float(p[0]), float(p[1])))
        except (ValueError, IndexError):
            pass
    a = np.array(sorted(rows))
    return a[:, 0], a[:, 1]


def hp2_db(x, fc):
    r = (np.asarray(x, float) / fc) ** 2
    return 20 * np.log10(r / np.sqrt((1 - r) ** 2 + 2 * r))


def lr4_hp_db(x, fc=10.0):
    r = (np.asarray(x, float) / fc) ** 4
    return 20 * np.log10(r / (1 + r))


def band(lo_hz, hi_hz):
    return np.where((F >= lo_hz) & (F <= hi_hz), 0.0, -400.0)


def pink(lo_hz=20.0, hi_hz=20000.0):
    return -10 * np.log10(F) + band(lo_hz, hi_hz)


def add(*dbs):
    return 10 * np.log10(sum(10 ** (d / 10) for d in dbs))


def rumble(f1, f2, above_pink_db):
    """band-limited noise f1–f2 Hz, its density above the pink density at the band's centre by above_pink_db."""
    return (-10 * np.log10(np.sqrt(f1 * f2)) + above_pink_db) + band(f1, f2)


SCENARIOS = {
    "A": ("pink 20 Hz–20 kHz (control)", lambda: pink()),
    "B": ("pink + rumble 15–30 Hz +10 dB", lambda: add(pink(), rumble(15, 30, 10))),
    "C": ("pink + rumble 15–30 Hz +20 dB", lambda: add(pink(), rumble(15, 30, 20))),
    "D": ("C + infrasound 3–10 Hz +20 dB", lambda: add(pink(), rumble(15, 30, 20), rumble(3, 10, 20))),
    "E": ("quiet room: LF-heavy (−9 dB/oct from 15 Hz) + rumble 18–25 Hz +15 dB",
          lambda: add(-30 * np.log10(np.maximum(F, 15)) + band(5, 20000), rumble(18, 25, 15) - 20)),
}


class Model:
    def __init__(self, cal_path=DEFAULT_CAL):
        cf, cd = parse_cal(cal_path)
        self.cal_held = np.interp(np.log10(F), np.log10(cf), cd)          # held below/above the file's range
        self.c1k = float(np.interp(3.0, np.log10(cf), cd))
        self.f0, self.d0 = float(cf[0]), float(cd[0] - self.c1k)
        lo, hi = 1.0, 100.0                                                 # fit HP2(f0, fc) = cal(f0) − cal(1 kHz)
        for _ in range(80):
            mid = np.sqrt(lo * hi)
            lo, hi = (mid, hi) if hp2_db([self.f0], mid)[0] > self.d0 else (lo, mid)
        self.fc_mic = float(np.sqrt(lo * hi))
        self.m_db = np.where(F < self.f0, self.d0 + hp2_db(F, self.fc_mic) - hp2_db([self.f0], self.fc_mic)[0],
                             self.cal_held - self.c1k)                      # the mic's response re 1 kHz
        self.lp_db = -10 * np.log10(1 + (F / 20000.0) ** 8)

    def g_db(self, clamp=True, hold=True, hp=True):
        rel = (self.cal_held - self.c1k) if hold else self.m_db
        g = -np.clip(rel, -12, 12) if clamp else -rel
        if not hold:
            g = np.minimum(g, 30.0)
        return g + (lr4_hp_db(F) if hp else 0) + self.lp_db

    @staticmethod
    def level(psd_db, h_db):
        return 10 * np.log10(np.sum(10 ** ((psd_db + h_db) / 10) * DF))

    def scenario(self, key):
        s = SCENARIOS[key][1]()
        mic = s + self.m_db
        em = self.level(mic, self.g_db())
        ref = self.level(s, band(10, 20000))
        all1 = self.level(s, band(1, 20000))
        return {"name": SCENARIOS[key][0], "einmessen_minus_IEC": em - ref,
                "cost_HP": self.level(mic, self.g_db(hp=False)) - em,
                "cost_clamp": self.level(mic, self.g_db(clamp=False)) - em,
                "cost_hold": self.level(mic, self.g_db(hold=False)) - em,
                "all_three_removed": self.level(mic, self.g_db(clamp=False, hold=False, hp=False)) - em,
                "share_below_10Hz": float(10 ** ((self.level(s, band(0.5, 10)) - all1) / 10)),
                "share_10_20Hz": float(10 ** ((self.level(s, band(10, 20)) - all1) / 10))}


def main():
    m = Model(sys.argv[1] if len(sys.argv) > 1 else DEFAULT_CAL)
    print(json.dumps({"calFirstHz": m.f0, "calFirstDbRe1k": m.d0, "micHpFitHz": m.fc_mic,
                      "scenarios": {k: m.scenario(k) for k in SCENARIOS}}, indent=1))


if __name__ == "__main__":
    main()
