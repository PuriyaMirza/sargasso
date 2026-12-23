// "Regional statistics": this site's offshore index as one chart, then USF's
// monthly tonnage (owner's Figma, 2026-12-21). Two different measures, each
// with its own source.
import { formatMonth, type Monthly } from "@/lib/frame";
import { formatMillions, formatTons, regionFullName, type Outlook } from "@/lib/layers";
import Offshore from "./offshore";

// The offshore signal graph is hidden for now (owner, 2026-12-23). Set to true
// to bring back the graph and its part of "About This Data".
const SHOW_OFFSHORE: boolean = false;

const COUNT = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight"];
const monthOnly = (key: string) => formatMonth(key).split(" ")[0];

export default function Regional({ monthly, outlook }: { monthly: Monthly | null; outlook: Outlook | null }) {
  const latest = (SHOW_OFFSHORE && monthly?.months || []).flatMap((m) => (m.missing || !m.regions ? [] : [m])).at(-1);
  if (!latest && !outlook) return null;
  const before = outlook?.previous;
  const sum = (tons: number[]) => tons.reduce((a, b) => a + b, 0);
  const addsUp = !outlook || (sum(outlook.regions.map((r) => r.tons)) === outlook.total.tons
    && (!before || sum(Object.values(before.regions)) === before.total));
  const sameYear = before?.month.slice(0, 4) === outlook?.month.slice(0, 4);
  const about = (
    <div className="sub-block">
      <h3>About This Data</h3>
      {latest && <p className="block-text">
        The offshore signal and USF’s tonnage are separate measures and don’t match in size. The offshore
        index is relative, for comparing months within a region: a quicklook, not tons, percent cover or a
        forecast. Its regions are simple boxes that approximate USF’s. The strip within 10 km of land is left
        out, as on the map; coastal water just beyond it, sun glint and cloud edges can still raise Gulf and
        northern Atlantic values when sargassum is scarce. Zero doesn’t mean no sargassum.
      </p>}
      {outlook && (
        <>
          <p className="block-text">
            Data Source: USF’s {before ? "bulletins" : "bulletin"} from{" "}
            {before && (
              <>
                <a href={before.source_url} target="_blank" rel="noopener noreferrer">{sameYear ? monthOnly(before.month) : formatMonth(before.month)}</a> and{" "}
              </>
            )}
            <a href={outlook.source_url} target="_blank" rel="noopener noreferrer">{formatMonth(outlook.month)}</a>{" "}
            (Optical Oceanography Lab, USF College of Marine Science).
          </p>
          <p className="block-text">From USF: “{outlook.summary}”</p>
          <p className="block-note">
            Not for a specific beach.{!addsUp && " USF’s regional figures don’t add up exactly to its totals."}
          </p>
        </>
      )}
    </div>
  );
  return (
    <section className="block" aria-labelledby="regional-title">
      <h2 className="cap label" id="regional-title">
        Regional statistics <span className="slash">/</span> {formatMonth(latest?.month ?? outlook!.month)}
      </h2>
      {monthly && latest && <Offshore monthly={monthly} latestMonth={latest.month} />}
      {outlook && (
        <div className="tonnage two-col">
          <div>
            <h3 className="block-title">{formatMillions(outlook.total.tons)} Million Metric Tons</h3>
            <p className="block-text">
              USF’s {monthOnly(outlook.month)} total estimate (wet weight) across {COUNT[outlook.regions.length] ?? outlook.regions.length} regions,
              including the eastern Atlantic.{before && ` ${monthOnly(before.month)}’s total was ${formatMillions(before.total)} million tons.`}
            </p>
          </div>
          <table className="tonnage-table">
            <thead>
              <tr>
                <th scope="col">Region</th>
                {before && <th scope="col">{formatMonth(before.month)}</th>}
                <th scope="col">{formatMonth(outlook.month)}</th>
              </tr>
            </thead>
            <tbody>
              {outlook.regions.map((r) => (
                <tr key={r.id}>
                  <th scope="row">{regionFullName(r)}</th>
                  {before && <td>{before.regions[r.id] === undefined ? "–" : `${formatTons(before.regions[r.id])} tons`}</td>}
                  <td>{formatTons(r.tons)} tons</td>
                </tr>
              ))}
            </tbody>
          </table>
          {about}
        </div>
      )}
      {!outlook && about}
    </section>
  );
}
