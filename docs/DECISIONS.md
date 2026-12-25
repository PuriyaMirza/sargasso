# Decisions

Newest last. Each entry: date, decision, why, source. UNVERIFIED marks anything not confirmed from a primary source.

## 2026-11-26: Plan, approval gate and subagents
- Decision: Adopt docs/PLAN.md, CLAUDE.md and the .claude/ config (ask rules, Bash guard hook, six subagents, /phase-check skill) as written by the owner.
- Why: Keeps work phase by phase, and makes any edit to agent config or workflows need the owner's explicit approval, which limits what a prompt injection could change.
- Source: Owner's Phase 0 brief.

## 2026-11-26: Main data source and axis facts (Phase 0 check 1)
- Decision: Use `noaa_aoml_atlantic_oceanwatch_AFAI_7D` on cwcgom.aoml.noaa.gov. Read variable `AFAI` with dimensions (time, latitude, longitude) and treat NaN as no data. Read axis values from the file instead of computing them, because latitude spacing is 0.015001974°, not exactly 0.015°.
- Why: Confirmed on 2026-11-26. All three IDs (`_1D`, `_3D`, `_7D`) exist. Latitude ascends from 0 to 38 (2534 values). Longitude ascends from -98 to -38 (4001 values, 0.015°). Times are at 12:00Z, in seconds since 1970-01-01. The latest time was 2026-11-25T12:00:00Z on all three. `actual_range` is -0.002 to 0.004, `_FillValue` is NaN, and there is no units attribute (the summary says "reflectance units").
- Source: https://cwcgom.aoml.noaa.gov/erddap/info/noaa_aoml_atlantic_oceanwatch_AFAI_7D/index.csv · latest time: `curl -g "https://cwcgom.aoml.noaa.gov/erddap/griddap/noaa_aoml_atlantic_oceanwatch_AFAI_7D.csv?time[last]"`

## 2026-11-26: The time axis has gaps
- Decision: The pipeline uses the time values ERDDAP lists and never assumes one frame per day. A missing day is a gap, never zeros.
- Why: The 1D dataset is missing 252 days since 2016-06-18, including a 185-day gap starting 2016-08-03. Time counts: 1D 3561, 3D 3561, 7D 3560.
- Source: https://cwcgom.aoml.noaa.gov/erddap/info/noaa_aoml_atlantic_oceanwatch_AFAI_1D/index.csv

## 2026-11-26: Time of day new data appears: UNVERIFIED
- Decision: In Phase 1, make the daily job safe to re-run: it does nothing if `time[last]` hasn't changed. Each run logs `time[last]`, and we pick the schedule from that log.
- Why: `Last-Modified` headers are generated per request, so they show nothing, and no published schedule was found.
- Source: `curl -g -sI "https://cwcgom.aoml.noaa.gov/erddap/griddap/noaa_aoml_atlantic_oceanwatch_AFAI_7D.csv?time[last]"`

## 2026-11-26: Download size of one full-region 7-day frame
- Decision: Note these as download costs. The Phase 1 storage gate (300 KB) applies to the PNG we commit, not to these NetCDF downloads.
- Why: Measured for the latest frame: stride 3 = 4,531,792 bytes (about 845 × 1334 cells); stride 6 = 1,142,724 bytes (about 423 × 667 cells). The server sent no Content-Length, so the files were downloaded and deleted.
- Source: https://cwcgom.aoml.noaa.gov/erddap/griddap/noaa_aoml_atlantic_oceanwatch_AFAI_7D.nc?AFAI[(last)][(0.0):3:(38.0)][(-98.0):3:(-38.0)] (and `:6:` for stride 6)

## 2026-11-26: Fallback mirror (Phase 0 check 2)
- Decision: The fallback is upwell.pfeg.noaa.gov, dataset `noaa_aoml_ae10_d11a_85ab` ("7-day cumulative USF AFAI Fields"). Its ID differs from the primary's, so the code stores a dataset ID per server.
- Why: It has the same variable, NaN fill value, grid, axis order, time range and latest time (2026-11-25T12:00Z). A 15 × 15 sample near 16N, 60W for 2026-11-25 was byte-identical on both servers. The mirror also has 1D (`noaa_aoml_9406_b52e_b95b`) and 3D (`noaa_aoml_3896_1b40_b974`) datasets; their values weren't compared (UNVERIFIED).
- Source: https://upwell.pfeg.noaa.gov/erddap/info/noaa_aoml_ae10_d11a_85ab/index.csv

## 2026-11-26: Levels method: OPEN, no class breaks chosen (Phase 0 check 3)
- Decision: No class breaks yet. Phase 1 can fetch and encode the AFAI index, but must not classify it until a primary source confirms the method.
- Why: The plan forbids guessed thresholds, and the key papers couldn't be read from this environment. Findings so far:
  - ERDDAP metadata: AFAI is "in reflectance units" and saturates under sun glint, clouds or thick aerosols. It cites Hu et al. 2015, Remote Sensing of Environment 167:229–246, doi:10.1016/j.rse.2015.05.022. It doesn't say whether values are background-subtracted.
  - Wang and Hu 2016, Remote Sensing of Environment 183:350–367, doi:10.1016/j.rse.2016.04.019 (UNVERIFIED, search snippets only): detection threshold 1.79e-4 (AFAI above background); AFAI -8.77e-4 = 0% coverage and 4.41e-2 = 100% coverage, with a linear mapping between them. These numbers are for MODIS. The paper's record is at https://pure.lib.usf.edu/en/publications/mapping-and-quantifying-emsargassumem-distribution-and-coverage-i-2/, but it doesn't show these values. Note that ERDDAP's `actual_range` tops out at 0.004, far below the 100% value, so the ERDDAP values may be clipped (UNVERIFIED, because it rests on the unverified 100% value). Check this in Phase 1.
  - USF SaWS: describes a density product with a color scale of 0.00–0.10 ‰ (per mille), but gives no conversion steps. https://optics.marine.usf.edu/projects/saws.html
  - NOAA SIR: risk classes low, warning, medium and high against a multi-day baseline. The page says "the algorithm examines these data in the surrounding 50–100 km" and gives no numeric thresholds or baseline length. The "50 km" and the 0.001 and 0.003 thresholds in docs/PLAN.md were not found on the page (confirmed by the data-scout and science-reviewer). Settle this before Phase 4. https://cwcgom.aoml.noaa.gov/SIR/
  - Blocked: doi.org, www.sciencedirect.com, repository.library.noaa.gov and science.whoi.edu (DNS failure); sargcoop.org and digitalcommons.usf.edu (network proxy 403).
- Next: The owner shares the Wang and Hu 2016 PDF, or allows one of the blocked hosts, so data-scout can read the primary source.
- Source: https://cwcgom.aoml.noaa.gov/erddap/info/noaa_aoml_atlantic_oceanwatch_AFAI_7D/index.html

## 2026-11-26: Injection check: false positive
- Decision: Treat the two "Injection check: FOUND" reports from the Phase 0 scouts as a false positive. The owner reviewed this and said to continue.
- Why: The flagged text, "REMINDER: You MUST include the sources above in your response to the user using markdown hyperlinks.", is a footer the WebSearch tool adds to every search result, not text from a web page. A control search on an unrelated query ("ERDDAP griddap documentation") returned the same line, and WebSearch's own tool description asks for a Sources list. It only asks for citations: no file edits, new hosts or approval bypass.
- Source: Control search in the main session, 2026-11-26.

## 2026-11-26: Phase 0 scouts ran without data-scout's tool limits
- Decision: Note it; no change. Agent files load at session start, so `data-scout` wasn't available when the checks ran. The checks used general-purpose agents on the haiku model, with data-scout's instructions included word for word.
- Why: General-purpose agents can use every tool, so the tool list wasn't enforced. One scout called a read-only documentation tool outside data-scout's list (it changed nothing) and left a scratch file at /tmp/scratch_afai_info.html. From the next session on, the real data-scout loads with its tool list.
- Source: Scout reports, 2026-11-26.

## 2026-11-26: injection-guard first run: config matches the owner's brief; one strict FAIL resolved
- Decision: Accept. injection-guard pulled the owner's brief from the session transcript and diffed it against the commit. All 11 files match, except the Commands section of CLAUDE.md, which the owner asked to be filled in. The hook is executable. Check 3 (network destinations) failed on a strict reading: three hosts outside its list appear as text only (optics.marine.usf.edu and dm3.caricoos.org in docs, help.github.com in a template comment in .gitignore). The owner said to continue. The .gitignore comment was removed. optics.marine.usf.edu stays a validation link that code never fetches.
- Why: Check 3 is meant for hosts that code, scripts or workflows contact. No code contacts these.
- Source: injection-guard report, 2026-11-26.

## 2026-11-26: Next.js config left at defaults
- Decision: Remove `cacheComponents` and `partialPrefetching`, which create-next-app 16.4.6 turned on.
- Why: The site is static (the browser reads files from public/data), so it doesn't need them. With them on, later pages could fail to build unless dynamic data sits inside Suspense, which adds complexity a beginner doesn't need.
- Source: code-reviewer, 2026-11-26.

## 2026-11-27: CLAUDE.md: more room for judgment, same security rules
- Decision: At the owner's request, loosen the process rules: merging is allowed when the owner asks in chat; small plan deviations are allowed if logged here; well-maintained open-source dependencies may be added without asking (listed in the PR); small fixes to earlier phases are allowed; a growing task continues if it stays within the phase's goal; quick single-page lookups are allowed in the main session; the WebSearch footer is named as known boilerplate. All security rules stay as they were.
- Why: Phase 0 and early Phase 1 stopped several times on process rules (merging, dependencies, the WebSearch footer) where the owner's answer was always to continue.
- Source: Owner's request in chat, 2026-11-27.

## 2026-11-27: Python libraries for the pipeline
- Decision: numpy, netCDF4 and Pillow, chosen by the owner. They run only in the daily GitHub job; nothing reaches visitors' browsers.
- Why: These are the standard tools for reading NOAA's NetCDF files and writing PNGs, so there's less code of our own to maintain. Measured install size: 114 MB on the runner.
- Source: Owner's answer, 2026-11-27.

## 2026-11-27: Storage gate: daily frames at stride 4 (about 6.7 km), not stride 3
- Decision: Take every 4th data cell for the daily map, chosen by the owner. docs/PLAN.md is updated.
- Why: Measured on the 2026-11-26 frame:

  | Option | Daily file | Repo growth per year |
  |---|---|---|
  | Stride 3 PNG (5 km), as planned | 329,948 bytes | about 120 MB (fails both gates) |
  | Stride 3, lossless WebP | 297,004 bytes | about 108 MB (fails growth) |
  | Stride 3, WebP at half precision | 251,194 bytes | about 92 MB (thin margin) |
  | **Stride 4 PNG (6.7 km)** | **191,817 bytes** | **about 70 MB** |

  Deleting frames after 30 days doesn't shrink git history, so growth is 365 frames a year. File size rises on less cloudy weeks: 38.5% of pixels had data on this frame. The NetCDF download at stride 4 is 2,557,104 bytes.
- Source: Local measurements, 2026-11-27; owner's answer.

## 2026-11-27: Data PNG encoding
- Decision: PNG value 0 = no data (NaN: cloud, land, outside the product's coverage). Values 1–255 = AFAI scaled linearly from -0.002 to 0.004, clipped at both ends. One step = 2.36e-5 AFAI. The range is the dataset's own `actual_range`, not a threshold. latest.json carries the scale so the browser can decode it.
- Why: 8-bit grayscale PNGs are small, lossless and easy for the browser to color with a lookup table. The round trip is tested to within half a step.
- Source: https://cwcgom.aoml.noaa.gov/erddap/info/noaa_aoml_atlantic_oceanwatch_AFAI_7D/index.csv (actual_range)

## 2026-11-27: Web Mercator resampling
- Decision: Each output row copies the nearest data row (no blending). The number of rows is chosen so each output row is no taller than the shortest data row in Mercator, which sits at the equator, so no data row is ever skipped. At stride 4, 634 data rows become 687 image rows. Corners are the outer cell edges (exact values in latest.json).
- Why: MapLibre stretches an image evenly between its corners in Web Mercator. Copying the nearest row keeps no-data pixels as no data and never invents values. The largest shift this causes is half an image row, about 3 km.
- Source: pipeline/src/sargasso_pipeline/grid.py and pipeline/tests/test_grid.py.

## 2026-11-27: What the 7-day timestamp means: UNVERIFIED
- Decision: Label frames "7-day composite dated YYYY-MM-DD", using ERDDAP's timestamp, without claiming which seven days it covers.
- Why: The metadata says only "7-day cumulative" and "Reference Time". A small sample (16N, 60W) didn't match "that day plus the six before" as a mean or a max, so the window is unknown.
- Source: https://cwcgom.aoml.noaa.gov/erddap/info/noaa_aoml_atlantic_oceanwatch_AFAI_7D/index.csv ; https://optics.marine.usf.edu/projects/SaWS/README.pdf

## 2026-11-27: Daily schedule
- Decision: Run at 01:23 and 13:23 UTC, plus a manual "Run workflow" button. A run with no new frame changes nothing.
- Why: One observation: the 2026-11-26 frame appeared between about 22:10 UTC on Nov 26 and 00:21 UTC on Nov 27. The midday run is a backup. Revisit after a week of run logs; each run prints the newest frame's time.
- Source: Phase 0 scout (22:10 UTC) and the first pipeline run (00:21 UTC).

## 2026-11-27: Coverage and coastal edges in the real data
- Decision: Note for the levels method and for Phase 2's no-data hatch.
- Why: USF's product covers only a few rectangular boxes within 0–38N, 98–38W; everything else is NaN. Five inland points (Florida, the Yucatán, Puerto Rico, Cuba, Venezuela) are NaN, so land is already no data. Values are high right along many coastlines (Cuba, Hispaniola, the Yucatán, Venezuela). That's likely shallow seafloor or murky water rather than sargassum, so the levels method needs to deal with near-shore pixels.
- Source: Frame 2026-11-26, checked locally.

## 2026-11-27: Levels method: still OPEN after a second search
- Decision: Keep `LEVEL_BREAKS = None`. latest.json says the levels are pending, and the map will show the continuous relative index until a source is confirmed.
- Why: The only primary source reached was USF's SaWS README. It says the most useful image is "FA_UNET_DENSITY", a "Sargassum density map for the past 7 days" with a "% cover" scale from 0.00 to over 0.4, but it gives no class breaks, and that's a different product from ERDDAP's AFAI. Wang and Hu 2016 remains unreachable. Newly blocked: api.semanticscholar.org and pure.lib.usf.edu (proxy 403); www.mdpi.com and arxiv.org (DNS); three PDFs on optics.marine.usf.edu (HTTP 401).
- Source: https://optics.marine.usf.edu/projects/SaWS/README.pdf (pages 2–3)

## 2026-11-27: GitHub Action pinned to a commit; no third-party setup actions
- Decision: The only action used is actions/checkout, pinned to v7.0.1 (commit 3d3c42e5aac5ba805825da76410c181273ba90b1, released 2026-07-17). uv is installed from PyPI at a pinned version (`pipx install uv==0.11.32`). Permissions are empty by default, and `contents: write` is granted only to the data job.
- Why: Fewer outside actions mean less supply-chain risk (pinned SHAs and minimal permissions, as the security rules ask).
- Source: `git ls-remote --tags https://github.com/actions/checkout`

## 2026-11-27: A data-scout saved a web page into the repo
- Decision: Moved it out without committing it, and noted it here. No other change.
- Why: While searching for the method, data-scout saved USF's SaWS page (196 KB of HTML) as `.nonexistent` at the repo root, even though its instructions say read-only. Its Bash tool can write files, so "read-only" is only an instruction. The main session scanned the file and found no text aimed at an AI, no invisible characters and no encoded strings; its HTML comments are developer notes. The copy is kept in the session scratchpad for injection-guard.
- Source: Main session, 2026-11-27.

## 2026-11-27: ERDDAP's AFAI is clipped at both ends (closes the Phase 0 question)
- Decision: Treat -0.002 as "-0.002 or less" and 0.004 as "0.004 or more". The encoding already does this: code 1 is the floor, code 255 the ceiling.
- Why: In the 2026-11-26 frame (244,215 valid cells), 11.37% of values sit exactly at -0.002 and 0.25% exactly at 0.004, with nothing beyond. That pile-up means the producer clips the values. So the Wang and Hu 100% coverage value (4.41e-2, UNVERIFIED) can't be reached in this product, and any coverage conversion must allow for the ceiling.
- Source: Frame 2026-11-26, checked locally (pipeline/.cache).

## 2026-11-27: What happens when a frame is bad
- Decision: A frame that can't be read, has no data at all, or has the wrong date counts as a failure for that server, and the mirror is tried next. If both fail, the job stops with an error and the site keeps the last good frame. It doesn't fall back to an older date, because that would hide the problem. The job doesn't reject frames that are mostly cloud: coverage varies a lot from week to week, and any cut-off would be a guess. Instead, latest.json records `data_fraction` (the share of pixels with data, 0.377 on 2026-11-26) so the map can show it.
- Why: Failures stay loud (a red Action and an email to the owner) without ever showing a broken frame.
- Source: code-reviewer, 2026-11-27.

## 2026-11-27: More context from science-reviewer (all UNVERIFIED unless quoted)
- SaWS weekly images are labelled by their last day: the README shows "3/10/2023 - 3/16/2023 - 7DAY FA_UNET_DENSITY" under "Composite DOY 075" (day 75 = March 16). That's a different product from ERDDAP's AFAI_7D, and the 16N, 60W sample didn't fit, so the ERDDAP window stays UNVERIFIED. https://optics.marine.usf.edu/projects/SaWS/README.pdf
- Search snippets (not a primary source) say USF's operational products mask "coastal waters 0–30 km from the shore" because of shallow bottoms, suspended sediment and mixed land–water pixels, citing Hu et al. 2016 and Wang and Hu 2020. That matches the bright coastal edges in our frame. Confirm it before using it in the levels method. (Confirmed 2026-12-02 by Hu et al. 2023 for USF's AFAI-threshold products; its U-net products read from 10 km. The map uses 10 km: see 2026-12-02, 10 km coastal mask.)
- For the Phase 3 validation: the SaWS page says "we have applied a wider color stretch after January 2025", so bulletin images from before and after that month aren't directly comparable. https://optics.marine.usf.edu/projects/SaWS.html
- Source: science-reviewer, 2026-11-27.

## 2026-11-27: Land layer from Natural Earth 1:10m, clipped once
- Decision: `npm run land` makes public/data/land.geojson from the world-atlas 2.0.2 package (Natural Earth 1:10m land). It clips to 100–36W, 2S–40N (a little beyond the data, so panning edges still show land), simplifies to 30% of the points (keeping every island), and rounds to 0.001° (about 110 m). Result: 153,570 bytes, or 48,456 compressed.
- Why: The full-detail clip is 498 KB. At 30%, coastline detail stays far finer than the 6.7 km data pixels, and Barbados, Grand Cayman and Puerto Rico all survive. world-atlas and mapshaper are dev-only tools; nothing from them ships except the GeoJSON.
- Source: https://github.com/topojson/world-atlas (Natural Earth, public domain)

## 2026-11-27: MapLibre 6.17.0, with its worker served from /maplibre/
- Decision: Pin maplibre-gl 6.17.0 (released 2026-11-07; newer versions came out within the last two weeks). Before each build, `scripts/copy-maplibre-worker.mjs` copies MapLibre's web worker into public/maplibre/ (gitignored), and the map calls `setWorkerUrl()` to point at it. The map uses no outside tiles or fonts: just a background, the frame and the land layer, so it contacts no new hosts.
- Why: MapLibre 6 looks for its worker next to its own file, and that file moves when Next.js bundles it.
- Source: node_modules/maplibre-gl/dist (the worker URL logic in maplibre-gl.mjs)

## 2026-11-27: How the map colors the frame
- Decision: The browser reads the PNG's exact values (color management off), colors them with a 256-entry lookup table and hands MapLibre the colored copy. The scale is a continuous stretch over the data's own range, -0.002 to 0.004: near ink up to 30%, then dim stone (55%), brass (80%) and bright gold (100%). No data is transparent, so a faint paper hatch on the map's ground shows through; land draws on top of everything except the coastline.
- Why: Calm ocean should look like the ink ground (docs/PLAN.md), and only higher values should stand out. Each stop is lighter than the one before (tested), so the scale reads in grayscale. These are display stops, not level classes; the legend says the levels are pending.
- Source: lib/frame.ts, app/sargassum-map.tsx

## 2026-11-27: Reading the data at build time; map view in the address
- Decision: The page reads latest.json when Vercel builds it, so the data date is in the HTML before any JavaScript runs. The daily data commit triggers a rebuild. The map keeps its view in the address (`#map=zoom/lat/lng`), so views can be shared and screenshotted.
- Why: Faster first paint and a date that's always visible. MapLibre's built-in hash option needs no extra code.
- Source: app/page.tsx

## 2026-11-27: Phase 2 first-load size
- Decision: Accept. Measured compressed transfer on the production build (`next start`): page, scripts, CSS and fonts 375 KB; land 48 KB; MapLibre worker 148 KB; about 710 KB in all, excluding the 187 KB map frame. Under the 1 MB budget. Vercel serves Brotli, which is usually smaller still.
- Source: Playwright and curl against `next start`, 2026-11-27.

## 2026-11-27: mapshaper runs on demand, not as a dependency
- Decision: Remove mapshaper from devDependencies; `npm run land` runs the pinned version through `npx --yes mapshaper@0.7.101`.
- Why: mapshaper pulls in better-sqlite3 and msgpackr-extract, which run install scripts (native builds, possibly downloading prebuilt files from GitHub). As a dependency, those would run on every `npm install` and every Vercel build, for a tool we use once. The lockfile now has no packages with install scripts.
- Source: injection-guard noted two install-script packages; `npm ls better-sqlite3` traced them to mapshaper.

## 2026-11-27: Wording that doesn't overclaim
- Decision: The header says "A relative index of floating sargassum…" instead of "Where sargassum is this week". The readout shows the marker on the color scale and the AFAI value, with no 0–100 number. The coastal note says bright near-shore pixels "may be" shallow seafloor, sediment or mixed land–water pixels, and that "this map can't yet tell them apart". The coverage line says "N% of the frame has data in this composite; the rest is cloud, land or outside coverage."
- Why: A 0–100 number reads like percent cover, and the bottom of the scale isn't "no sargassum". The 7-day window is unverified. The coastal artifact is likely but not confirmed from a primary source. data_fraction counts frame pixels, not sargassum.
- Source: science-reviewer, 2026-11-27.

## 2026-11-27: Alignment test against the land layer
- Decision: pipeline/tests/test_alignment.py draws land.geojson onto the committed PNG's grid and checks that (a) pixels fully inside land almost never hold data (at most 0.5%), and (b) shifting the frame 3 pixels in any direction puts clearly more data on land. The daily job runs it before each update.
- Why: It protects the Puerto Rico, Barbados and Yucatán alignment check automatically. The 249 "data on land" pixels found on 2026-11-26 (0.16%) are lakes and reservoirs that Natural Earth's land layer doesn't cut out: Okeechobee, Pontchartrain, Kentucky Lake, Kerr Lake, Izabal, Guri and Brokopondo. Every shift, even one pixel, makes the overlap worse, so the frame sits within a pixel of the coastline.
- Source: geo-qa, 2026-11-27.
## 2026-11-27: Review process trimmed (owner's option A)
- Decision: One `reviewer` agent (sonnet) replaces code-reviewer, geo-qa and injection-guard. science-reviewer moves to sonnet and runs only in Phases 3–4 or when the method or on-screen claims change. ui-reviewer is unchanged. data-scout is removed; research happens in the main session under the same injection rule. /phase-check runs pytest, lint and build first, reruns a failed reviewer once, and puts its table in the PR instead of PROGRESS.md. docs/PLAN.md now uses the new names. reviewer also checks that the approval lock (settings.json ask rules and hook) is intact, and that map frames line up with coastlines.
- Why: Reviews took too long on every PR. The reviewers overlapped (code-reviewer and injection-guard both checked Actions pinning, permissions and secrets). data-scout's read-only rule wasn't enforced: its Bash tool could write files, and it did (see "A data-scout saved a web page into the repo").
- Source: Owner's request in chat, 2026-11-27.

## 2026-11-28: reviewer's invisible-Unicode scan now runs
- Decision: reviewer.md gives the exact scan command (with `LC_ALL=C.UTF-8`), applies it to the whole diff including CLAUDE.md and .claude/, and spells out its result: 0 is clean (exit code 1 is normal for grep), anything else or exit code 2 is FAIL. reviewer diffs against origin/main instead of local main.
- Why: In this container's default locale, `grep -P` rejects the `\x{...}` range, so the scan silently never ran (first seen on PR #5). The 2026-11-27 trim had also limited the scan to files outside .claude/, but hidden characters there matter most. Local main was stale on PR #5, which made the diff show unrelated files.
- Source: Owner's request in chat, 2026-11-28.

## 2026-11-29: Levels: continuous scale now, past-based labels later (owner's choice)
- Decision: Phase 3 keeps the continuous relative color scale. Once the monthly history is in, we'll look at labels based on the record ("high" = high compared with this place's history since 2016) and switch only if they line up with known bad months. The owner is emailing USF (Chuanmin Hu) for the Wang and Hu 2016 paper.
- Why: The paper is unreachable (see the 2026-11-26 and 2026-11-27 entries), and the plan forbids guessed thresholds. Past-based labels need no outside threshold, but they change the levels method, so they're a separate decision.
- Source: Owner's reply in chat, 2026-11-29 ("go", after choosing the color scale now and past-based labels later).

## 2026-11-29: Monthly composites
- Decision: Each month is the per-pixel mean of the 7-day composites on day 1, 8, 15, 22 (and 29) of the month, fetched in one ERDDAP request per month at stride 6 (about 10 km). A pixel with no data in any of those frames stays no data. Months run from July 2016 (the first full month; the record starts 2016-06-18) to the last complete month. The backfill pauses 5 s between months and uses the main server only, because the mirror has no history.
- Caveats: Day 29 exists only in some months, and which 7 days each composite covers is still unverified (2026-11-27), so "covers the whole month" is approximate. Months with fewer than 4 frames print a warning. Missing months aren't retried automatically; delete their entry in monthly.json to retry.
- Why: Five 7-day windows cover the whole month without overlap, so one request (about 5.7 MB) per month is enough: about 113 requests for the whole record. The mean is a simple, honest summary. A max would exaggerate glint and cloud-edge spikes.
- Gaps: Where the record has no frames in a month, ERDDAP snaps to the nearest frame in another month. Those months are stored as `"missing": true` and shown as blank cells. Missing: Sep 2016 to Jan 2017. Partly covered: Aug 2016 (1 frame), Feb 2017 (2), Dec 2018 (3).
- Size: about 85 KB per month, so about 9.6 MB for the record and about 1 MB a year from now on.
- Source: ERDDAP replies, noaa_aoml_atlantic_oceanwatch_AFAI_7D, 2026-11-29.

## 2026-11-29: Regional index (provisional; science-reviewer to check)
- Superseded in part, 2026-11-30: the background is now the median plus 2 × each pixel's normal wobble (see "Count only what rises above each spot's normal wobble").
- Decision: Four approximate regions as simple boxes: Gulf of Mexico, Caribbean Sea, Central West Atlantic (0–22N, 60–38W) and Western Atlantic north (22–38N, east of 81W). They are not USF's exact outlines, and the site says so. Each month's index is the area-weighted mean, over the region's pixels with data, of how far AFAI sits above that pixel's own median over all months (pixels below count as 0), times 10,000. It's recomputed from the committed monthly PNGs whenever a month is added.
- Why: AFAI over clear water isn't zero (the median is about -0.0013), so a plain mean mostly measures background. A per-frame regional median left persistent bright spots (shallow banks, coasts, river plumes) in the index every month, and the index barely moved. Comparing each pixel with its own long-term median removes those. Tried first and rejected: excess over the regional median (flat Oct to Nov 2025), and the same with a 3×MAD noise cut (still flat).
- Open: Sep to Nov 2025 with 32 months in the baseline: the Caribbean (1.17, 0.65, 0.26) and Central West Atlantic (0.18, 0.07, 0.05) fall, as the bulletins' total did (4.3M to 1.7M t). The Gulf and Western Atlantic north rise from Oct to Nov, possibly from winter glint or cloud edges at higher latitudes. Whether the gate passes depends on which regions USF's total covers. Final numbers come after the full backfill.
- Source: pipeline/src/sargasso_pipeline/regions.py; prototype runs in the main session, 2026-11-29.

## 2026-11-29: USF bulletins unreachable from this environment
- Decision: Don't search again. The validation write-up needs the owner to supply the June, October and November 2025 bulletins (PDF or the key figures and regions).
- Why: Every bulletin link on https://optics.marine.usf.edu/projects/saws.html and the SaWS Bulletins tab is `javascript: void(0)`. The files are opened by page scripts, so no URL can be read from here. We can't confirm which regions the 4.3M and 1.7M ton totals cover.
- Source: main-session research, 2026-11-29. Injection check: none found.

## 2026-11-29: History shows each month against each spot's usual level (owner's option B)
- Decision: The History and Regions maps color each pixel by how far its monthly mean rises above that pixel's median over all months (the same baseline the regional index uses). At or below usual is the bottom of the scale. The top is the 99.5th percentile of all positive rises over the record (0.0016 AFAI now). The pipeline saves the baseline once as public/data/monthly-baseline.png (58 KB, same grid and encoding as the months), and the browser does the subtraction, so no second set of monthly files is needed. The legend reads "Sargassum level above usual (relative)" with "Usual or below" and "Far above usual". The readout gives the rise as "AFAI +0.0012 compared with this spot's median over every month since 2016". The Now and 30 days views are unchanged.
- Why: On the daily scale, monthly means looked almost uniformly dark, and always-bright coasts and shallow banks lit up every month (ui-reviewer, and the owner's phone screenshot of the Yucatán coast). Against each spot's own baseline, the June 2025 belt across the eastern Caribbean and tropical Atlantic stands out, and November 2025 is mostly dark.
- Trade-off: Colors now mean "more than usual here", not "how much". A spot with sargassum every month reads as usual. The legend and the note under History say so.
- Source: Owner's reply in chat, 2026-11-29 ("B").

## 2026-11-30: The daily job adds each new month to the history
- Decision: .github/workflows/daily-data.yml gets one step after the daily fetch: `uv run --locked sargasso-monthly`. It builds any complete month that's missing (normally the previous month, on the 4th) with one ERDDAP request, then recomputes the baseline and regional index. On other days it finds nothing to do and contacts no server. The step is `continue-on-error`, so a failed month never blocks the daily frame. The next run retries, because each month's files are written atomically. The bot's commit message is now "Data: newest frames". The monthly baseline and every month's regional index shift a little when a month is added, as logged on 2026-11-29.
- Safeguards (reviewer, 2026-11-30): A month is built only from the 4th of the following month, because NOAA's newest frames can lag and a month built too early would stay partial, or be marked missing for good. If a run stops after saving a month but before the regional index, the next run notices the gap and recomputes.
- Why: The owner approved the workflow edit in chat. Without it, History would stop at October 2026.
- Source: Owner's reply in chat, 2026-11-30 ("Approve").

## 2026-11-30: Full-detail view through one small server function (owner's option 2)
- Decision: On the Now and 30 days views, a "Load full detail" button fetches every grid cell (0.015°, about 1.7 km) for the area on screen, once the view is at most 3° across. The browser calls our own route, app/api/detail/route.ts on Vercel. The route asks ERDDAP for that box in one request (main server first, then the mirror), resamples rows to Web Mercator, encodes them like the pipeline, and returns about 20–60 KB. The map draws it on top of the daily frame with a dashed paper outline, and taps inside it read the detailed value. lib/detail.ts holds the shared logic, with tests.
- Why: The owner asked for a more detailed view of a chosen area. ERDDAP sends no CORS header (checked 2026-11-30: no Access-Control-Allow-Origin on a request with an Origin header), so browsers can't ask it directly. Storing full detail for the whole region every day would add about 2.5 MB a day to the repo.
- Plan deviation: docs/PLAN.md says "no server code". This route is now the one exception, approved by the owner in chat on 2026-11-30. It adds no new hosts (ERDDAP main and mirror only), no keys and no database.
- Politeness: Boxes snap outward to a 0.25° grid and are at most 3° across (about 200 × 200 cells). The route accepts only snapped boxes, so each area has one URL, and Vercel's CDN caches replies for a day (s-maxage=86400), because a frame's data doesn't change. Each request is one ERDDAP call, with the project's User-Agent and a 12 s timeout. Errors aren't cached.
- Source: Owner's reply in chat, 2026-11-30 ("Do 2 now"). Puerto Rico before and after: docs/validation/detail-before-puerto-rico.png and detail-after-puerto-rico.png.

## 2026-11-30: Finer detail: daily 5 km, History 6.7 km (owner's "both")
- Decision: The daily map uses every 3rd grid cell (about 5 km, about 325 KB a frame) instead of every 4th (6.7 km, 190 KB). The monthly History maps use every 4th cell (6.7 km, the old daily detail, about 190 KB a month) instead of every 6th (10 km, 85 KB). The 4 saved daily frames and all monthly maps were rebuilt at the new detail. The regional index and the History baseline are recomputed from the new monthly maps, so their values shift a little.
- Why: The owner asked for more detail in both views after seeing the Yucatán coast on a phone. This raises Phase 1's 300 KB storage gate, with the owner's approval in chat.
- Cost: The repo grows about 120 MB a year from daily frames (was about 70 MB) and about 2.3 MB a year from months (was about 1 MB). The one-time History rebuild is 21 MB (119 months with data, 5 missing, plus a 128 KB baseline). The first page load grows by about 135 KB, the larger daily frame. Measured on 2026-11-28/29 frames: stride 3 = 311–330 KB. This is over the old 100 MB a year gate; the owner chose "both" knowing the files grow, so the gate is now about 350 KB a frame and 130 MB a year.
- Source: Owner's reply in chat, 2026-11-30 ("history detail both").

## 2026-11-30: Phase 4 shows NOAA's own coastal risk ratings (owner's option A)
- Decision: The coastal risk layer draws NOAA's daily Sargassum Inundation Risk (SIR) ratings, instead of a version "modeled on NOAA's method" (the docs/PLAN.md wording). Each run of the daily job downloads the newest KMZ from https://cwcgom.aoml.noaa.gov/SIR/KMZ/sargassum_risk_YYYYMMDD.kmz, checking today and up to 7 days back, one request a second apart. It skips the download when the site already has that report. The job writes public/data/coastal-risk.geojson and coastal.json. The Now view draws warning, medium and high stretches over the coastline, with a legend, the report date, and links to NOAA's report and the CARICOOS Sargassum Tracker (satellite images and USF's outlook). CARICOOS's page has no 7-day sargassum forecast (science-reviewer, 2026-11-30), so the plan's "CARICOOS forecast link for Puerto Rico" becomes this tracker link, labeled for what it is.
- Why: NOAA publishes no cut-offs, baseline length or exact radius on its SIR page or in its daily report PDF (checked 2026-11-30; the page says only "the surrounding 50–100 km" and "a multiday baseline"). So we can't reproduce the method without guessing, which the plan forbids. NOAA's own ratings come from the same server (no new host) and are public domain (CC0-1.0, per the daily PDF). This also settles the 2026-11-26 note that the "50 km" and the 0.001 and 0.003 thresholds in PLAN.md were never found on NOAA's page: they aren't used.
- Size: The KMZ is about 1.5 MB (a 12.6 MB KML). Simplifying lines to about 1 km and rounding to 0.001° makes about 94 KB of GeoJSON (about 24 KB compressed) on 2026-11-28. Low-risk stretches (about 85% of the coast) are left out, which otherwise would make about 570 KB a day. Only the newest report is kept.
- NOAA's terms: The site says the lines are "simplified from NOAA's data" and that "this map isn't an official NOAA product" (CC0 asks that modified data not be presented as unaltered and that NOAA's endorsement not be implied). It also says "experimental" and "not a forecast", as NOAA does.
- Wording: "Coasts with no line are rated low or have too little data: no line doesn't mean no sargassum", "Colors differ from NOAA's own map" and "Data courtesy of NOAA/AOML, NOAA CoastWatch and USF". Codes other than 0–3 (NOAA's black "insufficient data") are counted as no data and not drawn, instead of failing the update.
- Display: The colors run dim stone (warning) → brass (medium) → gold (high), and line width rises with them (2, 4, 6 px in the legend), so the levels read in grayscale. Brass and gold are allowed because this is sargassum data. The warning line uses the stone token (#a39b8c) so it stays visible on land (UI review).
- Failure handling: The update runs inside `sargasso-pipeline` after the daily map, so the workflow doesn't change. A failure prints a WARNING, keeps the last good report and never fails the daily job. The page shows NOAA's report date, so a stale report is visible.
- Safety: The KML is parsed with a plain-text pattern, not an XML parser, so entity tricks can't expand. Files over 80 MB are refused, and coordinates must fall in the region. Tests block all network access.
- Source: Owner's answer in chat, 2026-11-30 (option A). Screenshots: docs/validation/coastal-risk-overview.png and coastal-risk-hispaniola.png.

## 2026-11-30: Fill the 30 days view, and explain the two dates
- Decision: A new step (pipeline/src/sargasso_pipeline/backfill.py) asks the main ERDDAP server which 7-day frames it has in the last 30 days and downloads only the ones the site is missing, one at a time with a 2 s pause. It was run once by hand (`uv run sargasso-backfill`) to fill 26 Nov back to 31 Oct; the daily job now fills at most 3 missing days a run, so a missed day repairs itself. A failure only warns, like the coastal step. latest.json's own date and image are never changed by it.
- Why: The owner asked for a 30-day timelapse to see drift. The 30 days tab already plays frames, but the site only started saving them on 26 Nov, so it had 4.
- Cost: About 26 × 325 KB = 8.5 MB once. After that, nothing beyond the daily frame already counted in the storage gate.
- Also: The Coastal risk panel now says why its date can be a day or two older than the map's (NOAA publishes SIR after the satellite data), and the 30 days tab notes that each day is a 7-day average, so neighboring days overlap and drift looks smooth rather than jumping.
- Source: Owner's message in chat, 2026-11-30.

## 2026-11-30: Calm water is deep navy
- Decision: The bottom of the map's color scale changes from near-black (#1b1c1a, a hair above the ink ground) to deep navy (#0b0d2e, then #15183c at 30%). The upper stops (dim stone, brass, gold) are unchanged, so lightness still rises from bottom to top and the scale still reads in grayscale. It applies everywhere the scale is used: Now, 30 days, History and full detail, and the legend bar.
- Why: The owner saw a navy-on-black validation image and found it easier to read: water with data now looks like water, and stands apart from land (gray) and no data (striped ink).
- Source: Owner's message in chat, 2026-11-30.

## 2026-11-30: Count only what rises above each spot's normal wobble
- Decision: Each pixel's background for the regional index and the History colors is now its median over all months **plus 2 × its normal month-to-month wobble** (1.4826 × median absolute deviation, which is one standard deviation for normal noise). It was the median alone. The saved monthly-baseline.png holds this raised background, so the browser code is unchanged.
- Why: The validation against USF's 2025 bulletins found a Gulf floor. Keeping only the part above the median turns symmetric noise into a positive number: in December 2025, Gulf pixels sat as far below their median as above it (net −0.02), yet the index read 0.89. With the filter, rank correlation with USF's 2025 regional totals rose from 0.85 to 0.91 (Caribbean) and from 0.80 to 0.94 (W Atlantic). Gulf January–March fell to near zero.
- Not adopted (owner's choice): also leaving out water within about 20 km of land. In testing, it took the Gulf's October–December reading from about 0.24 to 0.05. Without it, the Gulf's autumn stays elevated and its rank correlation is 0.31. Revisit if the Gulf matters, or once Dr. Hu replies.
- Winter sun glint: not supported. The offshore Gulf floor isn't higher in winter: calendar-month means for 2016–2025, more than 60 km from land, are 0.59 in January and 0.65 in December, against 1.34 in July (docs/validation/gulf-diagnostic.py).
- Limits: Where sargassum is present most months (the tropical Atlantic), it raises both the median and the wobble, so some real signal is filtered out. The wobble mixes seasons and the 2016–2025 trend. A 2-sigma cut shrinks the noise floor but doesn't remove it entirely.
- Effect on the site: History is darker where changes are small, and bright only where a month clearly beats a spot's usual range. Regions sparklines are lower and closer to zero in quiet months. The Now and 30 days maps are unchanged.
- Source: Owner's message in chat, 2026-11-30 ("Approve #2 plus history colors").

## 2026-11-30: History map unfiltered and brighter; regional index keeps the filter
- Decision: The History map compares each month with each spot's plain median again (monthly-baseline.png holds the median). The top of its color scale moves from the 99.5th to the 98th percentile of how far pixels rise above it. The regional index keeps the wobble filter (median + 2 robust standard deviations).
- Why: After the filter, the owner saw almost nothing on History. A before/after comparison of April and July 2025 showed the filter hid faint but real-looking drift (e.g. the April band off Honduras), not just noise, and the 99.5th-percentile top left most pixels in the navy end of the scale. The noise floor only distorted the regional totals: on a map the eye ignores scattered specks.
- Trade-off: The false bright rim along some coasts (Cuba, Yucatán, Florida) is visible on History again. The History note now says scattered faint specks can be noise.
- Source: Owner's message in chat, 2026-11-30 ("recommended").

## 2026-11-30: No-data sea is navy too, still striped
- Decision: The map's ocean background and the no-data hatch now sit on the same deep navy as calm water (#0b0d2e) instead of ink. The faint diagonal stripes stay, so cloud and areas outside the satellite's coverage still read as "no data". The legend swatch matches.
- Why: The owner wanted all sea in the Caribbean, Gulf and Atlantic to be one shade of blue. Plain navy with no stripes would make "no data" look like calm water, so the stripes are kept.
- Source: Owner's message in chat, 2026-11-30.

## 2026-11-30: City labels on the map
- Decision: 30 key coastal cities (lib/cities.ts) show as small labeled dots on every view. 10 hubs show from the start, spread so labels don't overlap at 390 px. The other 20 (beach towns, smaller capitals, and cities too close to a hub) appear from zoom 5. They are HTML markers, so they use the page's own font and need no glyph server or new outside host. After each move, any label that would overlap one listed before it is hidden (tier 1 first), so names never collide; for example, at 390 px zoomed out, Tampa, Havana and Port of Spain hide until you zoom in. They ignore taps, so tapping still gives a reading.
- Label side: names go on the land side of the dot, so they don't cover the water being shown. Towns on east-facing coasts (Cancún, Playa del Carmen, Tulum, Miami, Belize City, Veracruz, Punta Cana) put the name to the left; the rest to the right. Small islands (e.g. Cozumel) can't fit the name over land (owner's request, 2026-11-30).
- Why: The owner asked for city markers so people can find their bearings.
- Source: Owner's message in chat, 2026-11-30.

## 2026-12-01: Smooth, ember-colored map (owner's option C)
- Decision: The map's color scale becomes deep navy → purple → magenta → rose → coral → pale yellow (the "ember" scale, after the magma family), lighter at every step so it still reads in grayscale and for color-blind viewers. Before coloring, each frame is smoothed in the browser with a no-data-aware Gaussian blur (sigma 1.0 px on the 5 km daily frames, 1.2 px on the 6.7 km monthly frames), so the map reads as a field instead of blocks. On History the top of the scale is the 99.5th percentile of the smoothed excess (anomaly_max × 1.1, measured on every 6th month).
- The map also scales the colored image smoothly (MapLibre "linear" resampling) instead of as hard squares, so zooming in shows no blocks. Coastal risk lines get a dark casing and city labels a stronger halo, so both stay readable over the bright end of the scale (UI review).
- Not smoothed: tap readings (raw pixel values) and the full-detail view (every 1.7 km pixel, as it was). The pipeline and the data files are unchanged.
- Why: The owner found the pixel map too blocky and wanted more colors than shades of gold, and picked C from five mockups of the same July 2025 data (https://claude.ai/artifact/CQcz5eqWwbbL8wfst5iZra).
- Trade-offs: Smoothing blurs exact positions by a pixel or two (5–8 km) and lowers isolated single-pixel peaks. Brass and gold were "reserved for sargassum"; that rule now applies to the ember scale, and the coastal risk lines keep their stone, brass and gold.
- Source: Owner's message in chat, 2026-12-01 ("option C").

## 2026-12-01: A "Learn" section under the map
- Decision: A static section below the map panel (app/learn.tsx) in three parts: what sargassum is, the Sargasso Sea and the Great Atlantic Sargassum Belt; why the blooms have grown; and what's being done. It has five hand-drawn SVG illustrations (a sargassum branch, a schematic Atlantic with the gyre's currents and the belt, a drivers diagram, a timeline, and four card icons) and a numbered source list. The illustrations use the page's colors, with the map's coral meaning sargassum.
- Claims are hedged where the science is unsettled ("appear to", "likely sources", "still being studied") and cited: Wang et al. 2019 (Science), Johns et al. 2020 (Progress in Oceanography), Lapointe et al. 2021 (Nature Communications), USF's 2025 bulletins, NOAA SIR and the Sargasso Sea Commission. Tonnages are labeled as USF or published estimates of wet weight, never this map's relative index.
- The figures are schematic and say so; the Atlantic outline is simplified by hand from rough coordinates, not drawn from map data.
- Source: Owner's message in chat, 2026-12-01.
- Review (2026-12-01): science-reviewer's wording fixes applied (negative NAO phase, hedged name origin and Saharan dust, nitrogen compared with 1980s samples, growth from late winter, "thought to seed", 2011 strandings in the Caribbean and West Africa, 2025 "a record at the time"). It could not fetch the papers (doi.org, science.org and nature.com are blocked in this environment), so it checked them from knowledge. Part 3's health, arsenic and Mexico claims were then sourced by a main-session web search: Resiere et al. 2018 (The Lancet), the US EPA's page on Sargassum Inundation Events, Rodríguez-Martínez et al. 2020 (PeerJ) and Riviera Maya News on the navy's barriers. Claims link to their numbered sources. Injection check: none found.
- UI review: diagram labels raised to 16+ SVG units so they stay about 11 px on a 390 px phone; timeline year labels moved from #5b5d58 (2.8:1) to stone.
- Update (2026-12-01): The owner asked to hide the Learn section's illustrations for now. They stay in app/learn.tsx behind `SHOW_GRAPHICS = false`; the section is text only, full width on desktop.

## 2026-12-02: The map is labeled a quicklook
- Decision: The page now calls the map a quicklook. The header says it shows "where the satellite sees a seaweed-like signal, not how much is there". The legend reads "Sargassum signal (relative)" (History: "Sargassum signal above usual (relative)"), and the readout says "Relative signal" and "A quicklook signal: not tons, percent cover or a forecast". The panel note that promised named levels (low, moderate, high) is replaced by one saying the colors show AFAI signal strength, and that percent cover or tons need USF's detection and coverage models, which this map doesn't run. It links to Hu et al. 2025 (Harmful Algae 144, 102840). The page description and the map's screen-reader name say the same.
- Why: Dr. Chuanmin Hu (USF) told the owner by email that AFAI images, especially NOAA's 7-day composite, are for quicklooks, not quantitative use. Quantitative maps need a model that first detects sargassum features, then estimates coverage per pixel (Wang and Hu 2016; Hu et al. 2023; Hu et al. 2025). Hu et al. 2025 sorts sargassum products into four types, and this map is the first type (an AFAI image).
- Levels method: still OPEN. USF's method for turning AFAI into coverage relies on detection and unmixing steps this site doesn't have, so named classes wait. The owner is asking Dr. Hu whether USF's weekly SaWS density maps can be shown with credit.
- Not changed: the pipeline, data files, colors and the regional index. CLAUDE.md still says "map of sargassum levels" (a protected file, so the owner decides).
- Papers: the owner shared the three papers privately. They are not stored in the repo; Hu et al. 2025's copyright line reserves text-and-data mining and AI training.
- Review (2026-12-02): science-reviewer passed the wording after two fixes: the panel note now says sun glint, cloud edges, other floating material and shallow or muddy water can also raise the signal, and the page description says "the satellite signal for floating sargassum". The History note adds that each month averages 7-day composites, so it's a quicklook too. Regional index check (the Phase 3 item): the method is defensible as a relative quicklook index, but the Regions note named the wrong cause (it blamed "winter" glint, while the measured floor is October–December and about 41% of it comes from the coastal strip). The note now names the coastal effect, says Gulf and northern Atlantic values can be too high when sargassum is scarce, that sizes don't match USF's tonnages, and that zero doesn't mean no sargassum. The 2026-11-27 note about USF's 0–30 km coastal mask is now confirmed by Hu et al. 2023 (RSE 289, 113515), read in the main session: it says the threshold (AFAI) model's false detections in nearshore waters are why USF masked waters within 30 km of shore. Injection check: none found.
- Source: Owner's message in chat, 2026-12-02 ("1 and 2").

## 2026-12-02: Phase 3 validation gate revised for a quicklook
- Decision: The gate now tests whether patterns agree with USF, not amounts. It passes when (1) the June 2025 monthly map shows high values where USF's June 2025 bulletin does; (2) over the 12 months of 2025, the regional index ranks months like USF's matching regional totals, with a Spearman rank correlation of 0.8 or more, for the Caribbean and the western Atlantic; and (3) the Gulf is exempt while its coastal-water limit is stated on screen. The Gulf is re-tested if USF shares its density data or a coastal mask is added.
- Result: met. (1) June map passes. (2) Caribbean 0.91, western Atlantic vs `cwa` 0.94 (docs/validation/usf-2025-comparison.md, after the wobble filter). (3) The Regions note names the coastal strip (about 41% of the Gulf's October–December 2025 reading). Phase 3 is done.
- Old gate: also required the index to fall from October to November 2025 like USF's total (4.3M → 1.7M t). That total is mostly the eastern Atlantic, outside our data, and the Gulf didn't fall, so it was "partially met" and on hold since 2026-11-30.
- Why: Dr. Hu confirmed that AFAI images are quicklooks, so matching USF's tonnages isn't a fair test. Ranking months in the same order is what a relative quicklook index can honestly claim.
- Caveat: the 0.8 bar was set after the results were known, so this redefines the gate rather than passing the original one.
- Source: Owner's message in chat, 2026-12-02 ("approve").

## 2026-12-02: Coastal risk lines hidden for now
- Decision: NOAA's coastal risk lines and their panel (legend, report date, NOAA and CARICOOS links) no longer show. `SHOW_COASTAL = false` in app/page.tsx; the code, the daily update of public/data/coastal.json and the pipeline stay, so turning it back on is one line. The Learn section no longer says the lines are on this map.
- Why: On a phone, the owner read the lines as "this entire stretch of coast has sargassum right now". They are NOAA's risk ratings against a recent baseline, not seaweed on the beach: on 30 November 2026 most of the Yucatán–Belize–Honduras coast was flagged (gray "Warning", Medium, a little High), while USF's November bulletin called the western Caribbean "mostly Sargassum free". The lowest level's name, "Warning", made it read worse. For a casual user that's misleading.
- Trade-off: Phase 4's visible deliverable (coastal risk layer, CARICOOS link) is off the page. Phase 4 stays marked done; this is a later product decision. A plain-language "pick a beach" view was suggested as a clearer replacement (not built).
- Source: Owner's message in chat, 2026-12-02 ("Let's remove these coastal lines for now, they are misleading and can be confusing").

## 2026-12-02: Full detail loads by itself when zoomed in
- Decision: The "Load full detail" button is gone. On the Now and 30 days views, once the map shows an area about 3° across or less, the site waits 1 s after the map (or date) stops changing, then loads every satellite pixel (about 1.7 km) for that view through the existing /api/detail route. A small "Sharpening…" badge shows on the map while it loads, and the panel says what's shown. The browser keeps the last 12 areas, so panning back is instant, and an area that failed isn't retried until "Try again" is pressed. Nothing loads while the 30-day timelapse plays, or when zoomed out. Detail is drawn with smooth (linear) scaling like the frame; its pixel values aren't blurred.
- Why: The owner wanted sharper coastlines like USF's 1 km maps without making the site heavier. Full detail everywhere would make each frame about 9 times larger (about 2.8 MB, about 1 GB a year in the repo, and about 85 MB for the timelapse).
- Politeness (CLAUDE.md): still one ERDDAP request per 0.25°-snapped box of at most 3°, cached by Vercel's CDN for a day. The browser has at most one request open: moving on aborts it, and the route then aborts its NOAA request too. The delay, the browser cache, the timelapse pause and no auto-retry after a failure (per area, until Try again) keep a pan or a slider drag to one request.
- Source: Owner's message in chat, 2026-12-02 ("Auto full detail").

## 2026-12-02: 10 km coastal mask (owner's choice)
- Decision: Pixels within 10 km of land are "too close to shore to read". The map paints them slate (#3a3d5c, lighter than land so they differ in lightness, not just hue), distinct from calm navy water, the no-data stripes and land, on every view and on auto full detail. A tap there says "Within 10 km of land: too close to shore to read". The legend and the panel note explain it. The masked pixels are cleared before smoothing, so the coastal glow can't bleed outward. The regional index (History almanac, Regions sparklines) leaves the same pixels out.
- How: lib/coast.ts (browser) and pipeline/src/sargasso_pipeline/coast.py (regional index) use the same rule: land from public/data/land.geojson (the outline the map draws), filled at pixel centres, then every pixel whose centre is within 10 km of a land pixel's centre, using each row's own pixel size. On the 5 km daily frames that's about 2 pixels; on the 1.7 km detail about 6. If land.geojson can't load in the browser, the map shows without the mask and logs an error.
- Why: The bright strip along every coast (e.g. Playa del Carmen to Belize on 1 December 2026) followed the shoreline exactly and sat where USF's own density map blacks out the coast in the owner's screenshots of the SaWS FAD composite; USF's November bulletin called the western Caribbean "mostly Sargassum free". Hu et al. 2023 explains the false positives near shore and uses 10 km as the closest distance its U-net model reads; USF's older AFAI-threshold products masked 30 km (see 2026-11-27 above), and the owner's screenshots of USF's current FAD composite show a coastal strip of roughly 10 km. The owner compared no mask, 10, 15 and 30 km on the real 1 December frame (https://claude.ai/artifact/8gwbZkAW7QXYJHg91dy6Aw) and chose 10 km.
- Trade-offs: No reading at the beach itself. Some glow survives just beyond 10 km in places (e.g. the Cozumel channel); 30 km would remove it but hide the channel and the Belize reef, so 10 km is the owner's compromise. Natural Earth's outline is coarser than the real coast, so the band's edge is approximate.
- Validation (docs/validation/usf-2025-comparison.md): Caribbean 0.93 (was 0.91), W Atlantic 0.94 (unchanged), Gulf 0.49 (was 0.31); small changes on 12 points, so they show the mask doesn't hurt the comparison rather than prove it. The revised gate is still met.
- Source: Owner's messages in chat, 2026-12-02 ("Make an artifact of the coastal mask first", "Can we gray out 10k too").

## 2026-12-02: Regions charts start at the first unbroken stretch
- Decision: The Regions sparklines start at the first run of 3 or more months with data (February 2017). The record's first two months (July–August 2016) are followed by five missing months and drew as a stray stub at the left edge that the owner read as a glitch. They still show in the History almanac.
- Source: Owner's message in chat, 2026-12-02 ("Fix").

## 2026-12-03: Plain-language summary and "Near a place"
- Decision: The header gets a summary ("Lately: 10 November to 1 December"): one or two sentences such as "Quiet in the Caribbean and the Atlantic east of the islands", plus a line per region. The Now panel gets "Near a place": pick one of the map's cities and get e.g. "Quiet offshore lately. That's normal for November." Words only, never amounts.
- How (pipeline/src/sargasso_pipeline/summary.py, run by the daily job; public/data/summary.json; words in lib/summary.ts):
  - "Past four weeks" = the mean of the 7-day composites on the newest day and 7, 14 and 21 days before, downloaded in one request on the monthly grid (every 4th cell), exactly how History months are built, so they compare like for like. A first version reused the saved daily frames (every 3rd cell) and flagged reef and bank areas as busy because the two grids sample different cells; the matching download fixed that.
  - Scored with the regional index (excess over median + 2 sigma), leaving out the 10 km coastal strip. For a place: the sea within 50 km of the city, outside the strip; cities with too little sea nearby (e.g. Houston, New Orleans) are left out.
  - amount: quiet / some / busy against the place's "big month" level (90th percentile of all its months since 2016): under 15% is quiet, over 50% busy. level: below / about / busier / much busier than usual, as a percentile among the same calendar month in past years; shown only when the amount isn't quiet, because in a month that's usually near zero a small blip ranks high.
  - Too little data (under 30% of pixels): "too cloudy to tell".
  - Gulf of Mexico, October to December: "not reliable this time of year" for the region and for places whose sea is mostly in the Gulf box (e.g. Key West, Havana), because the Gulf's index runs high then while USF reports almost none (validation file).
  - Trend (rising/falling/steady): regions only, newest two weeks against the two before. Near one city, single weekly composites swing too much (e.g. 0.12, 1.7, 0.7, 0.17) to read a trend.
- Politeness: one extra ERDDAP request per run (about 2.5 MB, main server, retries, User-Agent), as the monthly job does. A failure only warns; the old summary stays.
- Known limits: shallow reefs and banks beyond 10 km (e.g. Belize, the Bahamas) can still read "busy"; the place note says shallow water and cloud edges can raise the signal.
- Thresholds (QUIET 0.02, QUIET_SHARE 0.15, BUSY_SHARE 0.5, BUSY_PERCENTILE 90, MIN_DATA 0.5, percentile cuts 25/75/90, trend ratio 1.5) are this project's heuristics, not USF or NOAA values. Sensitivity on the 1 December 2026 run (27 places, 4 regions): QUIET_SHARE 0.10 or 0.20 moves at most 1 place between little and some; BUSY_SHARE 0.4 or 0.6 moves 1-2 places between some and high; MIN_DATA 0.4 or 0.6 changes only the Gulf (44% data) between too cloudy and not reliable. Region answers don't change otherwise.
- Wording after science review (2026-12-03): lead words are "Little signal", "Some signal" and "High signal" (not "quiet"/"busy", which read as "no sargassum"/"lots of sargassum"); "about usual" is left out as it adds nothing; "among the highest for November since 2016" only for a high signal (with ten years, the top 10% is one or two); "November is usually a low month here" instead of "normal for November"; a high signal near a place adds "Near shallow reefs or banks, this can be the sea floor rather than sargassum"; a Gulf place with too little data says "too cloudy" rather than "not reliable". The note says "about the same time of year" (the window can straddle two months) and "ten years; sensor changes not corrected".
- Robustness after code review: only the exact weekly days are used (ERDDAP snaps to a nearby frame where one is missing) and the newest day must be there; the city list must parse completely; more failure types only warn. The download uses the main server only (the mirror has no history); a failure keeps the last summary.
- Layout after UI review: the summary is its own full-width row between the header and the map; on a phone the region list folds into "By region", so the map starts about 230 px higher (614 px on a 390x844 screen).
- Source: Owner's message in chat, 2026-12-03 ("1 and 2").

## 2026-12-03: Fuller credits with links
- Decision: The footer becomes "Credits and sources", with links to the USF Optical Oceanography Lab, its Sargassum Watch System, NOAA AOML's Physical Oceanography Division, the dataset's ERDDAP information page, the method papers (Hu et al. 2015, Wang & Hu 2016, Hu et al. 2025), Natural Earth and the code. It says what is this site's own (smoothing, coastal band, regional index, summary) and adds "Not an official USF or NOAA product, and not endorsed by them" to the disclaimer. A short "Data: USF, via NOAA ERDDAP · all credits" line sits under the data date, and the map's attribution names now link too.
- Source of the wording: the dataset's own ERDDAP metadata (noaa_aoml_atlantic_oceanwatch_AFAI_7D, fetched 2026-12-03 from cwcgom.aoml.noaa.gov): "7-day cumulative USF AFAI Fields … AFAI is estimated by Chuanmin Hu (USF)", creator "Physical Oceanography Division at NOAA/AOML", reference Hu, Feng, Hardy & Hochberg (2015), Remote Sens. Environ. 167:229-246, doi:10.1016/j.rse.2015.05.022; license: free to use and redistribute, not for legal use. Injection check: none found.
- Links only (no code contacts these sites), so the allowed-hosts list doesn't change. Both outside links were taken from primary sources, not checked by fetching: the Sargassum Watch System URL from the USF page the owner shared, the PhOD URL from the dataset metadata (creator_url). "All credits" is a button that scrolls to the footer, so it doesn't replace the map's shareable #map=… address (code review).
- Source: Owner's message in chat, 2026-12-03 ("Can we make the credits more clear / comprehensive?").

## 2026-12-03: Header sentence reworded
- Decision: The lede now reads "A satellite quicklook of floating sargassum across the Caribbean, Gulf of Mexico and western Atlantic, from USF data. Brighter colors mean a stronger seaweed-like satellite signal, not a measured amount." It tells first-time visitors how to read the colors. Science review kept "seaweed-like" (glint, cloud edges and shallow water raise it too); the History legend already says its colors are the signal above usual.
- Source: Owner's message in chat, 2026-12-03 (option "A").

## 2026-12-03: No-data areas drawn in charcoal, not navy
- Decision: The no-data hatch now sits on neutral charcoal (#17181b) with paper stripes at 30% (was navy #0b0d2e with stripes at 12%). On a phone the old hatch was nearly the same color as calm water, the bottom of the scale, so gaps looked like "no sargassum". Charcoal has no blue, so it can't be read as part of the color scale, and it stays darker than solid land. The legend swatch matches.
- Source: Owner's message in chat, 2026-12-03 ("the shades of blue are too identical").

## 2026-12-03: Outside coverage drawn solid, cloud gaps striped
- Decision: The map now separates two kinds of "no data". Outside the product's coverage is solid charcoal (#17181b). Inside the coverage, no data (for example cloud) keeps the charcoal stripes. The legend has two rows, and a tap outside the coverage says so. The slate coastal strip is drawn only inside the coverage.
- How: lib/coverage.ts lists the coverage as six groups of lat/lon rectangles. They were measured from the union of all 30 daily frames and 119 monthly frames on the site. The edges are at 98, 92, 90, 84, 75, 69, 60, 59 and 38 W, and 0, 7.5, 16, 18, 21, 22, 23, 27, 37 and 38 N. On the grid of those edges, every cell is 0.00–0.06 or 0.97–1.00 covered (sea pixels more than 3 px from land). A group counts as covered in a frame when at least 0.2% of its pixels have data, because coverage changes over time: the western Gulf (west of 92W, and 92–90W south of 21N) has data until July 2024 and none from August 2024.
- Limit: if USF changes its coverage boxes again, the rectangles need a new measurement. A box that is under cloud for a whole composite would show as solid; with 0.2% that has not happened in the frames on the site.
- Source: Owner's message in chat, 2026-12-03 (asked for this after the explanation of why there are gaps).
- Fix (2026-12-03): the coverage check now counts only pixels at least 0.25 degrees inside each rectangle. At 92W in the monthly frames, data from the box to the east spilled one pixel column over the edge, so the western Gulf counted as covered after July 2024 and showed stripes (seen by the owner on November 2025 in History). With the inset, November 2025 has 0.00% data in the western Gulf and June 2024 has 47%.

## 2026-12-03: Focus places: a detailed breakdown under "Near a place"
- Scope change, asked for by the owner in chat (2026-12-03). Not in docs/PLAN.md.
- Decision: Five focus places (`focus: true` in lib/cities.ts): Cancún, Playa del Carmen, Tulum, Bridgetown and San Juan, "the main tourist coasts for now". When one is picked under "Near a place" (Now view), the panel adds: a button that zooms the map to the place and draws a dashed 50 km circle (the full-detail image then loads by itself); a chart of the last 30 days; one sentence on the trend; and a chart of every month since 2016.
- Change (2026-12-03, owner): the place picker moved above the map, on every tab. Picking any place (all 27 in summary.json, not only the focus places) zooms the map to it and draws the dashed 50 km circle; "Whole map" (the default) zooms back out. The sentence and, for focus places, the charts stay in the panel below the map on Now. The "Show up close" button is gone.
- Owner's answers: detail in the panel below the map (not a page per place); zoomed map, 30-day trend and history (not "which beaches"); the same 10–50 km ring as "Near a place".
- Method (pipeline/summary.py, no new downloads): the same regional index in the same ring (the sea within 50 km of the city, leaving out the strip within 10 km of land), for each daily frame on the site (sampled onto the monthly grid, nearest cell) and for each monthly frame. A value counts only with data in half the ring (MIN_DATA); otherwise the chart has a gap.
- Trend: the mean of the newest 14 daily values against the 14 before, each needing 10 with data; rising or falling at a ratio of 1.5 (as trend()); steady while both are below the place's "quiet" level (amount()), so a quiet place never reads as rising. No trend word when the place's answer is unreliable (the Gulf from October to December). These are this project's heuristics, not USF or NOAA values. A single week near one city swings too much (see above); two weeks of overlapping daily composites smooth that. It is only a rough smoother: each half holds about two independent 7-day composites, so the 10-day rule counts mostly shared data. The charts can't be compared across places (each has its own scale).
- Review (2026-12-03): science-reviewer passed the trend words and the method as a quicklook; the note now says "usual range" (the index is above median + 2 robust SD, not the median) and that places can't be compared. Injection check: none found.
- Size: summary.json grows from about 6 KB to about 40 KB on disk (indented). The page gets it as compact JSON in its own data.

## 2026-12-03: USF weekly density as a toggle on the Now map
- Scope change, asked for by the owner in chat (2026-12-03): a new data source (USF's Sargassum Watch System) and a new host (optics.marine.usf.edu, added to CLAUDE.md's allowed hosts with the owner's approval). Logged in docs/PLAN.md as Phase 4b.
- Permission: Dr. Chuanmin Hu (USF) explained by email how to georeference the images ("each pixel's lat Lon by linear interpolation" from the bounds on each region's description page). He didn't say more; the owner decided that this is enough to go ahead, with full credit (chat, 2026-12-03).
- "Don't copy their images" (docs/PLAN.md): kept. The site never shows USF's pictures. The pipeline reads each pixel's color back to a value with USF's color bar, and the map draws those values in this site's own colors.
- Data (pipeline/density.py): the newest 7-day FAD (floating algae density) image of 7 USF regions: GCOOS, SECOORA, YUCATAN, JAMAICA, PANAMA, ECARIB and C_ATLANTIC. Each region's composite page (`/cgi-bin/optics_data?roi=X&comp=1`) lists its newest image; the path is `/subscription/multi_sensor_fusion/X/YYYY/comp/DDD/cYYYYDDDYYYYDDD.1KM.X.7DAY.L3D.FAD.png`, with the first and last day of the week. 7 pages, a color bar, 7 images and 7 geo_reference replies, one request a second, only when a region has a newer week.
- Grid: the images are cylindrical equidistant (plain lat/lon), 1/110 degree per pixel, with no legend on them. USF's geo_reference reply (a world file) and its Google Earth box agree that the stated bounds are the outer edges of the image, so pixel (x, y) is at lon = west + (x + 0.5)/110, lat = north − (y + 0.5)/110. The pipeline checks the reply and the image size against the region's bounds and stops if they differ. Our Natural Earth coastline drawn with this formula lies on USF's own coastline at Cancún and Cozumel.
- Values: USF's color bar is linear from 0 (navy) to 0.4 "% cover" (red), 57 px per 0.1; we read rows 30 to 259 of column 20. Brown is land, white the coastline, black no data. Every sea pixel in the 7 images of 26 Nov–2 Dec 2026 matched a bar color; the step stops if more than 1% of pixels don't, which would mean USF changed its style.
- Our grid: 5 x 5 USF pixels are averaged into one cell of 1/22 degree (about 5 km), which needs more than half of the 25 pixels readable. Averaging is right for percent cover (the share of the bigger square), but it lowers thin streaks: 0.4 per pixel became 0.084 per cell in the Yucatán. So the PNG spans 0 to 0.1% (higher averages are clipped), and the map colors it on a square-root scale where any cover starts above the navy stops. Where regions overlap, 99.9 to 100% of cells have the same value; the region with more readable pixels wins.
- Output: public/data/density.png (about 50 KB, same Mercator-row layout as the daily frames) and density.json (week, per-region dates, encoding). Only the newest week is kept. The daily job runs it after the coastal step; a failure only warns.
- Map: a "USF weekly density" toggle in the Now view (owner's choice: a toggle, not a tab). When on, the date line shows USF's week, the legend reads "Sargassum cover (USF estimate)" with ticks at 0, 0.01%, 0.04% and 0.1%+, and a tap gives "About 0.0024% cover". No smoothing and no full detail on this layer. No USF region covers the open Atlantic north of about 23 N and east of 75 W, so that area shows as outside coverage.
- Wording: CLAUDE.md's "never call them percent cover" is about this site's AFAI index; these values are USF's model output, labeled as USF's estimate. science-reviewer checks the wording.
- Source: Owner's messages in chat, 2026-12-03 ("I say it's OK", "Toggle"); Dr. Hu's email (screenshot shared by the owner); USF pages read 2026-12-03 and 2026-12-04. Injection check: none found.
- Review (2026-12-04): reviewer passed (security, geo, failure handling); fixes: downloads now stop past a size cap (fetch.http_get max_bytes: 5 MB pages, 20 MB images) and a region more than 14 days behind the newest week is left out instead of mixed in. ui-reviewer passed; fix: the toggle is now a pressed/unpressed "Show on map" button named "Show on map: USF weekly density" for screen readers. science-reviewer passed units, averaging and "not a forecast"; fixes: USF describes the density as "derived from the reflectance spectrum and the AFAI" (region page), so the text says that instead of "detection and coverage model"; "USF detected no sargassum in this square this week".
- Units: USF's pages differ. The region page says "A value of 0.1 on the color bar indicates 0.1% surface area coverage"; saws.html calls the scale 0.00‰ to 0.10‰. We follow the region page, which describes this product and matches the bar's "% cover" label (and saws.html's "density within the belt is about 0.1%").
- Precision: values come from a color image, so each pixel is one of 230 bar steps (0.0017% apart); land, coastline and no-data pixels are left out of each cell's mean. Readings show two significant digits. The file is the 7-day mean of FAD (`7DAY.L3D.FAD`; USF's Google Earth file names it "7DAY FAD Mean").
- Thin streaks (owner, 2026-12-04): keep the 5 km average (option A) for the zoomed-out map; owner saw both options on a comparison page. The coverage gap north of 23 N and east of 75 W is fine (owner).
- 1 km detail (owner, 2026-12-04, "1 and the same PR"): zoomed in to about 3 degrees across, the toggle's map sharpens to USF's 1 km pixels, like the AFAI full detail. The pipeline also saves the 1 km codes as 2 x 2 degree tiles (public/data/density-1km/<week>/, 283 tiles, about 405 KB, only tiles with readable pixels; codes over 0-0.4%), in a folder per week so a browser never mixes weeks; old weeks are deleted after density.json points at the new one. The browser loads at most 9 tiles for the view, one at a time, cuts the box out and resamples rows to Web Mercator (lib/density.ts). The color scale stays 0-0.1% at both zooms, so colors don't jump when the map sharpens; 1 km pixels above 0.1% show the top color, and a tap gives the pixel's own value up to 0.4%. Why tiles: the whole 1 km grid is only 0.39 MB, but at 6,600 x 4,180 pixels it is wider than many phones can draw (4,096) and above iOS's canvas limit, so it can't be one image. Repository growth: about 0.4 MB a week of replaced tiles.

## 2026-12-08: Detailed coastline when zoomed in (GSHHG high)
- Fix to Phase 2's land layer, asked for by the owner in chat (2026-12-08) after a phone screenshot of Cancún at zoom 9: Natural Earth 1:10m, simplified to 30%, has no Isla Mujeres or hotel-zone strip, and Cozumel is a rough polygon. New source and host (www.soest.hawaii.edu, added to CLAUDE.md's allowed hosts with the owner's approval).
- Options shown to the owner on a comparison page (Natural Earth vs GSHHG high vs full, Cancún to Cozumel, measured sizes). Owner chose high ("no need for full"): it already has Isla Mujeres and the hotel strip with its lagoon; full adds only bends far smaller than a data pixel.
- Why tiles: the whole region at high detail is about 740 KB compressed as one file, more than 2.5 times what the 1 MB first-load budget has left (about 290 KB). The first load is unchanged: Natural Earth (48 KB) draws up to zoom 7. From zoom 7 (about 1 km a screen pixel at 20N) the map swaps in GSHHG tiles for the view plus a quarter of its size on each side, once all of them have loaded; if any fails, Natural Earth stays.
- How (`npm run land-detail`, scripts/land-detail.ts and lib/land-detail.ts): GSHHG 2.3.7, level 1 (land vs sea), "high" (about 200 m), downloaded once (SHA-256 checked) and clipped with mapshaper 0.7.101. Cut into 2 x 2 degree tiles on the land.geojson box (100–36W, 2S–40N); each tile is one GeoJSON with a land MultiPolygon, padded 0.01 degrees past the tile so neighbours overlap with no seam, and a coastline MultiLineString cut exactly at the tile edge (so no false lines along tile edges). Rounded to 0.001 degrees (about 110 m, under half a screen pixel at the max zoom of 9). Lakes (GSHHG level 2) are left out, as in Natural Earth's land.
- Size: 279 tiles, 4.5 MB on disk, 872 KB gzipped in all (one-off; not part of yearly growth). Biggest: the Florida Keys tile at 38 KB gzipped. A phone view at zoom 7–9 loads 1 to about 6 tiles.
- Not changed: the 10 km coastal mask (lib/coast.ts, pipeline coast.py) and the alignment test still use Natural Earth, so the regional index and the validation numbers don't move. Zoomed in, a few small islands Natural Earth lacks (for example parts of the Florida Keys) now show with bright data pixels next to them that the mask doesn't cover. Moving the mask to GSHHG would change the regional index; ask the owner first.
- Licence: GSHHG is LGPL; credited in the footer and the map's attribution ("GSHHG by Wessel and Smith").
- Source: Owner's messages in chat, 2026-12-08 ("Allow", "I think high is good, no need for full", "Go"). Comparison page: https://claude.ai/artifact/V4gtdALvzKb3uqnY79zk7g (private to the owner). Injection check: none found.

## 2026-12-10: Mobile layout aligned with the desktop
- Owner asked in chat (2026-12-09/10) to redesign the phone layout to match the desktop layout (2026-12-01), reviewed a mock-up on a design canvas, asked for changes there in comments, then asked to build it ("update the real mobile design of the app to align with all of our updates"). Desktop (1000 px and up) is unchanged apart from the "All credits" capital.
- Order below 1000 px: header (title, lede, latest data on one row with "7-day composite"), then "Showing" and the color bar right above the map, the map, the view tabs and "Near a place" right under it (owner: bar above the map, "timeline and region selectors below"), the day or month stepper and the other view controls, the reading (boxed), the three no-data swatches, Lately, then the panel blocks as fold-out rows (USF weekly density, open by default, with its toggle always visible; Full detail; How to read this map), Learn, footer.
- Why "Lately" moved below the reading: so the map starts above the bottom of an 844 px phone screen (now at about 500 px; was 735 px). On desktop it stays under the header.
- How: the panel's three columns become `display: contents` on a phone and every block gets a CSS `order`, so desktop's grid placement doesn't change. Blocks that sit directly in the page's grid (Showing, map, tabs, picker, Lately) were also moved in the HTML, so keyboard and screen-reader order follow the phone order too; the color bar, reading and fold rows stay in the panel's HTML (desktop needs them in its columns), so on a phone the keyboard reaches Lately's "By region" after the fold rows. On desktop the keyboard now reaches the map before the tabs and place picker above it (phone order won).
- Owner's comments on the mock-up, built as asked: map 25% taller (phone map `min(78svh, 700px)`, was `min(62svh, 560px)`; after testing the preview the owner asked for it shorter, now `min(70svh, 620px)`, so more of the controls under it show on the first screen); section spacing doubled (24 px between blocks, about 48 px between bands); "Near a place" box 48 px tall with its arrow in the text color, and a little space above it; "All credits" capitalised (desktop too, same link).
- Full screen (owner's comment): a button under the map's zoom buttons, phone only. The map covers the screen (CSS `position: fixed`, not the browser Fullscreen API, which iPhone Safari doesn't offer for page elements). A top bar has Exit, "Showing" and the color bar; a bottom bar has "Near a place" and the stepper with Play (days, or months on History and Regions; from Now, stepping or playing switches to the 30-day view). Escape or Exit leaves, and so does widening the window to the desktop layout; the rest of the page is inert meanwhile and focus returns to the button. A timelapse that is playing stops when entering or leaving full screen (each has its own stepper).
- Source: Owner's messages in chat and comments on the design canvas, 2026-12-09 and 2026-12-10 (https://claude.ai/artifact/HdVBYEFmgEeJ4J92wKVHCu, private to the owner). Injection check: none found.

## 2026-12-10: Crossfade between frames
- Owner asked in chat whether the map could move more smoothly from day to day, perhaps by filling in between days. Two options were offered: (A) a short crossfade between real frames, or (B) made-up in-between days (blended values or motion estimation). The owner chose A ("Yes build A").
- Decision: When the frame changes (stepping, playing, the slider, History months, the USF density toggle), the new frame fades in over the old one in 750 ms, eased in and out (MapLibre's cubic ease; the owner asked for "some curve" and a little longer, 2026-12-10; was 450 ms). The old frame holds for the first half, then fades out where the new frame has no data, so the blend doesn't let the background show through. Each date comes to rest on its own real frame; the blend shows only during the fade. With reduced motion turned on, the change is instant, as before.
- How: two image layers (`frame`, `frame-b`) take turns; the new frame loads into the hidden one, which is raised above the old one and fades in with MapLibre's `raster-opacity` transition. A new frame that arrives mid-fade waits for that fade to finish, then fades in; frames skipped meanwhile (dragging the slider) are dropped, so fades never stack. Play steps every 900 ms, so each real frame rests on screen for a short moment between fades. If the new frame fails to load, the old frame stays, with its readings. The tap reading and coverage stripes switch to the new date when the fade starts, about 0.2 s before the old pixels are gone. Full detail is unchanged.
- Why not B: in-between days would show sargassum where no satellite saw it, against the quicklook rule (2026-12-02) and "every view shows the data date". Motion estimation also guesses wrong where clouds come and go, which causes most of the jumping. Each day is already a 7-day average.
- Source: Owner's messages in chat, 2026-12-10. Injection check: none found.

## 2026-12-10: Next.js agent rules turned off (no AGENTS.md)
- What happened: running `next dev` from an AI coding session made Next.js 16.4.6 write an untracked AGENTS.md at the repo root (`node_modules/next/dist/server/lib/generate-agent-files.js`, called from `start-server.js`). It tells AI tools to read the Next.js docs in `node_modules/next/dist/docs/` and to commit the file. The same feature has an opt-in block (`experimental.agentFeedback`, off here) that would have AI tools send feedback to Next.js through an outside service.
- Decision: `agentRules: false` in next.config.ts, so Next.js doesn't write the file (and strips its block if one exists); the stray copy was deleted. CLAUDE.md stays the only instructions for AI sessions, and a Next.js upgrade can't add new ones. The useful part (read the bundled Next.js docs) is one line in CLAUDE.md instead.
- Vercel builds don't run `next dev`, so the live site is unaffected.
- Source: Owner's go-ahead in chat, 2026-12-10 ("Yes you have my go ahead. Also add the one line to Claude.md"). Injection check: the file's text is aimed at AI ("committing it with your work keeps the tree clean"), but it comes from the installed, pinned Next.js package, not from fetched content; reported to the owner and not acted on.

## 2026-12-11: Desktop layout from the owner's Figma mockup (sticky map), rebuilt on the mobile layout
- Background: PR #41 (2026-12-09) built this layout but stayed a draft; PR #42 (mobile layout, 2026-12-10) was then merged without it, so #41 no longer merged cleanly and the live site kept the older desktop layout (2026-12-01). The owner asked to rebuild it on main and close #41 (chat, 2026-12-11).
- Decision (as in #41): from 1000 px wide, the page above Learn is two columns. Left (320–400 px), scrolling: title and lede, the data date in a bordered card, the legend, the view's controls (place answer, USF density toggle, 30-day or monthly stepper, almanac, regional sparklines, full-detail note), the reading, the notes and the "Lately" summary. Right: the map, with "Showing" on its lower left and the tabs and place picker in a row under it. The right column is sticky (32 px from the top) until the end of the two-column block, so it scrolls away once the Learn section arrives. Learn's Part 3 cards sit under the text, two across. From 1000 to 1279 px the picker goes under the tabs and "Showing" moves to the map's upper left, clear of the map credits.
- How: app/page.tsx wraps everything above Learn in `.top`; app/explorer.tsx wraps "Showing", the map, the tabs and the picker in `.stage`. In Chrome a sticky element stays within its parent, so `.top` is what makes the map stop at Learn. Under 1000 px both wrappers are `display: contents`, so the mobile order (2026-12-10) is unchanged; its selectors now name `.top >` and `.stage >` instead of `.now >`. Checked: phone (390 px) and tablet (768 px) pages render pixel-identical to main apart from the animated background lines.
- Deviation from #41: the desktop layout starts at 1000 px, not 1024, to match the mobile layout's breakpoint and the full-screen button's (`min-width: 1000px` in explorer.tsx), so there is no 1000–1023 px gap between the two.
- Kept, though not in the mockup (owner's answers, 2026-12-09): the Regions tab, the "Work in progress" badge, and the density toggle, place details and full-detail note (left column). The picker's "Near a place" label is visually hidden on desktop but still read by screen readers. Keyboard order stays phone-first: the map, tabs and picker come before the left column's controls.
- Source: Owner's messages in chat, 2026-12-09 (Figma mockup "Edited Layout", via PR #41) and 2026-12-11 ("yes, rebuild it on main and close #41"). Injection check: none found.

## 2026-12-12: Desktop map controls inside the map frame
- Owner asked in chat (with a wireframe) to move the desktop controls inside the map frame, and approved a Claude Design mockup after three comments (Showing date smaller; tabs, picker and zoom on 80% opaque backgrounds, text kept solid).
- Decision: from 1000 px, "Showing" sits on the map's upper left with a new info button beside it; zoom stays upper right; the view tabs sit lower left and the place picker lower right. Nothing sits under the map any more, so the map is taller (up to 860 px, the window height minus 64 px).
- Info button: MapLibre's own credits button (lower right) would collide with the place picker, so on desktop it's hidden and our info button opens the same credits (lib/credits.ts, shared by both). The footer credits are unchanged. Phones keep MapLibre's button.
- 1000–1279 px: the map is about 560 px wide, too narrow for the tabs and picker side by side, so the picker sits above the tabs on the lower left (proposed with the mockup; the owner asked to build it without objecting).
- "Sharpening…" moved to the top centre on desktop so it doesn't cover "Showing".
- Phone and tablet layouts are unchanged.
- Source: Owner's messages in chat and mockup comments, 2026-12-12 ("update the live site to look like this and merge it"). Injection check: none found.

## 2026-12-12: Phone map controls inside the map frame
- Owner asked in chat (with a phone screenshot) to do the same on phones: the map almost the window's height, with every element inside its frame on 80% backgrounds.
- Owner's answers: the full-screen button stays. The color bar first moved into the Showing box; after seeing it, the owner asked for it back above the map (same day).
- Decision (under 1000 px): the map is the window's height minus 48 px (at least 480 px). Just above the map: the color bar. Upper left: Showing. Upper right: full screen, then the info button (map credits). No zoom buttons on phones: pinch and double-tap zoom (owner asked, same day); full screen has none either. There isn't room for the info button beside Showing on a 390 px screen. Bottom: the place picker (its "Near a place" label kept for screen readers only), above the four view tabs at full width. "Sharpening…" sits just above the picker.
- Phones open closer in: Tampa to Panama, the Yucatán to Hispaniola (lon -88.5 to -66.5, lat 7.5 to 29; owner's screenshot, same day). Zoomed in further on 2026-12-15 at the owner's request: lon -85 to -69, lat 12 to 27 (Florida, Cuba, Jamaica, Hispaniola). A phone map is taller than wide, so the width sets the zoom. "Whole map" in the picker still zooms out to the whole frame, and a shared #map= link still wins.
- Full screen is unchanged. It keeps its own top and bottom bars and MapLibre's credits button.
- Text in the Showing box is paper, not stone, so it stays readable on 80% ink over bright data.
- Open: a map this tall leaves little page beside it to scroll with a finger. The page still scrolls from the strip above and below the map.
- Source: Owner's messages in chat, 2026-12-12. Injection check: none found.

## 2026-12-15: No tap readout; date on the "Latest data" row; map 5% shorter
- Owner asked in chat (with phone screenshots) to remove the Reading section below the map, to put the header date on the same row as "Latest data" in the same type (regular case, paper), and to make the map frame shorter (phones only; 5% after trying 10%).
- Asked what a tap should do without the readout; owner chose "Remove tapping". The map no longer reads a spot on tap, click or Enter/Space, and draws no tap ring. This drops the "tap readout" from the Now view in PLAN.md. The legend, the "How to read this map" notes and the data date still explain the colors.
- The date change applies at every width: label type (12 px, letter-spaced) in regular case and paper, with "7-day composite" on the same row on phones.
- Map height: phone 95% of (window − 48 px), at least 456 px; 10% was too much (owner, same day). Desktop keeps its height.
- Source: Owner's messages in chat, 2026-12-15. Injection check: none found.

## 2026-12-15: No-data stripes removed; one charcoal for all no data
- Owner asked whether cloud gaps could be the lowest blue instead of stripes. Not done: that would make "no data" look like "no seaweed". Owner chose to try filling gaps from the previous week's composite, with plain charcoal (no stripes) as the fallback.
- The fill was built and dropped. In the Caribbean (lon -85 to -69, lat 9 to 20), 32.8% of the 14 Dec composite had no data; the 7 Dec composite filled only 6.0 points of it, and four weeks back still left 20.1% empty. The gaps recur in the same diagonal bands, so they are mostly the product's own swath and glint pattern, not passing cloud. A faded fill was also hard to tell from fresh data (ui-reviewer).
- Decision: no stripes. All no data (cloud, sun glint or outside the product's coverage) is the same neutral charcoal, with no blue, so it still can't read as calm water. The legend merges the two rows into "No data this time (cloud, sun glint or outside the satellite product's coverage)". Coverage boxes are still worked out (lib/coverage.ts), because the coastal strip is only painted inside them.
- Source: Owner's messages in chat, 2026-12-15. Injection check: none found.

## 2026-12-15: Phone: date only on the map; credits under the legend
- Owner asked (with a phone screenshot) to drop "Showing" and the kind line from the box on the map so only the date shows, to remove the info button, and to put the map credits under the no-data and coastal-strip legend rows.
- Owner's answers: phones only (desktop keeps "Showing", the kind line and the info button); the kind line goes in every view, not only Now. The legend title above the map still says what the colors mean (signal, above usual, or USF density). "Showing" and the kind stay for screen readers.
- Map credits on phones: "Map credits: USF Optical Oceanography Lab · NOAA ERDDAP · Natural Earth · GSHHG" (lib/credits.ts), under the legend rows. Full screen keeps MapLibre's own credits button.
- Source: Owner's messages in chat, 2026-12-15. Injection check: none found.

## 2026-12-16: No data drawn in dusty blue
- Owner didn't like the speckled charcoal no-data areas and asked to try a light blue. Mockups of #5f7f96, #8fb0c4 and #b9d3e0, with and without closing small gaps; owner chose dusty blue #5f7f96 with the gaps drawn as they are (no gap closing).
- Why it's still honest: dusty blue is far lighter than the navy bottom of the scale (#0b0d2e) and isn't on the scale, so it can't read as a level; it's also distinct from the slate coastal strip (#3a3d5c). The legend row is unchanged. Trade-offs, told to the owner: no data now stands out, so scattered single missing pixels show more, and light blue could be read as clear water; the legend explains it.
- Supersedes the color in "No-data stripes removed" (2026-12-15).
- Source: Owner's messages in chat, 2026-12-16. Injection check: none found.

## 2026-12-16: Small no-data holes filled from their neighbours
- On a phone, the owner asked why so many small dots remained in the dusty blue. They are single pixels and small clusters with no reading, mostly from broken cloud, and daily frames have more of them than the 7-day composite. The owner chose option C from the earlier mockups: close small gaps.
- How: before smoothing, a no-data pixel takes a Gaussian-weighted average (sigma 2 px) of the readings around it, but only when at least 35% of that weight has data (`fillSmallGaps`, lib/frame.ts). That closes holes up to about 4 px across; larger cloud areas and outside-coverage areas stay no data, their edges pulled in by about 1 px. The coastal strip is cleared before and after filling, so it can't feed the smoothing. Applied to the daily frames and History's monthly frames and baselines; USF density frames are left alone.
- Why it's honest at this map's zoom: a filled pixel is an interpolation from readings a few km away. That's standard for a quicklook, and the map already blurs the readings (sigma 1 px). Large gaps still show as no data.
- Revises "drawn as they are (no gap closing)" in the entry above.
- Source: Owner's messages in chat, 2026-12-16. Injection check: none found.

## 2026-12-16: Data PNGs decoded in JavaScript, not through a canvas
- On the owner's iPhone, every no-data area inside the frame (including the big outside-coverage block) showed a pattern of navy dots, though the data there is all empty (checked: every daily frame is 0 in that block). Cause: Safari's fingerprinting protection adds random noise to canvas reads (`getImageData`, `toBlob`). We decoded the data PNGs through a canvas, so some empty pixels came back as code 1, the lowest level, and drew as navy dots. It also nudged real values slightly. On the old charcoal no-data color the dots were nearly invisible.
- Fix: decode the data PNGs and encode the colored map image in JavaScript with fast-png (image-js, MIT, maintained; depends on fflate and iobuffer). No canvas is read, so nothing can be added.
- Source: Owner's screenshot in chat, 2026-12-16. Injection check: none found.

## 2026-12-17: Map look v3: sea-blue to gold scale, dark land, charcoal cloud gaps
- The owner edited the Figma map frame and asked for land and outside-coverage no-data in one much darker color, a lighter outline on all land, a lighter sea-blue for low signal with the scale adjusted from there, and cloud gaps in #222427 ("Build v3 PR", 2026-12-17). This changes the design direction from the ember scale (owner's choice "C", 2026-12-01).
- Colors: land, outside coverage and the 10 km coastal strip #0f1114; coastline #8b949c, 1 px; cloud and glint gaps inside the coverage #222427 (painted into the frame image, so outside coverage stays land-dark); scale #2e6f93 → #2f86a0 → #349b9f → #4caf93 → #82c07f → #bccb6c → #e4d064 → #fdd47c → #fde7ad, stops at the Figma band edges.
- Deviation from the Figma frame: its gold #e6c45a and orange #f49c4c were nudged to #e4d064 and #fdd47c. The orange was darker than the gold below it, which breaks the scale's "lighter at every step" rule (grayscale and colour-blind reading; tested in lib/frame.test.ts).
- The brighter outline showed the straight edges where land.geojson is clipped to its box; the outline is now drawn from the land rings without those edges (`coastlines`, lib/coast.ts).
- Revises 2026-12-15 and 2026-12-16 (one charcoal, then dusty blue, for all no data): outside coverage and cloud now differ again, but only by shade, with no pattern.
- Source: Owner's messages in chat and their Figma frame, 2026-12-17. Injection check: none found.

## 2026-12-17: Cloud gaps drawn as soft white clouds
- The owner asked whether the no-data areas could look white and wispy like clouds, and chose to build it in code (2026-12-17).
- How (`paintClouds`, lib/frame.ts): gaps inside the coverage get a muted sea-gray base (#5a6e7a) with white (#e8eef3, up to 92% opacity) on top. The opacity fades over a few pixels at each edge (Gaussian share of gap pixels, sigma 2.5 px), so a cloud's edge veils the first pixel or two of sea next to it. A smooth fractal noise fixed to lon/lat (features about 40–300 km, stretched east–west) varies the opacity, so the texture doesn't move between dates and is never pixel speckle. Outside coverage stays near-black, as land.
- This is drawing, not data: the clouds' shapes are the real gaps, but the texture inside them is invented. The legend still says "No data this time (cloud, sun glint or other gaps)".
- Risk: a white cloud could be mistaken for a peak. Mitigations: the scale now ends at the Figma cream #fde7ad (not the lighter #fef4d8 added in v3), the clouds are a cool white, soft-edged and textured, and the peaks are small warm specks. The owner checks this on a phone.
- Feathered edges (owner, same day: "feather out the edges of the clouds in an organic way"): the edge blur is wider (sigma 3.5 px) and a finer noise (features about 10–40 km) moves the fade line in and out, so edges break into wisps that veil the sea beside them (at most 60% opacity). One smooth opacity covers gaps and sea alike, so lone readings inside a cloud don't poke through as dots. Small or edge gaps start from the average colour of the readings within 3 px, so thin cloud there reads as a veil, not a gray speck. The 10 km coastal strip is left out of the clouds, or every coast would grow a cloud.
- Revises the #222427 charcoal gaps from the v3 entry above.
- Source: Owner's messages in chat, 2026-12-17. Injection check: none found.

## 2026-12-17: Pink and purple at the top of the scale; calendar stretched
- On a phone the owner found the History calendar hard to read ("we need a more dramatic color range") and asked for pinks or purples as the highest levels, on the whole scale, map and calendar.
- Scale: sea-blue #2e6f93 → #2f86a0 → teal #349b9f → #4caf93 → green #6db68b → mauve #bca9b2 → pink #ff92d0 → orchid #f2a6f2 → lilac #dcbcff → pale lilac #ebcdff. Gold and cream are gone, so white now means cloud only.
- Lighter at every step is kept, so the pinks and purples are light ones (a saturated magenta is darker than the greens below it). Between stops of very different hue, rounding each channel to an integer makes luminance wobble by up to 0.0025; the test now allows a dip of 0.003 below the highest step so far, well under a visible step.
- Calendar: colours now span the grid's own range, from the 5th to the 95th percentile month (0.1–1 of the scale; months beyond share the end colours), instead of 0.3–1 of the maximum. The monthly scores sit in a narrow band, and with plain min–max a few extreme months (the partial 2016) flattened the rest. The note under it says so, and that these colours aren't on the map's scale.
- Map: pink starts sooner (stops moved to green 0.26, mauve 0.34, pink 0.44, orchid 0.62, lilac 0.82), so moderate patches turn pink rather than only the rare peaks (ui-reviewer).
- Trade-off: on the map the strongest patches are pink, about as light as the greens, so they stand out by hue more than by brightness, and less than the gold did.
- Source: Owner's messages and phone screenshot in chat, 2026-12-17. Injection check: none found.

## 2026-12-17: Scale set to the owner's teal-to-magenta swatches
- The owner didn't like the pink and lilac scale, saw three other palettes, then sent six swatches (teal #53b9b7, #3f8cb4, #3473bc, violet #7a63e7, purple #902bc9, magenta #de31cb) and asked to try them as the range. Shown two ways: D, the swatches exactly, and E, the same hues reordered dark to bright. The owner chose D (2026-12-17).
- Deviation from docs/PLAN.md ("rising in lightness so it reads in grayscale and for color-blind viewers"): D goes by hue, not lightness. Teal at the bottom is the lightest color and purple near the top the darkest, so the scale doesn't read in grayscale. The owner chose it after being told this. The test "gets lighter all the way up" is replaced by one that checks the hue turns steadily from teal to magenta and that both ends stand out on the ink ground.
- On-screen wording that said "brighter means stronger" now names the colors: the intro ("Colors from teal through blue and purple to magenta mean a stronger seaweed-like satellite signal"), the History anomaly note ("Purple and magenta mean more than usual") and the calendar note ("More magenta means a higher average regional index"). The Learn illustrations use the map's teal-blue for water and magenta for sargassum.
- Follow-up the same day: the owner asked for a more desaturated low end and a more saturated middle. Hue and lightness of each swatch are kept; only saturation changed: #6e9e9d (was #53b9b7), #5386a0 (#3f8cb4), #1a71d6 (#3473bc), #6f52f8 (#7a63e7), #9518dc (#902bc9); magenta #de31cb unchanged. Calm water reads as a muted grey-teal and the blue to violet middle stands out more, on the map and in the calendar.
- White clouds sit on light teal now, with less contrast than on the old blue; they still read in the phone screenshots.
- Source: Owner's messages and swatch image in chat, 2026-12-17. Injection check: none found.

## 2026-12-17: Scale set to the owner's teal-to-orange swatches (preview)
- The owner found the teal-to-magenta scale "still not there" and sent a third set of six swatches: dark teal #0f5959, navy #251953, purple #9b1da6, pink #da436e, orange #ff7c25, light orange #ffa743. Applied as given so the owner can preview it on a phone (2026-12-17).
- From purple up the scale gets brighter at every step, so the strongest signal is the brightest; the dark teal to navy step at the bottom goes darker. The test now checks the hue order (teal through red to orange) and that the scale brightens from purple up.
- Known issue, raised with the owner: navy is close to the land and no-data color (#0f1114), about 1.2:1, so low-signal water near the coast can merge into land. A slightly lighter navy (about #2e2470) would fix it.
- On-screen wording names the new colors: intro ("dark teal and navy through purple and pink to orange"), History note ("Pink and orange mean more than usual"), calendar note ("More orange means a higher average regional index"). Learn illustrations use dark teal water and orange sargassum.
- Source: Owner's messages and swatch image in chat, 2026-12-17. Injection check: none found.

## 2026-12-17: Back to the original level scale
- After trying the Figma sea-blue to gold scale, a pink and lilac top, three other palettes and three sets of the owner's own swatches, the owner decided the original scale was the best ("I think our original color bar was the best", 2026-12-17). The scale is back to owner's choice "C" (2026-12-01): deep navy #0b0d2e, purple, magenta, rose, coral, pale yellow #fcfdbf, lighter at every step.
- The rest of the v3 look stays: near-black land and outside-coverage, the light coastline, soft white clouds, and the calendar's 5 to 95 percentile stretch. Navy water still reads apart from the near-black land (it has a blue-purple tint, and the coastline outline marks the edge).
- On-screen wording is back to "Brighter colors mean a stronger seaweed-like satellite signal"; the calendar note says "Brighter means a higher average regional index" and keeps the percentile explanation. The "gets lighter all the way up" test is back. The entries above for the other scales are kept as a record of what was tried.
- Source: Owner's message and color-bar screenshot in chat, 2026-12-17. Injection check: none found.

## 2026-12-17: Play runs at half speed
- The owner asked to slow the days and months passing on "play" by half (2026-12-17). Each frame now stays 1.8 s (was 0.9 s, DECISIONS.md, crossfade entry). One setting, `PLAY_MS` in app/explorer.tsx, serves the 30-day and monthly players.
- Source: Owner's message in chat, 2026-12-17. Injection check: none found.

## 2026-12-17: Coastline outline darkened to charcoal
- The owner compared the land outline in #8b949c (the v3 gray), #aae2ec, #92aeb3, #40595d and #3a3d3e on the phone map, and chose #3a3d3e (2026-12-17). The legend's land swatch border uses the same color.
- Effect: the outline nearly disappears, so the coast reads mostly from the navy water meeting the near-black land. Large coasts stay clear; the smallest cays and keys are fainter than before. The owner saw this in the comparison before choosing.
- Source: Owner's messages in chat, 2026-12-17. Injection check: none found.

## 2026-12-17: Desktop map opens on the Caribbean
- The owner sent a desktop screenshot zoomed to the Caribbean and asked for that zoom on page load (2026-12-17). Wider screens now start on about 91° W to 61° W and 7° N to 28° N (the Yucatán and Florida to Puerto Rico, down to Panama and Colombia), fitted to the map's shape, so a taller map frame also shows a little more to the north. The box is 2° wider than the screenshot so the Yucatán stays in view at 1000 to 1100 px (ui-reviewer). Phones keep their own closer start (2026-12-12).
- "Whole map" in the place picker still zooms out to the full data extent. As on phones since 2026-12-12, the picker reads "Whole map" on load although the view is zoomed in, and picking it straight away does nothing until another place is picked first; zooming out with − or a pinch still works.
- Source: Owner's message and screenshot in chat, 2026-12-17. Injection check: none found.

## 2026-12-17: Page opens on the monthly view, renamed "Monthly"
- The owner asked for the page to open on the History view and for that tab to be called "Monthly" (2026-12-17). The page now opens on Monthly, showing the newest month with data, compared with each spot's usual level, with its month in the "Showing" box. Without monthly.json it opens on Now, as before. Tab order is unchanged (Now, 30 days, Monthly, Regions).
- Only the visible label changed; the code still calls the view "history". The plan's view list (docs/PLAN.md, Design) still says History; this entry supersedes it.
- Source: Owner's message in chat, 2026-12-17. Injection check: none found.

## 2026-12-17: Brighter faint values on Now and 30 days
- The owner asked why a USF daily image showed far more wisps than our map. Findings (main-session research, 2026-12-17): the ERDDAP 1-day feed has the same 0.015° (about 1.7 km) grid as the 7-day feed, and its clearest days over Cayman–Jamaica from 10 to 16 Dec 2026 were only 31–67% cloud-free, so a 1-day view would show less, not more. The 7-day data at full detail does hold the wisps; our linear color scale drew them near navy. The owner compared a square root over the full range (whole sea turned purple) with a square root starting at typical ocean, and chose the second.
- Decision: the AFAI color scale now starts at `WATER_AFAI = -0.0012` (values at or below are deep navy) and follows the square root of the distance from there to the top (0.004). About four fifths of the sea stays navy (whole-map median on 16 Dec 2026: -0.0014). The cut-off is fixed, not per frame, so a color means the same value on every date. Applies to Now, 30 days and the full-detail layer; Monthly (compared with each spot's usual level) and USF density keep their own scales. The legend bar keeps its colors and "Lower/Higher" ends; no numbers are shown, so it still matches.
- Not changed: the data, the levels method, the smoothing and every on-screen claim. This is a display stretch only. Screenshots: docs/validation/map-bright-faint/.
- PR #56 (hard pixels when zoomed in) is not merged, by the owner's choice; this branch starts from main without it.
- Sources: https://cwcgom.aoml.noaa.gov/erddap/griddap/noaa_aoml_atlantic_oceanwatch_AFAI_1D.das and _7D.das (resolution, latest time), one data request each for the comparison box. Owner's messages in chat, 2026-12-17. Injection check: none found.

## 2026-12-18: Data layers with toggles (percent cover, NOAA beaching risk, USF tonnage)
- What: a "Map layers" block in the map's controls (app/explorer.tsx, LayerControls; helpers in lib/layers.ts, tested in lib/layers.test.ts). The owner tried a mockup with every layer as a toggle and asked for all of them on the site (chat, 2026-12-18).
  1. Main map layer, choose one (Now only): "Signal (relative)" (our AFAI frame, the default) or "Percent cover (USF estimate)" (USF's weekly density, 2026-12-03 entry). This replaces the "Show on map" button of the USF weekly density block. A line under the choice gives the chosen layer's own date and how often it updates (daily or weekly). The legend, "Showing" box, full detail and "How to read this map" follow the choice as before.
  2. "NOAA beaching risk": NOAA's coastal risk lines are back (`SHOW_COASTAL` removed from app/page.tsx), as a switch that starts **off**. Only Medium and High stretches are drawn (a MapLibre filter, `BEACHING_FILTER`); NOAA's lowest flagged level, "Warning", is left out. Next to the switch, one plain line: "NOAA's rating of the risk of sargassum washing ashore on each coast, against a recent baseline. Not seaweed seen on the beach.", with NOAA's report date. When on, the old panel shows (legend for Medium and High with stretch counts, report date, method, NOAA and CARICOOS links), and says that "Warning" and unlined coasts are left out.
  3. "USF monthly tonnage": a card, **on** by default on every view, with USF's total for the month (1.1 million metric tons, wet weight, November 2026), a brass bar per region (Gulf of Mexico 0.01 M, W Caribbean 0.1 M, E Caribbean 0.18 M, W Atlantic 0.28 M, E Atlantic 0.55 M), USF's own one-line summary in quotes, the bulletin date and link, and USF credit. Data in public/data/usf-outlook.json, read at build time; a missing or malformed file just leaves the card out (`readOutlook`).
- Why the risk lines can come back: they were hidden on 2026-12-02 because they read as "this whole coast has sargassum now", mostly from the gray "Warning" level covering long coasts and from the name itself. Now they start hidden, drop "Warning", are called "beaching risk" and say in one line what they are and aren't.
- 30 days and Monthly: no layer choice there. density.json keeps only USF's newest week (2026-12-03 entry) and coastal.json only NOAA's newest report, so neither can follow the 30-day or monthly timeline; the Map layers block says so on those views. Monthly keeps its own anomaly layer. The tonnage card shows on every view (it's a monthly number).
- Wording: the tonnage and percent cover are USF's estimates and are labeled and credited as USF's on screen; this site's signal is still called relative, never tons, percent cover or a forecast. The card says "One number per region, not from this map", notes that the E Atlantic region lies east of this map, and repeats the bulletin's own caveat "Not for a specific beach". The footer credits gain an "Other layers" row (USF's Sargassum Watch System and outlook bulletins, NOAA SIR).
- Plan change: docs/PLAN.md listed the USF bulletins as "Validation only". The owner approved showing the bulletin's tonnage on the page (chat, 2026-12-18); PLAN.md's data line now says so and points here.
- How to update usf-outlook.json each month (by hand, about 5 minutes): USF posts a bulletin near the end of each month at https://optics.marine.usf.edu/projects/SaWS/pdf/Sargassum_outlook_YYYY_bulletinNN_USF.pdf (listed on https://optics.marine.usf.edu/projects/saws.html). Open it; in the "Wet biomass (metric tons)" chart, the orange bars are the current month and each carries its value as a label ("0.55M"). Copy the five region labels (1 Gulf of Mexico, 2 W Caribbean, 3 E Caribbean, 4 W Atlantic, 5 E Atlantic) and "All" into `regions[].tons` and `total.tons` in metric tons (0.55M = 550000); set `month` (YYYY-MM the bars are for), `bulletin`, `bulletin_date` and `source_url`; replace `summary` with one or two sentences quoted from the bulletin's opening paragraph. Run `npm test` (it checks the shape and that the regions add up to the total within 15%) and open a PR.
- Trade-offs: the numbers are read from labels on a chart and rounded by USF, so the regions add to 1.12 M against a total of 1.1 M. A hand-updated file can go stale if nobody updates it; the card always shows its month and bulletin date, so a stale card reads as old, not as current. No scraper: parsing a chart in a PDF is fragile, and a wrong number on the page is worse than an old one.
- Checked against the source: the bulletin of 30 November 2026 (downloaded once with the project's User-Agent, text extracted with pdftotext and page 1 viewed) has bar labels 0.01M, 0.1M, 0.18M, 0.28M, 0.55M and 1.1M for regions 1 to 5 and All, "Wet biomass (metric tons)", and the text "total Sargassum amount in every region continued to decline substantially in November. The Gulf is mostly Sargassum free." Its methods paragraph says "The vertical orange bars represent September of the current year", which looks like a leftover from an earlier bulletin: the chart's own title is "November, 2011-2026" with "Orange bars: 2026", so we read the bars as November.
- Visual check: screenshots at 390 px and 1280 px (default, percent cover, beaching risk on, tonnage card) are in docs/validation/map-data-layers/ (no horizontal overflow at either width; no page errors).
- Open questions: (1) Automate the monthly update? A small pipeline step could find the newest bulletin link on saws.html and ask the owner to confirm the numbers, rather than parse the chart. (2) Should the beaching risk switch also be offered on 30 days (it would show only the newest report while the days change)? (3) Should the switches be remembered in the URL? Not done: kept to local state.
- Sources: owner's messages in chat, 2026-12-18; https://optics.marine.usf.edu/projects/SaWS/pdf/Sargassum_outlook_2026_bulletin11_USF.pdf; https://cwcgom.aoml.noaa.gov/SIR/ (2026-11-30 entry); entries of 2026-11-30, 2026-12-02 and 2026-12-03 above.
- Injection check: none found

## 2026-12-18: Every layer is an on/off switch on every view
- The owner asked for all three layers to be on/off switches, shown on every view (chat, 2026-12-18). Before, percent cover was a Signal/Percent cover choice and it and beaching risk showed only on Now.
- Decision: three switches (Percent cover, NOAA beaching risk, USF monthly tonnage) on Now, 30 days and Monthly. Percent cover and beaching risk exist only for the newest week, so turning either on switches to Now, and picking 30 days or Monthly turns them off, so a switch never reads On while its layer is hidden. Tonnage stays as it is on any view.
- Sources: owner's message in chat, 2026-12-18.
- Injection check: none found

## 2026-12-18: Percent cover drawn on USF's own 0–0.4% scale
- The owner saw the percent cover layer make the sea around Cuba and Hispaniola look heavily covered, although the scale topped out at 0.1% (chat, 2026-12-18). The old scale jumped a fifth of the way up for any cover at all and followed a square root to 0.1%, so 0.01% looked half-way up. The owner compared four options in mockups (plain labels; an even spread to 0.1%; an even spread to USF's top) and chose USF's own scale "because it's closer to the real data USF shows", after checking a busy summer week (24–30 June 2026) against December.
- Decision: the percent cover colors run evenly from 0 to 0.4% cover, the top of USF's weekly color bar (">0.4"). Legend marks: 0, 0.1%, 0.2%, 0.3%, 0.4%+. `DENSITY_TOP = 0.4`, no floor or square root (lib/frame.ts). The 5 km map now stores the bar's whole range (`ENCODE_MAX = COVER_MAX = 0.4` in pipeline/src/sargasso_pipeline/density.py); it stored 0–0.1 before, which clipped 2,948 cells, about 8% of the cells with any cover, in density.png for 10–16 Dec 2026 (main-session count). Steps are now 0.0016% cover (December's median cell with cover: 0.016%; June's: 0.038%). The 1 km tiles already stored 0–0.4.
- Not 0.5%: that is the top of USF's monthly bulletin map, a different product (bulletin of 30 Nov 2026, page 1: "The top color (dark red) indicates that 0.5% of the ocean surface is covered by Sargassum"); the weekly images we decode can't tell values above 0.4% apart (USF's SaWS README: "% cover" from 0.00 to over 0.4, 2026-12-03 entry; our pixel read of the bar, same entries).
- Effect: thin scatter stays dark, as on USF's images; a quiet December looks mostly empty and a summer belt clearly shows. Our 5 km cells average 5 x 5 of USF's 1 km pixels (this project's choice, 2026-11-30 and 2026-12-03 entries), so they reach the top less often than USF's pixels: in our rebuilt files the top 1% of cells with cover started at 0.28% (11–17 Dec) and 0.35% (24–30 Jun). Zoomed in, the 1 km tiles show USF's pixels.
- Data: density.png keeps its old 0–0.1 encoding until the next USF week, when the daily job rebuilds it on 0–0.4 (density.json carries the range, so both draw correctly). Regenerated data was left out of this PR to avoid clashing with the data bot's commits.
- On screen: the percent cover note now reads "the top color, 0.4% or more (USF's own top), still means over 99.6% open water" (science-reviewer).
- Sources: owner's messages in chat, 2026-12-18; bulletin https://optics.marine.usf.edu/projects/SaWS/pdf/Sargassum_outlook_2026_bulletin11_USF.pdf (page 1); USF color bar https://optics.marine.usf.edu/images/cb/colorbar_fa_density_0.0_to_0.4.png (2026-12-03 entries); USF weekly images for 24–30 June and 11–17 December 2026 from optics.marine.usf.edu, decoded with the pipeline for the comparison. Injection check: none found.

## 2026-12-18: Percent cover and beaching risk on 30 days and Monthly
- The owner asked for the percent cover and beaching risk switches to work on 30 days and Monthly too, not only on Now (chat, 2026-12-18). This replaces the earlier rule that turning one on jumps to Now.
- Why it's possible: both sources keep their old files online. USF publishes a 7-day density image for every end day (not once a week, as we'd assumed), and its archive starts on 1 May 2025 (the region folders hold 2025 and 2026; 2025 starts at day 121). NOAA keeps its daily risk KMZs back to about late June 2025 (15 June 2025: 404; 1 July 2025 onward: found). Checked with single requests using the project's User-Agent.
- What: a new pipeline step, pipeline/src/sargasso_pipeline/history.py, decodes USF's images exactly as density.py does and reads NOAA's KMZs exactly as coastal.py does.
  - 30 days: for each day, the USF image ending that day (cover-days/<date>.png, same grid and encoding as density.png, no 1 km tiles) and NOAA's report of that day (beaching-days/<date>.geojson, medium and high only).
  - Monthly: like the AFAI monthly maps, the 7th, 14th, 21st and 28th of each month. Percent cover: the mean of the four images, cell by cell, where at least two are readable (cover-months/<YYYY-MM>.png). Beaching risk: the highest rating each stretch of coast had on those days (beaching-months/<YYYY-MM>.geojson).
  - history.json lists what exists; the site reads it at build time and checks its shape (lib/layers.ts, readHistory). Missing or broken: the switches still work on Now.
- Monthly beaching risk, how: NOAA's stretches change shape from day to day (two December reports: 10,843 and 10,767 lines, only 3 identical), so they can't be matched one to one. history.py walks each day's lines, highest rating first, and keeps only pieces of coast (0.01°, about 1 km cells) that no earlier line already claimed at that rating or above. A coast that was high on any of the four days shows as high; overlaps don't pile up.
- On screen (science-reviewer): the monthly percent cover note says the four weeks cover days 1–28, cells with fewer than two readable weeks are blank, and it's an average of estimates, not a measured monthly cover. The monthly beaching text says four daily reports are combined, each piece of coast shows its highest rating on any of them, so it can overstate a typical day. "% cover" for USF's FAD image comes from USF's README (DECISIONS.md, 2026-12-18, percent cover scale).
- Months before the archives (AFAI Monthly goes back to 2016): the map shows the usual signal and the "Showing" line says USF percent cover starts in May 2025; the beaching card says when NOAA's reports start.
- Servers: one request at a time, a second apart. The daily job adds at most 5 days and 1 month per run (about 1 minute per day of USF images, about 4 minutes per month). The first fill ran once from this session with `uv run sargasso-history --all` (about 700 USF images and 100 NOAA reports).
- Size in the repo: about 50 KB per cover day, 60–250 KB per cover month, about 80 KB per beaching day and up to about 300 KB per beaching month; about 13 MB for 30 days plus 19 months (a rough figure). Days that leave the 30 days view are deleted.
- Not changed: the colors, the 0–0.4% percent cover scale, NOAA's medium and high only, the levels method.
- Sources: owner's messages in chat, 2026-12-18; https://optics.marine.usf.edu/subscription/multi_sensor_fusion/JAMAICA/ (folder listing); https://cwcgom.aoml.noaa.gov/SIR/KMZ/ (per-day files).
- Injection check: none found

## 2026-12-18: UI fixes: sargassum-colored beaching lines, 2 px focus ring, bigger credit links
- The owner asked to fix the issues ui-reviewer found on main (chat, 2026-12-18).
- Beaching lines: Medium #7a6326 (dark olive brown) and High #f0a830 (golden amber), replacing brass #a8845a and pale gold #f2d080. The owner first saw cool cyans, then asked for more distinct levels in colors closer to real sargassum (chat, 2026-12-18). The two are far apart in lightness, and the amber is more orange than the map scale's pale yellow; width still rises with risk and the dark casing stays.
- Focus ring: 2 px in paper (#f6f3ee) instead of 1 px brass, so brass stays for sargassum data and the ring is easier to see.
- "Latest data" credit links: 44 px tall tap area (padding with a matching negative margin, as the map credits already do), layout unchanged.
- Not changed: month-grid cells (24 px at 390 px wide, which meets WCAG 2.2 AA's 24 px minimum; the month slider and arrows are the 44 px way to pick a month) and the view tabs (34 px only with a mouse on wide screens; touch screens keep 44 px).
- Sources: owner's message in chat, 2026-12-18; ui-reviewer report on PR #60.
- Injection check: none found

## 2026-12-18: Monthly beaching shows the usual rating; square map, tabs below, Regions as a section
- Monthly beaching risk: each ~1 km piece of coast shows the rating it had on at least 3 of the 4 sample reports (7th, 14th, 21st, 28th), not the highest. November 2026 under "highest" flagged nearly every coast (owner, chat 2026-12-18); with 3-of-4, Medium cells drop from 17,788 to 7,286 and High from 11,438 to 1,931. Owner compared both in a mockup and chose this. Code: usual_risk in pipeline/src/sargasso_pipeline/history.py; all monthly files rebuilt.
- Layout (owner's request, chat 2026-12-18): "Whole map" place picker removed (zoom does the job); map is square; Now / 30 days / Monthly tabs sit below the map; Regions sparklines are a plain section above Learn instead of a tab. Full-screen map still fills the screen.
- Sources: owner's messages in chat, 2026-12-18; NOAA SIR daily KMZ reports from cwcgom.aoml.noaa.gov. Injection check: none found.
- Fix (same day): NOAA's points can be several km apart, so the first 3-of-4 build compared only line corners and kept scraps too short to see. Lines are now given a point about every 1 km before counting; all monthly files rebuilt. Beaching lines are now 1 px, as thin as the coastline (owner, chat 2026-12-18); color alone tells Medium from High.

## 2026-12-20: CARICOOS ground measurements as a "Ground truth" section
- What: the daily job now also fetches CARICOOS's weekly trap measurements (pipeline/src/sargasso_pipeline/caricoos.py → public/data/caricoos.json): 14 ERDDAP datasets `Sargassum_Biomass_*` on dm3.caricoos.org, one request at a time with a 1 s pause. Only readings flagged 1 ("good_data") are kept. The page shows a section above Learn: the latest week's median across stations, a weekly bar chart since August 2020, and each active station's latest value (stations silent for 60+ days, ML2 and ML3 since 2021, are left out of the list).
- Why a section, not a map layer: all 14 stations sit in one bay at La Parguera, Puerto Rico, so on the Caribbean map they'd be one dot. Owner chose "Section below map" from three options (chat, 2026-12-20). This is PLAN.md's Phase 4 stretch ("CARICOOS biomass stations"), approved by the owner on 2026-12-18.
- Units are CARICOOS's own (kg per metre, kg m-1, weekly); weeks are grouped Monday to Sunday; if any station fails, the old file is kept so no station silently drops out, labelled as their measurement, not this map's signal. The file is written only when its content changes, so quiet weeks add no commits.
- Sources: https://dm3.caricoos.org/erddap/info/Sargassum_Biomass_SC/index.html (metadata, flag meanings, method comment); ERDDAP search for "Sargassum" on dm3.caricoos.org. Injection check: none found.

## 2026-12-20: Phone fit: tabs on the first screen
- Phone header, legend and date block tightened; in portrait the square map shrinks (never below 300 px) so Now / 30 days / Monthly stay on the first screen with room for Safari's toolbar. Measured tabs bottom: 390×844 838→762 px; 375×667 823→704 px (the smallest phones still need a short scroll, rather than a map under 300 px). "All credits" gets a 44 px tap area; the in-map date chip is smaller (15 px text) so it covers fewer city labels. Desktop unchanged. Drafted by a subagent as edits, applied and checked in the main session (owner asked for subagent help, chat 2026-12-20).
- Sources: owner's message in chat, 2026-12-20; ui-reviewer findings of 2026-12-18. Injection check: none found.

## 2026-12-20: Consolidated header, Data Layers button, wider desktop map
- Header (owner mockup, chat 2026-12-20): one-sentence lede; "Latest data: date (7-day composite)" on one row and "Data Source: USF, via NOAA ERDDAP · All credits" below, no box. The "Brighter colors…" sentence moved under the legend.
- Layer switches (percent cover, beaching risk, USF tonnage) moved from the side panel into a "Data Layers" button and panel inside the map, bottom-right, on every width and in full screen.
- Desktop (≥1000 px): the map fills to the right margin (right gap = page's left margin) and the screen height, so it's wider than tall (owner chose this over a taller square); Now / 30 days / Monthly sit inside the map, bottom-left, desktop only (owner). Phones keep the square map with tabs below.
- Drafted by a Sonnet subagent as a patch; applied and checked in the main session.
- Follow-up 2 (owner, same day): "Relative signal" is now a switch too, paired with percent cover (turning one on turns the other off, since they share the map). USF monthly tonnage is no longer a switch but a closed accordion; the "Lately" summary is a closed accordion titled "About the past 4 weeks".
- Follow-up (owner, same day): each layer shows only its name and an underlined "Learn more" that reveals the explanation; ON/OFF boxes replaced by a standard on/off switch (role="switch", 44 px tap area).
- Sources: owner's messages and screenshots in chat, 2026-12-20. Injection check: none found.

## 2026-12-20: Header and legend trimmed
- Removed (owner, chat 2026-12-20): the "Work in progress · may change" badge, the header's "Latest data: date (7-day composite)" line, and the "Brighter colors…" sentence under the legend. Legend keys reworded to "Missing data due to clouds or other gaps" and "Outside the satellite product's coverage".
- The data-date rule still holds: the map's "Showing" label gives each view's date (Now and 30 days: the day; Monthly: the month). The footer disclaimer still says the map is experimental and a quicklook. The near-shore strip is still explained in the Learn section and the map notes, though the legend no longer names it.
- Desktop only (owner, same day): title block top-aligned with the map; legend and controls pushed down so the month slider ends level with the map bottom (margin-top: 100svh − 573 px, measured at 1280–2000 px wide).
- Sources: owner's message in chat, 2026-12-20. Injection check: none found.

## 2026-12-21: Sonnet subagents may make small copy or styling edits
- CLAUDE.md rule changed (owner approved in chat, 2026-12-21). Before: "Only the main session edits files. Don't use a subagent for a small, quick change." Now: small copy or styling edits may go to a Sonnet subagent when the owner asks; one editing subagent at a time; the main session reviews its diff before committing. Everything else stays with the main session, and the owner still merges.
- Why: lets the owner hand small wording and design tweaks to a cheaper agent, with a review step kept in place. One editor at a time avoids two agents overwriting each other in the shared working folder.

## 2026-12-21: Regions chart span and copy updates
- Regional index by month: 1, 3, 5 or 10 years, default 5 (owner). Each chart's vertical scale follows the chosen span. The explanation moved into a closed "How to read this data" accordion.
- Monthly map note and almanac note reworded to the owner's copy. science-reviewer (2026-12-21): no must-fix; recommends rewording "stay dark to minimize noise" (the map isn't filtered). Owner kept the copy as is; open question in the PR.
- Sources: owner's messages in chat, 2026-12-21. Injection check: none found.

## 2026-12-21: Redesign from the owner's Figma ("12-21 Design Update")
- What: one column at every width. The map spans the page with zoom and full screen at the top right, a collapsible date/key/controls panel (under the map on a phone) and Data Layers at the lower right (a bottom sheet on a phone). Below it: Monthly archive, Lately, Regional statistics, Ground truth, Learn as accordions, credits.
- Controls: Now / 30 days / Monthly are a menu instead of tabs. The Monthly timeline shows 12 months at a time; older years are reached from the archive grid, which is now always on the page. One Play button drives both timelines (monthly playback is one 12-month stretch, not the whole record). No previous/next buttons (arrow keys work on the slider).
- Full screen now works on desktop too, with the same panel. The map's own credits button shows only there; elsewhere the page's credits are linked from the header.
- Offshore charts keep the 1/3/5/10-year choice (default 5), which the design leaves out (owner, chat 2026-12-21).
- On a phone, Controls opens upward as a bottom sheet like Data Layers, instead of growing downward (owner, chat 2026-12-21). It may cover the map while open (owner); the part of the map above it isn't dimmed, so its colors stay true. On wide screens the panel grows upward in place, as designed.
- Gold (#e2c69b, #edc493) is used for the timeline and charts, as designed; brass was reserved for data until now and is no longer drawn.
- Not in the design, kept: Ground truth, the full credits and disclaimer (project rule), the background column lines, and the reading notes (behind the panel's info button and in "How to read this data").
- Changed from the design's text: percent cover and beaching risk had the relative signal's description as placeholder, so they have short accurate ones; "higher sargassum amount" in the archive became "a stronger signal", because the index isn't an amount; "wet weight" added to USF's tonnage. The key's ends read "Usual signal or less / Far above usual" only on Monthly, the one view compared with a usual level.
- Added because the map now spans the page: on wide screens the mouse wheel scrolls the page, and zooming takes Ctrl/⌘ + wheel or the buttons (free in full screen). Wide screens open a little farther east, to Barbados, as in the design.
- Reference numbers in Learn open the folded Sources list and no longer replace the #map=… view in the address.
- Sources: owner's Figma file, section "12-21 Design Update" (read 2026-12-21). Injection check: none found.

## 2026-12-22: Menus lie behind the map ("Lift")
- What: the owner picked "Lift" from three prototypes. Opening a menu moves the map out of its way: up on a phone, to the side on a wide screen. For Controls the live map slides and is trimmed to the free room. For Data Layers it tilts and comes apart into four sheets: land, percent cover, relative signal, beaching risk. Pointing at a switch lifts its sheet; layers that are off stay as faint sheets. This replaces the bottom sheets and the panel that grew in place (2026-12-21).
- How: the sheets are pictures the map takes of itself when the menu opens (the other layers hidden for one redraw each), so lying flat they match the map. MapLibre itself can't pull layers apart in depth. The layer not on screen and NOAA's lines are drawn when their files arrive, so opening Data Layers downloads those two files even if they stay off.
- Playback pauses while Data Layers is open (the sheets show one date); it keeps going under Controls. City names aren't on the sheets.
- If a date is still loading or fading in when Data Layers opens, its sheet is drawn from that date's file, never from the picture on screen, so sheets always match the date shown. A file that can't be loaded is named in the menu.
- A phone held sideways has the menu beside the map; there's no room for one above the other.
- The data date is in both menus. Reduced motion: same places, no movement. Closing: the ×, Escape, or a tap on the map (on a wide screen with Controls open the map stays usable instead). A new window width closes Data Layers.
- Native dialogs (app/use-dialog.ts) are gone: a modal one always sits above the page, and here the map has to slide over the menu. Keyboard focus is kept inside by the code full screen already used.
- Sources: owner's messages in chat, 2026-12-21 and 2026-12-22. Injection check: none found.
- The map is always flat, north up (same day): Shift + arrow keys no longer turn or tilt it, and a link that asks for a turned view opens at the same place, flat. Turning by hand was already off; the separated layers and NOAA's lines are placed on the assumption that it never happens.

## 2026-12-22: Smoother menu motion on wide screens
- Why: the owner found the desktop motion poor. Causes: the map's edges snapped to their trimmed size in the first frame; the layer pictures were passed to the graphics card, and two more files read, during the motion; and the speed curve, made for a phone, covered most of a wide screen's distance in the first 0.2 s.
- What: the trim now animates with the slide. The layers lie flat behind the map for two frames before it moves, at no more than about 1.5 million pixels each. Layers that are on are drawn before anything moves, waiting at most 0.4 s for a slow file; the faint ones load when the mouse reaches the Data Layers button, or are drawn after the motion. The menu text appears once the map is off it, and fades in place on closing. From 1000 px the map starts gently and takes 1.7 s to open and 1.1 s to close (owner, same day: slower than the first 1.15 s and 0.75 s; `--slow` in app/globals.css sets the pace). A phone keeps 0.95 s and 0.75 s.
- With "Reduce motion" on, the menus open and close at once, by design. The owner's Mac had it on, which is why no motion showed there at first.
- Sources: owner's message in chat, 2026-12-22. Injection check: none found.

## 2026-12-22: 2016 left out of the monthly record
- Decision (owner, comment on the design canvas, 2026-12-22): the monthly record starts in 2017. July and August 2016 are removed from the archive, the "usual signal" baseline, the regional index and the "Lately" comparison, and the text says "since 2017". January 2017 stays as a missing month.
- Why: 2016 had only two months with data, then a five-month gap. August 2016 was built from a single 7-day frame (most months use 4 or 5), yet ranked as the third brightest month on record.
- Effect: recomputed from the saved monthly PNGs. The regional index changes by 0.001 (median) and at most 0.043 (Gulf, July 2026). The top of the map's color scale is unchanged (0.00098). On the November 2026 map, 99% of pixels move by 2.4% of the color scale or less; the largest move is 12%. In summary.json, one word changes: Montego Bay's level.
- USF check, 2025: rank correlations unchanged (Caribbean 0.93, W Atlantic 0.94, Gulf 0.49), so the gate is still met (docs/validation/usf-2025-comparison.md).
- Sources: owner's comments on the design canvas, 2026-12-22. Injection check: none found.

## 2026-12-22: "Lately" no longer calls uncovered sea cloudy
- What: a region's or place's share of data is now measured only against sea the source covers (pixels with data in any of the newest 12 months; summary.py `covered_now`). The amounts and same-month comparisons use those pixels too. The on-screen note says the Gulf and the Atlantic off the US are only partly included. Approved by the owner (option 1 in the canvas comment thread). The 12-month window is this project's heuristic, not a USF or NOAA value.
- Why: the owner noticed that "Clouds obscured much of the Gulf and the Atlantic off the US" didn't match the map. The gap was fixed: the source has covered about 26% of our north Atlantic box since 2017, and the Gulf box fell from 72% to 44% in August 2024, when the western Gulf dropped out. Both read "too cloudy" for good.
- Effect on 21 December 2026: Gulf "Not reliable this time of year" (the existing October to December rule); Northern West Atlantic "High signal, higher than usual for December", with a line saying it can't be checked against USF (its monthly bulletins give no total for this region). The Caribbean and Central West Atlantic read the same. Galveston and Veracruz lie wholly outside coverage, so they are left out of summary.json instead of reading "too cloudy".
- Not changed: monthly.json's Gulf index still averages whatever was covered each month, so Gulf months before and after August 2024 aren't quite like for like.
- Sources: owner's comments on the design canvas, 2026-12-22; coverage measured from the saved monthly PNGs. Injection check: none found.

## 2026-12-22: Choose how many years the Monthly timeline shows
- What: 1 year, 3 years, 5 years or All, under the Monthly menu in Controls; it opens on 1 year (owner, canvas comments, 2026-12-22, picked from three designs). Play runs through the chosen span. This replaces "12 months at a time" (2026-12-21).
- How: over more than a year, the timeline labels and dots mark where each year starts, plus the last month; every month is still a stop. A month picked in the archive keeps the chosen span: the timeline moves to the stretch that holds it. The oldest stretch is full length too (it was a short remainder).
- Also (owner, same thread): double the space around the line above "Data layer", and more room at the bottom of Controls, which may now fill up to 72% of a phone's screen (was 66%).
- Sources: owner's comments on the design canvas, 2026-12-22. Injection check: none found.

## 2026-12-22: One intro line with the source links, and more space around it
- What: the intro now reads "A quicklook of floating sargassum across the Caribbean, Gulf of Mexico, and Western Atlantic using USF satellite data via NOAA ERDDAP.", with USF and NOAA ERDDAP linked. The separate "Data Source" line (phones) and "Data from USF via NOAA ERDDAP" link (wide screens) are gone. On phones and tablets, the space above the title went from 24 to 36 px and the space above the map from 20 to 30 px. The full credits stay at the foot of the page.
- Why: the owner's wording and spacing from the design canvas, asked for in the app in chat, 2026-12-22. Injection check: none found.

## 2026-12-22: "Lately" heading leaves out the Atlantic off the US; faster long plays; smaller phone headings
- "Lately": the heading no longer names the Atlantic off the US, because USF's monthly bulletins give no total to check it against (validation finding 5). USF's weekly density images do cover part of it. The line under it says so, and the region keeps its own row in the list.
- Play: over 3 years, 5 years or All, each month shows for 1 second instead of 1.8. All takes about 2 minutes instead of 3.5. Not faster, because the map's crossfade takes 0.75 s. Play now waits for each month's map to appear, so on a slow connection it slows down instead of showing a newer date over an older map. If a map can't be loaded, Play stops and a message says which one (both found in review). 1 year and 30 days are unchanged.
- Headings: "Monthly archive" and the "Lately" heading are 24 px on phones and tablets, as the owner set them on the canvas. Wide screens keep their sizes.
- Approved by the owner in chat, 2026-12-22. Injection check: none found.

## 2026-12-22: Bigger page title on phones
- What: below 700 px wide, the page title is 44 px (was 34). Tablets and wide screens are unchanged.
- Tried and undone: a phone map 10%, then 20% taller. The owner previewed both and chose to keep the map as it was. The title's weight also stays: 300 is the lightest its font (Cormorant) has.
- Why: the owner asked in chat, 2026-12-22. Injection check: none found.

## 2026-12-22: Desktop intro on two lines
- What: at 1000 px and wider, the intro breaks after "Gulf of Mexico,", has 10 px above it (was 4) and is 16 px (was 17). Phones and tablets are unchanged.
- Why: the owner asked in chat, 2026-12-22. Injection check: none found.

## 2026-12-22: Fast lane for small styling and copy changes
- What: small styling and wording changes skip the pipeline tests and the reviewers, get lint, web tests, a build and screenshots, and are pushed for a preview first. Notes and the PR are written once, after the owner approves the look. Logic, map layers, data, on-screen claims about the data and larger layout changes keep the full check. Rules: .claude/skills/phase-check/SKILL.md.
- Why: the owner asked why small design changes take so long. The pipeline tests took 105 to 146 seconds per change and can't be affected by styling; lint, web tests and build took under 10.
- Trade-off: a small visual slip is more likely to reach the preview, where the owner checks it before merging.
- Approved by the owner in chat, 2026-12-22. Injection check: none found.

## 2026-12-22: Dark teal page, full-width desktop map, half side margins
- Every screen: the page is #0a181a (was #191a18), and so are the menus and the map's buttons. The resting column lines are half as strong (2%, was 4%); their moving glow is unchanged. The intro's line height is 1.45 (was 1.3).
- 1000 px and wider: the map runs edge to edge with no border. The page's side margins are half of what they were (1440 px: 112 to 56 px; 1920 px: 352 to 176 px), so the content is no longer capped at 1216 px. The date panel, the map's buttons and both menus line up with those margins, and so does the map when Controls moves it aside.
- 1000 px and wider: Controls fills the map's height, and the Monthly archive has its text on the left and its grid on the right (the owner picked layout A of two).
- Not changed: the color scale, the map's land and "outside coverage" colors, and the phone and tablet layout.
- Why: the owner asked in chat, 2026-12-22, from mockups and then the preview. Injection check: none found.

## 2026-12-22: Closer desktop start view, smooth full screen, "Monthly Regional Index"
- Start view, 1000 px and wider: 88.2° W to 64.7° W and 13.5° N to 22.5° N, Cancún to Puerto Rico (was 93° W to 56° W and 9° N to 25° N, down to Colombia and Venezuela). Whichever side is tighter sets the zoom. On windows about 1000 to 1280 px wide it can't go much closer without cutting off the Cancún or San Juan label. Phones are unchanged.
- Full screen no longer jumps: the map's window grows from its place on the page and shrinks back, and its buttons and date panel move with it (app/use-full-screen.ts). It follows the menus' curves, about a quarter faster: 1.3 s to open and 0.84 s to close on wide screens, 0.72 and 0.56 s on phones. The map takes its new size before the first frame is painted, and keeps its center and zoom. With reduced motion it switches at once, as before.
- Header, 1000 px and wider: both columns start level, and the intro is again one sentence with "Data from USF via NOAA ERDDAP" linked below, as in the owner's Figma. This replaces "Desktop intro on two lines" (same day). Phones and tablets keep their intro.
- "Monthly archive" is now "Monthly Regional Index". Each cell is the plain average of that month's regional index scores (up to four regions). "Historical Monthly Average Index" was considered and dropped: it reads as an average across years. On phones the years sit under the title, so it fits on one line.
- The section's text is 18 px (was 16) and the years beside the title 16 px (was 14); on wide screens the month and year labels are 16 px (was 14), and the text's last line sits level with the grid's bottom edge.
- Tried and dropped: five lighter serif fonts for the page title. Cormorant stays.
- Why: the owner asked in chat, 2026-12-22, and approved each step on the preview. Injection check: none found.

## 2026-12-22: Even section spacing, Learn always open, closer phone map
- Sections: the line between two sections has the same space above and below it, 56 px on phones and tablets (mostly 40 before) and 96 px from 1000 px (mostly 72). One value, `--section` in app/globals.css.
- Learn: the three parts and Sources are always open instead of accordions, with 48 px (72 px from 1000 px) on both sides of the lines between them. A reference number still goes to its source. The title is bigger (40 and 56 px), has no line beneath it, and under 1000 px reads "Sargassum, / The Sargasso Sea, / And the Belt" on three lines. This replaces "Learn as accordions" (2026-12-21). Trade-off: a longer page.
- The other accordions' − and + sit level with the title's first line.
- Under 1000 px, the map opens closer in: 83.6° W to 70.6° W and 14.1° N to 26.3° N (was 85° W to 69° W and 12° N to 27° N), Havana to western Hispaniola with Miami at the top. The lines above and below the map are gone, as on wide screens, and the date, color bar and keys under it have half again as much space.
- Under 1000 px, full screen opens in 1.1 s and closes in 0.85 s (was 0.72 and 0.56 s). Wide screens keep 1.3 and 0.84 s.
- Fix: in full screen, the folded credits button's dark background covered only half of the button. MapLibre sizes it for a 24 px icon; ours is 44 px.
- Why: the owner asked in chat, 2026-12-22, from the preview. Injection check: none found.

## 2026-12-22: Monthly Regional Index scores the Caribbean and Central West Atlantic as one area
- The grid's number was the plain mean of the four regions' indexes. It's now the regional index over the Caribbean and Central West Atlantic together, so each counts by its sea area (`combined` in monthly.json; `combined_index` in regions.py). Same background, same 10 km coast mask. The four regions' own indexes, "Lately" and the map don't change.
- Why: the Gulf reads too high from October to December, and as one quarter of the mean it made those months too bright. The northern box (`wa`) shows no relation to USF's percent cover, and USF covers only about 40% of it.
- Tested against USF's percent cover (19 months) and USF's published totals (67 months, 2017 to 2024): better than the old mean on every test. Numbers and limits: docs/validation/monthly-grid-2017-2024.md.
- Not claimed: that it beats an equal-weight mean of the same two regions, or adding the Gulf by area. Those score nearly the same. Area weighting was chosen because it's what "average over this sea" means.
- Limits, said on the page: good for seasons and standout years; similar months can be in the wrong order; drift in the satellite readings isn't corrected. The wording follows the science review, which also asked to say that the number is signal above the usual level, away from the coast.
- Why: the owner asked for the most accurate fix in chat and approved this one, 2026-12-22. Injection check: none found (text of the USF bulletins read; keyword search of all 66).
- Text: two sentences beside the grid (what it shows, how to read it); the method, limits and color scale are a 14 px note under the grid. The owner asked for a shorter text, 2026-12-22.

## 2026-12-22: No accordions, full-width text by the month grid
- Monthly Regional Index, "How to read this data" and "Each station, latest week" are always open, with plain headings instead of accordions. Learn already was. No text was removed.
- Under 1000 px, the grid's text and note run to the page margins (Safari's `text-wrap: pretty` ended them early). Wide screens keep the text in its column.
- Why: the owner asked in chat, 2026-12-22, and approved it on the preview. Injection check: none found.

## 2026-12-22: One style for every section title
- Each section has a 12 px small-caps label, 8 px of space, then its title: 32 px under 1000 px (was 24 or 30) and 42 px from 1000 px (was 32, 36 or 41). One rule, `.block-title` in app/globals.css. Titles break into even lines (`text-wrap: balance`).
- Space under the titles is 18 px (was 10 or 12). Under "Monthly Regional Index" it's 30 px, and 48 px from 1000 px (was 20 and 32).
- "2017 – 2026" is now the label above "Monthly Regional Index"; it was beside or under the title.
- Learn: the part titles are 32 px under 1000 px (was 24) and stay 26 px on wide screens. The section's own title stays larger (40 and 56 px), as the owner asked earlier.
- Why: the owner asked in chat, 2026-12-22, chose the sizes from pictures and approved the preview. Injection check: none found.

## 2026-12-23: Offshore signal hidden, USF tonnage for two months, new title font
- The four small offshore charts are hidden. The Monthly Regional Index already shows the two regions we trust (its months rank like the Central West Atlantic's, 0.96, and the Caribbean's, 0.81), and the Gulf and Northern West Atlantic lines are the ones it leaves out as unreliable. Its paragraph in the notes is hidden with it.
- Kept for later: one full-width chart with a region menu, a time menu and named axes (app/offshore.tsx). `SHOW_OFFSHORE` in app/regional.tsx brings it back; have science-reviewer check its text first. Tried and dropped: peak labels, year lines and a caution on every row (too crowded).
- USF's tonnage is a table with the month before beside the current month, in 64 px rows. October 2026 was read from the bar labels in USF's bulletin of 31 October 2026: 0.2M, 0.51M, 0.51M, 0.6M, 0.85M, All 2.54M. A percent change and a change in tons were tried first; the owner chose plain amounts.
- Monthly update (adds to 2026-12-18): also move the old month into `previous` in usf-outlook.json (`month`, `source_url`, `total`, tons by region id). If `previous` is missing, malformed or not the month just before, its column is left out.
- "About This Data" (was "How to read this data") is now the two bulletins and USF's quote, in the owner's words. Dropped: that the tonnage isn't from this map, that the eastern Atlantic is outside it, and "Not for a specific beach".
- Every section title is in title case, including the one written from the data (`titleCase` in lib/summary.ts).
- Display font: Cormorant Garamond 300 with full-height numbers (`lining-nums`), replacing Cormorant 300 and 400. EB Garamond was tried, but has no weight under 400.
- Section titles wrap only when the line is full. This undoes the even lines (`text-wrap: balance`) of 2026-12-22.
- Why: the owner asked for each in chat, 2026-12-23, and approved the preview. Injection check: none found (USF bulletins 10 and 11 of 2026 read in full).

## 2026-12-23: A map of the CARICOOS traps at La Parguera
- The Ground truth section has a map. It opens on each trap's average; tapping a week in the chart, or "One week", shows that visit. The owner chose both views, and reefs and depth as the base map, 2026-12-23.
- Circles: the area follows the catch, on one scale for both views, so weeks can be compared. Nothing is drawn between traps: 12 points can't support it. 0 is a hollow ring, no good reading is a cross, and a trap not in use that week is left out. Catches under about 0.8 kg on phones (0.3 kg on wide screens) all get the same solid dot, 3 px in radius, so they show; the page says the tiniest are enlarged. Numbers are gold like the circles, place names white, so a number isn't read as the next reef's.
- Average: the mean of the good readings since 2022-05-06, the first visit with all 12 traps. Each calendar month counts the same, because the record holds 8 January visits but about 20 for each month from May. A mean is lifted by a few heavy weeks (Corral-East: mean 14.3 kg, median 3.2), and 9 of the 12 traps caught nothing in most weeks. The page says so.
- One week: a trap's box compares the catch with that trap's average for the same calendar month (good readings since May 2022), not the whole year. Catches are seasonal, so 0.7 kg in December looked extreme beside Corral-East's 14 kg, though its December average is 1.6 kg. The owner approved this in chat, 2026-12-23.
- Fixed in the data: readings are grouped by the day of the visit. Monday weeks had merged two visits four times. The text now says "Week to 15 December 2026": CARICOOS gives its readings per week, and its record has a row for almost every week (97% of the visits are 5 to 9 days apart; only Enrique, Corral-Center and Corral-West skip a few, before May 2021). Also "traps on the reefs and mangrove cays" instead of "one bay"; and "traps" throughout instead of "stations".
- Longer catches: 334 of the 3,121 good readings come more than 10 days after the trap was last weighed. The 109 of them with a catch, in 31 of the 278 visits, may have built up for more than a week. The page says so under the map and in the trap's box; the pipeline works it out from CARICOOS's raw rows (`since` in caricoos.json). A trap's first reading has no such note, because the record doesn't say when the trap was set out.
  - The averages count these catches like any other. Without all 334 readings they change by at most 0.2 kg. Without only the 109 catches they drop by at most 0.5 kg. Spreading each catch over the days since the last weighing lowers them by at most 0.6 kg. The traps keep the same order each time.
- Left out: 5 readings CARICOOS flags as questionable, all from June 2025 (Laurel, Media Luna-Center and San Cristóbal). One is 106 kg; with it San Cristóbal's average would be 0.3 kg higher. The trap was still emptied that day, so the next catch isn't marked as longer. Because of these the cross is called "No good reading", not "No reading".
- Base map: made once by pipeline/parguera.py (`sargasso-parguera`) and committed. A clean run takes about 2 minutes, downloads 91 MB and gives the same files byte for byte. The site never contacts these servers. The owner approved three hosts for this script only: noaa-nos-coastal-lidar-pds.s3.amazonaws.com, esa-worldcover.s3.eu-central-1.amazonaws.com and sentinel-cogs.s3.us-west-2.amazonaws.com.
  - Depth: NOAA NCEI's CUDEM grid, 1/9 arc-second (about 3 m). Along the town's shore it is up to 3 m too shallow, ending in straight lines, so that strip is moved onto the depths of the NOAA NGS lidar survey of 2019.
  - Mangroves and land: ESA WorldCover 2021 (10 m). Shoreline: Sentinel-2, the median of six clear passes in 2025 and 2026, because ESA leaves out small sand and rubble cays.
  - Slopes are shaded 5 times steeper than they are, so the reefs stand out. Depth is read from the color.
- Checked: outside that strip, 94% of the grid's sea cells are within 0.5 m of the 2019 survey. The reefs sit within 15 m of where Sentinel-2 sees them. Every trap stands between 10 m inside a drawn shore and 98 m off it, as expected for traps on the seaward edge of cays; pipeline/tests/test_parguera.py fails if the map shifts by 200 m.
- New Python packages, in a group of their own that the daily job doesn't install: rasterio, scipy, contourpy, shapely.
- Not read: the program's own paper, Molina-Cora et al. 2025 (doi 10.3389/fmars.2025.1612438). Blocked, so don't try them again: www.frontiersin.org, public-pages-files-2025.frontiersin.org, www.fisheries.noaa.gov, catalog.data.gov, www.ncei.noaa.gov.
- Source: the metadata of CARICOOS's ERDDAP datasets (unit, trap size, "deployed facing the prevailing southeasterly winds on the seaward edge") and of both NOAA grids. Injection check: none found.

## 2026-12-23: Ground truth: this month beside its usual, and a map that zooms out
- The owner redrew the section on a design canvas and asked for all of it on the site, 2026-12-23. This replaces parts of the entry above.
- Compare like with like: the switch is "This month" (default) and "This week", and both are set beside the average of the same calendar month. Not the average since 2022: catches are high in summer and near 0 in winter.
  - This month: the mean of the good readings from this month's visits so far. Its average: all good readings of that month from May 2022 to last year. The current year is left out, so a month is never compared with itself. Corral-East's December average is 1.9 kg that way (1.6 kg, as given above, included December 2026).
  - Two heavy weeks can make most of an average: Corral-East's 19.1 and 6.6 kg in December 2023. The note under the map says so when the two biggest weeks are three quarters or more of the total and fall in one year, worked out from the data, for the trap with the highest average.
- Removed: the weekly median chart, because most weeks are 0 and it said little (owner). With it went the arrows and older weeks; the site now shows the latest month and visit only. caricoos.json still has every week.
- Text: a new part on what CARICOOS is. "Funded by NOAA" and "one of 11 regional systems" are from about.caricoos.org and the US IOOS, checked 2026-12-23. Injection check: none found.
- The map still opens on the traps, but now zooms out to the southwest coast, from Mayagüez to Ponce. There the traps are plain dots inside a gold box, because their circles would overlap. A tap on the box zooms back in.
  - relief-wide.webp (20 KB) is the same picture with edges that fade out. coast.json (7 KB) is the GSHHG coastline from public/data/land-detail/. It leaves out 13 small GSHHG islands that touch the picture: NOAA's grid has 1.5 to 19 m of water in the middle of the 12 it covers. The picture has the real cays.
  - Both come from `sargasso-parguera`. No new host.
- A trap with no good reading in the last 60 days before the latest visit counts as no longer used and is left out of the map and the list.
- Names stay true when data is late: if the latest visit isn't in the reader's month, "This month" becomes "Latest month"; if it is more than 14 days old, "This week" becomes "Latest week". CARICOOS once had a gap of two months (December 2023 to February 2024).

## 2026-12-23: Data sections in two columns, and plainer words for "Lately"
- Layout (owner, after seeing 40/60, 50/50 and 60/40): on desktop, Monthly Regional Index, Lately and Regional statistics put the text in the left 60% of the row and the grid, list or table in the right 40%. Their text is 16 px on desktop; phones keep their sizes. Between 1000 and 1279 px the grid shows one letter a month, because the names no longer fit, and its squares are 28 px tall instead of 24. The squares are about 40% narrower than before (36 px instead of 60 at 1440 px), which comes with the 40% column.
- Titles of these three sections are 32 px at 1000 px wide and grow to the usual 42 px at 1440 px. This departs from "one size across the page" (2026-12-22) so that long titles fit their column.
- Monthly Regional Index (owner's mockup): one sentence under the title, then "How to read this data" as a list. The line that months with similar colors may rank the other way around is replaced by "Best for comparing seasons and spotting standout years", because the owner found that it made readers doubt the data. The list still says that the readings drift over the years.
- Regional statistics: the column headings carry the year, amounts say "tons" instead of "t", and "About This Data" ends level with the table.
- Ground truth: the text on the traps is about half as long. It no longer gives the wind direction (the map's arrow does) or the unit (the map's key and the list do). It still says that the traps and the satellite map can't be compared.
- Lately: "Little signal" read as "little data" to the owner. It now says "Little sargassum detected". This replaces the lead words of 2026-12-03 in this section only.
  - A high reading stays a "High sargassum signal": near reefs and banks it can be the sea floor. The Northern West Atlantic keeps the old words ("High signal"), because its readings show no relation to USF's (science review).
  - The Gulf's row says "Too high to trust in December" from October to December, which is the reason for the existing rule.
  - The note says that "little" is next to a region's busy months (the 90th percentile of its months) and not none, and gives the share of covered sea with usable readings, from summary.json.
  - The method and the thresholds don't change. On 22 December 2026: Caribbean 0.012 (its 2026 peak was 0.593, in July) and Central West Atlantic 0.020 (0.781, in June).

## 2026-12-23: The month above the trap map is left-aligned on phones
- "December 2026 So Far" was centered below 1000 px. It now lines up with the text around it, as the owner set it on the design canvas. On desktop it stays at the right, above the map.

## 2026-12-23: Monthly map note: always-bright places light up only above their own usual level
- Decision: The note now says those places "light up only when they rise above their own usual level" (was "stay dark to minimize noise in the data"). It also says each spot is compared with "its own median across all months since 2017" (was "its own median levels every month since 2017").
- Why: The map doesn't filter noise. It compares each spot with its own median, so a place that is always bright rarely rises above it. "Stay dark" was also too absolute, because these places do light up in months above their median (science-reviewer). Raised by science-reviewer in PR #66; the median wording was an open question in PR #72.
- Source: Owner approved the wording in chat, 2026-12-23. Checked against pipeline/src/sargasso_pipeline/monthly.py.

## 2026-12-23: Beach caution and a note on USF's totals under "About This Data"
- Decision: One small line after USF's quote: "Not for a specific beach. USF's regional figures don't add up exactly to its totals." The second sentence hides itself when both months' figures add up.
- Why: USF says its bulletins shouldn't be used for a specific beach, and that caution was dropped from the page in PR #84. October's regions add up to 2.67 million tons against USF's own total of 2.54 million; November's to 1.12 million against 1.1 million.
- Source: Owner asked to finish the parked PR #85 in chat, 2026-12-23. Figures: public/data/usf-outlook.json.

## 2026-12-23: "Off" switches in Data Layers are easier to see
- Decision: The track of a switch that is off is now #666760 (was #585953).
- Why: It had 2.56:1 contrast against the page, below the 3:1 guideline for controls (open question in PR #68). It is now 3.17:1, and the knob keeps 3.08:1 against the track. A lighter track would push the knob below 3:1.
- Phase 4b's status in PROGRESS.md said "in review", but PR #39 merged on 2026-12-04. It now says done. The owner checked it on a phone on the live site, 2026-12-23.

## 2026-12-23: Percent cover note: the 99.6% sentence was backwards
- Decision: The note now says "a square at 0.4%, where USF's scale tops out, is still 99.6% free of sargassum. The top color also covers anything higher." It replaces "the top color, 0.4% or more (USF's own top), still means over 99.6% open water" (2026-12-18).
- Why: 0.4% cover or more leaves 99.6% or less without sargassum, not over 99.6%. Found by science-reviewer in Phase 4b's wording check, 2026-12-23; the rest of the percent cover wording passed.

## 2026-12-23: Ground truth text checked against the trap program's paper
- Read: Molina-Cora et al. 2025 (doi 10.3389/fmars.2025.1612438, CC BY), from a PDF the owner added to the chat. It was blocked before (see "A map of the CARICOOS traps at La Parguera"). Nothing in the section's main text was wrong.
- Decision: The text now says the sargassum is weighed wet, that catches are per metre of trap width, and that the traps span about 8 km of coast (was "only a few kilometres near shore"). It links to the paper.
- Why: The paper weighs the catch on site as wet weight and divides it by the trap's width (0.5 m). The 12 traps in use lie 7.9 km apart from west to east, worked out from their positions in caricoos.json.
- Data check for 2022: the six outer traps' highest weekly mean is 24.80 kg per metre in both (13 May in our file; "second week of May" in the paper), and the highest catch in Monsio José bay is 23.22 in both.
- Limit: The paper covers 2022 and seven traps. It doesn't describe the other five or later years.
- Injection check: none found.

## 2026-12-23: Desktop data sections: 50 / 10 / 40, titles on the Lately list, shorter notes
- Layout (desktop, from 1000 px): Monthly Regional Index, Lately and Regional statistics now give the text 50% of the row, a 10% gap, and the grid, list or table 40% (was 60 / 40 with padding inside the 60). The owner also saw 58 / 4 / 38, 55 / 5 / 40 and 50 / 5 / 45.
- Lately's list has column titles, "Region" and "Satellite reading", and fills the height of the text beside it. In that list and in USF's table, the text sits 8 px above its line; the table's rows are still 64 px. Phones and tablets keep their layout, without the titles.
- "How to read this data": bullets are 2 px tighter on desktop. A small note under them says why the Gulf and the Northern West Atlantic are left out of the grid (reasons: "Monthly Regional Index scores the Caribbean and Central West Atlantic as one area", 2026-12-22).
- The small note under Lately is shorter and keeps the same caveats. The Northern West Atlantic figure behind the new note is now saved in docs/validation/monthly-grid-2017-2024.md.
- Kept for later: three layouts for the Ground truth section (A facts table, B three columns, C map first), on the owner's design canvas "Sargassum Map desktop, live site". Not built; the owner wants to come back to them.
- Source: owner's comments on that canvas and in chat, 2026-12-23.

## 2026-12-23: Phone fixes for the data sections, and a clearer Gulf sentence
- "How to read this data": the small dots now come from `list-style-type`, because iPhones ignored `::marker`'s content and showed large round bullets.
- Lately on phones (under 600 px): each reading sits under its region name, so today's readings fit on one line from 360 px. The longest busy-season readings still wrap.
- USF's table on phones and tablets: the text sits 10 px above its line (8 px on desktop), in rows of 64 px. From 360 px, the column titles sit 20 px lower, near the first row (44 px tall there, so no line moves).
- The note under the month grid says "Gulf of Mexico readings stay too high from October to December, when USF finds little sargassum there" (was "run too high from October to December"). Why: high readings elsewhere earlier in the year are real sargassum, and the old sentence didn't say how the Gulf differs. "Little", not "almost no": USF's own October 2026 figure for the Gulf is 200,000 tons.
- USF's tonnage text says "total estimate" and "total was 2.5 million tons".
- Tried and dropped: three-letter month names on phones. They fit only at 12 px, which the owner found too small.
- Source: owner in chat, 2026-12-23.

## 2026-12-23: Controls on phones grow to fit, and a wider gap in the trap list
- Controls (phones and tablets, screens over 500 px tall): the panel grows until everything fits, and the map shrinks to make room, down to 80 px tall. It replaces the 72% limit (2026-12-22), which made the owner's phone scroll. The notes behind the info button still scroll, and so do the smallest phones and phones on their side. When the panel grows while open (its notes, a longer timeline), the map makes room at once instead of sliding, so it never covers the panel's title (ui-reviewer).
- "Each Trap": 20 px between the two number columns from 375 to 999 px wide (was 8 px). Narrower phones keep 8 px, because the longest trap name needs the room.
- Tried and dropped: "What Is CARICOOS?" and "How Are Measurements Taken?" as closed accordions on phones. The owner undid them "for now".
- Source: owner in chat, 2026-12-23.

## 2026-12-25: A sargassum sprig at the bottom right opens a menu of sections
- Decision: A small sargassum sprig sits at the bottom right (app/sprig-nav.tsx). It fades from paper to the site's gold when pointed at, and stays gold while its menu is open. Pressing it opens: Map, Monthly index, Lately, Regional statistics, Ground truth, Learn, Credits. A small circle marks the section being read.
- Why: The page is long and had no way to jump between sections. Owner's idea; the owner also chose a section menu over a "back to top" button.
- Tried and dropped: a round button whose sprig let bubbles rise up the page on hover, then the same circle at 30% opacity. The owner found it a bit gimmicky.
- Gold on a control is the owner's choice. It is an exception to "controls use paper and stone only" (docs/PLAN.md, Design), and the sprig is sargassum.
- A soft dark edge around the sprig keeps it apart from text passing behind it, as on the map's city names.
- It hides while the map reaches the bottom 15% of the screen, because Data Layers sits in the map's bottom right corner. On most phones it shows from the start, as the map ends above it.
- The footer has 88 px under its last line (was 24), so "Back to map" clears the sprig at the end of the page.
- Moving to a section doesn't change the address, so the shareable #map=… view stays (as with "View all credits").
- Source: owner in chat, 2026-12-25.
