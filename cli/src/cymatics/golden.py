"""`python -m cymatics.golden`: write spec/golden/expected.json (spec §13).

For every WAV in spec/golden/: frames for Mode B (count 4) and Mode A defaults.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from .analysis import SR, load_audio, round3, stft_power
from .cli import frames_list
from .slicing import plates_auto, plates_count

GOLDEN_DIR = Path(__file__).resolve().parents[3] / "spec" / "golden"


def build(golden_dir: Path = GOLDEN_DIR) -> dict:
    out = {}
    for wav in sorted(golden_dir.glob("*.wav")):
        y = load_audio(wav)
        duration = len(y) / SR
        P = stft_power(y)
        out[wav.name] = {
            "duration": round3(duration),
            "count4": frames_list(plates_count(P, duration, 4)),
            "auto": frames_list(plates_auto(P, duration)),
        }
    return out


def main(argv=None) -> int:
    golden_dir = Path(argv[0]) if argv else GOLDEN_DIR
    data = build(golden_dir)
    path = golden_dir / "expected.json"
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {path} ({len(data)} files)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
