"""cymatics: turn audio into aligned Chladni plate patterns (see spec/algorithm.md)."""

__version__ = "0.1.0"


def main(argv=None) -> int:
    from .cli import main as _main

    return _main(argv)
