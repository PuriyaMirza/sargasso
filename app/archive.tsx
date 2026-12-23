// "Monthly Regional Index" (the archive) under the map: every month since 2017 as a colored cell;
// choosing one shows it on the map (owner's Figma, 2026-12-21).
import { colorAt, formatMonth, monthScore, type Monthly } from "@/lib/frame";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default function Archive({ monthly, selected, onSelect }: {
  monthly: Monthly;
  selected: string | null; // null while the map shows a day, not a month
  onSelect: (month: string) => void;
}) {
  const years = [monthly.months[0], monthly.months[monthly.months.length - 1]].map((m) => m.month.slice(0, 4));
  return (
    <section className="archive" aria-labelledby="archive-title">
      <p className="cap label">{years[0]} – {years[1]}</p>
      <h2 id="archive-title" className="block-title">Monthly Regional Index</h2>
      <div className="archive-body">
        <p className="block-text">
          How far the satellite signal rises above its usual level in the Caribbean and Central West Atlantic.
        </p>
        <Grid monthly={monthly} selected={selected} onSelect={onSelect} />
        <div className="archive-how">
          <h3>How to read this data</h3>
          <ul>
            <li>Each square is one month’s average across both regions, leaving out water within 10 km of land</li>
            <li>Brighter colors mean stronger relative sargassum signal; stripes mean no data</li>
            <li>Best for comparing seasons and spotting standout years</li>
            <li>Satellite readings drift slowly over the years, so compare distant years with care</li>
            <li>Colors are scaled for this grid, not the map</li>
            <li>The top and bottom 5% share the end colors</li>
          </ul>
          <p className="block-note">
            Two regions are left out. Gulf of Mexico readings stay too high from October to December, when USF
            finds little sargassum there. In the Northern West Atlantic, the satellite product covers only part of
            the area, and its signal doesn’t track USF’s percent cover estimates.
          </p>
        </div>
      </div>
    </section>
  );
}

/** Years down, months across; each cell is shaded by that month's index. */
function Grid({ monthly, selected, onSelect }: { monthly: Monthly; selected: string | null; onSelect: (m: string) => void }) {
  const byMonth = new Map(monthly.months.map((m) => [m.month, m]));
  const scores = monthly.months.map(monthScore).filter((s): s is number => s !== null);
  // Stretch the colors over this grid's own range, so months differ visibly
  // (the scores sit in a narrow band of the map's scale). The 5th to 95th
  // percentile, so a few extreme months don't flatten the rest.
  const sorted = [...scores].sort((x, y) => x - y);
  const pct = (q: number) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : 0;
  const lo = pct(0.05), hi = pct(0.95);
  const span = Math.max(hi - lo, 1e-9);
  const firstYear = Number(monthly.months[0].month.slice(0, 4));
  const lastYear = Number(monthly.months[monthly.months.length - 1].month.slice(0, 4));
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => lastYear - i); // newest first

  return (
    <div className="almanac-grid" role="group" aria-label="Monthly index by year and month">
      <span aria-hidden="true" />
      {MONTHS.map((m) => (
        <span key={m} className="almanac-head" aria-hidden="true">{m[0]}<span className="wide-only">{m.slice(1)}</span></span>
      ))}
      {years.map((y) => (
        <div key={y} className="almanac-row">
          <span className="almanac-year" aria-hidden="true">{y}</span>
          {MONTHS.map((_, mi) => {
            const key = `${y}-${String(mi + 1).padStart(2, "0")}`;
            const rec = byMonth.get(key);
            const score = rec ? monthScore(rec) : null;
            if (!rec || rec.missing || score === null) {
              return <span key={key} className="almanac-cell empty" role="img" aria-label={`${formatMonth(key)}: no data`} />;
            }
            const [r, g, b] = colorAt(hi - lo < 1e-6 ? 0.5 : 0.1 + 0.9 * Math.min(1, Math.max(0, (score - lo) / span)));
            return (
              <button
                key={key}
                type="button"
                className="almanac-cell"
                style={{ background: `rgb(${r} ${g} ${b})` }}
                aria-pressed={key === selected}
                aria-label={`${formatMonth(key)}: relative index ${score.toFixed(2)}`}
                onClick={() => onSelect(key)}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}
