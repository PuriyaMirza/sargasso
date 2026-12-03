// Tests for the coverage boxes (lib/coverage.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";

import { COVERAGE_GROUPS, clipToRects, coveredRects, inRects, rectsGeoJSON, type CoverageGroup } from "./coverage.ts";
import { pixelAt } from "./frame.ts";

// A 1 x 1 degree grid over the site's area.
const grid = { bounds: { west: -98, south: 0, east: -38, north: 38 }, width: 60, height: 38 };
const groups: CoverageGroup[] = [
  { id: "a", rects: [{ west: -90, south: 10, east: -80, north: 20 }] },
  { id: "b", rects: [{ west: -60, south: 0, east: -50, north: 10 }] },
];

function codesWith(points: [number, number][]): Uint8Array {
  const codes = new Uint8Array(grid.width * grid.height);
  for (const [lng, lat] of points) {
    const p = pixelAt(grid, lng, lat)!;
    codes[p.y * grid.width + p.x] = 100;
  }
  return codes;
}

test("a group with data inside it is covered; an empty one is not", () => {
  const rects = coveredRects(grid, codesWith([[-85.5, 15.5]]), 0, groups);
  assert.deepEqual(rects, groups[0].rects);
});

test("data outside every group covers nothing", () => {
  assert.deepEqual(coveredRects(grid, codesWith([[-70.5, 30.5]]), 0, groups), []);
});

test("a frame with no data has no coverage", () => {
  assert.deepEqual(coveredRects(grid, new Uint8Array(grid.width * grid.height), 0, groups), []);
});

test("a group's pixels are only those inside its rectangle", () => {
  // Data one pixel west of group a (west edge -90) doesn't count for it.
  assert.deepEqual(coveredRects(grid, codesWith([[-90.5, 15.5]]), 0, groups), []);
  // The pixels just inside the north-east corner do.
  assert.deepEqual(coveredRects(grid, codesWith([[-80.5, 19.5]]), 0, groups), groups[0].rects);
});

test("inRects includes the west and south edges, not the east and north", () => {
  const r = groups[0].rects;
  assert.equal(inRects(r, -90, 10), true);
  assert.equal(inRects(r, -80, 15), false);
  assert.equal(inRects(r, -85, 20), false);
  assert.equal(inRects(r, -95, 15), false);
});

test("the GeoJSON has one closed ring per rectangle", () => {
  const fc = rectsGeoJSON(groups.flatMap((g) => g.rects));
  assert.equal(fc.features.length, 2);
  const ring = fc.features[0].geometry.coordinates[0];
  assert.deepEqual(ring[0], ring[ring.length - 1]);
});

test("the real boxes sit inside the site's area, with west < east and south < north", () => {
  for (const g of COVERAGE_GROUPS) {
    for (const r of g.rects) {
      assert.ok(r.west < r.east && r.south < r.north, g.id);
      assert.ok(r.west >= -98 && r.east <= -38 && r.south >= 0 && r.north <= 38, g.id);
    }
  }
});

test("clipToRects keeps the mask only inside the rectangles", () => {
  const all = new Uint8Array(grid.width * grid.height).fill(1);
  const clipped = clipToRects(grid, all, groups[0].rects);
  assert.equal(clipped.reduce((a, b) => a + b, 0), 100); // 10 x 10 one-degree pixels
  const inside = pixelAt(grid, -85.5, 15.5)!;
  const outside = pixelAt(grid, -70.5, 15.5)!;
  assert.equal(clipped[inside.y * grid.width + inside.x], 1);
  assert.equal(clipped[outside.y * grid.width + outside.x], 0);
  assert.equal(all[outside.y * grid.width + outside.x], 1); // the input is not changed
});

test("data spilling over a shared edge doesn't cover the neighbour", () => {
  // A column of data just inside group a's west edge (at -90), as from a box
  // to the west, stays within the edge inset, so a stays uncovered.
  const fine = { bounds: grid.bounds, width: 600, height: 380 }; // 0.1 degree pixels
  const codes = new Uint8Array(fine.width * fine.height);
  for (let lat = 10.05; lat < 20; lat += 0.1) {
    const p = pixelAt(fine, -89.95, lat)!;
    codes[p.y * fine.width + p.x] = 100;
  }
  assert.deepEqual(coveredRects(fine, codes, 0, groups), []);
  const inner = pixelAt(fine, -85.05, 15.05)!;
  codes[inner.y * fine.width + inner.x] = 100;
  for (let i = 0; i < 30; i++) codes[(inner.y + i) * fine.width + inner.x] = 100; // 30 of about 9,000 counted pixels
  assert.deepEqual(coveredRects(fine, codes, 0, groups), groups[0].rects);
});
