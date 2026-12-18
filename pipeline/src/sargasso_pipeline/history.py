"""History for the percent cover and beaching risk layers on 30 days and Monthly.

The owner asked for both layers on every view (chat, 2026-12-18). Both
sources keep their old files online:
- USF publishes a 7-day density image for every end day, back to May 2025
  (density.py decodes the newest one). We decode the one that ends on each
  day of the 30 days view, the same way, onto the same grid.
- NOAA keeps its daily beaching risk reports (coastal.py reads the newest)
  back to mid-2025. We keep the report of each day of the 30 days view.

For Monthly, like the AFAI monthly maps (monthly.py), we sample the 7th,
14th, 21st and 28th of each month:
- percent cover: the mean of the four 7-day images, cell by cell;
- beaching risk: the rating each stretch of coast had on most of those days.

Outputs, all under public/data/:
- cover-days/<date>.png and cover-months/<YYYY-MM>.png (same layout and
  encoding as density.png, but no 1 km tiles);
- beaching-days/<date>.geojson and beaching-months/<YYYY-MM>.geojson
  (medium and high only, like the map draws);
- history.json, the index the site reads.

Polite to the servers: one request at a time, a pause between, and a cap on
how many new days and months one run adds (the daily job), unless run with
--all (sargasso-history, for the first fill).
"""

import argparse
import io
import json
import os
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import numpy as np
from PIL import Image

from . import coastal, density, encode, grid
from .fetch import FetchError, http_get

INDEX = "history.json"
COVER_DAYS, COVER_MONTHS = "cover-days", "cover-months"
BEACH_DAYS, BEACH_MONTHS = "beaching-days", "beaching-months"

COVER_FIRST_MONTH = "2025-05"  # USF's archive starts on 1 May 2025
BEACH_FIRST_MONTH = "2025-07"  # NOAA's archive starts in late June 2025
SAMPLE_DAYS = (7, 14, 21, 28)  # as monthly.py
MIN_SAMPLES = 2  # a monthly cell needs at least this many readable images
BEACH_SHOWN = (2, 3)  # medium and high, as the map draws (lib/layers.ts)
CELL_DEGREES = 0.01  # about 1 km: "the same stretch of coast" for Monthly

# What the daily job adds per run at most (the first fill uses --all).
DAYS_PER_RUN = 5
MONTHS_PER_RUN = 1


def month_key(day):
    return f"{day.year:04d}-{day.month:02d}"


def months_between(first, last):
    """'YYYY-MM' keys from first to last, inclusive."""
    y, m = map(int, first.split("-"))
    out = []
    while f"{y:04d}-{m:02d}" <= last:
        out.append(f"{y:04d}-{m:02d}")
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return out


def sample_days(month):
    y, m = map(int, month.split("-"))
    return [date(y, m, d) for d in SAMPLE_DAYS]


def finished_months(first, today):
    """Months from `first` whose last sample day is safely in the past
    (before the current month), oldest first."""
    last = month_key(today.replace(day=1) - timedelta(days=1))
    return months_between(first, last) if first <= last else []


# --- USF percent cover -----------------------------------------------------

def usf_image_path(roi, end):
    """USF's path for the 7-day density image of a region ending on `end`."""
    start = end - timedelta(days=6)
    doy0, doy1 = start.timetuple().tm_yday, end.timetuple().tm_yday
    return (
        f"/subscription/multi_sensor_fusion/{roi}/{end.year}/comp/{doy1:03d}/"
        f"c{start.year}{doy0:03d}{end.year}{doy1:03d}.1KM.{roi}.7DAY.L3D.FAD.png"
    )


class Usf:
    """Downloads from USF, a pause between requests, the color bar read once
    and each region's grid checked once per run."""

    def __init__(self, get=http_get, sleep=time.sleep, cache_dir=None):
        self.get, self.sleep, self.cache_dir = get, sleep, cache_dir
        self.first = True
        self.bar = None
        self.checked = set()

    def fetch(self, path, max_bytes=density.MAX_PAGE_BYTES):
        if not self.first:
            self.sleep(density.REQUEST_GAP)
        self.first = False
        url = density.BASE_URL + path
        return self.get(url, max_bytes=max_bytes) if self.get is http_get else self.get(url)

    def colors(self):
        if self.bar is None:
            self.bar = density.read_color_bar(self.fetch(density.COLORBAR))
        return self.bar

    def composite(self, end):
        """Our ~5 km grid of percent cover for the 7-day images ending on
        `end`, and the regions found. A region USF doesn't have is skipped."""
        colors, values = self.colors()
        mosaic, counts = density.empty_grid()
        found = []
        for roi in density.REGIONS:
            path = usf_image_path(roi, end)
            try:
                png = density.cached(self.cache_dir, path, lambda path=path: self.fetch(path, density.MAX_PNG_BYTES))
            except FetchError as err:
                if "HTTP 404" in str(err):
                    continue
                raise
            if roi not in self.checked:
                with Image.open(io.BytesIO(png)) as image:
                    width, height = image.size
                name = path.rsplit("/", 1)[1]
                reply = self.fetch(f"/cgi-bin/geo_reference?name=/{name}").decode("ascii", "replace")
                density.check_geo_reference(reply, roi, width, height)
                self.checked.add(roi)
            cells, valid = density.to_cells(density.decode_image(png, colors, values))
            density.place(mosaic, counts, roi, cells, valid)
            found.append(roi)
        return mosaic, found


def monthly_mean(mosaics):
    """Cell-by-cell mean of a month's grids; NaN where fewer than
    MIN_SAMPLES are readable."""
    stack = np.stack(mosaics)
    n = np.isfinite(stack).sum(0)
    total = np.nansum(stack, axis=0)
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(n >= MIN_SAMPLES, total / np.maximum(n, 1), np.nan)


def save_cover(mosaic, day, path):
    """Save a grid like density.png (same size and bounds)."""
    image, _ = grid.to_mercator_rows(density.to_frame(mosaic, day))
    codes = density.encode_cover(image)
    path.parent.mkdir(parents=True, exist_ok=True)
    write_atomically(path, lambda tmp: encode.save_png(codes, tmp))


# --- NOAA beaching risk ----------------------------------------------------

def noaa_report(day, get=http_get):
    """NOAA's lines for one day, or None if there's no report that day."""
    try:
        return coastal.read_kmz(get(coastal.kmz_url(day)))
    except FetchError as err:
        if "HTTP 404" in str(err):
            return None
        raise


def shown_geojson(lines, label):
    """GeoJSON of the medium and high stretches only."""
    geo = coastal.to_geojson([(r, p) for r, p in lines if r in BEACH_SHOWN], date.min)
    geo["date"] = label  # a day (YYYY-MM-DD) or a month (YYYY-MM)
    return geo


USUAL_DAYS = 3  # a monthly rating needs at least this many of the 4 reports


def cell(point):
    x, y = point
    return round(x / CELL_DEGREES), round(y / CELL_DEGREES)


def densify(pts, step=0.01):
    """The line with extra points so no two are more than `step` degrees apart."""
    pts = np.asarray(pts, dtype=float)
    out = [pts[0]]
    for a, b in zip(pts[:-1], pts[1:]):
        n = max(1, int(np.ceil(np.abs(b - a).max() / step)))
        out.extend(a + (b - a) * (np.arange(1, n + 1)[:, None] / n))
    return np.array(out)


def usual_risk(reports):
    """The rating each ~1 km of coast had on most of the reports (at least
    USUAL_DAYS of 4; all of them if there are fewer), as [(risk, points), ...]
    for medium and high only (owner, 2026-12-18: "highest of the 4" lit up
    almost every coast).

    NOAA's stretches change shape from day to day, so we can't match them
    one to one. Instead we count, per 1 km cell, on how many days it was
    rated medium or above and high or above, give each cell the highest
    level it reached on enough days, then walk the days' lines and keep the
    runs of points whose cells have a level and aren't drawn yet."""
    need = min(USUAL_DAYS, len(reports))
    # NOAA's points can be several km apart: add points about every cell
    # along each line, so every ~1 km of coast is counted, not just corners.
    reports = [[(risk, densify(pts)) for risk, pts in lines] for lines in reports]
    counts = {r: {} for r in BEACH_SHOWN}
    for lines in reports:
        for r in BEACH_SHOWN:
            for c in {cell(p) for risk, pts in lines if risk >= r for p in pts}:
                counts[r][c] = counts[r].get(c, 0) + 1
    level = {}
    for r in sorted(BEACH_SHOWN):  # medium first, so high overwrites it
        level.update({c: r for c, n in counts[r].items() if n >= need})

    drawn, out = set(), []
    for lines in reports:
        for _, pts in lines:
            run, run_level, mine = [], None, set()  # mine: cells of this line
            for p in pts:
                c = cell(p)
                lv = level.get(c) if c not in drawn or c in mine else None
                if lv != run_level:
                    if run_level is not None and lv is not None:
                        run.append(p)  # meet the next run, no gap
                    if run_level is not None and len(run) >= 2:
                        out.append((run_level, np.array(run)))
                    run, run_level = [], lv
                if lv is not None:
                    run.append(p)
                    if c not in mine:
                        mine.add(c)
            drawn |= mine
            if run_level is not None and len(run) >= 2:
                out.append((run_level, np.array(run)))
    return out


def save_geojson(geo, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(geo, separators=(",", ":")) + "\n"
    write_atomically(path, lambda tmp: tmp.write_text(text))


# --- The run ---------------------------------------------------------------

def read_index(data_dir):
    path = Path(data_dir) / INDEX
    if path.exists():
        return json.loads(path.read_text())
    return {}


def thirty_days(data_dir):
    """The dates of the 30 days view (latest.json's daily frames)."""
    latest = json.loads((Path(data_dir) / "latest.json").read_text())
    return list(latest["daily_frames"])


def run(data_dir, today=None, days_per_run=DAYS_PER_RUN, months_per_run=MONTHS_PER_RUN,
        get=http_get, sleep=time.sleep, cache_dir=None):
    """Add what's missing (newest days first, then oldest months first), drop
    days that left the 30 days view, and rewrite history.json. Returns how
    many files were added."""
    data_dir = Path(data_dir)
    today = today or datetime.now(timezone.utc).date()
    index = read_index(data_dir)
    days = thirty_days(data_dir)
    usf = Usf(get=get, sleep=sleep, cache_dir=cache_dir)
    noaa_first = True

    def noaa(day):
        nonlocal noaa_first
        if not noaa_first:
            sleep(1)
        noaa_first = False
        return noaa_report(day, get=get)

    added = 0
    cover_days = {d["date"]: d for d in index.get("cover_days", []) if d["date"] in days}
    beach_days = {d["date"]: d for d in index.get("beaching_days", []) if d["date"] in days}
    cover_months = {m["month"]: m for m in index.get("cover_months", [])}
    beach_months = {m["month"]: m for m in index.get("beaching_months", [])}
    # When a day or month was last tried and had nothing (USF or NOAA had no
    # file). Those go to the back of the queue, so one that never appears
    # can't use up every run's slots.
    tried = dict(index.get("tried", {}))

    try:
        added = _add_missing(data_dir, today, days, days_per_run, months_per_run, usf, noaa,
                             cover_days, beach_days, cover_months, beach_months, tried)
    finally:
        # Always save what was added, even if a later download failed.
        _prune_and_write(data_dir, cover_days, beach_days, cover_months, beach_months, tried, days)
    return added


def _add_missing(data_dir, today, days, days_per_run, months_per_run, usf, noaa,
                 cover_days, beach_days, cover_months, beach_months, tried):
    added = 0

    def queue(kind, items):
        """Never-tried items first (in the given order), then the ones tried longest ago."""
        return sorted(items, key=lambda k: tried.get(f"{kind}:{k}", ""))

    def skipped(kind, key):
        tried[f"{kind}:{key}"] = today.isoformat()

    def done(kind, key):
        tried.pop(f"{kind}:{key}", None)

    # Days, newest first, so the view fills from today backwards.
    todo = queue("cover-day", [d for d in reversed(days) if d not in cover_days or not (data_dir / COVER_DAYS / f"{d}.png").exists()])
    for day in todo[:days_per_run]:
        mosaic, found = usf.composite(date.fromisoformat(day))
        if not found or not np.isfinite(mosaic).any():
            print(f"  percent cover {day}: USF has no image yet")
            skipped("cover-day", day)
            continue
        save_cover(mosaic, date.fromisoformat(day), data_dir / COVER_DAYS / f"{day}.png")
        cover_days[day] = {"date": day, "regions": found}
        done("cover-day", day)
        added += 1
        print(f"  percent cover {day}: {len(found)} regions")

    todo = queue("beaching-day", [d for d in reversed(days) if d not in beach_days or not (data_dir / BEACH_DAYS / f"{d}.geojson").exists()])
    for day in todo[:days_per_run]:
        lines = noaa(date.fromisoformat(day))
        if lines is None:
            print(f"  beaching risk {day}: no NOAA report")
            skipped("beaching-day", day)
            continue
        save_geojson(shown_geojson(lines, day), data_dir / BEACH_DAYS / f"{day}.geojson")
        beach_days[day] = {"date": day}
        done("beaching-day", day)
        added += 1
        print(f"  beaching risk {day}: {len(lines)} stretches")

    # Months, oldest first.
    todo = queue("cover-month", [m for m in finished_months(COVER_FIRST_MONTH, today)
                                 if m not in cover_months or not (data_dir / COVER_MONTHS / f"{m}.png").exists()])
    for month in todo[:months_per_run]:
        mosaics, used, regions = [], [], set()
        for day in sample_days(month):
            mosaic, found = usf.composite(day)
            if found:
                mosaics.append(mosaic)
                used.append(day.isoformat())
                regions.update(found)
        if len(mosaics) < MIN_SAMPLES:
            print(f"  percent cover {month}: only {len(mosaics)} USF images; skipped")
            skipped("cover-month", month)
            continue
        save_cover(monthly_mean(mosaics), sample_days(month)[-1], data_dir / COVER_MONTHS / f"{month}.png")
        cover_months[month] = {"month": month, "days": used, "regions": sorted(regions)}
        done("cover-month", month)
        added += 1
        print(f"  percent cover {month}: mean of {len(mosaics)} images")

    todo = queue("beaching-month", [m for m in finished_months(BEACH_FIRST_MONTH, today)
                                    if m not in beach_months or not (data_dir / BEACH_MONTHS / f"{m}.geojson").exists()])
    for month in todo[:months_per_run]:
        reports, used = [], []
        for day in sample_days(month):
            lines = noaa(day)
            if lines is not None:
                reports.append(lines)
                used.append(day.isoformat())
        if not reports:
            print(f"  beaching risk {month}: no NOAA reports; skipped")
            skipped("beaching-month", month)
            continue
        save_geojson(shown_geojson(usual_risk(reports), month), data_dir / BEACH_MONTHS / f"{month}.geojson")
        beach_months[month] = {"month": month, "days": used}
        done("beaching-month", month)
        added += 1
        print(f"  beaching risk {month}: usual rating of {len(reports)} reports")

    return added


def _prune_and_write(data_dir, cover_days, beach_days, cover_months, beach_months, tried, days):
    # Days that left the 30 days view.
    for folder, keep, ext in ((COVER_DAYS, cover_days, "png"), (BEACH_DAYS, beach_days, "geojson")):
        for f in (data_dir / folder).glob(f"*.{ext}") if (data_dir / folder).exists() else []:
            if f.stem not in keep:
                f.unlink()

    out = {
        "what": "percent cover (USF) and beaching risk (NOAA) for the 30 days and Monthly views",
        "cover": {
            "source": "USF Optical Oceanography Lab, Sargassum Watch System: 7-day FAD (floating algae density)",
            "values": "estimated percent cover of sargassum, averaged over about 5 km cells (USF model)",
            "day": "the 7-day image that ends on that day",
            "month": "mean of the 7-day images ending on the 7th, 14th, 21st and 28th",
            "encoding": {"nodata": encode.NODATA, "first_code": encode.FIRST_CODE, "last_code": encode.LAST_CODE,
                         "cover_min": 0.0, "cover_max": density.ENCODE_MAX},
            "rows": "evenly spaced in Web Mercator, north at the top",
        },
        "beaching": {
            "source": "NOAA Sargassum Inundation Risk (SIR), NOAA/AOML, NOAA CoastWatch and USF",
            "day": "NOAA's report of that day, medium and high only",
            "month": "the rating each stretch of coast had on at least 3 of the reports of the 7th, 14th, 21st and 28th",
        },
        "cover_days": [cover_days[d] for d in sorted(cover_days)],
        "cover_months": [cover_months[m] for m in sorted(cover_months)],
        "beaching_days": [beach_days[d] for d in sorted(beach_days)],
        "beaching_months": [beach_months[m] for m in sorted(beach_months)],
        # Days and months tried with nothing found, and when (YYYY-MM-DD).
        "tried": {k: tried[k] for k in sorted(tried) if not k.split(":")[0].endswith("day") or k.split(":", 1)[1] in days},
    }
    text = json.dumps(out, indent=1) + "\n"
    write_atomically(data_dir / INDEX, lambda tmp: tmp.write_text(text))


def write_atomically(path, write):
    tmp = path.with_name(path.name + ".tmp")
    write(tmp)
    os.replace(tmp, path)


def main(argv=None):
    """sargasso-history: the first fill (--all), or one capped run."""
    from . import REPO_ROOT

    parser = argparse.ArgumentParser(prog="sargasso-history", description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=REPO_ROOT / "public" / "data")
    parser.add_argument("--cache-dir", type=Path, default=None)
    parser.add_argument("--all", action="store_true", help="add every missing day and month (the first fill)")
    args = parser.parse_args(sys.argv[1:] if argv is None else argv)
    big = 10_000
    try:
        added = run(args.data_dir, cache_dir=args.cache_dir,
                    days_per_run=big if args.all else DAYS_PER_RUN,
                    months_per_run=big if args.all else MONTHS_PER_RUN)
    except (FetchError, ValueError, OSError) as err:
        print(f"ERROR: {err}", file=sys.stderr)
        return 1
    print(f"History: added {added} file(s)")
    return 0
