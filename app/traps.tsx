"use client";

// The parts of the Ground truth section that work together: the switch between
// this month and this week, the map, and the list that sets each trap beside
// its average for the same month in earlier years.

import { useState } from "react";

import { formatDataDate, formatMonth } from "@/lib/frame";
import { formatKg, type BaseMap, type Reading, type Snapshot, type TrapView } from "@/lib/traps";
import TrapMap from "./trap-map";

const amount = (kg: number | null) => (kg === null ? "–" : `${formatKg(kg)} kg`);

export default function Traps({ now, base }: { now: Snapshot; base: BaseMap | null }) {
  const [view, setView] = useState<TrapView>("month");
  const [picked, setPicked] = useState<string | null>(null); // tapped, on the map or in the list
  const [pointed, setPointed] = useState<string | null>(null); // under the mouse
  const shown = now.views[view];
  const when = formatMonth(now.date.slice(0, 7)); // "December 2026"
  const month = when.split(" ")[0];
  const name = view === "month" ? "This month" : "This week";
  const longer = shown.filter((r) => r.since).length;

  const usual = (r: Reading) => (r.usual === null ? `No earlier ${month} readings` : `${month} average ${formatKg(r.usual)} kg`);
  const long = (r: Reading) => (r.since ? `No reading since ${formatDataDate(r.since)}, so this may cover more than a week` : "");
  // Under a trap picked in the list. Its average is already beside it.
  const detail = (r: Reading) => (view === "month" ? `Weekly readings: ${r.weekly.map((kg) => (kg === null ? "none" : formatKg(kg))).join(", ")} kg` : long(r));

  return (
    <div className="traps">
      <div className="traps-head">
        <div className="range-tabs" role="group" aria-label="What the map and list show">
          <button type="button" aria-pressed={view === "month"} onClick={() => setView("month")}>This month</button>
          <button type="button" aria-pressed={view === "week"} onClick={() => setView("week")}>This week</button>
        </div>
        <p className="traps-when" aria-live="polite">
          {view === "month" ? `${when} So Far` : <>Week to <time dateTime={now.date}>{formatDataDate(now.date)}</time></>}
        </p>
      </div>
      {base && (
        <TrapMap base={base} readings={shown} picked={picked} pointed={pointed} onPoint={setPointed} onPick={setPicked}
          note={(r) => [usual(r), long(r)].filter(Boolean).join(". ")}>
          {view === "month"
            ? now.visits === 1 ? "“This month” has one weekly reading so far. " : `“This month” is the mean of the good readings from the ${now.visits} weekly visits so far. `
            : "“This week” is the latest weekly reading. "}
          {now.years && (
            <>
              “{month.slice(0, 3)} average” is the mean of all good {month} readings
              {now.years[0] === now.years[1] ? ` in ${now.years[0]}` : ` from ${now.years[0]} to ${now.years[1]}`}
              {now.heavy && `; ${now.heavy.name}’s comes mostly from two heavy weeks in ${now.heavy.year}`}.{" "}
            </>
          )}
          {longer > 0 && (
            <>
              {longer === 1 ? "One of these catches may cover more than a week: that trap" : `${longer} of these catches may cover more than a week: those traps`}{" "}
              had no reading the week before.{" "}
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
                <span className="traps-kg"><span className="sr-only">{name}: </span>{r.kg === null ? <><span aria-hidden="true">–</span><span className="sr-only">no good reading</span></> : amount(r.kg)}</span>
                <span className="traps-kg"><span className="sr-only">{month} average: </span>{amount(r.usual)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
