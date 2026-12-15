// Run with `npm test`. Node runs TypeScript directly; no extra tools needed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  anomalyPosition,
  buildDensityLut,
  buildLut,
  colorAt,
  colorize,
  colorizeAnomaly,
  fadeFilled,
  fillGaps,
  frameKey,
  weekBefore,
  decode,
  densityFrame,
  densityPosition,
  DENSITY_FLOOR,
  formatDataDate,
  formatDateRange,
  luminance,
  pixelAt,
  scalePosition,
  type Density,
  type Latest,
} from "./frame.ts";

const latest: Latest = JSON.parse(readFileSync("public/data/latest.json", "utf8"));

test("points land on the same PNG pixels the Python pipeline computes", () => {
  // Expected values computed in Python from latest.json with the formulas in
  // grid.py (see docs/DECISIONS.md, Phase 2), not with this file's code.
  const expected: [string, number, number, number, number][] = [
    ["Barbados", -59.55, 13.17, 854, 619],
    ["Puerto Rico", -66.5, 18.2, 700, 503],
    ["Mérida", -89.6, 20.97, 187, 437],
    ["south-west corner", -98.0, 0.0, 0, 914],
    ["north-east corner", -38.0, 38.0, 1333, 0],
  ];
  for (const [name, lng, lat, x, y] of expected) {
    assert.deepEqual(pixelAt(latest, lng, lat), { x, y }, name);
  }
});

test("points outside the image have no pixel", () => {
  assert.equal(pixelAt(latest, -100, 20), null);
  assert.equal(pixelAt(latest, -60, 40), null);
  assert.equal(pixelAt(latest, -60, -1), null);
});

test("decode matches the encoding in latest.json", () => {
  const enc = latest.encoding;
  assert.equal(decode(0, enc), null);
  assert.equal(decode(1, enc), enc.afai_min);
  assert.ok(Math.abs((decode(255, enc) as number) - enc.afai_max) < 1e-12);
  assert.equal(scalePosition(0, enc), null);
  assert.equal(scalePosition(1, enc), 0);
  assert.equal(scalePosition(255, enc), 1);
});

test("the color scale gets lighter all the way up", () => {
  let previous = -1;
  for (let i = 0; i <= 254; i++) {
    const l = luminance(colorAt(i / 254));
    assert.ok(l >= previous, `step ${i} is darker than step ${i - 1}`);
    previous = l;
  }
  // The top of the scale is clearly visible on the ink ground (WCAG 3:1 for graphics).
  const ink = luminance([0x19, 0x1a, 0x18]);
  const top = luminance(colorAt(1));
  assert.ok((top + 0.05) / (ink + 0.05) >= 3);
});

test("no data stays transparent and data is opaque", () => {
  const lut = buildLut(latest.encoding);
  const rgba = colorize(new Uint8Array([0, 1, 128, 255]), lut);
  assert.equal(rgba[3], 0); // code 0: transparent
  assert.equal(rgba[7], 255);
  assert.equal(rgba[11], 255);
  assert.equal(rgba[15], 255);
  assert.deepEqual([...rgba.slice(12, 15)], colorAt(1));
});

test("data dates read as calendar dates", () => {
  assert.equal(formatDataDate("2026-11-26"), "26 November 2026");
  assert.equal(formatDataDate("2027-01-03"), "3 January 2027");
});

test("History colors: at or below a pixel's usual level is the bottom of the scale", () => {
  const enc = latest.encoding;
  const max = 0.0016;
  const base = 50;
  const step = (enc.afai_max - enc.afai_min) / (enc.last_code - enc.first_code);
  assert.equal(anomalyPosition(40, base, enc, max), 0); // below usual
  assert.equal(anomalyPosition(base, base, enc, max), 0); // usual
  assert.ok(Math.abs((anomalyPosition(base + 10, base, enc, max) ?? -1) - (10 * step) / max) < 1e-9);
  assert.equal(anomalyPosition(255, base, enc, max), 1); // capped at the top
  assert.equal(anomalyPosition(0, base, enc, max), null); // no data this month
  assert.equal(anomalyPosition(60, 0, enc, max), null); // no baseline (land)

  const rgba = colorizeAnomaly(new Uint8Array([0, base, 255]), new Uint8Array([base, base, base]), enc, max);
  assert.equal(rgba[3], 0); // no data stays transparent
  assert.deepEqual([...rgba.slice(4, 8)], [...colorAt(0), 255]);
  assert.deepEqual([...rgba.slice(8, 12)], [...colorAt(1), 255]);
});

test("smoothing keeps no-data pixels, leaves a flat field alone and spreads a spike", async () => {
  const { smoothCodes } = await import("./frame.ts");
  const w = 9, h = 9;
  const flat = new Uint8Array(w * h).fill(40);
  flat[0] = 0; // a no-data pixel
  const out = smoothCodes(flat, w, h, 1.2);
  assert.equal(out[0], 0);
  assert.ok([...out].slice(1).every((c) => c === 40), "a flat field stays flat, even next to no data");
  const spike = new Uint8Array(w * h).fill(20);
  spike[4 * w + 4] = 220;
  const s = smoothCodes(spike, w, h, 1.2);
  assert.ok(s[4 * w + 4] < 220 && s[4 * w + 4] > 20, "the peak is lowered");
  assert.ok(s[4 * w + 5] > 20, "and spread to its neighbours");
});

const density: Density = JSON.parse(readFileSync("public/data/density.json", "utf8"));

test("USF density: points land on the pixels Python computes for density.json", () => {
  // Expected values computed in Python from density.json (grid.py's formulas).
  const f = densityFrame(density);
  assert.deepEqual(pixelAt(f, -86.65, 21.0), { x: 249, y: 432 }, "Cancún");
  assert.deepEqual(pixelAt(f, -59.55, 13.17), { x: 845, y: 613 }, "Barbados");
});

test("USF density: zero is calm water, any cover starts past the navy, the top is 1", () => {
  const enc = densityFrame(density).encoding;
  assert.equal(densityPosition(0, enc), null);
  assert.equal(densityPosition(1, enc), 0); // zero cover
  const faint = densityPosition(2, enc)!; // the smallest cover the PNG can hold
  assert.ok(faint > DENSITY_FLOOR && faint < DENSITY_FLOOR + 0.06);
  assert.equal(densityPosition(255, enc), 1);
  // Square root: a quarter of the top sits halfway up the part above the floor.
  const quarter = 1 + Math.round(254 / 4);
  assert.ok(Math.abs(densityPosition(quarter, enc)! - (DENSITY_FLOOR + (1 - DENSITY_FLOOR) * 0.5)) < 0.01);
});

test("USF density: the lookup table leaves no data transparent and colors zero navy", () => {
  const enc = densityFrame(density).encoding;
  const lut = buildDensityLut(enc);
  assert.equal(lut[3], 0);
  assert.deepEqual([...lut.slice(4, 8)], [...colorAt(0), 255]);
});

test("USF density: the frame URL changes with the week", () => {
  assert.ok(densityFrame(density).url.endsWith(`?v=${density.end}`));
});

test("date ranges read naturally", () => {
  assert.equal(formatDateRange("2026-11-26", "2026-12-02"), "26 November – 2 December 2026");
  assert.equal(formatDateRange("2026-12-03", "2026-12-09"), "3–9 December 2026");
  assert.equal(formatDateRange("2026-12-27", "2027-01-02"), "27 December 2026 – 2 January 2027");
});

test("fillGaps fills only no-data pixels inside coverage, from older data", () => {
  const codes = new Uint8Array([5, 0, 0, 0]);
  const older = new Uint8Array([9, 7, 0, 8]);
  const inside = new Uint8Array([1, 1, 1, 0]);
  const { codes: out, filled } = fillGaps(codes, older, inside);
  assert.deepEqual([...out], [5, 7, 0, 0]); // this week wins; no older data or outside coverage stays a gap
  assert.deepEqual([...filled], [0, 1, 0, 0]);
  assert.deepEqual([...codes], [5, 0, 0, 0]); // input untouched
});

test("fadeFilled scales the alpha of filled pixels only", () => {
  const rgba = new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255]);
  fadeFilled(rgba, new Uint8Array([0, 1]), 0.5);
  assert.deepEqual([...rgba], [1, 2, 3, 255, 4, 5, 6, 128]);
});

test("weekBefore finds the frame 7 days earlier, across a month end", () => {
  const latest = { daily_frames: ["2026-11-28", "2026-12-04", "2026-12-05"] } as unknown as Parameters<typeof weekBefore>[0];
  assert.deepEqual(weekBefore(latest, "2026-12-05"), { url: "/data/daily/2026-11-28.png", date: "2026-11-28" });
  assert.equal(weekBefore(latest, "2026-12-04"), null); // 27 Nov wasn't saved
});

test("frameKey tells a filled frame from the same frame unfilled", () => {
  const f = { url: "/data/daily/2026-12-14.png", width: 1, height: 1, bounds: { west: 0, south: 0, east: 1, north: 1 }, encoding: { nodata: 0, first_code: 1, last_code: 255, afai_min: 0, afai_max: 1 } };
  assert.notEqual(frameKey(f), frameKey({ ...f, fill: { url: "/data/daily/2026-12-07.png", date: "2026-12-07" } }));
});
