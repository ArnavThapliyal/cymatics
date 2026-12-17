"""Chladni plate wave field and nodal distance (spec §7, §10.1)."""
from __future__ import annotations

import numpy as np


def _eval_field(
    m: int,
    n: int,
    a: float,
    b: float,
    x: np.ndarray,
    y: np.ndarray,
    with_grad: bool = False,
) -> tuple[np.ndarray, np.ndarray | None, np.ndarray | None]:
    """Evaluate Chladni field f (and optionally gradient fx, fy) on separable 1D grids x, y."""
    denom = abs(a) + abs(b)
    if denom == 0.0:
        zeros = np.zeros((len(y), len(x)), dtype=np.float64)
        return (zeros, zeros, zeros) if with_grad else (zeros, None, None)

    n_pi = n * np.pi
    m_pi = m * np.pi
    cn_x = np.cos(n_pi * x)[None, :]
    cm_x = np.cos(m_pi * x)[None, :]
    cm_y = np.cos(m_pi * y)[:, None]
    cn_y = np.cos(n_pi * y)[:, None]

    f = (a * cm_y * cn_x + b * cn_y * cm_x) / denom
    if not with_grad:
        return f, None, None

    sn_x = np.sin(n_pi * x)[None, :]
    sm_x = np.sin(m_pi * x)[None, :]
    sm_y = np.sin(m_pi * y)[:, None]
    sn_y = np.sin(n_pi * y)[:, None]

    fx = (-a * n_pi * cm_y * sn_x - b * m_pi * cn_y * sm_x) / denom
    fy = (-a * m_pi * sm_y * cn_x - b * n_pi * sn_y * cm_x) / denom
    return f, fx, fy


def field(m: int, n: int, a: float, b: float, R: int) -> np.ndarray:
    """§7: Chladni field f on R x R pixel centres, indexed [row][col]."""
    if R < 1:
        raise ValueError(f"R must be >= 1, got {R}")
    coords = (np.arange(R, dtype=np.float64) + 0.5) / R
    f, _, _ = _eval_field(m, n, a, b, coords, coords, with_grad=False)
    return f


def nodal_distance(m: int, n: int, a: float, b: float, R: int) -> np.ndarray:
    """§7: First-order distance in pixels to the nodal line on an R x R grid."""
    if R < 1:
        raise ValueError(f"R must be >= 1, got {R}")
    coords = (np.arange(R, dtype=np.float64) + 0.5) / R
    f, fx, fy = _eval_field(m, n, a, b, coords, coords, with_grad=True)
    assert fx is not None and fy is not None
    grad_px = np.hypot(fx, fy) / R
    return np.abs(f) / np.maximum(grad_px, 1e-6)


def field_grid(m: int, n: int, a: float, b: float, S: int) -> np.ndarray:
    """§10.1: Chladni field f on S x S edge-inclusive grid, indexed [row][col]."""
    if S < 2:
        raise ValueError(f"S must be >= 2, got {S}")
    coords = np.arange(S, dtype=np.float64) / (S - 1)
    f, _, _ = _eval_field(m, n, a, b, coords, coords, with_grad=False)
    return f
