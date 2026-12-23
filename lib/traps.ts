// The logic behind the La Parguera trap map (app/traps.tsx, app/trap-map.tsx):
// which reading each trap shows, how big its circle is, and where its number fits.
// The readings come from pipeline/caricoos.py, the base map from pipeline/parguera.py.

import { formatMonth } from "./frame.ts";

/** One trap. `date` and `kg` are its latest good reading; `avg` its average week, null for a trap no longer used. */
export type Station = { id: string; name: string; lat: number; lon: number; date: string; kg: number; avg: number | null; avg_n: number };
/** One visit, when every trap was emptied. `kg` follows the order of `stations`; null: no good reading.
 *  `since`: the catches that may cover more than a week, by trap id, with the date the trap was last weighed. */
export type Week = { date: string; median: number; n: number; kg: (number | null)[]; since?: Record<string, string> };
/** The shape of public/data/caricoos.json. */
export type Caricoos = { source: string; units: string; average_from: string; stations: Station[]; weeks: Week[] };

/** West, south, east, north, in degrees. */
export type Bounds = [number, number, number, number];
/** A picture of the sea floor and where it sits. */
type Picture = { file: string; bounds: Bounds };
/** The shape of public/data/parguera/base.json. `depth`: metres and the color drawn there. */
export type BaseMap = { overview: Picture; detail: Picture; wide: Picture; depth: [number, string][]; land: string; mangrove: string };

/** What the map and the list show: this month so far, or the latest visit. */
export type TrapView = "month" | "week";
/** One trap in a view. `kg`: its catch, for a month the mean of `weekly`; null when it has no good reading.
 *  `usual`: its average week in the same calendar month of earlier years, null without one.
 *  `weekly`: its reading at each of this month's visits. `since`: see Week; for a month, its first visit that has one. */
export type Reading = { station: Station; kg: number | null; usual: number | null; weekly: (number | null)[]; since?: string };
/** The latest month on record beside the same month of earlier years. */
export type Snapshot = {
  date: string; // the latest visit
  n: number; // the traps with a good reading that day
  visits: number; // this month, so far
  years: [string, string] | null; // the first and last year behind `usual`
  heavy: { name: string; year: string } | null; // see heavyWeeks
  views: Record<TrapView, Reading[]>;
};

const ACTIVE_DAYS = 60; // a trap with no good reading for longer than this is no longer used

/** Days from one date to another ("2026-12-15"). */
const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
const mean = (kg: number[]) => (kg.length ? kg.reduce((a, b) => a + b, 0) / kg.length : null);
const good = (kg: (number | null)[]) => kg.filter((v) => v !== null);

/** Biggest catch first, then the highest usual one. */
function byCatch(a: Reading, b: Reading): number {
  return (b.kg ?? -1) - (a.kg ?? -1) || (b.usual ?? -1) - (a.usual ?? -1) || a.station.name.localeCompare(b.station.name);
}

/** The year, if two weeks of one year make up most (three quarters) of all that a trap caught in these, and the second adds a real share. */
export function heavyWeeks(weeks: { date: string; kg: number }[]): string | null {
  const [first, second] = [...weeks].sort((a, b) => b.kg - a.kg);
  const total = weeks.reduce((sum, w) => sum + w.kg, 0);
  if (weeks.length < 6 || total === 0 || first.kg + second.kg < 0.75 * total || second.kg < 0.1 * total) return null;
  return first.date.slice(0, 4) === second.date.slice(0, 4) ? first.date.slice(0, 4) : null;
}

/** What each trap in use caught this month and at the latest visit. Catches are
 *  high in summer and near 0 in winter, so each is compared with its own month
 *  in earlier years, never with the whole year. */
export function snapshot({ stations, weeks, average_from }: Caricoos): Snapshot {
  const last = weeks[weeks.length - 1];
  const [year, month] = last.date.split("-");
  const now = weeks.filter((w) => w.date.startsWith(`${year}-${month}`));
  const before = weeks.filter((w) => w.date >= average_from && w.date.slice(0, 4) < year && w.date.slice(5, 7) === month);
  const traps = stations.flatMap((station, i) => {
    if (station.avg === null || days(station.date, last.date) > ACTIVE_DAYS) return [];
    const usual = mean(good(before.map((w) => w.kg[i])));
    return [{ station, i, usual, weekly: now.map((w) => w.kg[i]) }];
  });
  const top = [...traps].sort((a, b) => (b.usual ?? -1) - (a.usual ?? -1))[0];
  const heavy = top && heavyWeeks(before.flatMap((w) => { const kg = w.kg[top.i]; return kg === null ? [] : [{ date: w.date, kg }]; }));
  return {
    date: last.date,
    n: last.n,
    visits: now.length,
    years: before.length ? [before[0].date.slice(0, 4), before[before.length - 1].date.slice(0, 4)] : null,
    heavy: heavy ? { name: top.station.name, year: heavy } : null,
    views: {
      month: traps.map(({ station, usual, weekly }) => ({ station, usual, weekly, kg: mean(good(weekly)), since: now.find((w) => w.since?.[station.id])?.since?.[station.id] })).sort(byCatch),
      week: traps.map(({ station, i, usual, weekly }) => ({ station, usual, weekly, kg: last.kg[i], since: last.since?.[station.id] })).sort(byCatch),
    },
  };
}

/** Whether the latest visit still is "this month" and "this week" on the reader's
 *  day. CARICOOS once went two months without a reading. A week gets 14 days,
 *  because a visit reaches the site some days later. */
export function isCurrent(date: string, today: string): Record<TrapView, boolean> {
  return { month: date.slice(0, 7) === today.slice(0, 7), week: days(date, today) <= 14 };
}

/** "2026-12-15" → "December 15th, 2026" */
export function formatLongDate(date: string): string {
  const [month, year] = formatMonth(date.slice(0, 7)).split(" ");
  const day = Number(date.slice(8));
  const ending = day % 10 > 3 || day % 10 === 0 || (day > 10 && day < 14) ? "th" : ["st", "nd", "rd"][(day % 10) - 1];
  return `${month} ${day}${ending}, ${year}`;
}

/** The view a map opens on: all of `focus`, as close as a map of this size
 *  allows, but never past `limits` (a very wide map loses some of its top and
 *  bottom instead). It has the map's own shape, so as the map's outer limit it
 *  leaves nowhere to drift to when zoomed out. */
export function homeView(width: number, height: number, focus: Bounds, limits: Bounds): { bounds: Bounds; zoom: number } {
  // Web Mercator, the map's own coordinates: 0 to 1 from west to east and from north to south.
  const x = (lon: number) => (lon + 180) / 360;
  const y = (lat: number) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
  const lon = (v: number) => v * 360 - 180;
  const lat = (v: number) => (Math.atan(Math.exp((0.5 - v) * 2 * Math.PI)) * 360) / Math.PI - 90;
  const [west, south, east, north] = focus;
  const across = ([w, , e]: Bounds) => width / (x(e) - x(w)); // the whole world's width in px if these bounds fill the map's width
  const down = ([, s, , n]: Bounds) => height / (y(s) - y(n)); // and if they fill its height
  const world = Math.max(Math.min(across(focus), down(focus)), across(limits), down(limits));
  const [w, h] = [width / world / 2, height / world / 2];
  const cx = clamp((x(west) + x(east)) / 2, x(limits[0]) + w, x(limits[2]) - w);
  const cy = clamp((y(north) + y(south)) / 2, y(limits[3]) + h, y(limits[1]) - h);
  return { bounds: [lon(cx - w), lat(cy + h), lon(cx + w), lat(cy - h)], zoom: Math.log2(world / 512) };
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
/** Where a number goes. The first three are inside its own circle: the middle, or halfway to the top or bottom. */
export type Side = "inside" | "inside-top" | "inside-bottom" | "right" | "left" | "below" | "above";
export type Box = { left: number; right: number; top: number; bottom: number };

const GAP = 4; // px between a circle and its number, and between two numbers side by side
const NAME_GAP = 7; // px on either side of a place name, so a number beside it isn't read as its own

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);
export const overlap = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const wider = (b: Box, by: number): Box => ({ left: b.left - by, right: b.right + by, top: b.top, bottom: b.bottom });
const inside = (b: Box, width: number, height: number) => b.left >= 0 && b.right <= width && b.top >= 0 && b.bottom <= height;
/** Whether a circle covers any of a box. */
const touches = (c: Mark, b: Box) => Math.hypot(c.x - clamp(c.x, b.left, b.right), c.y - clamp(c.y, b.top, b.bottom)) < c.r;
/** Whether a circle covers all of a box. */
const holds = (c: Mark, b: Box) => Math.hypot(Math.max(c.x - b.left, b.right - c.x), Math.max(c.y - b.top, b.bottom - c.y)) < c.r;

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
 *  clear of every `keepClear` box, number and other circle, or wholly on a bigger
 *  one. The biggest circles choose first; a number with no free place is left out
 *  until you zoom in. `onGold`: the numbers that lie on a circle, so need dark ink. */
export function placeLabels(marks: Mark[], width: number, height: number, keepClear: Box[] = []): { sides: Map<string, Side>; onGold: Set<string>; taken: Box[] } {
  const sides = new Map<string, Side>();
  const onGold = new Set<string>();
  const taken = [...keepClear];
  for (const m of [...marks].sort((a, b) => b.r - a.r)) {
    if (m.w === 0) continue;
    for (const side of sidesFor(m)) {
      const box = labelBox(m, side);
      if (!inside(box, width, height) || taken.some((t) => overlap(t, wider(box, GAP)))) continue;
      const under = marks.filter((c) => c.id !== m.id && touches(c, box));
      if (!under.every((c) => c.r > m.r && holds(c, box))) continue;
      sides.set(m.id, side);
      taken.push(box);
      if (side.startsWith("inside") || under.length > 0) onGold.add(m.id);
      break;
    }
  }
  return { sides, onGold, taken };
}

// Where a place name may move to clear what's around it: small steps, nearest
// first. A name is wide, so it may go further sideways than up or down.
const STEPS = Array.from({ length: 21 }, (_, i) => (i - 10) * 4);
const far = ([dx, dy]: number[]) => Math.hypot(dx / 1.5, dy);
const MOVES = STEPS.flatMap((dx) => STEPS.map((dy) => [dx, dy])).filter((m) => far(m) <= 28).sort((a, b) => far(a) - far(b));

/** How far to move each place name (right, down) so it covers no circle, nothing `taken` and no name before it. Null: no room, leave it out. */
export function placeNames(names: Box[], width: number, height: number, marks: Mark[], taken: Box[]): ([number, number] | null)[] {
  const used = [...taken];
  return names.map((name) => {
    for (const [dx, dy] of MOVES) {
      const box = wider({ left: name.left + dx, right: name.right + dx, top: name.top + dy, bottom: name.bottom + dy }, NAME_GAP);
      if (!inside(box, width, height) || used.some((t) => overlap(t, box)) || marks.some((c) => touches(c, box))) continue;
      used.push(box);
      return [dx, dy];
    }
    return null;
  });
}

/** Where the box that names a trap goes (its top left corner): above the trap,
 *  below it or beside it, slid along to stay on the map. The first of these that
 *  covers nothing in `keepClear`, such as the zoom buttons, else the one that covers least. */
export function placeTip(w: number, h: number, trap: { x: number; y: number; r: number }, width: number, height: number, keepClear: Box[]): [number, number] {
  const away = trap.r + 8;
  const x = clamp(trap.x - w / 2, 8, width - w - 8);
  const y = clamp(trap.y - h / 2, 8, height - h - 8);
  const shared = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
  const covers = ([left, top]: [number, number]) => keepClear.reduce((sum, k) => sum + shared(left, left + w, k.left, k.right) * shared(top, top + h, k.top, k.bottom), 0);
  const spots = ([[x, trap.y - away - h], [x, trap.y + away], [trap.x + away, y], [trap.x - away - w, y]] as [number, number][])
    .filter(([left, top]) => inside({ left, right: left + w, top, bottom: top + h }, width, height));
  return spots.sort((a, b) => covers(a) - covers(b))[0] ?? [x, y];
}
