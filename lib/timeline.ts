// The controls panel's timeline (app/explorer.tsx). Pure helpers, tested in
// lib/timeline.test.ts.

/** The map's crossfade between frames, in ms: eased in and out, instant with reduced motion. */
export const FADE_MS = 750;

/** The Monthly timeline's lengths, in years ("all": the whole record). It opens on 1. */
export const SPANS = [1, 3, 5, "all"] as const;
export type Span = (typeof SPANS)[number];

/** How many months a span shows, out of `count`. */
export const spanMonths = (span: Span, count: number) => (span === "all" ? Math.max(1, count) : span * 12);

/**
 * The stretch of `size` frames that holds `index`, counted back in whole
 * stretches from the newest frame, as [first, last]. The oldest starts at the
 * first frame and is full length too, so it can overlap the one after it: pass
 * the frame the stretch was opened on, not the one playing, or it could jump.
 */
export function frameWindow(count: number, index: number, size: number): [number, number] {
  if (count <= 0) return [0, 0];
  const newest = count - 1;
  const back = Math.floor((newest - Math.min(Math.max(index, 0), newest)) / size);
  const last = newest - back * size;
  const first = Math.max(0, last - size + 1);
  return [first, Math.min(newest, first + size - 1)];
}

/** Which stops get a label: every third month or every seventh day, and always the last. */
export function labelStops(count: number): number[] {
  if (count <= 0) return [];
  const step = count <= 12 ? 3 : 7;
  const stops: number[] = [];
  // Skip one that would run into the last label.
  for (let i = 0; i < count - 1; i += step) if (count - 1 - i >= step / 2) stops.push(i);
  return [...stops, count - 1];
}

/**
 * Stops for a stretch longer than a year ("YYYY-MM" keys): where each year
 * starts, and the last month. Years too close to the end or to each other to
 * fit a label are skipped.
 */
export function yearStops(months: string[]): number[] {
  if (months.length === 0) return [];
  const end = months.length - 1;
  const room = end * 0.1; // the last label is right-aligned, so it needs more room (320 px phones)
  const stops: number[] = [];
  months.forEach((m, i) => {
    const starts = i === 0 ? false : m.slice(0, 4) !== months[i - 1].slice(0, 4);
    if (starts && end - i >= room) stops.push(i);
  });
  // The record's first year may start mid-year: label it if the next one leaves room.
  if (end > 0 && (stops[0] ?? end) >= Math.max(end * 0.07, 6)) stops.unshift(0);
  return [...stops, end];
}
