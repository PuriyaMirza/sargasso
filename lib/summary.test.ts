// Tests for the plain-language summary sentences (lib/summary.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";

import { headline, joinList, placeSentence, regionStatus, windowLabel, type PlaceSummary, type RegionSummary, type Summary } from "./summary.ts";

const region = (id: string, amount: RegionSummary["amount"], extra: Partial<RegionSummary> = {}): RegionSummary =>
  ({ id, name: id, value: 0.1, data_fraction: 0.8, amount, level: "usual", trend: null, usually_quiet: false, ...extra });
const place = (amount: PlaceSummary["amount"], extra: Partial<PlaceSummary> = {}): PlaceSummary =>
  ({ name: "Cancún", lon: -86.85, lat: 21.16, value: 0.1, data_fraction: 1, amount, level: "usual", trend: null, usually_quiet: true, ...extra });
const summary = (regions: RegionSummary[]): Summary =>
  ({ window: ["2026-11-10", "2026-11-17", "2026-11-24", "2026-12-01"], compare_month: 11, history_from: "2016-07", ring_km: [10, 50], regions, places: [] });

test("lists read naturally", () => {
  assert.equal(joinList(["a"]), "a");
  assert.equal(joinList(["a", "b"]), "a and b");
  assert.equal(joinList(["a", "b", "c"]), "a, b and c");
});

test("the headline groups regions by amount, busiest first, clouds last", () => {
  const s = summary([region("gulf", "busy"), region("caribbean", "quiet"), region("cwa", "quiet"), region("wa", "cloudy")]);
  assert.equal(headline(s), "Busy in the Gulf of Mexico. Quiet in the Caribbean and the Atlantic east of the islands. Too cloudy to tell in the Atlantic off the US.");
});

test("a region's status mentions the season only when it says something", () => {
  assert.equal(regionStatus(region("gulf", "busy", { level: "above" }), 11), "Busy, busier than usual for November");
  assert.equal(regionStatus(region("caribbean", "quiet", { usually_quiet: true, trend: "falling" }), 11), "Quiet, normal for November, falling");
  assert.equal(regionStatus(region("wa", "cloudy"), 11), "Too cloudy to tell");
});

test("a place's sentence never claims more than the category", () => {
  assert.equal(placeSentence(place("quiet"), 11), "Quiet offshore lately. That’s normal for November.");
  assert.equal(placeSentence(place("busy", { level: "well_above" }), 7), "A strong signal offshore lately, much busier than usual for July.");
  assert.equal(placeSentence(place("some", { level: null }), 7), "Some signal offshore lately.");
  assert.equal(placeSentence(place("cloudy"), 7), "Too cloudy lately to tell.");
  for (const s of [placeSentence(place("busy", { level: "above" }), 7), placeSentence(place("some"), 3)]) {
    assert.doesNotMatch(s, /\b(tons?|percent|forecast|beach)\b/i);
  }
});

test("an unreliable region or place makes no call", () => {
  const s = summary([region("gulf", "unreliable"), region("caribbean", "quiet")]);
  assert.equal(headline(s), "Quiet in the Caribbean. No call for the Gulf of Mexico: its readings aren’t reliable this time of year.");
  assert.equal(regionStatus(region("gulf", "unreliable"), 11), "Not reliable this time of year");
  assert.match(placeSentence(place("unreliable"), 11), /^No call/);
});

test("the window reads as dates", () => {
  assert.equal(windowLabel(summary([])), "10 November to 1 December");
});
