"""Daily update: fetch the newest 7-day AFAI frame and write the map's data files,
then refresh NOAA's coastal risk ratings (coastal.py), USF's weekly density
map (density.py), the 30 days and Monthly history of those two (history.py)
and the plain-language summary (summary.py).

Run it with `uv run sargasso-pipeline` from the pipeline/ folder.
It exits with an error (and changes nothing) if every server fails, so the
GitHub Action fails loudly and the site keeps showing the last good frame.
"""

import argparse
import sys
from pathlib import Path

from . import backfill, caricoos, coastal, density, encode, grid, history, output, summary
from .fetch import FetchError, fetch_newest

# pipeline/src/sargasso_pipeline/__init__.py -> repository root
REPO_ROOT = Path(__file__).resolve().parents[3]


def parse_args(argv):
    parser = argparse.ArgumentParser(prog="sargasso-pipeline", description=__doc__)
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=REPO_ROOT / "public" / "data",
        help="where to write latest.json and daily/ (default: public/data)",
    )
    parser.add_argument(
        "--cache-dir",
        type=Path,
        default=None,
        help="reuse downloads saved here (for development, e.g. .cache)",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="rebuild the files even if the newest frame is already on the site",
    )
    return parser.parse_args(argv)


def read_checked_frame(netcdf_bytes, when):
    """Read a downloaded frame and make sure it's the one we asked for.

    Raises ValueError for a broken, empty or mismatched frame, which makes
    fetch_newest try the next server.
    """
    frame = grid.read_frame(netcdf_bytes)
    if frame.time != when:
        raise ValueError(f"Asked for the frame at {when}, got {frame.time}")
    return frame


def run(data_dir, cache_dir=None, force=False, get=None):
    """Do one update. Returns a short status string."""
    known = None if force else output.current_frame_time(data_dir)
    result = fetch_newest(known_time=known, cache_dir=cache_dir, get=get, parse=read_checked_frame)
    if result is None:
        print("Already up to date: the site shows the newest frame.")
        return "up to date"

    server, when, frame = result
    image, bounds = grid.to_mercator_rows(frame)
    codes = encode.encode(image)
    latest = output.write_outputs(data_dir, server, when, codes, bounds)

    png = Path(data_dir) / latest["image"]
    print(f"Wrote {png} ({png.stat().st_size:,} bytes, {latest['width']}x{latest['height']})")
    return "updated"


def update_coastal(data_dir, force=False):
    """Refresh NOAA's coastal risk ratings (coastal.py). A failure here never
    stops the daily map: it's printed, the old ratings stay, and the next run
    tries again."""
    try:
        coastal.run(data_dir, force=force)
    except (FetchError, ValueError, OSError) as err:
        print(f"WARNING: coastal risk not updated: {err}", file=sys.stderr)
        print("The site keeps the last good coastal risk report.", file=sys.stderr)


def update_density(data_dir, force=False, cache_dir=None):
    """Refresh USF's weekly density map (density.py). Like the coastal step,
    a failure only warns: the old density files stay and the next run tries again."""
    try:
        density.run(data_dir, force=force, cache_dir=cache_dir)
    except (FetchError, ValueError, OSError) as err:
        print(f"WARNING: USF density not updated: {err}", file=sys.stderr)
        print("The site keeps the last good USF density map.", file=sys.stderr)


GAPS_PER_RUN = 3  # the daily job fills at most this many missing days per run


def fill_gaps(data_dir):
    """Fill a few missing days in the 30 days view (backfill.py). Like the
    coastal step, a failure only warns: the daily map is already saved."""
    try:
        added = backfill.run(data_dir, limit=GAPS_PER_RUN)
        if added:
            print(f"Filled {added} missing day(s) in the 30 days view")
    except (FetchError, ValueError, OSError) as err:
        print(f"WARNING: missing days not filled: {err}", file=sys.stderr)


def update_history(data_dir, cache_dir=None):
    """Add a few missing days and months of percent cover and beaching risk
    for 30 days and Monthly (history.py). Like the coastal step, a failure
    only warns: what's there stays and the next run tries again."""
    try:
        added = history.run(data_dir, cache_dir=cache_dir)
        print(f"History: added {added} file(s)")
    except (FetchError, ValueError, OSError, KeyError) as err:
        print(f"WARNING: history not updated: {err!r}", file=sys.stderr)


def update_caricoos(data_dir):
    """Refresh the CARICOOS ground measurements (caricoos.py). A failure only
    warns: the old caricoos.json stays and the next run tries again."""
    try:
        if caricoos.run(data_dir):
            print("Updated the CARICOOS measurements")
    except (FetchError, ValueError, OSError) as err:
        print(f"WARNING: CARICOOS not updated: {err!r}", file=sys.stderr)


def update_summary(data_dir, cache_dir=None):
    """Refresh the plain-language summary (summary.py). Like the coastal step,
    a failure only warns: the old summary.json stays and the next run tries again."""
    try:
        summary.run(data_dir, cache_dir=cache_dir)
        print("Updated the summary")
    except (FetchError, ValueError, OSError, KeyError, IndexError, RuntimeError) as err:
        print(f"WARNING: summary not updated: {err!r}", file=sys.stderr)


def main(argv=None):
    args = parse_args(sys.argv[1:] if argv is None else argv)
    try:
        run(args.data_dir, cache_dir=args.cache_dir, force=args.force)
    except (FetchError, ValueError) as err:
        print(f"ERROR: {err}", file=sys.stderr)
        print("Nothing was changed; the site keeps the last good frame.", file=sys.stderr)
        return 1
    fill_gaps(args.data_dir)
    update_coastal(args.data_dir, force=args.force)
    update_density(args.data_dir, force=args.force, cache_dir=args.cache_dir)
    update_history(args.data_dir, cache_dir=args.cache_dir)
    update_summary(args.data_dir, cache_dir=args.cache_dir)
    update_caricoos(args.data_dir)
    return 0
