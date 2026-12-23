"""CARICOOS ground measurements at La Parguera, Puerto Rico.

The Sargassum Monitoring Program (University of Puerto Rico at Mayagüez and
CARICOOS) empties traps at 14 stations on the reefs and cays off La Parguera,
usually once a week, and weighs the catch, reported as kg per metre a week.
One ERDDAP dataset per station on dm3.caricoos.org, from 2019.

Writes public/data/caricoos.json for the "Ground truth" section: each station's
latest good reading and its average week, and for every visit the readings and
their median. A visit empties every trap on the same day, so its date is the
end of the week it measured. Only readings flagged 1 ("good_data") are used.

A satellite can't see sargassum inside a bay, so this is a separate, local
measurement, not a check of the map's values (owner, 2026-12-20)."""

import csv
import io
import json
import os
import statistics
import sys
import time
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
AVERAGE_FROM = "2022-05-06"  # the first visit with a good reading from all 12 of today's traps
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


def average(rows):
    """A trap's average week since AVERAGE_FROM, and how many readings it rests on.
    Each calendar month counts the same: the record holds fewer winter weeks, which
    are quiet, so a plain average would come out too high. None without all 12 months."""
    months = {}
    for d, kg in rows:
        if d >= AVERAGE_FROM:
            months.setdefault(d[5:7], []).append(kg)
    count = sum(len(v) for v in months.values())
    if len(months) < 12:
        return None, count
    return round(statistics.fmean(statistics.fmean(v) for v in months.values()), 2), count


def build(readings):
    """readings: {sid: (lat, lon, rows)} -> the caricoos.json object (without timestamps).
    Each week's `kg` lists the readings in the order of `stations`, null for no good reading."""
    stations, by_date = [], {}
    for sid, name in STATIONS:
        lat, lon, rows = readings.get(sid, (None, None, []))
        if not rows:
            continue
        avg, avg_n = average(rows)
        stations.append({"id": sid, "name": name, "lat": lat, "lon": lon,
                         "date": rows[-1][0], "kg": rows[-1][1], "avg": avg, "avg_n": avg_n})
        for d, kg in rows:
            by_date.setdefault(d, {})[sid] = kg
    weeks = [{"date": d, "median": round(statistics.median(v.values()), 2), "n": len(v),
              "kg": [v.get(s["id"]) for s in stations]}
             for d, v in sorted(by_date.items())]
    return {"average_from": AVERAGE_FROM, "stations": stations, "weeks": weeks}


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
            "units": "kg per metre a week (kg m-1 wk-1)", **data}
    text = json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n"
    if path.exists() and path.read_text(encoding="utf-8") == text:
        return False
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)
    return True
