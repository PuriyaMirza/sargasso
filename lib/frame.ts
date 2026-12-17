// Helpers for reading the daily "data PNG" in the browser.
// Pure functions with no browser APIs, so `npm test` can check them with Node.
// The pipeline that writes the PNG is pipeline/src/sargasso_pipeline/.

/** The shape of public/data/latest.json (written by pipeline/output.py). */
export type Latest = {
  data_date: string; // YYYY-MM-DD
  time: string;
  composite: string;
  dataset_id: string;
  server: string;
  variable: string;
  index: string;
  image: string; // e.g. "daily/2026-11-26.png", relative to /data/
  width: number;
  height: number;
  data_fraction: number;
  bounds: { west: number; south: number; east: number; north: number };
  rows: string;
  encoding: Encoding;
  levels: {
    names: string[];
    breaks_afai: number[] | null;
    breaks_code: number[] | null;
    status: string;
  };
  daily_frames: string[];
};

/** What the map needs to draw one frame: a data PNG and where it goes. */
export type FrameRef = {
  url: string; // e.g. "/data/daily/2026-11-26.png"
  width: number;
  height: number;
  bounds: { west: number; south: number; east: number; north: number };
  encoding: Encoding;
  // When set, pixels are colored by how far they rise above this baseline
  // image (same size and encoding), with `anomalyMax` at the top of the scale.
  baseline?: { url: string; anomalyMax: number };
  // USF's weekly density: codes are percent cover (encoding.afai_min/max hold
  // 0 and the top of the range), colored on a square-root scale.
  density?: true;
};

/** The shape of public/data/density.json (written by pipeline/density.py). */
export type Density = {
  start: string; // YYYY-MM-DD, first day of the 7-day window
  end: string;
  same_dates: boolean; // false if USF's regions were on different weeks
  source: string;
  source_url: string;
  values: string;
  image: string; // "density.png", relative to /data/
  width: number;
  height: number;
  bounds: { west: number; south: number; east: number; north: number };
  rows: string;
  encoding: { nodata: number; first_code: number; last_code: number; cover_min: number; cover_max: number };
  regions: Record<string, { bounds: [number, number, number, number]; start: string; end: string }>;
  // USF's 1 km pixels as 2 x 2 degree tiles, for zoomed-in views (lib/density.ts).
  fine?: {
    dir: string; // e.g. "density-1km/2026-12-02", relative to /data/
    tile_deg: number;
    pixels_per_degree: number;
    rows: string;
    encoding: { nodata: number; first_code: number; last_code: number; cover_min: number; cover_max: number };
    tiles: string[]; // e.g. "16N60W": south-west corner
  };
};

/** The USF density frame. Its encoding reuses the AFAI fields for percent cover. */
export function densityFrame(d: Density): FrameRef {
  const e = d.encoding;
  return {
    url: `/data/${d.image}?v=${d.end}`, // a new week gets a new URL, so no cached old picture
    width: d.width,
    height: d.height,
    bounds: d.bounds,
    encoding: { nodata: e.nodata, first_code: e.first_code, last_code: e.last_code, afai_min: e.cover_min, afai_max: e.cover_max },
    density: true,
  };
}

/**
 * Where a density code sits on the scale (0 to 1), or null for no data.
 * Zero cover is the bottom (calm sea-blue). Any cover starts at 0.2, past the
 * blue stops, so a faint streak never looks like empty water; above that the
 * scale follows the square root, because most cells are well under a tenth
 * of the top (median 0.008% of 0.1%, on 2 Dec 2026).
 */
export function densityPosition(code: number, enc: Encoding, top = DENSITY_TOP): number | null {
  const value = decode(code, enc);
  if (value === null) return null;
  if (value <= 0) return 0;
  return DENSITY_FLOOR + (1 - DENSITY_FLOOR) * Math.sqrt(Math.min(1, value / top));
}
export const DENSITY_FLOOR = 0.2;
// The top of the density color scale, percent cover. The 5 km map stores
// 0-0.1 (density.py's ENCODE_MAX); the 1 km tiles store 0-0.4 but use the
// same scale, so colors don't jump when the map sharpens.
export const DENSITY_TOP = 0.1;

/** Lookup table for the density frame (code 0, no data, is transparent). */
export function buildDensityLut(enc: Encoding, top = DENSITY_TOP): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256 * 4);
  for (let code = enc.first_code; code <= enc.last_code; code++) {
    const t = densityPosition(code, enc, top);
    if (t === null) continue;
    const [r, g, b] = colorAt(t);
    lut.set([r, g, b, 255], code * 4);
  }
  return lut;
}

/** "2026-11-26", "2026-12-02" → "26 November – 2 December 2026". */
export function formatDateRange(start: string, end: string): string {
  const [ys, ms, ds] = start.split("-").map(Number);
  const [ye, me, de] = end.split("-").map(Number);
  if (ys !== ye) return `${formatDataDate(start)} – ${formatDataDate(end)}`;
  if (ms !== me) return `${ds} ${MONTHS[ms - 1]} – ${de} ${MONTHS[me - 1]} ${ye}`;
  return `${ds}–${de} ${MONTHS[me - 1]} ${ye}`;
}

/** The shape of public/data/monthly.json (written by pipeline/monthly.py). */
export type Monthly = {
  index: string;
  composite: string;
  stride: number;
  width: number;
  height: number;
  bounds: { west: number; south: number; east: number; north: number };
  encoding: Encoding;
  regions: { id: string; name: string }[];
  months: MonthRecord[];
  baseline?: { image: string; what: string; anomaly_max: number; anomaly_percentile: number };
};

export type MonthRecord =
  | { month: string; missing: true }
  | {
      month: string; // YYYY-MM
      missing?: false;
      frames: number;
      data_fraction: number;
      regions?: Record<string, { index: number | null; data_fraction: number }>; // filled once the backfill finishes
    };

/** The frame shown by the "Now" view. */
export function latestFrame(latest: Latest): FrameRef {
  return { url: `/data/${latest.image}`, width: latest.width, height: latest.height, bounds: latest.bounds, encoding: latest.encoding };
}

/** One of the rolling daily frames. All share the latest frame's size and bounds. */
export function dailyFrame(latest: Latest, date: string): FrameRef {
  return { ...latestFrame(latest), url: `/data/daily/${date}.png` };
}

/** One month of the history. */
export function monthlyFrame(monthly: Monthly, month: string): FrameRef {
  const frame: FrameRef = { url: `/data/monthly/${month}.png`, width: monthly.width, height: monthly.height, bounds: monthly.bounds, encoding: monthly.encoding };
  if (monthly.baseline) {
    frame.baseline = { url: `/data/${monthly.baseline.image}`, anomalyMax: monthly.baseline.anomaly_max };
  }
  return frame;
}

/**
 * How far a pixel rises above its baseline, as a scale position from 0
 * (at or below its usual level) to 1 (anomalyMax or more). Null for no data.
 */
export function anomalyPosition(code: number, baseCode: number, enc: Encoding, anomalyMax: number): number | null {
  const value = decode(code, enc);
  const base = decode(baseCode, enc);
  if (value === null || base === null) return null;
  return Math.min(1, Math.max(0, (value - base) / anomalyMax));
}

/** Color a month's codes by how far each pixel rises above the baseline. */
export function colorizeAnomaly(codes: Uint8Array, baseCodes: Uint8Array, enc: Encoding, anomalyMax: number): Uint8ClampedArray {
  // Every (code, baseline code) pair maps to one color; build them as needed.
  const rgba = new Uint8ClampedArray(codes.length * 4);
  const memo = new Map<number, RGB | null>();
  for (let i = 0; i < codes.length; i++) {
    const key = codes[i] * 256 + baseCodes[i];
    let color = memo.get(key);
    if (color === undefined) {
      const t = anomalyPosition(codes[i], baseCodes[i], enc, anomalyMax);
      color = t === null ? null : colorAt(t);
      memo.set(key, color);
    }
    if (color) rgba.set([color[0], color[1], color[2], 255], i * 4);
  }
  return rgba;
}

/** "2025-06" → "June 2025". */
export function formatMonth(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
  "September", "October", "November", "December"];

export type Encoding = {
  nodata: number;
  first_code: number;
  last_code: number;
  afai_min: number;
  afai_max: number;
};

type RGB = [number, number, number];

/** Web Mercator y (in radians) for a latitude in degrees. Same formula as grid.py. */
export function mercatorY(latDeg: number): number {
  const lat = (latDeg * Math.PI) / 180;
  return Math.log(Math.tan(Math.PI / 4 + lat / 2));
}

/**
 * Which PNG pixel covers a point, or null if the point is outside the image.
 * Columns are evenly spaced in longitude; rows are evenly spaced in Web
 * Mercator, with north at the top (see grid.py's to_mercator_rows).
 */
export function pixelAt(latest: Pick<FrameRef, "bounds" | "width" | "height">, lng: number, lat: number): { x: number; y: number } | null {
  const { west, east, south, north } = latest.bounds;
  if (lng < west || lng >= east || lat <= south || lat > north) return null;
  const x = Math.floor(((lng - west) / (east - west)) * latest.width);
  const top = mercatorY(north);
  const bottom = mercatorY(south);
  const y = Math.floor(((top - mercatorY(lat)) / (top - bottom)) * latest.height);
  return { x: Math.min(x, latest.width - 1), y: Math.min(y, latest.height - 1) };
}

/** A PNG code back to the AFAI value, or null for "no data". Same as encode.py's decode. */
export function decode(code: number, enc: Encoding): number | null {
  if (code === enc.nodata) return null;
  const step = (enc.afai_max - enc.afai_min) / (enc.last_code - enc.first_code);
  return enc.afai_min + (code - enc.first_code) * step;
}

/** Where a code sits on the legend: 0 at the bottom of the scale, 1 at the top. */
export function scalePosition(code: number, enc: Encoding): number | null {
  if (code === enc.nodata) return null;
  return (code - enc.first_code) / (enc.last_code - enc.first_code);
}

// The level scale (owner's v3 look from the Figma mockup, 2026-12-17): a
// light sea-blue for calm water, then teal, green, gold, amber and a pale
// cream, lighter at every step so it still reads in grayscale and for
// color-blind viewers. The stops sit at the Figma band edges. It's a
// continuous display stretch over the data's own range, not level classes.
export const SCALE_STOPS: [number, RGB][] = [
  [0, [0x2e, 0x6f, 0x93]], // sea-blue: calm water
  [0.08, [0x2f, 0x86, 0xa0]],
  [0.14, [0x34, 0x9b, 0x9f]], // teal
  [0.2, [0x4c, 0xaf, 0x93]],
  [0.3, [0x82, 0xc0, 0x7f]], // green
  [0.38, [0xbc, 0xcb, 0x6c]],
  [0.54, [0xe4, 0xd0, 0x64]], // gold
  [0.7, [0xfd, 0xd4, 0x7c]], // amber (Figma had #e6c45a, #f49c4c; nudged so each step is lighter)
  [0.86, [0xfd, 0xe7, 0xad]], // pale cream
  [1, [0xfe, 0xf4, 0xd8]],
];

/** Cloud, sun glint and other gaps inside the product's coverage: a charcoal
 * a step lighter than land and outside-coverage, and below the scale. */
export const GAP_RGB: RGB = [0x22, 0x24, 0x27];

/** Paint transparent (no data) pixels GAP_RGB where `inside` is set. */
export function paintGaps(rgba: Uint8ClampedArray, inside: Uint8Array): Uint8ClampedArray {
  for (let i = 0; i < inside.length; i++) {
    if (!inside[i] || rgba[i * 4 + 3] !== 0) continue;
    rgba.set([GAP_RGB[0], GAP_RGB[1], GAP_RGB[2], 255], i * 4);
  }
  return rgba;
}

// Smoothing before coloring (owner's choice "C"): a gentle Gaussian blur, in
// pixels, so the map reads as a field instead of blocks. The full-detail view
// isn't smoothed.
export const SMOOTH_SIGMA_DAILY = 1.0;
export const SMOOTH_SIGMA_MONTHLY = 1.2;
// The top of History's scale with smoothing: the 99.5th percentile of the
// smoothed excess is about 1.1 times the raw 98th percentile (anomaly_max),
// measured on every 6th month, 2026-12-01. So only the brightest half percent
// of smoothed values reach the top color, as in the owner's mockup.
export const SMOOTH_ANOMALY_GAIN = 1.1;

/**
 * Blur a frame's codes with a Gaussian (sigma in pixels), ignoring no-data
 * pixels and keeping them no data, so cloud edges don't darken the sea.
 */
export function smoothCodes(codes: Uint8Array, width: number, height: number, sigma: number, nodata = 0): Uint8Array {
  const { v, w } = gaussianSums(codes, width, height, sigma, nodata);
  const out = new Uint8Array(codes.length);
  for (let i = 0; i < out.length; i++) out[i] = codes[i] === nodata ? nodata : Math.max(1, Math.min(255, Math.round(v[i] / w[i])));
  return out;
}

/** Gaussian-blurred sums of the data values (v) and of the data mask (w). */
function gaussianSums(codes: Uint8Array, width: number, height: number, sigma: number, nodata: number) {
  const r = Math.ceil(2.5 * sigma);
  const kernel: number[] = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) { const k = Math.exp(-(i * i) / (2 * sigma * sigma)); kernel.push(k); sum += k; }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum;
  const n = width * height;
  const val = new Float32Array(n), wgt = new Float32Array(n);
  for (let i = 0; i < n; i++) if (codes[i] !== nodata) { val[i] = codes[i]; wgt[i] = 1; }
  // One pass along rows, then one along columns (a 2-D Gaussian is separable).
  const pass = (src: Float32Array, horizontal: boolean) => {
    const out = new Float32Array(n);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let acc = 0;
        for (let k = -r; k <= r; k++) {
          const xx = horizontal ? x + k : x, yy = horizontal ? y : y + k;
          if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
          acc += src[yy * width + xx] * kernel[k + r];
        }
        out[y * width + x] = acc;
      }
    }
    return out;
  };
  return { v: pass(pass(val, true), false), w: pass(pass(wgt, true), false) };
}

// Small-gap filling (owner's pick from the no-data mockups, 2026-12-16): a no-data pixel takes a
// weighted average of the readings around it when at least GAP_FILL_MIN_WEIGHT
// of a Gaussian (GAP_FILL_SIGMA px) around it has data. That closes holes up to
// about 4 px across (single cloud pixels, broken cumulus) and leaves larger
// cloud areas as no data; their edges shrink by about 1 px.
export const GAP_FILL_SIGMA = 2.0;
export const GAP_FILL_MIN_WEIGHT = 0.35;

/** Fill small no-data holes from their neighbours; larger gaps stay no data. */
export function fillSmallGaps(codes: Uint8Array, width: number, height: number, nodata = 0,
  sigma = GAP_FILL_SIGMA, minWeight = GAP_FILL_MIN_WEIGHT): Uint8Array {
  const { v, w } = gaussianSums(codes, width, height, sigma, nodata);
  const out = new Uint8Array(codes);
  for (let i = 0; i < out.length; i++) {
    if (codes[i] === nodata && w[i] >= minWeight) out[i] = Math.max(1, Math.min(255, Math.round(v[i] / w[i])));
  }
  return out;
}

/** The scale's color at position t (0 to 1), blending between stops. */
export function colorAt(t: number): RGB {
  const clamped = Math.min(1, Math.max(0, t));
  for (let i = 1; i < SCALE_STOPS.length; i++) {
    const [t1, c1] = SCALE_STOPS[i];
    if (clamped <= t1) {
      const [t0, c0] = SCALE_STOPS[i - 1];
      const f = (clamped - t0) / (t1 - t0);
      return [0, 1, 2].map((k) => Math.round(c0[k] + (c1[k] - c0[k]) * f)) as RGB;
    }
  }
  return SCALE_STOPS[SCALE_STOPS.length - 1][1];
}

/** CSS gradient for the legend bar, built from the same stops as the map. */
export function legendGradient(): string {
  const parts = SCALE_STOPS.map(([t, c]) => `rgb(${c.join(" ")}) ${Math.round(t * 100)}%`);
  return `linear-gradient(to right, ${parts.join(", ")})`;
}

/** Lookup table: 256 RGBA entries, one per PNG code. Code 0 (no data) is transparent. */
export function buildLut(enc: Encoding): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256 * 4);
  for (let code = 0; code < 256; code++) {
    const t = scalePosition(code, enc);
    if (t === null || code < enc.first_code || code > enc.last_code) continue; // stays transparent
    const [r, g, b] = colorAt(t);
    lut.set([r, g, b, 255], code * 4);
  }
  return lut;
}

/** Color an image's codes with the lookup table. `codes` has one byte per pixel. */
export function colorize(codes: Uint8Array, lut: Uint8ClampedArray): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(codes.length * 4);
  for (let i = 0; i < codes.length; i++) {
    const at = codes[i] * 4;
    rgba[i * 4] = lut[at];
    rgba[i * 4 + 1] = lut[at + 1];
    rgba[i * 4 + 2] = lut[at + 2];
    rgba[i * 4 + 3] = lut[at + 3];
  }
  return rgba;
}

/** Relative luminance (WCAG) of an sRGB color, 0 (black) to 1 (white). */
export function luminance([r, g, b]: RGB): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** "2026-11-26" → "26 November 2026" (read as a calendar date, not a local time). */
export function formatDataDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** One number per month for the almanac grid: the mean of its regions' indexes, or null. */
export function monthScore(record: MonthRecord): number | null {
  if (record.missing) return null;
  const values = Object.values(record.regions ?? {}).map((r) => r.index).filter((v): v is number => v !== null);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

/** The shape of public/data/coastal.json (written by pipeline/coastal.py). */
export type Coastal = {
  date: string; // YYYY-MM-DD, NOAA's report date
  source: string;
  source_url: string;
  image: string; // e.g. "coastal-risk.geojson", relative to /data/
  note: string;
  stretches: { low: number; warning: number; medium: number; high: number; no_data?: number };
};

// Coastal risk line colors, shared by the map and its legend: warning,
// medium, high. They get lighter (and the lines wider) as risk rises, so the
// levels read in grayscale too; the top two reuse the level scale's brass and
// gold, because this is sargassum data.
export const RISK_COLORS: Record<1 | 2 | 3, string> = { 1: "#a39b8c", 2: "#a8845a", 3: "#f2d080" };
