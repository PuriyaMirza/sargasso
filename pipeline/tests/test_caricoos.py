import json

from sargasso_pipeline import caricoos

CSV = """time,latitude,longitude,Sargassum_biomass,Sargassum_biomass_Flag
UTC,degrees_north,degrees_east,kg m-1,
2026-12-01T00:00:00Z,17.94,-67.08,2.0,1
2026-12-08T00:00:00Z,17.94,-67.08,50.0,3
2026-12-15T00:00:00Z,17.94,-67.08,NaN,9
2026-12-15T00:00:00Z,17.94,-67.08,0.0,1
"""


def test_parse_keeps_good_rows_only():
    lat, lon, rows, since = caricoos.parse(CSV)
    assert (lat, lon) == (17.94, -67.08)
    assert rows == [("2026-12-01", 2.0), ("2026-12-15", 0.0)]
    assert since == {}


def test_a_catch_may_cover_more_than_a_week_only_if_the_trap_was_not_weighed_before():
    def since(*rows):
        return caricoos.parse("\n".join([",".join(caricoos.COLUMNS), "UTC,,,,"] + [f"{d}T00:00:00Z,17.94,-67.08,{kg},{flag}" for d, kg, flag in rows]))[3]

    first, missing = ("2025-05-30", 17.3, 1), ("2025-06-06", "NaN", 9)
    assert since(first, missing, ("2025-06-13", 13.6, 1)) == {"2025-06-13": "2025-05-30"}
    assert since(first, ("2025-06-13", 13.6, 1)) == {"2025-06-13": "2025-05-30"}  # no row at all in between
    assert since(first, ("2025-06-06", 105.8, 3), ("2025-06-13", 13.6, 1)) == {}  # questionable, but the trap was emptied
    assert since(first, missing, ("2025-06-13", 0.0, 1)) == {}  # nothing caught, however long it took
    assert since(first, ("2025-06-09", 13.6, 1)) == {}  # 10 days: the next visit


def test_average_counts_each_calendar_month_the_same():
    # Four weeks at 8 kg in one July, one week at 0 in every other month: a plain average would be 2.1.
    rows = [(f"2023-07-{d:02d}", 8.0) for d in (4, 11, 18, 25)]
    rows += [(f"2023-{m:02d}-03", 0.0) for m in range(1, 13) if m != 7]
    early = [("2021-07-06", 900.0)]  # before every trap was out: left out
    assert caricoos.average(sorted(early + rows)) == (round(8 / 12, 2), 15)
    assert caricoos.average(rows[:5]) == (None, 5)  # some months missing: no average


def test_run_writes_latest_and_weekly_median(tmp_path):
    def get(url, max_bytes=None):
        if "_SC." in url or "_E1." in url:
            return CSV.replace("2.0,1", "4.0,1" if "_E1." in url else "2.0,1").encode()
        return CSV.replace("2.0,1", "2.0,3").replace("0.0,1", "0.0,3").encode()  # no good rows

    assert caricoos.run(tmp_path, get=get, sleep=lambda s: None)
    data = json.loads((tmp_path / "caricoos.json").read_text())
    assert [s["id"] for s in data["stations"]] == ["E1", "SC"]
    assert data["stations"][1] == {"id": "SC", "name": "San Cristóbal", "lat": 17.94, "lon": -67.08, "date": "2026-12-15", "kg": 0.0, "avg": None, "avg_n": 2}
    assert data["weeks"][0] == {"date": "2026-12-01", "median": 3.0, "n": 2, "kg": [4.0, 2.0]}
    # Unchanged data: nothing written.
    assert not caricoos.run(tmp_path, get=get, sleep=lambda s: None)


def test_visits_a_few_days_apart_stay_separate_and_missing_readings_are_null():
    data = caricoos.build({
        "E1": (17.95, -67.05, [("2021-07-19", 1.0), ("2021-07-23", 5.0)], {}),
        "SC": (17.94, -67.08, [("2021-07-23", 9.0)], {"2021-07-23": "2021-07-06"}),
    })
    assert data["weeks"] == [{"date": "2021-07-19", "median": 1.0, "n": 1, "kg": [1.0, None]},
                             {"date": "2021-07-23", "median": 7.0, "n": 2, "kg": [5.0, 9.0], "since": {"SC": "2021-07-06"}}]


def test_a_failed_station_keeps_the_old_file(tmp_path):
    (tmp_path / "caricoos.json").write_text("old")
    def get(url, max_bytes=None):
        if "_SC." in url:
            raise caricoos.FetchError("down")
        return CSV.encode()
    try:
        caricoos.run(tmp_path, get=get, sleep=lambda s: None)
        assert False, "should raise"
    except ValueError:
        pass
    assert (tmp_path / "caricoos.json").read_text() == "old"
