"""§5 Mode A on spec/golden/sections.wav (bass / chord / treble / bass-repeat, 1.5 s each)."""
import numpy as np
import pytest

from cymatics.analysis import HOP, SR, load_audio, onset_envelope, stft_power
from cymatics.mapping import cos_sim, feature_vector, spectrum_at
from cymatics.slicing import _peaks, analyse, moments_count, plates_auto, plates_count


@pytest.fixture(scope="module")
def sections(golden):
    return analyse(golden / "sections.wav")  # auto mode, defaults


def test_duration(sections):
    _, duration = sections
    assert duration == pytest.approx(6.0, abs=1e-3)


def test_first_plate_at_zero(sections):
    plates, _ = sections
    assert plates[0].t == 0.0
    assert plates[0].index == 1


def test_at_least_three_plates_in_time_order(sections):
    plates, _ = sections
    assert len(plates) >= 3
    assert [p.index for p in plates] == list(range(1, len(plates) + 1))
    ts = [p.t for p in plates]
    assert ts == sorted(ts)
    assert all(b - a >= 0.4 for a, b in zip(ts, ts[1:]))  # min_gap


def test_no_duplicate_params(sections):
    plates, _ = sections
    keys = [(p.m, p.n, p.a, p.b) for p in plates]
    assert len(keys) == len(set(keys))


def test_repeated_bass_section_dropped_by_dedup_rule(golden, sections):
    """The last section (t = 4.5 s) repeats the first. Its onset IS detected, and §5 step 4(b)
    drops it because the cosine distance of its feature to the t=0 plate's feature is < d."""
    plates, _ = sections
    y = load_audio(golden / "sections.wav")
    P = stft_power(y)
    peaks = _peaks(onset_envelope(P), 0.5)
    near = [k for k in peaks if 4.3 <= k * HOP / SR <= 4.7]
    assert len(near) == 1, f"expected one onset at the repeat, got {near}"
    t_rep = near[0] * HOP / SR

    f_open = feature_vector(spectrum_at(P, 0.0, mode="auto"))
    f_rep = feature_vector(spectrum_at(P, t_rep, mode="auto"))
    assert 1 - cos_sim(f_open, f_rep) < 0.04  # default dedup d

    assert plates[0].t == 0.0
    assert not [p for p in plates if p.t >= 4.3]


def test_steady_tone_falls_back_to_mode_b(golden):
    """§5.6: no real onset peaks -> Mode B with N = 8 (no dedup)."""
    plates, duration = analyse(golden / "sine_110.wav")
    assert len(plates) == 8
    assert [p.t for p in plates] == pytest.approx(moments_count(duration, 8))
    P = stft_power(load_audio(golden / "sine_110.wav"))
    assert _peaks(onset_envelope(P), 0.5) == []
    assert plates == plates_count(P, duration, 8)


def test_silence_falls_back_to_mode_b():
    P = stft_power(np.zeros(SR * 2))
    plates = plates_auto(P, 2.0)
    assert len(plates) == 8
    assert all((p.m, p.n, p.a, p.b) == (1, 2, 1.00, -1.00) for p in plates)


def test_sensitivity_monotone(golden):
    lo, _ = analyse(golden / "clicks.wav", sensitivity=0.0)
    hi, _ = analyse(golden / "clicks.wav", sensitivity=1.0)
    assert len(hi) >= len(lo) >= 1
