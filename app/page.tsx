// The page: header with the latest data date, then the views (Explorer).
// latest.json and monthly.json are read when the site is built, so the data
// date is in the page itself. The daily data job commits new
// data, and Vercel rebuilds the site each time.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { formatDataDate, type Coastal, type Density, type Latest, type Monthly } from "@/lib/frame";
import { headline, regionStatus, windowLabel, type Summary } from "@/lib/summary";
import { readHistory, readOutlook, type History, type Outlook } from "@/lib/layers";
import CreditsLink from "./credits-link";
import Explorer, { Sparklines } from "./explorer";
import GroundTruth, { type Caricoos } from "./ground-truth";
import Learn from "./learn";

// No try/catch on purpose: if latest.json is missing or broken, the build
// fails loudly and Vercel keeps serving the last good version of the site.
function readLatest(): Latest {
  const file = path.join(process.cwd(), "public", "data", "latest.json");
  return JSON.parse(readFileSync(file, "utf8"));
}

// monthly.json is optional: without it, the Monthly and Regions views are off (and the page opens on Now).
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

// coastal.json is optional too: without it, there's no "NOAA beaching risk"
// switch. The lines were hidden on 2026-12-02 (they read as "sargassum on
// every beach"); they're back as a switch that starts off, with Medium and
// High only and a line saying what they are (DECISIONS.md, 2026-12-18).
function readCoastal(): Coastal | null {
  const file = path.join(process.cwd(), "public", "data", "coastal.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
}

// caricoos.json is optional (pipeline caricoos.py): without it, no Ground truth section.
function readCaricoos(): Caricoos | null {
  const file = path.join(process.cwd(), "public", "data", "caricoos.json");
  if (!existsSync(file)) return null;
  try {
    const data: Caricoos = JSON.parse(readFileSync(file, "utf8"));
    return Array.isArray(data.weeks) && Array.isArray(data.stations) ? data : null;
  } catch (e) {
    console.error("caricoos.json could not be read:", e); // hides the section, doesn't fail the build
    return null;
  }
}

// usf-outlook.json is updated by hand each month from USF's bulletin
// (DECISIONS.md, 2026-12-18). Missing or out of shape: no tonnage card.
function readUsfOutlook(): Outlook | null {
  const file = path.join(process.cwd(), "public", "data", "usf-outlook.json");
  if (!existsSync(file)) return null;
  try {
    return readOutlook(JSON.parse(readFileSync(file, "utf8")));
  } catch (e) {
    // A broken file only hides the card; it must not fail the build.
    console.error("usf-outlook.json could not be read:", e);
    return null;
  }
}

// history.json (pipeline history.py): percent cover and beaching risk for
// 30 days and Monthly. Missing or broken: those layers show on Now only.
function readLayerHistory(): History | null {
  const file = path.join(process.cwd(), "public", "data", "history.json");
  if (!existsSync(file)) return null;
  try {
    return readHistory(JSON.parse(readFileSync(file, "utf8")));
  } catch (e) {
    console.error("history.json could not be read:", e);
    return null;
  }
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
  const caricoos = readCaricoos();
  const coastal = readCoastal();
  const density = readDensity();
  const summary = readSummary();
  const outlook = readUsfOutlook();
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
            A satellite quicklook of floating sargassum across the Caribbean, Gulf of Mexico and western Atlantic.
          </p>
          <div className="date-block">
            <p className="latest">
              <span className="cap label">Latest data:</span>{" "}
              <time className="date" dateTime={latest.data_date}>{formatDataDate(latest.data_date)}</time>{" "}
              <span className="kind">(7-day composite)</span>
            </p>
            <p className="data-credit">
              Data Source: <a href="https://optics.marine.usf.edu/projects/saws.html" target="_blank" rel="noopener noreferrer">USF</a>, via{" "}
              <a href="https://cwcgom.aoml.noaa.gov/erddap/info/noaa_aoml_atlantic_oceanwatch_AFAI_7D/index.html" target="_blank" rel="noopener noreferrer">NOAA ERDDAP</a>{" "}
              · <CreditsLink />
            </p>
          </div>
        </header>
        <Explorer latest={latest} monthly={monthly} coastal={coastal} summary={summary} density={density} outlook={outlook} layerHistory={readLayerHistory()} />
        {/* After the map in the page; on desktop it ends the left column (globals.css). */}
        {summary && (
          // A closed accordion (owner, 2026-12-20).
          <details className="summary fold-acc">
            <summary className="cap label">About the past 4 weeks</summary>
            <p className="stepper-note">{windowLabel(summary)}</p>
            <p className="summary-line">{headline(summary)}</p>
            {/* The region list shows in full on wider screens; on a phone it folds away to keep the page short. */}
            <ul className="summary-regions summary-wide">{regionRows(summary)}</ul>
            <p className="summary-note summary-wide">{SUMMARY_NOTE}</p>
            <details className="summary-more">
              <summary>By region</summary>
              <ul className="summary-regions">{regionRows(summary)}</ul>
              <p className="summary-note">{SUMMARY_NOTE}</p>
            </details>
          </details>
        )}
      </div>
      {/* Regions: a section of its own above Learn, not a map view (owner, 2026-12-18). */}
      {monthly && monthly.months.some((m) => !m.missing && m.regions) && (
        <section className="regions" aria-label="Regions">
          <Sparklines monthly={monthly} selected={monthly.months.filter((m) => !m.missing).at(-1)!.month} />
        </section>
      )}
      {caricoos && <GroundTruth data={caricoos} />}
      <Learn />
    </main>
  );
}
