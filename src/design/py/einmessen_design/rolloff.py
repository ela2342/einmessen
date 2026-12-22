"""Low-end roll-off model and its inverse all-pass (METHOD §8)."""
import numpy as np

from .correction import minphase


def rolloff_model(M_sub, T, grid, pc):
    """R (dB on FL) = min(0, M_sub − T) below rolloffTopHz, faded to 0 over rolloffFadeHz above it; below fitLoHz
    continued at slopeDbPerOct from its value at fitLoHz, floored at floorDb."""
    fl = grid.fl
    top, fade = pc["rolloffTopHz"], pc["rolloffFadeHz"]
    R = np.minimum(0.0, M_sub - T)
    R = np.where(fl > top + fade, 0.0, R * np.clip((top + fade - fl) / fade, 0, 1))
    r_lo = grid.at(R, pc["fitLoHz"])
    return np.where(fl < pc["fitLoHz"],
                    np.maximum(pc["floorDb"], r_lo - pc["slopeDbPerOct"] * np.log2(pc["fitLoHz"] / fl)), R)


def override_on_fl(override, grid):
    """A roll-off model given on any grid ({'f','db'}) → dB on FL (linear in log2 f, held at the ends)."""
    of = np.asarray(override["f"], dtype=float)
    od = np.asarray(override["db"], dtype=float)
    if of.shape == grid.fl.shape and np.array_equal(of, grid.fl):
        return od.copy()
    return np.interp(np.log2(grid.fl), np.log2(of), od)


def allpass(R, grid):
    """(AP, Rmin): AP = conj(Rmin)/|Rmin| (|AP| = 1, opposite phase of the minimum-phase roll-off)."""
    Rmin = minphase(10 ** (grid.to_lin(R) / 20), grid.n)
    return np.conj(Rmin) / np.maximum(abs(Rmin), 1e-12), Rmin
