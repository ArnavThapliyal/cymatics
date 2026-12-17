"""Vector SVG frame and sheet renderer (spec §10, §11)."""
from __future__ import annotations

import math
from xml.sax.saxutils import quoteattr

import numpy as np
from skimage.measure import find_contours

from .field import field_grid
from .layout import Geometry
from .mapping import Plate
from .presets import Style


def _round2(v: float) -> float:
    sign = -1.0 if v < 0 else 1.0
    return sign * math.floor(abs(v) * 100.0 + 0.5) / 100.0


def _fmt_num(v: float) -> str:
    s = f"{v:.4f}".rstrip("0").rstrip(".")
    return "0" if s in ("", "-0") else s


def _build_filter_def(
    grain: float,
    T: float,
    G: float,
    seed: int,
    cell: int,
    filter_id: str,
) -> str:
    has_grain = grain > 0.0
    has_glow = G > 0.0
    if not has_grain and not has_glow:
        return ""

    disp_scale = _fmt_num(_round2(grain * T * 3.0))
    std_dev = _fmt_num(G / 2.0)
    filter_open = (
        f'<filter id="{filter_id}" filterUnits="userSpaceOnUse" '
        f'x="0" y="0" width="{cell}" height="{cell}">'
    )

    if has_grain and has_glow:
        return (
            f"{filter_open}"
            f'<feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="{seed}" result="noise"/>'
            f'<feDisplacementMap in="SourceGraphic" in2="noise" scale="{disp_scale}" xChannelSelector="R" yChannelSelector="G" result="grained"/>'
            f'<feGaussianBlur in="grained" stdDeviation="{std_dev}" result="blur"/>'
            f'<feMerge><feMergeNode in="blur"/><feMergeNode in="grained"/></feMerge>'
            f"</filter>"
        )
    if has_grain:
        return (
            f"{filter_open}"
            f'<feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="{seed}" result="noise"/>'
            f'<feDisplacementMap in="SourceGraphic" in2="noise" scale="{disp_scale}" xChannelSelector="R" yChannelSelector="G"/>'
            f"</filter>"
        )
    return (
        f"{filter_open}"
        f'<feGaussianBlur in="SourceGraphic" stdDeviation="{std_dev}" result="blur"/>'
        f'<feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>'
        f"</filter>"
    )


def _contour_path(contour: np.ndarray, scale: float) -> str:
    closed = len(contour) >= 3 and bool(np.allclose(contour[0], contour[-1], atol=1e-9))
    pts = contour[:-1] if closed else contour
    xs = pts[:, 1] * scale
    ys = pts[:, 0] * scale
    coords = " L ".join(f"{x:.2f},{y:.2f}" for x, y in zip(xs.tolist(), ys.tolist()))
    d = f"M {coords}" + (" Z" if closed else "")
    return f'<path d="{d}"/>'


def _frame_svg_body_with_id(
    plate: Plate,
    style: Style,
    cell: int,
    svg_res: int,
    filter_id: str | None,
) -> tuple[str, str]:
    T = style.thickness * cell / 512.0
    G = style.glow * cell / 512.0
    has_grain = style.grain > 0.0
    has_glow = G > 0.0

    if filter_id is None:
        if has_grain and has_glow:
            filter_id = "fx"
        elif has_grain:
            filter_id = "grain"
        elif has_glow:
            filter_id = "glow"

    defs_xml = (
        _build_filter_def(style.grain, T, G, plate.index, cell, filter_id)
        if filter_id is not None
        else ""
    )

    F = field_grid(plate.m, plate.n, plate.a, plate.b, svg_res)
    contours = find_contours(F, 0.0)
    scale = cell / (svg_res - 1)
    paths = "".join(_contour_path(c, scale) for c in contours if len(c) >= 2)

    filter_attr = f' filter="url(#{filter_id})"' if defs_xml else ""
    group_xml = (
        f'<g fill="none" stroke={quoteattr(style.color)} stroke-width="{_fmt_num(T)}" '
        f'stroke-linecap="round" stroke-linejoin="round"{filter_attr}>{paths}</g>'
    )
    return defs_xml, group_xml


def frame_svg_body(
    plate: Plate,
    style: Style,
    cell: int,
    svg_res: int = 256,
) -> tuple[str, str]:
    """§10: Return (defs_xml, group_xml) for a single frame."""
    return _frame_svg_body_with_id(plate, style, cell, svg_res, filter_id=None)


def render_frame_svg(
    plate: Plate,
    style: Style,
    cell: int,
    svg_res: int = 256,
) -> str:
    """§10: Render a standalone SVG document for one plate."""
    defs_xml, group_xml = frame_svg_body(plate, style, cell, svg_res=svg_res)
    defs_block = f"<defs>{defs_xml}</defs>" if defs_xml else ""
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{cell}" height="{cell}" '
        f'viewBox="0 0 {cell} {cell}">{defs_block}{group_xml}</svg>'
    )


def render_sheet_svg(
    plates: list[Plate],
    style: Style,
    geom: Geometry,
    svg_res: int = 256,
) -> str:
    """§11: Render an aligned SVG contact sheet of plates with transparent background."""
    if len(plates) != len(geom.positions):
        raise ValueError(
            f"Plate count ({len(plates)}) does not match geometry positions ({len(geom.positions)})"
        )

    G = style.glow * geom.cell / 512.0
    has_grain = style.grain > 0.0
    has_glow = G > 0.0

    defs_list: list[str] = []
    groups: list[str] = []
    shared_glow_added = False

    for plate, (x, y) in zip(plates, geom.positions):
        if has_grain and has_glow:
            fid: str | None = f"fx-{plate.index}"
        elif has_grain:
            fid = f"grain-{plate.index}"
        elif has_glow:
            fid = "glow"
        else:
            fid = None

        defs_xml, group_xml = _frame_svg_body_with_id(
            plate, style, geom.cell, svg_res=svg_res, filter_id=fid
        )
        if defs_xml:
            if has_grain:
                defs_list.append(defs_xml)
            elif not shared_glow_added:
                defs_list.append(defs_xml)
                shared_glow_added = True
        groups.append(f'<g transform="translate({x},{y})">{group_xml}</g>')

    defs_block = f"<defs>{''.join(defs_list)}</defs>" if defs_list else ""
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{geom.width}" height="{geom.height}" '
        f'viewBox="0 0 {geom.width} {geom.height}">{defs_block}{"".join(groups)}</svg>'
    )
