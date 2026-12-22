"use client";

// The map pulled apart: one sheet per layer, each a picture the map took of
// itself (sargassum-map.tsx, takeSheets). Lying flat they look like the map.
import { useLayoutEffect, useRef } from "react";

import type { SheetName, Sheets } from "./sargassum-map";

const ORDER: SheetName[] = ["land", "cover", "signal", "risk"]; // bottom to top

export default function MapSheets({ sheets, on, pointed }: { sheets: Sheets; on: Record<SheetName, boolean>; pointed: SheetName | null }) {
  return ORDER.map((name) => (
    <Sheet key={name} canvas={sheets[name]} className={`sheet sheet-${name}${on[name] ? "" : " off"}${pointed === name ? " pointed" : ""}`} />
  ));
}

function Sheet({ canvas, className }: { canvas: HTMLCanvasElement; className: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { ref.current?.replaceChildren(canvas); }, [canvas]);
  return <div ref={ref} className={className} aria-hidden="true" />;
}
