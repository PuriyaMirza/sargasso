// "Regional statistics": this site's offshore index per region, beside USF's
// monthly tonnage (owner's Figma, 2026-12-21). Two different measures, each
// with its own source.
import { formatDataDate, formatMonth, type Monthly } from "@/lib/frame";
import { formatMillions, formatTons, regionFullName, type Outlook } from "@/lib/layers";
import Offshore from "./offshore";

const COUNT = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight"];
const monthOnly = (key: string) => formatMonth(key).split(" ")[0];

export default function Regional({ monthly, outlook }: { monthly: Monthly | null; outlook: Outlook | null }) {
  const latest = (monthly?.months ?? []).flatMap((m) => (m.missing || !m.regions ? [] : [m])).at(-1);
  if (!latest && !outlook) return null;
  return (
    <section className="block" aria-labelledby="regional-title">
      <h2 className="cap label" id="regional-title">
        Regional statistics <span className="slash">/</span> {formatMonth(latest?.month ?? outlook!.month)}
      </h2>
      <div className="two-col">
        {monthly && latest && <Offshore monthly={monthly} latestMonth={latest.month} />}
        {outlook && (
          <div>
            <h3 className="block-title">{formatMillions(outlook.total.tons)} million metric tons</h3>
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
      <div className="sub-block">
        <h3>How to read this data</h3>
        <p className="block-text">
          The offshore signal and USF’s tonnage are separate measures and don’t match in size. The offshore
          index is relative, for comparing months within a region: a quicklook, not tons, percent cover or a
          forecast. Its regions are simple boxes that approximate USF’s. The strip within 10 km of land is left
          out, as on the map; coastal water just beyond it, sun glint and cloud edges can still raise Gulf and
          northern Atlantic values when sargassum is scarce. Gulf values read too high from October to December, and
          cover less sea since August 2024. USF’s data doesn’t confirm the northern Atlantic values. Zero doesn’t mean
          no sargassum.
        </p>
        {outlook && (
          <p className="block-text">
            The tonnage comes from USF’s bulletin of{" "}
            <time dateTime={outlook.bulletin_date}>{formatDataDate(outlook.bulletin_date)}</time> (Optical Oceanography
            Lab, USF College of Marine Science), not from this map. The eastern Atlantic lies outside this map. Not
            for a specific beach. USF: “{outlook.summary}”
          </p>
        )}
      </div>
    </section>
  );
}
