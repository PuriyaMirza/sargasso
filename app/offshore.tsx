"use client";

// "Offshore signal": this site's own index for one region at a time, as one
// full-width chart with a menu for the region and one for the time span
// (owner, 2026-12-23).
import { useState } from "react";

import { formatMonth, type Monthly } from "@/lib/frame";
import { linePaths, peakOf, regionName, timeTicks, valueTicks } from "@/lib/summary";
import { RangeIcon } from "./icons";

const W = 1000;
const H = 300;
const RANGES = [1, 3, 5, 10] as const;
type Range = (typeof RANGES)[number];
// What to know before reading a region's line, shown only with that region.
// The Gulf box went from 72% to 44% covered in August 2024 (DECISIONS.md, 2026-12-22).
const CAUTION: Record<string, string> = {
  gulf: "Reads too high October to December. Covers less sea since August 2024.",
  wa: "Not confirmed by USF’s data.",
};

export default function Offshore({ monthly, latestMonth }: { monthly: Monthly; latestMonth: string }) {
  const [years, setYears] = useState<Range>(5);
  const [regionId, setRegionId] = useState("caribbean");
  const region = monthly.regions.find((r) => r.id === regionId) ?? monthly.regions[0];
  const months = monthly.months;
  // Never before the first unbroken stretch (3+ months in a row): the record's
  // first two months are followed by five missing ones and drew as a stub.
  const first = months.findIndex((_, i) => months.slice(i, i + 3).length === 3 && months.slice(i, i + 3).every((m) => !m.missing));
  const end = months.findIndex((m) => m.month === latestMonth) + 1;
  const shown = months.slice(Math.max(0, first, end - years * 12), end);
  const values = shown.map((m) => (m.missing ? null : m.regions?.[region.id]?.index ?? null));
  const peak = peakOf(values);
  const yTicks = valueTicks(peak?.value ?? 0);
  const top = yTicks[yTicks.length - 1].value;
  const y = (v: number) => H - 2 - (v / top) * (H - 4); // as in linePaths
  const xTicks = timeTicks(shown.map((m) => m.month));
  const latest = values.at(-1);
  const label = `${regionName(region)}, ${formatMonth(shown[0].month)} to ${formatMonth(latestMonth)}: signal index`
    + (peak ? `, highest ${peak.value.toFixed(2)} in ${formatMonth(shown[peak.index].month)}` : "")
    + (latest != null ? `, latest ${latest.toFixed(2)}` : "");
  return (
    <div className="offshore">
      <h3 className="block-title">Offshore signal</h3>
      <p className="block-text">Monthly satellite signal above its usual level, away from the coast.</p>
      <div className="offshore-menus">
        <span className="range-select">
          <select aria-label="Region" value={region.id} onChange={(e) => setRegionId(e.target.value)}>
            {monthly.regions.map((r) => <option key={r.id} value={r.id}>{regionName(r)}</option>)}
          </select>
          <RangeIcon />
        </span>
        <span className="range-select">
          <select aria-label="Time span" value={years} onChange={(e) => setYears(Number(e.target.value) as Range)}>
            {RANGES.map((n) => <option key={n} value={n}>{n === 1 ? "1 year" : `${n} years`}</option>)}
          </select>
          <RangeIcon />
        </span>
      </div>
      <div className="offshore-chart" role="img" aria-label={label}>
        <span className="offshore-y-name">Signal index</span>
        <div className="offshore-y">
          {yTicks.map((t) => <span key={t.label} style={{ top: `${(y(t.value) / H) * 100}%` }}>{t.label}</span>)}
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
          {yTicks.map((t) => <line key={t.label} x1={0} x2={W} y1={y(t.value)} y2={y(t.value)} className="offshore-line" />)}
          {linePaths(values, W, H, top).map((d, i) => <path key={i} d={d} className="spark-line" />)}
        </svg>
        <div className="offshore-x">
          {xTicks.map((t) => (
            <span key={t.label} style={{ left: `${t.at * 100}%`, transform: t.at > 0.96 ? "translateX(-100%)" : undefined }}>{t.label}</span>
          ))}
        </div>
        <span className="offshore-x-name">{years === 1 ? "Month" : "Year"}</span>
      </div>
      {CAUTION[region.id] && <p className="block-note">{CAUTION[region.id]}</p>}
    </div>
  );
}
