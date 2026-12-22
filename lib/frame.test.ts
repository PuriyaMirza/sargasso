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
  decode,
  densityFrame,
  densityPosition,
  DENSITY_TOP,
  formatDataDate,
  formatDateRange,
  luminance,
  monthScore,
  paintClouds,
  CLOUD_BASE_RGB,
  cloudDensity,
  pixelAt,
  scalePosition,
  WATER_AFAI,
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

test("plain water stays at the bottom and faint signal is lifted", () => {
  const enc = latest.encoding;
  const codeOf = (afai: number) => Math.round(enc.first_code + ((afai - enc.afai_min) / (enc.afai_max - enc.afai_min)) * (enc.last_code - enc.first_code));
  assert.equal(scalePosition(codeOf(WATER_AFAI - 0.0003), enc), 0);
  // A quarter of the way from water to the top shows about halfway up the scale.
  const quarter = scalePosition(codeOf(WATER_AFAI + 0.25 * (enc.afai_max - WATER_AFAI)), enc) as number;
  assert.ok(quarter > 0.45 && quarter < 0.55, `quarter sits at ${quarter}`);
  // Never darker for a higher value.
  let previous = -1;
  for (let code = enc.first_code; code <= enc.last_code; code++) {
    const t = scalePosition(code, enc) as number;
    assert.ok(t >= previous);
    previous = t;
  }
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

test("USF density: linear from 0 to USF's 0.4% top, thin scatter stays dark", () => {
  const enc = densityFrame(density).encoding;
  assert.equal(densityPosition(0, enc), null);
  assert.equal(densityPosition(1, enc), 0); // zero cover
  // The top code is the top of the stored range: 0.4% now, 0.1% in files made before 2026-12-18.
  assert.equal(densityPosition(255, enc), Math.min(1, enc.afai_max / DENSITY_TOP));
  const quarter = 1 + Math.round(254 / 4); // a quarter of the stored range
  assert.ok(Math.abs(densityPosition(quarter, enc)! - (quarter - 1) / 254 * (enc.afai_max / DENSITY_TOP)) < 1e-9);
  // 0.01% cover, typical scatter, sits near the bottom of the scale.
  const code = 1 + Math.round((0.01 / enc.afai_max) * 254);
  assert.ok(densityPosition(code, enc)! < 0.05);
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

test("gap filling closes a pin-hole but leaves a large gap as no data", async () => {
  const { fillSmallGaps } = await import("./frame.ts");
  const w = 21, h = 21;
  const c = new Uint8Array(w * h).fill(50);
  c[3 * w + 3] = 0; // a single cloud pixel
  for (let y = 8; y < 21; y++) for (let x = 8; x < 21; x++) c[y * w + x] = 0; // a 13x13 cloud
  const out = fillSmallGaps(c, w, h);
  assert.equal(out[3 * w + 3], 50, "the pin-hole takes its neighbours' value");
  assert.equal(out[15 * w + 15], 0, "the middle of the large gap stays no data");
  assert.equal(out[0], 50, "data is unchanged");
  const hole = new Uint8Array(w * h).fill(50);
  for (let y = 8; y < 12; y++) for (let x = 8; x < 12; x++) hole[y * w + x] = 0; // a 4x4 hole
  assert.ok(fillSmallGaps(hole, w, h).every((v) => v === 50), "a 4 px hole is closed");
});

test("paintClouds paints gaps inside the coverage and leaves the rest", () => {
  const grid = { bounds: { west: -80, south: 10, east: -70, north: 20 }, width: 20, height: 20 };
  const n = 400;
  const rgba = new Uint8ClampedArray(n * 4);
  const inside = new Uint8Array(n).fill(1);
  for (let i = 0; i < n; i++) {
    const x = i % 20;
    if (x >= 10) rgba.set([10, 20, 30, 255], i * 4); // data on the east half
    if (x < 2) inside[i] = 0; // outside the coverage on the far west
  }
  paintClouds(rgba, inside, grid);
  // Outside the coverage stays transparent.
  assert.equal(rgba[(10 * 20 + 0) * 4 + 3], 0);
  // Deep inside the gap: opaque, and lighter than the base (cloud on top).
  const deep = (10 * 20 + 6) * 4;
  assert.equal(rgba[deep + 3], 255);
  assert.ok(rgba[deep] > CLOUD_BASE_RGB[0]);
  // Data far from the gap is untouched; data at the edge is only veiled.
  assert.deepEqual([...rgba.slice((10 * 20 + 19) * 4, (10 * 20 + 19) * 4 + 4)], [10, 20, 30, 255]);
  assert.ok(rgba[(10 * 20 + 10) * 4] > 10);
});

test("cloud texture is fixed to the map and stays in 0..1", () => {
  assert.equal(cloudDensity(-75.3, 18.2), cloudDensity(-75.3, 18.2));
  for (let i = 0; i < 200; i++) {
    const d = cloudDensity(-98 + i * 0.3, i * 0.19);
    assert.ok(d >= 0 && d <= 1);
  }
});

test("paintClouds handles a cloud touching the image corner", () => {
  const grid = { bounds: { west: -80, south: 10, east: -70, north: 20 }, width: 9, height: 7 };
  const n = 63;
  const rgba = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) if (i % 9 < 5 || Math.floor(i / 9) < 3) rgba.set([10, 20, 30, 255], i * 4);
  paintClouds(rgba, new Uint8Array(n).fill(1), grid);
  for (let i = 0; i < n; i++) assert.equal(rgba[i * 4 + 3], 255); // every gap painted, no out-of-range reads
  assert.ok(rgba[(n - 1) * 4] > 100); // the corner is cloud-white, not base gray
});

test("the month grid scores the two combined regions, not the mean of all four", () => {
  const month = { month: "2026-10", frames: 31, data_fraction: 1 };
  const regions = { gulf: { index: 9, data_fraction: 1 }, caribbean: { index: 1, data_fraction: 1 } };
  assert.equal(monthScore({ ...month, regions, combined: { index: 0.5, data_fraction: 1 } }), 0.5);
  assert.equal(monthScore({ ...month, regions, combined: { index: 0, data_fraction: 1 } }), 0);
  assert.equal(monthScore({ ...month, regions, combined: { index: null, data_fraction: 0 } }), null);
  assert.equal(monthScore({ ...month, regions }), null); // no combined index yet: a striped cell, not a wrong one
  assert.equal(monthScore({ month: "2017-01", missing: true }), null);
});

test("every month in the published index has a score, except the missing ones", () => {
  const monthly = JSON.parse(readFileSync(new URL("../public/data/monthly.json", import.meta.url), "utf8"));
  for (const m of monthly.months) assert.equal(monthScore(m) === null, Boolean(m.missing), m.month);
});
