"use client";

// "Offshore signal": one small chart per region of this site's own index, over
// the last 1, 3, 5 or 10 years. Kept from before the redesign at the owner's
// request (2026-12-21); 5 is the default.
import { useState } from "react";

import { formatMonth, type Monthly } from "@/lib/frame";
import { linePaths, peakOf, regionName, timeTicks } from "@/lib/summary";

const W = 300;
const H = 48;
const RANGES = [1, 3, 5, 10] as const;
// What to know before reading a region's line, shown on its own row.
// The Gulf box went from 72% to 44% covered in August 2024 (DECISIONS.md, 2026-12-22).
const CAUTION: Record<string, string> = {
  gulf: "Reads too high Oct to Dec. Covers less sea since Aug 2024.",
  wa: "Not confirmed by USF’s data",
};
const shortMonth = (key: string) => `${formatMonth(key).slice(0, 3)} ${key.slice(0, 4)}`;

export default function Offshore({ monthly, latestMonth }: { monthly: Monthly; latestMonth: string }) {
  const [years, setYears] = useState<(typeof RANGES)[number]>(5);
  const months = monthly.months;
  // Never before the first unbroken stretch (3+ months in a row): the record's
  // first two months are followed by five missing ones and drew as a stub.
  const first = months.findIndex((_, i) => months.slice(i, i + 3).length === 3 && months.slice(i, i + 3).every((m) => !m.missing));
  const end = months.findIndex((m) => m.month === latestMonth) + 1;
  const shown = months.slice(Math.max(0, first, end - years * 12), end);
  const ticks = timeTicks(shown.map((m) => m.month));
  return (
    <div>
      <h3 className="block-title">Offshore signal</h3>
      <p className="block-text">
        How far the monthly satellite signal rises above its usual level in each region, away from the coast. Each chart
        has its own scale: compare its shape over time, not its height with the others.
      </p>
      <div className="range-tabs" role="group" aria-label="Time span">
        {RANGES.map((y) => (
          <button key={y} type="button" aria-pressed={years === y} onClick={() => setYears(y)}>
            {y === 1 ? "1 year" : `${y} years`}
          </button>
        ))}
      </div>
      <p className="offshore-month">Index, <time dateTime={latestMonth}>{shortMonth(latestMonth)}</time></p>
      <ul className="rows offshore-rows">
        {monthly.regions.map((region) => {
          const values = shown.map((m) => (m.missing ? null : m.regions?.[region.id]?.index ?? null));
          const value = values.at(-1) ?? null;
          const peak = peakOf(values);
          const max = Math.max(peak?.value ?? 0, 1e-9);
          return (
            <li key={region.id}>
              <span className="offshore-name">{regionName(region)}</span>
              <span className="row-value offshore-value">{value !== null ? value.toFixed(2) : "–"}</span>
              {CAUTION[region.id] && <span className="offshore-caution">{CAUTION[region.id]}</span>}
              {peak && <span className="offshore-peak">Peak {peak.value.toFixed(2)}, {shortMonth(shown[peak.index].month)}</span>}
              <div className="offshore-chart" aria-hidden="true">
                <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
                  {ticks.map((t) => <line key={t.label} x1={t.at * W} x2={t.at * W} y1={0} y2={H} className="offshore-tick" />)}
                  {linePaths(values, W, H, max).map((d, i) => <path key={i} d={d} className="spark-line" />)}
                </svg>
                {/* The latest month; HTML, because the stretched SVG would squash a circle. Same height as linePaths. */}
                {value !== null && <span className="offshore-dot" style={{ top: `${((H - 2 - (value / max) * (H - 4)) / H) * 100}%` }} />}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="offshore-axis" aria-hidden="true">
        <div className="spark-axis">
          {ticks.map((t) => <span key={t.label} style={{ left: `${t.at * 100}%` }}>{t.label}</span>)}
        </div>
      </div>
    </div>
  );
}
