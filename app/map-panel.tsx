"use client";

// The panel on the map (under it on a phone): the date on screen and the
// color key, and behind "Controls" the timeline, what the layer is, and notes
// (owner's Figma, 2026-12-21). On a wide screen it grows upward in place; on a
// phone it opens upward as a sheet, like Data Layers (owner, 2026-12-21).

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { densityPosition, legendGradient, RISK_COLORS, type FrameRef } from "@/lib/frame";
import { labelStops } from "@/lib/timeline";
import { ChevronDownIcon, ChevronUpIcon, CloseIcon, InfoIcon, PauseIcon, PlayIcon, RangeIcon } from "./icons";
import { PHONE, useDialog } from "./use-dialog";

export type View = "now" | "days" | "history";
const VIEWS: { id: View; label: string }[] = [
  { id: "now", label: "Now" },
  { id: "days", label: "30 days" },
  { id: "history", label: "Monthly" },
];

export type TimelineProps = {
  view: View;
  onView: (v: View) => void;
  hasMonths: boolean;
  hasDays: boolean;
  /** The stops on screen: positions `first` to `last` in the full list of frames. */
  first: number;
  last: number;
  index: number;
  onIndex: (i: number) => void;
  /** Short label under a stop ("Nov", "14 Dec") and the full date for screen readers. */
  shortLabel: (i: number) => string;
  fullLabel: (i: number) => string;
  playing: boolean;
  onPlay: () => void;
};

export default function MapPanel({ date, frame, layerName, layerText, notice, showLayerName, beaching, notes, timeline }: {
  date: string;
  frame: FrameRef;
  layerName: string;
  layerText: string;
  notice: string | null; // e.g. USF has no percent cover for this month
  showLayerName: boolean; // also name the layer while the panel is closed
  beaching: ReactNode; // the key for NOAA's lines, when they're on
  notes: ReactNode;
  timeline: TimelineProps;
}) {
  const [mode, setMode] = useState<"closed" | "panel" | "sheet">("closed");
  const [notesOpen, setNotesOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDialogElement>(null);
  const bodyId = useId();
  const notesId = useId();
  const open = mode === "panel";
  useDialog(sheetRef, mode === "sheet");
  // Turned or resized across the two layouts: close rather than show the wrong one.
  useEffect(() => {
    if (!open) return;
    const phone = window.matchMedia(PHONE);
    const close = () => setMode("closed");
    phone.addEventListener("change", close);
    return () => phone.removeEventListener("change", close);
  }, [open]);

  const toggle = () => {
    if (mode !== "closed") return setMode("closed");
    if (!window.matchMedia(PHONE).matches) return setMode("panel");
    // The sheet covers the lower part of the screen, so bring the map to the
    // top first: it stays in view while the timeline moves.
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    btnRef.current?.closest(".map-wrap")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    setMode("sheet");
  };

  const key = (withInfo: boolean) => (
    <>
      {notice && <p className="map-panel-text">{notice}</p>}
      <div className="legend-row">
        <LegendBar frame={frame} />
        {withInfo && (
          <button type="button" className="info-btn" aria-label="How to read this map" aria-expanded={notesOpen} aria-controls={notesId} onClick={() => setNotesOpen(!notesOpen)}>
            <InfoIcon />
          </button>
        )}
      </div>
      {beaching}
    </>
  );
  const controls = (
    <>
      <Timeline {...timeline} />
      <div className="map-panel-layer">
        <p className="cap gold">Data layer</p>
        <h2 className="map-panel-name">{layerName}</h2>
        <p className="map-panel-text">{layerText}</p>
        {key(true)}
        <CoverageKey />
        <div id={notesId} className="map-panel-notes" hidden={!notesOpen}>{notes}</div>
      </div>
    </>
  );

  return (
    <section className="map-panel" aria-label="Date, color key and controls">
      <button ref={btnRef} type="button" className="map-panel-head" aria-expanded={mode !== "closed"} aria-controls={bodyId} onClick={toggle}>
        <span className="map-panel-date">{date}</span>
        <span className="map-panel-toggle cap">Controls {open ? <ChevronDownIcon /> : <ChevronUpIcon />}</span>
      </button>
      <div id={bodyId}>
        {open ? controls : (
          <>
            {showLayerName && <p className="map-panel-text">{layerName}</p>}
            {key(false)}
          </>
        )}
      </div>
      <dialog
        ref={sheetRef}
        className="sheet controls-sheet"
        aria-label="Controls"
        onKeyDown={(e) => {
          // Escape closes the sheet first; it must not also leave full screen.
          if (e.key === "Escape") { e.stopPropagation(); sheetRef.current?.close(); }
        }}
        onClose={() => { setMode("closed"); btnRef.current?.focus({ preventScroll: true }); }}
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }} // the page above the sheet
      >
        {mode === "sheet" && (
          <div className="controls-body">
            <div className="controls-head">
              <p className="map-panel-date">{date}</p>
              <button type="button" className="data-layers-close" aria-label="Close controls" onClick={() => sheetRef.current?.close()}><CloseIcon /></button>
            </div>
            {controls}
          </div>
        )}
      </dialog>
    </section>
  );
}

/** What the two kinds of blank water mean. Shown under the map and in the open panel. */
export function CoverageKey() {
  return (
    <ul className="coverage-key">
      <li><span className="swatch swatch-nodata" aria-hidden="true" />Missing data due to clouds or other gaps</li>
      <li><span className="swatch swatch-coast" aria-hidden="true" />Outside the satellite product’s coverage</li>
    </ul>
  );
}

/** NOAA's beaching levels as drawn on the map. */
export function BeachingKey({ levels, missing }: { levels: { risk: 2 | 3; name: string }[]; missing: boolean }) {
  return (
    <div className="beaching-key">
      <span>NOAA beaching risk</span>
      {missing
        ? <span>No report for this date</span>
        : levels.map((l) => (
          <span key={l.risk}><i className="risk-line" style={{ background: RISK_COLORS[l.risk] }} aria-hidden="true" />{l.name}</span>
        ))}
    </div>
  );
}

/** The view menu, Play, and a slider with a stop for each frame. */
function Timeline({ view, onView, hasMonths, hasDays, first, last, index, onIndex, shortLabel, fullLabel, playing, onPlay }: TimelineProps) {
  const count = last - first + 1;
  const at = (i: number) => (count < 2 ? 100 : (i / (count - 1)) * 100);
  return (
    <div className="timeline">
      <div className="timeline-row">
        <span className="range-select">
          <select aria-label="Time range" value={view} onChange={(e) => onView(e.target.value as View)}>
            {VIEWS.map((v) => (
              <option key={v.id} value={v.id} disabled={(v.id === "history" && !hasMonths) || (v.id === "days" && !hasDays)}>{v.label}</option>
            ))}
          </select>
          <RangeIcon />
        </span>
        <button type="button" className="play-btn" onClick={onPlay} disabled={count < 2}>
          {playing ? <PauseIcon /> : <PlayIcon />} {playing ? "Pause" : "Play"}
        </button>
      </div>
      <div className="track">
        <div className="track-line" aria-hidden="true">
          {Array.from({ length: count }, (_, i) => <i key={i} style={{ left: `${at(i)}%` }} />)}
        </div>
        <input
          type="range"
          aria-label={view === "history" ? "Month" : "Day"}
          min={first}
          max={last}
          value={index}
          disabled={count < 2}
          onChange={(e) => onIndex(Number(e.target.value))}
          aria-valuetext={fullLabel(index)}
        />
        <div className="track-labels" aria-hidden="true">
          {labelStops(count).map((i) => (
            <span key={i} className={first + i === index ? "on" : undefined} style={{ left: `${at(i)}%` }}>{shortLabel(first + i)}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

// Ticks for USF density (percent cover): USF's own linear 0-0.4% scale.
const DENSITY_TICKS: [number, string][] = [[0, "0"], [0.1, "0.1%"], [0.2, "0.2%"], [0.3, "0.3%"], [Infinity, "0.4%+"]];
function densityTick(value: number, enc: FrameRef["encoding"]): number {
  const top = enc.afai_max;
  const code = enc.first_code + Math.round((Math.min(value, top) / top) * (enc.last_code - enc.first_code));
  return densityPosition(code, enc) ?? 0;
}

/** The color bar with its end labels (or USF's ticks). */
function LegendBar({ frame }: { frame: FrameRef }) {
  return (
    <div className="legend">
      <div className="legend-bar" style={{ backgroundImage: legendGradient() }} />
      {frame.density ? (
        <div className="legend-ticks">
          {DENSITY_TICKS.map(([value, label]) => (
            <span key={label} style={{ left: `${densityTick(value, frame.encoding) * 100}%` }}>{label}</span>
          ))}
        </div>
      ) : (
        <div className="legend-ends">
          <span>{frame.baseline ? "Usual signal or less" : "Lower signal"}</span>
          <span>{frame.baseline ? "Far above usual" : "Higher signal"}</span>
        </div>
      )}
    </div>
  );
}
