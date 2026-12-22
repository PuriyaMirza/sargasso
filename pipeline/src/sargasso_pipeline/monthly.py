"""Monthly history: one composite map per month since 2017, plus a
regional index per month (series.csv).

Run it once with `uv run sargasso-monthly`; it skips months already written,
so it can be stopped and started again. Polite by design (CLAUDE.md): one
request per month, a pause between requests, and retries with backoff.

How a month is built (docs/DECISIONS.md, 2026-11-29):
- Download the 7-day composite every 7th day of the month (4 or 5 frames,
  together covering the whole month) in one request, every 6th grid cell.
- Average each pixel over the frames where it has data. A pixel with no data
  in any frame stays no data.
"""

import argparse
import calendar
import csv
import json
import sys
import time
import warnings
from datetime import date, datetime, timezone
from pathlib import Path

import netCDF4
import numpy as np

from . import coast, encode, grid, regions, sources
from .fetch import TIME_FORMAT, FetchError, griddap_url, http_get

MONTHLY_STRIDE = 4  # about 6.7 km per pixel (was 6, 10 km; docs/DECISIONS.md, 2026-11-30)
# The record starts 2016-06-18, but 2016 has only July and August (August from one
# frame), then a five-month gap, so it's left out (docs/DECISIONS.md, 2026-12-22).
FIRST_MONTH = (2017, 1)
PAUSE_SECONDS = 5  # wait between months, to be gentle with the server

REPO_ROOT = Path(__file__).resolve().parents[3]
BASELINE_PNG = "monthly-baseline.png"  # each pixel's median over all months (History colors)
ANOMALY_PERCENTILE = 98  # top of the History color scale (see add_regional_index)
# Only count what rises clearly above a pixel's normal month-to-month wobble:
# more than NOISE_SIGMAS times its robust spread (1.4826 x median absolute
# deviation, which equals one standard deviation for normal noise). Without
# this, keeping only the part above the median turns pure noise into a
# positive floor (docs/validation/usf-2025-comparison.md; DECISIONS.md,
# 2026-11-30).
NOISE_SIGMAS = 2.0
MAD_TO_SIGMA = 1.4826


def month_query(year, month, stride=MONTHLY_STRIDE):
    """ERDDAP query for every 7th daily 7-day composite in a month."""
    last_day = calendar.monthrange(year, month)[1]
    start = datetime(year, month, 1, 12, tzinfo=timezone.utc).strftime(TIME_FORMAT)
    end = datetime(year, month, last_day, 12, tzinfo=timezone.utc).strftime(TIME_FORMAT)
    s = sources
    return (
        f"{s.VARIABLE}[({start}):7:({end})]"
        f"[({s.LAT_MIN}):{stride}:({s.LAT_MAX})]"
        f"[({s.LON_MIN}):{stride}:({s.LON_MAX})]"
    )


class MissingMonth(ValueError):
    """The record has no frames in this month."""


def read_month(netcdf_bytes, year, month):
    """Read a multi-frame download and return (frame, n_frames).

    The frame's `afai` is the per-pixel mean over frames with data (NaN if none).
    """
    try:
        ds = netCDF4.Dataset("month.nc", memory=netcdf_bytes)
    except OSError as err:
        raise ValueError(f"Couldn't read the downloaded NetCDF file ({err})") from err
    with ds:
        var = ds[sources.VARIABLE]
        if var.dimensions != ("time", "latitude", "longitude"):
            raise ValueError(f"Unexpected axis order {var.dimensions}")
        lat = np.asarray(ds["latitude"][:], dtype=np.float64)
        lon = np.asarray(ds["longitude"][:], dtype=np.float64)
        stack = np.ma.filled(var[:].astype(np.float64), np.nan)
        times = [datetime.fromtimestamp(float(t), tz=timezone.utc) for t in ds["time"][:]]
    # Where the record has a gap, ERDDAP snaps to the nearest frame, which can
    # be in another month. Keep only this month's frames.
    keep = [i for i, t in enumerate(times) if (t.year, t.month) == (year, month)]
    if not keep:
        raise MissingMonth(f"No frames in {year}-{month:02d} (nearest: {times[0]:%Y-%m-%d})")
    times = [times[i] for i in keep]
    mean = composite(stack[keep])
    frame = grid.Frame(lat=lat, lon=lon, afai=mean, time=times[0])
    grid.check_frame(frame)
    return frame, len(times)


def composite(stack):
    """Per-pixel mean over the first axis, ignoring NaN. All-NaN pixels stay NaN."""
    count = np.isfinite(stack).sum(axis=0)
    total = np.nansum(stack, axis=0)
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(count > 0, total / np.maximum(count, 1), np.nan)


def months_between(first, last):
    """(year, month) pairs from first to last, inclusive."""
    y, m = first
    while (y, m) <= last:
        yield y, m
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)


SETTLE_DAYS = 4  # wait until this day of the next month before building a month


def last_complete_month(today=None):
    """The newest month safe to build: last month, from the 4th onward.

    NOAA's newest frames can lag by a day or more, so on the 1st to 3rd the
    previous month may still be missing frames (and a month with none would
    be marked missing for good). Until the 4th, it's the month before.
    """
    today = today or date.today()
    y, m = today.year, today.month
    back = 1 if today.day >= SETTLE_DAYS else 2
    for _ in range(back):
        y, m = (y - 1, 12) if m == 1 else (y, m - 1)
    return y, m


def build_month(server, year, month, out_dir, cache_dir=None, get=http_get):
    """Download, composite and save one month. Returns its index record."""
    key = f"{year}-{month:02d}"
    data = None
    cache_file = Path(cache_dir) / f"month_{key}_s{MONTHLY_STRIDE}.nc" if cache_dir else None
    if cache_file and cache_file.exists():
        data = cache_file.read_bytes()
    if data is None:
        data = get(griddap_url(server, "nc", month_query(year, month)))
        if cache_file:
            cache_file.parent.mkdir(parents=True, exist_ok=True)
            tmp = cache_file.with_name(cache_file.name + ".tmp")
            tmp.write_bytes(data)
            tmp.replace(cache_file)
    try:
        frame, n_frames = read_month(data, year, month)
    except MissingMonth as err:
        print(f"  {err}; marked as missing")
        return {"month": key, "missing": True}

    if n_frames < 4:
        print(f"  warning: only {n_frames} frame(s) in {key}; the month is partly covered")
    image, bounds = grid.to_mercator_rows(frame)
    codes = encode.encode(image)
    png = Path(out_dir) / "monthly" / f"{key}.png"
    png.parent.mkdir(parents=True, exist_ok=True)
    tmp = png.with_name(png.name + ".tmp")
    encode.save_png(codes, tmp)
    tmp.replace(png)

    return {
        "month": key,
        "frames": n_frames,
        "data_fraction": round(float(np.isfinite(frame.afai).mean()), 4),
        "width": int(codes.shape[1]),
        "height": int(codes.shape[0]),
        "bounds": {k: round(v, 6) for k, v in vars(bounds).items()},
    }


def load_json(path):
    path = Path(path)
    return json.loads(path.read_text()) if path.exists() else None


def load_index(data_dir):
    path = Path(data_dir) / "monthly.json"
    if not path.exists():
        return {}
    return {m["month"]: m for m in json.loads(path.read_text())["months"]}


def png_grid(bounds, width, height):
    """Cell-centre latitudes (south to north) and longitudes of a monthly PNG,
    and each cell's relative area. Rows are evenly spaced in Web Mercator."""
    y_s, y_n = grid.mercator_y(bounds["south"]), grid.mercator_y(bounds["north"])
    lat = grid.latitude_from_mercator_y(y_n - (np.arange(height) + 0.5) * (y_n - y_s) / height)[::-1]
    lon = bounds["west"] + (np.arange(width) + 0.5) * (bounds["east"] - bounds["west"]) / width
    # An equal Mercator step covers cos(lat) times as much ground north-south,
    # and a degree of longitude cos(lat) as much east-west.
    area = (np.cos(np.radians(lat)) ** 2)[:, np.newaxis] * np.ones((1, width))
    return lat, lon, area


def median_and_background(stack):
    """(median, background) per pixel. The median is each pixel's usual level
    (History colors). The background adds NOISE_SIGMAS robust standard
    deviations of its normal wobble (regional index only). Both are clipped to
    the PNG's AFAI range; NaN where a pixel never has data (land)."""
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)  # all-NaN pixels (land) stay NaN
        median = np.nanmedian(stack, axis=0)
        spread = MAD_TO_SIGMA * np.nanmedian(np.abs(stack - median), axis=0)
    clip = lambda a: np.clip(a, sources.AFAI_MIN, sources.AFAI_MAX)  # noqa: E731
    return clip(median), clip(median + NOISE_SIGMAS * spread)


def background(stack):
    """The regional index's background: median plus NOISE_SIGMAS x wobble."""
    return median_and_background(stack)[1]


def add_regional_index(data_dir, present):
    """Fill in each month's `regions` and `combined` from the saved PNGs (see regions.py).

    The index counts what rises above each pixel's background (median over
    all months plus twice its normal wobble); the History map compares with
    the plain median. Adding a
    month changes every month's index a little. That's why it's recomputed
    from the PNGs each time rather than stored as each month is built.
    """
    first = present[0]
    lat, lon, area = png_grid(first["bounds"], first["width"], first["height"])
    stack = np.stack([
        encode.decode(encode.load_png(Path(data_dir) / "monthly" / f"{m['month']}.png"))[::-1]
        for m in present
    ]).astype(np.float32)
    baseline, filtered = median_and_background(stack)
    # Leave out the strip within 10 km of land, as the map does (coast.py).
    # The outline must be there: an index without the mask would contradict
    # what the page says, so a missing file stops the run (the last good data stays).
    land_path = Path(data_dir) / "land.geojson"
    if not land_path.exists():
        raise FileNotFoundError(f"{land_path} is needed for the coastal mask")
    near_coast = coast.mask_for(land_path, first["bounds"], first["width"], first["height"])[::-1]  # south to north, like the stack
    for m, afai in zip(present, stack):
        offshore = np.where(near_coast, np.nan, afai)
        m["regions"] = regions.regional_index(offshore, lat, lon, filtered, area)
        m["combined"] = regions.combined_index(offshore, lat, lon, filtered, area)

    # Save the plain median as a PNG (north at the top, same encoding as the
    # months), so the History map can show each month relative to it. The map
    # isn't filtered: on a picture the eye ignores scattered noise, and the
    # filter also hid real but faint sargassum (owner's choice, 2026-11-30).
    codes = encode.encode(baseline[::-1].astype(np.float64))
    tmp = Path(data_dir) / (BASELINE_PNG + ".tmp")
    encode.save_png(codes, tmp)
    tmp.replace(Path(data_dir) / BASELINE_PNG)

    # The top of the History color scale: a high percentile of how far
    # pixels rise above their baseline, over every month. Taken from the
    # data itself so the scale fits it; it isn't a sargassum threshold.
    excess = stack - baseline
    excess = excess[np.isfinite(excess) & (excess > 0)]
    top = float(np.percentile(excess, ANOMALY_PERCENTILE)) if excess.size else encode.STEP
    return round(max(top, encode.STEP), 6)


def write_index(data_dir, records, with_regions=True):
    """Write monthly.json (for the map) and series.csv (for the sparklines)."""
    data_dir = Path(data_dir)
    months = [records[k] for k in sorted(records)]
    present = [m for m in months if not m.get("missing")]
    if not months:
        return
    first = present[0] if present else {"width": None, "height": None, "bounds": None}
    index = {
        "index": "relative sargassum index derived from AFAI (not tons, not a forecast)",
        "composite": "mean of the 7-day composites sampled every 7th day of each month",
        "regional_index": "area-weighted mean of AFAI above each pixel's background (its median over all months plus 2x its normal month-to-month wobble), x 10000; pixels within 10 km of land are left out; regions are approximate boxes",
        "combined_index": f"the regional index over {' and '.join(regions.COMBINED)} as one area, so each counts by its sea area (the Monthly Regional Index grid)",
        "stride": MONTHLY_STRIDE,
        "width": first["width"],
        "height": first["height"],
        "bounds": first["bounds"],
        "encoding": {
            "nodata": encode.NODATA,
            "first_code": encode.FIRST_CODE,
            "last_code": encode.LAST_CODE,
            "afai_min": sources.AFAI_MIN,
            "afai_max": sources.AFAI_MAX,
        },
        "regions": [{"id": r.id, "name": r.name} for r in regions.REGIONS],
        "months": months,
    }
    for m in present:
        if (m["width"], m["height"], m["bounds"]) != (first["width"], first["height"], first["bounds"]):
            raise ValueError(f"Month {m['month']} has a different size or bounds")
    if present and with_regions:
        index["baseline"] = {
            "image": BASELINE_PNG,
            "what": "each pixel's median AFAI over all months; History shows each month above it (the regional index also subtracts 2x each pixel's normal wobble)",
            "anomaly_max": add_regional_index(data_dir, present),
            "anomaly_percentile": ANOMALY_PERCENTILE,
        }
    elif present:
        old = load_json(data_dir / "monthly.json")
        if old and "baseline" in old:
            index["baseline"] = old["baseline"]  # keep the last one until the final recompute
    tmp = data_dir / "monthly.json.tmp"
    tmp.write_text(json.dumps(index, indent=1) + "\n")
    tmp.replace(data_dir / "monthly.json")

    tmp = data_dir / "series.csv.tmp"
    with tmp.open("w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["date", "region", "index", "data_fraction"])
        for m in present:
            for region_id, s in m.get("regions", {}).items():
                writer.writerow([m["month"], region_id, s["index"], s["data_fraction"]])
    tmp.replace(data_dir / "series.csv")


def run(data_dir, first=FIRST_MONTH, last=None, cache_dir=None, get=http_get,
        pause=PAUSE_SECONDS, sleep=time.sleep, limit=None):
    """Build every missing month from `first` to `last`. Returns how many were built."""
    last = last or last_complete_month()
    records = load_index(data_dir)
    server = sources.SERVERS[0]  # the mirror has no history, so the main server only
    built = 0
    for year, month in months_between(first, last):
        key = f"{year}-{month:02d}"
        done = key in records and (
            records[key].get("missing") or (Path(data_dir) / "monthly" / f"{key}.png").exists())
        if done:
            continue
        if limit is not None and built >= limit:
            break
        if built:
            sleep(pause)
        print(f"Month {key}")
        records[key] = build_month(server, year, month, data_dir, cache_dir=cache_dir, get=get)
        built += 1
        # After every month, so a stop loses nothing. The regional index is
        # slow to recompute, so it's done once at the end (or --rebuild-index).
        write_index(data_dir, records, with_regions=False)
    if built or needs_regions(data_dir, records):
        # Recompute the baseline and regional index when something was added,
        # or when an earlier run stopped before doing it (so it repairs
        # itself). Otherwise the daily job's run is a no-op.
        write_index(data_dir, records)
    return built


def needs_regions(data_dir, records):
    """True if a month lacks its regional index or the baseline is missing."""
    present = [m for m in records.values() if not m.get("missing")]
    if not present:
        return False
    if any("regions" not in m or "combined" not in m for m in present):
        return True
    index = load_json(Path(data_dir) / "monthly.json") or {}
    return "baseline" not in index or not (Path(data_dir) / BASELINE_PNG).exists()


def main(argv=None):
    parser = argparse.ArgumentParser(prog="sargasso-monthly", description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=REPO_ROOT / "public" / "data")
    parser.add_argument("--cache-dir", type=Path, default=None)
    parser.add_argument("--limit", type=int, default=None, help="build at most this many months")
    parser.add_argument("--rebuild-index", action="store_true",
                        help="only rewrite monthly.json and series.csv")
    args = parser.parse_args(sys.argv[1:] if argv is None else argv)
    try:
        if args.rebuild_index:
            write_index(args.data_dir, load_index(args.data_dir))
            return 0
        n = run(args.data_dir, cache_dir=args.cache_dir, limit=args.limit)
    except (FetchError, ValueError) as err:
        print(f"ERROR: {err}", file=sys.stderr)
        print("Months already written are kept; run again to continue.", file=sys.stderr)
        return 1
    print(f"Built {n} month(s).")
    return 0
