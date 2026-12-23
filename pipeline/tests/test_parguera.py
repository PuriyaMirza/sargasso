"""The base map under the trap map: the script's own math, and the files it last
wrote. Needs only numpy and Pillow: the daily job runs this without rasterio."""

import json

import numpy as np
from PIL import Image

from sargasso_pipeline import REPO_ROOT, parguera

FILES = REPO_ROOT / "public" / "data" / "parguera"
BASE = json.loads((FILES / "base.json").read_text())
TRAPS = {  # CARICOOS's own positions, December 2026
    "Corral-East": (-67.00227, 17.94434), "Corral-Center": (-67.00623, 17.94363), "Corral-West": (-67.00938, 17.94375),
    "Enrique": (-67.05019, 17.95429), "Godo": (-67.04777, 17.97034), "Laurel": (-67.05644, 17.94308),
    "Media Luna-Center": (-67.04021, 17.93979), "Monsio José-Entrance": (-67.07653, 17.96756),
    "Monsio José-Center": (-67.07694, 17.96876), "Monsio José (Ana)": (-67.06536, 17.97267),
    "Monsio José (Varadero)": (-67.06234, 17.97378), "San Cristóbal": (-67.07675, 17.94229),
}
TOWN, OPEN_SEA = (-67.0455, 17.9765), (-67.025, 17.94)


def rings(kind):
    features = json.loads((FILES / "outline.json").read_text())["features"]
    [shape] = [f["geometry"]["coordinates"] for f in features if f["properties"]["kind"] == kind]
    return [np.array(ring) for polygon in shape for ring in polygon]


def inside(lon, lat, edges):
    """Is a point inside? Count the edges due east of it: an odd number means yes."""
    crossed = 0
    for ring in edges:
        (x0, y0), (x1, y1) = ring[:-1].T, ring[1:].T
        cuts = (y0 > lat) != (y1 > lat)
        crossed += np.sum(x0[cuts] + (lat - y0[cuts]) / (y1[cuts] - y0[cuts]) * (x1[cuts] - x0[cuts]) > lon)
    return crossed % 2 == 1


def metres_to_edge(lon, lat, edges):
    """How far a point is from the nearest edge."""
    metres = 105_900, 111_300  # in one degree of longitude and of latitude, here
    nearest = np.inf
    for ring in edges:
        start, end = (ring[:-1] - (lon, lat)) * metres, (ring[1:] - (lon, lat)) * metres
        along = np.clip(-np.sum(start * (end - start), axis=1) / np.sum((end - start) ** 2, axis=1), 0, 1)
        nearest = min(nearest, np.hypot(*(start + along[:, None] * (end - start)).T).min())
    return nearest


def test_positions_match_the_maps_own_coordinates():
    # The corner of every web map: 180 E, 85.0511 N is 20,037,508.34 m from the middle both ways.
    np.testing.assert_allclose(parguera.mercator(180, 85.0511287798066), (20037508.34, 20037508.34), atol=0.01)
    np.testing.assert_allclose(parguera.degrees(*parguera.mercator(-67.05, 17.95)), (-67.05, 17.95))


def test_depth_colors_blend_between_the_steps():
    first, second = (parguera.rgb(color) for _, color in parguera.DEPTH_COLORS[:2])
    np.testing.assert_allclose(parguera.depth_color(np.array([0, 0.5, 1])), [first, (first + second) / 2, second])
    np.testing.assert_allclose(parguera.depth_color(500), parguera.rgb(parguera.DEPTH_COLORS[-1][1]))  # deeper than the last step


def test_shading_leaves_flat_ground_alone_and_lights_slopes_facing_northwest():
    south, east = np.mgrid[0:9, 0:9] * parguera.GROUND
    np.testing.assert_allclose(parguera.hillshade(np.zeros((9, 9)), 5), 1)
    assert (parguera.hillshade(0.1 * (south + east), 1) > 1).all()  # rises to the southeast, so it faces northwest
    assert (parguera.hillshade(-0.1 * (south + east), 1) < 1).all()


def test_pictures_are_where_base_json_says():
    for name, box in (("overview", parguera.BOX), ("detail", parguera.DETAIL)):
        west, south, east, north = BASE[name]["bounds"]
        np.testing.assert_allclose((west, south, east, north), box, atol=1e-4)
        width, height = Image.open(FILES / BASE[name]["file"]).size
        (x0, y0), (x1, y1) = parguera.mercator(west, south), parguera.mercator(east, north)
        np.testing.assert_allclose((x1 - x0) / width, (y1 - y0) / height, rtol=1e-3)  # square pixels: not stretched


def test_the_wide_picture_covers_the_same_area_and_fades_out_at_its_edges():
    assert BASE["wide"]["bounds"] == BASE["overview"]["bounds"]
    alpha = np.asarray(Image.open(FILES / BASE["wide"]["file"]).convert("RGBA"))[:, :, 3]
    height, width = alpha.shape
    assert max(alpha[0].max(), alpha[-1].max(), alpha[:, 0].max(), alpha[:, -1].max()) < 5
    west, south, east, north = BASE["wide"]["bounds"]
    for lon, lat in TRAPS.values():
        assert alpha[int((north - lat) / (north - south) * height), int((lon - west) / (east - west) * width)] > 250


def test_the_legend_shows_the_colors_the_picture_uses():
    assert [tuple(step) for step in BASE["depth"]] == parguera.DEPTH_COLORS
    assert (BASE["land"], BASE["mangrove"]) == (parguera.LAND_COLOR, parguera.MANGROVE_COLOR)


def test_town_is_land_and_the_sea_is_sea_in_the_outline_and_the_pictures():
    land = rings("land")
    assert inside(*TOWN, land) and not inside(*OPEN_SEA, land)
    for name in ("overview", "detail"):
        west, south, east, north = BASE[name]["bounds"]
        picture = np.asarray(Image.open(FILES / BASE[name]["file"]).convert("RGB")).astype(int)
        height, width, _ = picture.shape
        for (lon, lat), is_land in ((TOWN, True), (OPEN_SEA, False)):
            r, _, b = picture[int((north - lat) / (north - south) * height), int((lon - west) / (east - west) * width)]
            assert (r > b) == is_land  # land is drawn warm, the sea blue-green


def test_the_coastline_has_the_towns_on_land_and_no_false_cays_near_the_traps():
    pieces = [[np.array(ring) for ring in piece] for piece in json.loads((FILES / "coast.json").read_text())["geometry"]["coordinates"]]
    edges = [ring for piece in pieces for ring in piece]
    for town in ((-67.14, 18.201), (-67.146, 18.087), (-67.045, 18.081), (-66.614, 18.011), TOWN):
        assert inside(*town, edges)
    assert not inside(*OPEN_SEA, edges)
    west, south, east, north = parguera.BOX
    small = [ring for piece in pieces for ring in piece[:1] if np.ptp(ring[:, 0]) < 0.1]
    assert small  # the islets farther east stay
    for lon, lat in (ring.T for ring in small):
        assert lon.max() < west or lon.min() > east or lat.max() < south or lat.min() > north


def test_every_trap_stands_at_the_shore_of_a_cay():
    # CARICOOS puts the traps on the seaward edge of reefs and cays: at most 15 m
    # inside the drawn shore (the satellites see 10 m), or 100 m off it.
    # A map drawn 200 m off its place, in any direction, fails here.
    land = rings("land")
    for name, spot in TRAPS.items():
        assert metres_to_edge(*spot, land) <= (15 if inside(*spot, land) else 100), name
