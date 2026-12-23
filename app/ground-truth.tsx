// "Ground truth": weekly trap measurements at La Parguera, Puerto Rico
// (CARICOOS / UPR Mayagüez), from public/data/caricoos.json (pipeline
// caricoos.py). A section below the map, above Learn (owner, 2026-12-20).
// The chart, the map and the list work together in traps.tsx (owner, 2026-12-23).
import { formatDataDate } from "@/lib/frame";
import { formatKg, type BaseMap, type Caricoos } from "@/lib/traps";
import Traps from "./traps";

export default function GroundTruth({ data, base }: { data: Caricoos; base: BaseMap | null }) {
  const { weeks } = data;
  if (weeks.length === 0) return null;
  const last = weeks[weeks.length - 1];
  return (
    <section className="block" aria-labelledby="ground-title">
      <h2 className="cap label" id="ground-title">Ground truth <span className="slash">/</span> La Parguera, Puerto Rico</h2>
      <Traps data={data} base={base}>
        <p className="block-title">Median {formatKg(last.median)} kg per Metre</p>
        <p className="block-lead">
          Week to <time dateTime={last.date}>{formatDataDate(last.date)}</time>: the median (in CARICOOS’s unit) across
          the {last.n} traps with a good reading.
        </p>
        <p className="block-text">
          Measured, not from satellite: about once a week the University of Puerto Rico at Mayagüez and{" "}
          <a href="https://www.caricoos.org/" target="_blank" rel="noopener noreferrer">CARICOOS</a> empty traps on the
          reefs and mangrove cays off Puerto Rico’s southwest coast and weigh the sargassum caught (CARICOOS reports kg
          per metre a week). The traps face the prevailing southeasterly wind. They tell you about these few kilometres
          only, and aren’t on the same scale as the satellite map, which leaves out the water within 10 km of land, so the
          two aren’t comparable.
        </p>
      </Traps>
    </section>
  );
}
