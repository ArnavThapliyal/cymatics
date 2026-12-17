"""Sheet layout geometry and PNG composition (spec §11)."""
from __future__ import annotations

import math
from dataclasses import dataclass

from PIL import Image


@dataclass(frozen=True)
class Geometry:
    width: int
    height: int
    cols: int
    rows: int
    cell: int
    positions: list[tuple[int, int]]


def geometry(
    n: int,
    layout: str = "grid",
    cols: int = 6,
    cell: int = 512,
    gap: int = 32,
    padding: int = 64,
) -> Geometry:
    """§11: Compute contact-sheet dimensions and per-plate top-left positions."""
    if n < 0:
        raise ValueError(f"n must be >= 0, got {n}")
    if layout not in ("strip", "grid"):
        raise ValueError(f"Unknown layout: {layout!r}")
    if layout == "grid" and cols < 1:
        raise ValueError(f"cols must be >= 1, got {cols}")
    if cell < 1:
        raise ValueError(f"cell must be >= 1, got {cell}")

    if n == 0:
        w = 2 * padding
        h = 2 * padding
        return Geometry(width=w, height=h, cols=0, rows=0, cell=cell, positions=[])

    if layout == "strip":
        c = n
        r = 1
    else:
        c = min(cols, n)
        r = math.ceil(n / cols)

    width = 2 * padding + c * cell + (c - 1) * gap
    height = 2 * padding + r * cell + (r - 1) * gap
    positions = [
        (padding + (i % c) * (cell + gap), padding + (i // c) * (cell + gap))
        for i in range(n)
    ]
    return Geometry(width=width, height=height, cols=c, rows=r, cell=cell, positions=positions)


def compose_png(frames: list[Image.Image], geom: Geometry) -> Image.Image:
    """§11: Compose RGBA frames onto a transparent contact-sheet PNG."""
    if len(frames) != len(geom.positions):
        raise ValueError(
            f"Frame count ({len(frames)}) does not match geometry positions ({len(geom.positions)})"
        )
    sheet = Image.new("RGBA", (geom.width, geom.height), (0, 0, 0, 0))
    for frame, (x, y) in zip(frames, geom.positions):
        rgba = frame if frame.mode == "RGBA" else frame.convert("RGBA")
        sheet.paste(rgba, (x, y))
    return sheet
