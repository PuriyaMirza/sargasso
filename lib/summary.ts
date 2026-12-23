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
// Focus places only (lib/cities.ts): the index in the place's ring for each
// daily frame on the site and for every month, null where too cloudy.
export type Focus = {
  in_gulf: boolean;
  days: [string, number | null][]; // YYYY-MM-DD, oldest first; each a 7-day composite
  recent_trend: Trend; // newest 14 days against the 14 before
  months: [string, number | null][]; // YYYY-MM, oldest first
};
export type PlaceSummary = Entry & { name: string; lon: number; lat: number; focus?: Focus };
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

// How each region reads in a sentence. "in" goes before the first of these
// that needs it: "in the Caribbean and east of the islands".
const REGION_PHRASE: Record<string, { text: string; needsIn: boolean }> = {
  gulf: { text: "the Gulf", needsIn: true },
  caribbean: { text: "the Caribbean", needsIn: true },
  cwa: { text: "east of the islands", needsIn: false },
};
// The same regions as things, not places: "Clouds obscured much of the Gulf".
const REGION_NOUN: Record<string, string> = {
  gulf: "the Gulf",
  caribbean: "the Caribbean",
  cwa: "the Atlantic east of the islands",
  wa: "the Atlantic off the US",
};

/** A region's name in the page's lists. The data files call "wa" "Western Atlantic (north)". */
export function regionName(r: { id: string; name: string }): string {
  return r.id === "wa" ? "Northern West Atlantic" : r.name;
}

// Lead words. "Little signal" rather than "quiet", so it doesn't read as
// "no sargassum"; "high signal" rather than "busy", since near shallow reefs
// and banks a high signal can be the sea floor (science review, 2026-12-03).
const AMOUNT_WORD: Record<Exclude<Amount, "cloudy" | "unreliable">, string> = { busy: "High signal", some: "Some signal", quiet: "Little signal" };

// The "Lately" section's own words, which name sargassum so "little" can't be read as
// "little data" (owner, 2026-12-23). A high reading stays a "signal": it can be the sea floor.
const FOUND: typeof AMOUNT_WORD = { busy: "High sargassum signal", some: "Some sargassum detected", quiet: "Little sargassum detected" };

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

function placesPhrase(regions: RegionSummary[]): string {
  let saidIn = false;
  return joinList(regions.map((r) => {
    const p = REGION_PHRASE[r.id] ?? { text: r.name, needsIn: true };
    if (!p.needsIn || saidIn) return p.text;
    saidIn = true;
    return `in ${p.text}`;
  }));
}

/**
 * The one region USF's monthly bulletins give no total for (docs/validation/usf-2025-comparison.md,
 * finding 5). It keeps its row, but the heading leaves it out (owner, 2026-12-22).
 */
const UNCHECKED = "wa";

/** The "Lately" heading, e.g. "Little sargassum detected in the Caribbean and east of the islands." */
export function headline(s: Summary): string {
  const parts: string[] = [];
  for (const amount of ["busy", "some", "quiet"] as const) {
    const regions = s.regions.filter((r) => r.amount === amount && r.id !== UNCHECKED);
    if (regions.length) parts.push(`${FOUND[amount]} ${placesPhrase(regions)}.`);
  }
  return parts.join(" ") || "No clear reading lately.";
}

const SMALL_WORDS = new Set(["a", "an", "and", "at", "by", "for", "in", "of", "on", "or", "per", "the", "to"]);

/** Title case for a heading: small words stay lowercase, except at the start of a sentence. */
export function titleCase(text: string): string {
  return text.split(" ").map((word, i, words) => {
    const starts = i === 0 || words[i - 1].endsWith(".");
    return !starts && SMALL_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1);
  }).join(" ");
}

/** The heading's caveats: regions too cloudy or not reliable enough to call, and the one the heading leaves out. "" if none. */
export function headlineGaps(s: Summary): string {
  const nouns = (amount: Amount) => joinList(s.regions.filter((r) => r.amount === amount).map((r) => REGION_NOUN[r.id] ?? r.name));
  const cloudy = nouns("cloudy");
  const off = nouns("unreliable");
  const unchecked = s.regions.some((r) => r.id === UNCHECKED && r.amount !== "cloudy" && r.amount !== "unreliable");
  const left = [
    off && `${off}, where readings run too high at this time of year to trust`,
    unchecked && "the Northern West Atlantic, where USF gives no monthly total to check against",
  ].filter(Boolean).join(", and ");
  return [cloudy && `Clouds obscured much of ${cloudy}.`, left && `The heading leaves out ${left}.`].filter(Boolean).join(" ");
}

/** The section's small print: what "little" means, how much of the sea was read, and the limits. */
export function summaryNote(s: Summary): string {
  const read = Math.floor(Math.min(...s.regions.map((r) => r.data_fraction)) * 100);
  return [
    s.regions.some((r) => r.amount === "quiet") && `“Little” means little next to a region’s busy months since ${s.history_from.slice(0, 4)}, not none.`,
    s.regions.length > 0 && `Over this period the satellite had usable readings for at least ${read}% of the sea it covers in each region.`,
    "It covers only part of the Gulf and the Atlantic off the US, and water within 10 km of land is left out.",
    "Comparisons with earlier years don’t correct for sensor changes. A quicklook, not amounts or a forecast.",
  ].filter(Boolean).join(" ");
}

/** A short status for one region, e.g. "Little sargassum detected, falling" or "High sargassum signal, higher than usual for November". */
export function regionStatus(r: RegionSummary, s: Summary): string {
  if (r.amount === "cloudy") return "Too cloudy";
  if (r.amount === "unreliable") return `Too high to trust in ${monthName(s.compare_month)}`;
  const bits = [(r.id === UNCHECKED ? AMOUNT_WORD : FOUND)[r.amount]]; // unchecked: only ever a "signal" (science review, 2026-12-23)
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

/** "28 Nov – 19 Dec 2026" (the first year shows only when it differs) */
export function windowLabel(s: Summary): string {
  const [from, to] = [s.window[0], s.window[s.window.length - 1]];
  const fmt = (d: string, year: boolean) => {
    const [y, m, day] = d.split("-").map(Number);
    return `${day} ${monthName(m).slice(0, 3)}${year ? ` ${y}` : ""}`;
  };
  return `${fmt(from, from.slice(0, 4) !== to.slice(0, 4))} – ${fmt(to, true)}`;
}

/** One sentence on the focus place's last four weeks. */
export function recentTrendSentence(p: PlaceSummary): string {
  if (p.amount === "unreliable") return "No trend: readings in the Gulf run high at this time of year.";
  switch (p.focus?.recent_trend) {
    case "rising": return "The signal rose over the last two weeks, compared with the two weeks before.";
    case "falling": return "The signal fell over the last two weeks, compared with the two weeks before.";
    case "steady": return "The signal stayed about the same over the last two weeks.";
    default: return "Too many cloudy days to tell whether it rose or fell.";
  }
}

/** SVG path strings for a line chart of `values` across width w and height h
 * (0 at the bottom, `max` at the top), broken where a value is null. */
export function linePaths(values: (number | null)[], w: number, h: number, max: number): string[] {
  const n = values.length;
  const top = max > 0 ? max : 1;
  const x = (i: number) => (n === 1 ? w / 2 : (i / (n - 1)) * w);
  const y = (v: number) => h - 2 - (Math.min(v, top) / top) * (h - 4);
  const paths: string[] = [];
  let d = "";
  values.forEach((v, i) => {
    if (v === null) { if (d) paths.push(d); d = ""; return; }
    d += `${d ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
  });
  if (d) paths.push(d);
  return paths;
}

/** The index and value of the highest point, or null when every value is missing.
 * On a tie, the latest one. */
export function peakOf(values: (number | null)[]): { index: number; value: number } | null {
  let peak: { index: number; value: number } | null = null;
  values.forEach((value, index) => { if (value !== null && (!peak || value >= peak.value)) peak = { index, value }; });
  return peak;
}

/** Time labels for a chart of consecutive months ("2026-11"): each January's
 * year, every other year past six years, or each quarter when it's one year or
 * less. `at` runs 0 to 1, matching linePaths. */
export function timeTicks(months: string[]): { at: number; label: string }[] {
  const n = months.length;
  if (n < 2) return [];
  const names: Record<string, string> = { "04": "Apr", "07": "Jul", "10": "Oct" };
  return months.flatMap((key, i) => {
    const [year, month] = key.split("-");
    const at = i / (n - 1);
    if (n <= 12) return month === "01" ? [{ at, label: `Jan ${year}` }] : names[month] ? [{ at, label: names[month] }] : [];
    if (month !== "01" || (n > 72 && Number(year) % 2 !== 0)) return [];
    return [{ at, label: year }];
  });
}

/** Round values for a chart's vertical axis, from 0 to at or just above `max`,
 * in three to six steps of 1, 2 or 5 (times a power of ten). */
export function valueTicks(max: number): { value: number; label: string }[] {
  const goal = Math.max(max, 0.01);
  const power = 10 ** Math.floor(Math.log10(goal / 3));
  const step = [1, 2, 5, 10].map((k) => k * power).find((s) => goal / s <= 5) ?? 10 * power;
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const count = Math.max(1, Math.ceil(goal / step - 1e-9));
  return Array.from({ length: count + 1 }, (_, i) => ({ value: i * step, label: i === 0 ? "0" : (i * step).toFixed(decimals) }));
}
