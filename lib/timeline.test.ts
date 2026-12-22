import assert from "node:assert/strict";
import { test } from "node:test";

import { frameWindow, labelStops, spanMonths, yearStops } from "./timeline.ts";

test("the window holds the chosen frame and counts back from the newest", () => {
  assert.deepEqual(frameWindow(120, 119, 12), [108, 119]);
  assert.deepEqual(frameWindow(120, 108, 12), [108, 119]);
  assert.deepEqual(frameWindow(120, 107, 12), [96, 107]);
  assert.deepEqual(frameWindow(14, 1, 12), [0, 11]); // the oldest stretch is full length too
  assert.deepEqual(frameWindow(118, 4, 36), [0, 35]); // June 2017 with 3 years chosen
  assert.deepEqual(frameWindow(5, 4, 12), [0, 4]);
  assert.deepEqual(frameWindow(0, 0, 12), [0, 0]);
});

test("labels: every third month or seventh day, plus the last, never crowded", () => {
  assert.deepEqual(labelStops(12), [0, 3, 6, 9, 11]);
  assert.deepEqual(labelStops(30), [0, 7, 14, 21, 29]);
  assert.deepEqual(labelStops(1), [0]);
  assert.deepEqual(labelStops(0), []);
});

/** Every month from `from` on, `n` of them, as "YYYY-MM". */
const keys = (year: number, month: number, n: number) =>
  Array.from({ length: n }, (_, i) => `${year + Math.floor((month - 1 + i) / 12)}-${String(((month - 1 + i) % 12) + 1).padStart(2, "0")}`);

test("a span is whole years, or the whole record", () => {
  assert.equal(spanMonths(1, 118), 12);
  assert.equal(spanMonths(5, 118), 60);
  assert.equal(spanMonths("all", 118), 118);
  assert.deepEqual(frameWindow(118, 3, spanMonths("all", 118)), [0, 117]);
});

test("long spans label where each year starts, plus the last month", () => {
  assert.deepEqual(yearStops(keys(2021, 12, 60)), [1, 13, 25, 37, 49, 59]); // Dec 2021 to Nov 2026
  assert.deepEqual(yearStops(keys(2017, 2, 118)), [0, 11, 23, 35, 47, 59, 71, 83, 95, 117]); // Feb 2017 to Nov 2026: 2026 is too close to the end
  assert.deepEqual(yearStops(keys(2024, 2, 36)), [0, 11, 23, 35]); // 2027 is the last stop: no second label on it
  assert.deepEqual(yearStops([]), []);
  assert.deepEqual(yearStops(["2026-11"]), [0]);
});
