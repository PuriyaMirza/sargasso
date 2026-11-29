"""Regions for the sparklines, and the regional index.

The regions approximate the ones in USF's monthly sargassum bulletins; they
are simple latitude/longitude boxes, not USF's exact outlines, and the site
says so.

Regional index (docs/DECISIONS.md, 2026-11-29): AFAI isn't zero over clear
water, so for each region we take the median AFAI of its pixels with data as
the "background", and average how far each pixel sits above it (pixels below
count as 0). Pixels are weighted by their area. It's a relative number for
comparing months with each other, not tons and not percent cover.
"""

from dataclasses import dataclass

import numpy as np

SCALE = 1e4  # report the index in units of 0.0001 AFAI, so numbers are readable


@dataclass(frozen=True)
class Region:
    id: str
    name: str
    boxes: tuple  # ((west, south, east, north), ...) in degrees; inside any box counts


def _caribbean_mask(lat2, lon2):
    # South of Cuba, Hispaniola and Puerto Rico, west of the Lesser Antilles.
    inside = (lon2 >= -89) & (lon2 < -60) & (lat2 >= 8)
    north = np.where(lon2 < -84, 21.5, np.where(lon2 < -74, 20.0, 18.0))
    return inside & (lat2 < north)


REGIONS = (
    Region("gulf", "Gulf of Mexico", ((-98, 18, -81, 31),)),
    Region("caribbean", "Caribbean Sea", ()),  # shape in _caribbean_mask
    Region("cwa", "Central West Atlantic", ((-60, 0, -38, 22),)),
    Region("wa", "Western Atlantic (north)", ((-82, 22, -38, 38),)),
)


def region_masks(lat, lon):
    """Boolean mask per region on a lat x lon grid."""
    lat2, lon2 = np.meshgrid(lat, lon, indexing="ij")
    carib = _caribbean_mask(lat2, lon2)
    masks = {}
    for r in REGIONS:
        if r.id == "caribbean":
            mask = carib
        else:
            mask = np.zeros(lat2.shape, dtype=bool)
            for west, south, east, north in r.boxes:
                mask |= (lon2 >= west) & (lon2 < east) & (lat2 >= south) & (lat2 < north)
            mask &= ~carib  # the Caribbean wins where boxes overlap
        masks[r.id] = mask
    # The Gulf box reaches into the Caribbean near Yucatán; take that out.
    return masks


def regional_index(frame):
    """{region_id: {"index": float, "data_fraction": float}} for one frame."""
    masks = region_masks(frame.lat, frame.lon)
    weights = np.cos(np.radians(frame.lat))[:, np.newaxis] * np.ones_like(frame.afai)
    out = {}
    for region_id, mask in masks.items():
        valid = mask & np.isfinite(frame.afai)
        if not valid.any():
            out[region_id] = {"index": None, "data_fraction": 0.0}
            continue
        values = frame.afai[valid]
        excess = np.maximum(values - np.median(values), 0)
        w = weights[valid]
        index = float((excess * w).sum() / w.sum()) * SCALE
        out[region_id] = {
            "index": round(index, 3),
            "data_fraction": round(float(valid.sum() / mask.sum()), 4),
        }
    return out
