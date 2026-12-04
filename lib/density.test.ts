// Tests for the USF 1 km detail (lib/density.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { assembleFine, tileName, tilesFor, type Fine } from "./density.ts";
import { pixelAt, type Density } from "./frame.ts";

const fine: Fine = {
  dir: "density-1km/2026-12-02",
  tile_deg: 2,
  pixels_per_degree: 110,
  rows: "",
  encoding: { nodata: 0, first_code: 1, last_code: 255, cover_min: 0, cover_max: 0.4 },
  tiles: ["16N60W", "16N58W"],
};
const SIDE = 220;

test("tile names match the pipeline's (south-west corner)", () => {
  assert.equal(tileName(16, -60), "16N60W");
  assert.equal(tileName(0, -98), "0N98W");
});

test("a box asks only for saved tiles it touches", () => {
  const names = tilesFor({ west: -59.5, south: 16.5, east: -57.25, north: 17.75 }, fine).map((t) => t.name);
  assert.deepEqual(names, ["16N60W", "16N58W"]);
  assert.deepEqual(tilesFor({ west: -59.5, south: 18.25, east: -59, north: 18.75 }, fine), []);
});

test("a marked 1 km pixel lands at its lat/lon, across two tiles", () => {
  // Tile 16N60W covers 16-18 N, 60-58 W. Mark the pixel just west of 58 W in
  // its last column, and the one just east of it in the next tile.
  const a = new Uint8Array(SIDE * SIDE).fill(1);
  const b = new Uint8Array(SIDE * SIDE).fill(1);
  const row = 110; // 18 N minus 110 pixels = 17 N, so this row is 17.00 to 16.99 N
  a[row * SIDE + (SIDE - 1)] = 200; // the last column: 58.009 to 58.000 W
  b[row * SIDE + 0] = 100; // the first column: 58.000 to 57.991 W
  const box = { west: -58.5, south: 16.5, east: -57.5, north: 17.5 };
  const f = assembleFine("usf-2026-12-02", box, fine, new Map([["16N60W", a], ["16N58W", b]]));
  assert.ok(f.density);
  assert.deepEqual(f.bounds, { west: -58.5, east: -57.5, north: 17.5, south: 16.5 });
  const at = (lng: number, lat: number) => {
    const p = pixelAt(f, lng, lat)!;
    return f.codes[p.y * f.width + p.x];
  };
  assert.equal(at(-58.004, 16.995), 200);
  assert.equal(at(-57.996, 16.995), 100);
  assert.equal(at(-58.004, 17.006), 1); // one pixel north: zero cover
  assert.equal(at(-58.3, 16.7), 1);
});

test("where no tile was saved, the detail has no data", () => {
  const box = { west: -60.5, south: 16.5, east: -59.5, north: 17.5 }; // half in 16N62W, not saved
  const f = assembleFine("k", box, fine, new Map([["16N60W", new Uint8Array(SIDE * SIDE).fill(1)]]));
  const west = pixelAt(f, -60.2, 17)!;
  const east = pixelAt(f, -59.8, 17)!;
  assert.equal(f.codes[west.y * f.width + west.x], 0);
  assert.equal(f.codes[east.y * f.width + east.x], 1);
});

test("the site's density.json lists its tiles and their folder", () => {
  const d: Density = JSON.parse(readFileSync("public/data/density.json", "utf8"));
  assert.ok(d.fine && d.fine.tiles.length > 0);
  assert.ok(d.fine.dir.endsWith(d.end));
  const first = d.fine.tiles[0];
  assert.match(first, /^\d+N\d+W$/);
  assert.ok(readFileSync(`public/data/${d.fine.dir}/${first}.png`).length > 0);
});
