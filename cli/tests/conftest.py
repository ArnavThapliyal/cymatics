from pathlib import Path

import pytest

GOLDEN = Path(__file__).resolve().parents[2] / "spec" / "golden"


@pytest.fixture(scope="session")
def golden() -> Path:
    return GOLDEN
