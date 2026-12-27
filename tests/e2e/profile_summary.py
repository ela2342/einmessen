"""Summarise a Chromium performance trace from profile_wrap.py (BUG-095): the page main thread's long tasks with the functions
that ran in them (function, file:line, ms, from the sampling profiler), and the gate heartbeat send gaps (the
performance.mark('einmessen-hb') the wrapper adds) lined up with those tasks.

    python3 -I tests/e2e/profile_summary.py trace.json.gz [min_ms]

summarise(trace, min_ms, rate) → {"text": …, "json": …}; the wrapper calls it, this CLI re-reads a saved trace.
"""
import bisect, gzip, json, sys
from collections import defaultdict

HB = "einmessen-hb"
TARGET_P99_MS = 120                                                   # BUG-095: heartbeat send gaps p99 < 120 ms on the runner
GATE_TRIP_MS = 200                                                    # the gate's trip (gate-constants.js)


def _events(trace):
    return trace.get("traceEvents", []) if isinstance(trace, dict) else trace


def _pct(xs, p):
    if not xs:
        return None
    s = sorted(xs)
    return s[min(len(s) - 1, int(round(p / 100 * (len(s) - 1))))]


def _frame(cf):
    url = cf.get("url") or ""
    short = url.split("/src/", 1)[1] if "/src/" in url else url.rsplit("/", 1)[-1]
    name = cf.get("functionName") or "(anonymous)"
    return f"{name} {('src/' if '/src/' in url else '') + short}:{cf.get('lineNumber', -1) + 1}" if url else name


def _samples(ev, pid, tid):
    """→ sorted [(ts_us, weight_us, [frame labels leaf→root], app_frame or None)] for the profile of (pid, tid)."""
    ids = {e.get("id") for e in ev if e.get("name") == "Profile" and e.get("pid") == pid and e.get("tid") == tid}
    start = {e.get("id"): e["args"]["data"].get("startTime") for e in ev if e.get("name") == "Profile" and e.get("id") in ids}
    nodes, parent, out = {}, {}, []
    t = {i: start[i] for i in ids}
    for e in sorted((e for e in ev if e.get("name") == "ProfileChunk" and e.get("id") in ids), key=lambda e: e.get("ts", 0)):
        d = e["args"]["data"]; cp = d.get("cpuProfile", {})
        for n in cp.get("nodes", []) or []:
            nodes[n["id"]] = n.get("callFrame", {})
            if "parent" in n:
                parent[n["id"]] = n["parent"]
        for sid, dt in zip(cp.get("samples", []) or [], d.get("timeDeltas", []) or []):
            t[e["id"]] = (t[e["id"]] or 0) + dt
            stack, n = [], sid
            while n is not None and n in nodes:
                stack.append(nodes[n]); n = parent.get(n)
            app = next((_frame(cf) for cf in stack if "/src/" in (cf.get("url") or "")), None)
            src = [_frame(cf).split(" ", 1)[0] + " " + _frame(cf).split(" ", 1)[1].replace("src/", "") for cf in reversed(stack)
                   if "/src/" in (cf.get("url") or "")]
            out.append([t[e["id"]], 0, [_frame(cf) for cf in stack], app, " > ".join(src if len(src) <= 5 else src[:2] + ["…"] + src[-3:]) if src else None])
    out.sort(key=lambda s: s[0])
    for i in range(len(out) - 1):
        out[i][1] = out[i + 1][0] - out[i][0]
    return out


def summarise(trace, min_ms=100, rate=None):
    ev = _events(trace)
    marks = [e for e in ev if e.get("name") == HB and "user_timing" in (e.get("cat") or "")]
    if marks:
        pid, tid = marks[0]["pid"], marks[0]["tid"]
    else:                                                             # no gate worklet (the sim adapter): the busiest renderer main thread
        mains = {(e["pid"], e["tid"]) for e in ev if e.get("ph") == "M" and e.get("name") == "thread_name"
                 and (e.get("args") or {}).get("name") == "CrRendererMain"}
        busy = defaultdict(float)
        for e in ev:
            if e.get("ph") == "X" and e.get("name") == "RunTask" and (e.get("pid"), e.get("tid")) in mains:
                busy[(e["pid"], e["tid"])] += e.get("dur", 0)
        if not busy:
            return {"text": "INFO  profile: no renderer main thread in the trace\n", "json": {"error": "no renderer main thread"}}
        pid, tid = max(busy, key=busy.get)
    hb = sorted({e["ts"] for e in marks if e["pid"] == pid})
    t0 = hb[0] if hb else min(e["ts"] for e in ev if e.get("pid") == pid and e.get("tid") == tid and e.get("ts"))
    gaps = [(hb[i] - hb[i - 1]) / 1000 for i in range(1, len(hb))]
    # the trace events on the main thread, for the native part of a task (layout, style, paint, GC, compile …)
    own = sorted(((e["ts"], e.get("dur", 0), e.get("name")) for e in ev
                  if e.get("ph") == "X" and e.get("pid") == pid and e.get("tid") == tid and e.get("dur")), key=lambda t: (t[0], -t[1]))
    own_ts = [o[0] for o in own]

    def native(a, b):
        """→ the task's direct sub-events by name (ms), excluding the RunTask wrappers; nested ones are not double counted."""
        out, end = defaultdict(float), a
        for ts, dur, name in own[bisect.bisect_left(own_ts, a):bisect.bisect_right(own_ts, b)]:
            if name in ("RunTask", "ThreadControllerImpl::RunTask") or ts < end:
                continue
            out[name] += dur / 1000; end = ts + dur
        return [[k, round(v, 1)] for k, v in sorted(out.items(), key=lambda kv: -kv[1])[:5]]
    # a task shows up as RunTask and as ThreadControllerImpl::RunTask nested in it: keep only the outermost
    cand = sorted(((e["ts"], e.get("dur", 0)) for e in ev
                   if e.get("ph") == "X" and e.get("pid") == pid and e.get("tid") == tid
                   and e.get("name") in ("RunTask", "ThreadControllerImpl::RunTask") and e.get("dur", 0) >= min_ms * 1000),
                  key=lambda t: (t[0], -t[1]))
    tasks = []
    for ts, dur in cand:
        if tasks and ts < tasks[-1][0] + tasks[-1][1]:
            continue
        tasks.append((ts, dur))
    samples = _samples(ev, pid, tid)
    sts = [s[0] for s in samples]

    def attribute(a, b):
        app, leaf, path = defaultdict(float), defaultdict(float), defaultdict(float)
        for s in samples[bisect.bisect_left(sts, a):bisect.bisect_right(sts, b)]:
            app[s[3] or "(no einmessen frame: " + (s[2][0] if s[2] else "?") + ")"] += s[1] / 1000
            leaf[s[2][0] if s[2] else "?"] += s[1] / 1000
            path[s[4] or "(no einmessen frame)"] += s[1] / 1000
        top = lambda d: [[k, round(v, 1)] for k, v in sorted(d.items(), key=lambda kv: -kv[1])[:6]]
        return top(app), top(leaf), top(path)

    total_app, total_path = defaultdict(float), defaultdict(float)
    rows = []
    for ts, dur in tasks:
        app, leaf, path = attribute(ts, ts + dur)
        for k, v in app:
            total_app[k] += v
        for k, v in path:
            total_path[k] += v
        # the heartbeat gap this task sits in (the send before it → the first send after it)
        i = bisect.bisect_right(hb, ts)
        gap = (hb[i] - hb[i - 1]) / 1000 if 0 < i < len(hb) else None
        rows.append({"atS": round((ts - t0) / 1e6, 3), "ms": round(dur / 1000, 1), "hbGapMs": gap and round(gap, 1),
                     "appFrames": app, "leafFrames": leaf, "paths": path, "trace": native(ts, ts + dur)})
    big = [(i, g) for i, g in enumerate(gaps) if g >= min_ms]
    gap_rows = []
    for i, g in big:
        a, b = hb[i], hb[i + 1]
        inside = [(round((ts - t0) / 1e6, 3), round(d / 1000, 1)) for ts, d in tasks if ts < b and ts + d > a]
        gap_rows.append({"atS": round((a - t0) / 1e6, 3), "gapMs": round(g, 1), "longTasks": inside})
    durs = [r["ms"] for r in rows]
    stats = {"sends": len(hb), "p50": _pct(gaps, 50), "p95": _pct(gaps, 95), "p99": _pct(gaps, 99), "max": max(gaps) if gaps else None,
             f"over{TARGET_P99_MS}": sum(g > TARGET_P99_MS for g in gaps), f"over{GATE_TRIP_MS}": sum(g > GATE_TRIP_MS for g in gaps)}
    j = {"cpuThrottle": rate, "mainThread": [pid, tid], "longTaskStats": {"n": len(durs), "max": max(durs) if durs else None, "p95": _pct(durs, 95)}, "minMs": min_ms, "heartbeat": stats, "longTasks": rows, "bigGaps": gap_rows,
         "appFramesInLongTasks": [[k, round(v, 1)] for k, v in sorted(total_app.items(), key=lambda kv: -kv[1])[:20]],
         "pathsInLongTasks": [[k, round(v, 1)] for k, v in sorted(total_path.items(), key=lambda kv: -kv[1])[:20]],
         "samples": len(samples)}
    f = lambda x: "–" if x is None else f"{x:.1f}"
    L = [f"== profile (CPU throttle ×{rate}, tasks ≥ {min_ms:g} ms; {len(samples)} CPU samples on the page main thread)",
         f"heartbeat sends {stats['sends']}: gap p50 {f(stats['p50'])} · p95 {f(stats['p95'])} · p99 {f(stats['p99'])} · max {f(stats['max'])} ms; "
         f"> {TARGET_P99_MS} ms: {stats[f'over{TARGET_P99_MS}']}, > {GATE_TRIP_MS} ms (gate trip): {stats[f'over{GATE_TRIP_MS}']}  "
         f"(target p99 < {TARGET_P99_MS})",
         f"long tasks ≥ {min_ms:g} ms: n {len(rows)} · max {f(j['longTaskStats']['max'])} · p95 {f(j['longTaskStats']['p95'])} ms"
         + ("" if hb else "  (no heartbeat marks: no gate worklet in this mode)")]
    for r in sorted(rows, key=lambda r: -r["ms"])[:25]:
        L.append(f"  t+{r['atS']:8.3f} s  {r['ms']:6.1f} ms  (heartbeat gap {f(r['hbGapMs'])} ms)")
        for k, v in r["appFrames"][:4]:
            L.append(f"      {v:6.1f} ms  {k}")
        L.append("      trace: " + ", ".join(f"{k} {v}" for k, v in r["trace"]))
        for k, v in r["paths"][:3]:
            L.append(f"      path {v:6.1f} ms  {k}")
    L.append(f"heartbeat gaps ≥ {min_ms:g} ms: {len(gap_rows)}")
    for g in gap_rows[:25]:
        L.append(f"  t+{g['atS']:8.3f} s  gap {g['gapMs']:6.1f} ms  long tasks in it: {g['longTasks'] or 'none (not a main-thread task ≥ min)'}")
    L.append("einmessen frames, summed over all long tasks (the innermost src/ frame of each sample):")
    for k, v in j["appFramesInLongTasks"]:
        L.append(f"  {v:7.1f} ms  {k}")
    L.append("call paths (einmessen frames, outer > inner), summed over all long tasks:")
    for k, v in j["pathsInLongTasks"]:
        L.append(f"  {v:7.1f} ms  {k}")
    return {"text": "\n".join(L) + "\n", "json": j}


if __name__ == "__main__":
    if len(sys.argv) < 2:                                              # the e2e tier runs every tests/e2e/*.py bare: a tool, not a test
        print("INFO  profile_summary: a tool; usage: profile_summary.py <trace.json[.gz]> [min_ms]"); sys.exit(0)
    p = sys.argv[1]
    raw = (gzip.open if p.endswith(".gz") else open)(p, "rb").read()
    print(summarise(json.loads(raw), float(sys.argv[2]) if len(sys.argv) > 2 else 100)["text"])
