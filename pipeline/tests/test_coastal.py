"""NOAA coastal risk ratings (coastal.py), on synthetic KMZ files."""

import io
import json
import zipfile
from datetime import date

import numpy as np
import pytest

from sargasso_pipeline import coastal
from sargasso_pipeline.fetch import FetchError


def placemark(risk, coords):
    pts = " ".join(f"{x},{y}" for x, y in coords)
    return (f'<Placemark id="p"><Style/><ExtendedData><SchemaData>'
            f'<SimpleData name="risk">{risk}</SimpleData><SimpleData name="date">20261128</SimpleData>'
            f'</SchemaData></ExtendedData><LineString><coordinates>{pts}</coordinates></LineString></Placemark>')


def make_kmz(placemarks, extra_files=()):
    kml = '<?xml version="1.0"?><kml><Document><Folder>' + "".join(placemarks) + "</Folder></Document></kml>"
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("KML/Risk_20261128.kml", kml)
        for name in extra_files:
            z.writestr(name, "x")
    return buf.getvalue()


LINE = [(-66.0 + i * 0.001, 18.0 + (i % 2) * 0.00001) for i in range(50)]  # nearly straight
KMZ = make_kmz([placemark(0, LINE), placemark(2, LINE), placemark(3, [(-61.0, 13.0), (-61.1, 13.2)])])


def test_reads_levels_and_lines():
    lines = coastal.read_kmz(KMZ)
    assert [r for r, _ in lines] == [0, 2, 3]
    assert lines[0][1].shape == (50, 2)
    assert coastal.counts(lines) == {"low": 1, "warning": 0, "medium": 1, "high": 1, "no_data": 0}


def test_rejects_bad_files():
    with pytest.raises(ValueError):
        coastal.read_kmz(b"not a zip")
    with pytest.raises(ValueError):
        coastal.read_kmz(make_kmz([placemark(1, [(10.0, 50.0), (10.1, 50.1)])]))  # Europe
    with pytest.raises(ValueError):
        coastal.read_kmz(make_kmz([]))  # no coastline


def test_simplify_keeps_ends_and_shape():
    pts = np.array(LINE)
    out = coastal.simplify(pts)
    assert len(out) == 2 and (out[0] == pts[0]).all() and (out[-1] == pts[-1]).all()
    corner = np.array([[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1]], dtype=float)
    assert [1.0, 0.0] in coastal.simplify(corner).tolist()  # the corner stays


def test_geojson_leaves_out_low_and_rounds():
    geo = coastal.to_geojson(coastal.read_kmz(KMZ), date(2026, 11, 28))
    assert geo["date"] == "2026-11-28"
    assert [f["properties"]["level"] for f in geo["features"]] == ["medium", "high"]
    for f in geo["features"]:
        for seg in f["geometry"]["coordinates"]:
            for x, y in seg:
                assert round(x, 3) == x and round(y, 3) == y


def test_finds_the_newest_report_and_skips_what_the_site_has(tmp_path):
    asked = []

    def get(url):
        asked.append(url)
        if url.endswith("20261128.kmz"):
            return KMZ
        raise FetchError(f"HTTP 404 for {url}")

    sleeps = []
    assert coastal.run(tmp_path, today=date(2026, 11, 30), get=get, sleep=sleeps.append) == "updated"
    assert [u[-12:] for u in asked] == ["20261130.kmz", "20261129.kmz", "20261128.kmz"]
    assert sleeps == [1, 1]  # one request at a time, a second apart
    meta = json.loads((tmp_path / "coastal.json").read_text())
    assert meta["date"] == "2026-11-28" and meta["stretches"]["high"] == 1
    assert json.loads((tmp_path / "coastal-risk.geojson").read_text())["features"]

    # Next run: only days newer than the site's report are tried.
    asked.clear()
    assert coastal.run(tmp_path, today=date(2026, 11, 30), get=get, sleep=sleeps.append) == "up to date"
    assert len(asked) == 2


def test_other_errors_stop_and_change_nothing(tmp_path):
    def get(url):
        raise FetchError("HTTP 500 for x")

    with pytest.raises(FetchError):
        coastal.run(tmp_path, today=date(2026, 11, 30), get=get, sleep=lambda s: None)
    assert not (tmp_path / "coastal.json").exists()


def test_a_coastal_failure_never_fails_the_daily_job(tmp_path, monkeypatch, capsys):
    import sargasso_pipeline as sp

    def boom(*a, **k):
        raise FetchError("NOAA SIR down")

    monkeypatch.setattr(coastal, "run", boom)
    sp.update_coastal(tmp_path)
    assert "coastal risk not updated" in capsys.readouterr().err


def test_unknown_codes_count_as_no_data_and_are_not_drawn():
    lines = coastal.read_kmz(make_kmz([placemark(-1, LINE), placemark(3, LINE)]))
    assert coastal.counts(lines)["no_data"] == 1
    geo = coastal.to_geojson(lines, date(2026, 11, 28))
    assert [f["properties"]["level"] for f in geo["features"]] == ["high"]


def test_refuses_a_kml_bigger_than_the_cap(monkeypatch):
    kmz = make_kmz([placemark(1, LINE)])
    monkeypatch.setattr(coastal, "MAX_KML_BYTES", 50)
    with pytest.raises(ValueError, match="unexpectedly large"):
        coastal.read_kmz(kmz)
