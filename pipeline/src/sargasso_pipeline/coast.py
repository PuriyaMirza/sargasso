"""The coastal mask (docs/DECISIONS.md, 2026-12-02).

Pixels within 10 km of land are "too close to shore to read": near coasts,
shallow water, sediment and part-land pixels raise AFAI, and USF's density
maps leave out the same strip (Hu et al. 2023). The map hides the strip in the
browser (lib/coast.ts); this module applies the same rule to the regional
index, from the same land outline (public/data/land.geojson).

Same method as lib/coast.ts: scanline fill at pixel centres (even-odd within
each polygon, so lakes stay water), then every pixel whose centre is within
COAST_KM of a land pixel's centre, measured with each row's own pixel size
(a Web Mercator pixel is square on the ground, cos(latitude) times its width
at the equator).
"""

import json
import math
from pathlib import Path

import numpy as np

from . import grid

COAST_KM = 10.0
KM_PER_DEGREE = 111.32


def land_polygons(path):
    """Rings of every land polygon in a GeoJSON geometry collection."""
    geoms = json.loads(Path(path).read_text())["geometries"]
    polys = []
    for g in geoms:
        if g["type"] == "Polygon":
            polys.append(g["coordinates"])
        elif g["type"] == "MultiPolygon":
            polys.extend(g["coordinates"])
    return polys


def land_mask(polys, bounds, width, height):
    """Boolean (height, width), north at the top: True where a pixel centre is on land."""
    top, bottom = float(grid.mercator_y(bounds["north"])), float(grid.mercator_y(bounds["south"]))
    px = lambda lon: (lon - bounds["west"]) / (bounds["east"] - bounds["west"]) * width  # noqa: E731
    py = lambda lat: (top - float(grid.mercator_y(lat))) / (top - bottom) * height  # noqa: E731
    mask = np.zeros((height, width), dtype=bool)
    for poly in polys:
        crossings = [[] for _ in range(height)]
        for ring in poly:
            pts = [(px(lon), py(lat)) for lon, lat in ring]
            for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]):
                if y0 == y1:
                    continue
                lo = max(0, math.ceil(min(y0, y1) - 0.5))
                hi = min(height - 1, math.floor(max(y0, y1) - 0.5))
                for y in range(lo, hi + 1):
                    c = y + 0.5
                    if c < min(y0, y1) or c >= max(y0, y1):
                        continue
                    crossings[y].append(x0 + (c - y0) / (y1 - y0) * (x1 - x0))
        for y, xs in enumerate(crossings):
            xs.sort()
            for a, b in zip(xs[0::2], xs[1::2]):
                lo, hi = max(0, math.ceil(a - 0.5)), min(width - 1, math.floor(b - 0.5))
                if hi >= lo:
                    mask[y, lo:hi + 1] = True
    return mask


def coast_mask(land, bounds, km=COAST_KM):
    """Boolean, same shape as `land`: True within `km` of land (land included)."""
    height, width = land.shape
    top, bottom = float(grid.mercator_y(bounds["north"])), float(grid.mercator_y(bounds["south"]))
    row_y = top - (np.arange(height) + 0.5) / height * (top - bottom)
    km_per_px = (bounds["east"] - bounds["west"]) / width * KM_PER_DEGREE * np.cos(np.radians(grid.latitude_from_mercator_y(row_y)))
    reach = math.ceil(km / km_per_px.min())
    out = land.copy()
    water = ~land
    edge = land & (
        np.pad(water, ((0, 0), (1, 0)), constant_values=False)[:, :-1]
        | np.pad(water, ((0, 0), (0, 1)), constant_values=False)[:, 1:]
        | np.pad(water, ((1, 0), (0, 0)), constant_values=False)[:-1, :]
        | np.pad(water, ((0, 1), (0, 0)), constant_values=False)[1:, :]
    )
    ys, xs = np.nonzero(edge)
    for y, x in zip(ys, xs):
        for ty in range(max(0, y - reach), min(height - 1, y + reach) + 1):
            r = km / km_per_px[ty]
            dy = ty - y
            if dy * dy > r * r:
                continue
            span = math.floor(math.sqrt(r * r - dy * dy))
            out[ty, max(0, x - span):min(width - 1, x + span) + 1] = True
    return out


def padded(bounds, width, height, pad):
    """The grid grown by `pad` pixels on every side (same pixel size and rows)."""
    top, bottom = float(grid.mercator_y(bounds["north"])), float(grid.mercator_y(bounds["south"]))
    dx = (bounds["east"] - bounds["west"]) / width
    dy = (top - bottom) / height
    lat = lambda y: float(grid.latitude_from_mercator_y(min(max(y, -3.1), 3.1)))  # noqa: E731  (about 85 degrees)
    return ({"west": bounds["west"] - pad * dx, "east": bounds["east"] + pad * dx,
             "north": lat(top + pad * dy), "south": lat(bottom - pad * dy)},
            width + 2 * pad, height + 2 * pad)


def mask_for(land_path, bounds, width, height, km=COAST_KM):
    """The coastal mask for an image grid, north at the top. It's built on a
    grid padded by the mask's reach, so land just outside the image still
    masks pixels at its edge (lib/coast.ts does the same)."""
    top, bottom = float(grid.mercator_y(bounds["north"])), float(grid.mercator_y(bounds["south"]))
    lat_max = max(abs(bounds["north"]), abs(bounds["south"])) + 1
    km_min = (bounds["east"] - bounds["west"]) / width * KM_PER_DEGREE * math.cos(math.radians(min(lat_max, 85)))
    pad = math.ceil(km / km_min) + 1
    pb, pw, ph = padded(bounds, width, height, pad)
    big = coast_mask(land_mask(land_polygons(land_path), pb, pw, ph), pb, km)
    return big[pad:pad + height, pad:pad + width]
