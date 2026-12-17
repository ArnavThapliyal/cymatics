"""§5 Mode B, §6 mapping, round2."""
import math

import numpy as np
import pytest

from cymatics.analysis import round2
from cymatics.mapping import cos_sim, params_from_spectrum
from cymatics.slicing import analyse, moments_count


def test_mode_b_times():
    assert moments_count(8.0, 4) == [1.0, 3.0, 5.0, 7.0]
    assert moments_count(2.0, 1) == [1.0]
    t = moments_count(10.0, 16)
    assert len(t) == 16
    assert t[0] == pytest.approx(0.5 * 10 / 16)
    assert t[-1] == pytest.approx(15.5 * 10 / 16)


def test_mode_b_count_is_clamped():
    assert len(moments_count(1.0, 0)) == 1
    assert len(moments_count(1.0, -5)) == 1
    assert len(moments_count(1.0, 500)) == 200


def test_param_ranges_and_n_ne_m():
    rng = np.random.default_rng(1)
    for _ in range(500):
        p = rng.random(1025) ** int(rng.integers(1, 20))
        m, n, a, b = params_from_spectrum(p)
        assert isinstance(m, int) and isinstance(n, int)
        assert 1 <= m <= 10
        assert 2 <= n <= 12
        assert n != m
        assert -1.0 <= a <= 1.0 and -1.0 <= b <= 1.0
        assert round2(a) == a and round2(b) == b


@pytest.mark.parametrize("f", [40, 100, 440, 1000, 2000, 3000])
def test_single_peak_spectra(f):
    p = np.full(1025, 1e-9)
    j = int(round(f * 2048 / 22050))
    p[j] = 1.0
    m, n, a, b = params_from_spectrum(p)
    assert 1 <= m <= 10 and 2 <= n <= 12 and n != m


def test_a_b_range_new_mapping():
    rng = np.random.default_rng(2)
    for _ in range(300):
        p = rng.random(1025) ** int(rng.integers(1, 20))
        _, _, a, b = params_from_spectrum(p)
        assert a == 1.00
        assert 0.35 <= abs(b) <= 1.0


def _two_bin(bass_e, treble_e):
    p = np.zeros(1025)
    p[int(round(100 * 2048 / 22050))] = bass_e  # 100 Hz -> bass group
    p[int(round(3000 * 2048 / 22050))] = treble_e  # 3 kHz -> treble group
    return p


@pytest.mark.parametrize("bass_e,treble_e,b_expected", [
    (math.exp(3.01), 1.0, 1.00),     # L just above 3 -> r ~ +0.003 -> q ~ 1, s = +1
    (math.exp(2.99), 1.0, -1.00),    # L just below 3 -> s flips to -1
    (1.0, math.exp(3), -0.37),       # L = -3 -> r = tanh(-2) -> q = 0.3733, s = -1
    (1.0, 0.0, 0.35),                # bass only -> r ~ 1 -> q ~ 0.35
    (0.0, 1.0, -0.35),               # treble only -> r ~ -1
    (math.exp(6), 1.0, 0.50),        # L = 6 -> r = tanh(1) = 0.7616 -> q = 0.5050
])
def test_a_b_formula(bass_e, treble_e, b_expected):
    L = math.log((bass_e + 1e-12) / (treble_e + 1e-12))
    r = math.tanh((L - 3) / 3)
    expect = round2((1 if r >= 0 else -1) * (1 - 0.65 * abs(r)))
    _, _, a, b = params_from_spectrum(_two_bin(bass_e, treble_e))
    assert a == 1.00
    assert b == expect
    assert b == pytest.approx(b_expected, abs=0.011)


def test_cos_sim_zero_norms():
    z = np.zeros(8)
    v = np.arange(1, 9, dtype=float)
    assert cos_sim(z, z) == 1.0  # two silent moments are the same
    assert cos_sim(z, v) == 0.0  # silence never matches sound
    assert cos_sim(v, z) == 0.0
    assert cos_sim(v, v) == pytest.approx(1.0)
    assert cos_sim(np.eye(8)[0], np.eye(8)[1]) == 0.0


def test_silence():
    assert params_from_spectrum(np.zeros(1025)) == (1, 2, 1.00, -1.00)
    assert params_from_spectrum(np.full(1025, 1e-10)) == (1, 2, 1.00, -1.00)


@pytest.mark.parametrize("v,expected", [
    (0.005, 0.01), (-0.005, -0.01), (0.7071, 0.71), (-0.7071, -0.71),
    (1.0, 1.0), (0.0, 0.0), (0.125, 0.13), (-0.125, -0.13), (0.124, 0.12),
])
def test_round2_half_away_from_zero(v, expected):
    assert round2(v) == expected


def test_m_low_sine_below_high_sine(golden):
    lo, _ = analyse(golden / "sine_110.wav", mode="count", count=4)
    hi, _ = analyse(golden / "sine_880.wav", mode="count", count=4)
    assert len(lo) == len(hi) == 4
    for a, b in zip(lo, hi):
        assert a.m < b.m
