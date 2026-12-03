// Plain-language summary of public/data/summary.json (made by
// pipeline/src/sargasso_pipeline/summary.py; docs/DECISIONS.md, 2026-12-03).
// The pipeline decides the words' categories; this file turns them into
// sentences. Relative words only: the index is a quicklook signal, not tons,
// percent cover or a forecast, and it says nothing about the beach itself.

export type Amount = "quiet" | "some" | "busy" | "cloudy" | "unreliable";
export type Level = "below" | "usual" | "above" | "well_above" | null;
export type Trend = "rising" | "falling" | "steady" | null;

type Entry = {
  value: number | null;
  data_fraction: number;
  amount: Amount;
  level: Level;
  trend: Trend;
  usually_quiet: boolean | null;
};
export type RegionSummary = Entry & { id: string; name: string };
export type PlaceSummary = Entry & { name: string; lon: number; lat: number };
export type Summary = {
  window: string[]; // YYYY-MM-DD of each weekly composite, oldest first
  compare_month: number; // 1-12
  history_from: string; // YYYY-MM
  ring_km: [number, number];
  regions: RegionSummary[];
  places: PlaceSummary[];
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (m: number) => MONTHS[m - 1] ?? "";

// How each region reads in a sentence.
const REGION_PHRASE: Record<string, string> = {
  gulf: "the Gulf of Mexico",
  caribbean: "the Caribbean",
  cwa: "the Atlantic east of the islands",
  wa: "the Atlantic off the US",
};

// Lead words. "Little signal" rather than "quiet", so it doesn't read as
// "no sargassum"; "high signal" rather than "busy", since near shallow reefs
// and banks a high signal can be the sea floor (science review, 2026-12-03).
const AMOUNT_WORD: Record<Exclude<Amount, "cloudy" | "unreliable">, string> = { busy: "High signal", some: "Some signal", quiet: "Little signal" };

/** "a", "a and b", "a, b and c" */
export function joinList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * How the value ranks against the same time of year, or "" when that adds
 * nothing (about usual) or would overstate (a top rank on a small value).
 * "Among the highest" only for a high signal: with ten or so years, the top
 * 10% is one or two years.
 */
function levelPhrase(e: Entry, s: Summary): string {
  const m = monthName(s.compare_month);
  if (e.amount === "quiet" || e.amount === "cloudy" || e.amount === "unreliable" || !e.level || e.level === "usual") return "";
  if (e.level === "below") return `lower than usual for ${m}`;
  if (e.level === "well_above" && e.amount === "busy") return `among the highest for ${m} since ${s.history_from.slice(0, 4)}`;
  return `higher than usual for ${m}`;
}

/**
 * One or two sentences for the top of the page, e.g. "Little signal in the
 * Caribbean and the Atlantic east of the islands. Too cloudy to tell in the
 * Atlantic off the US."
 */
export function headline(s: Summary): string {
  const parts: string[] = [];
  for (const amount of ["busy", "some", "quiet"] as const) {
    const names = s.regions.filter((r) => r.amount === amount).map((r) => REGION_PHRASE[r.id] ?? r.name);
    if (names.length) parts.push(`${AMOUNT_WORD[amount]} in ${joinList(names)}.`);
  }
  const cloudy = s.regions.filter((r) => r.amount === "cloudy").map((r) => REGION_PHRASE[r.id] ?? r.name);
  if (cloudy.length) parts.push(`Too cloudy to tell in ${joinList(cloudy)}.`);
  const off = s.regions.filter((r) => r.amount === "unreliable").map((r) => REGION_PHRASE[r.id] ?? r.name);
  if (off.length) parts.push(`No call for ${joinList(off)}: its readings aren’t reliable this time of year.`);
  return parts.join(" ");
}

/** A short status for one region, e.g. "Little signal, falling" or "High signal, higher than usual for November". */
export function regionStatus(r: RegionSummary, s: Summary): string {
  if (r.amount === "cloudy") return "Too cloudy to tell";
  if (r.amount === "unreliable") return "Not reliable this time of year";
  const bits = [AMOUNT_WORD[r.amount]];
  const level = levelPhrase(r, s);
  if (level) bits.push(level);
  if (r.trend && r.trend !== "steady") bits.push(r.trend);
  return bits.join(", ");
}

/** The answer for one place, e.g. "Little signal offshore lately. November is usually a low month here." */
export function placeSentence(p: PlaceSummary, s: Summary): string {
  const m = monthName(s.compare_month);
  if (p.amount === "cloudy") return "Too cloudy lately to tell.";
  if (p.amount === "unreliable") return `No call: readings in the Gulf run high in ${m}, so they aren’t reliable this time of year.`;
  if (p.amount === "quiet") return `Little signal offshore lately.${p.usually_quiet ? ` ${m} is usually a low month here.` : ""}`;
  const level = levelPhrase(p, s);
  const first = `${AMOUNT_WORD[p.amount]} offshore lately${level ? `, ${level}` : ""}.`;
  return p.amount === "busy" ? `${first} Near shallow reefs or banks, this can be the sea floor rather than sargassum.` : first;
}

/** "10 November to 1 December" */
export function windowLabel(s: Summary): string {
  const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
  return `${fmt(s.window[0])} to ${fmt(s.window[s.window.length - 1])}`;
}
