#!/usr/bin/env python3
"""Offline analysis of one SLM comparison rig session (tests/live/out/<session>.jsonl + .f32 + .f32.jsonl).

    nix develop ~/hacks/rew-api --command python3 -I tests/live/slm_compare/analyze.py tests/live/out/<session>.jsonl

Writes <session>.aligned.csv (all series on a common 50 Hz audio-time grid) and <session>.report.{json,md}; prints the md.
Time base = the audio frame clock (s since the context started). REW reads (wall clock) are mapped onto it through the
page's per-chunk clock samples (frame ↔ arrival; the lower 5 % of the offsets = the least-delayed arrivals), so a
constant capture latency (≈ one 4096-frame chunk) remains in REW's timing figures (stated in the report).

Sources per weighting/time (A/C/Z × S/F): em_on / em_off = einmessen's LiveCore with / without the cal shape G (zero-order
hold of its emits, as a display shows them); ref_<v> = reference.py variants i / ii / iii / nocal (zero-phase, no latency);
rew = REW's meter for the weighting/filter it is set to. AE outputs: (a) readout rate, (b) BUG-103 decay events,
(c) the Z gap (steady 10 s windows vs REW, 1/3-oct spectrum from 1 Hz), (d) the A sanity check (einmessen vs REW ≤ 0.1 dB).
"""
import csv, json, os, sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import reference as R  # noqa: E402

SERIES = [w + t for w in "ACZ" for t in "SF"]
GRID_HZ = 50.0
MAIN = "iii"                                            # the headline reference: full cal, no clamp, no HP
EXPECTED_DECAY = {"S": 10 * np.log10(np.e) / 1.0, "F": 10 * np.log10(np.e) / 0.125}   # 4.34 / 34.7 dB/s
EVENT_DROP_DB, EVENT_WITHIN_S = 15.0, 0.3              # AE (b): the reference falls ≥ 15 dB within 0.3 s
WINDOW_S = 10.0                                         # AE (c): identical, time-aligned 10 s windows
STEADY_RANGE_DB = {"A": 1.0, "C": 2.0, "Z": 2.0}         # secondary filter, on the weighting's own Slow reference (AE)
REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))


def load(jsonl):
    base = jsonl[:-len(".jsonl")]
    recs = [json.loads(l) for l in R.read_text(jsonl, "utf-8").splitlines() if l.strip()]
    meta = next(r for r in recs if r.get("kind") == "meta")
    idx = [json.loads(l) for l in R.read_text(base + ".f32.jsonl", "utf-8").splitlines() if l.strip()] if os.path.exists(base + ".f32.jsonl") else []
    audio = np.fromfile(base + ".f32", dtype="<f4") if os.path.exists(base + ".f32") else np.zeros(0, np.float32)
    return base, meta, recs, idx, audio


def segments(idx):
    """Contiguous audio segments [(frame0, offset0, n)] from the chunk index (a frame jump starts a new one)."""
    segs = []
    for e in sorted(idx, key=lambda e: e["offsetSamples"]):
        if segs and segs[-1][0] + segs[-1][2] == e["frame"] and segs[-1][1] + segs[-1][2] == e["offsetSamples"]:
            segs[-1][2] += e["n"]
        else:
            segs.append([e["frame"], e["offsetSamples"], e["n"]])
    return [tuple(s) for s in segs]


def clock_map(recs, fs):
    """wall ms → audio seconds: wall = frame/fs·1000 + c, c = 5th percentile of (wall − frame/fs·1000)."""
    cl = [(r["frame"], r["wall"]) for r in recs if r.get("kind") == "clock" and r.get("wall") is not None]
    if not cl:
        return None
    fr, w = np.array(cl, dtype=float).T
    c = np.percentile(w - fr / fs * 1e3, 5)
    return lambda wall_ms: (np.asarray(wall_ms, dtype=float) - c) / 1e3


def reference_series(meta, audio, segs, cal, kinds="ACZ", variants=R.VARIANTS):
    """{f'ref_{v}_{k}{t}': (t_s, dB)} for every variant/weighting/time, f'short_{v}_{k}': the 20 ms level, + Leq per name."""
    fs = meta["fs"]
    off = meta.get("splOffsetDb") if meta.get("splOffsetDb") is not None else 0.0
    out, leq = {}, {}
    db = lambda v: 10 * np.log10(np.maximum(v, 1e-30)) + off
    for v in variants:
        for k in kinds:
            ts, acc, s_sum, s_cnt = [], {"S": [], "F": [], "short": []}, 0.0, 0
            for frame0, o0, n in segs:
                ref = R.Reference(k, fs, cal, v, hop=int(round(fs / GRID_HZ)))
                x = audio[o0:o0 + n]
                for i in range(0, len(x), 1 << 18):
                    j, ms = ref.feed(x[i:i + (1 << 18)])
                    ts.append((frame0 + j) / fs)
                    for key in acc:
                        acc[key].append(ms[key])
                j, ms = ref.flush(len(x))                                   # the recording's last seconds too
                ts.append((frame0 + j) / fs)
                for key in acc:
                    acc[key].append(ms[key])
                s_sum += ref.sum; s_cnt += ref.cnt
            t = np.concatenate(ts) if ts else np.zeros(0)
            for tw in "SF":
                out[f"ref_{v}_{k}{tw}"] = (t, db(np.concatenate(acc[tw]) if acc[tw] else np.zeros(0)))
            out[f"short_{v}_{k}"] = (t, db(np.concatenate(acc["short"]) if acc["short"] else np.zeros(0)))
            leq[f"ref_{v}_{k}"] = 10 * np.log10(s_sum / s_cnt) + off if s_cnt else None
    return out, leq


def hold(t_src, v_src, t):
    """Zero-order hold (what a display shows: the latest value) of (t_src, v_src) at t; NaN before the first sample."""
    t_src, v_src = np.asarray(t_src, float), np.asarray(v_src, float)
    if not len(t_src):
        return np.full(len(t), np.nan)
    i = np.searchsorted(t_src, t, side="right") - 1
    return np.where(i >= 0, v_src[np.clip(i, 0, None)], np.nan)


def lag_s(a, b, dt, max_s=3.0):
    """Delay of b behind a (s) from the cross-correlation of the first differences (parabolic peak refinement), over
    the span where both are defined (inner gaps interpolated; never zero-filled, which would fake a step)."""
    m = np.isfinite(a) & np.isfinite(b)
    if m.sum() < 50:
        return None
    i0, i1 = np.flatnonzero(m)[[0, -1]]
    x = np.arange(i0, i1 + 1)
    aa = np.interp(x, x[m[i0:i1 + 1]], a[i0:i1 + 1][m[i0:i1 + 1]])
    bb = np.interp(x, x[m[i0:i1 + 1]], b[i0:i1 + 1][m[i0:i1 + 1]])
    da, db = np.diff(aa), np.diff(bb)
    da = da - da.mean(); db = db - db.mean()
    K = int(max_s / dt)
    c = np.array([np.dot(da[max(0, -k):len(da) - max(0, k)], db[max(0, k):len(db) - max(0, -k)]) for k in range(-K, K + 1)])
    if not np.any(c):
        return None
    j = int(np.argmax(c))
    frac = 0.0
    if 0 < j < len(c) - 1 and (c[j - 1] - 2 * c[j] + c[j + 1]) != 0:
        frac = 0.5 * (c[j - 1] - c[j + 1]) / (c[j - 1] - 2 * c[j] + c[j + 1])
    return float((j - K + frac) * dt)


def intervals(times, values):
    """AE (a): intervals between value changes → {changesPerS, medianS, p99S, n}."""
    times, values = np.asarray(times, float), np.asarray(values, float)
    if len(times) < 3:
        return {"changesPerS": None, "medianS": None, "p99S": None, "n": 0}
    ch = np.flatnonzero(np.abs(np.diff(values)) > 1e-6) + 1
    span = times[-1] - times[0]
    iv = np.diff(times[ch]) if len(ch) > 1 else np.array([])
    return {"changesPerS": float(len(ch) / span) if span > 0 else None, "medianS": float(np.median(iv)) if len(iv) else None,
            "p99S": float(np.percentile(iv, 99)) if len(iv) else None, "n": int(len(iv))}


def find_events(t, short):
    """AE (b): indices where the 20 ms reference level is ≥ 15 dB below its value 0.3 s earlier (first of a run; ≥ 8 s apart)."""
    k = int(round(EVENT_WITHIN_S * GRID_HZ))
    ev, last = [], -1e9
    for i in range(k + int(GRID_HZ), len(t)):
        if np.isfinite(short[i]) and np.isfinite(short[i - k]) and short[i - k] - short[i] >= EVENT_DROP_DB and t[i] - last > 8.0:
            j = int(np.argmax(np.diff(short[i - k:i + 1]) < -1.0)) + i - k        # the first falling step of the drop
            ev.append(j); last = t[i]
    return ev


def event_metrics(t, i_ev, src, ref, tw):
    """Per source: slope between −3 and −23 dB below its pre-event level, onset delay vs the reference (−3 dB crossing),
    and src − ref at +0.5 s and +1 s."""
    def crossings(v):
        pre = np.nanmedian(v[max(0, i_ev - int(GRID_HZ)):max(1, i_ev - 2)])
        span = int((8.0 if tw == "S" else 2.0) * GRID_HZ)
        seg = v[max(0, i_ev - 5):i_ev + span]
        ts = t[max(0, i_ev - 5):i_ev + span]
        a, b = np.flatnonzero(seg <= pre - 3), np.flatnonzero(seg <= pre - 23)
        return pre, (ts[a[0]] if len(a) else None), (ts[b[0]] if len(b) else None)
    _, r3, _ = crossings(ref)
    pre, s3, s23 = crossings(src)
    at = lambda dt: float(src[min(len(t) - 1, i_ev + int(dt * GRID_HZ))] - ref[min(len(t) - 1, i_ev + int(dt * GRID_HZ))])
    return {"preDb": float(pre) if np.isfinite(pre) else None,
            "slopeDbPerS": float(20.0 / (s23 - s3)) if s3 is not None and s23 is not None and s23 > s3 else None,
            "onsetDelayS": float(s3 - r3) if s3 is not None and r3 is not None else None,
            "diffAt0p5sDb": at(0.5), "diffAt1sDb": at(1.0)}


def stat(d):
    d = np.asarray(d, float); d = d[np.isfinite(d)]
    if not len(d):
        return None
    return {"n": int(len(d)), "median": float(np.median(d)), "p10": float(np.percentile(d, 10)), "p90": float(np.percentile(d, 90))}


def windows(t, ref, range_db):
    """Non-overlapping 10 s windows where the reference's range is < range_db → list of index slices."""
    n = int(WINDOW_S * GRID_HZ)
    out = []
    for i in range(0, len(t) - n + 1, n):
        r = ref[i:i + n]
        if np.all(np.isfinite(r)) and r.max() - r.min() < range_db:
            out.append(slice(i, i + n))
    return out


def energy_curve(times, leq_db, n_since_start):
    """(t, E) with E = 10^(Leq/10)·n: the accumulated energy behind a running Leq (n = samples or ms since its start)."""
    times, leq_db, n = (np.asarray(x, float) for x in (times, leq_db, n_since_start))
    m = np.isfinite(times) & np.isfinite(leq_db) & np.isfinite(n) & (n > 0)
    o = np.argsort(times[m])
    return times[m][o], (10 ** (leq_db[m] / 10) * n[m])[o], n[m][o]


def window_leq(curve, edges):
    """Leq per window [edges[i], edges[i+1]) from an energy curve: ΔE/Δn between the window edges (linear in time);
    NaN where the curve doesn't cover both edges."""
    t, E, n = curve
    out = np.full(len(edges) - 1, np.nan)
    if len(t) < 2:
        return out
    Ei, ni = np.interp(edges, t, E), np.interp(edges, t, n)
    cover = (edges >= t[0]) & (edges <= t[-1])
    for i in range(len(edges) - 1):
        if cover[i] and cover[i + 1] and ni[i + 1] > ni[i]:
            out[i] = 10 * np.log10((Ei[i + 1] - Ei[i]) / (ni[i + 1] - ni[i]))
    return out


def analyze(jsonl, cal_text=None):
    base, meta, recs, idx, audio = load(jsonl)
    fs = meta["fs"]
    if cal_text is None and meta.get("calName"):
        p = os.path.join(REPO, "tests", "fixtures", "mic", meta["calName"])
        cal_text = R.read_text(p) if os.path.exists(p) else None
    cal = R.parse_cal(cal_text) if cal_text else None
    segs = segments(idx)
    refs, ref_leq = reference_series(meta, audio, segs, cal)

    em = {(g, s): ([], []) for g in ("on", "off") for s in SERIES}
    em_run = {(g, s): ([], []) for g in ("on", "off") for s in SERIES}          # (at, running Leq) for the 10 s windows
    em_leq = {}
    for r in recs:
        if r.get("kind") == "em" and r.get("level") is not None:
            key = (r.get("g", "on"), r["s"])
            if key not in em:                                           # e.g. the rig's Z wide display series (E-61d)
                continue
            em[key][0].append(r["at"]); em[key][1].append(r["level"])
            if r.get("leq") is not None:
                em_run[key][0].append(r["at"]); em_run[key][1].append(r["leq"])
            em_leq[f"{key[0]}_{key[1]}"] = r.get("leq")
    tmap = clock_map(recs, fs)
    rew = [r for r in recs if r.get("kind") == "rew" and r.get("ok") and r.get("body")]
    rew_t = tmap([r["wall"] for r in rew]) if (tmap and rew) else np.zeros(0)
    rew_by = {}
    for r, tr in zip(rew, rew_t):
        key = f"{r['body'].get('splWeighting')}{(r['body'].get('filter') or ' ')[0]}"
        rew_by.setdefault(key, ([], []))[0].append(tr); rew_by[key][1].append(r["body"]["spl"])

    t_ref = refs[f"ref_{MAIN}_AS"][0]
    t = t_ref if len(t_ref) else np.zeros(0)
    G = {"t": t}
    for name, (rt, rv) in refs.items():
        G[name] = np.interp(t, rt, rv, left=np.nan, right=np.nan) if len(rt) else np.full(len(t), np.nan)
    for (g, s), (et, ev) in em.items():
        G[f"em_{g}_{s}"] = hold(et, ev, t)
    for key, (tr, vr) in rew_by.items():
        o = np.argsort(tr)
        G[f"rew_{key}"] = hold(np.asarray(tr)[o], np.asarray(vr)[o], t)

    srcs = lambda s: [f"em_on_{s}", f"em_off_{s}"] + [f"ref_{v}_{s}" for v in R.VARIANTS] + ([f"rew_{s}"] if f"rew_{s}" in G else [])
    rs = next((r for r in recs if r.get("kind") == "rew-session"), None)
    rep = {"session": os.path.basename(base), "fs": fs, "durationS": float(len(audio) / fs), "gapsInAudio": max(0, len(segs) - 1),
           "rigVersion": meta.get("rigVersion"), "device": meta.get("device"), "calName": meta.get("calName"),
           "splOffsetDb": meta.get("splOffsetDb"), "splStatus": meta.get("splStatus"), "splWarnings": meta.get("splWarnings"),
           "rewSession": {p: (v.get("body") if v.get("ok") else v.get("error")) for p, v in ((rs or {}).get("reads") or {}).items()},
           "rewSettingsSeen": sorted(rew_by), "rewReads": len(rew),
           "rewFailures": sum(1 for r in recs if r.get("kind") == "rew" and not r.get("ok")),
           "notes": ["REW timing figures include the constant capture latency of the clock mapping (≈ one 4096-frame chunk), "
                     "and, in the onset delay, up to one poll interval (200 ms) of display hold.",
                     "The zero-phase reference spreads a sudden step by tens of ms (its LF content), so event times are ±0.1 s.",
                     "em = einmessen's LiveCore (the app's engine path) as a display shows it (latest value); ref_iii = the main reference."]}

    # (a) readout rate
    rep["readout"] = {f"em_{g}_{s}": intervals(*em[(g, s)]) for g in ("on", "off") for s in SERIES}
    for key, (tr, vr) in rew_by.items():
        o = np.argsort(tr)
        rep["readout"][f"rew_{key}"] = intervals(np.asarray(tr)[o], np.asarray(vr)[o])

    # level differences vs the main reference (steady 10 s windows of that series) + lag
    rep["levelVsRefDb"], rep["lagS"], rep["leqDb"] = {}, {}, {}
    for s in SERIES:
        ref = G[f"ref_{MAIN}_{s}"]
        W = windows(t, G[f"ref_{MAIN}_{s[0]}S"], STEADY_RANGE_DB[s[0]])  # steadiness judged on the Slow reference
        per = lambda name: stat([np.nanmedian(G[name][w] - ref[w]) for w in W])
        rep["levelVsRefDb"][s] = {"windows": len(W), **{n: per(n) for n in srcs(s) if n != f"ref_{MAIN}_{s}"}}
        rep["lagS"][s] = {n: lag_s(ref, G[n], 1 / GRID_HZ) for n in srcs(s) if n.startswith(("em_", "rew_"))}
        rep["leqDb"][s] = {"em_on": em_leq.get(f"on_{s}"), "em_off": em_leq.get(f"off_{s}"), "ref": ref_leq.get(f"ref_{MAIN}_{s[0]}")}

    # (b) BUG-103 decay events, detected on the A-weighted 20 ms reference level
    short = G[f"short_{MAIN}_A"]
    ev_idx = find_events(t, short) if len(t) else []
    rep["decay"] = {"expectedDbPerS": EXPECTED_DECAY, "events": []}
    for i_ev in ev_idx:
        e = {"t": float(t[i_ev]), "dropDb": float(short[max(0, i_ev - int(GRID_HZ * EVENT_WITHIN_S))] - np.nanmin(short[i_ev:i_ev + int(GRID_HZ)])), "series": {}}
        for s in SERIES:
            e["series"][s] = {n: event_metrics(t, i_ev, G[n], G[f"ref_{MAIN}_{s}"], s[1]) for n in srcs(s)}
        rep["decay"]["events"].append(e)

    # (c) primary (AE): Leq over identical, time-aligned 10 s windows: einmessen (from its running Leq; G on/off), the
    # reference variants (from the 20 ms energies) and REW (from its running Leq and elapsedTime), per weighting
    edges = np.arange(np.ceil((t[0] if len(t) else 0) / WINDOW_S) * WINDOW_S, (t[-1] if len(t) else 0), WINDOW_S)
    fs_ = float(fs)
    lw = {}
    first_t = (segs[0][0] / fs_) if segs else 0.0
    for (g, s), (at, lq) in em_run.items():
        if s[1] != "S" or not at:
            continue                                                       # Leq doesn't depend on S/F: use the S meter
        at = np.asarray(at, float)
        lw[f"em_{g}_{s[0]}"] = window_leq(energy_curve(at, lq, (at - first_t) * fs_), edges)
    for v in R.VARIANTS:
        for k in "ACZ":
            tt, sh = refs[f"short_{v}_{k}"]
            if len(tt):
                p = 10 ** (sh / 10)
                n = np.arange(1, len(p) + 1, dtype=float)
                lw[f"ref_{v}_{k}"] = window_leq((tt, np.cumsum(p), n), edges)
    rew_leq = {}
    for r, tr in zip(rew, rew_t):
        b = r["body"]
        if b.get("leq") is not None and b.get("elapsedTime"):
            rew_leq.setdefault(b.get("leqWeighting") or b.get("splWeighting"), ([], [], []))
            rew_leq[b.get("leqWeighting") or b.get("splWeighting")][0].append(tr)
            rew_leq[b.get("leqWeighting") or b.get("splWeighting")][1].append(b["leq"])
            rew_leq[b.get("leqWeighting") or b.get("splWeighting")][2].append(b["elapsedTime"])
    for k, (tr, lq, el) in rew_leq.items():
        lw[f"rew_{k}"] = window_leq(energy_curve(tr, lq, el), edges)
    rep["leqWindows"] = {"windowS": WINDOW_S, "count": int(max(0, len(edges) - 1)), "vsRef": {}, "vsRew": {}}
    for k in "ACZ":
        ref = lw.get(f"ref_{MAIN}_{k}")
        if ref is None:
            continue
        rep["leqWindows"]["vsRef"][k] = {n: stat(lw[n] - ref) for n in lw if n.endswith(f"_{k}") and n != f"ref_{MAIN}_{k}"}
        if f"rew_{k}" in lw:
            rv = lw[f"rew_{k}"]
            rep["leqWindows"]["vsRew"][k] = {n: stat(lw[n] - rv) for n in lw if n.endswith(f"_{k}") and n != f"rew_{k}"}

    # (c) secondary: instantaneous levels vs REW on steady windows (per weighting: its own Slow reference, A < 1 dB,
    # C/Z < 2 dB), and the 1/3-oct spectrum from 1 Hz
    rep["vsRew"] = {}
    for key in rew_by:
        if key not in SERIES:
            continue
        W = windows(t, G[f"ref_{MAIN}_{key[0]}S"], STEADY_RANGE_DB[key[0]])
        rv = G[f"rew_{key}"]
        rep["vsRew"][key] = {"windows": len(W), **{n: stat([np.nanmedian(G[n][w] - rv[w]) for w in W])
                                                   for n in srcs(key) if n != f"rew_{key}"}}
    steady_runs = []
    Wz = windows(t, G[f"ref_{MAIN}_ZS"], STEADY_RANGE_DB["Z"]) if len(t) else []
    for w in Wz:                                                          # merge adjacent windows into runs
        if steady_runs and steady_runs[-1][1] == w.start:
            steady_runs[-1][1] = w.stop
        else:
            steady_runs.append([w.start, w.stop])
    def audio_of(a, b):                                                   # grid indices → audio samples (within one segment)
        fa, fb = t[a] * fs, t[min(b, len(t) - 1)] * fs
        for frame0, o0, n in segs:
            if frame0 <= fa and fb <= frame0 + n:
                return audio[o0 + int(fa - frame0):o0 + int(fb - frame0)]
        return np.zeros(0)
    pieces = [audio_of(a, b) for a, b in steady_runs]
    pieces = [p for p in pieces if len(p) >= (1 << 19)]
    rep["spectrum"] = R.third_octave_spectrum(pieces or [audio[o0:o0 + n] for _, o0, n in segs], fs, cal,
                                              meta.get("splOffsetDb") or 0.0, nfft=1 << 19)
    if rep["spectrum"]:
        rep["spectrum"]["over"] = "steady passages" if pieces else "the whole recording (no steady passage ≥ 11 s)"

    # (d) sanity: A of einmessen vs REW
    rep["sanityA"] = {f"{k} (instantaneous)": (rep["vsRew"][k].get(f"em_on_{k}") or {}).get("median") for k in rep["vsRew"] if k[0] == "A"}
    if "A" in rep["leqWindows"]["vsRew"]:
        rep["sanityA"]["Aeq (10 s windows)"] = (rep["leqWindows"]["vsRew"]["A"].get("em_on_A") or {}).get("median")

    with open(base + ".aligned.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        cols = ["t"] + [k for k in G if k != "t"]
        w.writerow(cols)
        for i in range(len(t)):
            w.writerow([f"{G[c][i]:.3f}" if np.isfinite(G[c][i]) else "" for c in cols])
    with open(base + ".report.json", "w", encoding="utf-8") as fh:
        json.dump(rep, fh, indent=1)
    md = to_md(rep)
    with open(base + ".report.md", "w", encoding="utf-8") as fh:
        fh.write(md)
    return rep, md


def _f(x, d=2):
    return "–" if x is None or (isinstance(x, float) and not np.isfinite(x)) else f"{x:+.{d}f}"


def _cell(st):
    return "–" if not st else f"{_f(st['median'])} [{_f(st['p10'])}…{_f(st['p90'])}]"


def to_md(rep):
    rv = rep.get("rigVersion") or {}
    L = [f"# SLM comparison: {rep['session']}", "",
         f"Rig + einmessen commit {rv.get('commit')} (dirty: {rv.get('dirty')}). {rep['durationS'] / 60:.1f} min at {rep['fs']} Hz, "
         f"{rep['gapsInAudio']} audio gap(s); device {rep.get('device')}; cal {rep.get('calName')}; SPL offset {rep['splOffsetDb']} dB "
         f"({rep['splStatus']}). REW: {rep['rewReads']} reads ok / {rep['rewFailures']} failed, set to {', '.join(rep['rewSettingsSeen']) or '–'}.", "",
         "## (d) Sanity: LA einmessen − REW (should be within 0.1 dB)", ""]
    L += [f"- L{k}: {_f(v)} dB" for k, v in rep["sanityA"].items()] or ["- REW is not on A in this session."]
    lwr = rep["leqWindows"]
    L += ["", f"## (c) Leq over identical 10 s windows ({lwr['count']} windows; dB, median [p10…p90])", ""]
    for k, d in lwr["vsRew"].items():
        L.append(f"Against REW's L{k}eq:")
        L += [f"- {n} − REW: {_cell(v)}" for n, v in d.items()]
    for k, d in lwr["vsRef"].items():
        L.append(f"Against ref_iii L{k}eq: " + "; ".join(f"{n} {_cell(v)}" for n, v in d.items()))
    L += ["", "## (c, secondary) Instantaneous levels against REW on steady 10 s windows (A < 1 dB, C/Z < 2 dB range)", ""]
    for k, d in rep["vsRew"].items():
        L.append(f"L{k} ({d['windows']} windows):")
        L += [f"- {n} − REW: {_cell(v)}" for n, v in d.items() if n != "windows"]
    if rep.get("spectrum"):
        sp = rep["spectrum"]
        L += ["", f"1/3-oct spectrum of the raw audio with the full cal ({sp['over']}, {sp['averages']} averages): "
              f"total Z from 1 Hz {_f(sp['totalZFrom1HzDb'], 1)} dB; below 10 Hz {_f(sp['below10Hz']['db'], 1)} dB; "
              f"10–20 Hz {_f(sp['from10to20Hz']['db'], 1)} dB; below the cal file's first point ({sp['calFirstPointHz']} Hz) "
              f"{_f((sp['belowCalFirstPoint'] or {}).get('db'), 1)} dB.", "",
              "| fc (Hz) | " + " | ".join(f"{f:.3g}" for f in sp["fHz"]) + " |", "|---|" + "---|" * len(sp["fHz"]),
              "| dB | " + " | ".join("–" if v is None else f"{v:.1f}" for v in sp["db"]) + " |"]
    L += ["", "## Level vs the main reference (ref_iii), steady 10 s windows (dB, median [p10…p90])", ""]
    for s, d in rep["levelVsRefDb"].items():
        L.append(f"- L{s} ({d['windows']} windows): " + "; ".join(f"{n} {_cell(v)}" for n, v in d.items() if n != "windows"))
    L += ["", "## (a) Readout: intervals between value changes (median / p99 s, changes per s)", ""]
    for n, v in rep["readout"].items():
        L.append(f"- {n}: {_f(v['medianS'], 3)} / {_f(v['p99S'], 3)} s, {_f(v['changesPerS'], 1)} /s")
    L += ["", "## (b) BUG-103: decay after drops (≥ 15 dB within 0.3 s in the 20 ms reference)", "",
          f"Expected for a sudden stop: Slow {EXPECTED_DECAY['S']:.2f} dB/s, Fast {EXPECTED_DECAY['F']:.1f} dB/s. "
          f"{len(rep['decay']['events'])} event(s).", ""]
    for e in rep["decay"]["events"][:12]:
        L.append(f"Event at {e['t']:.1f} s (drop {e['dropDb']:.1f} dB):")
        for s in ("AS", "AF", "ZS"):
            for n, m in e["series"][s].items():
                L.append(f"- L{s} {n}: slope {_f(m['slopeDbPerS'], 2)} dB/s, onset {_f(m['onsetDelayS'], 2)} s, "
                         f"Δ@0.5 s {_f(m['diffAt0p5sDb'], 1)} dB, Δ@1 s {_f(m['diffAt1sDb'], 1)} dB")
    L += ["", "## Lag behind ref_iii (s, cross-correlation of the level traces)", ""]
    for s, d in rep["lagS"].items():
        L.append(f"- L{s}: " + ", ".join(f"{n} {_f(v)}" for n, v in d.items()))
    L += ["", "## Leq over the run (dB)", ""]
    for s, d in rep["leqDb"].items():
        L.append(f"- L{s}eq: einmessen {_f(d['em_on'], 1)} (G off {_f(d['em_off'], 1)}), ref {_f(d['ref'], 1)}")
    L += [""] + [f"_{n}_" for n in rep["notes"]] + [""]
    return "\n".join(L)


if __name__ == "__main__":
    print(analyze(sys.argv[1])[1])
