"""§9 PNG, §10 SVG, §11 sheets."""
import xml.etree.ElementTree as ET

import numpy as np
import pytest

from cymatics.layout import compose_png, geometry
from cymatics.mapping import Plate
from cymatics.presets import PRESETS, get_style
from cymatics.render_png import render_frame_png
from cymatics.render_svg import render_frame_svg, render_sheet_svg

SVG_NS = "{http://www.w3.org/2000/svg}"
CELL = 128
# a = b -> f = 1 at the corners (off the nodal lines), so corners must be transparent
PLATE = Plate(1, 0.0, 3, 5, 0.71, 0.71)


def _tags(root):
    return [el.tag.replace(SVG_NS, "") for el in root.iter()]


def test_presets_table():
    assert set(PRESETS) >= {"classic_sand", "obsidian_ink", "neon_resonance"}
    s = get_style("classic_sand")
    assert (s.color.upper(), s.grain, s.thickness, s.glow) == ("#E8D9B0", 0.70, 1.5, 0)


@pytest.mark.parametrize("preset", ["classic_sand", "obsidian_ink", "neon_resonance"])
def test_png_frame(preset):
    img = render_frame_png(PLATE, get_style(preset), CELL)
    assert img.mode == "RGBA"
    assert img.size == (CELL, CELL)
    alpha = np.asarray(img)[:, :, 3]
    for y, x in [(0, 0), (0, CELL - 1), (CELL - 1, 0), (CELL - 1, CELL - 1)]:
        assert alpha[y, x] == 0, f"corner {(x, y)} alpha {alpha[y, x]}"
    assert (alpha > 0).sum() > CELL  # line pixels exist
    assert (alpha == 0).sum() > CELL * CELL // 4  # mostly transparent


def test_png_line_colour():
    # cell 512 -> T = 2.5 px, so A_line = clamp(T/2 + 0.5 - dist) reaches 1 on the line (§9).
    # (At cell 128, T = 0.625 and the max alpha is ~0.81*255 by spec.)
    s = get_style("obsidian_ink")
    rgba = np.asarray(render_frame_png(PLATE, s, 512))
    on = rgba[:, :, 3] > 0
    assert on.any()
    assert (rgba[on][:, :3] == [0x11, 0x11, 0x11]).all()
    assert rgba[:, :, 3].max() == 255


def test_png_deterministic():
    s = get_style("classic_sand")
    a = np.asarray(render_frame_png(PLATE, s, CELL))
    b = np.asarray(render_frame_png(PLATE, s, CELL))
    assert (a == b).all()


@pytest.mark.parametrize("preset", ["classic_sand", "obsidian_ink", "neon_resonance"])
def test_svg_frame(preset):
    doc = render_frame_svg(PLATE, get_style(preset), CELL, svg_res=64)
    root = ET.fromstring(doc)
    assert root.tag == SVG_NS + "svg"
    assert root.get("width") == str(CELL) and root.get("height") == str(CELL)
    assert root.get("viewBox") == f"0 0 {CELL} {CELL}"
    tags = _tags(root)
    assert "path" in tags
    assert "rect" not in tags and "text" not in tags
    for p in root.iter(SVG_NS + "path"):
        assert p.get("d", "").startswith("M")


def test_sheet_png_transparent_and_sized():
    plates = [Plate(i + 1, i * 0.5, 2 + i % 3, 5 + i % 4, 0.71, 0.71) for i in range(5)]
    s = get_style("obsidian_ink")
    g = geometry(len(plates), layout="grid", cols=3, cell=64, gap=8, padding=16)
    sheet = compose_png([render_frame_png(p, s, 64) for p in plates], g)
    assert sheet.mode == "RGBA"
    assert sheet.size == (g.width, g.height)
    alpha = np.asarray(sheet)[:, :, 3]
    assert (alpha[:16, :] == 0).all() and (alpha[:, :16] == 0).all()  # padding
    assert (alpha[-16:, :] == 0).all() and (alpha[:, -16:] == 0).all()
    assert (alpha[:, 16 + 64:16 + 64 + 8] == 0).all()  # gap between columns
    # empty slot (row 2, col 3) stays transparent
    x, y = 16 + 2 * 72, 16 + 72
    assert (alpha[y:y + 64, x:x + 64] == 0).all()


def test_sheet_svg():
    plates = [Plate(i + 1, i * 0.5, 2 + i, 6 + i, 0.71, 0.71) for i in range(3)]
    g = geometry(3, layout="strip", cell=64, gap=8, padding=16)
    root = ET.fromstring(render_sheet_svg(plates, get_style("classic_sand"), g, svg_res=48))
    assert root.get("width") == str(g.width) and root.get("height") == str(g.height)
    tags = _tags(root)
    assert "rect" not in tags and "text" not in tags and "path" in tags
    translates = [el.get("transform") for el in root.iter(SVG_NS + "g")
                  if (el.get("transform") or "").startswith("translate")]
    assert translates == [f"translate({x},{y})" for x, y in g.positions]
