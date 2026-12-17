"""Audio loading, STFT, bands and onset envelope (spec §1-§4)."""
from __future__ import annotations

import math
from pathlib import Path

import numpy as np

SR = 22050
N_FFT = 2048
HOP = 512
BAND_EDGES = [30, 60, 120, 250, 500, 1000, 2000, 4000, 8000]

# bin frequencies f_j = j * SR / N_FFT, j = 0..N_FFT/2
FREQS = np.arange(N_FFT // 2 + 1, dtype=np.float64) * SR / N_FFT


def spec_round(x: float) -> int:
    """Round half away from zero (spec: floor(x + 0.5) for x >= 0)."""
    return int(math.floor(x + 0.5)) if x >= 0 else -int(math.floor(-x + 0.5))


def round2(v: float) -> float:
    """Spec round2: 2-decimal rounding, half away from zero."""
    s = 1.0 if v > 0 else (-1.0 if v < 0 else 0.0)
    return s * math.floor(abs(v) * 100 + 0.5) / 100


def round3(v: float) -> float:
    """3-decimal rounding, half away from zero (frames.json `t`)."""
    s = 1.0 if v > 0 else (-1.0 if v < 0 else 0.0)
    return s * math.floor(abs(v) * 1000 + 0.5) / 1000


def load_audio(path: str | Path) -> np.ndarray:
    """§1: decode, mono, resample to SR, peak-normalise. Returns float64."""
    import librosa

    y, _ = librosa.load(str(path), sr=SR, mono=True)
    y = np.asarray(y, dtype=np.float64)
    peak = float(np.max(np.abs(y))) if y.size else 0.0
    if peak > 1e-9:
        y = y / peak
    return y


def stft_power(y: np.ndarray) -> np.ndarray:
    """§2: centered, zero-padded, periodic-Hann power spectrogram, shape (K, 1025)."""
    y = np.asarray(y, dtype=np.float64)
    K = len(y) // HOP + 1
    half = N_FFT // 2
    padded = np.zeros(K * HOP + N_FFT, dtype=np.float64)
    padded[half:half + len(y)] = y
    # frame k covers samples [k*HOP - half, k*HOP + half) == padded[k*HOP : k*HOP + N_FFT]
    idx = np.arange(K)[:, None] * HOP + np.arange(N_FFT)[None, :]
    i = np.arange(N_FFT, dtype=np.float64)
    w = 0.5 - 0.5 * np.cos(2 * np.pi * i / N_FFT)
    spec = np.fft.rfft(padded[idx] * w[None, :], n=N_FFT, axis=1)
    return (spec.real ** 2 + spec.imag ** 2).astype(np.float64)


def band_energies(p: np.ndarray) -> np.ndarray:
    """§3: 8 band energies of a power spectrum p (length 1025)."""
    p = np.asarray(p, dtype=np.float64)
    out = np.zeros(len(BAND_EDGES) - 1, dtype=np.float64)
    for b in range(len(out)):
        mask = (FREQS >= BAND_EDGES[b]) & (FREQS < BAND_EDGES[b + 1])
        out[b] = float(np.sum(p[mask]))
    return out


def onset_envelope(P: np.ndarray) -> np.ndarray:
    """§4: spectral-flux onset envelope, normalised, smoothed (width 3), shape (K,)."""
    P = np.asarray(P, dtype=np.float64)
    K = P.shape[0]
    L = np.log(1.0 + 100.0 * np.sqrt(P))
    flux = np.zeros(K, dtype=np.float64)
    if K > 1:
        flux[1:] = np.sum(np.maximum(0.0, L[1:] - L[:-1]), axis=1)
    mx = float(np.max(flux)) if K else 0.0
    if mx > 0:
        flux = flux / mx
    env = np.zeros(K, dtype=np.float64)
    for k in range(K):
        lo, hi = max(0, k - 1), min(K - 1, k + 1)
        env[k] = float(np.mean(flux[lo:hi + 1]))
    return env
