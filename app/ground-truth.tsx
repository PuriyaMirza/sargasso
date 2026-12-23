// "Ground truth": weekly trap measurements at La Parguera, Puerto Rico
// (CARICOOS / UPR Mayagüez), from public/data/caricoos.json (pipeline
// caricoos.py). A section below the map, above Learn (owner, 2026-12-20).
// The text is here; the map and the list work together in traps.tsx.
import { formatLongDate, snapshot, type BaseMap, type Caricoos } from "@/lib/traps";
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
        <div className="ground-about">
          <h3>What Is CARICOOS?</h3>
          <p className="block-text">
            <a href="https://www.caricoos.org/" target="_blank" rel="noopener noreferrer">CARICOOS</a> is the Caribbean
            Coastal Ocean Observing System. It tracks the sea around Puerto Rico and the US Virgin Islands with buoys,
            radars and weather stations, and shares the data for free. Funded by NOAA, it’s one of 11 regional systems in
            the US ocean observing network.
          </p>
        </div>
        <p className="block-text">
          Measured, not from satellite: about once a week the University of Puerto Rico at Mayagüez and CARICOOS empty
          traps on the reefs and mangrove cays off Puerto Rico’s southwest coast and weigh the sargassum caught (CARICOOS
          reports kg per metre a week). The traps face the prevailing southeasterly wind. They tell you about these few
          kilometres only, and aren’t on the same scale as the satellite map, which leaves out the water within 10 km of
          land, so the two aren’t comparable.
        </p>
      </div>
      <Traps now={now} base={base} />
    </section>
  );
}
