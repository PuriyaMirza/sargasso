// The map's data layers that visitors can switch (DECISIONS.md, 2026-12-18):
// the main layer (our relative signal or USF's percent cover), NOAA's
// beaching risk lines and USF's monthly tonnage card. Pure helpers with no
// browser APIs, so `npm test` can check them.

import type { Coastal } from "./frame.ts";

/** The main map layer on Now: our AFAI signal or USF's weekly percent cover. */
export type MainLayer = "signal" | "cover";

export const MAIN_LAYERS: { id: MainLayer; label: string }[] = [
  { id: "signal", label: "Signal (relative)" },
  { id: "cover", label: "Percent cover (USF estimate)" },
];

/**
 * NOAA's beaching risk: only Medium (2) and High (3) are drawn. The lowest
 * flagged level, "Warning" (1), covered most of some coasts and made the
 * lines read as "sargassum on every beach" (DECISIONS.md, 2026-12-02).
 */
export const BEACHING_MIN_RISK = 2;

/** A MapLibre filter that keeps only the stretches at or above BEACHING_MIN_RISK. */
export const BEACHING_FILTER = [">=", ["get", "risk"], BEACHING_MIN_RISK] as const;

/** Whether a stretch with this NOAA risk number is drawn. */
export function isBeachingShown(risk: number): boolean {
  return Number.isFinite(risk) && risk >= BEACHING_MIN_RISK;
}

/** The legend rows for the levels that are drawn, highest last. */
export function beachingLevels(coastal: Coastal): { risk: 2 | 3; name: string; count: number }[] {
  return [
    { risk: 2, name: "Medium", count: coastal.stretches.medium },
    { risk: 3, name: "High", count: coastal.stretches.high },
  ];
}

/** USF's monthly outlook bulletin, by region (public/data/usf-outlook.json). */
export type Outlook = {
  month: string; // YYYY-MM, the month the amounts are for
  bulletin: number; // USF's bulletin number for the year
  bulletin_date: string; // YYYY-MM-DD, the bulletin's date
  source: string;
  source_url: string;
  units: string; // "metric tons, wet weight"
  read_from: string; // how the numbers were taken from the bulletin
  summary: string; // USF's own words, short
  total: { name: string; tons: number };
  regions: { id: string; name: string; tons: number }[];
};

const isDate = (s: unknown, re: RegExp) => typeof s === "string" && re.test(s);
const isTons = (t: unknown) => typeof t === "number" && Number.isFinite(t) && t >= 0;

/**
 * Check a parsed usf-outlook.json. Returns null (the card is left out) if
 * anything is missing or out of shape, so a bad hand edit can't break the page.
 */
export function readOutlook(raw: unknown): Outlook | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Partial<Outlook>;
  if (!isDate(o.month, /^\d{4}-(0[1-9]|1[0-2])$/)) return null;
  if (!isDate(o.bulletin_date, /^\d{4}-\d{2}-\d{2}$/)) return null;
  if (typeof o.bulletin !== "number") return null;
  if (typeof o.source_url !== "string" || !o.source_url.startsWith("https://optics.marine.usf.edu/")) return null;
  for (const k of ["source", "units", "read_from", "summary"] as const) if (typeof o[k] !== "string") return null;
  if (!o.total || typeof o.total.name !== "string" || !isTons(o.total.tons)) return null;
  if (!Array.isArray(o.regions) || o.regions.length === 0) return null;
  for (const r of o.regions) {
    if (!r || typeof r.id !== "string" || typeof r.name !== "string" || !isTons(r.tons)) return null;
  }
  return o as Outlook;
}

/** Each region's bar, as a share (0 to 1) of the largest region. */
export function outlookBars(o: Outlook): { id: string; name: string; tons: number; share: number }[] {
  const max = Math.max(...o.regions.map((r) => r.tons));
  return o.regions.map((r) => ({ ...r, share: max > 0 ? r.tons / max : 0 }));
}

/** Metric tons in millions as USF prints them: 1100000 -> "1.1", 10000 -> "0.01". */
export function formatMillions(tons: number): string {
  if (tons === 0) return "0";
  return String(Number((tons / 1e6).toPrecision(2)));
}
