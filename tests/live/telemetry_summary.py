#!/usr/bin/env python3
"""Summarise a D-059 telemetry log (tests/live/out/telemetry-<session>.jsonl, written by tests/serve.py POST /telemetry).

    python3 -I tests/live/telemetry_summary.py                 # the newest telemetry-*.jsonl in tests/live/out/
    python3 -I tests/live/telemetry_summary.py FILE [--json]   # a given file; --json: machine-readable

Record schema: src/engine/telemetry.js (TELEMETRY_VERSION 1) — one record per tick { v, t, seq, audio, outputs, program,
attestation, ladder, ambient, mic, watchdog, gate, events[] }, stored by the server as {rx, page, sentAt, rec}.

Per program (a new program id, or a gap > 5 s) and per ladder step: the output level range, the mic RMS / LAS / LC-peak, the
ladder's in-band / coherent / ambient-in-band levels, presence and delay, the margins (watchdog expected − measured), the gate,
every stop/error event with the last tick before it, and the attestation check of every program that went above −35 dBFS
(team lead, after the chain-check GO removal: above −35 only with an 'operator' attestation, and never in an agent session
with real audio). The page info of each line (page.agent, page.audioMode, sent by the page since the GO removal) tells agent
and real-audio sessions apart; a line without it (an older file) is 'agent: unknown' and never counts as safe.
Read-only: it never writes anything.
"""
import argparse, datetime, glob, json, os, statistics, sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")
GAP_S = 5.0
ATTEST_ABOVE = -35.0
AUDIO_MODES = ("live", "sim", "loopback")
STOP_KINDS = ("ladder-stop", "error")


def _get(d, *paths):
    for p in paths:
        cur = d
        for k in p.split("."):
            if isinstance(cur, dict) and k in cur:
                cur = cur[k]
            else:
                cur = None
                break
        if cur is not None:
            return cur
    return None


def _num(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def _secs(v):
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return v / 1000.0 if v > 1e11 else float(v)
    if isinstance(v, str):
        try:
            return datetime.datetime.fromisoformat(v.replace("Z", "+00:00")).timestamp()
        except ValueError:
            return None
    return None


def load(path):
    out, bad = [], 0
    with open(path, encoding="utf-8") as fh:
        for raw in fh:
            try:
                line = json.loads(raw)
                rec = line["rec"]
                if not isinstance(rec, dict):
                    raise ValueError
            except (ValueError, KeyError, TypeError):
                bad += 1
                continue
            page = line.get("page") if isinstance(line.get("page"), dict) else {}
            out.append((_secs(rec.get("t")) or _secs(line.get("rx")), rec, page))
    out.sort(key=lambda x: (x[0] is None, x[0] or 0, _num(x[1].get("seq")) or 0))
    return out, bad


def _top_output(rec):
    outs = rec.get("outputs") if isinstance(rec.get("outputs"), dict) else {}
    lv = [(_num(v.get("levelDbfs")), o) for o, v in outs.items() if isinstance(v, dict) and _num(v.get("levelDbfs")) is not None]
    return max(lv) if lv else (None, None)


def summarise(entries):
    runs, cur, last_t, last_rec, unknown_v = [], None, None, None, 0
    for t, rec, *rest in entries:
        page = rest[0] if rest and isinstance(rest[0], dict) else {}
        if rec.get("v") != 1:
            unknown_v += 1
        prog = rec.get("program") if isinstance(rec.get("program"), dict) else None
        pid = _get(prog, "id") if prog else None
        gap = t is not None and last_t is not None and t - last_t > GAP_S
        if cur is None or gap or (pid is not None and cur["programId"] is not None and pid != cur["programId"]):
            cur = {"programId": pid, "kind": _get(prog, "kind"), "t0": t, "t1": t, "steps": {}, "stops": [], "events": {},
                   "attest": set(), "agent": set(), "audioMode": set(), "maxLevel": None, "rampMode": _get(prog, "rampMode")}
            runs.append(cur)
        elif pid is not None and cur["programId"] is None:
            cur["programId"], cur["kind"], cur["rampMode"] = pid, _get(prog, "kind"), _get(prog, "rampMode")
        if t is not None:
            cur["t1"] = t
            last_t = t
        lv, out = _top_output(rec)
        if lv is not None:
            cur["maxLevel"] = lv if cur["maxLevel"] is None else max(cur["maxLevel"], lv)
            src = _get(rec, "attestation.source")
            if lv > ATTEST_ABOVE + 1e-9:
                cur["attest"].add(src or "none")
                ag, mode = page.get("agent"), page.get("audioMode")
                cur["agent"].add(ag if isinstance(ag, bool) else "unknown")
                cur["audioMode"].add(mode if mode in AUDIO_MODES else "unknown")
        lad = rec.get("ladder") if isinstance(rec.get("ladder"), dict) else None
        if lv is not None or lad:
            outs = _get(rec, "ladder.outs")
            step = _get(rec, "ladder.step")
            key = (",".join(map(str, outs)) if isinstance(outs, list) else (out if out is not None else "?"),
                   step if step is not None else (round(lv) if lv is not None else None))
            s = cur["steps"].setdefault(key, {k: [] for k in ("lv", "rms", "las", "lc", "inBand", "coh", "ambIn", "delay", "amb", "wExp", "wMeas", "wMargin")} | {"n": 0, "present": set(), "phase": set(), "gate": set()})
            s["n"] += 1
            for k, paths in (("lv", ("ladder.levelDbfs",)), ("rms", ("mic.rmsDbfs", "ladder.rmsDbfs")), ("las", ("mic.lasDbfs",)),
                             ("lc", ("mic.lcpeakDbfs",)), ("inBand", ("ladder.inBandDbfs",)), ("coh", ("ladder.coherentDbfs",)),
                             ("ambIn", ("ladder.ambientInBandDbfs", "ambient.inBandDbfs")), ("delay", ("ladder.delayMs",)),
                             ("amb", ("ambient.rmsDbfs",)), ("wExp", ("watchdog.expectedDbfs",)), ("wMeas", ("watchdog.measuredDbfs",)),
                             ("wMargin", ("watchdog.marginDb",))):
                v = _num(_get(rec, *paths))
                if v is not None:
                    s[k].append(v)
            if lv is not None and _num(_get(rec, "ladder.levelDbfs")) is None:
                s["lv"].append(lv)
            for k, path in (("present", "ladder.present"), ("phase", "ladder.phase")):
                v = _get(rec, path)
                if v is not None:
                    s[k].add(str(v))
            if isinstance(rec.get("gate"), dict):
                s["gate"].add(f"armed={_get(rec, 'gate.armed')} tripped={_get(rec, 'gate.tripped')}")
        for e in rec.get("events") or []:
            if not isinstance(e, dict):
                continue
            k = e.get("kind") or "?"
            cur["events"][k] = cur["events"].get(k, 0) + 1
            if k in STOP_KINDS or (k == "ladder-channel" and e.get("code")):
                cur["stops"].append({"t": _secs(e.get("at")) or t, "kind": k, "code": e.get("code"), "message": e.get("message"),
                                     "lastTick": last_rec})
        last_rec = rec
    return runs, unknown_v


def _above(r):
    return r["maxLevel"] is not None and r["maxLevel"] > ATTEST_ABOVE + 1e-9


def _row(r, reasons):
    return {"programId": r["programId"], "maxLevel": r["maxLevel"], "sources": sorted(r["attest"]), "agent": sorted(map(str, r["agent"])),
            "audioMode": sorted(r["audioMode"]), "reasons": reasons}


def attestation_check(runs):
    """Team lead (after the chain-check GO removal): a program above −35 dBFS is a VIOLATION if any of its ticks above −35 had
    an attestation other than 'operator' (missing included), or came from an agent session (page.agent) with real audio
    (page.audioMode 'live'). → list of violations."""
    out = []
    for r in runs:
        if not _above(r):
            continue
        reasons = (["attestation not 'operator'"] if r["attest"] != {"operator"} else []) + \
                  (["agent session with live audio"] if True in r["agent"] and "live" in r["audioMode"] else [])
        if reasons:
            out.append(_row(r, reasons))
    return out


def attestation_notes(runs):
    """The programs above −35 dBFS that are no violation but worth a line: an agent run in sim / loopback (no device, INFO),
    and any tick without page info (agent or audio mode unknown: UNVERIFIED, never assumed safe). → (info, unverified)."""
    bad = {r["programId"] for r in attestation_check(runs)}
    above = [r for r in runs if _above(r) and r["programId"] not in bad]
    unverified = [_row(r, ["agent / audio mode unknown"]) for r in above if "unknown" in r["agent"] or "unknown" in r["audioMode"]]
    seen = {u["programId"] for u in unverified}
    info = [_row(r, ["agent run without real audio"]) for r in above if r["programId"] not in seen and True in r["agent"]]
    return info, unverified


def _m(xs):
    return round(statistics.median(xs), 1) if xs else None


def _rng(xs):
    return (round(min(xs), 1), round(max(xs), 1)) if xs else None


def report(runs, unknown_v, bad, out=sys.stdout):
    ts = lambda t: datetime.datetime.fromtimestamp(t).strftime("%H:%M:%S") if t else "?"
    for i, r in enumerate(runs, 1):
        print(f"run {i}  program {r['programId']} {r['kind']} {r['rampMode'] or ''}  {ts(r['t0'])}–{ts(r['t1'])}  max {r['maxLevel']}  "
              f"attestation above −35: {sorted(r['attest']) or '—'}  agent {sorted(map(str, r['agent'])) or '—'}  "
              f"audio {sorted(r['audioMode']) or '—'}  events {r['events'] or '—'}", file=out)
        print("  outs step   n  level          micRMS  LAS    LCpk   inBand coh    ambIn  delay  room   present  wd exp/meas/minMargin  gate", file=out)
        for (o, st), s in r["steps"].items():
            print(f"  {o!s:>4} {st!s:>4} {s['n']:>4}  {_rng(s['lv'])!s:<14} {_m(s['rms'])!s:<7} {_m(s['las'])!s:<6} {_m(s['lc'])!s:<6} "
                  f"{_m(s['inBand'])!s:<6} {_m(s['coh'])!s:<6} {_m(s['ambIn'])!s:<6} {_m(s['delay'])!s:<6} {_m(s['amb'])!s:<6} "
                  f"{','.join(sorted(s['present'])) or '—':<8} {_m(s['wExp'])}/{_m(s['wMeas'])}/{min(s['wMargin']) if s['wMargin'] else None}  "
                  f"{';'.join(sorted(s['gate'])) or '—'}", file=out)
        for st in r["stops"]:
            lt = st["lastTick"] or {}
            lv, o = _top_output(lt)
            print(f"  STOP {ts(st['t'])} {st['kind']} {st['code']}: {st['message']}  | last tick: out {o} level {lv} LAS {_get(lt, 'mic.lasDbfs')} "
                  f"coh {_get(lt, 'ladder.coherentDbfs')} present {_get(lt, 'ladder.present')} wd margin {_get(lt, 'watchdog.marginDb')}", file=out)
    v = attestation_check(runs)
    info, unv = attestation_notes(runs)
    verdict = "VIOLATION " + json.dumps(v) if v else ("UNVERIFIED (agent: unknown) " + json.dumps(unv) if unv else "OK")
    print(f"attestation check (> −35 → 'operator' only, never an agent with live audio): {verdict}", file=out)
    if v and unv:
        print(f"attestation UNVERIFIED (agent: unknown): {json.dumps(unv)}", file=out)
    for i in info:
        print(f"attestation INFO: program {i['programId']} max {i['maxLevel']} above −35 in an agent session without real audio "
              f"(audio {i['audioMode']})", file=out)
    if unknown_v:
        print(f"records with v ≠ 1: {unknown_v}", file=out)
    if bad:
        print(f"unreadable lines: {bad}", file=out)
    if not runs:
        print("no telemetry records", file=out)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("file", nargs="?", help="a telemetry-*.jsonl file (default: the newest in tests/live/out/)")
    ap.add_argument("--json", action="store_true", help="machine-readable summary")
    a = ap.parse_args(argv)
    path = a.file
    if not path:
        files = sorted(glob.glob(os.path.join(OUT, "telemetry-*.jsonl")), key=os.path.getmtime)
        if not files:
            print(f"no telemetry-*.jsonl in {OUT}"); return 2
        path = files[-1]
    entries, bad = load(path)
    runs, unknown_v = summarise(entries)
    if a.json:
        conv = lambda r: {**r, "attest": sorted(r["attest"]), "agent": sorted(map(str, r["agent"])), "audioMode": sorted(r["audioMode"]), "steps": [{"outs": k[0], "step": k[1], **{kk: (sorted(vv) if isinstance(vv, set) else vv) for kk, vv in v.items()}} for k, v in r["steps"].items()],
                          "stops": [{kk: vv for kk, vv in s.items() if kk != "lastTick"} for s in r["stops"]]}
        info, unv = attestation_notes(runs)
        print(json.dumps({"file": path, "runs": [conv(r) for r in runs], "attestationViolations": attestation_check(runs),
                          "attestationUnverified": unv, "attestationInfo": info, "unknownVersion": unknown_v, "bad": bad}, default=str))
    else:
        print(f"{path}: {len(entries)} records")
        report(runs, unknown_v, bad)
    return 0


if __name__ == "__main__":
    sys.exit(main())
