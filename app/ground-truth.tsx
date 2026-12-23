// "Ground truth": weekly trap measurements at La Parguera, Puerto Rico
// (CARICOOS / UPR Mayagüez), from public/data/caricoos.json (pipeline
// caricoos.py). A section below the map, above Learn (owner, 2026-12-20).
// The text is here; the map and the list work together in traps.tsx.
import { formatLongDate, snapshot, type BaseMap, type Caricoos } from "@/lib/traps";
import Fold from "./fold";
import Traps from "./traps";

export default function GroundTruth({ data, base }: { data: Caricoos; base: BaseMap | null }) {
  if (data.weeks.length === 0) return null;
  const now = snapshot(data);
  return (
    <section className="block" aria-labelledby="ground-title">
      <h2 className="cap label" id="ground-title">Ground truth <span className="slash">/</span> La Parguera, Puerto Rico</h2>
      <div className="ground-text">
        <p className="block-title">Detailed Measurements from La&nbsp;Parguera</p>
        <p className="block-lead">
          Latest reading: <time dateTime={now.date}>{formatLongDate(now.date)}</time> via CARICOOS measurements from
          the {now.n} {now.n === 1 ? "trap with a good reading" : "traps with good readings"} off La Parguera, Puerto Rico.
        </p>
        <Fold title="What Is CARICOOS?">
          <p className="block-text">
            <a href="https://www.caricoos.org/" target="_blank" rel="noopener noreferrer">CARICOOS</a> is the Caribbean
            Coastal Ocean Observing System. It tracks the sea around Puerto Rico and the US Virgin Islands with buoys,
            radars and weather stations, and shares the data for free. Funded by NOAA, it’s one of 11 regional systems in
            the US ocean observing network.
          </p>
        </Fold>
        <Fold title="How Are Measurements Taken?" phoneTitle>
          <p className="block-text">
            About once a week, the University of Puerto Rico at Mayagüez and CARICOOS weigh the wet sargassum caught in
            traps on reefs and mangrove cays off Puerto Rico’s southwest coast. Catches are given per metre of trap width.
            The traps span about 8 km of coast, in water the satellite map leaves out, so the two can’t be compared.
            Method:{" "}
            <a href="https://doi.org/10.3389/fmars.2025.1612438" target="_blank" rel="noopener noreferrer">Molina-Cora et al. 2025</a>
          </p>
        </Fold>
      </div>
      <Traps now={now} base={base} />
    </section>
  );
}
