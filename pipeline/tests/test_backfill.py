"""Filling gaps in the 30 days view, with a fake server (no network)."""

import json
from datetime import datetime, timezone

from conftest import netcdf_bytes
from sargasso_pipeline import backfill, run

NEWEST = datetime(2026, 11, 25, 12, tzinfo=timezone.utc)


def day(d):
    return datetime(2026, 11, d, 12, tzinfo=timezone.utc)


def fake_server(tmp_path, have_days, wrong=()):
    """A server with frames on `have_days`; for days in `wrong` it sends the day before."""
    calls = []

    def get(url):
        calls.append(url)
        if "time%5Blast%5D" in url:
            return b"time\nUTC\n2026-11-25T12:00:00Z\n"
        if ".csv?time" in url:
            rows = "".join(f"{day(d):%Y-%m-%dT%H:%M:%SZ}\n" for d in have_days)
            return ("time\nUTC\n" + rows).encode()
        asked = int(url.split("AFAI%5B%28")[1][8:10])
        when = day(asked - 1) if asked in wrong else day(asked)
        return netcdf_bytes(tmp_path, when=when)

    return get, calls


def test_fills_only_missing_days_the_server_has(tmp_path):
    data_dir = tmp_path / "data"
    get, calls = fake_server(tmp_path, have_days=[20, 22, 23, 24, 25])
    run(data_dir, get=get)  # the site has the 25th
    pauses = []
    assert backfill.run(data_dir, get=get, sleep=pauses.append) == 4
    latest = json.loads((data_dir / "latest.json").read_text())
    assert latest["daily_frames"] == ["2026-11-20", "2026-11-22", "2026-11-23", "2026-11-24", "2026-11-25"]
    assert latest["data_date"] == "2026-11-25"  # the newest frame is unchanged
    assert pauses == [backfill.PAUSE_SECONDS] * 3

    # Nothing left to do: one time-list request, no downloads.
    before = len(calls)
    assert backfill.run(data_dir, get=get) == 0
    assert len(calls) == before + 1


def test_limit_takes_the_newest_gaps_and_skips_snapped_frames(tmp_path):
    data_dir = tmp_path / "data"
    get, _ = fake_server(tmp_path, have_days=[20, 21, 22, 23, 24, 25], wrong=[23])
    run(data_dir, get=get)
    assert backfill.run(data_dir, limit=2, get=get, sleep=lambda s: None) == 1  # 24 added, 23 skipped
    latest = json.loads((data_dir / "latest.json").read_text())
    assert latest["daily_frames"] == ["2026-11-24", "2026-11-25"]


def test_days_outside_the_30_day_window_are_ignored(tmp_path):
    data_dir = tmp_path / "data"
    get, _ = fake_server(tmp_path, have_days=[25])
    run(data_dir, get=get)
    available = [datetime(2026, 10, 1, 12, tzinfo=timezone.utc), day(25)]
    assert backfill.missing_times(data_dir, available, NEWEST) == []
