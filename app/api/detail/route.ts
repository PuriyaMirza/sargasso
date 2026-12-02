// The site's one piece of server code (docs/DECISIONS.md, 2026-11-30): fetch
// every grid cell for a small box from NOAA's ERDDAP and return it encoded
// like the map's data PNGs. Browsers can't ask ERDDAP directly (it sends no
// CORS header), so this route asks on their behalf.
//
// Polite by design (CLAUDE.md): boxes are at most 3 degrees across and snap
// to a 0.25 degree grid, replies are cached by Vercel's CDN for a day (a
// frame's data doesn't change), each request is one ERDDAP call with a
// User-Agent naming the project, and the mirror is tried only if the main
// server fails.

import { erddapQuery, packFrame, parseErddapJson, parseRequest, toDetailFrame } from "@/lib/detail";
// Bundled when the site is built. Each data update rebuilds the site, so this
// always lists the daily frames the map can show; no other date is fetched.
import latest from "@/public/data/latest.json";

export const maxDuration = 30; // seconds; ERDDAP usually answers in 1 to 3

const USER_AGENT = "sargasso-map/0.1 (+https://github.com/PuriyaMirza/sargasso)";
const SERVERS = [
  { base: "https://cwcgom.aoml.noaa.gov/erddap", dataset: "noaa_aoml_atlantic_oceanwatch_AFAI_7D" },
  { base: "https://upwell.pfeg.noaa.gov/erddap", dataset: "noaa_aoml_ae10_d11a_85ab" },
];

async function fetchJson(url: string, viewerLeft: AbortSignal): Promise<unknown> {
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    // Stop when the viewer moved on (the browser aborted) or after 12 s.
    signal: AbortSignal.any([viewerLeft, AbortSignal.timeout(12_000)]),
    cache: "no-store", // our own reply is what gets cached, at the CDN
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export async function GET(request: Request) {
  const parsed = parseRequest(new URL(request.url).searchParams, latest.daily_frames);
  if ("error" in parsed) return Response.json({ error: parsed.error }, { status: 400 });

  const query = encodeURIComponent(erddapQuery(parsed.date, parsed.box)).replace(/%3A/g, ":");
  const failures: string[] = [];
  for (const server of SERVERS) {
    try {
      const json = await fetchJson(`${server.base}/griddap/${server.dataset}.json?${query}`, request.signal);
      const { lat, lon, afai } = parseErddapJson(json);
      const frame = toDetailFrame(parsed.date, lat, lon, afai);
      return Response.json(
        { ...packFrame(frame), server: server.base },
        { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400" } },
      );
    } catch (err) {
      if (request.signal.aborted) return new Response(null, { status: 499, headers: { "Cache-Control": "no-store" } });
      failures.push(`${server.base}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  console.error("Detail request failed:", failures.join("; "));
  return Response.json(
    { error: "NOAA’s data server didn’t answer. Please try again in a minute." },
    { status: 502, headers: { "Cache-Control": "no-store" } },
  );
}
