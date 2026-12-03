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

const AMOUNT_WORD: Record<Exclude<Amount, "cloudy" | "unreliable">, string> = { busy: "Busy", some: "Some signal", quiet: "Quiet" };

const LEVEL_PHRASE: Record<Exclude<Level, null>, string> = {
  below: "quieter than usual",
  usual: "about usual",
  above: "busier than usual",
  well_above: "much busier than usual",
};

/** "a", "a and b", "a, b and c" */
export function joinList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * One or two sentences for the top of the page, e.g. "Quiet in the Caribbean
 * and the Atlantic east of the islands. Busy in the Gulf of Mexico. Too cloudy
 * to tell in the Atlantic off the US."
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

/** A short status for one region, e.g. "Quiet, falling" or "Busy, busier than usual for November". */
export function regionStatus(r: RegionSummary, month: number): string {
  if (r.amount === "cloudy") return "Too cloudy to tell";
  if (r.amount === "unreliable") return "Not reliable this time of year";
  const bits = [AMOUNT_WORD[r.amount]];
  if (r.amount !== "quiet" && r.level) bits.push(`${LEVEL_PHRASE[r.level]} for ${monthName(month)}`);
  if (r.amount === "quiet" && r.usually_quiet) bits.push(`normal for ${monthName(month)}`);
  if (r.trend && r.trend !== "steady") bits.push(r.trend);
  return bits.join(", ");
}

/** The answer for one place, e.g. "Quiet offshore lately. That's normal for November." */
export function placeSentence(p: PlaceSummary, month: number): string {
  const m = monthName(month);
  if (p.amount === "cloudy") return "Too cloudy lately to tell.";
  if (p.amount === "unreliable") return `No call: readings in the Gulf run high in ${m}, so they aren’t reliable this time of year.`;
  if (p.amount === "quiet") return `Quiet offshore lately.${p.usually_quiet ? ` That’s normal for ${m}.` : ""}`;
  const how = p.amount === "busy" ? "A strong signal offshore lately" : "Some signal offshore lately";
  return p.level ? `${how}, ${LEVEL_PHRASE[p.level]} for ${m}.` : `${how}.`;
}

/** "10 November to 1 December" */
export function windowLabel(s: Summary): string {
  const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
  return `${fmt(s.window[0])} to ${fmt(s.window[s.window.length - 1])}`;
}
