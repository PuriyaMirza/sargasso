// Tests for the plain-language summary sentences (lib/summary.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";

import { headline, headlineGaps, joinList, linePaths, peakOf, placeSentence, recentTrendSentence, regionName, regionStatus, summaryNote, timeTicks, titleCase, valueTicks, windowLabel, type PlaceSummary, type RegionSummary, type Summary } from "./summary.ts";

const region = (id: string, amount: RegionSummary["amount"], extra: Partial<RegionSummary> = {}): RegionSummary =>
  ({ id, name: id, value: 0.1, data_fraction: 0.8, amount, level: "usual", trend: null, usually_quiet: false, ...extra });
const place = (amount: PlaceSummary["amount"], extra: Partial<PlaceSummary> = {}): PlaceSummary =>
  ({ name: "Cancún", lon: -86.85, lat: 21.16, value: 0.1, data_fraction: 1, amount, level: "usual", trend: null, usually_quiet: true, ...extra });
const summary = (regions: RegionSummary[], month = 11): Summary =>
  ({ window: ["2026-11-10", "2026-11-17", "2026-11-24", "2026-12-01"], compare_month: month, history_from: "2017-02", ring_km: [10, 50], regions, places: [] });
const S = summary([]);

test("lists read naturally", () => {
  assert.equal(joinList(["a"]), "a");
  assert.equal(joinList(["a", "b"]), "a and b");
  assert.equal(joinList(["a", "b", "c"]), "a, b and c");
});

test("the headline groups regions by amount, highest first; clouds and no-calls go in the line under it", () => {
  const s = summary([region("gulf", "unreliable"), region("caribbean", "quiet"), region("cwa", "some"), region("wa", "cloudy")]);
  assert.equal(headline(s), "Some sargassum detected east of the islands. Little sargassum detected in the Caribbean.");
  assert.equal(headlineGaps(s), "Clouds obscured much of the Atlantic off the US. The heading leaves out the Gulf, where readings run too high at this time of year to trust.");
});

test("the headline says \"in\" once, and only where it fits", () => {
  const all = (amount: RegionSummary["amount"]) => summary(["gulf", "caribbean", "cwa", "wa"].map((id) => region(id, amount)));
  assert.equal(headline(summary([region("caribbean", "quiet"), region("cwa", "quiet")])), "Little sargassum detected in the Caribbean and east of the islands.");
  assert.equal(headline(summary([region("cwa", "busy"), region("gulf", "busy")])), "High sargassum signal east of the islands and in the Gulf.");
  assert.equal(headline(all("quiet")), "Little sargassum detected in the Gulf, the Caribbean and east of the islands.");
  assert.equal(headlineGaps(summary([region("caribbean", "quiet")])), "");
  assert.equal(headline(all("cloudy")), "No clear reading lately.");
});

test("the Northern West Atlantic stays out of the heading, and the line under it says so", () => {
  const why = "The heading leaves out the Northern West Atlantic, where USF gives no monthly total to check against.";
  const s = summary([region("caribbean", "quiet"), region("wa", "busy")]);
  assert.equal(headline(s), "Little sargassum detected in the Caribbean.");
  assert.equal(headlineGaps(s), why);
  assert.equal(regionStatus(s.regions[1], s), "High signal"); // its own row stays
  assert.equal(headline(summary([region("wa", "busy")])), "No clear reading lately.");
});

test("the small print says \"little\" isn't none, and how much of the sea was read", () => {
  const s = summary([region("caribbean", "quiet", { data_fraction: 0.9947 }), region("cwa", "some", { data_fraction: 0.9907 })]);
  assert.match(summaryNote(s), /^“Little” is relative to a region’s busy months since 2017, not none\. Readings include at least 99% of the sea the satellite product covers/);
  assert.match(summaryNote(summary([region("cwa", "some")])), /^Readings include/); // no "little" on the page to explain
  assert.doesNotMatch(summaryNote(S), /Infinity|NaN/);
});

test("region names on the page", () => {
  assert.equal(regionName({ id: "wa", name: "Western Atlantic (north)" }), "Northern West Atlantic");
  assert.equal(regionName({ id: "gulf", name: "Gulf of Mexico" }), "Gulf of Mexico");
});

test("a region's status adds the season only when it says something", () => {
  assert.equal(regionStatus(region("gulf", "busy", { level: "above" }), S), "High sargassum signal, higher than usual for November");
  assert.equal(regionStatus(region("cwa", "some", { level: "usual" }), S), "Some sargassum detected"); // "about usual" adds nothing
  assert.equal(regionStatus(region("caribbean", "quiet", { level: "above", trend: "falling" }), S), "Little sargassum detected, falling");
  assert.equal(regionStatus(region("wa", "cloudy"), S), "Too cloudy");
  assert.equal(regionStatus(region("gulf", "unreliable"), S), "Too high to trust in November");
});

test("'among the highest' only for a high signal", () => {
  assert.equal(regionStatus(region("x", "busy", { level: "well_above" }), S), "High sargassum signal, among the highest for November since 2017");
  assert.equal(regionStatus(region("x", "some", { level: "well_above" }), S), "Some sargassum detected, higher than usual for November");
});

test("a place's sentence never claims more than the category", () => {
  assert.equal(placeSentence(place("quiet", { level: "above" }), S), "Little signal offshore lately. November is usually a low month here.");
  assert.equal(placeSentence(place("busy", { level: "above" }), summary([], 7)),
    "High signal offshore lately, higher than usual for July. Near shallow reefs or banks, this can be the sea floor rather than sargassum.");
  assert.equal(placeSentence(place("some", { level: null }), S), "Some signal offshore lately.");
  assert.equal(placeSentence(place("cloudy"), S), "Too cloudy lately to tell.");
  assert.match(placeSentence(place("unreliable"), S), /^No call/);
  for (const a of ["quiet", "some", "busy"] as const) {
    assert.doesNotMatch(placeSentence(place(a, { level: "well_above" }), S), /\b(tons?|percent|forecast|busy|quiet|normal)\b/i);
  }
});

test("the window reads as dates", () => {
  assert.equal(windowLabel(S), "10 Nov – 1 Dec 2026");
  assert.equal(windowLabel({ ...S, window: ["2026-12-20", "2027-01-10"] }), "20 Dec 2026 – 10 Jan 2027");
});

test("the focus trend sentence follows the pipeline's word", () => {
  const focus = (recent_trend: PlaceSummary["trend"]) => ({ in_gulf: false, days: [], months: [], recent_trend });
  assert.match(recentTrendSentence(place("some", { focus: focus("rising") })), /rose/);
  assert.match(recentTrendSentence(place("some", { focus: focus("falling") })), /fell/);
  assert.match(recentTrendSentence(place("quiet", { focus: focus("steady") })), /about the same/);
  assert.match(recentTrendSentence(place("some", { focus: focus(null) })), /cloudy/);
  assert.match(recentTrendSentence(place("unreliable", { focus: focus(null) })), /Gulf/);
});

test("linePaths breaks the line at missing values and scales to the box", () => {
  assert.deepEqual(linePaths([0, 1, null, 1], 30, 10, 1), ["M0.0,8.0L10.0,2.0", "M30.0,2.0"]);
  assert.deepEqual(linePaths([null, null], 30, 10, 1), []);
  assert.deepEqual(linePaths([5], 30, 10, 0), ["M15.0,2.0"]); // clipped to the top; a zero max doesn't divide by zero
});

test("peakOf finds the highest month, skips gaps and takes the latest on a tie", () => {
  assert.deepEqual(peakOf([0.1, null, 0.5, 0.2]), { index: 2, value: 0.5 });
  assert.deepEqual(peakOf([0.5, 0.1, 0.5]), { index: 2, value: 0.5 });
  assert.deepEqual(peakOf([0, 0]), { index: 1, value: 0 });
  assert.equal(peakOf([null, null]), null);
});

test("timeTicks labels Januaries, thins long spans and uses quarters for one year", () => {
  const span = (from: number, n: number) =>
    Array.from({ length: n }, (_, i) => `${Math.floor((from + i) / 12)}-${String(((from + i) % 12) + 1).padStart(2, "0")}`);
  const start = 2021 * 12 + 11; // December 2021
  const labels = (n: number, from = start) => timeTicks(span(from, n)).map((t) => t.label);
  assert.deepEqual(labels(60), ["2022", "2023", "2024", "2025", "2026"]);
  assert.deepEqual(labels(12), ["Jan 2022", "Apr", "Jul", "Oct"]);
  assert.deepEqual(labels(118, 2017 * 12 + 1), ["2018", "2020", "2022", "2024", "2026"]);
  assert.equal(timeTicks(span(start, 60))[0].at, 1 / 59); // the second month
  assert.deepEqual(timeTicks(["2026-01"]), []);
});

test("valueTicks gives a few round steps that reach the highest value", () => {
  assert.deepEqual(valueTicks(0.756).map((t) => t.label), ["0", "0.2", "0.4", "0.6", "0.8"]);
  assert.deepEqual(valueTicks(2.114).map((t) => t.label), ["0", "0.5", "1.0", "1.5", "2.0", "2.5"]);
  for (const max of [0, 0.004, 0.01, 0.03, 0.1, 0.24, 0.377, 0.6, 0.978, 1, 3, 7.2, 12, 50]) {
    const ticks = valueTicks(max);
    assert.ok(ticks[ticks.length - 1].value >= max - 1e-9, `${max}`);
    assert.ok(ticks.length >= 3 && ticks.length <= 6, `${max}: ${ticks.length}`);
    assert.equal(new Set(ticks.map((t) => t.label)).size, ticks.length, `${max}`);
  }
});

test("titleCase capitalizes a heading, keeping small words lowercase", () => {
  assert.equal(titleCase("Little signal in the Caribbean and east of the islands."), "Little Signal in the Caribbean and East of the Islands.");
  assert.equal(titleCase("Some signal east of the islands. the rest is quiet."), "Some Signal East of the Islands. The Rest Is Quiet.");
});
