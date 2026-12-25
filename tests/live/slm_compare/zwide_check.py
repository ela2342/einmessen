"""E-61d (Z wide) acceptance against REW on a rig session (AE: "±0.2 dB median over Leq windows").

Input: the session log (<session>.jsonl, REW on Z Slow) and zwide_replay.mjs's output (the session's audio through the
shipped LiveCore, Z and Zwide). Window Leqs from both sides' running energy:
  REW:       E = 10^(leq/10) · elapsedTime (REW's cumulative Leq), differenced between two reads;
  einmessen: the meter's energy sum at sample n, placed at the input time of sample n − L/2 (linear-phase cal FIR).
REW's reads are put on the audio clock (analyze.clock_map) and shifted by REW's own delay, estimated from its Slow level
against einmessen's (instantaneous, cross-correlation). Also reported: the instantaneous Slow levels, aligned (both
linearly interpolated on a 20 ms grid; the page's held display adds the poll's staircase on top).

    node tests/live/slm_compare/zwide_replay.mjs tests/live/out/<session> /tmp/<session>.zwide.json
    nix develop ~/hacks/rew-api --command python3 -I tests/live/slm_compare/zwide_check.py tests/live/out/<session>.jsonl /tmp/<session>.zwide.json
"""
import json, os, sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import analyze as A  # noqa: E402

GATE_DB = 0.2


def _input_time(chunks, fs):
    """meter sample index (0-based count of samples fed) → audio time (s), through the chunk index (gaps skipped)."""
    fr = np.array([c[0] for c in chunks], float); n = np.array([c[1] for c in chunks], float)
    cum = np.concatenate([[0.0], np.cumsum(n)])

    def t(m):
        m = np.asarray(m, float)
        k = np.clip(np.searchsorted(cum, m, side="right") - 1, 0, len(fr) - 1)
        return (fr[k] + (m - cum[k])) / fs
    return t


def _stats(d):
    d = np.asarray(d, float); d = d[np.isfinite(d)]
    if not len(d):
        return None
    a = np.abs(d)
    return {"n": int(len(d)), "median": float(np.median(d)), "p10": float(np.percentile(d, 10)), "p90": float(np.percentile(d, 90)),
            "medianAbs": float(np.median(a)), "p90Abs": float(np.percentile(a, 90)), "maxAbs": float(a.max())}


def check(session_jsonl, replay_json, win_s=30.0, skip_s=30.0):
    _, meta, recs, _, _ = A.load(session_jsonl)
    with open(replay_json, encoding="utf-8") as fh:
        rp = json.load(fh)
    fs = rp["fs"]
    tmap = A.clock_map(recs, fs)
    if tmap is None:
        raise ValueError("the session has no clock records")
    rew = [r for r in recs if r.get("kind") == "rew" and r.get("ok") and r["body"].get("splWeighting") == "Z"
           and r["body"].get("filter") == "Slow" and r["body"].get("leqWeighting") == "Z"]
    if len(rew) < 10:
        raise ValueError("fewer than 10 REW reads on Z Slow / Leq Z")
    tr = np.asarray(tmap([r["wall"] for r in rew]))
    spl = np.array([r["body"]["spl"] for r in rew])
    el = np.array([r["body"]["elapsedTime"] for r in rew], float)
    er = 10 ** (np.array([r["body"]["leq"] for r in rew]) / 10) * el
    tin = _input_time(rp["chunks"], fs)
    t_lo = rp["chunks"][0][0] / fs + skip_s
    out = {"session": os.path.basename(session_jsonl), "windowS": win_s, "gateDb": GATE_DB, "offsetDb": rp["offsetDb"],
           "sessionOffsetDb": rp["sessionOffsetDb"], "series": {}}
    for w, rows in rp["series"].items():
        at = np.array([r[0] for r in rows]); lv = np.array([r[1] for r in rows])
        es = np.array([r[2] for r in rows]); nn = np.array([r[3] for r in rows], float)
        lat = rp["latency"][w]
        t_e = tin(np.maximum(nn - lat, 0))                                      # input time of the meter's newest sample
        e_spl = es * 10 ** (rp["offsetDb"] / 10)
        # REW's delay behind the input, from the Slow levels (both on the input clock). Linear interpolation, not a hold:
        # holding REW's 5 Hz reads would add ≈ 0.1 s of apparent delay (half a poll) and shift its windows by that
        grid = np.arange(max(t_lo, tr[0]), min(t_e[-1], tr[-1]), 0.02)
        lag = A.lag_s(np.interp(grid, t_e, lv), np.interp(grid, tr, spl), 0.02, 3.0) or 0.0
        inst = np.interp(grid, t_e, lv) - np.interp(grid, tr - lag, spl)
        # Leq windows between REW reads ≈ win_s apart, inside einmessen's span
        tq = tr - lag
        ok = np.flatnonzero((tq > t_lo) & (tq < t_e[-1]))
        wins, i = [], 0
        while i < len(ok):
            a = ok[i]
            j = np.searchsorted(tq, tq[a] + win_s)
            if j >= len(tq) or tq[j] > t_e[-1] or el[j] <= el[a]:
                break
            l_rew = 10 * np.log10((er[j] - er[a]) / (el[j] - el[a]))
            ea, eb = np.interp([tq[a], tq[j]], t_e, e_spl)
            l_em = 10 * np.log10((eb - ea) / ((tq[j] - tq[a]) * fs))
            wins.append({"t0": float(tq[a]), "t1": float(tq[j]), "einmessen": float(l_em), "rew": float(l_rew), "d": float(l_em - l_rew)})
            i = int(np.searchsorted(ok, j))
        st = _stats([x["d"] for x in wins])
        out["series"][w] = {"weighting": rows[-1][4], "band": rows[-1][5], "rewLagS": float(lag), "leqWindows": st,
                            "instantaneous": _stats(inst), "windows": wins,
                            "pass": None if st is None else bool(abs(st["median"]) <= GATE_DB)}
    return out


def main(argv):
    if len(argv) < 2:
        print(__doc__); return 2
    rep = check(argv[0], argv[1])
    for w, s in rep["series"].items():
        L, I = s["leqWindows"], s["instantaneous"]
        print(f"L{w}S ({s['band']}) − REW LZS: Leq {rep['windowS']:.0f} s windows n={L['n']}: median {L['median']:+.3f}, "
              f"p10…p90 {L['p10']:+.3f}…{L['p90']:+.3f}, max|Δ| {L['maxAbs']:.3f} dB"
              f" | instantaneous (REW lag {s['rewLagS']:+.2f} s removed): median {I['median']:+.3f}, median|Δ| {I['medianAbs']:.3f}, "
              f"p90|Δ| {I['p90Abs']:.3f} dB | gate ±{rep['gateDb']} dB median: {'PASS' if s['pass'] else 'FAIL'}")
    if len(argv) > 2:
        with open(argv[2], "w", encoding="utf-8") as fh:
            json.dump(rep, fh, indent=1)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
