"""§11 layout geometry."""
import pytest

from cymatics.layout import geometry


def test_grid_size_and_positions():
    # N=7, cols=6 -> C=6, Rw=ceil(7/6)=2
    g = geometry(7, layout="grid", cols=6, cell=100, gap=10, padding=20)
    assert (g.cols, g.rows, g.cell) == (6, 2, 100)
    assert g.width == 2 * 20 + 6 * 100 + 5 * 10 == 690
    assert g.height == 2 * 20 + 2 * 100 + 1 * 10 == 250
    assert len(g.positions) == 7
    assert g.positions[0] == (20, 20)
    assert g.positions[5] == (20 + 5 * 110, 20)
    assert g.positions[6] == (20, 20 + 110)


def test_grid_fewer_plates_than_cols():
    g = geometry(3, layout="grid", cols=6, cell=100, gap=10, padding=20)
    assert (g.cols, g.rows) == (3, 1)
    assert g.width == 40 + 300 + 20
    assert g.height == 40 + 100


def test_strip_is_one_row():
    g = geometry(8, layout="strip", cols=3, cell=64, gap=8, padding=16)
    assert (g.cols, g.rows) == (8, 1)
    assert g.width == 2 * 16 + 8 * 64 + 7 * 8
    assert g.height == 2 * 16 + 64
    assert g.positions == [(16 + i * 72, 16) for i in range(8)]


@pytest.mark.parametrize("layout", ["strip", "grid"])
def test_plates_fit_uncropped_and_do_not_overlap(layout):
    g = geometry(13, layout=layout, cols=4, cell=50, gap=5, padding=7)
    for x, y in g.positions:
        assert x >= 7 and y >= 7
        assert x + g.cell <= g.width - 7 and y + g.cell <= g.height - 7
    boxes = set(g.positions)
    assert len(boxes) == 13
    for (x1, y1) in g.positions:
        for (x2, y2) in g.positions:
            if (x1, y1) != (x2, y2):
                assert abs(x1 - x2) >= g.cell + 5 or abs(y1 - y2) >= g.cell + 5


def test_grid_10_cols_4():
    g = geometry(10, "grid", cols=4, cell=100, gap=10, padding=20)
    assert (g.width, g.height) == (470, 360)
    assert (g.cols, g.rows) == (4, 3)
    assert g.positions[9] == (20 + 1 * 110, 20 + 2 * 110)


def test_defaults():
    g = geometry(1)
    assert (g.width, g.height) == (2 * 64 + 512, 2 * 64 + 512)
    assert g.positions == [(64, 64)]
