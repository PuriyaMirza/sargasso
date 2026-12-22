import assert from "node:assert/strict";
import { test } from "node:test";

import { freeRoom, freezeProjection, placeFlat, placeSheets, SHEETS, type Rect } from "./lift.ts";

const phone: Rect = { x: 0, y: 0, w: 390, h: 844 };
const phoneMap: Rect = { x: 0, y: 160, w: 390, h: 390 };
const wide: Rect = { x: 72, y: 150, w: 1216, h: 670 };

test("the free room is what the menu leaves", () => {
  assert.deepEqual(freeRoom(phone, { w: 390, h: 444 }, "below"), { x: 0, y: 0, w: 390, h: 400 });
  assert.deepEqual(freeRoom(wide, { w: 400, h: 500 }, "left"), { x: 472, y: 150, w: 816, h: 670 });
  assert.deepEqual(freeRoom(wide, { w: 400, h: 500 }, "right"), { x: 72, y: 150, w: 816, h: 670 });
});

test("the flat map fills the room without growing or leaving it", () => {
  for (const [room, map] of [
    [freeRoom(phone, { w: 390, h: 500 }, "below"), phoneMap],
    [freeRoom(wide, { w: 400, h: 500 }, "left"), wide],
    [{ x: 0, y: 0, w: 1500, h: 900 }, phoneMap],
  ] as [Rect, Rect][]) {
    const p = placeFlat(room, map);
    assert.ok(p.s <= 1);
    const w = (map.w - 2 * p.cx) * p.s, h = (map.h - 2 * p.cy) * p.s;
    assert.ok(w <= room.w && h <= room.h, `${w}x${h} in ${room.w}x${room.h}`);
    assert.ok(Math.abs(map.x + map.w / 2 + p.x - (room.x + room.w / 2)) < 1e-6);
    assert.ok(Math.abs(map.y + map.h / 2 + p.y - (room.y + room.h / 2)) < 1e-6);
  }
});

// Projects every corner of every sheet the way the browser does: scale, turn, tilt, move.
test("every corner of the pulled-apart sheets stays inside the room", () => {
  for (const [room, map] of [
    [freeRoom(phone, { w: 390, h: 500 }, "below"), phoneMap],
    [freeRoom({ ...phone, w: 320, h: 568 }, { w: 320, h: 340 }, "below"), { x: 0, y: -80, w: 320, h: 300 }],
    [freeRoom(wide, { w: 400, h: 500 }, "right"), wide],
  ] as [Rect, Rect][]) {
    const p = placeSheets(room, map);
    const t = (p.tilt * Math.PI) / 180, r = (p.turn * Math.PI) / 180;
    for (let n = 0; n < SHEETS; n++) for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const x = sx * (map.w / 2 - p.cx) * p.s, y = sy * (map.h / 2 - p.cy) * p.s, z = n * p.gap * p.s;
      const px = map.x + map.w / 2 + p.x + x * Math.cos(r) - y * Math.sin(r);
      const py = map.y + map.h / 2 + p.y + (x * Math.sin(r) + y * Math.cos(r)) * Math.cos(t) - z * Math.sin(t);
      assert.ok(px >= room.x && px <= room.x + room.w, `x ${px}`);
      assert.ok(py >= room.y && py <= room.y + room.h, `y ${py}`);
    }
  }
});

test("a frozen projection matches Web Mercator between and beyond its corners", () => {
  // Web Mercator pixels in a world 4096 px wide, moved by (-900, -1500).
  const pixel = (lon: number, lat: number) => {
    const s = Math.sin((lat * Math.PI) / 180);
    return { x: ((lon + 180) / 360) * 4096 - 900, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 4096 - 1500 };
  };
  const project = freezeProjection({ west: -98, north: 38, east: -38, south: 0 }, pixel(-98, 38), pixel(-38, 0));
  for (const [lon, lat] of [[-66.1, 18.5], [-81.8, 24.5], [-59.6, 13.1], [-100, 40]]) {
    const at = project([lon, lat]), want = pixel(lon, lat);
    assert.ok(Math.abs(at.x - want.x) < 1e-6 && Math.abs(at.y - want.y) < 1e-6, `${lon}, ${lat}`);
  }
});
