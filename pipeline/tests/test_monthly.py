"""Monthly backfill and regional index, on synthetic data (no network)."""

import csv
import json
from datetime import datetime, timezone

import netCDF4
import numpy as np
import pytest

from conftest import SMALL_LAT, SMALL_LON, make_frame
from sargasso_pipeline import encode, grid, monthly, regions


def month_bytes(tmp_path, year, month, stack):
    """A multi-frame NetCDF like ERDDAP's reply to month_query."""
    path = tmp_path / f"m{year}{month}.nc"
    days = [1, 8, 15, 22, 29][: stack.shape[0]]
    with netCDF4.Dataset(path, "w", format="NETCDF3_64BIT_OFFSET") as ds:
        ds.createDimension("time", stack.shape[0])
        ds.createDimension("latitude", SMALL_LAT.size)
        ds.createDimension("longitude", SMALL_LON.size)
        ds.createVariable("time", "f8", ("time",))[:] = [
            datetime(year, month, d, 12, tzinfo=timezone.utc).timestamp() for d in days
        ]
        ds.createVariable("latitude", "f8", ("latitude",))[:] = SMALL_LAT
        ds.createVariable("longitude", "f8", ("longitude",))[:] = SMALL_LON
        var = ds.createVariable("AFAI", "f4", ("time", "latitude", "longitude"),
                                fill_value=np.float32("nan"))
        var[:] = stack
    return path.read_bytes()


NO_LAND = '{"type": "GeometryCollection", "geometries": []}'


def test_month_query_samples_every_seventh_day_of_the_month():
    q = monthly.month_query(2025, 2)
    assert q.startswith("AFAI[(2025-02-01T12:00:00Z):7:(2025-02-28T12:00:00Z)]")
    s = monthly.MONTHLY_STRIDE
    assert f"[(0.0):{s}:(38.0)][(-98.0):{s}:(-38.0)]" in q


def test_composite_ignores_missing_values_and_keeps_all_missing_as_missing():
    stack = np.array([[[1.0, np.nan, np.nan]], [[3.0, 2.0, np.nan]]])
    out = monthly.composite(stack)
    assert out[0, 0] == 2.0 and out[0, 1] == 2.0 and np.isnan(out[0, 2])


def test_read_month_rejects_frames_from_another_month(tmp_path):
    stack = np.full((2, SMALL_LAT.size, SMALL_LON.size), -0.001)
    data = month_bytes(tmp_path, 2025, 6, stack)
    frame, n = monthly.read_month(data, 2025, 6)
    assert n == 2 and frame.afai.shape == (SMALL_LAT.size, SMALL_LON.size)
    with pytest.raises(ValueError):
        monthly.read_month(data, 2025, 7)


def test_months_between_crosses_year_end():
    assert list(monthly.months_between((2016, 11), (2017, 2))) == [
        (2016, 11), (2016, 12), (2017, 1), (2017, 2)]
    assert monthly.last_complete_month(datetime(2027, 1, 5).date()) == (2026, 12)
    # Until the 4th, last month may still be missing frames: wait.
    assert monthly.last_complete_month(datetime(2027, 1, 2).date()) == (2026, 11)
    assert monthly.last_complete_month(datetime(2027, 3, 3).date()) == (2027, 1)
    assert monthly.last_complete_month(datetime(2027, 3, 4).date()) == (2027, 2)


def test_run_writes_pngs_index_and_series_and_resumes(tmp_path):
    calls = []

    def get(url):
        calls.append(url)
        key = url.split("AFAI%5B%28")[1][:7]
        year, month = int(key[:4]), int(key[5:7])
        stack = np.full((4, SMALL_LAT.size, SMALL_LON.size), -0.001)
        return month_bytes(tmp_path, year, month, stack)

    data_dir = tmp_path / "data"
    data_dir.mkdir()
    (data_dir / "land.geojson").write_text(NO_LAND)  # the coastal mask needs an outline
    sleeps = []
    built = monthly.run(data_dir, first=(2025, 11), last=(2026, 1), get=get, sleep=sleeps.append)
    assert built == 3 and len(calls) == 3
    assert sleeps == [monthly.PAUSE_SECONDS] * 2  # a pause between requests, not before the first
    for key in ("2025-11", "2025-12", "2026-01"):
        assert (data_dir / "monthly" / f"{key}.png").exists()

    index = json.loads((data_dir / "monthly.json").read_text())
    assert [m["month"] for m in index["months"]] == ["2025-11", "2025-12", "2026-01"]
    assert "not tons" in index["index"]
    rows = list(csv.DictReader((data_dir / "series.csv").open()))
    assert len(rows) == 3 * len(regions.REGIONS)
    assert all(m["regions"]["caribbean"]["index"] == 0 for m in index["months"])  # flat water
    assert index["baseline"]["image"] == "monthly-baseline.png"
    assert index["baseline"]["anomaly_max"] > 0
    baseline = encode.load_png(data_dir / "monthly-baseline.png")
    assert baseline.shape == (index["height"], index["width"])

    # A second run asks the server for nothing and rewrites nothing.
    before = (data_dir / "monthly.json").stat().st_mtime_ns
    assert monthly.run(data_dir, first=(2025, 11), last=(2026, 1), get=get) == 0
    assert len(calls) == 3
    assert (data_dir / "monthly.json").stat().st_mtime_ns == before

    # If an earlier run stopped before the regional index, the next run repairs it.
    index = json.loads((data_dir / "monthly.json").read_text())
    del index["months"][-1]["regions"]
    del index["months"][0]["combined"]  # as in files from before the combined index
    (data_dir / "monthly.json").write_text(json.dumps(index))
    assert monthly.run(data_dir, first=(2025, 11), last=(2026, 1), get=get) == 0
    assert len(calls) == 3
    assert "regions" in monthly.load_index(data_dir)["2026-01"]
    assert "combined" in monthly.load_index(data_dir)["2025-11"]


def test_regions_do_not_overlap():
    masks = regions.region_masks(SMALL_LAT, SMALL_LON)
    total = sum(m.astype(int) for m in masks.values())
    assert total.max() == 1


def test_known_places_fall_in_the_right_region():
    lat = np.array([15.0, 25.0, 10.0, 30.0])
    lon = np.array([-75.0, -90.0, -50.0, -70.0])
    masks = regions.region_masks(lat, lon)
    assert masks["caribbean"][0, 0]  # central Caribbean
    assert masks["gulf"][1, 1]  # central Gulf of Mexico
    assert masks["cwa"][2, 2]  # tropical Atlantic east of the Antilles
    assert masks["wa"][3, 3]  # Atlantic north of the Bahamas


def test_regional_index_counts_only_what_rises_above_each_pixels_background():
    lat, lon = SMALL_LAT, SMALL_LON
    area = np.ones((lat.size, lon.size))
    # A bright bank that's bright every month is background, not sargassum.
    baseline = np.full((lat.size, lon.size), -0.001)
    baseline[0, 0] = 0.002
    month = baseline.copy()
    stats = regions.regional_index(month, lat, lon, baseline, area)
    assert all(s["index"] == 0 for s in stats.values())

    lat_i = np.argmin(abs(lat - 15))
    lon_i = np.argmin(abs(lon - (-75)))
    month[lat_i, lon_i] = 0.003
    month[np.argmin(abs(lat - 25)), np.argmin(abs(lon - (-90)))] = -0.0015  # below background
    stats = regions.regional_index(month, lat, lon, baseline, area)
    assert stats["caribbean"]["index"] > 0
    assert stats["gulf"]["index"] == 0


def test_combined_index_weights_by_area_and_leaves_out_the_gulf_and_north_atlantic():
    lat, lon = SMALL_LAT, SMALL_LON
    masks = regions.region_masks(lat, lon)
    baseline = np.zeros((lat.size, lon.size))
    area = np.ones_like(baseline)
    area[masks["cwa"]] = 3.0
    month = baseline.copy()
    month[masks["caribbean"]], month[masks["cwa"]] = 0.0001, 0.0003  # 1 and 3 index units
    month[masks["gulf"] | masks["wa"]] = 0.004  # must not count
    a, b = area[masks["caribbean"]].sum(), area[masks["cwa"]].sum()
    got = regions.combined_index(month, lat, lon, baseline, area)
    assert got["index"] == pytest.approx((1 * a + 3 * b) / (a + b), abs=1e-3)
    assert got["data_fraction"] == 1

    month[masks["caribbean"] | masks["cwa"]] = np.nan
    assert regions.combined_index(month, lat, lon, baseline, area) == {"index": None, "data_fraction": 0.0}


def test_png_grid_matches_the_mercator_rows():
    frame = make_frame()
    image, bounds = grid.to_mercator_rows(frame)
    lat, lon, area = monthly.png_grid(vars(bounds), image.shape[1], image.shape[0])
    assert lat.size == image.shape[0] and lon.size == image.shape[1]
    assert np.all(np.diff(lat) > 0) and lat[0] > bounds.south and lat[-1] < bounds.north
    assert area[0, 0] > area[-1, 0]  # a pixel near the equator covers more ground


def test_a_gap_in_the_record_is_marked_missing_not_an_error(tmp_path):
    def get(url):
        # ERDDAP snaps to the nearest frame, here in the previous month.
        stack = np.full((1, SMALL_LAT.size, SMALL_LON.size), -0.001)
        return month_bytes(tmp_path, 2016, 8, stack)

    data_dir = tmp_path / "data"
    data_dir.mkdir()
    (data_dir / "land.geojson").write_text(NO_LAND)  # the coastal mask needs an outline
    assert monthly.run(data_dir, first=(2016, 9), last=(2016, 9), get=get) == 1
    assert monthly.load_index(data_dir)["2016-09"] == {"month": "2016-09", "missing": True}
    assert monthly.run(data_dir, first=(2016, 9), last=(2016, 9), get=get) == 0


def test_pure_noise_leaves_almost_no_index():
    # Months of random wobble around a steady level, with no sargassum: the
    # part above the plain median would be a positive floor; above the
    # background (median + 2 sigma) almost nothing remains.
    rng = np.random.default_rng(0)
    stack = -0.001 + rng.normal(0, 0.0001, (100, SMALL_LAT.size, SMALL_LON.size))
    area = np.ones((SMALL_LAT.size, SMALL_LON.size))
    median = np.median(stack, axis=0)
    bg = monthly.background(stack)
    plain = np.mean([regions.regional_index(m, SMALL_LAT, SMALL_LON, median, area)["cwa"]["index"] for m in stack])
    fixed = np.mean([regions.regional_index(m, SMALL_LAT, SMALL_LON, bg, area)["cwa"]["index"] for m in stack])
    assert plain > 0.3  # about 0.4 sigma, in index units
    assert fixed < plain / 10

    # A real patch still shows: well above the wobble.
    month = stack[0].copy()
    month[np.argmin(abs(SMALL_LAT - 10)), np.argmin(abs(SMALL_LON - (-50)))] = 0.003
    before = regions.regional_index(stack[0], SMALL_LAT, SMALL_LON, bg, area)["cwa"]["index"]
    after = regions.regional_index(month, SMALL_LAT, SMALL_LON, bg, area)["cwa"]["index"]
    assert after > before + 0.03  # one bright pixel among ~500 in the region
