"use client";

// The parts of the Ground truth section that work together: the weekly chart
// (tap a week), the switch between the average and one week, the map and the
// list of traps. The text beside the chart comes in as `children`.

import { useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";

import { formatDataDate, formatMonth } from "@/lib/frame";
import { emptyWeeks, formatKg, monthAverage, nearestWeek, readings, type BaseMap, type Caricoos, type Reading, type TrapView, type Week } from "@/lib/traps";
import { ChevronUpIcon } from "./icons";
import TrapMap from "./trap-map";

export default function Traps({ data, base, children }: { data: Caricoos; base: BaseMap | null; children: ReactNode }) {
  const { weeks } = data;
  const [view, setView] = useState<TrapView>("average");
  const [week, setWeek] = useState(weeks.length - 1); // the week "One week" opens on: the last one looked at
  const [picked, setPicked] = useState<string | null>(null); // tapped, on the map or in the list
  const [pointed, setPointed] = useState<string | null>(null); // under the mouse
  const shown = useMemo(() => readings(data, view), [data, view]);
  const show = (i: number) => { setWeek(i); setView(i); };
  const since = formatMonth(data.average_from.slice(0, 7));
  const until = formatMonth(weeks[weeks.length - 1].date.slice(0, 7));

  const note = ({ station, since }: Reading) => {
    if (view === "average") return `${station.avg_n} weeks, nothing caught in ${emptyWeeks(data, station.id)}`;
    // Compared with its own month: catches are high in summer and near 0 in winter.
    const { date } = weeks[view];
    const average = monthAverage(data, station.id, date.slice(5, 7));
    const usual = station.avg === null || average === null
      ? `Last used in ${formatMonth(station.date.slice(0, 7))}`
      : `${formatMonth(date.slice(0, 7)).split(" ")[0]} average ${formatKg(average)} kg`;
    return since ? `${usual}. No reading since ${formatDataDate(since)}, so this may cover more than a week` : usual;
  };
  const longer = shown.filter((r) => r.since).length;
  // Means hide how uneven the catch is, so the note says it.
  const mostlyEmpty = shown.filter(({ station }) => emptyWeeks(data, station.id) > station.avg_n / 2).length;

  return (
    <>
      <div className="two-col">
        <div>{children}</div>
        <WeekChart weeks={weeks} view={view} week={week} averageFrom={data.average_from} onWeek={show} />
      </div>
      <div className="traps">
        <div className="traps-head">
          <div className="range-tabs" role="group" aria-label="What the map and list show">
            <button type="button" aria-pressed={view === "average"} onClick={() => setView("average")}>Average</button>
            <button type="button" aria-pressed={view !== "average"} onClick={() => setView(week)}>One week</button>
          </div>
          <div className="traps-when">
            {view !== "average" && (
              <button type="button" className="traps-step traps-earlier" aria-label="Earlier week" disabled={view === 0} onClick={() => show(view - 1)}><ChevronUpIcon /></button>
            )}
            <p aria-live="polite">
              {view === "average" ? `${since} to ${until}` : <>Week to <time dateTime={weeks[view].date}>{formatDataDate(weeks[view].date)}</time></>}
            </p>
            {view !== "average" && (
              <button type="button" className="traps-step traps-later" aria-label="Later week" disabled={view === weeks.length - 1} onClick={() => show(view + 1)}><ChevronUpIcon /></button>
            )}
          </div>
        </div>
        {base && (
          <TrapMap base={base} stations={data.stations} readings={shown} picked={picked} pointed={pointed} note={note} onPoint={setPointed} onPick={setPicked}>
            {view === "average" && (
              <>
                The average is the mean of all good readings since {since}, with every calendar month counting the same.
                A few heavy weeks lift it: {mostlyEmpty} of the {shown.length} traps caught nothing in most weeks.{" "}
              </>
            )}
            {view !== "average" && <>Tap a trap to compare it with its average for the same month, since {since}. </>}
            {longer > 0 && (
              <>
                {longer === 1 ? "One of these catches may cover more than a week: that trap" : `${longer} of these catches may cover more than a week: those traps`}{" "}
                had no reading the week before.{" "}
              </>
            )}
            A circle’s area follows the catch; the tiniest are enlarged to stay visible. Nothing is estimated between
            traps. Some depths are filled in between measurements. Not for navigation.
          </TrapMap>
        )}
        <div className="traps-list">
          <h3>Each Trap <span>kg per metre a week</span></h3>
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
                  <span>{r.station.name}{picked === r.station.id && <small>{note(r)}</small>}</span>
                  <span className="row-value">{r.kg === null ? "No good reading" : `${formatKg(r.kg)} kg`}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}

const W = 300;
const H = 80;

/** One bar per visit, the median across traps. Tap or drag to pick a week; the
 *  arrow keys work too, through the slider laid over the chart. */
function WeekChart({ weeks, view, week, averageFrom, onWeek }: {
  weeks: Week[];
  view: TrapView;
  week: number;
  averageFrom: string;
  onWeek: (i: number) => void;
}) {
  const drag = useRef<{ x: number; moved: boolean } | null>(null);
  const t0 = Date.parse(weeks[0].date);
  const t1 = Date.parse(weeks[weeks.length - 1].date);
  const x = (time: number) => (t1 === t0 ? 0.5 : (time - t0) / (t1 - t0));
  const top = Math.max(...weeks.map((w) => w.median), 1e-9);
  // Bars, one per visit: gaps between visits stay visible as gaps.
  const bars = (some: Week[]) => some.map((w) => `M${(x(Date.parse(w.date)) * W).toFixed(1)},${H}V${(H - 2 - (w.median / top) * (H - 4)).toFixed(1)}`).join("");
  const years: number[] = [];
  for (let y = new Date(t0).getUTCFullYear() + 1; y <= new Date(t1).getUTCFullYear(); y++) years.push(y);
  const peak = weeks.reduce((a, b) => (b.median > a.median ? b : a));
  const one = view === "average" ? null : weeks[view];

  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    onWeek(nearestWeek(weeks, t0 + ((e.clientX - box.left) / box.width) * (t1 - t0)));
  };

  return (
    <figure className="spark ground-chart">
      <figcaption>
        <span>Weekly median across traps</span>
        <span className="spark-value">
          {one ? `${formatKg(one.median)} kg, ${formatDataDate(one.date)}` : `peak ${formatKg(peak.median)} kg, ${formatDataDate(peak.date)}`}
        </span>
      </figcaption>
      <div
        className="ground-plot"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          drag.current = { x: e.clientX, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          if (Math.abs(e.clientX - drag.current.x) > 4) drag.current.moved = true; // a sideways drag; the page keeps up-and-down ones
          if (drag.current.moved) pick(e);
        }}
        onPointerUp={(e) => { if (drag.current) pick(e); drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
      >
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img"
          aria-label={`Weekly median sargassum catch (kg per metre) off La Parguera, ${formatDataDate(weeks[0].date)} to ${formatDataDate(weeks[weeks.length - 1].date)}`}>
          {years.map((y) => {
            const at = x(Date.parse(`${y}-01-01`)) * W;
            return <line key={y} x1={at} x2={at} y1={H - 4} y2={H} className="spark-tick" />;
          })}
          {/* The weeks behind the average, and the ones before it, fainter while the average shows. */}
          <path d={bars(weeks.filter((w) => w.date < averageFrom))} className="ground-bars" opacity={one ? 1 : 0.45} />
          <path d={bars(weeks.filter((w) => w.date >= averageFrom))} className="ground-bars" />
        </svg>
        {one && <i className="ground-mark" style={{ left: `${x(Date.parse(one.date)) * 100}%` }} />}
        <input
          type="range" aria-label="Week to show" min={0} max={weeks.length - 1} value={week}
          aria-valuetext={`Week to ${formatDataDate(weeks[week].date)}, median ${formatKg(weeks[week].median)} kg per metre`}
          onChange={(e) => onWeek(Number(e.target.value))}
        />
      </div>
      <div className="spark-axis" aria-hidden="true">
        {years.filter((y) => y % 2 === 0).map((y) => (
          <span key={y} style={{ left: `${x(Date.parse(`${y}-01-01`)) * 100}%` }}>{y}</span>
        ))}
      </div>
      <p className="ground-hint">Tap or drag along the chart to pick a week.</p>
    </figure>
  );
}
