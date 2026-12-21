import assert from "node:assert/strict";
import { test } from "node:test";

import { frameWindow, labelStops } from "./timeline.ts";

test("the window holds the chosen frame and counts back from the newest", () => {
  assert.deepEqual(frameWindow(120, 119, 12), [108, 119]);
  assert.deepEqual(frameWindow(120, 108, 12), [108, 119]);
  assert.deepEqual(frameWindow(120, 107, 12), [96, 107]);
  assert.deepEqual(frameWindow(14, 1, 12), [0, 1]); // the oldest stretch is shorter
  assert.deepEqual(frameWindow(5, 4, 12), [0, 4]);
  assert.deepEqual(frameWindow(0, 0, 12), [0, 0]);
});

test("labels: every third month or seventh day, plus the last, never crowded", () => {
  assert.deepEqual(labelStops(12), [0, 3, 6, 9, 11]);
  assert.deepEqual(labelStops(30), [0, 7, 14, 21, 29]);
  assert.deepEqual(labelStops(1), [0]);
  assert.deepEqual(labelStops(0), []);
});
