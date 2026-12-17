// The coastal mask (docs/DECISIONS.md, 2026-12-02): pixels within 10 km of
// land are "too close to shore to read". Near coasts, shallow water, sediment
// and pixels that are part land raise AFAI, so the map showed a false bright
// rim; USF's density maps leave out the same strip (Hu et al. 2023).
//
// Pure helpers, no browser APIs, so `npm test` can check them. The pipeline's
// regional index uses the same rule (pipeline/src/sargasso_pipeline/coast.py).

import { mercatorY } from "./frame.ts";

export const COAST_KM = 10;
const KM_PER_DEGREE = 111.32;

type Grid = { bounds: { west: number; south: number; east: number; north: number }; width: number; height: number };
type Ring = [number, number][]; // [lon, lat] points

/** The outer and inner rings of every land polygon in a GeoJSON geometry collection. */
export function landPolygons(geojson: unknown): Ring[][] {
  const polys: Ring[][] = [];
  const geoms = (geojson as { geometries?: { type: string; coordinates: unknown }[] })?.geometries;
  if (!Array.isArray(geoms)) throw new Error("land.geojson isn't a geometry collection");
  for (const g of geoms) {
    if (g.type === "Polygon") polys.push(g.coordinates as Ring[]);
    else if (g.type === "MultiPolygon") polys.push(...(g.coordinates as Ring[][]));
  }
  return polys;
}

/**
 * The coastline of the land polygons as a GeoJSON MultiLineString, leaving out
 * the straight edges where the land file was clipped to its box, so a visible
 * outline traces only real coasts.
 */
export function coastlines(polys: Ring[][]): { type: "MultiLineString"; coordinates: Ring[] } {
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
  for (const poly of polys) for (const ring of poly) for (const [x, y] of ring) {
    west = Math.min(west, x); east = Math.max(east, x); south = Math.min(south, y); north = Math.max(north, y);
  }
  const eps = 1e-6;
  const onEdge = (a: [number, number], b: [number, number]) =>
    (Math.abs(a[0] - west) < eps && Math.abs(b[0] - west) < eps) || (Math.abs(a[0] - east) < eps && Math.abs(b[0] - east) < eps) ||
    (Math.abs(a[1] - south) < eps && Math.abs(b[1] - south) < eps) || (Math.abs(a[1] - north) < eps && Math.abs(b[1] - north) < eps);
  const lines: Ring[] = [];
  for (const poly of polys) for (const ring of poly) {
    let line: Ring = [];
    for (let i = 1; i < ring.length; i++) {
      if (onEdge(ring[i - 1], ring[i])) {
        if (line.length > 1) lines.push(line);
        line = [];
        continue;
      }
      if (line.length === 0) line.push(ring[i - 1]);
      line.push(ring[i]);
    }
    if (line.length > 1) lines.push(line);
  }
  return { type: "MultiLineString", coordinates: lines };
}

/** Latitude at the centre of image row `y` (rows evenly spaced in Web Mercator). */
function rowLat(grid: Grid, y: number): number {
  const top = mercatorY(grid.bounds.north);
  const bottom = mercatorY(grid.bounds.south);
  const m = top - ((y + 0.5) / grid.height) * (top - bottom);
  return (Math.atan(Math.sinh(m)) * 180) / Math.PI;
}

/**
 * 1 where a pixel's centre is on land, else 0. Scanline fill, even-odd within
 * each polygon (so lakes stay water), joined across polygons.
 */
export function landMask(polys: Ring[][], grid: Grid): Uint8Array {
  const { width, height, bounds } = grid;
  const top = mercatorY(bounds.north);
  const bottom = mercatorY(bounds.south);
  const px = (lon: number) => ((lon - bounds.west) / (bounds.east - bounds.west)) * width;
  const py = (lat: number) => ((top - mercatorY(lat)) / (top - bottom)) * height;
  const mask = new Uint8Array(width * height);
  for (const poly of polys) {
    const crossings: number[][] = Array.from({ length: height }, () => []);
    for (const ring of poly) {
      for (let i = 0; i < ring.length; i++) {
        const [x0, y0] = [px(ring[i][0]), py(ring[i][1])];
        const j = (i + 1) % ring.length;
        const [x1, y1] = [px(ring[j][0]), py(ring[j][1])];
        if (y0 === y1) continue;
        const lo = Math.max(0, Math.ceil(Math.min(y0, y1) - 0.5));
        const hi = Math.min(height - 1, Math.floor(Math.max(y0, y1) - 0.5));
        for (let y = lo; y <= hi; y++) {
          const c = y + 0.5; // row centre
          if (c < Math.min(y0, y1) || c >= Math.max(y0, y1)) continue; // half-open, so shared vertices count once
          crossings[y].push(x0 + ((c - y0) / (y1 - y0)) * (x1 - x0));
        }
      }
    }
    for (let y = 0; y < height; y++) {
      const xs = crossings[y].sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const from = Math.max(0, Math.ceil(xs[k] - 0.5));
        const to = Math.min(width - 1, Math.floor(xs[k + 1] - 0.5));
        for (let x = from; x <= to; x++) mask[y * width + x] = 1;
      }
    }
  }
  return mask;
}

/**
 * 1 for every pixel within `km` of land (land included), else 0. Distances
 * use each target row's pixel size: a Mercator pixel is square on the ground,
 * cos(latitude) times its width at the equator.
 */
export function coastMask(land: Uint8Array, grid: Grid, km = COAST_KM): Uint8Array {
  const { width, height, bounds } = grid;
  const kmEquator = ((bounds.east - bounds.west) / width) * KM_PER_DEGREE;
  const kmPerPx = Array.from({ length: height }, (_, y) => kmEquator * Math.cos((rowLat(grid, y) * Math.PI) / 180));
  const reach = Math.ceil(km / Math.min(...kmPerPx));
  const out = land.slice();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!land[i]) continue;
      // Only land pixels next to water can reach new pixels.
      const edge = (x > 0 && !land[i - 1]) || (x < width - 1 && !land[i + 1]) || (y > 0 && !land[i - width]) || (y < height - 1 && !land[i + width]);
      if (!edge) continue;
      for (let ty = Math.max(0, y - reach); ty <= Math.min(height - 1, y + reach); ty++) {
        const r = km / kmPerPx[ty];
        const dy = ty - y;
        if (dy * dy > r * r) continue;
        const span = Math.floor(Math.sqrt(r * r - dy * dy));
        const from = Math.max(0, x - span);
        const to = Math.min(width - 1, x + span);
        out.fill(1, ty * width + from, ty * width + to + 1);
      }
    }
  }
  return out;
}

/**
 * The coastal mask for an image grid. It's built on a grid padded by the
 * mask's reach, so land just outside the image (e.g. next to a small detail
 * box) still masks pixels at its edge, and no seam shows. The pipeline does
 * the same (coast.py, mask_for).
 */
export function coastMaskFor(polys: Ring[][], grid: Grid, km = COAST_KM): Uint8Array {
  const { width, height, bounds } = grid;
  const top = mercatorY(bounds.north);
  const bottom = mercatorY(bounds.south);
  const latMax = Math.min(85, Math.max(Math.abs(bounds.north), Math.abs(bounds.south)) + 1);
  const kmMin = ((bounds.east - bounds.west) / width) * KM_PER_DEGREE * Math.cos((latMax * Math.PI) / 180);
  const pad = Math.ceil(km / kmMin) + 1;
  const dx = (bounds.east - bounds.west) / width;
  const dy = (top - bottom) / height;
  const lat = (y: number) => (Math.atan(Math.sinh(Math.min(Math.max(y, -3.1), 3.1))) * 180) / Math.PI; // about 85 degrees
  const big: Grid = {
    bounds: { west: bounds.west - pad * dx, east: bounds.east + pad * dx, north: lat(top + pad * dy), south: lat(bottom - pad * dy) },
    width: width + 2 * pad,
    height: height + 2 * pad,
  };
  const mask = coastMask(landMask(polys, big), big, km);
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) out.set(mask.subarray((y + pad) * big.width + pad, (y + pad) * big.width + pad + width), y * width);
  return out;
}

/** Set masked pixels to no data (0), e.g. before smoothing, so the rim doesn't bleed outward. */
export function applyMask(codes: Uint8Array, mask: Uint8Array): Uint8Array {
  const out = codes.slice();
  for (let i = 0; i < out.length; i++) if (mask[i]) out[i] = 0;
  return out;
}

// Masked pixels are painted the land color, so the strip reads as part of
// the shore (owner's v3 look, 2026-12-17).
export const COAST_RGB: [number, number, number] = [0x0f, 0x11, 0x14];

/** Paint masked pixels the land color, opaque, in an RGBA image. */
export function paintMask(rgba: Uint8ClampedArray, mask: Uint8Array): Uint8ClampedArray {
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    rgba[i * 4] = COAST_RGB[0];
    rgba[i * 4 + 1] = COAST_RGB[1];
    rgba[i * 4 + 2] = COAST_RGB[2];
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}
