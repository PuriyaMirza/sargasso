// Tests for the city markers (lib/cities.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";

import { CITIES, TIER2_ZOOM, cityVisible } from "./cities.ts";
import { REGION } from "./detail.ts";

test("every city sits inside the map's data region, with negative (west) longitude", () => {
  for (const c of CITIES) {
    assert.ok(c.lon < 0 && c.lon >= REGION.west && c.lon <= REGION.east, `${c.name} longitude`);
    assert.ok(c.lat >= REGION.south && c.lat <= REGION.north, `${c.name} latitude`);
  }
});

test("names are unique", () => {
  assert.equal(new Set(CITIES.map((c) => c.name)).size, CITIES.length);
});

test("tier 1 always shows; tier 2 only when zoomed in", () => {
  const big = CITIES.find((c) => c.tier === 1)!;
  const small = CITIES.find((c) => c.tier === 2)!;
  assert.ok(cityVisible(big, 2));
  assert.ok(!cityVisible(small, TIER2_ZOOM - 0.1));
  assert.ok(cityVisible(small, TIER2_ZOOM));
});

test("east-coast Mexican Caribbean towns put their names on the land side (left)", () => {
  for (const name of ["Cancún", "Playa del Carmen", "Tulum"]) {
    assert.equal(CITIES.find((c) => c.name === name)?.side, "left", name);
  }
});
