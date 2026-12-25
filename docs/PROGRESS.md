# Progress

Status per phase from docs/PLAN.md. Statuses: not started · in progress · in review (PR open) · done (merged).

## Phase 0: setup (target Nov 30)
Status: done (PR #1 merged 2026-11-27)

Done-when checklist:
- [x] Vercel preview deploys (Ready: https://sargasso-git-phase-0-setup-puriyas-projects-c08df284.vercel.app)
- [x] pytest passes (`cd pipeline && uv run pytest`: 1 passed)
- [x] Hook test passes (only the write aimed at .claude/ printed the "ask" JSON)
- [x] Phase 0 check findings are in docs/DECISIONS.md (levels method still OPEN)

## Phase 1: data pipeline (target Dec 7)
Status: done (PR #2 merged 2026-11-27)

Done-when checklist:
- [x] One real frame committed (public/data/daily/2026-11-26.png, 191,817 bytes)
- [x] pytest covers axis order, Mercator resampling, the encoding round trip and class breaks on synthetic data (36 tests)
- [x] geo-qa passes (every one of 244,215 valid cells lands on the right PNG pixel; worst position error 3.3 km)
- [x] Measured file sizes in DECISIONS.md
- [x] Storage gate: stride 3 failed (330 KB); the owner chose stride 4 (192 KB, about 70 MB a year)
- Open: the levels method isn't confirmed, so `LEVEL_BREAKS` stays None

## Phase 2: map MVP (target Dec 14)
Status: done (PR #3 merged 2026-11-28). Fix in review (2026-12-08): detailed GSHHG coastline from zoom 7 (DECISIONS.md)

Done-when checklist:
- [x] Preview works on a phone at 390 px (the owner asked to merge, 2026-11-28)
- [x] Frame lines up with coastlines at Puerto Rico, Barbados and the Yucatán (geo-qa screenshots; now also an automated test)
- [x] ui-reviewer passes (after fixes)
- [x] First load under 1 MB excluding map frames (about 710 KB compressed)

## Phase 3: time and history (target Jan 4)
Status: done (validation gate revised and met, 2026-12-02)

Done-when checklist:
- [x] 30-day slider with play (fills up as daily frames accumulate; 2 so far)
- [x] Monthly backfill script with polite pacing (`uv run sargasso-monthly`); gaps marked missing
- [x] Monthly backfill run to the end and committed (111 months, 5 missing)
- [x] History view with play, and the almanac grid
- [x] Regional sparklines (approximate regions, labeled as such)
- [x] Validation gate (revised 2026-12-02, owner approved): June 2025 map matches the bulletin; rank correlation with USF over 2025 is 0.93 (Caribbean) and 0.94 (W Atlantic) after the 10 km coastal mask (was 0.91 and 0.94); Gulf exempt with its coastal limit on screen (docs/validation/usf-2025-comparison.md). The earlier hold (2026-11-30) is lifted
- [x] Regional index checked by science-reviewer (2026-12-02: method defensible as a relative quicklook index; Regions note reworded to name the coastal-strip limit)
- [x] New months are added by the daily job (owner approved the workflow edit, 2026-11-30)

## Phase 4: coastal risk (target Jan 18, v1 live)
Status: merged, v1 live (NOAA's own SIR ratings, owner's option A). Coastal lines hidden from the page on 2026-12-02 at the owner's request (DECISIONS.md); data still updates

Done-when checklist:
- [x] Coastal risk layer, labeled experimental (NOAA's daily SIR ratings, updated by the daily job)
- [x] CARICOOS forecast link for Puerto Rico
- [x] science-reviewer passes (after fixes: CARICOOS label, "no line isn't no sargassum", NOAA credit)
- [x] v1 live on the production URL (https://sargasso-chi.vercel.app), on merging this PR

## Phase 4b: USF weekly density (added 2026-12-03)
Status: done (PR #39 merged 2026-12-04)

Done-when checklist:
- [x] Pipeline decodes 7 USF regions onto our grid (density.png, about 50 KB); pytest covers the color bar, the grid check, averaging, joining and the polite pacing
- [x] Grid lines up: our coastline lies on USF's at Cancún and Cozumel; overlapping regions agree in 99.9-100% of cells
- [x] Toggle on the Now map with its own legend, date and tap reading (Playwright at 390 and 1280 px)
- [x] Zoomed in, the toggle sharpens to USF's 1 km pixels (tiles; owner asked, 2026-12-04)
- [x] science-reviewer passes the wording (2026-12-23, after one fix: the 99.6% sentence)
- [x] Owner checks it on a phone (live site, 2026-12-23)

## Phase 5: polish and case study (after the trip)
Status: not started. Early piece on the owner's request (2026-12-10): mobile layout aligned with the desktop, with a full-screen map (merged, PR #42; DECISIONS.md). Crossfade between frames, and Next.js AGENTS.md turned off (merged, PR #43; DECISIONS.md). Desktop layout from the Figma mockup (sticky map), rebuilt on the mobile layout (merged, PR #44; DECISIONS.md). Desktop map controls inside the map frame (merged, PR #45; DECISIONS.md, 2026-12-12). Phone map controls inside the map frame (merged, PR #46; DECISIONS.md, 2026-12-12). Phone start view zoomed in further (merged, PR #47; DECISIONS.md). Tap readout removed, header date on the "Latest data" row, phone map 5% shorter (merged, PR #48; DECISIONS.md, 2026-12-15). No-data stripes removed: all no data is one charcoal (merged, PR #49; DECISIONS.md, 2026-12-15). Phone: date only on the map, credits under the legend (merged, PR #50; DECISIONS.md, 2026-12-15). No data drawn in dusty blue, small holes filled from neighbours, PNGs decoded without a canvas (merged, PR #51; DECISIONS.md, 2026-12-16). Map visuals handoff for a fresh session: docs/HANDOFF-map-visuals.md (merged, PR #52). Map look v3 from the Figma frame: original navy-to-pale-yellow scale, dark land, soft white clouds for cloud gaps, play at half speed (merged, PR #53; DECISIONS.md, 2026-12-17). Coastline outline darkened to #3a3d3e (merged, PR #54; DECISIONS.md, 2026-12-17). Desktop map opens on the Caribbean instead of the whole frame; the page opens on the History view, renamed Monthly (merged, PR #55; DECISIONS.md, 2026-12-17). Brighter faint values on Now and 30 days: square-root color stretch above typical ocean (merged, PR #57; DECISIONS.md, 2026-12-17). Data layers with on/off switches (merged, PR #59; DECISIONS.md, 2026-12-18). Percent cover and beaching risk on 30 days and Monthly (merged, PR #60; DECISIONS.md, 2026-12-18). Sargassum-colored beaching lines, 2 px focus ring, bigger credit links; monthly beaching = usual rating (3 of 4 reports); square map, tabs below, Regions as a section, place picker removed (merged, PR #61; DECISIONS.md, 2026-12-18). CARICOOS ground measurements at La Parguera as a section above Learn (merged, PR #62; DECISIONS.md, 2026-12-20). Phone fit: tabs on the first screen, bigger credits tap area, smaller date chip (merged, PR #63; DECISIONS.md, 2026-12-20). Consolidated header, Data Layers button in the map, wider desktop map with tabs inside (merged, PR #64; DECISIONS.md, 2026-12-20). Header and legend trimmed (merged, PR #65; DECISIONS.md, 2026-12-20). Full redesign from the owner's Figma "12-21 Design Update" (merged, PR #67; DECISIONS.md, 2026-12-21). Menus behind the map ("Lift"): the map moves aside for Controls and comes apart into layers for Data Layers (merged, PR #68; DECISIONS.md, 2026-12-22). Beaching lines on the separated sheets stay on the coast if the map changes size while they load (merged, PR #69). Smoother menu motion on wide screens (merged, PR #70; DECISIONS.md, 2026-12-22). Old layer pictures no longer flash when Controls closes (merged, PR #71). 2016 left out of the monthly record, "Lately" no longer calls uncovered sea cloudy, and a 1/3/5/all-years choice on the Monthly timeline (PR #72; DECISIONS.md, 2026-12-22). Bigger page title on phones (merged, PR #75; DECISIONS.md, 2026-12-22). Desktop intro on two lines (merged, PR #76; DECISIONS.md, 2026-12-22). Fast lane for small styling and copy changes (merged, PR #77; DECISIONS.md, 2026-12-22). Dark teal page, full-width desktop map, half side margins, archive side by side (merged, PR #78; DECISIONS.md, 2026-12-22). Closer desktop start view, smooth full screen, desktop header as in the Figma, and the archive renamed "Monthly Regional Index" (merged, PR #79; DECISIONS.md, 2026-12-22). Even section spacing, Learn always open, closer phone map and slower phone full screen (merged, PR #80; DECISIONS.md, 2026-12-22). "Lately" heading without the region USF's bulletins can't check, faster plays over many years that wait for each map, and 24 px phone headings (merged, PR #74; DECISIONS.md, 2026-12-22). Monthly Regional Index grid scored over the Caribbean and Central West Atlantic as one area (merged, PR #81; DECISIONS.md, 2026-12-22). No accordions, and full-width text by the month grid (merged, PR #82; DECISIONS.md, 2026-12-22). One style for every section title (merged, PR #83; DECISIONS.md, 2026-12-22). Offshore charts hidden, USF tonnage for two months, Cormorant Garamond titles (merged, PR #84; DECISIONS.md, 2026-12-23). A map of the CARICOOS traps at La Parguera, by average or by week (merged, PR #86; DECISIONS.md, 2026-12-23). Ground truth redesign: this month beside its usual, what CARICOOS is, a trap map that zooms out to the southwest coast, and no weekly chart (merged, PR #87; DECISIONS.md, 2026-12-23). Data sections in two columns, a list on how to read the month grid, and plainer words for "Lately" (merged, PR #88; DECISIONS.md, 2026-12-23). Ground truth's month heading left-aligned on phones and tablets (DECISIONS.md, 2026-12-23). Monthly map note says always-bright places light up only above their own usual level, instead of "stay dark to minimize noise" (merged, PR #90; DECISIONS.md, 2026-12-23). Beach caution and a note on USF's totals under "About This Data" (merged, PR #85; DECISIONS.md, 2026-12-23). "Off" switches in Data Layers easier to see, and the percent cover note's 99.6% sentence corrected (merged, PR #91; DECISIONS.md, 2026-12-23). Ground truth text checked against the trap program's own paper (merged, PR #93; DECISIONS.md, 2026-12-23). Desktop data sections at 50 / 10 / 40, column titles on the Lately list, and a note on the regions the month grid leaves out (merged, PR #95; DECISIONS.md, 2026-12-23). Phone fixes for the same sections, and a clearer Gulf sentence (merged, PR #96; DECISIONS.md, 2026-12-23). Controls on phones grow to fit, and a wider gap in the trap list (merged, PR #97; DECISIONS.md, 2026-12-23). Sargassum sprig at the bottom right that opens a menu of sections (in review, PR #98; DECISIONS.md, 2026-12-25). Next to decide: three Ground truth layouts on the owner's design canvas.
