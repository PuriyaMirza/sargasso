// Where USF's AFAI product has coverage, frame by frame.
//
// The product covers a few lat/lon rectangles inside 0–38N, 98–38W. Outside
// them every frame is "no data". Inside them, "no data" means cloud, sun
// or another reason for that composite. A single frame can't tell the two apart,
// so we use the rectangles: measured from the union of every frame on the
// site (docs/DECISIONS.md, 2026-12-03).
//
// Coverage changes over time: in the frames on the site, the western Gulf
// (west of 92W) has no data from August 2024 on. So a group of rectangles counts as covered in a frame
// only when that frame has some data inside it.

import { pixelAt, type FrameRef } from "./frame.ts";

export type Rect = { west: number; south: number; east: number; north: number };
export type CoverageGroup = { id: string; rects: Rect[] };

export const COVERAGE_GROUPS: CoverageGroup[] = [
  { id: "gulf-east-coast", rects: [{ west: -92, south: 21, east: -75, north: 38 }] },
  // West of 92W, plus the Campeche Bank strip south of 21N: until July 2024 only.
  { id: "gulf-west", rects: [{ west: -98, south: 18, east: -92, north: 38 }, { west: -92, south: 18, east: -90, north: 21 }] },
  { id: "yucatan-belize", rects: [{ west: -90, south: 16, east: -84, north: 23 }] },
  { id: "caribbean", rects: [{ west: -84, south: 7.5, east: -60, north: 23 }] },
  { id: "sargasso", rects: [{ west: -69, south: 27, east: -59, north: 37 }] },
  { id: "central-atlantic", rects: [{ west: -60, south: 0, east: -38, north: 22 }] },
];

/** A group counts as covered when at least this share of its pixels has data.
 * A 7-day composite is never this cloudy over a whole box; stray specks
 * outside the boxes stay below it. */
export const MIN_DATA_SHARE = 0.002;

/** Pixels are counted only this far (degrees) inside each rectangle. A
 * neighbouring box's data can spill one pixel over a shared edge: at 92W in
 * the monthly frames, one such column made the western Gulf count as covered
 * after July 2024. 0.25 degrees is several pixels on every grid. */
export const EDGE_INSET = 0.25;

type Grid = Pick<FrameRef, "bounds" | "width" | "height">;

/** The pixel index range [x0, x1) x [y0, y1) a rectangle covers on the grid. */
function pixelRange(grid: Grid, r: Rect): { x0: number; x1: number; y0: number; y1: number } | null {
  const b = grid.bounds;
  const west = Math.max(r.west, b.west);
  const east = Math.min(r.east, b.east);
  const south = Math.max(r.south, b.south);
  const north = Math.min(r.north, b.north);
  if (west >= east || south >= north) return null;
  const nw = pixelAt(grid, west, north);
  // Step just inside the far edges, as pixelAt excludes east and south.
  const se = pixelAt(grid, east - 1e-9, south + 1e-9);
  if (!nw || !se) return null;
  return { x0: nw.x, x1: se.x + 1, y0: nw.y, y1: se.y + 1 };
}

/** The rectangles with coverage in this frame. `codes` are the raw PNG
 * values, with `nodata` for no data. */
export function coveredRects(grid: Grid, codes: Uint8Array, nodata = 0, groups = COVERAGE_GROUPS): Rect[] {
  const out: Rect[] = [];
  for (const g of groups) {
    let total = 0;
    let valid = 0;
    for (const r of g.rects) {
      const p = pixelRange(grid, { west: r.west + EDGE_INSET, south: r.south + EDGE_INSET, east: r.east - EDGE_INSET, north: r.north - EDGE_INSET });
      if (!p) continue;
      for (let y = p.y0; y < p.y1; y++) {
        for (let x = p.x0; x < p.x1; x++) {
          total++;
          if (codes[y * grid.width + x] !== nodata) valid++;
        }
      }
    }
    if (total > 0 && valid >= MIN_DATA_SHARE * total) out.push(...g.rects);
  }
  return out;
}

/** A copy of `mask` (one byte per pixel) kept only inside the rectangles. */
export function clipToRects(grid: Grid, mask: Uint8Array, rects: Rect[]): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (const r of rects) {
    const p = pixelRange(grid, r);
    if (!p) continue;
    for (let y = p.y0; y < p.y1; y++) {
      const row = y * grid.width;
      for (let x = p.x0; x < p.x1; x++) out[row + x] = mask[row + x];
    }
  }
  return out;
}

/** True if the point is inside any of the rectangles. */
export function inRects(rects: Rect[], lng: number, lat: number): boolean {
  return rects.some((r) => lng >= r.west && lng < r.east && lat >= r.south && lat < r.north);
}

/** The rectangles as GeoJSON polygons, for a MapLibre fill layer. */
export function rectsGeoJSON(rects: Rect[]): GeoJSON.FeatureCollection<GeoJSON.Polygon> {
  return {
    type: "FeatureCollection",
    features: rects.map((r) => ({
      type: "Feature",
      properties: {},
      geometry: {
        type: "Polygon",
        coordinates: [[[r.west, r.south], [r.east, r.south], [r.east, r.north], [r.west, r.north], [r.west, r.south]]],
      },
    })),
  };
}
