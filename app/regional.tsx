// "Regional statistics": this site's offshore index as one chart, then USF's
// monthly tonnage (owner's Figma, 2026-12-21). Two different measures, each
// with its own source.
import { formatDataDate, formatMonth, type Monthly } from "@/lib/frame";
import { formatMillions, formatTons, percentChange, regionFullName, type Outlook } from "@/lib/layers";
import Offshore from "./offshore";

// The offshore signal graph is hidden for now (owner, 2026-12-23). Set to true
// to bring back the graph and its part of "How to read this data".
const SHOW_OFFSHORE: boolean = false;

const COUNT = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight"];
const monthOnly = (key: string) => formatMonth(key).split(" ")[0];

/** "−57%" -> "Down 57% from", for the sentence about the total. */
const changeWords = (c: string) => (c === "0%" ? "Unchanged from" : `${c.startsWith("+") ? "Up" : "Down"} ${c.slice(1)} from`);

export default function Regional({ monthly, outlook }: { monthly: Monthly | null; outlook: Outlook | null }) {
  const latest = (SHOW_OFFSHORE && monthly?.months || []).flatMap((m) => (m.missing || !m.regions ? [] : [m])).at(-1);
  if (!latest && !outlook) return null;
  const before = outlook?.previous;
  const totalChange = outlook && percentChange(outlook.total.tons, before?.total);
  return (
    <section className="block" aria-labelledby="regional-title">
      <h2 className="cap label" id="regional-title">
        Regional statistics <span className="slash">/</span> {formatMonth(latest?.month ?? outlook!.month)}
      </h2>
      {monthly && latest && <Offshore monthly={monthly} latestMonth={latest.month} />}
      {outlook && (
        <div className="tonnage two-col">
          <div>
            <h3 className="block-title">{formatMillions(outlook.total.tons)} million metric tons</h3>
            <p className="block-text">
              USF’s {monthOnly(outlook.month)} estimate (wet weight) across {COUNT[outlook.regions.length] ?? outlook.regions.length} regions,
              including the eastern Atlantic.{before && totalChange && ` ${changeWords(totalChange)} ${monthOnly(before.month)}.`}{" "}
              <a href={outlook.source_url} target="_blank" rel="noopener noreferrer">Monthly bulletin{"\u00a0↗\ufe0e"}</a>
            </p>
          </div>
          <table className="tonnage-table">
            <thead>
              <tr>
                <th scope="col">Region</th>
                <th scope="col">{monthOnly(outlook.month)}</th>
                {before && <th scope="col">vs {monthOnly(before.month)}</th>}
              </tr>
            </thead>
            <tbody>
              {outlook.regions.map((r) => (
                <tr key={r.id}>
                  <th scope="row">{regionFullName(r)}</th>
                  <td>{formatTons(r.tons)} t</td>
                  {before && <td>{percentChange(r.tons, before.regions[r.id]) ?? "–"}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="sub-block">
        <h3>How to read this data</h3>
        {latest && <p className="block-text">
          The offshore signal and USF’s tonnage are separate measures and don’t match in size. The offshore
          index is relative, for comparing months within a region: a quicklook, not tons, percent cover or a
          forecast. Its regions are simple boxes that approximate USF’s. The strip within 10 km of land is left
          out, as on the map; coastal water just beyond it, sun glint and cloud edges can still raise Gulf and
          northern Atlantic values when sargassum is scarce. Zero doesn’t mean no sargassum.
        </p>}
        {outlook && (
          <p className="block-text">
            The tonnage comes from USF’s bulletin of{" "}
            <time dateTime={outlook.bulletin_date}>{formatDataDate(outlook.bulletin_date)}</time> (Optical Oceanography
            Lab, USF College of Marine Science), not from this map.{before && (
              <> Changes are worked out here from USF’s rounded figures, using its{" "}
                <a href={before.source_url} target="_blank" rel="noopener noreferrer">{monthOnly(before.month)} bulletin{"\u00a0↗\ufe0e"}</a>.</>
            )} The eastern Atlantic lies outside this map. Not
            for a specific beach. USF: “{outlook.summary}”
          </p>
        )}
      </div>
    </section>
  );
}
