// The page: header with the latest data date, then the views (Explorer).
// latest.json and monthly.json are read when the site is built, so the data
// date is in the page itself. The daily data job commits new
// data, and Vercel rebuilds the site each time.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { formatDataDate, type Coastal, type Latest, type Monthly } from "@/lib/frame";
import { headline, monthName, regionStatus, windowLabel, type Summary } from "@/lib/summary";
import Explorer from "./explorer";
import Learn from "./learn";

// No try/catch on purpose: if latest.json is missing or broken, the build
// fails loudly and Vercel keeps serving the last good version of the site.
function readLatest(): Latest {
  const file = path.join(process.cwd(), "public", "data", "latest.json");
  return JSON.parse(readFileSync(file, "utf8"));
}

// monthly.json is optional: without it, the History and Regions views are off.
function readMonthly(): Monthly | null {
  const file = path.join(process.cwd(), "public", "data", "monthly.json");
  if (!existsSync(file)) return null;
  const monthly: Monthly = JSON.parse(readFileSync(file, "utf8"));
  return monthly.months.some((m) => !m.missing) ? monthly : null;
}

// summary.json is optional too (pipeline summary.py): without it, no summary line.
function readSummary(): Summary | null {
  const file = path.join(process.cwd(), "public", "data", "summary.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
}

// The owner asked to hide NOAA's coastal risk lines for now (2026-12-02): they
// read as "sargassum on every beach". The daily job still updates coastal.json;
// set this to true to show the lines and their panel again.
const SHOW_COASTAL = false;

// coastal.json is optional too: without it, the coastal risk layer is off.
function readCoastal(): Coastal | null {
  if (!SHOW_COASTAL) return null;
  const file = path.join(process.cwd(), "public", "data", "coastal.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
}

export default function Home() {
  const latest = readLatest();
  const monthly = readMonthly();
  const coastal = readCoastal();
  const summary = readSummary();
  return (
    <main className="now">
      <header className="now-head">
        <p className="wip cap">Work in progress · may change</p>
        <h1>Sargassum Map</h1>
        <p className="lede">
          A quicklook of floating sargassum across the Caribbean, Gulf of Mexico and western
          Atlantic, from USF satellite data: where the satellite sees a seaweed-like signal, not how
          much is there.
        </p>
        {summary && (
          <section className="summary" aria-labelledby="summary-title">
            <p className="cap label" id="summary-title">Lately: {windowLabel(summary)}</p>
            <p className="summary-line">{headline(summary)}</p>
            <ul className="summary-regions">
              {summary.regions.map((r) => (
                <li key={r.id}>
                  <span>{r.name}</span>
                  <span>{regionStatus(r, summary.compare_month)}</span>
                </li>
              ))}
            </ul>
            <p className="summary-note">
              The past four weeks against every {monthName(summary.compare_month)} since 2016, for the
              signal more than 10 km from shore. A quicklook, not amounts or a forecast.
            </p>
          </section>
        )}
        <div className="date-block">
          <p className="cap label">Latest data</p>
          <p className="date">
            <time dateTime={latest.data_date}>{formatDataDate(latest.data_date)}</time>
          </p>
          <p className="sub">7-day composite</p>
        </div>
      </header>
      <Explorer latest={latest} monthly={monthly} coastal={coastal} summary={summary} />
      <Learn />
    </main>
  );
}
