"use client";

// The parts of the Ground truth section that work together: the switch between
// this month and this week, the map, and the list that sets each trap beside
// its average for the same month in earlier years.

import { useState, useSyncExternalStore } from "react";

import { formatDataDate, formatMonth } from "@/lib/frame";
import { formatKg, isCurrent, type BaseMap, type Reading, type Snapshot, type TrapView } from "@/lib/traps";
import TrapMap from "./trap-map";

const never = () => () => {}; // today's date doesn't change while the page is open

export default function Traps({ now, base }: { now: Snapshot; base: BaseMap | null }) {
  const [view, setView] = useState<TrapView>("month");
  const [picked, setPicked] = useState<string | null>(null); // tapped, on the map or in the list
  const [pointed, setPointed] = useState<string | null>(null); // under the mouse
  const shown = now.views[view];
  const when = formatMonth(now.date.slice(0, 7)); // "December 2026"
  const month = when.split(" ")[0];
  // The page is built when data comes in, so the reader's own date decides whether it's still this month.
  const today = useSyncExternalStore(never, () => new Date().toISOString().slice(0, 10), () => now.date);
  const current = isCurrent(now.date, today);
  const names = { month: current.month ? "This month" : "Latest month", week: current.week ? "This week" : "Latest week" };
  const name = names[view];
  const soFar = current.month ? " so far" : "";
  const longer = shown.filter((r) => r.since).length;

  const usual = (r: Reading) => (r.usual === null ? `No earlier ${month} readings` : `${month} average ${formatKg(r.usual)} kg`);
  const long = (r: Reading) => (r.since ? `${view === "month" ? "One reading may cover more than a week: the one before it was on" : "This may cover more than a week: the reading before it was on"} ${formatDataDate(r.since)}` : "");
  // Under a trap picked in the list. Its average is already beside it.
  const detail = (r: Reading) => [view === "month" ? `Weekly readings: ${r.weekly.map((kg) => (kg === null ? "none" : formatKg(kg))).join(", ")} kg` : "", long(r)].filter(Boolean).join(". ");

  return (
    <div className="traps">
      <div className="traps-head">
        <div className="range-tabs" role="group" aria-label="What the map and list show">
          <button type="button" aria-pressed={view === "month"} onClick={() => setView("month")}>{names.month}</button>
          <button type="button" aria-pressed={view === "week"} onClick={() => setView("week")}>{names.week}</button>
        </div>
        <p className="traps-when" aria-live="polite">
          {view === "month" ? (current.month ? `${when} So Far` : when) : <>Week to <time dateTime={now.date}>{formatDataDate(now.date)}</time></>}
        </p>
      </div>
      {base && (
        <TrapMap base={base} readings={shown} picked={picked} pointed={pointed} onPoint={setPointed} onPick={setPicked}
          note={(r) => [usual(r), long(r)].filter(Boolean).join(". ")}>
          {view === "month"
            ? now.visits === 1 ? `“${name}” has one weekly reading${soFar}. ` : `“${name}” is the mean of the good readings from ${now.visits} weekly visits${soFar}. `
            : `“${name}” is the latest weekly reading. `}
          {now.years && (
            <>
              “{month.slice(0, 3)} average” is the mean of all good {month} readings
              {now.years[0] === now.years[1] ? ` in ${now.years[0]}` : ` from ${now.years[0]} to ${now.years[1]}`}
              {now.heavy && `; ${now.heavy.name}’s comes mostly from two heavy weeks in ${now.heavy.year}`}.{" "}
            </>
          )}
          {longer > 0 && (
            <>
              {longer === 1 ? "One trap’s catch" : `The catches of ${longer} traps`} may cover more than a week, because a reading was missed.{" "}
            </>
          )}
          A circle’s area follows the catch; the tiniest are enlarged to stay visible. Nothing is estimated between traps.
          Some depths are filled in between measurements, and depth is drawn only around the traps. Not for navigation.
        </TrapMap>
      )}
      <div className="traps-list">
        <h3>Each Trap <span>kg per metre a week</span></h3>
        <p className="traps-cols" aria-hidden="true"><span>{name}</span><span>{month.slice(0, 3)} average</span></p>
        <ul className="rows">
          {shown.map((r) => (
            <li key={r.station.id}>
              <button
                type="button"
                aria-pressed={picked === r.station.id}
                onClick={() => setPicked(picked === r.station.id ? null : r.station.id)}
                onPointerEnter={(e) => { if (e.pointerType === "mouse") setPointed(r.station.id); }}
                onPointerLeave={() => setPointed(null)}
              >
                <span className="traps-name">{r.station.name}{picked === r.station.id && detail(r) && <small>{detail(r)}</small>}</span>
                <span className="traps-kg"><span className="sr-only">{name}: </span>{r.kg === null ? <><span aria-hidden="true">–</span><span className="sr-only">no good reading</span></> : `${formatKg(r.kg)} kg`}</span>
                <span className="traps-kg"><span className="sr-only">{month} average: </span>{r.usual === null ? <><span aria-hidden="true">–</span><span className="sr-only">no earlier readings</span></> : `${formatKg(r.usual)} kg`}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
