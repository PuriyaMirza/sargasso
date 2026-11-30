"""Coastal risk: NOAA's own daily Sargassum Inundation Risk (SIR) ratings.

NOAA/AOML, NOAA CoastWatch and USF publish a daily KMZ at
https://cwcgom.aoml.noaa.gov/SIR/ that rates each stretch of coastline as low,
warning, medium or high, from USF's floating-algae data within 50-100 km
compared with a multi-day baseline. NOAA doesn't publish the cut-offs, so we
show its ratings instead of imitating the method (docs/DECISIONS.md,
2026-11-30). The data are public domain (CC0); NOAA asks that modified data
not be presented as unaltered NOAA data, and that NOAA's endorsement not be
implied. We simplify the lines, so the site says "simplified from".

Output: public/data/coastal-risk.geojson (warning, medium and high stretches
only; low is left out to keep the file small) and public/data/coastal.json
(the report date and counts). Only the newest report is kept.
"""

import io
import json
import os
import re
import time
import zipfile
from datetime import date, timedelta
from pathlib import Path

import numpy as np

from .fetch import FetchError, http_get

BASE_URL = "https://cwcgom.aoml.noaa.gov/SIR"
LOOK_BACK_DAYS = 7  # NOAA's newest report is usually 1-2 days old
SIMPLIFY_DEGREES = 0.01  # about 1 km; lines are simplified to this tolerance
RISK_NAMES = {0: "low", 1: "warning", 2: "medium", 3: "high"}
NO_DATA = "no_data"  # any other code (NOAA's map shows "insufficient data" in black)
KEEP = (1, 2, 3)  # low (0) is left out of the file
MAX_KML_BYTES = 80_000_000  # refuse anything far larger than usual (12 MB)

# Each placemark: <SimpleData name="risk">N</SimpleData> ... <coordinates>...</coordinates>
PLACEMARK = re.compile(
    r"<Placemark\b.*?<SimpleData name=\"risk\">\s*(-?\d+)\s*</SimpleData>.*?"
    r"<coordinates>([^<]*)</coordinates>.*?</Placemark>",
    re.S,
)
# Plain-text parsing on purpose: it can't expand XML entities, so a hostile
# or broken file can't blow up memory the way an XML parser could.


def kmz_url(day):
    return f"{BASE_URL}/KMZ/sargassum_risk_{day:%Y%m%d}.kmz"


def fetch_newest_kmz(today=None, newer_than=None, get=http_get, sleep=time.sleep):
    """Return (date, kmz bytes) for the newest report in the last week, or
    None if there's nothing newer than `newer_than` (a date we already have).

    One request at a time, a second apart; a 404 just means "not yet".
    """
    today = today or date.today()
    for back in range(LOOK_BACK_DAYS + 1):
        day = today - timedelta(days=back)
        if newer_than is not None and day <= newer_than:
            return None
        if back:
            sleep(1)
        try:
            return day, get(kmz_url(day))
        except FetchError as err:
            if "HTTP 404" in str(err):
                continue
            raise
    raise FetchError(f"No coastal risk report in the last {LOOK_BACK_DAYS} days")


def read_kmz(kmz_bytes):
    """[(risk, Nx2 array of lon, lat), ...] from NOAA's KMZ."""
    try:
        archive = zipfile.ZipFile(io.BytesIO(kmz_bytes))
    except zipfile.BadZipFile as err:
        raise ValueError("The coastal risk file isn't a KMZ") from err
    names = [n for n in archive.namelist() if n.lower().endswith(".kml")]
    if len(names) != 1:
        raise ValueError(f"Expected one KML in the KMZ, found {len(names)}")
    # Read at most one byte past the cap, so a forged size header or a zip
    # bomb can't make us decompress more than MAX_KML_BYTES.
    with archive.open(names[0]) as f:
        raw = f.read(MAX_KML_BYTES + 1)
    if len(raw) > MAX_KML_BYTES:
        raise ValueError("The coastal risk KML is unexpectedly large")
    text = raw.decode("utf-8", errors="replace")
    lines = []
    for risk, coords in PLACEMARK.findall(text):
        risk = int(risk)  # codes other than 0-3 are counted as no data and not drawn
        pts = [p.split(",")[:2] for p in coords.split()]
        arr = np.array(pts, dtype=np.float64) if pts else np.empty((0, 2))
        if len(arr) >= 2:
            lines.append((risk, arr))
    if not lines:
        raise ValueError("The coastal risk file has no coastline")
    check_lines(lines)
    return lines


def check_lines(lines):
    """Coordinates must be in the Caribbean / Gulf / western Atlantic."""
    allpts = np.vstack([a for _, a in lines])
    lon, lat = allpts[:, 0], allpts[:, 1]
    if not (np.all(np.isfinite(allpts)) and lon.min() >= -100 and lon.max() <= -30
            and lat.min() >= -5 and lat.max() <= 40):
        raise ValueError("Coastal risk coordinates fall outside the expected region")


def simplify(points, tolerance=SIMPLIFY_DEGREES):
    """Ramer-Douglas-Peucker line simplification (keeps both ends)."""
    if len(points) < 3:
        return points
    keep = np.zeros(len(points), dtype=bool)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        i, j = stack.pop()
        if j <= i + 1:
            continue
        a, b = points[i], points[j]
        ab = b - a
        rel = points[i + 1:j] - a
        norm = np.hypot(*ab)
        if norm:
            d = np.abs(ab[0] * rel[:, 1] - ab[1] * rel[:, 0]) / norm
        else:
            d = np.hypot(rel[:, 0], rel[:, 1])
        k = int(np.argmax(d))
        if d[k] > tolerance:
            m = i + 1 + k
            keep[m] = True
            stack += [(i, m), (m, j)]
    return points[keep]


def to_geojson(lines, day):
    """One MultiLineString per kept risk level, coordinates rounded to 0.001."""
    by_risk = {r: [] for r in KEEP}
    for risk, pts in lines:
        if risk in by_risk:
            simple = np.round(simplify(pts), 3)
            by_risk[risk].append(simple.tolist())
    features = [
        {"type": "Feature",
         "properties": {"risk": r, "level": RISK_NAMES[r]},
         "geometry": {"type": "MultiLineString", "coordinates": segs}}
        for r, segs in by_risk.items() if segs
    ]
    return {"type": "FeatureCollection", "date": f"{day:%Y-%m-%d}", "features": features}


def counts(lines):
    """Number of coastline stretches per level (all levels, including low)."""
    out = {name: 0 for name in RISK_NAMES.values()} | {NO_DATA: 0}
    for risk, _ in lines:
        out[RISK_NAMES.get(risk, NO_DATA)] += 1
    return out


def write_outputs(data_dir, day, lines):
    """Write coastal-risk.geojson, then coastal.json that points at it."""
    data_dir = Path(data_dir)
    geo = to_geojson(lines, day)
    meta = {
        "date": f"{day:%Y-%m-%d}",
        "source": "NOAA Sargassum Inundation Risk (SIR), NOAA/AOML, NOAA CoastWatch and USF",
        "source_url": f"{BASE_URL}/",
        "image": "coastal-risk.geojson",
        "note": "simplified from NOAA's daily KMZ (about 1 km tolerance); low-risk and no-data stretches left out; experimental, not a forecast",
        "stretches": counts(lines),
    }
    for name, obj in (("coastal-risk.geojson", geo), ("coastal.json", meta)):
        tmp = data_dir / (name + ".tmp")
        tmp.write_text(json.dumps(obj, separators=(",", ":")) + "\n")
        os.replace(tmp, data_dir / name)
    return meta


def current_date(data_dir):
    """The report date the site has now, or None."""
    path = Path(data_dir) / "coastal.json"
    if not path.exists() or not (Path(data_dir) / "coastal-risk.geojson").exists():
        return None
    return date.fromisoformat(json.loads(path.read_text())["date"])


def run(data_dir, today=None, get=http_get, sleep=time.sleep, force=False):
    """Update the coastal risk files if NOAA has a newer report. Returns a status."""
    known = None if force else current_date(data_dir)
    found = fetch_newest_kmz(today=today, newer_than=known, get=get, sleep=sleep)
    if found is None:
        print("Coastal risk: the site already has NOAA's newest report.")
        return "up to date"
    day, kmz = found
    meta = write_outputs(data_dir, day, read_kmz(kmz))
    print(f"Coastal risk report {meta['date']}: {meta['stretches']}")
    return "updated"
