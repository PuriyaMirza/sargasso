// Full-detail view of a small area: the pure helpers shared by the server
// route (app/api/detail/route.ts) and the browser. No Node or browser APIs,
// so `npm test` can check them.
//
// The daily map uses every 4th grid cell. Here we ask NOAA's ERDDAP for every
// cell (0.015 degrees, about 1.7 km) inside a box the viewer chose, then
// resample rows to Web Mercator and encode them exactly like the pipeline
// (pipeline/src/sargasso_pipeline/grid.py and encode.py).

import type { Encoding } from "./frame.ts";

// The data's region (sources.py): latitude 0 to 38 N, longitude 98 to 38 W.
export const REGION = { west: -98, south: 0, east: -38, north: 38 };

// The largest box we fetch, in degrees on each side (about 330 km). Keeps each
// request to NOAA small (at most about 200 x 200 cells) and polite.
export const MAX_SPAN = 3;

// Boxes snap outward to this grid, so nearby views share one cached reply.
export const SNAP = 0.25;

// Full detail loads by itself once the view is small enough. It waits this
// long after the map (or the date) stops changing, so a pan, a pinch or a
// dragged slider asks NOAA once, not for every step on the way.
export const AUTO_DETAIL_DELAY_MS = 1000;

// How many recent detail replies the browser keeps, so panning back to an
// area already seen is instant and asks nobody.
export const DETAIL_CACHE_SIZE = 12;

// The pipeline's encoding (encode.py): code 0 = no data, 1..255 = AFAI scaled
// linearly between these values, clipped at the ends.
export const ENCODING: Encoding = { nodata: 0, first_code: 1, last_code: 255, afai_min: -0.002, afai_max: 0.004 };

export type Box = { west: number; south: number; east: number; north: number };

export type DetailFrame = {
  date: string; // YYYY-MM-DD, the 7-day composite's date
  width: number;
  height: number;
  bounds: Box; // outer edges of the image, degrees
  codes: Uint8Array; // one byte per pixel, rows north to south
  // USF density at 1 km (lib/density.ts): its own encoding (percent cover in
  // the AFAI fields), colored with the density scale. AFAI detail leaves these out.
  encoding?: Encoding;
  density?: true;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** One string per date and snapped box: the browser cache's key. */
export function detailKey(date: string, box: Box): string {
  return `${date}|${box.west},${box.south},${box.east},${box.north}`;
}

/**
 * The box to fetch for a map view: snapped outward to SNAP and clipped to the
 * region. Null if the view is outside the region or larger than MAX_SPAN.
 */
export function snapBox(view: Box): Box | null {
  const west = Math.max(REGION.west, Math.floor(view.west / SNAP) * SNAP);
  const south = Math.max(REGION.south, Math.floor(view.south / SNAP) * SNAP);
  const east = Math.min(REGION.east, Math.ceil(view.east / SNAP) * SNAP);
  const north = Math.min(REGION.north, Math.ceil(view.north / SNAP) * SNAP);
  if (east <= west || north <= south) return null;
  if (east - west > MAX_SPAN + 1e-9 || north - south > MAX_SPAN + 1e-9) return null;
  return { west, south, east, north };
}

/**
 * Check request parameters from the browser; returns the box or an error
 * message. Only dates in `allowedDates` (the site's daily frames) are
 * accepted, and numbers must be written the one way snapBox makes them, so
 * every cached reply has exactly one URL and NOAA isn't asked for anything else.
 */
export function parseRequest(params: URLSearchParams, allowedDates: readonly string[]): { date: string; box: Box } | { error: string } {
  const date = params.get("date") ?? "";
  if (!DATE.test(date) || !allowedDates.includes(date)) return { error: "date must be one of the map's daily frames" };
  const raw = ["west", "south", "east", "north"].map((k) => params.get(k) ?? "");
  const nums = raw.map(Number);
  if (nums.some((v, i) => raw[i] === "" || !Number.isFinite(v) || String(v) !== raw[i])) {
    return { error: "west, south, east and north must be plain numbers" };
  }
  const [west, south, east, north] = nums;
  const box = snapBox({ west, south, east, north });
  if (!box) return { error: `the area must be inside the map region and at most ${MAX_SPAN} degrees across` };
  // Only accept boxes already on the snap grid, so every cached reply has one URL.
  if (box.west !== west || box.south !== south || box.east !== east || box.north !== north) {
    return { error: "the area must be snapped to the 0.25 degree grid (use snapBox)" };
  }
  return { date, box };
}

/** The ERDDAP griddap query for every cell in a box on one date. */
export function erddapQuery(date: string, box: Box): string {
  const t = `${date}T12:00:00Z`;
  return `AFAI[(${t})][(${box.south}):1:(${box.north})][(${box.west}):1:(${box.east})]`;
}

type ErddapTable = { table: { columnNames: string[]; rows: (string | number | null)[][] } };

/**
 * Turn ERDDAP's JSON table (one row per cell) into a grid. Latitude and
 * longitude come back ascending; values are row-major by latitude.
 */
export function parseErddapJson(json: unknown): { lat: number[]; lon: number[]; afai: Float64Array } {
  const table = (json as ErddapTable)?.table;
  if (!table || !Array.isArray(table.rows)) throw new Error("Unexpected reply from ERDDAP");
  const names = table.columnNames;
  const iLat = names.indexOf("latitude");
  const iLon = names.indexOf("longitude");
  const iVal = names.indexOf("AFAI");
  if (iLat < 0 || iLon < 0 || iVal < 0) throw new Error("ERDDAP reply is missing columns");
  const lat = [...new Set(table.rows.map((r) => Number(r[iLat])))].sort((a, b) => a - b);
  const lon = [...new Set(table.rows.map((r) => Number(r[iLon])))].sort((a, b) => a - b);
  if (lat.length < 2 || lon.length < 2 || lat.length * lon.length !== table.rows.length) {
    throw new Error("ERDDAP reply isn't a full grid");
  }
  const latIndex = new Map(lat.map((v, i) => [v, i]));
  const lonIndex = new Map(lon.map((v, i) => [v, i]));
  const afai = new Float64Array(lat.length * lon.length).fill(NaN);
  for (const r of table.rows) {
    const v = r[iVal];
    if (v === null || v === undefined) continue;
    afai[latIndex.get(Number(r[iLat]))! * lon.length + lonIndex.get(Number(r[iLon]))!] = Number(v);
  }
  return { lat, lon, afai };
}

/** One AFAI value to its PNG code (same as encode.py). NaN → 0 (no data). */
export function encodeValue(v: number, enc: Encoding = ENCODING): number {
  if (!Number.isFinite(v)) return enc.nodata;
  const step = (enc.afai_max - enc.afai_min) / (enc.last_code - enc.first_code);
  const clipped = Math.min(enc.afai_max, Math.max(enc.afai_min, v));
  return enc.first_code + Math.round((clipped - enc.afai_min) / step);
}

function mercY(latDeg: number): number {
  return Math.log(Math.tan(Math.PI / 4 + (latDeg * Math.PI) / 360));
}

function latFromMercY(y: number): number {
  return ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;
}

/**
 * Resample rows to even Web Mercator spacing (north at the top) and encode,
 * as grid.py's to_mercator_rows does: each output row copies the nearest data
 * row, so no values are invented.
 */
export function toDetailFrame(date: string, lat: number[], lon: number[], afai: Float64Array): DetailFrame {
  const dlat = (lat[lat.length - 1] - lat[0]) / (lat.length - 1);
  const dlon = (lon[lon.length - 1] - lon[0]) / (lon.length - 1);
  const bounds = {
    west: lon[0] - dlon / 2,
    south: lat[0] - dlat / 2,
    east: lon[lon.length - 1] + dlon / 2,
    north: lat[lat.length - 1] + dlat / 2,
  };
  const yS = mercY(bounds.south);
  const yN = mercY(bounds.north);
  let minH = Infinity;
  for (const l of lat) minH = Math.min(minH, mercY(l + dlat / 2) - mercY(l - dlat / 2));
  const height = Math.ceil((yN - yS) / minH - 1e-9);
  const width = lon.length;
  const step = (yN - yS) / height;
  const codes = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) {
    const centre = latFromMercY(yN - (row + 0.5) * step);
    // Nearest data row (lat is ascending).
    let i = Math.round((centre - lat[0]) / dlat);
    i = Math.min(lat.length - 1, Math.max(0, i));
    for (let col = 0; col < width; col++) codes[row * width + col] = encodeValue(afai[i * width + col]);
  }
  return { date, width, height, bounds, codes };
}

/** Pack a frame for sending as JSON (codes as base64). */
export function packFrame(f: DetailFrame): { date: string; width: number; height: number; bounds: Box; codes: string } {
  let bin = "";
  for (let i = 0; i < f.codes.length; i++) bin += String.fromCharCode(f.codes[i]);
  return { date: f.date, width: f.width, height: f.height, bounds: f.bounds, codes: btoa(bin) };
}

/** Unpack what packFrame made, checking its shape. */
export function unpackFrame(p: { date: string; width: number; height: number; bounds: Box; codes: string }): DetailFrame {
  const okInt = (n: unknown) => Number.isInteger(n) && (n as number) > 0 && (n as number) <= 1000;
  const b = p?.bounds;
  if (!p || typeof p.codes !== "string" || !DATE.test(p.date) || !okInt(p.width) || !okInt(p.height) ||
      !b || ![b.west, b.south, b.east, b.north].every(Number.isFinite) || b.east <= b.west || b.north <= b.south) {
    throw new Error("Detail data has an unexpected shape");
  }
  const bin = atob(p.codes);
  if (bin.length !== p.width * p.height) throw new Error("Detail data has the wrong size");
  const codes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) codes[i] = bin.charCodeAt(i);
  return { date: p.date, width: p.width, height: p.height, bounds: p.bounds, codes };
}
