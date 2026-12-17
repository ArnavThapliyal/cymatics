"""Style presets and overrides (spec §8)."""
from __future__ import annotations

from dataclasses import dataclass
import re


@dataclass(frozen=True)
class Style:
    color: str
    grain: float
    thickness: float
    glow: float


PRESETS: dict[str, Style] = {
    "classic_sand": Style(color="#E8D9B0", grain=0.70, thickness=1.5, glow=0.0),
    "obsidian_ink": Style(color="#111111", grain=0.00, thickness=2.5, glow=0.0),
    "neon_resonance": Style(color="#00F0FF", grain=0.15, thickness=2.0, glow=6.0),
}

_HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")


def _validate_color(color: str) -> str:
    if not isinstance(color, str) or not _HEX_COLOR_RE.fullmatch(color):
        raise ValueError(f"color must be #RRGGBB, got {color!r}")
    return color


def _validate_range(value: float, lo: float, hi: float, name: str) -> float:
    if isinstance(value, bool):
        raise ValueError(f"{name} must be a number in [{lo}, {hi}], got {value!r}")
    val = float(value)
    if not (lo <= val <= hi):
        raise ValueError(f"{name} must be in [{lo}, {hi}], got {value!r}")
    return val


def get_style(
    preset: str = "classic_sand",
    color: str | None = None,
    grain: float | None = None,
    thickness: float | None = None,
    glow: float | None = None,
) -> Style:
    """Return a Style from a named preset with validated optional overrides."""
    if preset not in PRESETS:
        raise ValueError(f"Unknown preset: {preset!r}")
    base = PRESETS[preset]
    return Style(
        color=base.color if color is None else _validate_color(color),
        grain=base.grain if grain is None else _validate_range(grain, 0.0, 1.0, "grain"),
        thickness=(
            base.thickness
            if thickness is None
            else _validate_range(thickness, 0.25, 20.0, "thickness")
        ),
        glow=base.glow if glow is None else _validate_range(glow, 0.0, 40.0, "glow"),
    )
