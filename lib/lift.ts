// Where the map goes when a menu opens ("Lift", owner's choice, 2026-12-22):
// the menu was behind the map all along, and the map moves out of its way.
// Pure functions, so `npm test` can check them; app/use-lift.ts applies them.

export type Rect = { x: number; y: number; w: number; h: number };

/** How the map is drawn: moved by x, y (px), scaled by s, its edges trimmed by
 *  cx, cy (px at full size, each side), and turned (degrees). */
export type Placement = { x: number; y: number; s: number; cx: number; cy: number; tilt: number; turn: number; gap: number };

export const MARGIN = 14; // px kept free around the map
export const SHEETS = 4; // land, percent cover, relative signal, beaching risk
const TILT = 58;
const TURN = -34;

/** The part of the stage the menu leaves free: above it on a phone, beside it on a wide screen. */
export function freeRoom(stage: Rect, menu: { w: number; h: number }, side: "below" | "left" | "right"): Rect {
  if (side === "below") return { ...stage, h: Math.max(1, stage.h - menu.h) };
  const w = Math.max(1, stage.w - menu.w);
  return { ...stage, x: side === "left" ? stage.x + menu.w : stage.x, w };
}

/** Moves the center of `map` to the center of `room`. */
const centerShift = (room: Rect, map: Rect) => ({ x: room.x + room.w / 2 - map.x - map.w / 2, y: room.y + room.h / 2 - map.y - map.h / 2 });

/** The map fills the free room: never larger than it was, with the overhang trimmed. */
export function placeFlat(room: Rect, map: Rect): Placement {
  const w = Math.max(1, room.w - 2 * MARGIN), h = Math.max(1, room.h - 2 * MARGIN);
  const s = Math.min(1, Math.max(w / map.w, h / map.h));
  return {
    ...centerShift(room, map), s, tilt: 0, turn: 0, gap: 0,
    cx: Math.max(0, (map.w - w / s) / 2), cy: Math.max(0, (map.h - h / s) / 2),
  };
}

/** The map lies tilted, pulled apart into sheets `gap` px apart (before scaling), all inside the free room. */
export function placeSheets(room: Rect, map: Rect): Placement {
  const rad = Math.PI / 180;
  const sinT = Math.sin(TILT * rad), cosT = Math.cos(TILT * rad);
  const sinZ = Math.abs(Math.sin(TURN * rad)), cosZ = Math.cos(TURN * rad);
  const h = Math.min(map.h, map.w * 0.85); // a tall map is trimmed, so the sheets stay wide
  const step = Math.min(room.h * 0.17, 120);
  const rise = (SHEETS - 1) * step * sinT; // how far the top sheet floats above the bottom one
  const s = Math.max(0.05, Math.min(1,
    (room.w - 2 * MARGIN) / (map.w * cosZ + h * sinZ),
    (room.h - 2 * MARGIN - rise) / ((map.w * sinZ + h * cosZ) * cosT)));
  const { x, y } = centerShift(room, map);
  return { x, y: y + rise / 2, s, cx: 0, cy: (map.h - h) / 2, tilt: TILT, turn: TURN, gap: step / s };
}

/** Web Mercator's vertical axis: straight in pixels on the map, unlike latitude. */
const mercatorY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

/**
 * Where the map draws a point (lon, lat), fixed at one moment: `nw` and `se`
 * are the pixels of the box's corners then. Exact, as the map never turns or tilts.
 */
export function freezeProjection(
  box: { west: number; north: number; east: number; south: number },
  nw: { x: number; y: number },
  se: { x: number; y: number },
): (p: readonly number[]) => { x: number; y: number } {
  const top = mercatorY(box.north), height = mercatorY(box.south) - top;
  return ([lon, lat]) => ({
    x: nw.x + ((lon - box.west) / (box.east - box.west)) * (se.x - nw.x),
    y: nw.y + ((mercatorY(lat) - top) / height) * (se.y - nw.y),
  });
}
