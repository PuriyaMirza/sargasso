import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { emptyWeeks, formatKg, nearestTrap, nearestWeek, placeLabels, placeNames, readings, trapRadius, trapScale, type BaseMap, type Caricoos } from "./traps.ts";

const station = (id: string, date: string, avg: number | null) => ({ id, name: id, lat: 17.94, lon: -67.05, date, kg: 0, avg, avg_n: 1 });
const week = (date: string, ...kg: (number | null)[]) => ({ date, median: 0, n: 0, kg });
const DATA: Caricoos = {
  source: "", units: "", average_from: "2022-05-06",
  stations: [station("low", "2026-12-15", 1), station("high", "2026-12-08", 9), station("retired", "2021-07-20", null)],
  weeks: [week("2021-07-06", null, 2, 3), week("2021-07-13", 1, 2, null), week("2021-07-20", 1, 2, 3), week("2021-07-27", 1, 2, null),
    week("2026-12-08", 0, 0, null), week("2026-12-15", 0, null, null)],
};
const shown = (view: "average" | number) => readings(DATA, view).map((r) => [r.station.id, r.kg]);

test("readings: the average view lists today's traps, highest first", () => {
  assert.deepEqual(shown("average"), [["high", 9], ["low", 1]]);
});

test("readings: a trap in use without a good reading shows as null, one not in use is left out", () => {
  assert.deepEqual(shown(0), [["high", 2], ["retired", 3]]); // "low" had not started yet
  assert.deepEqual(shown(1), [["high", 2], ["low", 1], ["retired", null]]); // between two of its readings
  assert.deepEqual(shown(3), [["high", 2], ["low", 1]]); // after its last one
  assert.deepEqual(shown(5), [["high", null], ["low", 0]]); // still in use, missed this visit; and 0 is a reading
});

test("weeks with nothing caught count from the start of the averages, and a missed reading isn't one", () => {
  assert.equal(emptyWeeks(DATA, "low"), 2);
  assert.equal(emptyWeeks(DATA, "high"), 1);
});

test("the nearest visit in time", () => {
  assert.equal(nearestWeek(DATA.weeks, Date.parse("2021-07-15")), 1);
  assert.equal(nearestWeek(DATA.weeks, Date.parse("2019-01-01")), 0);
  assert.equal(nearestWeek(DATA.weeks, Date.parse("2030-01-01")), 5);
});

test("kg: a small catch is never written as 0, and 10 has no decimals", () => {
  assert.deepEqual([0, 0.02, 0.28, 9.94, 9.96, 14.33, 218.9].map(formatKg), ["0", "<0.1", "0.3", "9.9", "10", "14", "219"]);
});

test("circles: four times the catch is four times the area", () => {
  assert.equal(trapRadius(20, 4) / trapRadius(5, 4), 2);
  assert.deepEqual([320, 390, 750, 1300].map(trapScale), [3.4, 3.4, 5, 6]);
});

test("the nearest trap, within reach or inside its circle", () => {
  const traps = [{ id: "a", x: 0, y: 0, r: 5 }, { id: "b", x: 30, y: 0, r: 60 }];
  assert.equal(nearestTrap({ x: 10, y: 0 }, traps, 24), "a");
  assert.equal(nearestTrap({ x: 85, y: 0 }, traps, 24), "b"); // inside b's big circle
  assert.equal(nearestTrap({ x: 0, y: 70 }, traps, 24), null);
});

test("numbers go inside big circles, else beside them, and never over another circle or number", () => {
  const marks = [
    { id: "big", x: 100, y: 100, r: 30, w: 20, h: 12 },
    { id: "small", x: 142, y: 100, r: 5, w: 20, h: 12 },
    { id: "edge", x: 188, y: 100, r: 5, w: 20, h: 12 },
    { id: "zero", x: 100, y: 20, r: 5, w: 0, h: 12 },
  ];
  const { sides } = placeLabels(marks, 200, 200);
  assert.deepEqual(Object.fromEntries(sides), { big: "inside", small: "right", edge: "below" }); // "edge" has no room to its right, and "small" took the left
  assert.equal(placeLabels(marks, 200, 200, [{ left: 140, right: 200, top: 0, bottom: 200 }]).sides.has("edge"), false); // no free place: left out
  const covered = [{ id: "huge", x: 100, y: 100, r: 60, w: 20, h: 12 }, { id: "on top", x: 85, y: 100, r: 10, w: 0, h: 12 }];
  assert.equal(placeLabels(covered, 200, 200).sides.get("huge"), "inside-top"); // a small circle covers its middle
});

test("place names move a little to clear a circle, and are left out where there's no room", () => {
  const box = (left: number, top: number) => ({ left, right: left + 20, top, bottom: top + 10 });
  const wall = { left: 60, right: 100, top: 0, bottom: 100 };
  // free as it is; over the first name, so higher; over the left edge, so to the right; nothing free within reach
  assert.deepEqual(placeNames([box(30, 50), box(32, 45), box(-5, 20), box(75, 50)], 100, 100, [wall]), [[0, 0], [0, -6], [10, 0], null]);
});

// The real base map (pipeline/parguera.py): every trap stands inside both pictures.
test("the base map covers every trap", () => {
  const base: BaseMap = JSON.parse(readFileSync("public/data/parguera/base.json", "utf8"));
  for (const { bounds: [w, s, e, n] } of [base.overview, base.detail]) {
    for (const [lon, lat] of [[-67.00227, 17.94434], [-67.07694, 17.96876], [-67.06234, 17.97378], [-67.04, 17.9392]]) {
      assert.ok(lon > w && lon < e && lat > s && lat < n);
    }
  }
  assert.deepEqual(base.depth.map(([m]) => m), [...base.depth.map(([m]) => m)].sort((a, b) => a - b));
});
