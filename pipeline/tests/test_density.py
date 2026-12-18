"""USF density (density.py), on synthetic images, so no test touches the network."""

import io
import json
from datetime import date

import numpy as np
import pytest
from PIL import Image

from sargasso_pipeline import density, encode

NAVY = (0, 0, 102)


def color_bar():
    """A 63 x 275 bar like USF's: red at row 30, navy at row 259, black around."""
    bar = np.zeros((275, 63, 3), dtype=np.uint8)
    n = density.BAR_BOTTOM - density.BAR_TOP + 1
    for i in range(n):
        t = i / (n - 1)  # 0 at the top (0.4), 1 at the bottom (0.0)
        bar[density.BAR_TOP + i, 5:60] = (round(192 * (1 - t)), round(200 * (1 - t) * t * 4 / 4), round(102 * t))
    return bar


def png(array):
    buf = io.BytesIO()
    Image.fromarray(np.asarray(array, dtype=np.uint8)).save(buf, format="PNG")
    return buf.getvalue()


BAR = color_bar()
COLORS, VALUES = density.read_color_bar(png(BAR))


def bar_color(value):
    """The bar's color for a percent cover value."""
    row = int(np.argmin(np.abs(VALUES - value)))
    return tuple(int(v) for v in COLORS[row])


def test_color_bar_runs_from_0_4_down_to_0():
    assert VALUES[0] == pytest.approx(0.4) and VALUES[-1] == 0.0
    assert tuple(COLORS[-1]) == NAVY


def test_color_bar_must_have_the_expected_size_and_colors():
    with pytest.raises(ValueError, match="color bar"):
        density.read_color_bar(png(BAR[:200]))
    wrong = BAR.copy()
    wrong[density.BAR_BOTTOM, :] = (255, 0, 0)
    with pytest.raises(ValueError, match="colors"):
        density.read_color_bar(png(wrong))


def test_decode_reads_values_and_masks_land_coast_and_no_data():
    img = np.zeros((2, 5, 3), dtype=np.uint8)
    img[0] = [NAVY, bar_color(0.2), bar_color(0.4), density.LAND, density.COAST]
    img[1] = [density.NO_DATA, NAVY, NAVY, NAVY, NAVY]
    cover = density.decode_image(png(img), COLORS, VALUES)
    assert cover[0, 0] == 0.0
    assert cover[0, 1] == pytest.approx(0.2, abs=0.002)
    assert cover[0, 2] == pytest.approx(0.4)
    assert np.isnan(cover[0, 3]) and np.isnan(cover[0, 4]) and np.isnan(cover[1, 0])


def test_decode_refuses_an_image_in_a_different_style():
    img = np.full((10, 10, 3), (200, 0, 200), dtype=np.uint8)  # magenta: not on the bar
    with pytest.raises(ValueError, match="color bar"):
        density.decode_image(png(img), COLORS, VALUES)


def test_cells_average_5_by_5_and_need_more_than_half_readable():
    cover = np.zeros((5, 10))
    cover[:, :5] = 0.1
    cover[0, 0] = 0.35  # one bright pixel in the first cell
    cover[:, 5:] = np.nan
    cover[:2, 5:] = 0.2  # only 10 of 25 readable: not enough
    mean, valid = density.to_cells(cover)
    assert mean[0, 0] == pytest.approx((24 * 0.1 + 0.35) / 25)
    assert np.isnan(mean[0, 1]) and valid[0, 1] == 10


def test_newest_image_is_found_on_the_page():
    roi = "YUCATAN"
    base = f"/subscription/multi_sensor_fusion/{roi}/2026/comp"
    page = (f'<img src="{base}/329/c20263232026329.1KM.{roi}.7DAY.L3D.FAD.400.png">'
            f'<a href="{base}/336/c20263302026336.1KM.{roi}.7DAY.L3D.FAD.png">'
            f'<a href="{base}/329/c20263232026329.1KM.{roi}.7DAY.L3D.FAD.png">'
            f'<a href="{base}/336/c20263362026336.1KM.{roi}.1DAY.L3D.FAD.png">')
    start, end, path = density.newest_image_path(page, roi)
    assert (start, end) == (date(2026, 11, 26), date(2026, 12, 2))
    assert path.endswith("c20263302026336.1KM.YUCATAN.7DAY.L3D.FAD.png")
    assert density.newest_image_path("<html></html>", roi) is None


def test_newest_image_across_new_year():
    roi = "GCOOS"
    page = f"/subscription/multi_sensor_fusion/{roi}/2027/comp/002/c20263612027002.1KM.{roi}.7DAY.L3D.FAD.png"
    start, end, _ = density.newest_image_path(page, roi)
    assert (start, end) == (date(2026, 12, 27), date(2027, 1, 2))


def test_geo_reference_matches_the_region():
    good = "0.009091\n0\n0\n-0.009091\n-90.0\n22.0\n"
    density.check_geo_reference(good, "YUCATAN", 880, 770)
    with pytest.raises(ValueError, match="corner"):
        density.check_geo_reference(good.replace("-90.0", "-89.0"), "YUCATAN", 880, 770)
    with pytest.raises(ValueError, match="image size"):
        density.check_geo_reference(good, "YUCATAN", 800, 770)
    with pytest.raises(ValueError, match="unexpected"):
        density.check_geo_reference("<html>error</html>", "YUCATAN", 880, 770)


def test_region_boxes_sit_on_our_grid():
    for roi, (w, s, e, n) in density.REGIONS.items():
        assert density.WEST <= w < e <= density.EAST and density.SOUTH <= s < n <= density.NORTH, roi
        for edge in (w, s, e, n):
            assert edge * density.CELLS_PER_DEGREE == round(edge * density.CELLS_PER_DEGREE), roi


def test_place_puts_cells_at_the_right_lat_lon():
    mosaic, counts = density.empty_grid()
    cells = np.full((2, 3), 0.1)
    cells[0, 0] = 0.3  # the region's north-west cell
    density.place(mosaic, counts, "YUCATAN", cells, np.full((2, 3), 25))
    # 22N is 16 degrees below 38N; 90W is 8 degrees east of 98W.
    assert mosaic[16 * 22, 8 * 22] == 0.3
    assert np.isfinite(mosaic).sum() == 6


def test_overlap_keeps_the_region_with_more_readable_pixels():
    mosaic, counts = density.empty_grid()
    density.place(mosaic, counts, "YUCATAN", np.array([[0.1]]), np.array([[20]]))
    density.place(mosaic, counts, "GCOOS", np.full((4 * 22, 8 * 22), 0.2), np.full((4 * 22, 8 * 22), 25))
    # GCOOS's north edge is 31N, so YUCATAN's corner (22N, 90W) is GCOOS row 9*22, col 8*22.
    assert mosaic[16 * 22, 8 * 22] == 0.1  # outside the GCOOS block placed above
    density.place(mosaic, counts, "GCOOS", np.full((13 * 22, 19 * 22), 0.2), np.full((13 * 22, 19 * 22), 25))
    assert mosaic[16 * 22, 8 * 22] == 0.2


def test_encoding_spans_usf_bar_0_to_0_4():
    codes = density.encode_cover(np.array([0.0, 0.1, 0.2, 0.4, 0.6, np.nan]))
    assert list(codes) == [1, 65, 128, 255, 255, encode.NODATA]


def fake_server(images):
    """A fake `get` for run(): region pages, the color bar, images, geo_reference."""
    calls = []

    def get(url):
        calls.append(url)
        path = url.removeprefix(density.BASE_URL)
        if path.startswith("/cgi-bin/optics_data"):
            roi = path.split("roi=")[1].split("&")[0]
            return f'<a href="{images[roi][0]}">'.encode()
        if path == density.COLORBAR:
            return png(BAR)
        if path.startswith("/cgi-bin/geo_reference"):
            roi = path.split(".1KM.")[1].split(".")[0]
            w, _, _, n = density.REGIONS[roi]
            return f"0.009091\n0\n0\n-0.009091\n{w}\n{n}\n".encode()
        for roi, (p, data) in images.items():
            if path == p:
                return data
        raise AssertionError(f"unexpected request {url}")

    return get, calls


def region_images(end_doy=336, bright=None):
    images = {}
    for roi, (w, s, e, n) in density.REGIONS.items():
        h, wd = round((n - s) * 110), round((e - w) * 110)
        img = np.zeros((h, wd, 3), dtype=np.uint8)
        img[:] = NAVY
        if roi == bright:
            img[:5, :5] = bar_color(0.05)
        p = (f"/subscription/multi_sensor_fusion/{roi}/2026/comp/{end_doy}/"
             f"c2026{end_doy - 6:03d}2026{end_doy}.1KM.{roi}.7DAY.L3D.FAD.png")
        images[roi] = (p, png(img))
    return images


def test_run_writes_the_png_and_json_then_skips_when_up_to_date(tmp_path):
    # GCOOS's north-west corner overlaps no other region.
    get, calls = fake_server(region_images(bright="GCOOS"))
    assert density.run(tmp_path, get=get, sleep=lambda s: None) == "updated"
    meta = json.loads((tmp_path / "density.json").read_text())
    assert (meta["start"], meta["end"], meta["same_dates"]) == ("2026-11-26", "2026-12-02", True)
    assert set(meta["regions"]) == set(density.REGIONS)
    codes = encode.load_png(tmp_path / meta["image"])
    assert codes.shape == (meta["height"], meta["width"])
    assert abs(int(codes.max()) - int(density.encode_cover(np.array([0.05]))[0])) <= 5  # the bright cell survived (the bar has 0.0017 steps, the PNG 0.0004)
    assert meta["bounds"]["west"] == pytest.approx(-98) and meta["bounds"]["north"] == pytest.approx(38)

    get2, calls2 = fake_server(region_images())
    assert density.run(tmp_path, get=get2, sleep=lambda s: None) == "up to date"
    assert all("optics_data" in c for c in calls2)  # only the pages, no images


def test_run_is_polite_one_second_between_requests(tmp_path):
    get, calls = fake_server(region_images())
    waits = []
    density.run(tmp_path, get=get, sleep=waits.append)
    assert len(waits) == len(calls) - 1 and set(waits) == {density.REQUEST_GAP}


def test_run_fails_without_changing_files_when_a_page_has_no_image(tmp_path):
    images = region_images()
    get, _ = fake_server(images)

    def broken(url):
        if "roi=PANAMA" in url:
            return b"<html>maintenance</html>"
        return get(url)

    with pytest.raises(ValueError, match="PANAMA"):
        density.run(tmp_path, get=broken, sleep=lambda s: None)
    assert not (tmp_path / "density.json").exists()


def test_a_density_failure_never_fails_the_daily_job(tmp_path, monkeypatch, capsys):
    import sargasso_pipeline as sp

    def boom(*a, **k):
        raise ValueError("USF page changed")

    monkeypatch.setattr(density, "run", boom)
    sp.update_density(tmp_path)
    assert "USF density not updated" in capsys.readouterr().err


def test_a_region_stuck_on_an_old_week_is_left_out(tmp_path, capsys):
    images = region_images()
    old = region_images(end_doy=300)
    images["PANAMA"] = old["PANAMA"]
    get, _ = fake_server(images)
    assert density.run(tmp_path, get=get, sleep=lambda s: None) == "updated"
    meta = json.loads((tmp_path / "density.json").read_text())
    assert "PANAMA" not in meta["regions"] and meta["same_dates"]
    assert "PANAMA is stuck" in capsys.readouterr().err


def test_fine_tiles_hold_the_1km_pixels_and_old_weeks_are_removed(tmp_path):
    get, _ = fake_server(region_images(bright="GCOOS"))
    density.run(tmp_path, get=get, sleep=lambda s: None)
    meta = json.loads((tmp_path / "density.json").read_text())
    fine = meta["fine"]
    assert fine["dir"] == "density-1km/2026-12-02" and fine["tile_deg"] == 2
    # GCOOS's north-west corner (31 N, 98 W) is in the tile from 30 N, 98 W;
    # its top row is 32 N, so 31 N is 110 rows down.
    tile = encode.load_png(tmp_path / fine["dir"] / "30N98W.png")
    assert tile.shape == (220, 220)
    assert tile[110:115, 0:5].min() > 1 and tile[115, 0] == 1  # 5 x 5 bright pixels, then zero cover
    assert tile[:110].max() == 0  # north of 31 N: no region
    assert "36N60W" not in fine["tiles"]  # the open Atlantic north of 23 N: no tile
    old = tmp_path / "density-1km" / "2026-11-25"
    old.mkdir()
    density.run(tmp_path, force=True, get=fake_server(region_images())[0], sleep=lambda s: None)
    assert not old.exists() and (tmp_path / fine["dir"]).exists()
