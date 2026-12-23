// The logic behind the La Parguera trap map (app/traps.tsx, app/trap-map.tsx):
// which reading each trap shows, how big its circle is, and where its number fits.
// The readings come from pipeline/caricoos.py, the base map from pipeline/parguera.py.

/** One trap. `date` and `kg` are its latest good reading; `avg` its average week, null for a trap no longer used. */
export type Station = { id: string; name: string; lat: number; lon: number; date: string; kg: number; avg: number | null; avg_n: number };
/** One visit, when every trap was emptied. `kg` follows the order of `stations`; null: no good reading. */
export type Week = { date: string; median: number; n: number; kg: (number | null)[] };
/** The shape of public/data/caricoos.json. */
export type Caricoos = { source: string; units: string; average_from: string; stations: Station[]; weeks: Week[] };

/** A picture of the sea floor and where it sits: west, south, east, north. */
type Picture = { file: string; bounds: [number, number, number, number] };
/** The shape of public/data/parguera/base.json. `depth`: metres and the color drawn there. */
export type BaseMap = { overview: Picture; detail: Picture; depth: [number, string][]; land: string; mangrove: string };

/** What the map shows: each trap's average week, or one visit (its place in `weeks`). */
export type TrapView = "average" | number;
/** One trap on the map. `kg` is null when it was in use but has no good reading. */
export type Reading = { station: Station; kg: number | null };

const ACTIVE_DAYS = 60; // a trap with no good reading for longer than this is no longer used
const DAY = 86_400_000;

/** Traps from the highest average to the lowest; traps no longer used come last. The order stays the same in every view. */
function byAverage(a: Station, b: Station): number {
  return (b.avg ?? -1) - (a.avg ?? -1) || a.name.localeCompare(b.name);
}

/** What each trap shows in a view. Traps that weren't in use yet, or no longer are, are left out. */
export function readings(data: Caricoos, view: TrapView): Reading[] {
  const { stations, weeks } = data;
  const last = Date.parse(weeks[weeks.length - 1].date);
  return stations
    .map((station, i): Reading | null => {
      const retired = Date.parse(station.date) < last - ACTIVE_DAYS * DAY;
      if (view === "average") return station.avg === null || retired ? null : { station, kg: station.avg };
      const week = weeks[view];
      const kg = week.kg[i];
      if (kg !== null) return { station, kg };
      const started = weeks.findIndex((w) => w.kg[i] !== null) < view;
      return started && (!retired || week.date < station.date) ? { station, kg: null } : null;
    })
    .filter((r): r is Reading => r !== null)
    .sort((a, b) => byAverage(a.station, b.station));
}

/** How many of the weeks behind a trap's average caught nothing. */
export function emptyWeeks(data: Caricoos, id: string): number {
  const i = data.stations.findIndex((s) => s.id === id);
  return data.weeks.filter((w) => w.date >= data.average_from && w.kg[i] === 0).length;
}

/** The visit closest to a moment in time (milliseconds). */
export function nearestWeek(weeks: Week[], time: number): number {
  let best = 0;
  weeks.forEach((w, i) => {
    if (Math.abs(Date.parse(w.date) - time) < Math.abs(Date.parse(weeks[best].date) - time)) best = i;
  });
  return best;
}

/** 0 → "0", 0.28 → "0.3", 14.33 → "14". Anything caught is never written as 0. */
export function formatKg(v: number): string {
  if (v === 0) return "0";
  if (v < 0.05) return "<0.1";
  return v < 9.95 ? v.toFixed(1) : Math.round(v).toLocaleString("en-US");
}

/** Pixels per square root of a kg: circles grow with the map, within limits. */
export function trapScale(mapWidth: number): number {
  return Math.min(6, Math.max(3.4, mapWidth / 150));
}

/** A circle's radius in pixels. Its area, not its width, follows the catch. */
export function trapRadius(kg: number, scale: number): number {
  return Math.sqrt(kg) * scale;
}

/** The trap nearest to a point on the screen, if one is close enough. */
export function nearestTrap(point: { x: number; y: number }, traps: { id: string; x: number; y: number; r: number }[], reach: number): string | null {
  let best: string | null = null;
  let least = Infinity;
  for (const t of traps) {
    const d = Math.hypot(point.x - t.x, point.y - t.y);
    if (d < least && d <= Math.max(reach, t.r)) { best = t.id; least = d; }
  }
  return best;
}

/** A circle on the screen and the size of the number that goes with it (w 0: no number). */
export type Mark = { id: string; x: number; y: number; r: number; w: number; h: number };
/** Where a number goes. The first three are inside the circle: its middle, or halfway to the top or bottom. */
export type Side = "inside" | "inside-top" | "inside-bottom" | "right" | "left" | "below" | "above";
export type Box = { left: number; right: number; top: number; bottom: number };

const GAP = 4; // px between a circle and its number, and on either side of a place name

const overlap = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

function labelBox(m: Mark, side: Side): Box {
  const left = side === "right" ? m.x + m.r + GAP : side === "left" ? m.x - m.r - GAP - m.w : m.x - m.w / 2;
  const shift = side === "inside-top" ? -m.r / 2 : side === "inside-bottom" ? m.r / 2 : 0;
  const top = side === "below" ? m.y + m.r + GAP : side === "above" ? m.y - m.r - GAP - m.h : m.y + shift - m.h / 2;
  return { left, right: left + m.w, top, bottom: top + m.h };
}

/** The places to try, best first. */
function sidesFor(m: Mark): Side[] {
  const sides: Side[] = [];
  if (m.r * 2 >= m.w + 10) sides.push("inside");
  if (m.r >= m.w + m.h) sides.push("inside-top", "inside-bottom"); // big enough for a number off its middle
  return [...sides, "right", "left", "below", "above"];
}

/** Where each number fits: inside its circle if there's room, else beside it,
 *  clear of every other circle, number and `keepClear` box. The biggest circles
 *  choose first; a number with no free place is left out until you zoom in. */
export function placeLabels(marks: Mark[], width: number, height: number, keepClear: Box[] = []): { sides: Map<string, Side>; taken: Box[] } {
  const circles = marks.map((m) => ({ id: m.id, box: { left: m.x - m.r, right: m.x + m.r, top: m.y - m.r, bottom: m.y + m.r } }));
  const sides = new Map<string, Side>();
  const taken = [...keepClear];
  for (const m of [...marks].sort((a, b) => b.r - a.r)) {
    if (m.w === 0) continue;
    const side = sidesFor(m).find((s) => {
      const box = labelBox(m, s);
      return box.left >= 0 && box.right <= width && box.top >= 0 && box.bottom <= height
        && !taken.some((t) => overlap(t, box)) && !circles.some((c) => c.id !== m.id && overlap(c.box, box));
    });
    if (side) { sides.set(m.id, side); taken.push(labelBox(m, side)); }
  }
  return { sides, taken: [...taken, ...circles.map((c) => c.box)] };
}

// Where a place name may move to clear a circle: sideways by half its width
// (0.5: it starts at its point), and up or down by some pixels. Nearest first.
const MOVES = [[0, 0], [0, -6], [0.5, 0], [-0.5, 0], [0, -12], [0.5, -6], [-0.5, -6], [0, 6], [0, -18], [0.5, -12], [-0.5, -12]];

/** How far to move each place name (right, down) so it covers nothing taken and no name before it. Null: no room, leave it out. */
export function placeNames(names: Box[], width: number, height: number, taken: Box[]): ([number, number] | null)[] {
  const used = [...taken];
  return names.map((name) => {
    for (const [part, dy] of MOVES) {
      const dx = part * (name.right - name.left);
      const box = { left: name.left + dx - GAP, right: name.right + dx + GAP, top: name.top + dy, bottom: name.bottom + dy };
      if (box.left < 0 || box.right > width || box.top < 0 || box.bottom > height || used.some((t) => overlap(t, box))) continue;
      used.push(box);
      return [dx, dy];
    }
    return null;
  });
}
