// The map's data layers that visitors can switch (DECISIONS.md, 2026-12-18):
// USF's percent cover in place of our relative signal, NOAA's
// beaching risk lines and USF's monthly tonnage card. Pure helpers with no
// browser APIs, so `npm test` can check them.

import type { Coastal } from "./frame.ts";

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
  // The month before, from its own bulletin, for the change. Optional.
  previous?: { month: string; source_url: string; total: number; regions: Record<string, number> };
};

const isDate = (s: unknown, re: RegExp) => typeof s === "string" && re.test(s);
const isTons = (t: unknown) => typeof t === "number" && Number.isFinite(t) && t >= 0;

/** True for a well-formed "previous" that is the calendar month just before `month`. */
function isPrevious(p: unknown, month: string): p is NonNullable<Outlook["previous"]> {
  if (!p || typeof p !== "object") return false;
  const { month: m, source_url: url, total, regions } = p as Partial<NonNullable<Outlook["previous"]>>;
  const [y, mo] = month.split("-").map(Number);
  const before = mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`;
  return m === before && typeof url === "string" && url.startsWith("https://optics.marine.usf.edu/") && isTons(total)
    && !!regions && typeof regions === "object" && Object.values(regions).every(isTons);
}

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
  // A bad or stale "previous" (say, only the current month was updated) hides
  // the change, not the whole estimate.
  const { previous, ...rest } = o;
  return (isPrevious(previous, o.month as string) ? { ...rest, previous } : rest) as Outlook;
}

/** USF's chart abbreviates its regions ("W Caribbean"); spelled out for the page. */
export function regionFullName(r: { name: string }): string {
  return r.name.replace(/^W /, "Western ").replace(/^E /, "Eastern ");
}

/** Metric tons with thousands separators: 550000 -> "550,000". */
export function formatTons(tons: number): string {
  return tons.toLocaleString("en-US");
}

/** Metric tons in millions as USF prints them: 1100000 -> "1.1", 10000 -> "0.01". */
export function formatMillions(tons: number): string {
  if (tons === 0) return "0";
  return String(Number((tons / 1e6).toPrecision(2)));
}

/**
 * public/data/history.json (pipeline history.py): which days and months have
 * percent cover and beaching risk, for the 30 days and Monthly views
 * (owner, 2026-12-18). Files: cover-days/<date>.png, cover-months/<month>.png,
 * beaching-days/<date>.geojson, beaching-months/<month>.geojson.
 */
export type History = {
  cover: { encoding: { nodata: number; first_code: number; last_code: number; cover_min: number; cover_max: number } };
  cover_days: { date: string; regions: string[] }[];
  cover_months: { month: string; days: string[]; regions: string[] }[];
  beaching_days: { date: string }[];
  beaching_months: { month: string; days: string[] }[];
};

/** history.json checked for shape; null if it's broken (the layers then stay on Now only). */
export function readHistory(raw: unknown): History | null {
  if (!raw || typeof raw !== "object") return null;
  const h = raw as Partial<History>;
  const e = h.cover?.encoding;
  if (!e || ![e.nodata, e.first_code, e.last_code, e.cover_min, e.cover_max].every((v) => typeof v === "number")) return null;
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const month = /^\d{4}-(0[1-9]|1[0-2])$/;
  const ok = (list: unknown, key: "date" | "month", re: RegExp) =>
    Array.isArray(list) && list.every((x) => x && typeof x === "object" && isDate((x as Record<string, unknown>)[key], re));
  if (!ok(h.cover_days, "date", day) || !ok(h.beaching_days, "date", day)) return null;
  if (!ok(h.cover_months, "month", month) || !ok(h.beaching_months, "month", month)) return null;
  return h as History;
}

/** Which view and date the map shows: "now", a day of 30 days, or a month. */
export type Moment = { kind: "now" } | { kind: "day"; date: string } | { kind: "month"; month: string };

/** The beaching lines' URL for a moment, or null if NOAA has no report for it. */
export function beachingUrl(m: Moment, nowImage: string | null, history: History | null): string | null {
  if (m.kind === "now") return nowImage ? `/data/${nowImage}` : null;
  if (!history) return null;
  if (m.kind === "day") return history.beaching_days.some((d) => d.date === m.date) ? `/data/beaching-days/${m.date}.geojson` : null;
  return history.beaching_months.some((d) => d.month === m.month) ? `/data/beaching-months/${m.month}.geojson` : null;
}

/** The percent cover image's URL for a day or month, or null if USF has none. */
export function coverUrl(m: Moment, history: History | null): string | null {
  if (!history || m.kind === "now") return null;
  if (m.kind === "day") return history.cover_days.some((d) => d.date === m.date) ? `/data/cover-days/${m.date}.png` : null;
  return history.cover_months.some((d) => d.month === m.month) ? `/data/cover-months/${m.month}.png` : null;
}

/** Change from one amount to another as a whole percent: "−65%", "+12%", "0%".
 * Null when there is nothing to compare with (missing, or zero before). */
export function percentChange(now: number, before: number | undefined): string | null {
  if (!before) return null;
  const pct = Math.round(((now - before) / before) * 100);
  return pct === 0 ? "0%" : `${pct > 0 ? "+" : "−"}${Math.abs(pct)}%`;
}
