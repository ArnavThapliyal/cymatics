"""End-to-end CLI run (§12)."""
import json
import os
import subprocess
import sys

import pytest
from PIL import Image

from cymatics.cli import main


def test_cli_end_to_end(golden, tmp_path):
    out = tmp_path / "out"
    rc = main([str(golden / "sections.wav"), "--cell", "128", "--svg-res", "64",
               "--out", str(out), "--workers", "2"])
    assert rc == 0
    for name in ["frame_001.png", "frame_001.svg", "sheet.png", "sheet.svg", "frames.json"]:
        assert (out / name).is_file(), name

    doc = json.loads((out / "frames.json").read_text())
    assert doc["source"] == "sections.wav"
    assert doc["mode"] == "auto"
    assert abs(doc["duration"] - 6.0) < 1e-3
    assert isinstance(doc["settings"], dict)
    frames = doc["frames"]
    assert len(frames) >= 3
    assert [f["index"] for f in frames] == list(range(1, len(frames) + 1))
    assert frames[0]["t"] == 0.0
    for f in frames:
        assert set(f) == {"index", "t", "m", "n", "a", "b"}
        assert round(f["t"], 3) == f["t"]
        assert (out / f"frame_{f['index']:03d}.png").is_file()
        assert (out / f"frame_{f['index']:03d}.svg").is_file()

    with Image.open(out / "frame_001.png") as im:
        assert im.mode == "RGBA" and im.size == (128, 128)
    with Image.open(out / "sheet.png") as im:
        n = len(frames)
        c = min(6, n)
        rows = -(-n // 6)
        assert im.size == (2 * 64 + c * 128 + (c - 1) * 32, 2 * 64 + rows * 128 + (rows - 1) * 32)
        assert im.getpixel((0, 0))[3] == 0


def test_cli_count_mode_png_only_no_sheet(golden, tmp_path):
    out = tmp_path / "o"
    rc = main([str(golden / "sine_110.wav"), "--mode", "count", "--count", "3", "--cell", "64",
               "--format", "png", "--no-sheet", "--out", str(out), "--workers", "1"])
    assert rc == 0
    assert sorted(p.name for p in out.iterdir()) == [
        "frame_001.png", "frame_002.png", "frame_003.png", "frames.json"]
    doc = json.loads((out / "frames.json").read_text())
    assert [f["t"] for f in doc["frames"]] == [0.333, 1.0, 1.667]


def _assert_usage_error(capsys, rc, out_dir, needle):
    assert rc == 2
    err = capsys.readouterr().err
    lines = err.strip().splitlines()
    assert len(lines) == 1, err
    assert lines[0].startswith("cymatics: error: ")
    assert needle in lines[0]
    assert "Traceback" not in err
    assert not out_dir.exists()  # nothing written on a usage error


def test_cli_missing_file(tmp_path, capsys):
    out = tmp_path / "x"
    rc = main([str(tmp_path / "nope.wav"), "--out", str(out)])
    _assert_usage_error(capsys, rc, out, "not found")


def test_cli_undecodable_file(tmp_path, capsys):
    bad = tmp_path / "bad.wav"
    bad.write_text("this is not audio\n")
    out = tmp_path / "x"
    rc = main([str(bad), "--out", str(out)])
    _assert_usage_error(capsys, rc, out, "cannot decode")


@pytest.mark.parametrize("kind", ["garbage", "badflag"])
def test_cli_real_process_stderr_is_one_line(golden, tmp_path, kind):
    """Run as a real process: stderr must be exactly one line, no warnings or traceback."""
    if kind == "garbage":
        src = tmp_path / "bad.wav"
        src.write_text("not audio\n")
        extra = []
    else:
        src = golden / "sine_110.wav"
        extra = ["--grain", "2"]
    out = tmp_path / "x"
    r = subprocess.run([sys.executable, "-m", "cymatics", str(src), "--out", str(out), *extra],
                       capture_output=True, text=True, timeout=120)
    assert r.returncode == 2
    lines = r.stderr.strip().splitlines()
    assert len(lines) == 1, r.stderr
    assert lines[0].startswith("cymatics: error: ")
    assert not out.exists()


def test_cli_directory_as_input(tmp_path, capsys):
    out = tmp_path / "x"
    rc = main([str(tmp_path), "--out", str(out)])
    _assert_usage_error(capsys, rc, out, "not readable")


def test_cli_unreadable_file(golden, tmp_path, capsys):
    src = tmp_path / "locked.wav"
    src.write_bytes((golden / "sine_110.wav").read_bytes())
    src.chmod(0)
    try:
        if os.access(src, os.R_OK):
            pytest.skip("running with privileges that ignore file permissions")
        out = tmp_path / "x"
        rc = main([str(src), "--out", str(out)])
        _assert_usage_error(capsys, rc, out, "not readable")
    finally:
        src.chmod(0o644)


@pytest.mark.parametrize("flags,needle", [
    (["--count", "0"], "--count"),
    (["--count", "-3"], "--count"),
    (["--cols", "0"], "--cols"),
    (["--cell", "15"], "--cell"),
    (["--gap", "-1"], "--gap"),
    (["--padding", "-1"], "--padding"),
    (["--color", "red"], "color"),
    (["--color", "#12345"], "color"),
    (["--grain", "1.5"], "grain"),
    (["--grain", "-0.1"], "grain"),
    (["--thickness", "0.1"], "thickness"),
    (["--thickness", "21"], "thickness"),
    (["--glow", "-1"], "glow"),
    (["--glow", "41"], "glow"),
    (["--preset", "nope"], "preset"),
])
def test_cli_invalid_values_exit_2(golden, tmp_path, capsys, flags, needle):
    out = tmp_path / "x"
    rc = main([str(golden / "sine_110.wav"), "--out", str(out), *flags])
    _assert_usage_error(capsys, rc, out, needle)


@pytest.mark.parametrize("flags", [
    ["--cell", "16", "--gap", "0", "--padding", "0", "--cols", "1"],
    ["--grain", "0", "--thickness", "0.25", "--glow", "40", "--color", "#00ff00"],
    ["--grain", "1", "--thickness", "20", "--glow", "0"],
])
def test_cli_boundary_values_accepted(golden, tmp_path, flags):
    out = tmp_path / "ok"
    rc = main([str(golden / "sine_110.wav"), "--mode", "count", "--count", "1", "--cell", "16",
               "--svg-res", "16", "--workers", "1", "--out", str(out), *flags])
    assert rc == 0
    assert (out / "frames.json").is_file()
