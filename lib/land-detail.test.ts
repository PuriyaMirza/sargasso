// Tests for the detailed coastline tiles (lib/land-detail.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";

import { CELL, FILL_PAD, GRID, allCells, buildCell, cellBox, cellsInView, clipOutline, clipRing, landRings, type Pt } from "./land-detail.ts";

const box = { west: 0, south: 0, east: 2, north: 2 };
const square = (w: number, s: number, e: number, n: number): Pt[] => [[w, s], [e, s], [e, n], [w, n], [w, s]];

// Shoelace area, for checking clipped fills.
const area = (r: Pt[]) => Math.abs(r.slice(1).reduce((a, p, i) => a + r[i][0] * p[1] - p[0] * r[i][1], 0)) / 2;

test("the grid covers the land layer's box in whole tiles", () => {
  const cells = allCells();
  assert.equal(cells.length, ((GRID.east - GRID.west) / CELL) * ((GRID.north - GRID.south) / CELL));
  assert.deepEqual(cellBox("-88_20"), { west: -88, south: 20, east: -86, north: 22 });
});

test("cellsInView picks the tiles a view touches, and none outside the grid", () => {
  // Cancún to Cozumel sits in one tile.
  assert.deepEqual(cellsInView({ west: -87.3, south: 20.15, east: -86.55, north: 21.4 }), ["-88_20"]);
  // A view across a tile corner touches four.
  assert.deepEqual(cellsInView({ west: -88.5, south: 19.5, east: -87.5, north: 20.5 }), ["-90_18", "-88_18", "-90_20", "-88_20"]);
  // Partly outside the grid: only the inside part counts.
  assert.deepEqual(cellsInView({ west: -101, south: 39, east: -99, north: 41 }), ["-100_38"]);
  assert.deepEqual(cellsInView({ west: 0, south: 0, east: 5, north: 5 }), []);
});

test("clipRing keeps a ring inside the box unchanged", () => {
  const r = square(0.5, 0.5, 1.5, 1.5);
  assert.deepEqual(clipRing(r, box), r.slice(0, 4).concat([r[0]]));
});

test("clipRing cuts a ring that crosses the box to the box", () => {
  const r = clipRing(square(-1, -1, 1, 1), box)!;
  assert.equal(area(r), 1);
  for (const [x, y] of r) assert.ok(x >= 0 && x <= 2 && y >= 0 && y <= 2);
  assert.deepEqual(r[0], r[r.length - 1]);
});

test("clipRing fills a whole box covered by land, and drops land outside it", () => {
  assert.equal(area(clipRing(square(-5, -5, 5, 5), box)!), 4);
  assert.equal(clipRing(square(3, 3, 4, 4), box), null);
});

test("clipOutline cuts a coastline at the box edge, joining a line that wraps past the ring's start", () => {
  // A square from (1,1) to (3,3): its start (1,1) is inside; the part inside
  // the box is one line from (2,1) round through (1,1) to (1,2).
  const lines = clipOutline([[1, 1], [3, 1], [3, 3], [1, 3], [1, 1]], box);
  assert.deepEqual(lines, [[[1, 2], [1, 1], [2, 1]]]);
});

test("clipOutline drops a coastline outside the box and keeps one inside whole", () => {
  assert.deepEqual(clipOutline(square(3, 3, 4, 4), box), []);
  assert.deepEqual(clipOutline(square(0.5, 0.5, 1, 1), box), [square(0.5, 0.5, 1, 1)]);
});

test("buildCell pads the fill so tiles overlap, but cuts the coast at the edge", () => {
  const rings = landRings({ type: "GeometryCollection", geometries: [{ type: "Polygon", coordinates: [square(-1, 0.5, 1, 1.5)] }] });
  const cell = buildCell(rings, box)!;
  const [fill, coast] = cell.features;
  assert.equal(fill.geometry.type, "MultiPolygon");
  const fillX = (fill.geometry.coordinates as Pt[][][]).flat(2).map((p) => p[0]);
  assert.equal(Math.min(...fillX), -FILL_PAD);
  assert.equal(coast.geometry.type, "MultiLineString");
  const coastX = (coast.geometry.coordinates as Pt[][]).flat().map((p) => p[0]);
  assert.equal(Math.min(...coastX), 0);
});

test("buildCell gives null for open sea and rounds coordinates", () => {
  const rings = landRings({ type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Polygon", coordinates: [square(0.123456, 0.5, 1.5, 1.5)] } }] });
  assert.equal(buildCell(rings, { west: 10, south: 10, east: 12, north: 12 }), null);
  const xs = (buildCell(rings, box, 3)!.features[0].geometry.coordinates as Pt[][][]).flat(2).map((p) => p[0]);
  assert.ok(xs.includes(0.123));
});
