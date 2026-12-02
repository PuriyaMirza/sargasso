"""Tests for the coastal mask (coast.py); lib/coast.test.ts checks the same cases."""

from pathlib import Path

import numpy as np

from sargasso_pipeline import coast

GRID = {"west": 0, "south": -1, "east": 2, "north": 1}
ISLAND = [[[[0.9, -0.1], [1.1, -0.1], [1.1, 0.1], [0.9, 0.1], [0.9, -0.1]]]]


def test_island_fills_its_pixels():
    land = coast.land_mask(ISLAND, GRID, 40, 40)
    assert land.sum() == 16
    assert land[19, 19] and not land[19, 22]


def test_mask_reaches_10_km_and_no_further():
    mask = coast.coast_mask(coast.land_mask(ISLAND, GRID, 40, 40), GRID)
    assert mask[19, 22]  # next pixel out: 5.6 km
    assert not mask[19, 23]  # two out: 11.1 km
    assert not mask[16, 19]  # same to the north


def test_real_coast_masks_riviera_maya_not_open_sea():
    land_path = Path(__file__).resolve().parents[2] / "public" / "data" / "land.geojson"
    b = {"west": -98.0225, "south": -0.022503, "east": -37.9925, "north": 38.007501}
    mask = coast.mask_for(land_path, b, 1334, 915)
    top, bottom = coast.grid.mercator_y(b["north"]), coast.grid.mercator_y(b["south"])

    def at(lon, lat):
        x = int((lon - b["west"]) / (b["east"] - b["west"]) * 1334)
        y = int((top - coast.grid.mercator_y(lat)) / (top - bottom) * 915)
        return bool(mask[y, x])

    assert at(-86.7, 21.1) and at(-87.4, 20.2)
    assert not at(-85.5, 19.0)


def test_land_just_outside_the_grid_still_masks_its_edge(tmp_path):
    land = tmp_path / "land.geojson"
    land.write_text('{"type": "GeometryCollection", "geometries": [{"type": "Polygon", "coordinates": [[[0.9, -0.1], [1.1, -0.1], [1.1, 0.1], [0.9, 0.1], [0.9, -0.1]]]}]}')
    box = {"west": 0.5, "south": -0.2, "east": 0.9, "north": 0.2}
    mask = coast.mask_for(land, box, 8, 8)
    assert mask[4, 7] and not mask[4, 2]
    # Away from the edges it matches the unpadded mask.
    plain = coast.coast_mask(coast.land_mask(ISLAND, GRID, 40, 40), GRID)
    assert (coast.mask_for(land, GRID, 40, 40) == plain).all()
