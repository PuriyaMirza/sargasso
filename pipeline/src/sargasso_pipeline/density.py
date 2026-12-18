"""USF density: the weekly "% cover" map from USF's Sargassum Watch System.

USF's Optical Oceanography Lab publishes a 7-day "FAD" (floating algae
density) image for each of its regions. Unlike AFAI, these come from USF's
detection and coverage model, so the values are an estimate of the share of
each pixel covered by sargassum (docs/DECISIONS.md, 2026-12-03). The owner
has USF's go-ahead to show a map drawn from them, with credit.

We don't copy the pictures. For each region we:
1. read its page to find the newest 7-day density image,
2. check the image's lat/lon grid with USF's geo_reference file (Dr. Hu: the
   bounds plus linear interpolation give each pixel's lat/lon),
3. turn each pixel's color back into a value with USF's color bar,
4. average 5 x 5 pixels (about 5 km) onto our own grid.
Then we join the regions, and save a data PNG in the same layout as the
daily frames, which the site colors in its own style.

Output: public/data/density.png and public/data/density.json, plus the 1 km
pixels as 2 x 2 degree tiles under public/data/density-1km/<end date>/, which
the map loads when you zoom in. Only the newest week is kept.
"""

import io
import json
import os
import re
import shutil
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import numpy as np
from PIL import Image

from . import encode, grid
from .fetch import FetchError, http_get

BASE_URL = "https://optics.marine.usf.edu"
COLORBAR = "/images/cb/colorbar_fa_density_0.0_to_0.4.png"

# USF's regions with a 7-day density image, and the bounds from each region's
# "Region & Data Description" box (west, south, east, north). Together they
# cover our map except the open Atlantic north of about 23N and east of 75W.
REGIONS = {
    "GCOOS": (-98.0, 18.0, -79.0, 31.0),
    "SECOORA": (-92.0, 21.0, -75.0, 38.0),
    "YUCATAN": (-90.0, 15.0, -82.0, 22.0),
    "JAMAICA": (-82.0, 15.0, -75.0, 22.0),
    "PANAMA": (-84.0, 7.5, -75.0, 15.0),
    "ECARIB": (-75.0, 10.0, -60.0, 23.0),
    "C_ATLANTIC": (-63.0, 0.0, -38.0, 22.0),
}

USF_PIXELS_PER_DEGREE = 110  # 1 km images: 0.009091 degrees a pixel
BLOCK = 5  # USF pixels per side of one of our cells
CELLS_PER_DEGREE = USF_PIXELS_PER_DEGREE // BLOCK  # 22: about 5 km
WEST, SOUTH, EAST, NORTH = -98.0, 0.0, -38.0, 38.0  # our map's area
MIN_VALID = 13  # a cell needs more than half of its 25 pixels readable

# USF's color bar (63 x 275 px): rows 30 (0.4, ">0.4") to 259 (0.0), linear,
# read down column 20. Checked against its tick marks at 0.1, 0.2 and 0.3.
BAR_SIZE = (63, 275)
BAR_TOP, BAR_BOTTOM, BAR_COLUMN = 30, 259, 20
COVER_MAX = 0.4  # percent cover at the top of the bar
# The PNG spans USF's whole bar, 0-0.4, so the map can use USF's own scale
# (owner, 2026-12-18). It spanned 0-0.1 before, which clipped about 8% of the
# cells with any cover; steps are now 0.0016% (median cell with cover: 0.013%).
ENCODE_MAX = COVER_MAX

LAND, COAST, NO_DATA = (101, 67, 33), (255, 255, 255), (0, 0, 0)
MAX_COLOR_DISTANCE = 12  # a sea pixel this close to a bar color takes its value
MAX_UNKNOWN_SHARE = 0.01  # more unknown colors than this means the style changed

# 1 km tiles for zoomed-in views: plain lat/lon rows, north at the top, codes
# 1-255 over 0-FINE_MAX percent cover (the bar's full range), 0 = no data.
FINE_DIR = "density-1km"
TILE_DEG = 2
FINE_MAX = COVER_MAX

MAX_PNG_BYTES = 20_000_000  # USF's images are 0.1-2 MB
MAX_PAGE_BYTES = 5_000_000  # region pages are about 150 KB
MAX_LAG_DAYS = 14  # a region this far behind the newest week is left out
REQUEST_GAP = 1.0  # seconds between requests


def newest_image_path(page_html, roi):
    """(start date, end date, path) of the newest 7-day density image on a
    region's composite page, or None if the page lists none."""
    pattern = re.compile(
        rf"/subscription/multi_sensor_fusion/{roi}/\d{{4}}/comp/\d{{3}}/"
        rf"c(\d{{4}})(\d{{3}})(\d{{4}})(\d{{3}})\.1KM\.{roi}\.7DAY\.L3D\.FAD\.png"
    )
    found = []
    for m in pattern.finditer(page_html):
        y0, d0, y1, d1 = map(int, m.groups())
        start = date(y0, 1, 1) + timedelta(days=d0 - 1)
        end = date(y1, 1, 1) + timedelta(days=d1 - 1)
        found.append((end, start, m.group(0)))
    if not found:
        return None
    end, start, path = max(found)
    return start, end, path


def check_geo_reference(text, roi, width, height):
    """Check USF's geo_reference reply against the region's bounds.

    The reply is a world file: pixel width, two rotation terms, pixel height
    (negative), then the longitude and latitude of the top-left corner. USF's
    corner is the outer edge of the image (its Google Earth box agrees).
    """
    try:
        a, b, c, d, x0, y0 = (float(v) for v in text.split())
    except ValueError as err:
        raise ValueError(f"{roi}: unexpected geo_reference reply {text[:80]!r}") from err
    west, south, east, north = REGIONS[roi]
    step = 1 / USF_PIXELS_PER_DEGREE
    problems = []
    if abs(a - step) > 1e-5 or abs(d + step) > 1e-5 or b or c:
        problems.append(f"pixel size {a}, {d}")
    if abs(x0 - west) > 0.01 or abs(y0 - north) > 0.01:
        problems.append(f"corner {x0}, {y0}")
    if (width, height) != (round((east - west) / step), round((north - south) / step)):
        problems.append(f"image size {width} x {height}")
    if problems:
        raise ValueError(f"{roi}: the image grid isn't what we expect ({', '.join(problems)})")


def read_color_bar(png_bytes):
    """(colors, values): the bar's colors top to bottom and their percent cover."""
    with Image.open(io.BytesIO(png_bytes)) as image:
        bar = np.asarray(image.convert("RGB")).astype(int)
    if (bar.shape[1], bar.shape[0]) != BAR_SIZE:
        raise ValueError(f"The color bar is {bar.shape[1]} x {bar.shape[0]}, expected {BAR_SIZE}")
    colors = bar[BAR_TOP : BAR_BOTTOM + 1, BAR_COLUMN]
    # Sanity check: red at the top, navy (0) at the bottom.
    if not (colors[0][0] > 150 and colors[0][2] < 50 and tuple(colors[-1]) == (0, 0, 102)):
        raise ValueError("The color bar's colors aren't the ones we expect")
    rows = np.arange(colors.shape[0])
    values = COVER_MAX * (colors.shape[0] - 1 - rows) / (colors.shape[0] - 1)
    return colors, values


def decode_image(png_bytes, colors, values):
    """Percent cover per pixel (NaN for land, coastline, no data and unknown colors)."""
    if len(png_bytes) > MAX_PNG_BYTES:
        raise ValueError(f"A density image is {len(png_bytes):,} bytes, far larger than usual")
    with Image.open(io.BytesIO(png_bytes)) as image:
        rgb = np.asarray(image.convert("RGB")).astype(int)
    height, width, _ = rgb.shape
    flat = rgb.reshape(-1, 3)
    # Match each distinct color once, not each pixel.
    unique, inverse = np.unique(flat, axis=0, return_inverse=True)
    dist = np.sqrt(((unique[:, None, :] - colors[None, :, :]) ** 2).sum(-1))
    nearest = dist.argmin(1)
    value = np.where(dist.min(1) <= MAX_COLOR_DISTANCE, values[nearest], np.nan)
    masked = [(unique == c).all(1) for c in (LAND, COAST, NO_DATA)]
    known = np.logical_or.reduce(masked) | np.isfinite(value)
    value[np.logical_or.reduce(masked)] = np.nan
    unknown_share = float((~known[inverse.ravel()]).mean())
    if unknown_share > MAX_UNKNOWN_SHARE:
        raise ValueError(f"{unknown_share:.1%} of pixels have colors that aren't on the color bar")
    return value[inverse.ravel()].reshape(height, width)


def to_cells(cover):
    """Average 5 x 5 pixels into one cell. Returns (mean, readable pixel count)."""
    h, w = cover.shape
    blocks = cover.reshape(h // BLOCK, BLOCK, w // BLOCK, BLOCK)
    valid = np.isfinite(blocks).sum(axis=(1, 3))
    total = np.nansum(blocks, axis=(1, 3))
    with np.errstate(invalid="ignore", divide="ignore"):
        mean = np.where(valid >= MIN_VALID, total / np.maximum(valid, 1), np.nan)
    return mean, valid


def empty_grid():
    rows = round((NORTH - SOUTH) * CELLS_PER_DEGREE)
    cols = round((EAST - WEST) * CELLS_PER_DEGREE)
    return np.full((rows, cols), np.nan), np.zeros((rows, cols), dtype=int)


def place(mosaic, counts, roi, cells, valid):
    """Put one region's cells on our grid (north at the top). Where regions
    overlap, the region with more readable pixels in that cell wins."""
    west, _, _, north = REGIONS[roi]
    r0 = round((NORTH - north) * CELLS_PER_DEGREE)
    c0 = round((west - WEST) * CELLS_PER_DEGREE)
    h, w = cells.shape
    view, view_counts = mosaic[r0 : r0 + h, c0 : c0 + w], counts[r0 : r0 + h, c0 : c0 + w]
    better = (valid > view_counts) & np.isfinite(cells)
    view[better] = cells[better]
    view_counts[better] = valid[better]


def to_frame(mosaic, end):
    """Our grid as a grid.Frame (rows south to north), for the Mercator step."""
    rows, cols = mosaic.shape
    lat = SOUTH + (np.arange(rows) + 0.5) / CELLS_PER_DEGREE
    lon = WEST + (np.arange(cols) + 0.5) / CELLS_PER_DEGREE
    when = datetime(end.year, end.month, end.day, 12, tzinfo=timezone.utc)
    return grid.Frame(lat=lat, lon=lon, afai=mosaic[::-1].copy(), time=when)


def encode_cover(cover):
    """Percent cover (NaN = no data) to codes 1-255 over 0-ENCODE_MAX; 0 = no data."""
    codes = np.full(cover.shape, encode.NODATA, dtype=np.uint8)
    ok = np.isfinite(cover)
    scaled = np.clip(cover[ok], 0, ENCODE_MAX) / ENCODE_MAX
    codes[ok] = encode.FIRST_CODE + np.rint(scaled * (encode.LAST_CODE - encode.FIRST_CODE)).astype(np.uint8)
    return codes


def encode_fine(cover):
    """Per-pixel percent cover to codes 1-255 over 0-FINE_MAX; NaN = 0."""
    codes = np.zeros(cover.shape, dtype=np.uint8)
    ok = np.isfinite(cover)
    scaled = np.clip(cover[ok], 0, FINE_MAX) / FINE_MAX
    codes[ok] = encode.FIRST_CODE + np.rint(scaled * (encode.LAST_CODE - encode.FIRST_CODE)).astype(np.uint8)
    return codes


def place_fine(fine, roi, codes):
    """Put a region's 1 km codes on the full 1 km grid (north at the top).
    Where regions overlap, the first readable value stays."""
    west, _, _, north = REGIONS[roi]
    r0 = round((NORTH - north) * USF_PIXELS_PER_DEGREE)
    c0 = round((west - WEST) * USF_PIXELS_PER_DEGREE)
    h, w = codes.shape
    view = fine[r0 : r0 + h, c0 : c0 + w]
    empty = view == encode.NODATA
    view[empty] = codes[empty]


def tile_name(south, west):
    """'16N60W' for the tile whose south-west corner is 16 N, 60 W."""
    return f"{south}N{-west}W"


def write_tiles(fine, folder):
    """Save every 2 x 2 degree tile that has any readable pixel. Returns their names."""
    folder.mkdir(parents=True, exist_ok=True)
    step = TILE_DEG * USF_PIXELS_PER_DEGREE
    names = []
    for south in range(int(SOUTH), int(NORTH), TILE_DEG):
        for west in range(int(WEST), int(EAST), TILE_DEG):
            r0 = round((NORTH - south - TILE_DEG) * USF_PIXELS_PER_DEGREE)
            c0 = round((west - WEST) * USF_PIXELS_PER_DEGREE)
            tile = fine[r0 : r0 + step, c0 : c0 + step]
            if not tile.any():
                continue
            name = tile_name(south, west)
            encode.save_png(np.ascontiguousarray(tile), folder / f"{name}.png")
            names.append(name)
    return names


def read_current(data_dir):
    path = Path(data_dir) / "density.json"
    return json.loads(path.read_text()) if path.exists() else None


def run(data_dir, force=False, cache_dir=None, get=http_get, sleep=time.sleep):
    """Fetch the newest week for every region and write density.png and
    density.json. Returns "updated" or "up to date". Raises FetchError or
    ValueError if anything fails; the caller keeps the old files then."""
    data_dir = Path(data_dir)

    def fetch(path, first=False, max_bytes=MAX_PAGE_BYTES):
        if not first:
            sleep(REQUEST_GAP)
        if get is http_get:
            return get(BASE_URL + path, max_bytes=max_bytes)
        return get(BASE_URL + path)

    # 1. The newest image of each region.
    newest = {}
    for i, roi in enumerate(REGIONS):
        page = fetch(f"/cgi-bin/optics_data?roi={roi}&comp=1", first=i == 0).decode("utf-8", errors="replace")
        found = newest_image_path(page, roi)
        if found is None:
            raise ValueError(f"{roi}: no 7-day density image on its page")
        newest[roi] = found

    # A region stuck on an old week is left out (its area shows as outside
    # coverage) rather than mixed with newer weeks.
    newest_end = max(end for _, end, _ in newest.values())
    for roi in [r for r, (_, end, _) in newest.items() if (newest_end - end).days > MAX_LAG_DAYS]:
        print(f"WARNING: USF density: {roi} is stuck on {newest[roi][1]}; left out", file=sys.stderr)
        del newest[roi]

    current = read_current(data_dir)
    if not force and current and set(current.get("regions", {})) == set(newest) and all(
        current.get("regions", {}).get(roi, {}).get("end") == end.isoformat() for roi, (_, end, _) in newest.items()
    ):
        print("USF density: already up to date")
        return "up to date"

    # 2. Decode each region onto our grid.
    colors, values = read_color_bar(fetch(COLORBAR))
    mosaic, counts = empty_grid()
    fine = np.zeros((round((NORTH - SOUTH) * USF_PIXELS_PER_DEGREE), round((EAST - WEST) * USF_PIXELS_PER_DEGREE)), dtype=np.uint8)
    for roi, (start, end, path) in newest.items():
        png = cached(cache_dir, path, lambda: fetch(path, max_bytes=MAX_PNG_BYTES))
        with Image.open(io.BytesIO(png)) as image:
            width, height = image.size
        name = path.rsplit("/", 1)[1]
        check_geo_reference(fetch(f"/cgi-bin/geo_reference?name=/{name}").decode("ascii", "replace"), roi, width, height)
        cover = decode_image(png, colors, values)
        place_fine(fine, roi, encode_fine(cover))
        cells, valid = to_cells(cover)
        place(mosaic, counts, roi, cells, valid)
        print(f"  {roi}: {start} to {end}, {np.isfinite(cells).mean():.0%} of cells readable")

    if not np.isfinite(mosaic).any():
        raise ValueError("USF density: no readable cells in any region")

    # 3. Save, in the same layout as the daily frames.
    ends = sorted({end for _, end, _ in newest.values()})
    image, bounds = grid.to_mercator_rows(to_frame(mosaic, ends[-1]))
    codes = encode_cover(image)
    starts = sorted({start for start, _, _ in newest.values()})
    meta = {
        "start": starts[0].isoformat(),
        "end": ends[-1].isoformat(),
        "same_dates": len(ends) == 1 and len(starts) == 1,
        "source": "USF Optical Oceanography Lab, Sargassum Watch System: 7-day FAD (floating algae density)",
        "source_url": f"{BASE_URL}/projects/saws.html",
        "values": "estimated percent cover of sargassum, averaged over about 5 km cells (USF model)",
        "image": "density.png",
        "width": int(codes.shape[1]),
        "height": int(codes.shape[0]),
        "bounds": {k: round(getattr(bounds, k), 6) for k in ("west", "south", "east", "north")},
        "rows": "evenly spaced in Web Mercator, north at the top",
        "encoding": {
            "nodata": encode.NODATA,
            "first_code": encode.FIRST_CODE,
            "last_code": encode.LAST_CODE,
            "cover_min": 0.0,
            "cover_max": ENCODE_MAX,
        },
        "regions": {
            roi: {"bounds": list(REGIONS[roi]), "start": s.isoformat(), "end": e.isoformat()}
            for roi, (s, e, _) in newest.items()
        },
    }
    # The 1 km tiles go in a folder named after the week, so a browser never
    # mixes an old cached tile with a new week, and density.json points at
    # the folder only once it's complete.
    fine_dir = data_dir / FINE_DIR
    week_dir = fine_dir / meta["end"]
    # Build the folder under a temporary name and rename it when complete, so
    # a crash never leaves the live density.json pointing at half the tiles.
    building = fine_dir / f"{meta['end']}.tmp"
    if building.exists():
        shutil.rmtree(building)
    tiles = write_tiles(fine, building)
    if week_dir.exists():
        shutil.rmtree(week_dir)  # only with --force on the same week
    os.replace(building, week_dir)
    meta["fine"] = {
        "dir": f"{FINE_DIR}/{meta['end']}",
        "tile_deg": TILE_DEG,
        "pixels_per_degree": USF_PIXELS_PER_DEGREE,
        "rows": "plain latitude/longitude, north at the top; tile name = its south-west corner",
        "encoding": {
            "nodata": encode.NODATA,
            "first_code": encode.FIRST_CODE,
            "last_code": encode.LAST_CODE,
            "cover_min": 0.0,
            "cover_max": FINE_MAX,
        },
        "tiles": tiles,
    }
    write_atomically(data_dir / "density.png", lambda tmp: encode.save_png(codes, tmp))
    text = json.dumps(meta, indent=2) + "\n"
    write_atomically(data_dir / "density.json", lambda tmp: tmp.write_text(text))
    # Older weeks' tiles, now that nothing points at them.
    for old in fine_dir.iterdir():
        if old.is_dir() and old != week_dir:
            shutil.rmtree(old)
    size = (data_dir / "density.png").stat().st_size
    tiles_size = sum(f.stat().st_size for f in week_dir.iterdir())
    print(f"USF density: wrote {meta['start']} to {meta['end']} ({size:,} bytes; {len(tiles)} tiles, {tiles_size:,} bytes)")
    return "updated"


def cached(cache_dir, path, download):
    """Reuse a download saved under cache_dir (development only)."""
    if cache_dir is None:
        return download()
    file = Path(cache_dir) / "usf" / path.rsplit("/", 1)[1]
    if file.exists():
        return file.read_bytes()
    data = download()
    file.parent.mkdir(parents=True, exist_ok=True)
    write_atomically(file, lambda tmp: tmp.write_bytes(data))
    return data


def write_atomically(path, write):
    tmp = path.with_name(path.name + ".tmp")
    write(tmp)
    os.replace(tmp, path)
