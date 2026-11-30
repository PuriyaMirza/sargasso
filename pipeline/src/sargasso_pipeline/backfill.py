"""Fill gaps in the rolling 30 days of daily frames.

The daily job adds one frame a day, so a new site (or a day the job missed)
leaves holes in the 30 days view. This asks the server which dates it has in
the window, downloads only the missing ones (one at a time, a pause between),
saves each PNG exactly as the daily update would, then updates the frame list
in latest.json. latest.json's own date and image are never changed here.
"""

import json
import os
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from . import encode, grid, output, sources
from .fetch import TIME_FORMAT, FetchError, download_frame, griddap_url, http_get

PAUSE_SECONDS = 2  # between downloads, to be polite


def available_times(server, first, last, get=http_get):
    """The frame times the server has between two datetimes (inclusive)."""
    query = f"time[({first:{TIME_FORMAT}}):1:({last:{TIME_FORMAT}})]"
    text = get(griddap_url(server, "csv", query)).decode("utf-8", errors="replace")
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    times = []
    for line in lines[2:]:  # header ("time") and units ("UTC") first
        try:
            times.append(datetime.strptime(line, TIME_FORMAT).replace(tzinfo=timezone.utc))
        except ValueError as err:
            raise FetchError(f"Unexpected time list from {server['base_url']}") from err
    return times


def missing_times(data_dir, available, newest):
    """Available frame times in the window that the site has no PNG for."""
    daily_dir = Path(data_dir) / "daily"
    oldest = newest - timedelta(days=output.KEEP_DAYS - 1)
    have = {p.stem for p in daily_dir.glob("*.png")}
    return [t for t in available
            if oldest.date() <= t.date() <= newest.date() and f"{t:%Y-%m-%d}" not in have]


def update_frame_list(data_dir, latest):
    """Rewrite latest.json's daily_frames from the PNGs in the window."""
    data_dir = Path(data_dir)
    newest = datetime.strptime(latest["time"], TIME_FORMAT)
    oldest = (newest - timedelta(days=output.KEEP_DAYS - 1)).strftime("%Y-%m-%d")
    latest["daily_frames"] = sorted(
        p.stem for p in (data_dir / "daily").glob("*.png") if oldest <= p.stem <= latest["data_date"])
    tmp = data_dir / "latest.json.tmp"
    tmp.write_text(json.dumps(latest, indent=2) + "\n")
    os.replace(tmp, data_dir / "latest.json")


def run(data_dir, limit=None, cache_dir=None, get=http_get, sleep=time.sleep):
    """Download up to `limit` missing frames (all if None). Returns how many were added.

    Uses the main server only: a gap can wait for the next run, and the
    mirror stays a fallback for the daily frame itself.
    """
    latest = output.read_latest(data_dir)
    if latest is None:
        return 0
    server = sources.SERVERS[0]
    newest = datetime.strptime(latest["time"], TIME_FORMAT).replace(tzinfo=timezone.utc)
    first = newest - timedelta(days=output.KEEP_DAYS - 1)
    todo = missing_times(data_dir, available_times(server, first, newest, get=get), newest)
    if limit is not None:
        todo = todo[-limit:]  # newest gaps first matter most; take the latest ones
    added = 0
    for i, when in enumerate(todo):
        if i:
            sleep(PAUSE_SECONDS)
        data = download_frame(server, when, sources.DAILY_STRIDE, cache_dir=cache_dir, get=get)
        frame = grid.read_frame(data)
        if frame.time != when:
            print(f"  skipped {when:%Y-%m-%d}: the server sent {frame.time:%Y-%m-%d}")
            continue
        image, _ = grid.to_mercator_rows(frame)
        codes = encode.encode(image)
        if codes.shape != (latest["height"], latest["width"]):
            raise ValueError(f"Frame {when:%Y-%m-%d} is {codes.shape}, the site's frames are "
                             f"{(latest['height'], latest['width'])}")
        path = Path(data_dir) / "daily" / f"{when:%Y-%m-%d}.png"
        tmp = path.with_name(path.name + ".tmp")
        encode.save_png(codes, tmp)
        os.replace(tmp, path)
        added += 1
        print(f"  added {path.name} ({path.stat().st_size:,} bytes)")
    if added:
        update_frame_list(data_dir, latest)
    return added


def main(argv=None):
    """`uv run sargasso-backfill`: fill every gap in the last 30 days."""
    import argparse
    import sys

    from . import REPO_ROOT

    parser = argparse.ArgumentParser(prog="sargasso-backfill", description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=REPO_ROOT / "public" / "data")
    parser.add_argument("--cache-dir", type=Path, default=None)
    args = parser.parse_args(sys.argv[1:] if argv is None else argv)
    try:
        print(f"Added {run(args.data_dir, cache_dir=args.cache_dir)} frames")
    except (FetchError, ValueError) as err:
        print(f"ERROR: {err}", file=sys.stderr)
        return 1
    return 0
