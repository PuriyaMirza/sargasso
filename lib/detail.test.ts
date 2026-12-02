// Tests for the full-detail helpers (lib/detail.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ENCODING,
  MAX_SPAN,
  encodeValue,
  erddapQuery,
  packFrame,
  parseErddapJson,
  parseRequest,
  detailKey,
  snapBox,
  toDetailFrame,
  unpackFrame,
} from "./detail.ts";
import { decode, pixelAt } from "./frame.ts";

test("boxes snap outward to the 0.25 degree grid and stay inside the region", () => {
  assert.deepEqual(snapBox({ west: -66.9, south: 17.8, east: -65.1, north: 18.6 }), { west: -67, south: 17.75, east: -65, north: 18.75 });
  assert.deepEqual(snapBox({ west: -99, south: -1, east: -97.5, north: 1 }), { west: -98, south: 0, east: -97.5, north: 1 });
  assert.equal(snapBox({ west: -70, south: 15, east: -70 + MAX_SPAN + 0.5, north: 16 }), null); // too wide
  assert.equal(snapBox({ west: -30, south: 10, east: -28, north: 11 }), null); // outside
});

test("each date and box has one cache key", () => {
  const box = snapBox({ west: -66.9, south: 17.8, east: -65.1, north: 18.6 })!;
  assert.equal(detailKey("2026-12-01", box), "2026-12-01|-67,17.75,-65,18.75");
  assert.notEqual(detailKey("2026-12-01", box), detailKey("2026-11-30", box));
  // Small pans inside the same snapped box share the key, so nothing is refetched.
  assert.equal(detailKey("2026-12-01", snapBox({ west: -66.8, south: 17.9, east: -65.2, north: 18.6 })!), detailKey("2026-12-01", box));
});

test("requests must be valid, snapped, small and for one of the map's dates", () => {
  const dates = ["2026-11-28"];
  const ok = parseRequest(new URLSearchParams("date=2026-11-28&west=-67&south=17.75&east=-65&north=18.75"), dates);
  assert.ok(!("error" in ok));
  for (const q of [
    "date=2019-01-01&west=-67&south=17.75&east=-65&north=18.75", // not one of the map's dates
    "date=2026-11-28&west=-67&south=17.75&east=-65", // missing north (would read as 0)
    "date=2026-11-28&west=-67&south=17.75&east=-65&north=1.875e1", // same number, another spelling
    "date=yesterday&west=-67&south=17.75&east=-65&north=18.75",
    "date=2026-11-28&west=-67.1&south=17.75&east=-65&north=18.75", // not snapped
    "date=2026-11-28&west=-80&south=10&east=-70&north=20", // too big
    "date=2026-11-28&west=abc&south=10&east=-70&north=11",
  ]) {
    assert.ok("error" in parseRequest(new URLSearchParams(q), dates), q);
  }
});

test("the ERDDAP query asks for every cell (stride 1) on the date at 12:00Z", () => {
  assert.equal(
    erddapQuery("2026-11-28", { west: -67, south: 17.75, east: -65, north: 18.75 }),
    "AFAI[(2026-11-28T12:00:00Z)][(17.75):1:(18.75)][(-67):1:(-65)]",
  );
});

test("encoding matches the pipeline's encode.py", () => {
  assert.equal(encodeValue(NaN), 0);
  assert.equal(encodeValue(-0.002), 1);
  assert.equal(encodeValue(0.004), 255);
  assert.equal(encodeValue(1), 255); // clipped
  for (const v of [-0.0013, 0, 0.0012]) {
    assert.ok(Math.abs((decode(encodeValue(v), ENCODING) ?? 0) - v) < 2e-5);
  }
});

function table(lat: number[], lon: number[], value: (la: number, lo: number) => number | null) {
  const rows = [];
  for (const la of lat) for (const lo of lon) rows.push(["2026-11-28T12:00:00Z", la, lo, value(la, lo)]);
  return { table: { columnNames: ["time", "latitude", "longitude", "AFAI"], rows } };
}

test("a parsed grid becomes a north-up Mercator image whose pixels hold the right rows", () => {
  const lat = Array.from({ length: 41 }, (_, i) => 20 + i * 0.015);
  const lon = Array.from({ length: 31 }, (_, i) => -70 + i * 0.015);
  // Each row's value encodes its latitude, so we can check where rows land.
  const value = (la: number) => -0.002 + (la - 20) * 0.01;
  const { lat: la, lon: lo, afai } = parseErddapJson(table(lat, lon, (a) => value(a)));
  const f = toDetailFrame("2026-11-28", la, lo, afai);
  assert.equal(f.width, 31);
  assert.ok(f.height >= 41);
  // Points across the box read back the nearest data row, or its neighbour
  // when the point sits near a row boundary (half a pixel, as in grid.py).
  for (const p of [20.001, 20.2, 20.3, 20.599]) {
    // and the image covers the data's full extent
    assert.ok(f.bounds.south < 20 && f.bounds.north > 20.6);
    const px = pixelAt(f, -69.9, p)!;
    const got = decode(f.codes[px.y * f.width + px.x], ENCODING)!;
    const nearest = lat.reduce((a, b) => (Math.abs(b - p) < Math.abs(a - p) ? b : a));
    const oneRow = 0.015 * 0.01;
    assert.ok(Math.abs(got - value(nearest)) <= oneRow + 3e-5, `at ${p}: ${got} vs ${value(nearest)}`);
  }
});

test("missing cells stay no data, and a packed frame unpacks unchanged", () => {
  const lat = [10, 10.015, 10.03];
  const lon = [-60, -59.985];
  const { lat: la, lon: lo, afai } = parseErddapJson(table(lat, lon, (a, o) => (o === -60 ? null : 0)));
  const f = toDetailFrame("2026-11-28", la, lo, afai);
  assert.equal(f.codes[0], 0);
  assert.notEqual(f.codes[1], 0);
  assert.deepEqual(unpackFrame(packFrame(f)), f);
  assert.throws(() => unpackFrame({ ...packFrame(f), width: -1 }));
  assert.throws(() => unpackFrame({ ...packFrame(f), date: "x" }));
});

test("a reply that isn't a full grid is rejected", () => {
  const t = table([10, 10.015], [-60, -59.985], () => 0);
  t.table.rows.pop();
  assert.throws(() => parseErddapJson(t));
  assert.throws(() => parseErddapJson({ nope: 1 }));
});
