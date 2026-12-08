// Detailed coastline tiles (docs/DECISIONS.md, 2026-12-08). Zoomed out, the
// map draws Natural Earth 1:10m land (public/data/land.geojson, 48 KB). From
// DETAIL_MIN_ZOOM up (about 1 km a screen pixel) it swaps in GSHHG "high"
// (about 200 m), cut into CELL-degree tiles so a phone only downloads the few
// in view. `npm run land-detail` builds the tiles with these helpers.
//
// Pure helpers, no browser APIs, so `npm test` can check them.

export const DETAIL_MIN_ZOOM = 7;
export const CELL = 2; // degrees
export const GRID = { west: -100, south: -2, east: -36, north: 40 }; // same box as land.geojson
// Fill polygons reach this far past their tile, so neighbouring tiles overlap
// and no hairline seam shows. Coast lines are cut exactly at the tile edge.
export const FILL_PAD = 0.01; // degrees

export type Pt = [number, number]; // [lon, lat]
export type Box = { west: number; south: number; east: number; north: number };

/** Tile id from its south-west corner, e.g. "-88_20". */
export const cellId = (lon: number, lat: number) => `${lon}_${lat}`;

export function cellBox(id: string): Box {
  const [west, south] = id.split("_").map(Number);
  return { west, south, east: west + CELL, north: south + CELL };
}

/** Ids of every grid tile that touches the view, west to east within each row, south to north. */
export function cellsInView(view: Box): string[] {
  const w = Math.max(view.west, GRID.west);
  const e = Math.min(view.east, GRID.east);
  const s = Math.max(view.south, GRID.south);
  const n = Math.min(view.north, GRID.north);
  if (w >= e || s >= n) return [];
  const ids: string[] = [];
  const x0 = GRID.west + Math.floor((w - GRID.west) / CELL) * CELL;
  const y0 = GRID.south + Math.floor((s - GRID.south) / CELL) * CELL;
  for (let lat = y0; lat < n && lat < GRID.north; lat += CELL) {
    for (let lon = x0; lon < e && lon < GRID.east; lon += CELL) ids.push(cellId(lon, lat));
  }
  return ids;
}

/** Every tile of the grid. */
export function allCells(): string[] {
  return cellsInView(GRID);
}

const boxOf = (ring: Pt[]): Box => {
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  for (const [x, y] of ring) {
    if (x < west) west = x;
    if (x > east) east = x;
    if (y < south) south = y;
    if (y > north) north = y;
  }
  return { west, south, east, north };
};

export const boxesTouch = (a: Box, b: Box) => a.west <= b.east && a.east >= b.west && a.south <= b.north && a.north >= b.south;

/**
 * A closed ring clipped to a box (Sutherland–Hodgman). Returns a closed ring,
 * or null if nothing is left. Where land crosses the box edge, the result runs
 * along the edge; that's fine for a fill.
 */
export function clipRing(ring: Pt[], box: Box): Pt[] | null {
  let pts = ring.slice(0, ring.length - 1); // drop the closing point
  const edges: [(p: Pt) => boolean, (a: Pt, b: Pt) => Pt][] = [
    [(p) => p[0] >= box.west, (a, b) => at(a, b, (box.west - a[0]) / (b[0] - a[0]))],
    [(p) => p[0] <= box.east, (a, b) => at(a, b, (box.east - a[0]) / (b[0] - a[0]))],
    [(p) => p[1] >= box.south, (a, b) => at(a, b, (box.south - a[1]) / (b[1] - a[1]))],
    [(p) => p[1] <= box.north, (a, b) => at(a, b, (box.north - a[1]) / (b[1] - a[1]))],
  ];
  for (const [inside, cross] of edges) {
    if (pts.length === 0) break;
    const out: Pt[] = [];
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i];
      const prev = pts[(i + pts.length - 1) % pts.length];
      const ci = inside(cur);
      const pi = inside(prev);
      if (ci) {
        if (!pi) out.push(cross(prev, cur));
        out.push(cur);
      } else if (pi) out.push(cross(prev, cur));
    }
    pts = out;
  }
  pts = dedupe(pts);
  if (pts.length < 3) return null;
  return [...pts, pts[0]];
}

/**
 * A ring's outline as lines clipped to a box (Liang–Barsky per segment).
 * Consecutive kept segments join into one line.
 */
export function clipOutline(ring: Pt[], box: Box): Pt[][] {
  const lines: Pt[][] = [];
  let cur: Pt[] | null = null;
  for (let i = 1; i < ring.length; i++) {
    const seg = clipSegment(ring[i - 1], ring[i], box);
    if (!seg) {
      cur = null;
      continue;
    }
    const [a, b] = seg;
    const last = cur?.[cur.length - 1];
    if (cur && last && last[0] === a[0] && last[1] === a[1]) cur.push(b);
    else {
      cur = [a, b];
      lines.push(cur);
    }
  }
  // A ring that starts mid-line: join its last line onto its first.
  if (lines.length > 1) {
    const first = lines[0], last = lines[lines.length - 1];
    const e = last[last.length - 1];
    if (e[0] === first[0][0] && e[1] === first[0][1] && ring[0][0] === first[0][0] && ring[0][1] === first[0][1]) {
      lines[0] = [...last, ...first.slice(1)];
      lines.pop();
    }
  }
  return lines.map(dedupe).filter((l) => l.length >= 2);
}

function clipSegment(a: Pt, b: Pt, box: Box): [Pt, Pt] | null {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  let t0 = 0, t1 = 1;
  const checks: [number, number][] = [
    [-dx, a[0] - box.west],
    [dx, box.east - a[0]],
    [-dy, a[1] - box.south],
    [dy, box.north - a[1]],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  if (t0 === t1 && (dx !== 0 || dy !== 0)) return null; // only touches a corner
  return [t0 === 0 ? a : at(a, b, t0), t1 === 1 ? b : at(a, b, t1)];
}

const at = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

function dedupe(pts: Pt[]): Pt[] {
  return pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
}

const round = (v: number, dp: number) => Math.round(v * 10 ** dp) / 10 ** dp;
const roundPts = (pts: Pt[], dp: number) => dedupe(pts.map(([x, y]): Pt => [round(x, dp), round(y, dp)]));

type Feature = { type: "Feature"; properties: Record<string, never>; geometry: { type: "MultiPolygon"; coordinates: Pt[][][] } | { type: "MultiLineString"; coordinates: Pt[][] } };
export type CellGeoJSON = { type: "FeatureCollection"; features: Feature[] };

/**
 * One tile: a MultiPolygon of land (padded by FILL_PAD) and a MultiLineString
 * of coastline (cut at the tile edge). Null if the tile has neither.
 * `rings` are closed land rings (GSHHG level 1 has no holes).
 */
export function buildCell(rings: { ring: Pt[]; box: Box }[], cell: Box, dp = 4): CellGeoJSON | null {
  const padded = { west: cell.west - FILL_PAD, south: cell.south - FILL_PAD, east: cell.east + FILL_PAD, north: cell.north + FILL_PAD };
  const polys: Pt[][][] = [];
  const lines: Pt[][] = [];
  for (const { ring, box } of rings) {
    if (!boxesTouch(box, padded)) continue;
    const fill = clipRing(ring, padded);
    if (fill) {
      const r = roundPts(fill, dp);
      if (r.length >= 4) polys.push([r]);
    }
    if (!boxesTouch(box, cell)) continue;
    for (const l of clipOutline(ring, cell)) {
      const r = roundPts(l, dp);
      if (r.length >= 2) lines.push(r);
    }
  }
  if (polys.length === 0 && lines.length === 0) return null;
  const features: Feature[] = [];
  if (polys.length) features.push({ type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: polys } });
  if (lines.length) features.push({ type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: lines } });
  return { type: "FeatureCollection", features };
}

/** Rings with their boxes, from a GeoJSON of Polygon/MultiPolygon features or geometries. Outer rings only. */
export function landRings(geojson: unknown): { ring: Pt[]; box: Box }[] {
  const g = geojson as { features?: { geometry: Geom | null }[]; geometries?: Geom[] };
  const geoms: (Geom | null)[] = g.features ? g.features.map((f) => f.geometry) : g.geometries ?? [];
  const out: { ring: Pt[]; box: Box }[] = [];
  for (const geom of geoms) {
    if (!geom) continue;
    const polys = geom.type === "Polygon" ? [geom.coordinates as Pt[][]] : geom.type === "MultiPolygon" ? (geom.coordinates as Pt[][][]) : [];
    for (const p of polys) if (p[0]?.length >= 4) out.push({ ring: p[0], box: boxOf(p[0]) });
  }
  return out;
}
type Geom = { type: string; coordinates: unknown };
