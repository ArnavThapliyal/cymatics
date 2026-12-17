"""Moment -> plate parameters (spec §6, §6.1)."""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from .analysis import FREQS, HOP, N_FFT, SR, band_energies, round2, spec_round


@dataclass(frozen=True)
class Plate:
    index: int  # 1-based
    t: float
    m: int
    n: int
    a: float
    b: float


def spectrum_at(P: np.ndarray, t: float, mode: str = "count") -> np.ndarray:
    """§6 analysis spectrum p at time t.

    mode="count" (Mode B): centered frames k0-2..k0+2 (clamped).
    mode="auto"  (Mode A): frames clear of the onset, k0+2..k0+6 (clamped to K-1).
    """
    K = P.shape[0]
    k0 = min(max(spec_round(t * SR / HOP), 0), K - 1)
    if mode == "auto":
        lo, hi = min(K - 1, k0 + 2), min(K - 1, k0 + 6)
    elif mode == "count":
        lo, hi = max(0, k0 - 2), min(K - 1, k0 + 2)
    else:
        raise ValueError(f"unknown mode {mode!r}")
    return np.mean(np.asarray(P[lo:hi + 1], dtype=np.float64), axis=0)


def _smooth5(p: np.ndarray) -> np.ndarray:
    """Centered width-5 moving average over bins; edges average the bins that exist."""
    n = len(p)
    c = np.concatenate(([0.0], np.cumsum(p)))
    j = np.arange(n)
    lo = np.maximum(0, j - 2)
    hi = np.minimum(n - 1, j + 2)
    return (c[hi + 1] - c[lo]) / (hi - lo + 1)


def params_from_spectrum(p) -> tuple[int, int, float, float]:
    """§6: (m, n, a, b) for an analysis spectrum p."""
    p = np.asarray(p, dtype=np.float64)
    if float(np.sum(p)) < 1e-6:
        return (1, 2, 1.00, -1.00)
    ps = _smooth5(p)

    # 1. m: dominant peak in 40..2000 Hz, parabolic refinement on ln(ps + 1e-12)
    search = np.nonzero((FREQS >= 40) & (FREQS <= 2000))[0]
    j0, j1 = int(search[0]), int(search[-1])
    jmax = j0 + int(np.argmax(ps[j0:j1 + 1]))  # np.argmax: ties -> lowest index
    delta = 0.0
    if jmax - 1 >= j0 and jmax + 1 <= j1:
        lm = math.log(ps[jmax - 1] + 1e-12)
        l0 = math.log(ps[jmax] + 1e-12)
        lp = math.log(ps[jmax + 1] + 1e-12)
        den = lm - 2 * l0 + lp
        if den != 0:
            delta = 0.5 * (lm - lp) / den
    f0 = min(max((jmax + delta) * SR / N_FFT, 40.0), 2000.0)
    m = 1 + spec_round(9 * math.log(f0 / 40) / math.log(2000 / 40))

    # 2. n: spectral centroid of ps over 30 <= f < 8000
    cm = (FREQS >= 30) & (FREQS < 8000)
    den = float(np.sum(ps[cm]))
    c = float(np.sum(FREQS[cm] * ps[cm])) / den if den > 0 else 100.0
    c = min(max(c, 100.0), 6000.0)
    n = 2 + spec_round(10 * math.log(c / 100) / math.log(6000 / 100))
    if n == m:
        n = n + 1
        if n > 12:
            n = m - 1

    # 3. a, b: bass vs treble balance (band energies per §3 of p)
    E = band_energies(p)
    bass = float(E[0] + E[1] + E[2])
    treble = float(E[6] + E[7])
    L = math.log((bass + 1e-12) / (treble + 1e-12))
    r = math.tanh((L - 3) / 3)
    s = 1.0 if r >= 0 else -1.0
    q = 1 - 0.65 * abs(r)
    return (int(m), int(n), 1.00, round2(s * q))


def feature_vector(p) -> np.ndarray:
    """§6.1: v_b = log(1 + E_b / (sum E + 1e-12) * 1000) over the 8 bands of p (not ps)."""
    p = np.asarray(p, dtype=np.float64)
    if float(np.sum(p)) < 1e-6:
        return np.zeros(8, dtype=np.float64)
    E = band_energies(p)
    return np.log(1.0 + E / (float(np.sum(E)) + 1e-12) * 1000.0)


def cos_sim(u: np.ndarray, v: np.ndarray) -> float:
    """§6.1: cosine similarity; 1 if both norms are 0, 0 if exactly one is 0."""
    nu, nv = float(np.linalg.norm(u)), float(np.linalg.norm(v))
    if nu == 0 and nv == 0:
        return 1.0
    if nu == 0 or nv == 0:
        return 0.0
    return float(np.dot(u, v)) / (nu * nv)
