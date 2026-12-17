"""Command-line entry point `cymatics` (spec §12)."""
from __future__ import annotations

import argparse
import json
import os
import sys
import warnings
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from .analysis import round3
from .mapping import Plate


def frames_list(plates: list[Plate]) -> list[dict]:
    """§12 frames entries (t rounded to 3 decimals)."""
    return [{"index": p.index, "t": round3(p.t), "m": p.m, "n": p.n, "a": p.a, "b": p.b} for p in plates]


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="cymatics", description="Turn audio into aligned Chladni plate patterns.")
    ap.add_argument("input", help="audio file")
    ap.add_argument("--mode", choices=["auto", "count"], default="auto")
    ap.add_argument("--count", type=int, default=16)
    ap.add_argument("--sensitivity", type=float, default=0.5)
    ap.add_argument("--dedup", type=float, default=0.02)
    ap.add_argument("--min-gap", type=float, default=0.4)
    ap.add_argument("--max-plates", type=int, default=60)
    ap.add_argument("--preset", default="classic_sand")
    ap.add_argument("--color", default=None)
    ap.add_argument("--grain", type=float, default=None)
    ap.add_argument("--thickness", type=float, default=None)
    ap.add_argument("--glow", type=float, default=None)
    ap.add_argument("--layout", choices=["strip", "grid"], default="strip")
    ap.add_argument("--cols", type=int, default=6)
    ap.add_argument("--cell", type=int, default=512)
    ap.add_argument("--gap", type=int, default=32)
    ap.add_argument("--padding", type=int, default=64)
    ap.add_argument("--format", choices=["png", "svg", "both"], default="both")
    ap.add_argument("--svg-res", type=int, default=256)
    ap.add_argument("--out", default=None)
    ap.add_argument("--workers", type=int, default=os.cpu_count())
    ap.add_argument("--no-sheet", action="store_true")
    return ap


def _render_one(plate: Plate, style, cell: int, svg_res: int, fmt: str, out_dir: str):
    """Worker: write frame_NNN.png/.svg; return the PNG image (for the sheet) or None."""
    out = Path(out_dir)
    img = None
    if fmt in ("png", "both"):
        from .render_png import render_frame_png

        img = render_frame_png(plate, style, cell)
        img.save(out / f"frame_{plate.index:03d}.png")
    if fmt in ("svg", "both"):
        from .render_svg import render_frame_svg

        (out / f"frame_{plate.index:03d}.svg").write_text(
            render_frame_svg(plate, style, cell, svg_res), encoding="utf-8")
    return img


class UsageError(Exception):
    """Invalid user input: reported as one line on stderr, exit code 2."""


def _validate_args(args) -> None:
    checks = [
        (args.count >= 1, f"--count must be >= 1, got {args.count}"),
        (0 <= args.sensitivity <= 1, f"--sensitivity must be in [0, 1], got {args.sensitivity}"),
        (0 <= args.dedup <= 1, f"--dedup must be in [0, 1], got {args.dedup}"),
        (args.min_gap >= 0, f"--min-gap must be >= 0, got {args.min_gap}"),
        (args.max_plates >= 1, f"--max-plates must be >= 1, got {args.max_plates}"),
        (args.cols >= 1, f"--cols must be >= 1, got {args.cols}"),
        (args.cell >= 16, f"--cell must be >= 16, got {args.cell}"),
        (args.gap >= 0, f"--gap must be >= 0, got {args.gap}"),
        (args.padding >= 0, f"--padding must be >= 0, got {args.padding}"),
        (args.svg_res >= 2, f"--svg-res must be >= 2, got {args.svg_res}"),
        (args.workers is None or args.workers >= 1, f"--workers must be >= 1, got {args.workers}"),
    ]
    for ok, msg in checks:
        if not ok:
            raise UsageError(msg)
    src = Path(args.input)
    if not src.exists():
        raise UsageError(f"input file not found: {src}")
    if not src.is_file() or not os.access(src, os.R_OK):
        raise UsageError(f"input file is not readable: {src}")


def main(argv=None) -> int:
    args = build_parser().parse_args(argv)
    try:
        return _run(args)
    except UsageError as e:
        print(f"cymatics: error: {e}", file=sys.stderr)
        return 2


def _run(args) -> int:
    from .layout import compose_png, geometry
    from .presets import get_style
    from .render_svg import render_sheet_svg
    from .analysis import SR, load_audio, stft_power
    from .slicing import plates_auto, plates_count

    _validate_args(args)
    src = Path(args.input)
    try:
        style = get_style(args.preset, color=args.color, grain=args.grain,
                          thickness=args.thickness, glow=args.glow)
    except ValueError as e:
        raise UsageError(str(e)) from None

    count = min(args.count, 200)  # §5 Mode B: N clamped to 1..200
    auto_kw = dict(sensitivity=args.sensitivity, dedup=args.dedup, min_gap=args.min_gap,
                   max_plates=args.max_plates)
    try:
        with warnings.catch_warnings():  # librosa's backend-fallback warnings are noise here
            warnings.simplefilter("ignore")
            y = load_audio(src)
    except Exception as e:  # decoder errors vary by backend (soundfile, audioread, ...)
        text = str(e).strip()
        msg = text.splitlines()[0] if text else type(e).__name__
        raise UsageError(f"cannot decode audio file {src}: {msg}") from None
    duration = len(y) / SR
    P = stft_power(y)
    if args.mode == "count":
        plates = plates_count(P, duration, count)
    else:
        plates = plates_auto(P, duration, **auto_kw)

    out = Path(args.out) if args.out else Path("cymatics_out") / src.stem
    out.mkdir(parents=True, exist_ok=True)

    workers = max(1, args.workers or 1)
    if workers == 1:
        images = [_render_one(p, style, args.cell, args.svg_res, args.format, str(out)) for p in plates]
    else:
        with ProcessPoolExecutor(max_workers=workers) as ex:
            futs = [ex.submit(_render_one, p, style, args.cell, args.svg_res, args.format, str(out))
                    for p in plates]
            images = [f.result() for f in futs]

    if not args.no_sheet:
        geom = geometry(len(plates), layout=args.layout, cols=args.cols, cell=args.cell,
                        gap=args.gap, padding=args.padding)
        if args.format in ("png", "both"):
            compose_png(images, geom).save(out / "sheet.png")
        if args.format in ("svg", "both"):
            (out / "sheet.svg").write_text(render_sheet_svg(plates, style, geom, args.svg_res),
                                           encoding="utf-8")

    settings = {
        "count": count, "sensitivity": args.sensitivity, "dedup": args.dedup,
        "min_gap": args.min_gap, "max_plates": args.max_plates,
        "preset": args.preset, "color": style.color, "grain": style.grain,
        "thickness": style.thickness, "glow": style.glow,
        "layout": args.layout, "cols": args.cols, "cell": args.cell, "gap": args.gap,
        "padding": args.padding, "format": args.format, "svg_res": args.svg_res,
    }
    doc = {"source": src.name, "duration": round3(duration), "mode": args.mode,
           "settings": settings, "frames": frames_list(plates)}
    (out / "frames.json").write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8")
    print(f"cymatics: {len(plates)} plates -> {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
