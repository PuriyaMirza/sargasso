"use client";

// "Data Layers": the switches behind the map. While they're open the map lies
// pulled apart into one sheet per layer (map-sheets.tsx); pointing at a
// switch lifts its sheet.
import type { ReactNode } from "react";

import type { Density, Coastal } from "@/lib/frame";
import type { SheetName } from "./sargassum-map";

export default function DataLayers({ density, coverOn, onCover, coastal, coastalOn, onCoastal, onPoint }: {
  density: Density | null;
  coverOn: boolean;
  onCover: () => void;
  coastal: Coastal | null;
  coastalOn: boolean;
  onCoastal: () => void;
  onPoint: (sheet: SheetName | null) => void;
}) {
  return (
    <>
      {density && (
        <LayerSwitch name="Relative signal" on={!coverOn} onToggle={onCover} onPoint={(on) => onPoint(on ? "signal" : null)}>
          USF’s satellite signal for floating algae such as sargassum. Brighter means a stronger signal;
          Monthly compares each spot with its usual level.
        </LayerSwitch>
      )}
      {density && (
        <LayerSwitch name="Percent cover (USF estimate)" on={coverOn} onToggle={onCover} onPoint={(on) => onPoint(on ? "cover" : null)}>
          USF’s estimate of the share of sea surface covered, redrawn from its 7-day images. It and relative
          signal share the map, so turning one on turns the other off.
        </LayerSwitch>
      )}
      {coastal && (
        <LayerSwitch name="NOAA beaching risk" on={coastalOn} onToggle={onCoastal} onPoint={(on) => onPoint(on ? "risk" : null)}>
          NOAA’s rating of the risk of sargassum washing ashore on each coast, against a recent baseline. Not
          seaweed seen on the beach.
        </LayerSwitch>
      )}
    </>
  );
}

/** One layer: its name, what it shows, and an on/off switch. */
function LayerSwitch({ name, on, onToggle, onPoint, children }: {
  name: string;
  on: boolean;
  onToggle: () => void;
  onPoint: (on: boolean) => void;
  children: ReactNode;
}) {
  return (
    <div
      className="lift-line layer-switch"
      onPointerEnter={() => onPoint(true)}
      onPointerLeave={() => onPoint(false)}
      onFocus={() => onPoint(true)}
      onBlur={() => onPoint(false)}
    >
      <div>
        <p className="layer-name">{name}</p>
        <p className="layer-note">{children}</p>
      </div>
      <button type="button" role="switch" className="toggle" aria-checked={on} aria-label={`Show: ${name}`} onClick={onToggle}>
        <span className="toggle-thumb" aria-hidden="true" />
      </button>
    </div>
  );
}
