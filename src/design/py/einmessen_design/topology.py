"""Routing matrix (D-034; architecture §11.2, design-spec §11 F-80…F-88): inputs → drivers with shared crossover edges.

The design works per driver. A Plan resolves a Topology into what the pipeline needs:
  drivers     in topology order, each with its low/high edge objects and the inputs that feed it (with linear gains)
  inputs      in topology order, each with its reference driver and its drivers
  components  connected components of the input–driver graph (one level target, one AP, one causality offset each)
  chain       alignment order per component: (driver to align, [(input, neighbour driver, shared edge)…])
The legacy DesignParams form (channels: mains + ≤ 1 sub, crossover, subHighpass) is converted into the equivalent
topology first, so there is exactly one code path (the owner setup = A8).
"""
import numpy as np

from .correction import minphase
from .crossover import lr_zero_phase


def from_legacy(params):
    """Topology equivalent to params.channels + crossover + subHighpass: every main is an input feeding its own driver
    (high open, low = the crossover if a sub exists); the sub is shared by all mains (low = protect-hp, high = crossover)."""
    chans = params["channels"]
    mains = [c for c in chans if c["kind"] == "main"]
    subs = [c for c in chans if c["kind"] == "sub"]
    if not mains:
        raise ValueError("need at least one main channel")
    if len(subs) > 1:
        raise ValueError("legacy channels: at most one sub (use a topology for more)")
    xo, hp = params["crossover"], params["subHighpass"]
    edges, drivers, routes = [], [], []
    if subs:
        edges = [{"id": "xo", "kind": "crossover", "fcHz": xo["fcHz"], "type": xo.get("type", "lr"),
                  "order": xo["order"], "phase": xo.get("phase", "zero")},
                 {"id": "hp", "kind": "protect-hp", "fcHz": hp["fcHz"], "type": "lr", "order": hp["order"],
                  "phase": hp["phase"]}]
    for m in mains:
        drivers.append({"id": m["role"], "name": m["role"], "out": m["out"],
                        "band": {"low": "xo" if subs else None, "high": None}, "trimDb": 0, "group": "mains",
                        "kind": "main"})
        routes.append({"input": m["role"], "driver": m["role"], "gainDb": 0})
    for s in subs:
        drivers.append({"id": s["role"], "name": s["role"], "out": s["out"], "band": {"low": "hp", "high": "xo"},
                        "trimDb": 0, "group": "sub", "kind": "sub"})
        routes += [{"input": m["role"], "driver": s["role"], "gainDb": 0} for m in mains]
    inputs = [{"id": m["role"], "name": m["role"], "refDriver": m["role"]} for m in mains]
    return {"inputs": inputs, "drivers": drivers, "edges": edges, "routes": routes,
            "timingRefDriver": mains[0]["role"]}


class Plan:
    def __init__(self, topo, blackbox=False):
        self.topology = topo
        self.blackbox = blackbox            # D-065 default: drivers synthesised per output, so takes match by output
        self.edges = {e["id"]: e for e in topo.get("edges", [])}
        self.drivers = list(topo["drivers"])
        self.by_id = {d["id"]: d for d in self.drivers}
        self.inputs = list(topo["inputs"])
        self.feeds = {d["id"]: [] for d in self.drivers}        # driver → [(input id, linear gain)]
        self.of_input = {i["id"]: [] for i in self.inputs}       # input → [(driver id, linear gain)] in driver order
        seen = set()
        for r in topo["routes"]:
            key = (r["input"], r["driver"])
            if key in seen:
                raise ValueError(f"topology: duplicate route {key} (duplicate-route)")
            if r["input"] not in self.of_input or r["driver"] not in self.by_id:
                raise ValueError(f"topology: route {key} references an unknown input/driver (unknown-ref)")
            seen.add(key)
            g = 10 ** (float(r.get("gainDb", 0)) / 20)
            self.feeds[r["driver"]].append((r["input"], g))
        order = {d["id"]: k for k, d in enumerate(self.drivers)}
        for d in self.drivers:
            for i, g in self.feeds[d["id"]]:
                self.of_input[i].append((d["id"], g))
        for i in self.inputs:
            self.of_input[i["id"]].sort(key=lambda t: order[t[0]])
            if not self.of_input[i["id"]]:
                raise ValueError(f"topology: input {i['id']} feeds no driver (input-unrouted)")
        for d in self.drivers:
            for side in ("low", "high"):
                e = d["band"].get(side)
                if e is not None and e not in self.edges:
                    raise ValueError(f"topology: driver {d['id']} band.{side} → unknown edge {e} (unknown-ref)")
        self.components = self._components()

    # ---- structure ---------------------------------------------------------------------------------------------
    def edge(self, d, side):
        e = self.by_id[d]["band"].get(side)
        return None if e is None else self.edges[e]

    def kind(self, d):
        """'sub' for a driver whose low edge is a protective HP or open and whose high edge is a crossover (it plays the
        bottom of the system), else 'main' — only used to pick the legacy {main, sub} band defaults."""
        drv = self.by_id[d]
        if "kind" in drv:
            return drv["kind"]
        lo, hi = self.edge(d, "low"), self.edge(d, "high")
        return "sub" if (lo is None or lo["kind"] == "protect-hp") and hi is not None and hi["kind"] == "crossover" else "main"

    def _components(self):
        if not self.edges:
            # D-065 (AE): without a speaker setup all outputs form ONE component (one L0, common makeup); F-82's
            # level-outlier handles unrelated outputs. (1:1 routes would otherwise give one component per output.)
            routed = [d["id"] for d in self.drivers if self.feeds[d["id"]]]
            return [{"id": "c0", "drivers": routed,
                     "inputs": [i["id"] for i in self.inputs if self.of_input[i["id"]]]}] if routed else []
        parent = {}

        def find(x):
            while parent.setdefault(x, x) != x:
                x = parent[x]
            return x
        for d in self.drivers:
            for i, _ in self.feeds[d["id"]]:
                parent[find(("d", d["id"]))] = find(("i", i))
        comps, out = {}, []
        for d in self.drivers:
            if self.feeds[d["id"]]:
                comps.setdefault(find(("d", d["id"])), {"drivers": [], "inputs": []})["drivers"].append(d["id"])
        for i in self.inputs:
            r = find(("i", i["id"]))
            if r in comps:
                comps[r]["inputs"].append(i["id"])
        for k, (_, c) in enumerate(comps.items()):
            out.append({"id": f"c{k}", **c})
        return out

    def ref_driver(self, inp):
        i = next(x for x in self.inputs if x["id"] == inp)
        ref = i.get("refDriver")
        if ref in self.by_id and any(d == ref for d, _ in self.of_input[inp]):
            return ref
        raise ValueError(f"topology: input {inp} reference driver {ref!r} is not routed (ref-driver-not-routed)")

    def neighbours(self, inp, d):
        """Drivers of input `inp` that share a crossover edge with d: [(other driver, edge)]."""
        out = []
        mine = {self.by_id[d]["band"].get("low"), self.by_id[d]["band"].get("high")} - {None}
        for o, _ in self.of_input[inp]:
            if o == d:
                continue
            theirs = {self.by_id[o]["band"].get("low"), self.by_id[o]["band"].get("high")} - {None}
            for e in sorted(mine & theirs):
                if self.edges[e]["kind"] == "crossover":
                    out.append((o, self.edges[e]))
        return out

    def alignment_chain(self, comp):
        """F-83/F-84: BFS outward from each input's reference driver. Returns [(driver, [(input, neighbour, edge)])]
        in alignment order; a shared driver appears once, scored over every input whose chain reaches it."""
        aligned = set()
        for inp in comp["inputs"]:
            aligned.add(self.ref_driver(inp))
        chain, frontier = [], list(aligned)
        pending = [d for d in comp["drivers"] if d not in aligned]
        while pending:
            progress = False
            for d in list(pending):
                links = [(inp, n, e) for inp, _ in self.feeds[d] for n, e in self.neighbours(inp, d) if n in aligned]
                if links:
                    chain.append((d, links))
                    aligned.add(d)
                    pending.remove(d)
                    progress = True
            if not progress:
                raise ValueError(f"topology: drivers {pending} have no crossover path to a reference driver")
        return chain


def _fmt_xo(src, e):
    out = []
    if src.get("fcHz") is not None and src["fcHz"] != e["fcHz"]:
        out.append(f"{src['fcHz']} Hz")
    if src.get("order") is not None and src["order"] != e["order"]:
        out.append(f"order {src['order']}")
    return out


def _has_legacy(params):
    return bool(params.get("channels")) and "fcHz" in (params.get("crossover") or {})


def bb_topology(outs, names=None):
    """D-065 default (architecture §4.2): no speaker setup → every output is a black-box full-range channel: one input
    and one driver per output (ids in-/drv-{out+1} as the UI's projection), open band edges (bands from the measured
    −6 dB points, F-81c), routes 1:1, no edges (no crossover, no sub alignment, no protection, AP off)."""
    outs = sorted(set(int(o) for o in outs))
    names = names or {}
    drv = [{"id": f"drv-{o + 1}", "name": names.get(o, f"Output {o + 1}"), "out": o, "way": "full",
            "band": {"low": None, "high": None}, "trimDb": 0, "group": "outputs"} for o in outs]
    inp = [{"id": f"in-{o + 1}", "name": names.get(o, f"Output {o + 1}"), "refDriver": f"drv-{o + 1}"} for o in outs]
    return {"inputs": inp, "drivers": drv, "edges": [],
            "routes": [{"input": f"in-{o + 1}", "driver": f"drv-{o + 1}", "gainDb": 0} for o in outs],
            "timingRefDriver": f"drv-{outs[0] + 1}" if outs else None}


def no_edges(topo):
    return not topo.get("edges")


def resolve(params, measurements=None):
    """Plan for params. With a topology, it is taken as given (architecture §11.2, amendment 1 revised): the UI's
    resolver has already written the variant's phases into the edges. Guards: 'phase-mismatch' if the variant's
    crossover.phase / subHighpass.phase differ from the edges, 'legacy-xo-ignored' if its fc/order differ (edges win).
    Without a topology: stored legacy params (channels + crossover/HP fc) design as before; otherwise the D-065
    default (one full-range channel per output) from params.channels, else the measurements' outputs."""
    topo = params.get("topology")
    if not topo:
        if params.get("channels") and _has_legacy(params):
            plan = Plan(from_legacy(params))
            plan.warnings, plan.legacy = [], True
            return plan
        if params.get("channels"):
            outs = [c["out"] for c in params["channels"]]
            names = {c["out"]: c.get("role") for c in params["channels"] if c.get("role")}
        else:
            outs = sorted({ch["out"] for m in (measurements or []) for ch in m["channels"]})
            names = {}
        if not outs:
            raise ValueError("no outputs: neither a topology, channels nor measured outputs to design for")
        plan = Plan(bb_topology(outs, names), blackbox=True)
        plan.legacy = False
        plan.warnings = ["full-range-default: no speaker setup: each output is corrected as one full-range channel "
                         "for the room (no crossover, alignment or protection; D-065)"]
        return plan
    xo, hp = params.get("crossover") or {}, params.get("subHighpass") or {}
    warnings = []
    for e in topo.get("edges", []):
        src = xo if e["kind"] == "crossover" else hp if e["kind"] == "protect-hp" else None
        if not src:
            continue
        if "phase" in src and src["phase"] != e["phase"]:
            warnings.append(f"phase-mismatch: edge {e['id']} is {e['phase']}-phase, the variant says {src['phase']}; "
                            "the edge is used")
        if _fmt_xo(src, e):                                     # only values the variant actually states (never "None Hz")
            warnings.append(f"legacy-xo-ignored: edge {e['id']} uses {e['fcHz']} Hz / order {e['order']} from the "
                            f"topology; the variant's {', '.join(_fmt_xo(src, e))} is ignored")
    plan = Plan(topo)
    plan.warnings, plan.legacy = warnings, False
    return plan


def edge_factor(f, n, e, side):
    """|HP| (side 'low') or |LP| (side 'high') of an L-R edge, zero or minimum phase (F-32/F-80)."""
    if e["type"] != "lr":
        raise ValueError(f"edge {e['id']}: type {e['type']!r} (only 'lr')")
    hp, lp = lr_zero_phase(f, e["fcHz"], e["order"])
    x = hp if side == "low" else lp
    if e["phase"] == "minimum":
        return minphase(x, n)
    if e["phase"] == "zero":
        return x
    raise ValueError(f"edge {e['id']}: phase {e['phase']!r}")


def driver_band_defaults(plan, d, which, params):
    """Explicit correction/level band for driver d: {driverId: [lo, hi]} override; on the legacy path also the
    {main, sub} entry by kind. None → derive it (F-81, bands.py)."""
    table = params[which]["bandsHz"]
    if d in table:
        return tuple(table[d])
    if not params.get("topology"):
        k = plan.kind(d)
        if k in table:
            return tuple(table[k])
    return None


__all__ = ["Plan", "resolve", "from_legacy", "edge_factor", "driver_band_defaults", "np"]
