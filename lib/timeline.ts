// The controls panel's timeline (app/explorer.tsx). Pure helpers, tested in
// lib/timeline.test.ts.

/** Months the Monthly timeline shows at once; older ones come from the archive grid. */
export const MONTHS_SHOWN = 12;

/**
 * The stretch of `size` frames that holds `index`, counted back in whole
 * stretches from the newest frame, as [first, last]. The oldest may be shorter.
 */
export function frameWindow(count: number, index: number, size: number): [number, number] {
  if (count <= 0) return [0, 0];
  const newest = count - 1;
  const back = Math.floor((newest - Math.min(Math.max(index, 0), newest)) / size);
  const last = newest - back * size;
  return [Math.max(0, last - size + 1), last];
}

/** Which stops get a label: every third month or every seventh day, and always the last. */
export function labelStops(count: number): number[] {
  if (count <= 0) return [];
  const step = count <= MONTHS_SHOWN ? 3 : 7;
  const stops: number[] = [];
  // Skip one that would run into the last label.
  for (let i = 0; i < count - 1; i += step) if (count - 1 - i >= step / 2) stops.push(i);
  return [...stops, count - 1];
}
