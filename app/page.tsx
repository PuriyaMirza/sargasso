// The page: header with the latest data date, then the views (Explorer).
// latest.json and monthly.json are read when the site is built, so the data
// date is in the page itself. The daily data job commits new
// data, and Vercel rebuilds the site each time.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { formatDataDate, type Coastal, type Density, type Latest, type Monthly } from "@/lib/frame";
import { headline, regionStatus, windowLabel, type Summary } from "@/lib/summary";
import CreditsLink from "./credits-link";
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

// density.json is optional too (pipeline density.py): without it, no USF density toggle.
function readDensity(): Density | null {
  const file = path.join(process.cwd(), "public", "data", "density.json");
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

const SUMMARY_NOTE =
  "The past four weeks against about the same time of year in every year since 2016 (ten years; sensor changes not corrected), for the signal more than 10 km from shore. A quicklook, not amounts or a forecast.";

function regionRows(summary: Summary) {
  return summary.regions.map((r) => (
    <li key={r.id}>
      <span>{r.name}</span>
      <span>{regionStatus(r, summary)}</span>
    </li>
  ));
}

export default function Home() {
  const latest = readLatest();
  const monthly = readMonthly();
  const coastal = readCoastal();
  const density = readDensity();
  const summary = readSummary();
  return (
    <main className="now">
      {/* Everything above Learn. On desktop it's the two-column part, and the map
          stays in view only while this block scrolls past; on a phone it
          dissolves so its blocks take the phone order (globals.css). */}
      <div className="top">
        <header className="now-head">
          <p className="wip cap">Work in progress · may change</p>
          <h1>Sargassum Map</h1>
          <p className="lede">
            A satellite quicklook of floating sargassum across the Caribbean, Gulf of Mexico and
            western Atlantic, from USF data. Colors from dark teal and navy through purple and pink to orange
            mean a stronger seaweed-like satellite signal, not a measured amount.
          </p>
          <div className="date-block">
            <p className="cap label">
              Latest data <time className="date" dateTime={latest.data_date}>{formatDataDate(latest.data_date)}</time>
            </p>
            <p className="sub">7-day composite</p>
            <p className="data-credit">
              Data: <a href="https://optics.marine.usf.edu/projects/saws.html" target="_blank" rel="noopener noreferrer">USF</a>, via{" "}
              <a href="https://cwcgom.aoml.noaa.gov/erddap/info/noaa_aoml_atlantic_oceanwatch_AFAI_7D/index.html" target="_blank" rel="noopener noreferrer">NOAA ERDDAP</a>{" "}
              · <CreditsLink />
            </p>
          </div>
        </header>
        <Explorer latest={latest} monthly={monthly} coastal={coastal} summary={summary} density={density} />
        {/* After the map in the page; on desktop it ends the left column (globals.css). */}
        {summary && (
          <section className="summary" aria-labelledby="summary-title">
            <p className="cap label" id="summary-title">Lately: {windowLabel(summary)}</p>
            <p className="summary-line">{headline(summary)}</p>
            {/* The region list shows in full on wider screens; on a phone it folds away to keep the page short. */}
            <ul className="summary-regions summary-wide">{regionRows(summary)}</ul>
            <p className="summary-note summary-wide">{SUMMARY_NOTE}</p>
            <details className="summary-more">
              <summary>By region</summary>
              <ul className="summary-regions">{regionRows(summary)}</ul>
              <p className="summary-note">{SUMMARY_NOTE}</p>
            </details>
          </section>
        )}
      </div>
      <Learn />
    </main>
  );
}
