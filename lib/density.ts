// USF density at full detail (1 km): the pure helpers that turn the
// pipeline's 2 x 2 degree tiles (pipeline/density.py, write_tiles) into a
// DetailFrame for one zoomed-in view, so the map can draw it like the AFAI
// full-detail image. No browser APIs, so `npm test` can check them.

import type { Box, DetailFrame } from "./detail.ts";
import type { Density, Encoding } from "./frame.ts";

export type Fine = NonNullable<Density["fine"]>;

const REGION = { west: -98, north: 38 }; // the 1 km grid's north-west corner

/** "16N60W" for the tile whose south-west corner is 16 N, 60 W (as tile_name in density.py). */
export function tileName(south: number, west: number): string {
  return `${south}N${-west}W`;
}

/** The tiles a box touches that the pipeline saved (others have no data). */
export function tilesFor(box: Box, fine: Fine): { name: string; south: number; west: number }[] {
  const d = fine.tile_deg;
  const saved = new Set(fine.tiles);
  const out: { name: string; south: number; west: number }[] = [];
  for (let south = Math.floor(box.south / d) * d; south < box.north; south += d) {
    for (let west = Math.floor(box.west / d) * d; west < box.east; west += d) {
      const name = tileName(south, west);
      if (saved.has(name)) out.push({ name, south, west });
    }
  }
  return out;
}

/** The fine grid's encoding, in the shape the map's helpers use (cover in the AFAI fields). */
export function fineEncoding(fine: Fine): Encoding {
  const e = fine.encoding;
  return { nodata: e.nodata, first_code: e.first_code, last_code: e.last_code, afai_min: e.cover_min, afai_max: e.cover_max };
}

function mercY(latDeg: number): number {
  return Math.log(Math.tan(Math.PI / 4 + (latDeg * Math.PI) / 360));
}

function latFromMercY(y: number): number {
  return ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;
}

/**
 * Cut a box out of the tiles and resample its rows to even Web Mercator
 * spacing (north at the top), copying the nearest 1 km row, as grid.py does.
 * `tiles` maps a tile name to its codes (side x side, rows north to south);
 * a tile that isn't there counts as no data.
 */
export function assembleFine(key: string, box: Box, fine: Fine, tiles: Map<string, Uint8Array>): DetailFrame {
  const ppd = fine.pixels_per_degree;
  const side = fine.tile_deg * ppd;
  // Pixel columns and rows on the whole 1 km grid, outward to whole pixels.
  const x0 = Math.floor((box.west - REGION.west) * ppd + 1e-9);
  const x1 = Math.ceil((box.east - REGION.west) * ppd - 1e-9);
  const y0 = Math.floor((REGION.north - box.north) * ppd + 1e-9);
  const y1 = Math.ceil((REGION.north - box.south) * ppd - 1e-9);
  const width = x1 - x0;
  const bounds = { west: REGION.west + x0 / ppd, east: REGION.west + x1 / ppd, north: REGION.north - y0 / ppd, south: REGION.north - y1 / ppd };

  // The value at one 1 km pixel of the whole grid, or 0 (no data).
  const at = (gx: number, gy: number): number => {
    const lon = REGION.west + (gx + 0.5) / ppd;
    const lat = REGION.north - (gy + 0.5) / ppd;
    const south = Math.floor(lat / fine.tile_deg) * fine.tile_deg;
    const west = Math.floor(lon / fine.tile_deg) * fine.tile_deg;
    const t = tiles.get(tileName(south, west));
    if (!t) return 0;
    const tx = gx - Math.round((west - REGION.west) * ppd);
    const ty = gy - Math.round((REGION.north - south - fine.tile_deg) * ppd);
    return t[ty * side + tx];
  };

  // Mercator rows: each output row is at most as tall as the shortest 1 km row.
  const yN = mercY(bounds.north);
  const yS = mercY(bounds.south);
  const minH = mercY(bounds.south + 1 / ppd) - yS; // rows are shortest at the south edge
  const height = Math.ceil((yN - yS) / minH - 1e-9);
  const step = (yN - yS) / height;
  const codes = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) {
    const centre = latFromMercY(yN - (row + 0.5) * step);
    const gy = Math.min(y1 - 1, Math.max(y0, Math.floor((REGION.north - centre) * ppd)));
    for (let col = 0; col < width; col++) codes[row * width + col] = at(x0 + col, gy);
  }
  return { date: key, width, height, bounds, codes, encoding: fineEncoding(fine), density: true };
}
