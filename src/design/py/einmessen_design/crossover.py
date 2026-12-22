"""Zero-phase Linkwitz-Riley crossover and sub high-pass (METHOD §7)."""
import numpy as np

from .correction import minphase


def lr_zero_phase(f, fc_hz, order):
    """(high-pass, low-pass) magnitudes, |HP| = x^n/(1+x^n), |LP| = 1/(1+x^n), x = f/fc. They sum to 1."""
    if order % 2:
        raise ValueError("crossover.order must be even (Linkwitz-Riley)")
    xn = (f / fc_hz) ** order
    return xn / (1 + xn), 1 / (1 + xn)


def sub_highpass(f, hp, n):
    """L-R style high-pass x^n/(1+x^n) at fcHz; zero phase or its minimum-phase version."""
    xn = (f / hp["fcHz"]) ** hp["order"]
    HP = xn / (1 + xn)
    if hp["phase"] == "minimum":
        return minphase(HP, n)
    if hp["phase"] == "zero":
        return HP
    raise ValueError(f"subHighpass.phase: {hp['phase']!r}")
