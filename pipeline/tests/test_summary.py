"""Tests for the plain-language summary data (summary.py)."""

import numpy as np

from sargasso_pipeline import summary


def test_window_query_asks_for_four_weekly_composites_on_the_monthly_grid():
    q = summary.window_query("2026-12-01")
    assert q.startswith("AFAI[(2026-11-10T12:00:00Z):7:(2026-12-01T12:00:00Z)]")
    assert ":4:" in q  # every 4th cell, like the months


def test_compare_month_is_the_windows_middle():
    assert summary.compare_month(["2026-11-10", "2026-11-17", "2026-11-24", "2026-12-01"]) == 11
    assert summary.compare_month(["2026-12-20", "2027-01-10"]) == 12


def test_amount_is_relative_to_the_places_big_months():
    assert summary.amount(None, 1.0, 0.9) == "cloudy"
    assert summary.amount(0.5, 1.0, 0.1) == "cloudy"  # too little data
    assert summary.amount(0.01, 1.0, 0.9) == "quiet"
    assert summary.amount(0.1, 1.0, 0.9) == "quiet"  # under 15% of a big month
    assert summary.amount(0.3, 1.0, 0.9) == "some"
    assert summary.amount(0.8, 1.0, 0.9) == "busy"


def test_level_ranks_against_the_same_time_of_year():
    past = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0]
    assert summary.level(0.05, past, 0.9) == "below"
    assert summary.level(0.55, past, 0.9) == "usual"
    assert summary.level(0.85, past, 0.9) == "above"
    assert summary.level(2.0, past, 0.9) == "well_above"
    assert summary.level(0.5, past[:2], 0.9) is None  # too little history
    assert summary.level(0.5, past, 0.1) is None  # too cloudy


def test_trend_needs_all_four_weeks_and_a_clear_change():
    assert summary.trend([0.1, 0.1, 0.3, 0.3]) == "rising"
    assert summary.trend([0.3, 0.3, 0.1, 0.1]) == "falling"
    assert summary.trend([0.2, 0.2, 0.22, 0.2]) == "steady"
    assert summary.trend([0.0, 0.01, 0.0, 0.01]) == "steady"
    assert summary.trend([0.1, None, 0.3, 0.3]) is None


def test_busy_level_is_a_high_percentile_of_all_months():
    history = {1: [0.0] * 10, 7: [1.0] * 10}
    assert summary.busy_level(history) == 1.0
    assert summary.busy_level({}) == 0.0


def test_index_in_counts_only_what_rises_above_the_background():
    afai = np.array([[1.0, 2.0], [np.nan, 0.0]])
    background = np.zeros((2, 2))
    area = np.ones((2, 2))
    value, frac = summary.index_in(afai, background, area, np.ones((2, 2), dtype=bool))
    assert frac == 0.75
    assert value == round(1.0 * 1e4, 3)  # mean of 1, 2, 0 = 1.0, in index units


def test_cities_come_from_the_maps_list():
    cities = summary.read_cities()
    assert len(cities) == 30
    assert ("Cancún", -86.85, 21.16) in cities


def test_covered_now_forgets_places_the_source_dropped():
    stack = np.full((20, 1, 4), np.nan)
    stack[:, 0, 0] = 1.0  # always covered
    stack[:5, 0, 1] = 1.0  # covered until 15 months ago
    stack[10, 0, 2] = 1.0  # cloudy lately, but seen within the year
    assert summary.covered_now(stack).tolist() == [[True, False, True, False]]


def test_uncovered_sea_is_not_counted_as_cloud():
    stack = np.full((12, 1, 4), np.nan)
    stack[:, 0, 0] = 1.0
    region = np.ones((1, 4), dtype=bool)
    newest, zero, area = stack[-1], np.zeros((1, 4)), np.ones((1, 4))
    assert summary.index_in(newest, zero, area, region)[1] == 0.25  # would read as cloudy
    assert summary.index_in(newest, zero, area, region & summary.covered_now(stack))[1] == 1.0


def test_ring_leaves_out_the_coastal_strip():
    lat = np.linspace(20, 22, 41)
    lon = np.linspace(-88, -86, 41)
    near = np.zeros((41, 41), dtype=bool)
    near[20, 20] = True
    cells = summary.ring(lat, lon, -87.0, 21.0, near)
    assert not cells[20, 20] and cells[20, 21]
    assert not cells[0, 0]  # about 150 km away


def test_focus_places_come_from_the_maps_list():
    focus = summary.read_focus()
    assert set(focus) == {"Cancún", "Playa del Carmen", "Tulum", "Bridgetown", "San Juan"}


def test_recent_trend_compares_two_smoothed_fortnights():
    flat = [0.5] * 30
    assert summary.recent_trend(flat) == "steady"
    rising = [0.2] * 16 + [0.6] * 14
    assert summary.recent_trend(rising) == "rising"
    falling = [0.6] * 16 + [0.2] * 14
    assert summary.recent_trend(falling) == "falling"
    assert summary.recent_trend([0.5] * 20) is None  # fewer than 28 days
    cloudy = [0.5] * 16 + [None] * 5 + [0.5] * 9  # only 9 values in the newest 14
    assert summary.recent_trend(cloudy) is None
    assert summary.recent_trend([0.0] * 16 + [0.01] * 14) == "steady"  # both below QUIET
    # Tripling, but both halves below the place's quiet level: steady.
    assert summary.recent_trend([0.02] * 16 + [0.06] * 14, floor=0.1) == "steady"


def test_nearest_picks_the_closest_index():
    src = np.array([0.0, 1.0, 2.0, 3.0])
    assert list(summary.nearest(src, np.array([0.2, 1.6, 3.0, -1.0]))) == [0, 2, 3, 0]
