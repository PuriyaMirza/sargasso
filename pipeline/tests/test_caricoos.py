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
    lat, lon, rows = caricoos.parse(CSV)
    assert (lat, lon) == (17.94, -67.08)
    assert rows == [("2026-12-01", 2.0), ("2026-12-15", 0.0)]


def test_run_writes_latest_and_weekly_median(tmp_path):
    def get(url, max_bytes=None):
        if "_SC." in url or "_E1." in url:
            return CSV.replace("2.0,1", "4.0,1" if "_E1." in url else "2.0,1").encode()
        return CSV.replace("2.0,1", "2.0,3").replace("0.0,1", "0.0,3").encode()  # no good rows

    assert caricoos.run(tmp_path, get=get, sleep=lambda s: None)
    data = json.loads((tmp_path / "caricoos.json").read_text())
    assert [s["id"] for s in data["stations"]] == ["E1", "SC"]
    assert data["stations"][1] == {"id": "SC", "name": "San Cristóbal", "lat": 17.94, "lon": -67.08, "date": "2026-12-15", "kg": 0.0}
    assert data["weeks"][0] == {"date": "2026-11-30", "median": 3.0, "max": 4.0, "n": 2}
    # Unchanged data: nothing written.
    assert not caricoos.run(tmp_path, get=get, sleep=lambda s: None)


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
