#!/usr/bin/env python3
"""Chain gain per einmessen output from a REAPER chain snapshot (AE formula 2026-12-24, engine-spec E-90 SAFE-2).

Pure function over a snapshot dict (no REAPER connection, no I/O). Used by chain_snapshot.py to compute
STRICT_POLICY.chainReferenceGainDbByOut from the owner-approved reference (D-057, test-plan §5.2 item 9g) and the GO file's
cross-check chainGainDbByOut.

    chainGainDb[c][j] = A_DAC + G_REAPER[c][j] + A_amp        (dB from an einmessen sample-RMS dBFS level to terminal dBV)

G_REAPER sums, in phase (worst case), every path from the track(s) whose record input is BlackHole channel c+1 to HW out j:
track FX (2) → fader (volume + pan) → sends / HW outs / master or parent send → … → master → master HW outs. Upper bounds
everywhere: off-centre pan +6.02 dB (AD GN-1); channels summed into one destination channel add in phase; record arm/monitoring and
solo are ignored (the input is assumed to pass); a muted track removes only its post-fader paths (pre-fader sends of a muted
track still count); input (record) FX count on every path from the entry track (AD GN-2); an active volume/pan/width
envelope on a path → CantCompute (AD GN-3). Anything not modelled → CantCompute (the caller treats it as "no gain").

Snapshot fields needed beyond the D-018 set (chain_snapshot.py): per track "I_FOLDERDEPTH", "auxRecvSrc" (the source track
index of every receive, from the AUXRECV lines of the already-read state chunk, in receive order), and snap["channels"] =
{"in": [REAPER input channel names], "out": [REAPER output channel names]} (needs GetNumAudioInputs/Outputs +
GetInput/OutputChannelName in READ_ONLY: AD review pending).
"""
import math, re

# AE (3): rig facts, never measured, confidence LOW. Policy constant uses the higher DAC value (+18 dBu = 6.15 Vrms).
V_FS_POLICY = 6.15          # ADA8200 Vrms for a full-scale sine (mugge older text +18 dBu; current text +16 dBu = 4.9 V)
AMP_GAIN = 42.4 / 1.0       # McGrey PA4504 at full knob: 1.0 V in → 42.4 V out (the knob can only make it quieter)
PAN_OFF_CENTRE_DB = 20 * math.log10(2)                 # +6.02 dB (AD GN-1: compensated pan laws reach +6 dB; the project pan law is unreadable)
REC_FX_OFFSET = 0x1000000                               # TrackFX_* index of a track's input (record) FX
SEND_POST_FADER, SEND_PRE_FX, SEND_POST_FX = 0, 1, 3   # I_SENDMODE
MAX_DEPTH = 64


class CantCompute(Exception):
    pass


def a_dac_db(v_fs=V_FS_POLICY):
    """AE: 20·log10(V_FS·√2) — an einmessen sample-RMS 0 dBFS signal has √2 × the RMS of a full-scale sine."""
    return 20 * math.log10(v_fs * math.sqrt(2))


def a_amp_db(gain=AMP_GAIN):
    return 20 * math.log10(gain)


def _db(lin, what):
    if not isinstance(lin, (int, float)) or isinstance(lin, bool) or not math.isfinite(lin):
        raise CantCompute(f"{what}: unreadable volume {lin!r}")
    return None if lin <= 0 else 20 * math.log10(abs(lin))       # ≤ 0 → silent → no path


def _num(x, what):
    if not isinstance(x, (int, float)) or isinstance(x, bool) or not math.isfinite(x):
        raise CantCompute(f"{what}: unreadable value {x!r}")
    return x


def _pan_db(obj, what, track=False):
    if abs(_num(obj.get("D_PAN", 0), what + " D_PAN")) > 1e-9:
        return PAN_OFF_CENTRE_DB
    if track:   # dual-pan / width modes: anything but the neutral L −1 / R +1 counts as off centre
        l, r = obj.get("D_DUALPANL", -1), obj.get("D_DUALPANR", 1)
        if abs(_num(l, what) + 1) > 1e-9 or abs(_num(r, what) - 1) > 1e-9:
            return PAN_OFF_CENTRE_DB
    return 0.0


def _rec_fx_db(t, where, approved):
    """AD GN-2: a track's INPUT (record) FX process its record input before everything else (also pre-FX sends): bypassed
    / offline = 0 dB, enabled only with an owner-approved bound keyed (track, 0x1000000 + i, name). Missing → CantCompute."""
    rec = t.get("recFx")
    if not isinstance(rec, list):
        raise CantCompute(f"track {where}: input FX not in the snapshot")
    total = 0.0
    for i, fx in enumerate(rec):
        if not isinstance(fx.get("enabled"), bool) or not isinstance(fx.get("offline"), bool):
            raise CantCompute(f"track {where} input fx {i}: unreadable state")
        if not fx["enabled"] or fx["offline"]:
            continue
        b = approved.get((where, REC_FX_OFFSET + i, fx.get("name")))
        if b is None:
            raise CantCompute(f"track {where} input fx {i} {fx.get('name')!r} is enabled and has no owner-approved gain bound")
        total += _num(b, f"track {where} input fx {i} bound")
    return total


def _fx_db(t, where, approved):
    """AE (2): bypassed chain / disabled / offline FX = 0 dB; an enabled FX only with an owner-approved upper bound."""
    if not _num(t.get("I_FXEN", 1), f"{where} I_FXEN"):
        return 0.0
    total = 0.0
    for i, fx in enumerate(list(t.get("fx", [])) + list(t.get("monitorFx", []))):
        if not isinstance(fx.get("enabled"), bool) or not isinstance(fx.get("offline"), bool):
            raise CantCompute(f"{where} fx {i}: unreadable state")
        if not fx["enabled"] or fx["offline"]:
            continue
        b = approved.get((where, i, fx.get("name")))
        if b is None:
            raise CantCompute(f"{where} fx {i} {fx.get('name')!r} is enabled and has no owner-approved gain bound")
        total += _num(b, f"{where} fx {i} bound")
    return total


def _channel_map(names, pattern, what):
    if not isinstance(names, list) or not names:
        raise CantCompute(f"no {what} channel names in the snapshot")
    out = {}
    for i, n in enumerate(names):
        if not isinstance(n, str):
            raise CantCompute(f"{what} channel {i}: unreadable name")
        m = re.search(pattern, n, re.I)
        if m:
            out[i] = int(m.group(1))
    return out


def _rec_inputs(v, what):
    """I_RECINPUT → list of REAPER input channel indices (< 0 / MIDI → none; ReaRoute / multichannel → not modelled)."""
    v = int(_num(v, what))
    if v < 0 or v & 4096:
        return []
    if v & ~(1023 | 1024):
        raise CantCompute(f"{what}: record input {v} (multichannel / loopback) not modelled")
    base = v & 1023
    return [base, base + 1] if v & 1024 else [base]


def _src_channels(v, nch, what):
    """I_SRCCHAN of a send / HW out → the source track channels it takes (-1 = none; &1023 start; >>10: 0 stereo, 1 mono)."""
    v = int(_num(v, what))
    if v < 0:
        return []
    kind, base = v >> 10, v & 1023
    if kind not in (0, 1):
        raise CantCompute(f"{what}: multichannel source {v} not modelled")
    chans = [base] if kind == 1 else [base, base + 1]
    return [c for c in chans if c < nch]


def _dst_channels(v, n_src, what):
    """I_DSTCHAN → per source position the destination channels (&1023 start, &1024 mix to mono). A mono source into a stereo
    destination goes to both channels (centre pan)."""
    v = int(_num(v, what))
    if v < 0 or v & ~(1023 | 1024):
        raise CantCompute(f"{what}: destination {v} not modelled")
    base = v & 1023
    if v & 1024:
        return [[base]] * n_src
    return [[base, base + 1]] if n_src == 1 else [[base + k] for k in range(n_src)]


def _trace(snap, approved_fx=None):
    """All signal paths → { (einmessen out c, REAPER output index): [path dB] }, plus the output names. Raises CantCompute."""
    approved = dict(approved_fx or {})
    tracks, master = snap.get("tracks"), snap.get("master")
    if not isinstance(tracks, list) or not isinstance(master, dict):
        raise CantCompute("snapshot without tracks/master")
    ch = snap.get("channels") or {}
    in_map = _channel_map(ch.get("in"), IN_PATTERN, "input")        # REAPER input index → BlackHole channel (1-based)
    out_names = ch.get("out")
    if not isinstance(out_names, list) or not out_names or not all(isinstance(n, str) for n in out_names):
        raise CantCompute("no (readable) output channel names in the snapshot")

    # parents from the folder structure (I_FOLDERDEPTH: 1 = folder start, ≤ −1 = closes that many levels)
    parent, stack = {}, []
    for i, t in enumerate(tracks):
        parent[i] = stack[-1] if stack else None
        d = int(_num(t.get("I_FOLDERDEPTH"), f"track {i} I_FOLDERDEPTH"))
        if d == 1:
            stack.append(i)
        elif d < 0:
            if -d > len(stack):
                raise CantCompute(f"track {i}: folder depth {d} closes more folders than are open")
            del stack[len(stack) + d:]
    # receives with their source track (AUXRECV order = receive order)
    sends_from = {i: [] for i in range(len(tracks))}
    for i, t in enumerate(tracks):
        rx = t.get("routing", {}).get("receives", [])
        src = t.get("auxRecvSrc")
        if not isinstance(src, list) or len(src) != len(rx):
            raise CantCompute(f"track {i} {t.get('name')!r}: receive sources unreadable ({src!r} for {len(rx)} receives)")
        for k, (s, r) in enumerate(zip(src, rx)):
            if not isinstance(s, int) or not 0 <= s < len(tracks):
                raise CantCompute(f"track {i}: receive {k} from unknown track {s!r}")
            sends_from[s].append((i, r))

    paths = {}

    def base_db(mode, w, g_in, fx, g_fader, muted):
        """Gain up to a send/HW out by its mode; None = no path. fx() raises CantCompute only if the path passes the FX."""
        if mode == SEND_POST_FADER:
            return None if muted or g_fader is None else g_in + fx() + g_fader
        if mode == SEND_POST_FX:
            return g_in + fx()
        if mode == SEND_PRE_FX:
            return g_in
        raise CantCompute(f"{w}: send mode {mode} not modelled")

    def routed(r, nch, chan, w):
        """Which destination channels does track channel `chan` reach through send/HW out r? (route base gain excluded)"""
        srcs = _src_channels(r.get("I_SRCCHAN", 0), nch, w)
        if chan not in srcs:
            return []
        n = len(srcs)
        dsts = _dst_channels(r.get("I_DSTCHAN", 0), n, w)
        if _num(r.get("B_MONO", 0), w):
            dsts = [[dsts[0][0]]] * n
        return dsts[srcs.index(chan)]

    def visit(c, i, chan, g_in, stack):
        if i in stack:
            raise CantCompute(f"routing cycle through track {i}")
        if len(stack) > MAX_DEPTH:
            raise CantCompute("routing too deep")
        stack = stack + [i]
        t = master if i == "master" else tracks[i]
        where = "master" if i == "master" else i
        nch = int(_num(t.get("I_NCHAN", 2), f"{where} I_NCHAN"))
        if chan >= nch:
            return
        env = t.get("activeEnvelopes")
        if not isinstance(env, list):
            raise CantCompute(f"{where}: envelope state not in the snapshot")
        if env:   # AD GN-3: an active volume/pan/trim envelope moves the gain at play time → not computable from the snapshot
            raise CantCompute(f"{where}: active envelope(s) {', '.join(map(str, env))} on the path")
        fx = lambda: _fx_db(t, where, approved)       # evaluated per path: a pre-FX path never needs the FX bound
        vol = _db(t.get("D_VOL"), f"{where} D_VOL")
        g_fader = None if vol is None else vol + _pan_db(t, str(where), track=True)
        muted = bool(_num(t.get("B_MUTE", 0), f"{where} B_MUTE"))
        for k, h in enumerate(t.get("routing", {}).get("hwout", [])):
            w = f"{where} hwout {k}"
            if _num(h.get("B_MUTE", 0), w):
                continue
            dst = routed(h, nch, chan, w)
            if not dst:
                continue
            base = base_db(int(_num(h.get("I_SENDMODE", 0), w + " mode")), w, g_in, fx, g_fader, muted)
            v = _db(h.get("D_VOL"), w)
            if base is None or v is None:
                continue
            for d in dst:
                paths.setdefault((c, d), []).append(base + v + _pan_db(h, w))
        if i == "master":
            return
        for dst_track, r in sends_from[i]:
            w = f"send {i}→{dst_track}"
            if _num(r.get("B_MUTE", 0), w):
                continue
            dst = routed(r, nch, chan, w)
            if not dst:
                continue
            base = base_db(int(_num(r.get("I_SENDMODE", 0), w + " mode")), w, g_in, fx, g_fader, muted)
            v = _db(r.get("D_VOL"), w)
            if base is None or v is None:
                continue
            for d in dst:
                visit(c, dst_track, d, base + v + _pan_db(r, w), stack)
        if _num(t.get("B_MAINSEND", 0), f"{i} B_MAINSEND") and not muted and g_fader is not None:
            offs = int(_num(t.get("C_MAINSEND_OFFS", 0), f"{i} C_MAINSEND_OFFS"))
            n_main = int(_num(t.get("C_MAINSEND_NCH", 0), f"{i} C_MAINSEND_NCH")) or nch
            if chan < n_main:
                visit(c, parent[i] if parent[i] is not None else "master", chan + offs, g_in + fx() + g_fader, stack)

    for i, t in enumerate(tracks):
        nch = int(_num(t.get("I_NCHAN", 2), f"track {i} I_NCHAN"))
        ins = _rec_inputs(t.get("I_RECINPUT"), f"track {i} I_RECINPUT")
        # a mono input is monitored on both channels of a ≥ 2-channel track (centre); a stereo input on channels 0/1
        placement = [[0, 1] if nch >= 2 else [0]] if len(ins) == 1 else [[0], [1]]
        for idx, chans in zip(ins, placement):
            if idx in in_map:
                g_rec = _rec_fx_db(t, i, approved)
                for chan in chans:
                    visit(in_map[idx] - 1, i, chan, g_rec, [])
    return paths, out_names


# REAPER's CoreAudio channel names on the owner's aggregate device (read 2026-12-24, read-only): "Input 3 (BlackHole 16ch)",
# "ADAT OUTPUT 1 (USBStreamer )". Exact on purpose: any other naming → no match → can't compute → NO-GO (fail-safe).
IN_PATTERN = r"^Input (\d+) \(BlackHole 16ch\)$"
OUT_PATTERN = r"^ADAT OUTPUT (\d+) \(USBStreamer\s*\)$"
_sum_db = lambda gs: 20 * math.log10(sum(10 ** (g / 20) for g in gs))   # in phase (worst case)


def gain_matrix(snap, approved_fx=None):
    """→ { einmessen out c: { USBStreamer channel j (1-based): G_REAPER dB } } (only reachable pairs). Raises CantCompute.
    approved_fx: { (track index | 'master', fx index, fx name): boundDb } from the owner-approved reference (AE (2))."""
    paths, names = _trace(snap, approved_fx)
    out_map = _channel_map(names, OUT_PATTERN, "output")
    m = {}
    for (c, idx), gs in sorted(paths.items()):
        if idx in out_map:
            j = out_map[idx]
            m.setdefault(c, {})[j] = _sum_db(gs) if j not in m.get(c, {}) else _sum_db(gs + [m[c][j]])
    return m


def routing_matrix(snap, approved_fx=None):
    """For the report: { einmessen out c: { output name (or index): G_REAPER dB } } over ALL hardware outputs."""
    paths, names = _trace(snap, approved_fx)
    out = {}
    for (c, idx), gs in sorted(paths.items()):
        out.setdefault(c, {})[names[idx] if idx < len(names) else f"output {idx}"] = round(_sum_db(gs), 2)
    return out


def routing_issue(snap, outs=(0, 1, 2), approved_fx=None):
    """Architect (team-lead decision, §3.1): the routing must be DIAGONAL — each einmessen out reaches exactly one hardware
    output, and no hardware output is fed by two einmessen outs. → None, or the reason ('chain-routing-not-diagonal: …').
    Can't be traced → 'chain-routing-unknown: …' (fail-safe: NO-GO)."""
    try:
        paths, names = _trace(snap, approved_fx)
    except CantCompute as e:
        return f"chain-routing-unknown: {e}"
    reach = {}
    for (c, idx) in paths:
        reach.setdefault(c, set()).add(idx)
    nm = lambda idx: names[idx] if idx < len(names) else f"output {idx}"
    problems = []
    for c in outs:
        r = sorted(reach.get(c, ()))
        if len(r) != 1:
            problems.append(f"einmessen out {c + 1} reaches {len(r)} hardware outputs ({', '.join(map(nm, r)) or 'none'})")
    feeders = {}
    for c, r in reach.items():
        for idx in r:
            feeders.setdefault(idx, set()).add(c)
    for idx, cs in sorted(feeders.items()):
        if len(cs) > 1:
            problems.append(f"{nm(idx)} is fed by einmessen outs {', '.join(str(c + 1) for c in sorted(cs))}")
    return ("chain-routing-not-diagonal: " + "; ".join(problems)) if problems else None


def chain_gain_db_by_out(snap, outs=(0, 1, 2), approved_fx=None, v_fs=V_FS_POLICY, amp=AMP_GAIN):
    """Headline per einmessen out c = A_DAC + max_j G_REAPER[c][j] + A_amp (max over every USBStreamer channel it reaches:
    topology-free, conservative; with diagonal routing there is exactly one). An out that reaches no USBStreamer channel is
    omitted. Raises CantCompute."""
    g = gain_matrix(snap, approved_fx)
    k = a_dac_db(v_fs) + a_amp_db(amp)
    return {c: round(k + max(g[c].values()), 2) for c in outs if c in g and g[c]}


_AUXRECV = re.compile(r"^\s*AUXRECV\s+(-?\d+)\s", re.M)


def aux_recv_sources(chunk):
    """Source track indices of a track's receives, in order, from its state chunk (AUXRECV <srcidx> <mode> <vol> …)."""
    return [int(m.group(1)) for m in _AUXRECV.finditer(chunk)]


_ENV_ACTIVE_NAMES = re.compile(r"^(?:\w*VOLENV\w*|\w*PANENV\w*|WIDTHENV\w*)$")


def active_envelopes(chunk):
    """AD GN-3: names of the gain-relevant envelopes (VOLENV, VOLENV2/3, AUXVOLENV, HWVOLENV, PANENV…, WIDTHENV…) whose
    ACT flag is 1, from a track state chunk (nested <BLOCK … > structure)."""
    stack, active = [], []
    for raw in chunk.splitlines():
        line = raw.strip()
        if line.startswith("<"):
            stack.append(line[1:].split()[0] if len(line) > 1 else "")
        elif line == ">":
            if stack:
                stack.pop()
        elif stack and _ENV_ACTIVE_NAMES.match(stack[-1]) and line.split()[:1] == ["ACT"]:
            parts = line.split()
            if len(parts) > 1 and parts[1] != "0" and stack[-1] not in active:
                active.append(stack[-1])
    return active

