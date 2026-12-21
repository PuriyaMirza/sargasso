// "Ground truth": weekly trap measurements at La Parguera, Puerto Rico
// (CARICOOS / UPR Mayagüez), from public/data/caricoos.json (pipeline
// caricoos.py). A section below the map, above Learn (owner, 2026-12-20).
import { formatDataDate } from "@/lib/frame";

export type Caricoos = {
  source: string;
  units: string;
  stations: { id: string; name: string; lat: number; lon: number; date: string; kg: number }[];
  weeks: { date: string; median: number; max: number; n: number }[];
};

const W = 300;
const H = 80;
const ACTIVE_DAYS = 60; // stations with no good reading for longer are left out of the list

function kg(v: number): string {
  return v === 0 ? "0" : v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString("en-US");
}

export default function GroundTruth({ data }: { data: Caricoos }) {
  const weeks = data.weeks;
  if (weeks.length === 0) return null;
  const last = weeks[weeks.length - 1];
  const t0 = Date.parse(weeks[0].date);
  const t1 = Date.parse(last.date);
  const x = (d: string) => (t1 === t0 ? W / 2 : ((Date.parse(d) - t0) / (t1 - t0)) * W);
  const top = Math.max(...weeks.map((w) => w.median), 1e-9);
  const y = (v: number) => H - 2 - (v / top) * (H - 4);
  // Bars, one per week: gaps between surveys stay visible as gaps.
  const bars = weeks.map((w) => `M${x(w.date).toFixed(1)},${H}V${y(w.median).toFixed(1)}`).join("");
  const years: number[] = [];
  for (let yr = new Date(t0).getUTCFullYear() + 1; yr <= new Date(t1).getUTCFullYear(); yr++) years.push(yr);
  const cutoff = t1 - ACTIVE_DAYS * 86_400_000;
  const active = data.stations.filter((s) => Date.parse(s.date) >= cutoff).sort((a, b) => b.kg - a.kg);
  const peak = weeks.reduce((a, b) => (b.median > a.median ? b : a));
  return (
    <section className="block" aria-labelledby="ground-title">
      <h2 className="cap label" id="ground-title">Ground truth <span className="slash">/</span> La Parguera, Puerto Rico</h2>
      <div className="two-col">
        <div>
          <p className="block-sub">Median {kg(last.median)} kg per metre</p>
          <p className="block-lead">
            Week of <time dateTime={last.date}>{formatDataDate(last.date)}</time>: the median (in CARICOOS’s unit) across
            the {last.n} stations with a good reading.
          </p>
          <p className="block-text">
            Measured, not from satellite: every week the University of Puerto Rico at Mayagüez and{" "}
            <a href="https://www.caricoos.org/" target="_blank" rel="noopener noreferrer">CARICOOS</a> empty traps at
            stations in one bay on Puerto Rico’s southwest coast and weigh the sargassum caught (CARICOOS reports
            kg per metre, once a week). We show the median of the stations with a good reading each week. It tells you about this bay only, and
            isn’t on the same scale as the map’s signal, which leaves out the water within 10 km of land, so the two aren’t comparable.
          </p>
        </div>
        <div>
          <figure className="spark ground-chart">
            <figcaption>
              <span>Weekly median across stations</span>
              <span className="spark-value">peak {kg(peak.median)} kg, {formatDataDate(peak.date)}</span>
            </figcaption>
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img"
              aria-label={`Weekly median sargassum biomass (kg per metre) at La Parguera, ${formatDataDate(weeks[0].date)} to ${formatDataDate(last.date)}`}>
              {years.map((yr) => {
                const xi = x(`${yr}-01-01`);
                return <line key={yr} x1={xi} x2={xi} y1={H - 4} y2={H} className="spark-tick" />;
              })}
              <path d={bars} className="ground-bars" />
            </svg>
            <div className="spark-axis" aria-hidden="true">
              {years.filter((yr) => yr % 2 === 0).map((yr) => (
                <span key={yr} style={{ left: `${(x(`${yr}-01-01`) / W) * 100}%` }}>{yr}</span>
              ))}
            </div>
          </figure>
          <details className="fold-acc">
            <summary>Each station, latest week</summary>
            <ul className="rows">
              {active.map((s) => (
                <li key={s.id}>
                  <span>{s.name}</span>
                  <span className="row-value">{kg(s.kg)} kg</span>
                </li>
              ))}
            </ul>
          </details>
        </div>
      </div>
    </section>
  );
}
