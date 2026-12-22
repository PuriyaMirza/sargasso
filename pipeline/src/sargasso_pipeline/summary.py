"""Data for the site's plain-language summary (docs/DECISIONS.md, 2026-12-03).

How do the past four weeks compare with the same time of year since 2017, for
each region and for the sea just off each city? Answers are relative words
(quieter than usual, about usual, busier than usual), never amounts: the index
is a quicklook signal (Hu et al. 2025), not tons, percent cover or a forecast.

Method, chosen so the comparison is like for like:
- The "past four weeks" value is the mean of the 7-day composites on the
  newest day and 7, 14 and 21 days before it, downloaded in one request on
  the monthly grid (every 4th cell). That's exactly how each month in History
  is built (monthly.py), so the two can be compared like for like.
- It's scored with the regional index (regions.py):
  how far pixels rise above their background (median over all months plus
  twice their normal wobble), leaving out the 10 km coastal strip (coast.py).
- It's compared with the same calendar month in every past year, as a
  percentile. Too little data (clouds) says so instead of guessing.
- Only sea the source covers now counts (covered_now()): it has never covered
  most of the Atlantic off the US, and dropped the western Gulf in August 2024.
  Counting that as cloud made both read "too cloudy" for good
  (docs/DECISIONS.md, 2026-12-22).
- Trend (regions only): the newest two weeks against the two before. Single
  weekly composites near one city swing too much to read a trend from.
- Focus places (`focus: true` in lib/cities.ts) also get a breakdown: the
  index in their ring for each of the daily frames on the site (each a 7-day
  composite, so neighbouring days overlap), a smoothed 30-day trend, and the
  index for every month since 2017 (docs/DECISIONS.md, 2026-12-03).

One small download per run (about 2.5 MB, main server, with retries and the
project's User-Agent, like the monthly job); everything else is already in
public/data.
"""

import json
import math
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import netCDF4
import numpy as np

from . import coast, encode, grid, monthly, regions, sources
from .fetch import TIME_FORMAT, griddap_url, http_get

WEEKS = 4
RING_KM = 50  # the sea within this distance of a city (beyond the 10 km strip)
MIN_RING_CELLS = 20  # cities with less covered sea than this nearby are left out
COVERAGE_MONTHS = 12  # a pixel with no data in this many newest months is outside coverage
MIN_DATA = 0.5  # below this share of covered pixels with data, say "too cloudy"
QUIET = 0.02  # index below this always counts as quiet
# How much, next to the place's big-month level (busy_level): under QUIET_SHARE of it is
# "quiet", over BUSY_SHARE is "busy", in between is "some".
QUIET_SHARE = 0.15
BUSY_SHARE = 0.5
# The Gulf's index runs high from October to December when USF reports almost
# none (docs/validation/usf-2025-comparison.md), so in those months Gulf
# answers say "unreliable" instead of guessing.
GULF_UNRELIABLE_MONTHS = {10, 11, 12}
BUSY_PERCENTILE = 90  # a place's "big month" level: this percentile of all its months
# All thresholds here are this project's heuristics, not USF or NOAA values
# (docs/DECISIONS.md, 2026-12-03).
# Focus trend: the mean of the newest RECENT_DAYS daily values against the
# RECENT_DAYS before, each needing MIN_RECENT_DAYS with enough data. Averaging
# two weeks of overlapping daily composites smooths the swings that make a
# single week near one city unreadable. Same ratio as trend().
RECENT_DAYS = 14
MIN_RECENT_DAYS = 10
TREND_RATIO = 1.5
CITIES_TS = Path(__file__).resolve().parents[3] / "lib" / "cities.ts"


def window_query(newest, stride=monthly.MONTHLY_STRIDE):
    """ERDDAP query for the composites on the newest day and 7, 14 and 21 days before."""
    end = datetime.fromisoformat(newest).replace(hour=12, tzinfo=timezone.utc)
    start = end - timedelta(days=7 * (WEEKS - 1))
    s = sources
    return (
        f"{s.VARIABLE}[({start.strftime(TIME_FORMAT)}):7:({end.strftime(TIME_FORMAT)})]"
        f"[({s.LAT_MIN}):{stride}:({s.LAT_MAX})]"
        f"[({s.LON_MIN}):{stride}:({s.LON_MAX})]"
    )


def read_weeks(netcdf_bytes):
    """[(date, Frame)] for each weekly composite in a download, oldest first."""
    try:
        ds = netCDF4.Dataset("weeks.nc", memory=netcdf_bytes)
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
    out = []
    for t, afai in sorted(zip(times, stack), key=lambda x: x[0]):
        frame = grid.Frame(lat=lat, lon=lon, afai=afai, time=t)
        grid.check_frame(frame)
        out.append((t.date().isoformat(), frame))
    return out


def on_monthly_grid(frame):
    """A frame as the monthly PNGs store it: Mercator rows, 8-bit codes, south to north."""
    image, _ = grid.to_mercator_rows(frame)
    return encode.decode(encode.encode(image))[::-1]


def compare_month(dates):
    """The calendar month (1-12) of the window's middle day."""
    first, last = date.fromisoformat(dates[0]), date.fromisoformat(dates[-1])
    return (first + (last - first) / 2).month


def busy_level(history_by_month):
    """The place's level in a big month: the BUSY_PERCENTILE of all its
    monthly values since 2017 (a median of the busiest calendar month is
    near zero for many places, which made small blips read as "busy")."""
    values = [v for vs in history_by_month.values() for v in vs]
    return float(np.percentile(values, BUSY_PERCENTILE)) if values else 0.0


def amount(value, busy, data_fraction):
    """quiet, some or busy, next to the place's usual busiest month; cloudy if
    there's too little data. Relative words only: the index isn't an amount."""
    if data_fraction < MIN_DATA or value is None:
        return "cloudy"
    if value < max(QUIET, QUIET_SHARE * busy):
        return "quiet"
    return "busy" if value > BUSY_SHARE * busy else "some"


def level(value, history, data_fraction):
    """How `value` ranks among past values for the same time of year:
    below, usual, above or well_above (None if too cloudy or too little history).
    A month that's usually near zero makes small blips rank high, so the site
    leads with amount() and only mentions this when it isn't quiet."""
    if data_fraction < MIN_DATA or value is None:
        return None
    past = np.array([h for h in history if h is not None and math.isfinite(h)])
    if past.size < 3:
        return None
    p = ((past < value).sum() + 0.5 * (past == value).sum()) / past.size
    if p < 0.25:
        return "below"
    if p < 0.75:
        return "usual"
    if p < 0.9:
        return "above"
    return "well_above"


def trend(weekly):
    """rising, falling or steady: the mean of the newest two weekly values
    against the two before; None unless all four have enough data."""
    if len(weekly) != WEEKS or any(v is None for v in weekly):
        return None
    previous, current = (weekly[0] + weekly[1]) / 2, (weekly[2] + weekly[3]) / 2
    return compare(previous, current)


def compare(previous, current, floor=QUIET):
    """rising, falling or steady from two values of the index; steady while
    both are below `floor` (changes among tiny values mean nothing)."""
    if current < floor and previous < floor:
        return "steady"
    ratio = (current + QUIET) / (previous + QUIET)
    return "rising" if ratio > TREND_RATIO else "falling" if ratio < 1 / TREND_RATIO else "steady"


def recent_trend(daily, floor=QUIET):
    """rising, falling or steady over the daily values (oldest first, None for
    too little data): the newest RECENT_DAYS against the RECENT_DAYS before.
    None unless both halves have MIN_RECENT_DAYS values. `floor`: the
    place's "quiet" level (amount()), so a quiet place never reads as rising."""
    if len(daily) < 2 * RECENT_DAYS:
        return None
    halves = [daily[-2 * RECENT_DAYS:-RECENT_DAYS], daily[-RECENT_DAYS:]]
    kept = [[v for v in h if v is not None] for h in halves]
    if any(len(k) < MIN_RECENT_DAYS for k in kept):
        return None
    return compare(*(sum(k) / len(k) for k in kept), floor=floor)


def usually_quiet(history_by_month, month):
    """True if this calendar month is usually far below the busiest months."""
    medians = {m: float(np.median(v)) for m, v in history_by_month.items() if len(v)}
    if month not in medians or not medians:
        return None
    return medians[month] < 0.25 * max(medians.values())


def index_in(afai, background, area, cells):
    """(index, data_fraction) over a boolean mask of cells, like regions.regional_index."""
    valid = cells & np.isfinite(afai) & np.isfinite(background)
    n = int(cells.sum())
    if not n:
        return None, 0.0
    frac = float(valid.sum() / n)
    if not valid.any():
        return None, frac
    excess = np.maximum(afai[valid] - background[valid], 0)
    w = area[valid]
    return round(float((excess * w).sum() / w.sum()) * regions.SCALE, 3), round(frac, 4)


def read_cities(path=CITIES_TS):
    """The map's city list (lib/cities.ts), so both use the same places. Fails
    loudly if any entry doesn't match the expected `name, lon, lat` shape."""
    text = Path(path).read_text()
    pattern = re.compile(r'name: "([^"]+)", lon: (-?[\d.]+), lat: (-?[\d.]+)')
    cities = [(n, float(lo), float(la)) for n, lo, la in pattern.findall(text)]
    expected = len(re.findall(r'\bname: "', text))
    if not cities or len(cities) != expected:
        raise ValueError(f"read {len(cities)} of {expected} cities from {path}; has its format changed?")
    return cities


def read_focus(path=CITIES_TS):
    """Names of the focus places (`focus: true` on the city's line)."""
    return [m.group(1) for line in Path(path).read_text().splitlines()
            if "focus: true" in line and (m := re.search(r'name: "([^"]+)"', line))]


def nearest(src, dst):
    """For each value in dst, the index of the nearest value in src (both ascending)."""
    return np.rint(np.interp(dst, src, np.arange(len(src)))).astype(int)


def daily_on_grid(data_dir, latest, lat, lon):
    """[(date, AFAI)] for each daily frame on the site, sampled onto the
    monthly grid (nearest cell; both grids are evenly spaced in Mercator)."""
    dlat, dlon, _ = monthly.png_grid(latest["bounds"], latest["width"], latest["height"])
    rows, cols = nearest(dlat, lat), nearest(dlon, lon)
    out = []
    for day in latest.get("daily_frames", []):
        path = Path(data_dir) / "daily" / f"{day}.png"
        if not path.exists():
            continue
        afai = encode.decode(encode.load_png(path))[::-1]
        if afai.shape != (latest["height"], latest["width"]):
            raise ValueError(f"{path} is {afai.shape}, latest.json says {latest['height']}x{latest['width']}")
        out.append((day, afai[np.ix_(rows, cols)].astype(np.float32)))
    return out


def covered_now(stack):
    """Pixels the source covers today: those with data in any of the newest
    COVERAGE_MONTHS months. No sea stays cloudy that long; a pixel that does
    is land, coastal strip or outside the product's coverage."""
    return np.isfinite(stack[-COVERAGE_MONTHS:]).any(axis=0)


def ring(lat, lon, city_lon, city_lat, near_coast):
    """Cells within RING_KM of a city, outside the coastal strip."""
    dy = (lat[:, None] - city_lat) * 111.32
    dx = (lon[None, :] - city_lon) * 111.32 * math.cos(math.radians(city_lat))
    return (np.hypot(dx, dy) <= RING_KM) & ~near_coast


def fetch_weeks(newest, cache_dir=None, get=http_get):
    """Download the window's weekly composites (cached in cache_dir if given)."""
    cache_file = Path(cache_dir) / f"weeks_{newest}_s{monthly.MONTHLY_STRIDE}.nc" if cache_dir else None
    if cache_file and cache_file.exists():
        return read_weeks(cache_file.read_bytes())
    data = get(griddap_url(sources.SERVERS[0], "nc", window_query(newest)))
    if cache_file:
        cache_file.parent.mkdir(parents=True, exist_ok=True)
        cache_file.write_bytes(data)
    return read_weeks(data)


def build(data_dir, cache_dir=None, get=http_get):
    """The summary as a dict, from files in data_dir plus one download."""
    data_dir = Path(data_dir)
    latest = json.loads((data_dir / "latest.json").read_text())
    newest = latest["data_date"]
    got = fetch_weeks(newest, cache_dir=cache_dir, get=get)
    # ERDDAP snaps to the nearest frame where one is missing, which could
    # shift the window; keep only the exact weekly days, and insist on the newest.
    wanted = {(date.fromisoformat(newest) - timedelta(days=7 * k)).isoformat() for k in range(WEEKS)}
    got = [(d, f) for d, f in got if d in wanted]
    dates = [d for d, _ in got]
    if len(got) < 2 or dates[-1] != newest:
        raise ValueError(f"need the newest day ({newest}) and at least one earlier week; got {dates}")
    records = monthly.load_index(data_dir)
    present = [records[k] for k in sorted(records) if not records[k].get("missing")]
    if not present:
        raise ValueError("no monthly history to compare with")
    first = present[0]
    lat, lon, area = monthly.png_grid(first["bounds"], first["width"], first["height"])
    stack = np.stack([
        encode.decode(encode.load_png(data_dir / "monthly" / f"{m['month']}.png"))[::-1] for m in present
    ]).astype(np.float32)
    background = monthly.background(stack)
    land_path = data_dir / "land.geojson"
    if not land_path.exists():
        raise FileNotFoundError(f"{land_path} is needed for the coastal mask")
    near_coast = coast.mask_for(land_path, first["bounds"], first["width"], first["height"])[::-1]
    stack[:, near_coast] = np.nan
    covered = covered_now(stack)

    weeks = [on_monthly_grid(f) for _, f in got]
    if weeks[0].shape != stack.shape[1:]:
        raise ValueError(f"weekly grid {weeks[0].shape} doesn't match the monthly grid {stack.shape[1:]}")
    for w in weeks:
        w[near_coast] = np.nan
    daily = daily_on_grid(data_dir, latest, lat, lon)
    for _, d in daily:
        d[near_coast] = np.nan
    focus = set(read_focus())
    window = monthly.composite(np.stack(weeks))
    month = compare_month(dates)
    month_of = [int(m["month"][5:7]) for m in present]

    def value_or_none(afai, cells):
        value, frac = index_in(afai, background, area, cells)
        return value if frac >= MIN_DATA else None

    def breakdown(cells, unreliable):
        """The focus places' extra detail: daily and monthly values. No trend
        word when the place's answer is unreliable (the Gulf late in the year)."""
        days = [[d, value_or_none(a, cells)] for d, a in daily]
        history = [v for v in (value_or_none(a, cells) for a in stack) if v is not None]
        floor = max(QUIET, QUIET_SHARE * busy_level({0: history}))
        return {
            "days": days,
            "recent_trend": None if unreliable else recent_trend([v for _, v in days], floor),
            "months": [[m["month"], value_or_none(a, cells)] for m, a in zip(present, stack)],
        }

    def describe(cells, with_trend, unreliable=False):
        value, frac = index_in(window, background, area, cells)
        history = {}
        for mo, afai in zip(month_of, stack):
            history.setdefault(mo, []).append(index_in(afai, background, area, cells)[0])
        history = {mo: [v for v in vs if v is not None] for mo, vs in history.items()}
        by_day = {d: (v if f >= MIN_DATA else None) for d, (v, f) in zip(dates, (index_in(w, background, area, cells) for w in weeks))}
        weekly = [by_day.get(d) for d in sorted(wanted)]
        if unreliable and frac >= MIN_DATA:
            return {"value": value, "data_fraction": frac, "amount": "unreliable", "level": None, "trend": None,
                    "usually_quiet": None}
        return {
            "value": value,
            "data_fraction": frac,
            "amount": amount(value, busy_level(history), frac),
            "level": level(value, history.get(month, []), frac),
            "trend": trend(weekly) if with_trend else None,
            "usually_quiet": usually_quiet(history, month),
        }

    masks = regions.region_masks(lat, lon)
    gulf_off = month in GULF_UNRELIABLE_MONTHS
    out_regions = [{"id": r.id, "name": r.name, **describe(masks[r.id] & covered, True, gulf_off and r.id == "gulf")}
                   for r in regions.REGIONS]
    out_places = []
    for name, city_lon, city_lat in read_cities():
        cells = ring(lat, lon, city_lon, city_lat, near_coast) & covered
        if cells.sum() < MIN_RING_CELLS:
            continue
        in_gulf = bool((cells & masks["gulf"]).sum() > cells.sum() / 2)
        entry = {"name": name, "lon": city_lon, "lat": city_lat, **describe(cells, False, gulf_off and in_gulf)}
        if name in focus:
            entry["focus"] = {"in_gulf": in_gulf, **breakdown(cells, gulf_off and in_gulf)}
        out_places.append(entry)
    return {
        "note": "Relative words only: a quicklook signal compared with the same time of year since 2017, not tons, percent cover or a forecast (summary.py).",
        "window": dates,
        "compare_month": month,
        "history_from": present[0]["month"],
        "ring_km": [coast.COAST_KM, RING_KM],
        "regions": out_regions,
        "places": out_places,
    }


def run(data_dir, cache_dir=None, get=http_get):
    """Write summary.json (atomically)."""
    summary = build(data_dir, cache_dir=cache_dir, get=get)
    path = Path(data_dir) / "summary.json"
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(summary, indent=1, ensure_ascii=False) + "\n")
    tmp.replace(path)
    return summary
