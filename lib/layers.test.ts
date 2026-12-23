// Tests for the switchable data layers (lib/layers.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { BEACHING_FILTER, beachingLevels, beachingUrl, coverUrl, formatMillions, isBeachingShown, regionFullName, formatTons, percentChange, readHistory, readOutlook } from "./layers.ts";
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

test("USF's regions are spelled out, and tonnage prints as USF prints it", () => {
  assert.equal(regionFullName({ name: "W Caribbean" }), "Western Caribbean");
  assert.equal(regionFullName({ name: "E Atlantic" }), "Eastern Atlantic");
  assert.equal(regionFullName({ name: "Gulf of Mexico" }), "Gulf of Mexico");
  assert.equal(formatTons(550_000), "550,000");
  assert.equal(formatMillions(1_100_000), "1.1");
  assert.equal(formatMillions(550_000), "0.55");
  assert.equal(formatMillions(10_000), "0.01");
  assert.equal(formatMillions(0), "0");
});

const HISTORY = {
  cover: { encoding: { nodata: 0, first_code: 1, last_code: 255, cover_min: 0, cover_max: 0.4 } },
  cover_days: [{ date: "2026-12-17", regions: ["JAMAICA"] }],
  cover_months: [{ month: "2025-05", days: ["2025-05-07"], regions: ["JAMAICA"] }],
  beaching_days: [{ date: "2026-12-16" }],
  beaching_months: [{ month: "2025-07", days: ["2025-07-07"] }],
};

test("history.json: checked for shape, broken files give null", () => {
  assert.ok(readHistory(HISTORY));
  assert.equal(readHistory(null), null);
  assert.equal(readHistory({ ...HISTORY, cover_days: [{ date: "17 Dec" }] }), null);
  assert.equal(readHistory({ ...HISTORY, beaching_months: [{ month: "2025-13" }] }), null);
  assert.equal(readHistory({ ...HISTORY, cover: {} }), null);
});

test("history URLs: a file only for days and months that have one", () => {
  const h = readHistory(HISTORY)!;
  assert.equal(coverUrl({ kind: "day", date: "2026-12-17" }, h), "/data/cover-days/2026-12-17.png");
  assert.equal(coverUrl({ kind: "day", date: "2026-12-16" }, h), null);
  assert.equal(coverUrl({ kind: "month", month: "2025-05" }, h), "/data/cover-months/2025-05.png");
  assert.equal(coverUrl({ kind: "month", month: "2016-07" }, h), null); // before USF's archive
  assert.equal(coverUrl({ kind: "now" }, h), null); // Now uses density.png
  assert.equal(beachingUrl({ kind: "now" }, "coastal-risk.geojson", h), "/data/coastal-risk.geojson");
  assert.equal(beachingUrl({ kind: "day", date: "2026-12-16" }, null, h), "/data/beaching-days/2026-12-16.geojson");
  assert.equal(beachingUrl({ kind: "day", date: "2026-12-17" }, null, h), null);
  assert.equal(beachingUrl({ kind: "month", month: "2025-07" }, null, h), "/data/beaching-months/2025-07.geojson");
  assert.equal(beachingUrl({ kind: "month", month: "2025-07" }, null, null), null);
});

test("percentChange gives a signed whole percent, or null without a usable earlier amount", () => {
  assert.equal(percentChange(180000, 510000), "−65%");
  assert.equal(percentChange(112, 100), "+12%");
  assert.equal(percentChange(1000, 1001), "0%");
  assert.equal(percentChange(0, 500), "−100%");
  assert.equal(percentChange(500, 0), null);
  assert.equal(percentChange(500, undefined), null);
});

test("readOutlook keeps the month before only when it is well formed and really the month before", () => {
  const good = JSON.parse(readFileSync(new URL("../public/data/usf-outlook.json", import.meta.url), "utf8"));
  // A made-up November file, so the test doesn't depend on the committed month.
  const previous = { ...good.previous, month: "2026-10" };
  const nov = { ...good, month: "2026-11", previous };
  const p = readOutlook(nov)?.previous;
  assert.ok(p);
  assert.deepEqual(Object.keys(p.regions).sort(), good.regions.map((r: { id: string }) => r.id).sort());
  const sum = Object.values(p.regions).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - p.total) / p.total < 0.15);
  assert.ok(readOutlook({ ...nov, month: "2027-01", previous: { ...previous, month: "2026-12" } })?.previous);
  for (const bad of [undefined, null, { ...previous, month: "2026-09" }, { ...previous, total: -1 },
    { ...previous, regions: { gom: "x" } }, { ...previous, source_url: "https://example.com/" }]) {
    const o = readOutlook({ ...nov, previous: bad });
    assert.ok(o);
    assert.equal(o.previous, undefined);
  }
});
