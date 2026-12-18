"""history.py: percent cover and beaching risk for 30 days and Monthly, with no network."""

import json
from datetime import date

import numpy as np

from sargasso_pipeline import history


def test_usf_path_matches_usf_naming():
    # The newest JAMAICA image on 18 Dec 2026: days 345-351.
    assert history.usf_image_path("JAMAICA", date(2026, 12, 17)) == (
        "/subscription/multi_sensor_fusion/JAMAICA/2026/comp/351/"
        "c20263452026351.1KM.JAMAICA.7DAY.L3D.FAD.png"
    )


def test_usf_path_across_new_year():
    assert history.usf_image_path("GCOOS", date(2026, 1, 3)).endswith(
        "/GCOOS/2026/comp/003/c20253622026003.1KM.GCOOS.7DAY.L3D.FAD.png"
    )


def test_months_and_sample_days():
    assert history.months_between("2025-11", "2026-02") == ["2025-11", "2025-12", "2026-01", "2026-02"]
    assert history.sample_days("2026-02") == [date(2026, 2, d) for d in (7, 14, 21, 28)]
    # Only months before the current one are finished.
    assert history.finished_months("2026-10", date(2026, 12, 18)) == ["2026-10", "2026-11"]
    assert history.finished_months("2026-12", date(2026, 12, 18)) == []


def test_monthly_mean_needs_two_readable_images():
    nan = np.nan
    a = np.array([[0.1, nan, 0.2]])
    b = np.array([[0.3, 0.4, nan]])
    c = np.array([[nan, nan, nan]])
    out = history.monthly_mean([a, b, c])
    assert np.isclose(out[0, 0], 0.2)
    assert np.isnan(out[0, 1]) and np.isnan(out[0, 2])  # only one readable image each


def line(x0, x1, y=20.0, n=50):
    return np.column_stack([np.linspace(x0, x1, n), np.full(n, y)])


def test_highest_risk_keeps_high_and_drops_repeats():
    day1 = [(2, line(-70.0, -69.0)), (3, line(-68.0, -67.5))]
    day2 = [(3, line(-70.0, -69.5)), (2, line(-68.0, -67.5)), (1, line(-66.0, -65.0))]
    out = history.highest_risk([day1, day2])
    # Only medium and high are kept.
    assert {r for r, _ in out} <= {2, 3}
    highs = [p for r, p in out if r == 3]
    mediums = [p for r, p in out if r == 2]
    # -70 to -69.5 was high on day 2, so it shows as high, not medium too.
    assert any(p[:, 0].min() <= -69.99 for p in highs)
    assert all(p[:, 0].min() > -69.52 for p in mediums if p[:, 0].max() < -68.9)
    # -68 to -67.5 was high on day 1; day 2's medium there is dropped.
    assert not any(p[:, 0].min() >= -68.01 and p[:, 0].max() <= -67.49 for p in mediums)


def test_run_adds_days_and_drops_old_ones(tmp_path, monkeypatch):
    (tmp_path / "latest.json").write_text(json.dumps({"daily_frames": ["2026-12-16", "2026-12-17"]}))
    (tmp_path / "beaching-days").mkdir()
    (tmp_path / "beaching-days" / "2026-11-01.geojson").write_text("{}")  # left the 30 days

    grid = np.full((4, 4), np.nan)
    grid[1, 1] = 0.2
    monkeypatch.setattr(history.Usf, "composite", lambda self, end: (grid, ["JAMAICA"]))
    monkeypatch.setattr(history, "save_cover", lambda m, d, path: (path.parent.mkdir(parents=True, exist_ok=True), path.write_bytes(b"png")))
    reports = {date(2026, 12, 17): [(3, line(-70, -69))]}
    monkeypatch.setattr(history, "noaa_report", lambda day, get=None: reports.get(day))

    added = history.run(tmp_path, today=date(2026, 12, 18), days_per_run=5, months_per_run=0, sleep=lambda s: None)
    index = json.loads((tmp_path / "history.json").read_text())
    assert added == 3  # two cover days, one beaching day (16 Dec has no report)
    assert [d["date"] for d in index["cover_days"]] == ["2026-12-16", "2026-12-17"]
    assert [d["date"] for d in index["beaching_days"]] == ["2026-12-17"]
    assert not (tmp_path / "beaching-days" / "2026-11-01.geojson").exists()
    geo = json.loads((tmp_path / "beaching-days" / "2026-12-17.geojson").read_text())
    assert geo["date"] == "2026-12-17" and geo["features"][0]["properties"]["risk"] == 3

    # A second run has nothing to add.
    assert history.run(tmp_path, today=date(2026, 12, 18), days_per_run=5, months_per_run=0, sleep=lambda s: None) == 0


def test_a_day_with_nothing_goes_to_the_back_of_the_queue(tmp_path, monkeypatch):
    days = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"]
    (tmp_path / "latest.json").write_text(json.dumps({"daily_frames": days}))
    asked = []

    def composite(self, end):
        asked.append(end.isoformat())
        return np.full((2, 2), np.nan), []  # USF never has anything

    monkeypatch.setattr(history.Usf, "composite", composite)
    monkeypatch.setattr(history, "noaa_report", lambda day, get=None: None)
    run = lambda today: history.run(tmp_path, today=today, days_per_run=2, months_per_run=0, sleep=lambda s: None)
    run(date(2026, 12, 18))
    assert asked == ["2026-12-17", "2026-12-16"]  # newest first
    asked.clear()
    run(date(2026, 12, 19))
    assert asked == ["2026-12-15", "2026-12-14"]  # the untried ones, not the same two again
    index = json.loads((tmp_path / "history.json").read_text())
    assert index["tried"]["cover-day:2026-12-17"] == "2026-12-18"
