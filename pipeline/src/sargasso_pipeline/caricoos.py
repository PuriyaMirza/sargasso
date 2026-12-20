"""CARICOOS ground measurements at La Parguera, Puerto Rico.

The Sargassum Monitoring Program (University of Puerto Rico at Mayagüez and
CARICOOS) empties traps at 14 stations in one bay every week and weighs the
catch, reported as kg per metre (kg m-1), once a week. One ERDDAP dataset
per station on dm3.caricoos.org, weekly from 2019.

Writes public/data/caricoos.json for the "Ground truth" section: each
station's latest good reading, and per week (Monday to Sunday) the median of the
stations with a good reading. Only readings flagged 1 ("good_data") are used.

A satellite can't see sargassum inside a bay, so this is a separate, local
measurement, not a check of the map's values (owner, 2026-12-20)."""

import csv
import io
import json
import os
import statistics
import sys
import time
from datetime import date, timedelta
from pathlib import Path

from .fetch import FetchError, http_get

ERDDAP = "https://dm3.caricoos.org/erddap/tabledap"
STATIONS = [  # dataset id suffix, name (from each dataset's title)
    ("C1_East", "Corral-East"), ("C2_Center", "Corral-Center"), ("C3_West", "Corral-West"),
    ("E1", "Enrique"), ("G1", "Godo"), ("L1", "Laurel"),
    ("ML1", "Media Luna-Center"), ("ML2", "Media Luna-East"), ("ML3", "Media Luna-East (2)"),
    ("MJ1", "Monsio José-Entrance"), ("MJ2", "Monsio José-Center"),
    ("MJ3", "Monsio José (Ana)"), ("MJ4", "Monsio José (Varadero)"),
    ("SC", "San Cristóbal"),
]
COLUMNS = ["time", "latitude", "longitude", "Sargassum_biomass", "Sargassum_biomass_Flag"]
GOOD = 1
OUT = "caricoos.json"
MAX_BYTES = 2_000_000


def station_url(sid):
    return (f"{ERDDAP}/Sargassum_Biomass_{sid}.csv"
            "?" + ",".join(COLUMNS))


def parse(text):
    """ERDDAP CSV (header, units row, rows) -> (lat, lon, [(date, kg), ...]) of good rows."""
    table = list(csv.reader(io.StringIO(text)))
    if not table or table[0] != COLUMNS:
        raise ValueError(f"unexpected columns {table[0] if table else None}")
    rows = table[2:]
    lat = lon = None
    out = []
    for t, la, lo, kg, flag in rows:
        if not kg or kg == "NaN" or flag != str(GOOD):
            continue
        value = float(kg)
        if not 0 <= value < 10_000:
            raise ValueError(f"unexpected biomass {kg}")
        lat, lon = round(float(la), 5), round(float(lo), 5)
        out.append((t[:10], round(value, 2)))
    return lat, lon, sorted(out)


def monday(d):
    """The Monday of a reading's week, so stations weighed on different days still share a week."""
    day = date.fromisoformat(d)
    return (day - timedelta(days=day.weekday())).isoformat()


def build(readings):
    """readings: {sid: (lat, lon, rows)} -> the caricoos.json object (without timestamps)."""
    stations, by_week = [], {}
    for sid, name in STATIONS:
        lat, lon, rows = readings.get(sid, (None, None, []))
        if not rows:
            continue
        stations.append({"id": sid, "name": name, "lat": lat, "lon": lon,
                         "date": rows[-1][0], "kg": rows[-1][1]})
        for d, kg in rows:
            by_week.setdefault(monday(d), []).append(kg)
    weeks = [{"date": d, "median": round(statistics.median(v), 2), "max": max(v), "n": len(v)}
             for d, v in sorted(by_week.items())]
    return {"stations": stations, "weeks": weeks}


def run(data_dir, get=http_get, sleep=time.sleep):
    """Refresh caricoos.json. Returns True if it changed (written only then,
    so the daily job commits nothing on a quiet week)."""
    path = Path(data_dir) / OUT
    readings = {}
    for i, (sid, _) in enumerate(STATIONS):
        if i:
            sleep(1)  # one request at a time, with a pause
        try:
            readings[sid] = parse(get(station_url(sid), max_bytes=MAX_BYTES).decode("utf-8"))
        except (FetchError, ValueError) as err:
            # A missing station would drop out of every weekly median, so
            # keep the last good file instead (update_caricoos warns).
            raise ValueError(f"CARICOOS station {sid}: {err}") from err
    data = build(readings)
    if not data["stations"]:
        raise ValueError("no good CARICOOS readings")
    data = {"source": "CARICOOS / University of Puerto Rico at Mayagüez, Sargassum Monitoring Program",
            "units": "kg per metre (kg m-1), weekly", **data}
    text = json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n"
    if path.exists() and path.read_text(encoding="utf-8") == text:
        return False
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)
    return True
