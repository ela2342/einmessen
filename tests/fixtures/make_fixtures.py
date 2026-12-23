#!/usr/bin/env python3
"""Generate the REW fixtures for the einmessen tests (docs/test-plan.md §1.2). Idempotent.

    nix develop ~/hacks/rew-api --command python3 -I tests/fixtures/make_fixtures.py [--no-golden]

Writes tests/fixtures/rew/ (not committed):
  new/, old/   one float32 LE file per IR (<POS>_<CH>.f32) + manifest.json
  ref/         the FIR_EA*/FIR_EA0* WAVs as used in REAPER
  golden_EA.npz/.json, golden_EA0.npz/.json   regenerated from rew-api design_fir.design()/to_fir()
and tests/fixtures/mic/7161942.txt: the UMIK-1 calibration design_fir.py uses (versioned, D-030).
"""
import argparse, json, os, shutil, sys, time
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "rew")
PRIVATE = os.path.join(HERE, "mic")              # versioned since D-030 (owner: the mic cal may go into the repo)
CAL_DST = os.path.join(PRIVATE, "7161942.txt")   # original name (UMIK-1 serial), shared with tests/py/unit
REWAPI = os.path.expanduser(os.environ.get("REW_API", "~/hacks/rew-api"))
SETS = {"new": os.path.join(REWAPI, "design", "irs.npz"),
        "old": os.path.join(REWAPI, "design", "old_position_1", "irs.npz")}
CAL_SRC = os.path.expanduser(os.environ.get("MIC_CAL", "~/Downloads/7161942.txt"))
SR = 48000
# variant name -> design_fir settings (README / METHOD §13 command lines)
VARIANTS = {"EA": dict(USE_AP=True, HP_MINPHASE=False, PRE=0.500),
            "EA0": dict(USE_AP=False, HP_MINPHASE=True, PRE=0.050)}
SHELF = 5.0


def convert(which, src):
    z = np.load(src)
    d = os.path.join(OUT, which); os.makedirs(d, exist_ok=True)
    items = []
    for k in sorted(z.files):
        if k.endswith("_t0"):
            continue
        pos, ch = k.rsplit("_", 1)
        x = z[k]
        x32 = x.astype("<f4")
        if not np.array_equal(x32.astype(float), x):
            sys.exit(f"{src}:{k} is not exactly representable in float32; refusing to lose precision")
        fn = f"{k}.f32"; x32.tofile(os.path.join(d, fn))
        items.append(dict(key=k, position=pos, channel=ch, file=fn, t0=float(z[k + "_t0"]), n=int(len(x))))
    m = dict(sr=SR, n=items[0]["n"], source=os.path.abspath(src), items=items,
             positions=sorted({i["position"] for i in items}, key=lambda p: (p != "MLP", p)))
    json.dump(m, open(os.path.join(d, "manifest.json"), "w"), indent=1)
    print(f"{which}: {len(items)} IRs from {src}")


def read_wav_f32(path):
    """Minimal reader for the float32 WAVs written by design_fir.write_wav (independent of scipy)."""
    b = open(path, "rb").read(); i = 12; fmt = data = None
    while i < len(b):
        cid, size = b[i:i + 4], int.from_bytes(b[i + 4:i + 8], "little")
        if cid == b"fmt ": fmt = b[i + 8:i + 8 + size]
        if cid == b"data": data = b[i + 8:i + 8 + size]
        i += 8 + size + (size & 1)
    nc = int.from_bytes(fmt[2:4], "little")
    return np.frombuffer(data, dtype="<f4").reshape(-1, nc)


def golden():
    os.environ["MIC_CAL"] = CAL_DST
    sys.path.insert(0, os.path.join(REWAPI, "scripts"))
    import design_fir as D
    irs = D.load_irs()                      # reads the rew-api irs.npz cache, no REW API access
    if os.path.abspath(os.path.join(D.DESIGN, "irs.npz")) != os.path.abspath(SETS["new"]):
        sys.exit("design_fir would load a different irs.npz")
    t = time.time(); D.R_OVERRIDE = D.rolloff_from(SETS["old"], SHELF)
    print(f"roll-off model from old seat: {time.time() - t:.0f} s")
    for name, cfg in VARIANTS.items():
        for k, v in cfg.items():
            setattr(D, k, v)
        t = time.time(); H, I = D.design(SHELF, irs, verbose=False)
        out = dict(FL=D.FL, T=I["T"], R=I["R"], AP=I["AP"], L0=I["L0"], delay=I["delay"], pol=I["pol"],
                   loss=I["loss"], worst=I["worst"], loss0=I["loss0"], pre=D.PRE, post=D.POST, shelf=SHELF)
        scal = dict(variant=name, positions=D.POS, shelf=SHELF, pre=D.PRE, post=D.POST, use_ap=D.USE_AP,
                    hp_minphase=D.HP_MINPHASE, L0=float(I["L0"]), lv={k: float(v) for k, v in I["lv"].items()},
                    delay=int(I["delay"]), pol=int(I["pol"]), loss=float(I["loss"]), worst=float(I["worst"]))
        for ch in D.CH:
            y, hw, lost = D.to_fir(H[ch])
            out.update({f"fir_{ch}": y, f"H_{ch}": H[ch], f"Hw_{ch}": hw, f"M_{ch}": I["M"][ch], f"C_{ch}": I["C"][ch]})
            scal[f"truncation_db_{ch}"] = float(lost)
        np.savez(os.path.join(OUT, f"golden_{name}.npz"), **out)
        # compare with the WAVs actually in use (float32); reports staleness, doesn't fail
        tops, sub = (os.path.join(OUT, "ref", f"FIR_{name}_{s}.wav") for s in ("Tops", "Sub"))
        if os.path.exists(tops):
            w = {"L": read_wav_f32(tops)[:, 0], "R": read_wav_f32(tops)[:, 1], "Sub": read_wav_f32(sub)[:, 0]}
            scal["wav_max_abs_diff_rel"] = {ch: float(np.max(abs(w[ch] - out[f"fir_{ch}"])) / np.max(abs(out[f"fir_{ch}"])))
                                            if len(w[ch]) == len(out[f"fir_{ch}"]) else f"length {len(w[ch])} vs {len(out[f'fir_{ch}'])}"
                                            for ch in D.CH}
        json.dump(scal, open(os.path.join(OUT, f"golden_{name}.json"), "w"), indent=1)
        print(f"golden {name}: {time.time() - t:.0f} s, delay {I['delay']} pol {I['pol']} L0 {I['L0']:.3f}; "
              f"vs WAV: {scal.get('wav_max_abs_diff_rel')}")


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--no-golden", action="store_true"); a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    for which, src in SETS.items():
        convert(which, src)
    os.makedirs(PRIVATE, exist_ok=True)
    shutil.copyfile(CAL_SRC, CAL_DST); print("cal:", CAL_SRC)
    os.makedirs(os.path.join(OUT, "ref"), exist_ok=True)
    for name in VARIANTS:
        for s in ("Tops", "Sub"):
            p = os.path.join(REWAPI, "design", f"FIR_{name}_{s}.wav")
            if os.path.exists(p): shutil.copyfile(p, os.path.join(OUT, "ref", os.path.basename(p)))
    if not a.no_golden:
        golden()


if __name__ == "__main__":
    main()
