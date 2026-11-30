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
};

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

// The level scale (docs/PLAN.md, Design): from deep navy water, through dim
// stone and brass, to a bright gold. Each stop is lighter than the one before,
// so the scale reads in grayscale and for color-blind viewers. The lowest
// third stays dark navy, so calm ocean reads as water (owner's choice,
// 2026-11-30) and only higher values stand out. It's a continuous display
// stretch over the data's own range (AFAI -0.002 to 0.004), not level classes.
export const SCALE_STOPS: [number, RGB][] = [
  [0, [0x0b, 0x0d, 0x2e]], // deep navy: calm water
  [0.3, [0x15, 0x18, 0x3c]], // still navy, a little lighter
  [0.55, [0x6b, 0x64, 0x58]], // dim stone
  [0.8, [0xa8, 0x84, 0x5a]], // brass
  [1, [0xf2, 0xd0, 0x80]], // bright gold
];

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
