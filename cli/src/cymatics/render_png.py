"""Raster PNG frame renderer (spec §9)."""
from __future__ import annotations

import math

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

from .field import nodal_distance
from .mapping import Plate
from .presets import Style


def _parse_rgb(hex_color: str) -> tuple[int, int, int]:
    c = hex_color.lstrip("#")
    return int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)


def _spec_round(x: float) -> int:
    return int(math.floor(x + 0.5))


def render_frame_png(plate: Plate, style: Style, cell: int) -> Image.Image:
    """§9: Render a single RGBA cell x cell frame with transparent background."""
    if cell < 1:
        raise ValueError(f"cell must be >= 1, got {cell}")

    scale = cell / 512.0
    T = style.thickness * scale
    G = style.glow * scale

    dist = nodal_distance(plate.m, plate.n, plate.a, plate.b, cell)
    A = np.clip(T / 2.0 + 0.5 - dist, 0.0, 1.0) * (1.0 - 0.6 * style.grain)

    if style.grain > 0.0:
        count = _spec_round(style.grain * cell * cell * 0.12)
        if count > 0:
            sigma = 1.5 * T + 3.0
            w_flat = np.exp(-((dist / sigma) ** 2)).ravel()
            grain_flat = np.zeros(cell * cell, dtype=np.float64)
            rng = np.random.default_rng(plate.index)

            accepted = 0
            drawn = 0
            max_draws = 40 * count
            n_pixels = cell * cell

            while accepted < count and drawn < max_draws:
                batch = min(max_draws - drawn, max(4096, (count - accepted) * 8))
                idx = rng.integers(0, n_pixels, size=batch)
                prob = rng.random(size=batch)
                acc_idx = idx[prob < w_flat[idx]]
                need = count - accepted
                if len(acc_idx) > need:
                    acc_idx = acc_idx[:need]
                if len(acc_idx) > 0:
                    u = rng.uniform(0.35, 1.0, size=len(acc_idx))
                    np.add.at(grain_flat, acc_idx, u)
                    accepted += len(acc_idx)
                drawn += batch

            A_grain = np.minimum(1.0, grain_flat.reshape(cell, cell))
            A = np.maximum(A, A_grain)

    if G > 0.0:
        A_glow = 0.8 * gaussian_filter(A, sigma=G / 2.0, mode="constant", cval=0.0)
        A_glow = np.where(A_glow < 0.02, 0.0, A_glow)
        A = A + A_glow * (1.0 - A)

    alpha_u8 = np.clip(np.floor(255.0 * A + 0.5), 0, 255).astype(np.uint8)

    r, g, b = _parse_rgb(style.color)
    rgba = np.empty((cell, cell, 4), dtype=np.uint8)
    rgba[..., 0] = r
    rgba[..., 1] = g
    rgba[..., 2] = b
    rgba[..., 3] = alpha_u8
    return Image.fromarray(rgba, mode="RGBA")
