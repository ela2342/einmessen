"""Sub delay/polarity scan over all positions (METHOD §7)."""
import numpy as np

from .smoothing import smooth


def _pair_loss(a, b, rot):
    """Mean over the band of 20log|a + b·rot| − 20log(|a|+|b|); rot is (K, nf) → (K,)."""
    return np.mean(20 * np.log10(abs(a + b * rot)) - 20 * np.log10(abs(a) + abs(b)), axis=-1)


def scan(pairs_X, H_main, H_sub, grid, al):
    """pairs_X: list of (X_main, X_sub) per position × main channel, H_main: list matching pairs (filter of that
    main), H_sub: sub filter before delay/polarity.

    Score per (polarity, delay k): mean over pairs of the band-mean summation loss. Polarity +1 is scanned first
    with k ascending, ties keep the first (identical to design_fir.design).
    """
    ga = grid.fl[(grid.fl >= al["bandHz"][0]) & (grid.fl <= al["bandHz"][1])]
    k_lo = int(round(al["delayRangeMs"][0] * 1e-3 * grid.sr))
    k_hi = int(round(al["delayRangeMs"][1] * 1e-3 * grid.sr))
    ks = np.arange(k_lo, k_hi + 1)
    pol_opt = {"scan": (1, -1), "normal": (1,), "inverted": (-1,)}[al["polarity"]]
    Z = [(smooth(xm * hm, grid.f, ga, al["smoothingOct"]), smooth(xs * H_sub, grid.f, ga, al["smoothingOct"]))
         for (xm, xs), hm in zip(pairs_X, H_main)]
    base = np.exp(-2j * np.pi * np.outer(ks, ga) / grid.sr)
    mean, worst, cand = [], [], []
    loss_by_pol = {}
    for pol in pol_opt:
        rot = pol * base
        L = np.array([_pair_loss(a, b, rot) for a, b in Z])          # (pairs, K)
        mean.append(L.mean(axis=0)); worst.append(L.min(axis=0))
        cand += [(int(k), pol) for k in ks]
        loss_by_pol[pol] = L.mean(axis=0)
    mean = np.concatenate(mean); worst = np.concatenate(worst)
    i = int(np.argmax(mean))                                         # first maximum = strict '>' scan
    kd, pol = cand[i]
    no_align = float(np.mean([_pair_loss(a, b, np.ones((1, len(ga))))[0] for a, b in Z]))
    return {
        "subDelaySamples": kd, "subDelayMs": kd / grid.sr * 1e3, "polarity": pol,
        "lossDb": float(mean[i]), "worstDb": float(worst[i]), "lossNoAlignDb": no_align,
        "scan": {"delayMs": (ks / grid.sr * 1e3).astype(np.float32),
                 "lossDb": loss_by_pol.get(1, np.full(len(ks), np.nan)).astype(np.float32),
                 "lossDbInverted": loss_by_pol.get(-1, np.full(len(ks), np.nan)).astype(np.float32)},
    }


def pair_loss_at(pairs_X, H_main, H_sub, grid, al, rot):
    """Mean summation loss (dB) over the given pairs for one fixed rotation rot (pol·e^(−jωk) on the band grid) —
    the F-84 per-input report for a shared driver."""
    ga = grid.fl[(grid.fl >= al["bandHz"][0]) & (grid.fl <= al["bandHz"][1])]
    vals = []
    for (xm, xs), hm in zip(pairs_X, H_main):
        a = smooth(xm * hm, grid.f, ga, al["smoothingOct"])
        b = smooth(xs * H_sub, grid.f, ga, al["smoothingOct"])
        vals.append(float(_pair_loss(a, b, rot[None, :])[0]))
    return float(np.mean(vals))
