"use client";

// "Offshore signal": one small chart per region of this site's own index, over
// the last 1, 3, 5 or 10 years. Kept from before the redesign at the owner's
// request (2026-12-21); 5 is the default.
import { useState } from "react";

import { formatMonth, type Monthly } from "@/lib/frame";
import { linePaths, regionName } from "@/lib/summary";

const W = 210;
const H = 39;
const RANGES = [1, 3, 5, 10] as const;
const shortMonth = (key: string) => `${formatMonth(key).slice(0, 3)} ${key.slice(0, 4)}`;

export default function Offshore({ monthly, latestMonth }: { monthly: Monthly; latestMonth: string }) {
  const [years, setYears] = useState<(typeof RANGES)[number]>(5);
  const months = monthly.months;
  // Never before the first unbroken stretch (3+ months in a row): the record's
  // first two months are followed by five missing ones and drew as a stub.
  const first = months.findIndex((_, i) => months.slice(i, i + 3).length === 3 && months.slice(i, i + 3).every((m) => !m.missing));
  const end = months.findIndex((m) => m.month === latestMonth) + 1;
  const shown = months.slice(Math.max(0, first, end - years * 12), end);
  return (
    <div>
      <h3 className="block-title">Offshore signal</h3>
      <p className="block-text">
        Monthly satellite signal above its usual level, away from the coast. Each chart has its own scale; the numbers
        show the {formatMonth(latestMonth).split(" ")[0]} index.
      </p>
      <div className="range-tabs" role="group" aria-label="Time span">
        {RANGES.map((y) => (
          <button key={y} type="button" aria-pressed={years === y} onClick={() => setYears(y)}>
            {y === 1 ? "1 year" : `${y} years`}
          </button>
        ))}
      </div>
      <ul className="rows rows-spark">
        {monthly.regions.map((region) => {
          const values = shown.map((m) => (m.missing ? null : m.regions?.[region.id]?.index ?? null));
          const value = values.at(-1) ?? null;
          const max = Math.max(...values.filter((v): v is number => v !== null), 1e-9);
          return (
            <li key={region.id}>
              <span>{regionName(region)}</span>
              <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
                {linePaths(values, W, H, max).map((d, i) => <path key={i} d={d} className="spark-line" />)}
              </svg>
              <span className="row-value">{value !== null ? value.toFixed(2) : "–"}</span>
            </li>
          );
        })}
      </ul>
      <p className="spark-span"><span>{shortMonth(shown[0].month)}</span> <span>{shortMonth(latestMonth)}</span></p>
    </div>
  );
}
