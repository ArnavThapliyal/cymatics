"""Slicing audio into moments and plates (spec §5)."""
from __future__ import annotations

from pathlib import Path

import numpy as np

from .analysis import HOP, SR, load_audio, onset_envelope, spec_round, stft_power
from .mapping import Plate, cos_sim, feature_vector, params_from_spectrum, spectrum_at


def moments_count(duration: float, count: int) -> list[float]:
    """§5 Mode B: t_i = (i + 0.5) * duration / N, N clamped to 1..200."""
    N = min(max(int(count), 1), 200)
    return [(i + 0.5) * duration / N for i in range(N)]


def plates_count(P, duration, count) -> list[Plate]:
    """§5 Mode B plates (no dedup)."""
    plates = []
    for i, t in enumerate(moments_count(duration, count)):
        m, n, a, b = params_from_spectrum(spectrum_at(P, t))
        plates.append(Plate(i + 1, t, m, n, a, b))
    return plates


def _peaks(env: np.ndarray, sensitivity: float) -> list[int]:
    K = len(env)
    W = max(1, spec_round(0.10 * SR / HOP))
    delta = 0.02 + 0.30 * (1 - sensitivity)
    out = []
    for k in range(1, K - 1):
        lo, hi = max(0, k - W), min(K - 1, k + W)
        if env[k] != np.max(env[lo:hi + 1]):
            continue
        lo3, hi3 = max(0, k - 3 * W), min(K - 1, k + 3 * W)
        if env[k] >= float(np.mean(env[lo3:hi3 + 1])) + delta:
            out.append(k)
    return out


def opening_frame(P) -> int:
    """§5 step 2: first frame with sum_j P[k][j] >= 1e-6 (skips leading silence); 0 if none."""
    nz = np.nonzero(np.sum(np.asarray(P, dtype=np.float64), axis=1) >= 1e-6)[0]
    return int(nz[0]) if nz.size else 0


def plates_auto(P, duration, sensitivity=0.5, dedup=0.02, min_gap=0.4, max_plates=60) -> list[Plate]:
    """§5 Mode A: onset peaks -> min-gap -> dedup -> max_plates -> fallback (Mode B, N=8)."""
    P = np.asarray(P, dtype=np.float64)
    env = onset_envelope(P)
    # 2. peaks (k in 1..K-2) plus the opening candidate k_open with strength 0
    peaks = _peaks(env, sensitivity)
    # 6. fallback: no real onset peaks (only the opening candidate) -> Mode B, N = 8
    if not peaks:
        return plates_count(P, duration, 8)
    k_open = opening_frame(P)
    # time order; if k_open coincides with a peak, the peak (stronger) wins via min-gap below
    cands = sorted([(k_open, 0.0)] + [(k, float(env[k])) for k in peaks], key=lambda c: c[0])

    # 3. min-gap (closer and strictly stronger replaces the last kept one)
    kept: list[tuple[int, float]] = []
    for k, s in cands:
        t = k * HOP / SR
        if not kept or t - kept[-1][0] * HOP / SR >= min_gap:
            kept.append((k, s))
        elif s > kept[-1][1]:
            kept[-1] = (k, s)

    # 4. dedup in time order
    sel: list[tuple[int, float, tuple, np.ndarray, float]] = []
    for k, s in kept:
        t = k * HOP / SR
        p = spectrum_at(P, t, mode="auto")
        params = params_from_spectrum(p)
        feat = feature_vector(p)
        if any(params == s[2] for s in sel):
            continue
        if any(1 - cos_sim(feat, s[3]) < dedup for s in sel):
            continue
        sel.append((k, t, params, feat, s))

    # 5. cap: strongest max_plates (ties -> earlier), then time order
    if len(sel) > max_plates:
        order = sorted(range(len(sel)), key=lambda i: (-sel[i][4], sel[i][0]))
        keep = sorted(order[:max_plates])
        sel = [sel[i] for i in keep]

    return [Plate(i + 1, t, *params) for i, (_, t, params, _, _) in enumerate(sel)]


def analyse(path, mode="auto", count=16, **auto_kw) -> tuple[list[Plate], float]:
    """Load audio and return (plates, duration)."""
    y = load_audio(Path(path))
    duration = len(y) / SR
    P = stft_power(y)
    if mode == "count":
        return plates_count(P, duration, count), duration
    if mode != "auto":
        raise ValueError(f"unknown mode {mode!r}")
    return plates_auto(P, duration, **auto_kw), duration
