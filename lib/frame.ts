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
 * A day or month of percent cover (pipeline history.py). Same size and
 * bounds as density.png; its own encoding, since density.png can lag a week
 * behind on an older one.
 */
export function coverFrame(d: Density, url: string, e: Density["encoding"]): FrameRef {
  return {
    ...densityFrame(d),
    url,
    encoding: { nodata: e.nodata, first_code: e.first_code, last_code: e.last_code, afai_min: e.cover_min, afai_max: e.cover_max },
  };
}

/**
 * Where a density code sits on the scale (0 to 1), or null for no data.
 * USF's own weekly scale (owner, 2026-12-18): linear from 0 to 0.4% cover,
 * the top of USF's color bar. Thin scatter stays dark, as it does on USF's
 * images, so the map doesn't make a mostly empty sea look covered. (Before:
 * a jump at zero and a square root up to 0.1%, which made 0.01% look
 * half-way up.)
 */
export function densityPosition(code: number, enc: Encoding, top = DENSITY_TOP): number | null {
  const value = decode(code, enc);
  if (value === null) return null;
  return Math.min(1, Math.max(0, value / top));
}
// The top of the density color scale, percent cover: USF's ">0.4". The 5 km
// map and the 1 km tiles both store 0-0.4, so colors don't jump when the map
// sharpens (5 km cells are averages, so they rarely reach the top).
export const DENSITY_TOP = 0.4;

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
      combined?: { index: number | null; data_fraction: number }; // Caribbean + Central West Atlantic as one area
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

// Where the color scale leaves deep navy (owner, 2026-12-17). Values at or
// below this read as plain water; about four fifths of the sea sits here (the
// whole map's median AFAI on 16 Dec 2026 was -0.0014). Fixed, not per frame,
// so a color means the same value on every date.
export const WATER_AFAI = -0.0012;

/**
 * Where a code sits on the legend: 0 at the bottom of the scale, 1 at the top.
 * Above WATER_AFAI the scale follows the square root, so faint wisps show as
 * purple and magenta instead of near-navy (owner, 2026-12-17).
 */
export function scalePosition(code: number, enc: Encoding): number | null {
  const value = decode(code, enc);
  if (value === null) return null;
  const x = (value - WATER_AFAI) / (enc.afai_max - WATER_AFAI);
  return Math.sqrt(Math.min(1, Math.max(0, x)));
}

// The level scale (docs/PLAN.md, Design; owner's choice "C", 2026-12-01, kept
// for the v3 look after trying other palettes, 2026-12-17):
// deep navy water, then purple, magenta, coral and a pale yellow, lighter at
// every step so it still reads in grayscale and for color-blind viewers. The
// lowest fifth stays navy so calm ocean looks like water. It's a continuous
// display stretch over the data's own range, not level classes.
export const SCALE_STOPS: [number, RGB][] = [
  [0, [0x0b, 0x0d, 0x2e]], // deep navy: calm water
  [0.2, [0x1b, 0x18, 0x47]], // navy turning purple
  [0.38, [0x3b, 0x1c, 0x6e]], // purple
  [0.54, [0x8c, 0x29, 0x81]], // magenta
  [0.7, [0xde, 0x49, 0x68]], // rose
  [0.86, [0xfe, 0x9f, 0x6d]], // coral
  [1, [0xfc, 0xfd, 0xbf]], // pale yellow
];

// Clouds (owner's ask, 2026-12-17): cloud and glint gaps inside the coverage
// are drawn as soft, wispy white over a muted sea-gray, so they read as weather,
// not data. Edges fade over a few pixels and a smooth noise, fixed to the map
// (lon/lat), varies the opacity, so the texture doesn't move between dates.
// The noise is coarse (features about 40 to 300 km), never pixel speckle.
export const CLOUD_RGB: RGB = [0xe8, 0xee, 0xf3];
export const CLOUD_MAX_ALPHA = 0.92;
/** Under the clouds: a muted sea-gray, so thin cloud and soft edges read as
 * haze over the sea, not as a dark rim. */
export const CLOUD_BASE_RGB: RGB = [0x5a, 0x6e, 0x7a];
export const CLOUD_EDGE_SIGMA = 3.5;
/** The most a cloud's feathered edge veils the sea next to it. */
export const CLOUD_VEIL_ALPHA = 0.6;

function hash2(x: number, y: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x: number, y: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10), sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = hash2(x0, y0), b = hash2(x0 + 1, y0), c = hash2(x0, y0 + 1), d = hash2(x0 + 1, y0 + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Fractal noise, 0 to 1, smooth at the scale of `x`, `y`. */
function fbm(x: number, y: number, octaves = 5): number {
  let sum = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x, y);
    norm += amp;
    x = x * 2.03 + 17.1; y = y * 2.03 + 3.7;
    amp *= 0.5;
  }
  return sum / norm;
}

/** Cloud opacity at a place (0 to 1, before the edge fade): wispy, stretched east-west. */
export function cloudDensity(lon: number, lat: number): number {
  const x = lon / 3.2, y = lat / 1.6;
  // A little domain warping turns round blobs into streaks.
  const wx = x + 0.9 * fbm(x + 5.2, y + 1.3, 3), wy = y + 0.9 * fbm(x + 1.7, y + 9.2, 3);
  const n = fbm(wx, wy);
  // fbm sits mostly between 0.28 and 0.73; stretch that to 0..1 for contrast.
  return Math.min(1, Math.max(0, (n - 0.28) / 0.45));
}

/** Finer noise (features about 10 to 40 km) that makes cloud edges ragged. */
export function cloudEdgeNoise(lon: number, lat: number): number {
  const n = fbm(lon / 0.45 + 31.7, lat / 0.32 + 12.9, 3);
  return Math.min(1, Math.max(0, (n - 0.25) / 0.5));
}

// The texture sampled every CLOUD_STEP pixels and smoothly upsampled: its
// features are 40 km or more and a pixel is about 5 km, so nothing visible is
// lost. Cached per grid, since it depends only on the place, not the date.
const CLOUD_STEP = 4;
const EDGE_STEP = 2;
type Field = { cols: number; step: number; field: Float32Array };
const cloudFields = new Map<string, Field>();

/** A noise sampled every `step` pixels over a grid, cached per grid. */
function sampledField(grid: Pick<FrameRef, "bounds" | "width" | "height">, step: number,
  noise: (lon: number, lat: number) => number, name: string): Field {
  const { width, height, bounds } = grid;
  const key = `${name}:${width}x${height}@${bounds.west},${bounds.south},${bounds.east},${bounds.north}`;
  let entry = cloudFields.get(key);
  if (entry) return entry;
  const cols = Math.ceil(width / step) + 2, rows = Math.ceil(height / step) + 2;
  const field = new Float32Array(cols * rows);
  const top = mercatorY(bounds.north), bottom = mercatorY(bounds.south);
  for (let r = 0; r < rows; r++) {
    const m = top - ((r * step + 0.5) / height) * (top - bottom);
    const lat = (Math.atan(Math.sinh(m)) * 180) / Math.PI;
    for (let c = 0; c < cols; c++) {
      const lon = bounds.west + ((c * step + 0.5) / width) * (bounds.east - bounds.west);
      field[r * cols + c] = noise(lon, lat);
    }
  }
  entry = { cols, step, field };
  cloudFields.set(key, entry);
  return entry;
}

/** Bilinear lookup of a sampled field at pixel (x, y). */
function sampleAt(f: Field, x: number, y: number): number {
  const fx = x / f.step, fy = y / f.step;
  const c0 = Math.floor(fx), r0 = Math.floor(fy), tx = fx - c0, ty = fy - r0;
  const k = r0 * f.cols + c0, v = f.field;
  return (v[k] * (1 - tx) + v[k + 1] * tx) * (1 - ty) + (v[k + f.cols] * (1 - tx) + v[k + f.cols + 1] * tx) * ty;
}

const smooth01 = (t: number) => { const e = Math.min(1, Math.max(0, t)); return e * e * (3 - 2 * e); };

/**
 * Paint the gaps inside the coverage as clouds: white (CLOUD_RGB) over a
 * sea-gray base (CLOUD_BASE_RGB), with a wispy texture. The edges are
 * feathered: a finer noise moves the fade line in and out, so a cloud's edge
 * breaks into wisps that veil the sea beside it (up to CLOUD_VEIL_ALPHA, a few
 * pixels out), as a real cloud would. Only gaps where `inside` is set; leave
 * the coastal strip out of `inside`, or every coast grows a cloud.
 */
export function paintClouds(rgba: Uint8ClampedArray, inside: Uint8Array,
  grid: Pick<FrameRef, "bounds" | "width" | "height">): Uint8ClampedArray {
  const { width, height } = grid;
  const gap = new Uint8Array(width * height);
  let any = false;
  for (let i = 0; i < gap.length; i++) if (inside[i] && rgba[i * 4 + 3] === 0) { gap[i] = 1; any = true; }
  if (!any) return rgba;
  // Share of gap pixels in a Gaussian around each pixel: 1 deep inside a
  // cloud, about 0.5 at its edge, falling to 0 several pixels out.
  const { w } = gaussianSums(gap, width, height, CLOUD_EDGE_SIGMA, 0, false);
  // Small or edge gaps start from the sea colour around them (7x7 average of
  // readings), so thin cloud there reads as a veil, not a gray speck; deep in
  // a cloud the base is CLOUD_BASE_RGB.
  const base = new Uint8ClampedArray(rgba.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!gap[i]) continue;
      let sr = 0, sg = 0, sb = 0, cnt = 0;
      if (w[i] < 0.8) {
        for (let yy = Math.max(0, y - 3); yy <= Math.min(height - 1, y + 3); yy++) {
          for (let xx = Math.max(0, x - 3); xx <= Math.min(width - 1, x + 3); xx++) {
            const j = yy * width + xx;
            if (gap[j] || rgba[j * 4 + 3] === 0) continue;
            sr += rgba[j * 4]; sg += rgba[j * 4 + 1]; sb += rgba[j * 4 + 2]; cnt++;
          }
        }
      }
      const k = cnt ? smooth01((w[i] - 0.3) / 0.5) : 1;
      base[i * 4] = cnt ? sr / cnt + (CLOUD_BASE_RGB[0] - sr / cnt) * k : CLOUD_BASE_RGB[0];
      base[i * 4 + 1] = cnt ? sg / cnt + (CLOUD_BASE_RGB[1] - sg / cnt) * k : CLOUD_BASE_RGB[1];
      base[i * 4 + 2] = cnt ? sb / cnt + (CLOUD_BASE_RGB[2] - sb / cnt) * k : CLOUD_BASE_RGB[2];
    }
  }
  const body = sampledField(grid, CLOUD_STEP, cloudDensity, "body");
  const rag = sampledField(grid, EDGE_STEP, cloudEdgeNoise, "edge");
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (w[i] < 0.02) continue; // far from any cloud
      if (!gap[i] && rgba[i * 4 + 3] === 0) continue; // outside the coverage
      const d = sampleAt(body, x, y), r = sampleAt(rag, x, y);
      // One smooth opacity for gaps and sea alike (so lone readings inside a
      // cloud don't poke through as dots). The edge noise moves the fade line
      // in and out by a few pixels, so edges break into wisps.
      // w is about 0.5 at a gap edge; the noise shifts it by up to ±0.2, so the
      // fade line moves a few pixels in or out along the edge.
      const t = w[i] + 0.4 * (r - 0.5);
      // Fade from nothing (t = 0.12, a few pixels out) to full (t = 0.72, inside);
      // the body texture keeps even the thickest cloud a little uneven.
      let a = CLOUD_MAX_ALPHA * (0.55 + 0.45 * d) * smooth01((t - 0.12) / 0.6);
      if (gap[i]) {
        rgba.set([base[i * 4], base[i * 4 + 1], base[i * 4 + 2], 255], i * 4);
        a = Math.max(a, 0.45 * smooth01(w[i] / 0.6)); // a gap always shows some veil
      } else {
        // Sea at the edge gets at most a CLOUD_VEIL_ALPHA veil; sea well inside a
        // cloud (w over about 0.6) gets the full cloud, so it can't show as a dot.
        a = Math.min(a, Math.max(CLOUD_VEIL_ALPHA, a * w[i] * 1.6));
      }
      for (let c = 0; c < 3; c++) rgba[i * 4 + c] = Math.round(rgba[i * 4 + c] + (CLOUD_RGB[c] - rgba[i * 4 + c]) * a);
    }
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
function gaussianSums(codes: Uint8Array, width: number, height: number, sigma: number, nodata: number, values = true) {
  const r = Math.ceil(2.5 * sigma);
  const kernel: number[] = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) { const k = Math.exp(-(i * i) / (2 * sigma * sigma)); kernel.push(k); sum += k; }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum;
  const n = width * height;
  const val = new Float32Array(n), wgt = new Float32Array(n);
  for (let i = 0; i < n; i++) if (codes[i] !== nodata) { val[i] = codes[i]; wgt[i] = 1; }
  // One pass along rows, then one along columns (a 2-D Gaussian is separable).
  // Taps that fall off the image are skipped, as before; the range is clamped
  // once per pixel instead of tested per tap.
  const kern = Float32Array.from(kernel);
  const pass = (src: Float32Array, horizontal: boolean) => {
    const out = new Float32Array(n);
    const len = horizontal ? width : height, lines = horizontal ? height : width;
    const step = horizontal ? 1 : width, lineStep = horizontal ? width : 1;
    for (let l = 0; l < lines; l++) {
      const base = l * lineStep;
      for (let p = 0; p < len; p++) {
        const k0 = p - r < 0 ? r - p : 0, k1 = p + r >= len ? r + len - 1 - p : 2 * r;
        let acc = 0;
        let at = base + (p - r + k0) * step;
        for (let k = k0; k <= k1; k++, at += step) acc += src[at] * kern[k];
        out[base + p * step] = acc;
      }
    }
    return out;
  };
  return { v: values ? pass(pass(val, true), false) : val, w: pass(pass(wgt, true), false) };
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

/** One number per month for the almanac grid: the Caribbean and Central West Atlantic
 *  scored as one area (pipeline regions.py, combined_index), or null. */
export function monthScore(record: MonthRecord): number | null {
  return record.missing ? null : record.combined?.index ?? null;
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
// levels read in grayscale too. They are their own colors, not the level
// scale's.
// Sargassum's own colors on a beach (owner, 2026-12-18): medium is a dark
// olive brown, high a bright golden amber, far apart in lightness so the
// two levels read apart, and more orange than the map scale's pale yellow.
export const RISK_COLORS: Record<1 | 2 | 3, string> = { 1: "#a39b8c", 2: "#7a6326", 3: "#f0a830" };
