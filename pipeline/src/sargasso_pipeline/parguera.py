"""The base map under the trap map (Ground truth section): the sea floor, the
land and the mangroves around La Parguera, Puerto Rico.

One-off, like `npm run land-detail`: the daily job never runs it, and the site
never contacts these servers. Run it again only to change the look or the area:

    uv run --group basemap sargasso-parguera

It reads one small window from three free public datasets (one request at a
time, kept in .cache/parguera/), and writes small files to public/data/parguera/:

    relief.webp         the whole area, about 7 m per pixel
    relief-detail.webp  around the traps, about 3 m per pixel, for zooming in
    relief-wide.webp    relief.webp smaller, with edges that fade out, for zooming out
    coast.json          the coastline of the island's southwest, for zooming out (GeoJSON)
    outline.json        the edges of the land and of the mangroves (GeoJSON)
    base.json           where the pictures sit, and the colors the legend shows

Sources (docs/DECISIONS.md, 2026-12-23):
- Depth and height: NOAA's CUDEM grid, 1/9 arc-second (about 3 m), in metres
  above or below PRVD02 (about mean sea level). Some cells are interpolated.
  Along the town's shore it is up to 3 m too shallow, ending in straight lines,
  so that strip is moved onto NOAA's own 2019 lidar survey (`mend`).
- Mangroves and land: ESA WorldCover 2021 (10 m), from Sentinel satellites.
- Shoreline: Sentinel-2 near-infrared light (10 m). Water swallows it and land
  reflects it, so even the thin sand and rubble cays that ESA leaves out show
  up. The median of six clear passes removes boats, wakes and foam.
- Coastline of the southwest: GSHHG, from the main map's own tiles (`npm run
  land-detail`). Around La Parguera it marks reefs as land where NOAA measured
  water, so its cays are left out where the picture shows the real ones.

rasterio, scipy, contourpy and shapely are imported inside the functions that
need them: the daily job and its tests run without them."""

import argparse
import json
import os
import sys
import time
from pathlib import Path

import numpy as np

from .sources import USER_AGENT

# West, south, east, north in degrees. BOX is the whole picture; DETAIL the sharper part around the traps.
# BOX ends at 67.108 W because the Sentinel-2 tile does (67.11 W).
BOX = (-67.108, 17.89, -66.968, 17.99)
DETAIL = (-67.095, 17.93, -66.985, 17.982)
CELL = 3.5  # Web Mercator metres per pixel: 3.33 m on the ground here, as fine as NOAA's grid
GROUND = CELL * float(np.cos(np.radians(17.94)))  # the same, in real metres
OVERVIEW_STEP = 2  # relief.webp keeps one pixel for every 2 x 2
COAST = (-67.6, 17.6, -66.2, 18.6)  # what coast.json covers: more than the map can show
WIDE_WIDTH = 900  # pixels across in relief-wide.webp
EARTH = 6378137.0  # the radius Web Mercator uses, in metres

NOAA = "https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/dem"
CUDEM = [f"{NOAA}/NCEI_ninth_Topobathy_PuertoRico_9525/ncei19_n18x00_w067x{part}_2022v2.tif" for part in ("25", "00")]
SURVEY = [f"{NOAA}/NGS_PR_Topobathy_DEM_2019_9392/pr_block_E/2019_{east}e_{north}n_dem.tif"
          for north in (1988500, 1989500) for east in range(705300, 714300, 1000)]
MEND = (-67.058, 17.9672, -66.986, 17.9755)  # the strip where the two disagree
ESA = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N15W069_Map.tif"
ESA_WATER, ESA_BUILT, ESA_MANGROVE = 80, 50, 95
SENTINEL = "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/19/Q/GV"
PASSES = [  # clear days over La Parguera, picked by eye
    "2025/3/S2B_19QGV_20250312_0_L2A", "2025/3/S2C_19QGV_20250317_0_L2A", "2025/12/S2C_19QGV_20251202_0_L2A",
    "2025/12/S2A_19QGV_20251204_0_L2A", "2025/12/S2B_19QGV_20251227_0_L2A", "2026/2/S2C_19QGV_20260220_0_L2A",
]
RED, NEAR_INFRARED = "B04", "B08"

# Colors: depth in metres, from the shallowest to the page's own ink. The gold circles need 3:1 contrast on all of it.
DEPTH_COLORS = [(0, "#4a7572"), (1, "#406a68"), (3, "#2e5657"), (8, "#1d4043"), (15, "#143135"), (22, "#0f2529"), (40, "#0a181a")]
LAND_COLOR = "#24231f"
MANGROVE_COLOR = "#3d4a33"
SEA_EXAGGERATION, LAND_EXAGGERATION = 5, 1.2  # how much steeper the shading makes slopes look


# ---------- Positions and colors (numpy only) ----------

def mercator(lon, lat):
    """Degrees -> Web Mercator metres, the map's own coordinates."""
    return EARTH * np.radians(lon), EARTH * np.log(np.tan(np.pi / 4 + np.radians(lat) / 2))


def degrees(x, y):
    """Web Mercator metres -> longitude and latitude."""
    return np.degrees(np.asarray(x) / EARTH), np.degrees(2 * np.arctan(np.exp(np.asarray(y) / EARTH)) - np.pi / 2)


def grid(box=BOX):
    """The pixel grid over a box: its west and north edges in metres, its width and height in pixels."""
    x0, y0 = mercator(box[0], box[1])
    x1, y1 = mercator(box[2], box[3])
    return float(x0), float(y1), round(float(x1 - x0) / CELL), round(float(y1 - y0) / CELL)


def rgb(color):
    return np.array([int(color[i:i + 2], 16) for i in (1, 3, 5)], dtype=float)


def to_light(c):
    """sRGB 0-255 -> amount of light, so shading multiplies light, not color codes."""
    c = np.asarray(c, dtype=float) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def from_light(v):
    v = np.clip(v, 0, 1)
    return np.where(v <= 0.0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - 0.055) * 255


def depth_color(depth):
    """Depth in metres -> color, blended between the steps in DEPTH_COLORS."""
    steps = [d for d, _ in DEPTH_COLORS]
    colors = np.array([rgb(c) for _, c in DEPTH_COLORS])
    return np.stack([np.interp(depth, steps, colors[:, i]) for i in range(3)], axis=-1)


def hillshade(z, exaggeration, cell=GROUND, sun=(280, 315, 350), height=42):
    """How brightly a low sun lights each pixel: 1 on flat ground, more on slopes
    facing it. The average of three suns around the northwest, so ridges in any
    direction show. Rows run north to south."""
    south, east = np.gradient(z, cell)
    east, north = east * exaggeration, -south * exaggeration
    steep = np.sqrt(1 + east**2 + north**2)
    up = np.sin(np.radians(height))
    total = 0
    for a in np.radians(sun):
        toward = -east * np.sin(a) - north * np.cos(a)
        total = total + np.clip((toward * np.cos(np.radians(height)) + up) / steep, 0, 1)
    return total / len(sun) / up


# ---------- Downloads ----------

def read_window(url, path, box=BOX, margin=0.003, **options):
    """Save the part of a big picture that covers our box, reading only that part."""
    import rasterio
    from rasterio.warp import transform_bounds
    from rasterio.windows import from_bounds

    west, south, east, north = box
    with rasterio.open(f"/vsicurl/{url}", **options) as src:
        wanted = from_bounds(*transform_bounds("EPSG:4326", src.crs, west - margin, south - margin, east + margin, north + margin), src.transform)
        whole = rasterio.windows.Window(0, 0, src.width, src.height)
        window = wanted.round_offsets().round_lengths().intersection(whole)
        data = src.read(1, window=window)
        # Sentinel-2 marks "no data" with 0, but here 0 is water too dark to measure. NOAA's -9999 is real.
        profile = {"driver": "GTiff", "height": data.shape[0], "width": data.shape[1], "count": 1, "dtype": data.dtype,
                   "crs": src.crs, "transform": src.window_transform(window), "nodata": src.nodata or None, "compress": "deflate"}
    tmp = path.with_suffix(".tmp")
    with rasterio.open(tmp, "w", **profile) as out:
        out.write(data, 1)
    os.replace(tmp, path)


def fetch(cache):
    """Every source file, downloaded once: {name: path}."""
    os.environ.update(GDAL_HTTP_USERAGENT=USER_AGENT, GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
                      GDAL_HTTP_MAX_RETRY="4", GDAL_HTTP_RETRY_DELAY="2")
    cache.mkdir(parents=True, exist_ok=True)
    urls = {f"cudem-{i}": url for i, url in enumerate(CUDEM)}
    urls |= {f"survey-{i}": url for i, url in enumerate(SURVEY)}
    urls["esa"] = ESA
    for band in (RED, NEAR_INFRARED):
        urls |= {f"{band}-{p.split('_')[2]}": f"{SENTINEL}/{p}/{band}.tif" for p in PASSES}
    paths = {}
    for name, url in urls.items():
        paths[name] = cache / f"{name}.tif"
        if not paths[name].exists():
            print(f"Reading {name}")
            # The survey has a picture every metre; its half-size copy (2 m) is plenty for our 3 m pixels.
            read_window(url, paths[name], **({"overview_level": 0} if name.startswith("survey") else {}))
            time.sleep(1)
    return paths


def warp(paths, how="bilinear", gaps=False):
    """Downloaded windows, joined and redrawn on our pixel grid. Empty pixels
    are an error, unless `gaps` says to expect them (then they are NaN)."""
    import rasterio
    from rasterio.transform import from_origin
    from rasterio.warp import Resampling, reproject

    x0, y1, width, height = grid()
    out = np.full((height, width), np.nan, dtype="float32")
    for path in paths:
        part = np.full_like(out, np.nan)
        with rasterio.open(path) as src:
            reproject(rasterio.band(src, 1), part, dst_transform=from_origin(x0, y1, CELL, CELL), dst_crs="EPSG:3857",
                      dst_nodata=np.nan, resampling=Resampling[how])
        out = np.where(np.isnan(out), part, out)
    if np.isnan(out).any() and not gaps:
        raise ValueError(f"{paths[0].name}: {np.isnan(out).sum():,} empty pixels in the box")
    return out


def mend(z, survey):
    """Move NOAA's grid onto its 2019 survey inside MEND. Where the survey
    measured nothing (murky water), move it as much as the cells around."""
    from rasterio.fill import fillnodata

    x0, y1, _, _ = grid()
    west, north, width, height = grid(MEND)
    left, top = round((west - x0) / CELL), round((y1 - north) / CELL)
    strip = np.s_[top:top + height, left:left + width]
    off = z[strip] - survey[strip]
    measured = ~np.isnan(off)
    print(f"Mending the strip by the town: the grid was {np.median(off[measured & (survey[strip] < -1)]):.1f} m too shallow (median)")
    mended = z.copy()
    mended[strip] -= fillnodata(np.where(measured, off, 0).astype("float32"), measured, max_search_distance=100)
    return mended


# ---------- Land and mangroves ----------

def clear_view(paths, band):
    """One picture from six passes: each levelled on its darkest water, then the median."""
    passes = [warp([path], "cubic_spline") for name, path in paths.items() if name.startswith(band)]
    return np.median([p - np.percentile(p, 20) for p in passes], axis=0)


def land_and_mangroves(paths):
    """Two smooth fields that cross 0.5 at the shoreline and at the edge of the
    mangroves (which run on over the water: `outline` cuts them at the shoreline)."""
    from scipy import ndimage

    near, red, esa = clear_view(paths, NEAR_INFRARED), clear_view(paths, RED), warp([paths["esa"]], "nearest")
    # Land: 10% or more of near-infrared light comes back (values are reflectance x 10,000),
    # or ESA calls it land and it's more than about 13 m from the water (dark roofs, wet flats).
    inland = ndimage.binary_erosion(esa != ESA_WATER, iterations=4)
    land_field = np.maximum(np.clip(near / 2000, 0, 1), ndimage.gaussian_filter(inland.astype("float32"), 1.2))
    pieces, count = ndimage.label(land_field >= 0.5)
    area = np.bincount(pieces.ravel()) * GROUND**2
    kept = area >= 200  # smaller specks are boats, docks and breaking waves
    kept[0] = False
    land = kept[pieces]
    land_field = np.where(land | ndimage.binary_dilation(land, iterations=3), land_field, np.minimum(land_field, 0.49))

    # Mangroves: ESA's class, plus the wooded cays (ESA calls some of those plain trees).
    mainland = np.argmax(area[1:]) + 1
    cays = [i for i in range(1, count + 1) if kept[i] and i != mainland]
    green = ndimage.mean((near - red) / np.clip(near + red, 1, None), pieces, cays)
    built = ndimage.mean(esa == ESA_BUILT, pieces, cays)
    wooded = [i for i, g, b in zip(cays, green, built) if g > 0.35 and b < 0.05 and area[i] < 40_000]
    mangrove = (ndimage.gaussian_filter((esa == ESA_MANGROVE).astype("float32"), 2) >= 0.5) | np.isin(pieces, wooded)
    mangrove &= land
    print(f"{len(cays)} cays, {len(wooded)} of them wooded; {mangrove.sum() * GROUND**2 / 10_000:.0f} ha of mangroves")
    mangrove |= ndimage.binary_dilation(mangrove, iterations=4) & ~land
    return land_field, ndimage.gaussian_filter(mangrove.astype("float32"), 1)


def outline(field, tolerance, smallest, within=None):
    """The 0.5 line of a field as one shape in Web Mercator, simplified to
    `tolerance` metres, without pieces or holes under `smallest` square metres."""
    from contourpy import contour_generator
    from shapely import unary_union
    from shapely.geometry import Polygon

    x0, y1, width, height = grid()
    xs, ys = x0 + (np.arange(width) + 0.5) * CELL, y1 - (np.arange(height) + 0.5) * CELL
    points, offsets = contour_generator(xs, ys, field, fill_type="OuterOffset").filled(0.5, 1e9)
    stretch = CELL / GROUND  # Mercator metres are longer than real ones here
    big = smallest * stretch**2
    shapes = []
    for p, o in zip(points, offsets):
        edge, *holes = [p[a:b] for a, b in zip(o[:-1], o[1:])]
        shape = Polygon(edge, [h for h in holes if Polygon(h).area >= big]).simplify(tolerance * stretch)
        shapes.append(shape if shape.is_valid else shape.buffer(0))
    whole = unary_union(shapes)
    if within is not None:
        whole = whole.intersection(within)
    return [part for part in whole.geoms if part.geom_type == "Polygon" and part.area >= big]


def geojson(kind, polygons):
    """Polygons as one GeoJSON feature, in degrees to 5 decimals (about 1 m)."""
    from shapely import MultiPolygon, set_precision, transform

    shape = transform(MultiPolygon(polygons), lambda points: np.column_stack(degrees(*points.T)))
    shape = set_precision(shape, 1e-5)  # rounds without letting edges cross
    parts = [p for p in getattr(shape, "geoms", [shape]) if p.geom_type == "Polygon"]
    rings = [[np.round(ring.coords, 5).tolist() for ring in (p.exterior, *p.interiors)] for p in parts]
    return {"type": "Feature", "properties": {"kind": kind}, "geometry": {"type": "MultiPolygon", "coordinates": rings}}


# ---------- The picture ----------

def paint(z, land_field, mangrove_field):
    """Sea floor colored by depth and lit from the northwest, with land and mangroves on top."""
    from scipy.ndimage import gaussian_filter

    def lit(color, light, strength):
        return to_light(color) * (1 + strength * (np.clip(light, 0.25, 1.9) - 1))[..., None]

    sea_light = hillshade(gaussian_filter(np.clip(z, -60, 0.6), 0.7), SEA_EXAGGERATION)
    land_light = hillshade(gaussian_filter(z, 1), LAND_EXAGGERATION)
    picture = lit(depth_color(np.clip(-z, 0, None)), sea_light, 0.55)
    land = land_field >= 0.5
    for here, color, strength in ((land, LAND_COLOR, 0.5), (land & (mangrove_field >= 0.5), MANGROVE_COLOR, 0.3)):
        cover = gaussian_filter(here.astype("float32"), 0.6)[..., None]
        picture = picture * (1 - cover) + lit(rgb(color), land_light, strength) * cover
    return picture


def save_picture(picture, box, step, path, quality):
    """Crop to a box, average step x step pixels, save. Returns what base.json says about it."""
    from PIL import Image

    x0, y1, _, _ = grid()
    bx0, by1, width, height = grid(box)
    left, top = round((bx0 - x0) / CELL), round((y1 - by1) / CELL)
    width, height = width // step * step, height // step * step
    crop = picture[top:top + height, left:left + width]
    small = crop.reshape(height // step, step, width // step, step, 3).mean(axis=(1, 3))
    Image.fromarray(np.round(from_light(small)).astype("uint8")).save(path, quality=quality, method=6)
    x, y = x0 + left * CELL, y1 - top * CELL
    west, north = degrees(x, y)
    east, south = degrees(x + width * CELL, y - height * CELL)
    print(f"{path.name}: {width // step} x {height // step}, {path.stat().st_size // 1024} KB")
    return {"file": path.name, "bounds": [round(float(v), 6) for v in (west, south, east, north)]}


def coast(data_dir):
    """The land in COAST, in one piece, without the cays that touch the picture."""
    from shapely import box, unary_union
    from shapely.geometry import shape

    tiles = [json.loads((Path(data_dir) / "land-detail" / f"{name}.json").read_text()) for name in ("-68_16", "-68_18")]
    pieces = [shape(f["geometry"]) for tile in tiles for f in tile["features"] if f["geometry"]["type"] == "MultiPolygon"]
    land = unary_union([piece.buffer(0) for piece in pieces]).intersection(box(*COAST))
    mainland, *cays = sorted((piece for piece in land.geoms if piece.geom_type == "Polygon"), key=lambda piece: -piece.area)
    kept = [mainland, *(cay for cay in cays if not cay.intersects(box(*BOX)))]
    shapes = [[[[round(x, 4), round(y, 4)] for x, y in ring.coords] for ring in (piece.exterior, *piece.interiors)] for piece in kept]
    return {"type": "Feature", "properties": {}, "geometry": {"type": "MultiPolygon", "coordinates": shapes}}


def save_wide(overview, out):
    """relief.webp at WIDE_WIDTH pixels, fading to nothing at its edges, so that
    on a map of the whole southwest coast it doesn't end in a hard rectangle."""
    from PIL import Image

    picture = Image.open(out / overview["file"]).convert("RGB")
    width, height = WIDE_WIDTH, round(WIDE_WIDTH * picture.height / picture.width)
    fade = 0.12 * width  # how far from an edge the picture is whole again
    x, y = (np.minimum(np.arange(n), n - 1 - np.arange(n)) / fade for n in (width, height))
    ramp = np.clip(np.minimum(x[None, :], y[:, None]), 0, 1)
    alpha = np.round(ramp * ramp * (3 - 2 * ramp) * 255).astype("uint8")
    small = picture.resize((width, height), Image.Resampling.LANCZOS)
    small.putalpha(Image.fromarray(alpha))
    path = out / "relief-wide.webp"
    small.save(path, quality=82, method=6)
    print(f"{path.name}: {width} x {height}, {path.stat().st_size // 1024} KB")
    return {"file": path.name, "bounds": overview["bounds"]}


def run(data_dir, cache_dir):
    from shapely import unary_union

    out = Path(data_dir) / "parguera"
    out.mkdir(parents=True, exist_ok=True)
    paths = fetch(Path(cache_dir))
    z = mend(warp([p for name, p in paths.items() if name.startswith("cudem")]),
             warp([p for name, p in paths.items() if name.startswith("survey")], "average", gaps=True))
    land_field, mangrove_field = land_and_mangroves(paths)

    land = outline(land_field, 1.6, 200)
    mangrove = outline(mangrove_field, 2.2, 300, within=unary_union(land))
    text = json.dumps({"type": "FeatureCollection", "features": [geojson("land", land), geojson("mangrove", mangrove)]},
                      separators=(",", ":"))
    (out / "outline.json").write_text(text + "\n")
    print(f"outline.json: {len(land)} pieces of land, {len(text) // 1024} KB")

    text = json.dumps(coast(data_dir), separators=(",", ":"))
    (out / "coast.json").write_text(text + "\n")
    print(f"coast.json: {len(text) // 1024} KB")

    picture = paint(z, land_field, mangrove_field)
    overview = save_picture(picture, BOX, OVERVIEW_STEP, out / "relief.webp", 90)
    base = {
        "overview": overview,
        "detail": save_picture(picture, DETAIL, 1, out / "relief-detail.webp", 88),
        "wide": save_wide(overview, out),
        "depth": DEPTH_COLORS, "land": LAND_COLOR, "mangrove": MANGROVE_COLOR,
    }
    (out / "base.json").write_text(json.dumps(base, indent=2) + "\n")


def main(argv=None):
    from . import REPO_ROOT

    parser = argparse.ArgumentParser(prog="sargasso-parguera", description="Rebuild the base map under the trap map.")
    parser.add_argument("--data-dir", type=Path, default=REPO_ROOT / "public" / "data")
    parser.add_argument("--cache-dir", type=Path, default=REPO_ROOT / "pipeline" / ".cache" / "parguera")
    args = parser.parse_args(sys.argv[1:] if argv is None else argv)
    run(args.data_dir, args.cache_dir)
    return 0
