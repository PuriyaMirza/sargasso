// "Regional statistics": this site's offshore index per region, beside USF's
// monthly tonnage (owner's Figma, 2026-12-21). Two different measures, each
// with its own source; plain HTML and SVG, no browser code.
import { formatDataDate, formatMonth, type Monthly } from "@/lib/frame";
import { formatMillions, formatTons, regionFullName, type Outlook } from "@/lib/layers";
import { linePaths, regionName } from "@/lib/summary";

const W = 210;
const H = 39;
const COUNT = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight"];
const monthOnly = (key: string) => formatMonth(key).split(" ")[0];
const shortMonth = (key: string) => `${monthOnly(key).slice(0, 3)} ${key.slice(0, 4)}`;

export default function Regional({ monthly, outlook }: { monthly: Monthly | null; outlook: Outlook | null }) {
  const months = monthly?.months ?? [];
  // Start at the first unbroken stretch (3+ months in a row): the record's
  // first two months are followed by five missing ones and drew as a stub.
  const first = months.findIndex((_, i) => months.slice(i, i + 3).length === 3 && months.slice(i, i + 3).every((m) => !m.missing));
  const shown = months.slice(Math.max(0, first));
  const latest = shown.flatMap((m) => (m.missing || !m.regions ? [] : [m])).at(-1);
  if (!latest && !outlook) return null;
  return (
    <section className="block" aria-labelledby="regional-title">
      <h2 className="cap label" id="regional-title">
        Regional statistics <span className="slash">/</span> {formatMonth(latest?.month ?? outlook!.month)}
      </h2>
      <div className="two-col">
        {monthly && latest && (
          <div>
            <h3 className="block-sub">Offshore signal</h3>
            <p className="block-text">
              {shortMonth(shown[0].month)} – {shortMonth(latest.month)}. Each chart has its own scale. Values show
              the {monthOnly(latest.month)} index. Gulf values run high from October to December, and the northern
              Atlantic can’t be checked against USF.
            </p>
            <ul className="rows rows-spark">
              {monthly.regions.map((region) => {
                const values = shown.map((m) => (m.missing ? null : m.regions?.[region.id]?.index ?? null));
                const value = latest.regions?.[region.id]?.index ?? null;
                const max = Math.max(...values.filter((v): v is number => v !== null), 1e-9);
                return (
                  <li key={region.id}>
                    <span>{regionName(region)}</span>
                    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
                      {linePaths(values, W, H, max).map((d, i) => <path key={i} d={d} className="spark-line" />)}
                    </svg>
                    <span className="row-value">{value !== null ? value.toFixed(2) : "–"}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {outlook && (
          <div>
            <h3 className="block-sub">{formatMillions(outlook.total.tons)} million metric tons</h3>
            <p className="block-text">
              USF’s {monthOnly(outlook.month)} estimate (wet weight) across {COUNT[outlook.regions.length] ?? outlook.regions.length} regions,
              including the eastern Atlantic.{" "}
              <a href={outlook.source_url} target="_blank" rel="noopener noreferrer">Monthly bulletin{"\u00a0↗\ufe0e"}</a>
            </p>
            <ul className="rows">
              {outlook.regions.map((r) => (
                <li key={r.id}>
                  <span>{regionFullName(r)}</span>
                  <span className="row-value">{formatTons(r.tons)} t</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <details className="fold-acc">
        <summary>How to read this data</summary>
        <p className="block-text">
          The offshore signal and USF’s tonnage are separate measures and don’t match in size. The offshore
          index is relative, for comparing months within a region: a quicklook, not tons, percent cover or a
          forecast. Its regions are simple boxes that approximate USF’s. The strip within 10 km of land is left
          out, as on the map; coastal water just beyond it, sun glint and cloud edges can still raise Gulf and
          northern Atlantic values when sargassum is scarce. Zero doesn’t mean no sargassum.
        </p>
        {outlook && (
          <p className="block-text">
            The tonnage comes from USF’s bulletin of{" "}
            <time dateTime={outlook.bulletin_date}>{formatDataDate(outlook.bulletin_date)}</time> (Optical Oceanography
            Lab, USF College of Marine Science), not from this map. The eastern Atlantic lies outside this map. Not
            for a specific beach. USF: “{outlook.summary}”
          </p>
        )}
      </details>
    </section>
  );
}
