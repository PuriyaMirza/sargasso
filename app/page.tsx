// The page: header, then the views (Explorer).
// latest.json and monthly.json are read when the site is built, so the data
// date is in the page itself. The daily data job commits new
// data, and Vercel rebuilds the site each time.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { formatDataDate, type Coastal, type Density, type Latest, type Monthly } from "@/lib/frame";
import { headline, headlineGaps, regionName, regionStatus, summaryNote, titleCase, windowLabel, type Summary } from "@/lib/summary";
import { readHistory, readOutlook, type History, type Outlook } from "@/lib/layers";
import BubbleNav from "./bubble-nav";
import Explorer from "./explorer";
import type { BaseMap, Caricoos } from "@/lib/traps";
import GroundTruth from "./ground-truth";
import Learn from "./learn";
import Regional from "./regional";
import ScrollLink from "./scroll-link";

// No try/catch on purpose: if latest.json is missing or broken, the build
// fails loudly and Vercel keeps serving the last good version of the site.
function readLatest(): Latest {
  const file = path.join(process.cwd(), "public", "data", "latest.json");
  return JSON.parse(readFileSync(file, "utf8"));
}

// monthly.json is optional: without it, the Monthly view and archive are off (and the page opens on Now).
function readMonthly(): Monthly | null {
  const file = path.join(process.cwd(), "public", "data", "monthly.json");
  if (!existsSync(file)) return null;
  const monthly: Monthly = JSON.parse(readFileSync(file, "utf8"));
  return monthly.months.some((m) => !m.missing) ? monthly : null;
}

// summary.json is optional too (pipeline summary.py): without it, no "Lately" section.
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
    if (Array.isArray(data.stations) && Array.isArray(data.weeks) && data.weeks.every((w) => Array.isArray(w.kg))) return data;
    console.error("caricoos.json has an older shape (no readings per week): the Ground truth section is hidden until the daily job runs");
    return null;
  } catch (e) {
    console.error("caricoos.json could not be read:", e); // hides the section, doesn't fail the build
    return null;
  }
}

// parguera/base.json (pipeline parguera.py, run by hand): the base map under
// the traps. Without it, the section keeps its text, chart and list.
function readBaseMap(): BaseMap | null {
  const file = path.join(process.cwd(), "public", "data", "parguera", "base.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
}

// usf-outlook.json is updated by hand each month from USF's bulletin
// (DECISIONS.md, 2026-12-18). Missing or out of shape: no Regional statistics section.
function readUsfOutlook(): Outlook | null {
  const file = path.join(process.cwd(), "public", "data", "usf-outlook.json");
  if (!existsSync(file)) return null;
  try {
    return readOutlook(JSON.parse(readFileSync(file, "utf8")));
  } catch (e) {
    // A broken file only hides the section; it must not fail the build.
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

const USF = "https://optics.marine.usf.edu/projects/saws.html";
const ERDDAP = "https://cwcgom.aoml.noaa.gov/erddap/info/noaa_aoml_atlantic_oceanwatch_AFAI_7D/index.html";

export default function Home() {
  const latest = readLatest();
  const caricoos = readCaricoos();
  const summary = readSummary();
  const monthly = readMonthly();
  return (
    <main className="now">
      <header className="now-head">
        <div>
          <h1>Sargassum Map</h1>
          {/* Wide screens: one sentence, then the source link, as in the owner's Figma. Phones: one sentence with both links. */}
          <p className="lede wide-only">
            A satellite quicklook of floating sargassum across the Caribbean, Gulf of Mexico and western Atlantic.
          </p>
          <p className="data-credit wide-only">
            <a href={ERDDAP} target="_blank" rel="noopener noreferrer">Data from USF via NOAA ERDDAP</a>
          </p>
          <p className="lede phone-only">
            A quicklook of floating sargassum across the Caribbean, Gulf of Mexico, and Western Atlantic using{" "}
            <a href={USF} target="_blank" rel="noopener noreferrer">USF</a> satellite data via{" "}
            <a href={ERDDAP} target="_blank" rel="noopener noreferrer">NOAA ERDDAP</a>.
          </p>
        </div>
        {/* Wide screens only, as in the design; on a phone the panel under the map gives the date. */}
        <div className="latest wide-only">
          <p className="cap">Latest satellite data</p>
          <p className="latest-date"><time dateTime={latest.data_date}>{formatDataDate(latest.data_date)}</time></p>
          <p className="data-credit">7-day composite · <ScrollLink to="credits-title">View all credits</ScrollLink></p>
        </div>
      </header>

      <Explorer latest={latest} monthly={monthly} coastal={readCoastal()} density={readDensity()} layerHistory={readLayerHistory()} />

      {summary && (
        <section className="block two-col" aria-labelledby="lately-title">
          <div>
            <p className="cap label">Lately <span className="slash">/</span> {windowLabel(summary)}</p>
            <h2 id="lately-title" className="block-title">{titleCase(headline(summary))}</h2>
            {headlineGaps(summary) && <p className="block-lead">{headlineGaps(summary)}</p>}
            <p className="block-note">{summaryNote(summary)}</p>
          </div>
          <div className="lately-list">
            {/* Column titles, on wide screens only; each row makes sense without them. */}
            <p className="rows-head wide-only" aria-hidden="true"><span>Region</span><span>Satellite reading</span></p>
            <ul className="rows">
              {summary.regions.map((r) => (
                <li key={r.id}>
                  <span>{regionName(r)}</span>
                  <span className="row-value">{regionStatus(r, summary)}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
      <Regional monthly={monthly} outlook={readUsfOutlook()} />
      {caricoos && <GroundTruth data={caricoos} base={readBaseMap()} />}
      <Learn />
      <BubbleNav />
    </main>
  );
}
