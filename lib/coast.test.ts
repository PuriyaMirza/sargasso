// Tests for the coastal mask (lib/coast.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { COAST_KM, applyMask, coastMask, coastlines, coastMaskFor, landMask, landPolygons } from "./coast.ts";
import { pixelAt } from "./frame.ts";

// 1 degree = 111.32 km at the equator; this grid has 0.05 degree pixels (about 5.6 km).
const grid = { bounds: { west: 0, south: -1, east: 2, north: 1 }, width: 40, height: 40 };
const island = [[[[0.9, -0.1], [1.1, -0.1], [1.1, 0.1], [0.9, 0.1], [0.9, -0.1]]]];

test("a square island fills the pixels whose centres it covers", () => {
  const land = landMask(island as never, grid);
  const at = (lon: number, lat: number) => { const p = pixelAt(grid, lon, lat)!; return land[p.y * grid.width + p.x]; };
  assert.equal(at(1.0, 0.0), 1);
  assert.equal(at(1.06, 0.06), 1);
  assert.equal(at(1.2, 0.0), 0);
  assert.equal(land.reduce((a, b) => a + b, 0), 16); // 4 x 4 pixels of 0.05 degrees
});

test("lakes (inner rings) stay water", () => {
  const withLake = [[island[0][0], [[0.95, -0.05], [1.05, -0.05], [1.05, 0.05], [0.95, 0.05], [0.95, -0.05]]]];
  const land = landMask(withLake as never, grid);
  const p = pixelAt(grid, 1.01, 0.01)!;
  assert.equal(land[p.y * grid.width + p.x], 0);
});

test("the mask reaches 10 km from land and no further", () => {
  const mask = coastMask(landMask(island as never, grid), grid, COAST_KM);
  const at = (lon: number, lat: number) => { const p = pixelAt(grid, lon, lat)!; return mask[p.y * grid.width + p.x]; };
  assert.equal(at(1.0, 0.0), 1); // land itself
  assert.equal(at(1.12, 0.0), 1); // the next pixel out: centres 5.6 km apart
  assert.equal(at(1.17, 0.0), 0); // two pixels out: 11.1 km, beyond 10 km
  assert.equal(at(1.0, 0.17), 0); // same to the north
});

test("on the real coastline, the Riviera Maya shore is masked and the open sea isn't", () => {
  const polys = landPolygons(JSON.parse(readFileSync(new URL("../public/data/land.geojson", import.meta.url), "utf8")));
  const daily = { bounds: { west: -98.0225, south: -0.022503, east: -37.9925, north: 38.007501 }, width: 1334, height: 915 };
  const mask = coastMask(landMask(polys, daily), daily);
  const at = (lon: number, lat: number) => { const p = pixelAt(daily, lon, lat)!; return mask[p.y * daily.width + p.x]; };
  assert.equal(at(-86.78, 21.1), 1); // just off Cancún
  assert.equal(at(-87.4, 20.2), 1); // off Tulum
  assert.equal(at(-85.5, 19.0), 0); // open Caribbean
  assert.equal(at(-89.0, 20.0), 1); // inland Yucatán (land counts as masked)
});

test("masked pixels become no data before smoothing", () => {
  assert.deepEqual(applyMask(new Uint8Array([5, 6, 7]), new Uint8Array([0, 1, 0])), new Uint8Array([5, 0, 7]));
});

test("land just outside the image still masks its edge (no seam on a detail box)", () => {
  // The island (from 0.9 east) sits just outside a small box ending at 0.9;
  // the box's last pixel (centre 0.875) is 5.6 km from the island's first.
  const box = { bounds: { west: 0.5, south: -0.2, east: 0.9, north: 0.2 }, width: 8, height: 8 };
  const mask = coastMaskFor(island as never, box);
  const p = pixelAt(box, 0.88, 0.0)!;
  assert.equal(mask[p.y * box.width + p.x], 1);
  const q = pixelAt(box, 0.6, 0.0)!;
  assert.equal(mask[q.y * box.width + q.x], 0);
  // Inside a big grid it matches the plain mask away from the edges.
  const plain = coastMask(landMask(island as never, grid), grid);
  assert.deepEqual(coastMaskFor(island as never, grid), plain);
});

test("coastlines leave out the land file's straight clip edges", () => {
  // The file's box is 0..4 by 0..4 (set by `frame`, which runs along all four edges).
  const frame: [number, number][] = [[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]];
  // Land cut by the west edge: its west side is a clip edge, the rest is coast.
  const cape: [number, number][] = [[0, 1], [2, 1], [2, 3], [0, 3], [0, 1]];
  const island: [number, number][] = [[1, 1.5], [1.5, 1.5], [1.5, 2], [1, 1.5]];
  const lines = coastlines([[frame], [cape], [island]]).coordinates;
  assert.deepEqual(lines, [[[0, 1], [2, 1], [2, 3], [0, 3]], island]);
});
