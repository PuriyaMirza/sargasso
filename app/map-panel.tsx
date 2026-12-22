"use client";

// The panel on the map (under it on a phone): the date on screen and the
// color key; and behind "Controls", the timeline, what the layer is, and
// notes (owner's Figma, 2026-12-21). The menu lies behind the map, which
// moves out of its way (use-lift.ts; owner, 2026-12-22).

import { useId, useState, type ReactNode, type Ref } from "react";

import { densityPosition, legendGradient, RISK_COLORS, type FrameRef } from "@/lib/frame";
import { SPANS, type Span } from "@/lib/timeline";
import { ChevronUpIcon, InfoIcon, PauseIcon, PlayIcon, RangeIcon } from "./icons";
import LiftMenu from "./lift-menu";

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
  /** Labeled stops, counted from `first`. Over many years, only these get a dot. */
  stops: number[];
  manyYears: boolean;
  /** Years shown on Monthly; null on the other views. */
  span: Span | null;
  onSpan: (s: Span) => void;
  onIndex: (i: number) => void;
  /** Short label under a stop ("Nov", "2024", "14 Dec") and the full date for screen readers. */
  shortLabel: (i: number) => string;
  fullLabel: (i: number) => string;
  playing: boolean;
  onPlay: () => void;
};

export default function MapPanel({ date, frame, layerName, layerText, notice, showLayerName, beaching, notes, timeline, open, modal, covered, onOpen, onClose, buttonRef }: {
  date: string;
  frame: FrameRef;
  layerName: string;
  layerText: string;
  notice: string | null; // e.g. USF has no percent cover for this month
  showLayerName: boolean; // also name the layer while the panel is closed
  beaching: ReactNode; // the key for NOAA's lines, when they're on
  notes: ReactNode;
  timeline: TimelineProps;
  open: boolean;
  modal: boolean; // the menu covers the page
  covered: boolean; // hidden behind an open menu
  onOpen: () => void;
  onClose: () => void;
  buttonRef: Ref<HTMLButtonElement>;
}) {
  const [notesOpen, setNotesOpen] = useState(false);
  const menuId = useId();
  const notesId = useId();

  return (
    <>
      <section className="map-panel" aria-label="Date and color key" inert={covered}>
        <button ref={buttonRef} type="button" className="map-panel-head" aria-haspopup="dialog" aria-expanded={open} aria-controls={menuId} onClick={onOpen}>
          <span className="map-panel-date">{date}</span>
          <span className="map-panel-toggle cap">Controls <ChevronUpIcon /></span>
        </button>
        {showLayerName && <p className="map-panel-text">{layerName}</p>}
        {notice && <p className="map-panel-text">{notice}</p>}
        <LegendBar frame={frame} />
        {beaching}
      </section>
      <LiftMenu id={menuId} menu="controls" open={open} modal={modal} title={date} onClose={onClose}>
        <div className="lift-line"><Timeline {...timeline} /></div>
        <div className="lift-line map-panel-layer">
          <p className="cap gold">Data layer</p>
          <h3 className="map-panel-name">{layerName}</h3>
          <p className="map-panel-text">{layerText}</p>
        </div>
        <div className="lift-line">
          {notice && <p className="map-panel-text">{notice}</p>}
          <div className="legend-row">
            <LegendBar frame={frame} />
            <button type="button" className="info-btn" aria-label="How to read this map" aria-expanded={notesOpen} aria-controls={notesId} onClick={() => setNotesOpen(!notesOpen)}>
              <InfoIcon />
            </button>
          </div>
          {beaching}
        </div>
        <div className="lift-line">
          <CoverageKey />
          <div id={notesId} className="map-panel-notes" hidden={!notesOpen}>{notes}</div>
        </div>
      </LiftMenu>
    </>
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

/** The view menu, Play, how many years to show, and a slider with a stop for each frame. */
function Timeline({ view, onView, hasMonths, hasDays, first, last, index, stops, manyYears, span, onSpan, onIndex, shortLabel, fullLabel, playing, onPlay }: TimelineProps) {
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
      {span !== null && (
        <div className="range-tabs" role="group" aria-label="Time span">
          {SPANS.map((s) => (
            <button key={s} type="button" aria-pressed={span === s} onClick={() => onSpan(s)}>
              {s === "all" ? "All" : s === 1 ? "1 year" : `${s} years`}
            </button>
          ))}
        </div>
      )}
      <div className="track">
        <div className="track-line" aria-hidden="true">
          {(manyYears ? stops : Array.from({ length: count }, (_, i) => i)).map((i) => <i key={i} style={{ left: `${at(i)}%` }} />)}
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
          {stops.map((i) => (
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
