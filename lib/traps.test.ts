import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { formatKg, formatLongDate, heavyWeeks, homeView, isCurrent, nearestTrap, placeLabels, placeNames, placeTip, snapshot, trapRadius, trapScale, type BaseMap, type Bounds, type Caricoos } from "./traps.ts";

const station = (id: string, date: string, avg: number | null) => ({ id, name: id, lat: 17.94, lon: -67.05, date, kg: 0, avg, avg_n: 1 });
const week = (date: string, ...kg: (number | null)[]) => ({ date, median: 0, n: 0, kg });
const DATA: Caricoos = {
  source: "", units: "", average_from: "2022-05-06",
  stations: [station("low", "2026-12-15", 1), station("high", "2026-12-08", 9), station("retired", "2021-07-20", null)],
  weeks: [week("2021-07-06", null, 2, 3), week("2021-07-13", 1, 2, null),
    { ...week("2021-07-20", 1, 2, 3), since: { retired: "2021-07-06" } }, week("2021-07-27", 1, 2, null),
    week("2026-12-08", 0, 0, null), week("2026-12-15", 0, null, null)],
};
const view = (name: "month" | "week", data = DATA) => snapshot(data).views[name].map((r) => [r.station.id, r.kg]);

test("this month is the mean of its good readings, this week the latest visit; traps no longer used are left out", () => {
  const data = { ...DATA, weeks: [...DATA.weeks.slice(0, 4), week("2026-12-01", 3, 0, null), week("2026-12-08", 0, 8, null), week("2026-12-15", 0, null, null)] };
  assert.deepEqual(view("month", data), [["high", 4], ["low", 1]]); // a missed reading isn't a 0
  assert.deepEqual(view("week", data), [["low", 0], ["high", null]]); // no good reading comes last
  assert.equal(snapshot(data).visits, 3);
  assert.deepEqual(snapshot(data).views.month[0].weekly, [0, 8, null]);
});

test("the usual catch is the same month's, from the start of the averages to last year", () => {
  const data = { ...DATA, weeks: [week("2021-12-07", 90, 90, null), week("2022-12-06", 4, null, null), week("2025-12-09", 0, null, null), week("2026-06-09", 50, 50, null), week("2026-12-08", 1, 2, null)] };
  const { views, years } = snapshot(data);
  assert.deepEqual(Object.fromEntries(views.month.map((r) => [r.station.id, r.usual])), { low: 2, high: null });
  assert.deepEqual(years, ["2022", "2025"]);
  assert.equal(snapshot(DATA).years, null); // no December before this one
});

test("a catch that may cover more than a week says when its trap was last weighed", () => {
  const data = { ...DATA, weeks: [...DATA.weeks.slice(0, 5), { ...week("2026-12-15", 5, 0, null), since: { low: "2026-12-01" } }] };
  assert.deepEqual(snapshot(data).views.week.map((r) => r.since), ["2026-12-01", undefined]);
  assert.equal(snapshot(data).views.month.find((r) => r.station.id === "low")!.since, "2026-12-01");
});

test("old readings aren't called this month or this week", () => {
  assert.deepEqual(isCurrent("2026-12-15", "2026-12-23"), { month: true, week: true });
  assert.deepEqual(isCurrent("2026-12-29", "2027-01-02"), { month: false, week: true });
  assert.deepEqual(isCurrent("2026-12-01", "2026-12-23"), { month: true, week: false });
});

test("two heavy weeks are named only when they make up most of the catch, in one year", () => {
  const weeks = (...kg: number[]) => kg.map((v, i) => ({ date: `${2022 + Math.floor(i / 4)}-12-0${(i % 4) + 1}`, kg: v }));
  assert.equal(heavyWeeks(weeks(0, 0, 0, 0, 19, 7, 0, 2)), "2023");
  assert.equal(heavyWeeks(weeks(19, 0, 0, 0, 7, 0, 0, 2)), null); // two different years
  assert.equal(heavyWeeks(weeks(5, 4, 5, 4, 5, 6, 5, 4)), null); // an even catch
  assert.equal(heavyWeeks(weeks(0, 0, 0, 0, 0, 0)), null);
  assert.equal(heavyWeeks(weeks(0, 0, 0, 0, 19, 0, 0, 0)), null); // one heavy week, not two
  assert.equal(heavyWeeks(weeks(9, 9)), null); // too few to say
});

test("dates in words", () => {
  assert.deepEqual(["2026-12-15", "2026-12-01", "2026-06-22", "2026-06-03", "2026-06-11", "2026-06-30"].map(formatLongDate),
    ["December 15th, 2026", "December 1st, 2026", "June 22nd, 2026", "June 3rd, 2026", "June 11th, 2026", "June 30th, 2026"]);
});

test("home view: the map's own shape, all of the focus, inside the limits", () => {
  const focus: Bounds = [-67.0845, 17.9345, -66.9925, 17.978], limits: Bounds = [-67.108, 17.89, -66.968, 17.99];
  const near = (a: number, b: number, within: number) => assert.ok(Math.abs(a - b) < within, `${a} is not ${b}`);
  for (const [width, height] of [[320, 356], [390, 356], [768, 461], [926, 590], [999, 480]]) {
    const { bounds: [w, s, e, n], zoom } = homeView(width, height, focus, limits);
    assert.ok(w <= focus[0] + 1e-9 && s <= focus[1] + 1e-9 && e >= focus[2] - 1e-9 && n >= focus[3] - 1e-9, `${width} px cuts off the focus`);
    assert.ok(w >= limits[0] - 1e-9 && s >= limits[1] - 1e-9 && e <= limits[2] + 1e-9 && n <= limits[3] + 1e-9, `${width} px leaves the limits`);
    near(e - w, (width * 360) / (512 * 2 ** zoom), 1e-9); // degrees: as wide as the map is at that zoom
    near(((n - s) / Math.cos((((n + s) / 2) * Math.PI) / 180) / (e - w)) * width, height, 0.01); // px: and not stretched
  }
  const { bounds: [w, s, e, n] } = homeView(2200, 640, focus, limits); // a very wide screen: no empty band beside the picture
  near(w, limits[0], 1e-9); near(e, limits[2], 1e-9);
  assert.ok(s < 17.9379 && n > 17.9738, "every trap still shows");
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
  const { sides, onGold } = placeLabels(marks, 200, 200);
  assert.deepEqual(Object.fromEntries(sides), { big: "inside", small: "right", edge: "below" }); // "edge" has no room to its right, and "small" took the left
  assert.deepEqual([...onGold], ["big"]);
  assert.equal(placeLabels(marks, 200, 200, [{ left: 140, right: 200, top: 0, bottom: 200 }]).sides.has("edge"), false); // no free place: left out
  const covered = [{ id: "huge", x: 100, y: 100, r: 60, w: 20, h: 12 }, { id: "on top", x: 85, y: 100, r: 10, w: 0, h: 12 }];
  assert.equal(placeLabels(covered, 200, 200).sides.get("huge"), "inside-top"); // a small circle covers its middle
});

test("two numbers never sit so close that they read as one", () => {
  const pair = [{ id: "a", x: 50, y: 100, r: 10, w: 20, h: 12 }, { id: "b", x: 105, y: 100, r: 5, w: 14, h: 12 }];
  assert.deepEqual(Object.fromEntries(placeLabels(pair, 124, 200).sides), { a: "right", b: "below" }); // a's number ends at 84; to b's left it would start at 82, to its right it leaves the map
  assert.deepEqual(Object.fromEntries(placeLabels([pair[0], { ...pair[1], x: 110 }], 129, 200).sides), { a: "right", b: "below" }); // 3 px between them is still too close
  assert.deepEqual(Object.fromEntries(placeLabels([pair[0], { ...pair[1], x: 111 }], 129, 200).sides), { a: "right", b: "left" }); // 4 px is enough
});

test("a number may lie wholly on a bigger circle, but not across its edge", () => {
  const huge = { id: "huge", x: 100, y: 100, r: 60, w: 20, h: 12 };
  const middle = placeLabels([huge, { id: "small", x: 100, y: 108, r: 6, w: 20, h: 12 }], 200, 200);
  assert.deepEqual(Object.fromEntries(middle.sides), { huge: "inside-top", small: "right" });
  assert.deepEqual([...middle.onGold], ["huge", "small"]); // both need dark ink
  const edge = placeLabels([huge, { id: "small", x: 140, y: 100, r: 6, w: 20, h: 12 }], 200, 200);
  assert.equal(edge.sides.get("small"), "below"); // to the right it would cross the big circle's edge, to the left it would touch the big one's number
});

test("place names move a little to clear a circle, and are left out where there's no room", () => {
  const box = (left: number, top: number) => ({ left, right: left + 20, top, bottom: top + 10 });
  const wall = { left: 60, right: 100, top: 0, bottom: 100 };
  const circle = { id: "a", x: 20, y: 84, r: 10, w: 0, h: 0 };
  const names = [box(30, 50), box(32, 45), box(-5, 20), box(75, 50), box(10, 70)];
  const moves = placeNames(names, 100, 100, [circle], [wall]);
  assert.deepEqual(moves[0], [0, 0]); // free as it is
  assert.equal(moves[3], null); // nothing free within reach
  const now = names.flatMap((n, i) => { const m = moves[i]; return m ? [{ left: n.left + m[0], right: n.right + m[0], top: n.top + m[1], bottom: n.bottom + m[1] }] : []; });
  assert.equal(now.length, 4);
  now.forEach((a, i) => {
    assert.ok(a.left >= 0 && a.right <= wall.left && a.top >= 0 && a.bottom <= 100, `name ${i} is off the map or over the wall`);
    assert.ok(Math.hypot(circle.x - Math.min(Math.max(circle.x, a.left), a.right), circle.y - Math.min(Math.max(circle.y, a.top), a.bottom)) >= circle.r, `name ${i} covers the circle`);
    for (const b of now.slice(i + 1)) assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top, `name ${i} covers another`);
  });
});

test("the box that names a trap stays on the map and off the zoom buttons", () => {
  const buttons = { left: 260, right: 310, top: 10, bottom: 100 };
  const tip = (x: number, y: number, r = 5) => placeTip(190, 80, { x, y, r }, 320, 356, [buttons]);
  assert.deepEqual(tip(160, 200), [65, 107]); // above the trap
  assert.deepEqual(tip(75, 60), [8, 73]); // no room above: below, slid in from the left edge
  assert.deepEqual(tip(250, 140), [122, 153]); // above it would cover the buttons: below
  assert.deepEqual(tip(160, 180, 100), [65, 140]); // a circle with no room around it: over its middle
  const everywhere = [{ left: 0, right: 320, top: 0, bottom: 180 }, { left: 0, right: 100, top: 300, bottom: 356 }];
  assert.deepEqual(placeTip(190, 80, { x: 160, y: 230, r: 5 }, 320, 356, everywhere), [65, 243]); // nothing is free: the spot that covers least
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
