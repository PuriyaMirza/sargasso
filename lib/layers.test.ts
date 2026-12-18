// Tests for the switchable data layers (lib/layers.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { BEACHING_FILTER, beachingLevels, formatMillions, isBeachingShown, outlookBars, readOutlook } from "./layers.ts";
import type { Coastal } from "./frame.ts";

const coastal: Coastal = {
  date: "2026-12-16",
  source: "NOAA SIR",
  source_url: "https://cwcgom.aoml.noaa.gov/SIR/",
  image: "coastal-risk.geojson",
  note: "",
  stretches: { low: 8187, warning: 1057, medium: 1212, high: 356 },
};

test("beaching risk drops the Warning level and keeps Medium and High", () => {
  assert.equal(isBeachingShown(0), false);
  assert.equal(isBeachingShown(1), false);
  assert.equal(isBeachingShown(2), true);
  assert.equal(isBeachingShown(3), true);
  assert.equal(isBeachingShown(Number.NaN), false);
  assert.deepEqual(BEACHING_FILTER, [">=", ["get", "risk"], 2]);
  assert.deepEqual(beachingLevels(coastal).map((l) => [l.name, l.count]), [["Medium", 1212], ["High", 356]]);
});

test("the committed coastal GeoJSON has stretches that pass the filter", () => {
  const geo = JSON.parse(readFileSync(new URL("../public/data/coastal-risk.geojson", import.meta.url), "utf8"));
  const risks: number[] = geo.features.map((f: { properties: { risk: number } }) => f.properties.risk);
  assert.ok(risks.some(isBeachingShown), "no Medium or High stretch");
  assert.ok(risks.every((r) => [1, 2, 3].includes(r)), "unexpected risk number");
});

test("the committed usf-outlook.json reads and adds up", () => {
  const o = readOutlook(JSON.parse(readFileSync(new URL("../public/data/usf-outlook.json", import.meta.url), "utf8")));
  assert.ok(o, "usf-outlook.json didn't pass readOutlook");
  assert.equal(o.units, "metric tons, wet weight");
  const sum = o.regions.reduce((s, r) => s + r.tons, 0);
  // USF rounds each bar's label, so the regions add up to the total only roughly.
  assert.ok(Math.abs(sum - o.total.tons) / o.total.tons < 0.15, `regions add to ${sum}, total ${o.total.tons}`);
});

test("readOutlook rejects broken files", () => {
  const good = JSON.parse(readFileSync(new URL("../public/data/usf-outlook.json", import.meta.url), "utf8"));
  assert.ok(readOutlook(good));
  assert.equal(readOutlook(null), null);
  assert.equal(readOutlook({ ...good, month: "November" }), null);
  assert.equal(readOutlook({ ...good, regions: [] }), null);
  assert.equal(readOutlook({ ...good, regions: [{ id: "x", name: "X", tons: -1 }] }), null);
  assert.equal(readOutlook({ ...good, total: { name: "All", tons: "1.1M" } }), null);
  assert.equal(readOutlook({ ...good, source_url: "https://example.com/x.pdf" }), null);
});

test("outlook bars are shares of the largest region; millions print as USF prints them", () => {
  const o = readOutlook(JSON.parse(readFileSync(new URL("../public/data/usf-outlook.json", import.meta.url), "utf8")))!;
  const bars = outlookBars(o);
  assert.equal(Math.max(...bars.map((b) => b.share)), 1);
  assert.ok(bars.every((b) => b.share >= 0 && b.share <= 1));
  assert.equal(formatMillions(1_100_000), "1.1");
  assert.equal(formatMillions(550_000), "0.55");
  assert.equal(formatMillions(10_000), "0.01");
  assert.equal(formatMillions(0), "0");
});
