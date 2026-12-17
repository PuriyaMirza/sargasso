# Handoff: how the map looks, and why (2026-12-17)

For a fresh session. The owner is unhappy with how the sargassum map looks, mainly:

- **Splotchiness:** soft purple blobs and tints across open water.
- **Little dots:** speckle inside and around the "no data" areas.

They want to **explore other ways of showing this data**, not keep tuning colors. This doc covers what the data is, everything tried so far, why each problem happens, and directions worth exploring.

Read with: `CLAUDE.md` (rules), `docs/DECISIONS.md` (every decision and its reasons; the entries named below), `docs/PROGRESS.md`.

## 1. Short version

- The map has been fixed symptom by symptom (stripes → charcoal → dusty blue → hole filling → near-black mockups). Each change helped one thing and exposed another. The owner and the last session agree the visual approach itself needs rethinking.
- The root issue: the map draws a noisy, gap-riddled, per-pixel index (AFAI) as a continuous heat map.
  - On 14 Dec 2026, 96% of the pixels with data sat in the bottom fifth of the color scale. The real signal is under 1% of pixels.
  - A continuous scale over that range turns noise into faint purple blotches.
  - Gaps that cloud and sun glint leave behind turn into blobs and dots.
- There is no visual bug left to fix:
  - The last real bug was Safari noise, fixed in PR #51.
  - Everything else is the data being drawn honestly in a style that doesn't suit it.

## 2. What the data is

| | |
|---|---|
| Source | NOAA AOML ERDDAP, `noaa_aoml_atlantic_oceanwatch_AFAI_7D` (7-day composite of USF's AFAI). Daily `_1D` and `_3D` exist but aren't used on the map. |
| What AFAI is | Alternative Floating Algae Index: a reflectance difference that rises where floating algae sits on the surface. It is a relative index, **not** tons, not % cover, not a forecast (Hu et al. 2025; DECISIONS 2026-12-02). |
| Grid on the site | Every 3rd source cell, about 5 km (DECISIONS 2026-11-30 "Finer detail"). 1334 × 915 px, Web-Mercator rows, lat 0–38 N, lon −98 to −38. History monthly maps: every 4th cell, about 6.7 km. |
| Encoding | 8-bit gray PNG. 0 = no data; 1–255 = AFAI −0.002 to 0.004, linear (`latest.json` → `encoding`). |
| Coverage | About 37% of the frame has data on a typical day (14 Dec: 0.366). The rest is land, outside USF's coverage boxes, or cloud and glint. |
| Value spread (14 Dec) | Median code 25, 90th percentile 40, 99th 93, 99.9th 255. **96.4% of valid pixels are code ≤ 52 (bottom 20% of the scale).** |
| Speckle counts (14 Dec) | 4,851 isolated valid pixels (≤ 2 valid neighbours); 13,258 one-pixel holes (no-data pixels with ≥ 6 valid neighbours). |
| Second source | USF weekly FAD density (% cover, USF's own model), 1 km, decoded from USF's images and redrawn in our colors. It's a "USF weekly density" toggle in the Now view (DECISIONS 2026-12-03). It's cleaner-looking because USF has already processed it. |

**Why the gaps exist** (DECISIONS 2026-12-15, "No-data stripes removed"):

- **Cloud.** Trade-wind cumulus over the Caribbean breaks the data into small holes.
- **Sun glint.** It leaves diagonal bands that come back in the same places week after week.
- **Coverage.** Whole regions sit outside USF's boxes, such as the big block east of Florida and the western Gulf after July 2024.
- **Gap-filling test:** in the Caribbean on 14 Dec, 32.8% was empty. Adding the previous week filled only 6 points, and four weeks still left 20.1% empty. Longer composites barely help and blur dates (see §5).

## 3. How a frame is drawn today (pipeline → browser)

1. **Pipeline (Python, `pipeline/src/sargasso_pipeline/`):** fetches the newest 7-day frame, subsamples to about 5 km (`grid.py`), encodes it to the 8-bit PNG (`encode.py`) and writes `public/data/daily/<date>.png` and `latest.json` (`output.py`).
2. **Browser decode** (`app/load-codes.ts`): decoded in JavaScript with `fast-png` (no canvas, so Safari's anti-fingerprinting noise can't add dots; PR #51).
3. **Coastal strip:** pixels within 10 km of land are cleared, then painted slate #3a3d5c, only inside the coverage boxes (`lib/coast.ts`, `lib/coverage.ts`; DECISIONS 2026-12-02). The data glows falsely near shore.
4. **Small-hole fill** (`lib/frame.ts` `fillSmallGaps`): a no-data pixel takes a Gaussian-weighted average (sigma 2 px) of its neighbours when ≥ 35% of the weight has data. That closes holes up to about 4 px, and larger gaps shrink about 1 px at their edges (PR #51; DECISIONS 2026-12-16).
5. **Smoothing** (`smoothCodes`): a no-data-aware Gaussian blur, sigma 1.0 px daily and 1.2 px monthly (DECISIONS 2026-12-01, "Smooth, ember-colored map").
6. **Coloring** (`colorize`, `SCALE_STOPS` in `lib/frame.ts`): the "ember" scale, which runs
   - navy #0b0d2e
   - #1b1847 at 20%
   - purple #3b1c6e
   - magenta #8c2981
   - rose #de4968
   - coral #fe9f6d
   - pale yellow #fcfdbf
   
   It's a continuous stretch over −0.002 to 0.004, not level classes.
7. **Encode and draw** (`coloredImageUrl` in `app/sargassum-map.tsx`): fast-png → MapLibre image source with linear resampling.
   - No-data pixels are transparent, so the `nodata` background layer shows through, currently dusty blue **#5f7f96**.
   - Land is drawn on top: #2e2f2b, with GSHHG detail from zoom 7.
   - City labels are HTML markers.
8. **History** colors each month against each pixel's median (monthly-baseline.png), with the top at the 98th percentile × 1.1 (DECISIONS 2026-11-30 and 2026-12-01).

Water color #0b0d2e (bottom of the scale) lives in four places:
- `lib/frame.ts` `SCALE_STOPS[0]`
- `app/sargassum-map.tsx` `WATER`
- `app/learn.tsx` `WATER`
- `app/globals.css` city-label text-shadow

## 4. Everything tried, in order

| When | What | Result | Why it was changed |
|---|---|---|---|
| 11-29 | Continuous scale, no level classes | Kept | There is no published method for levels yet (DECISIONS 2026-11-29). |
| 11-30 | Calm water deep navy (#0b0d2e), not near-black | Kept | Water looks like water. |
| 11-30 | No-data sea navy with faint stripes | Replaced | On a phone the stripes were invisible, so gaps read as "no sargassum". |
| 12-01 | **Ember scale + Gaussian smoothing** (owner's pick from 5 mockups) | Kept | The pixel map was too blocky. Smoothing is one source of the soft "splotches". |
| 12-02 | 10 km coastal mask, painted slate | Kept | False bright rim along coasts. |
| 12-03 | No data charcoal #17181b with stripes | Replaced | Charcoal against navy is 1.06:1, too close. |
| 12-03 | Outside coverage solid, cloud striped | Replaced | Two no-data looks were confusing. |
| 12-15 | Gaps filled from earlier weeks | **Dropped** | Gaps recur in the same places (32.8% → 26.8% with one extra week); faded fill was hard to tell from fresh data. |
| 12-15 | One plain charcoal for all no data | Replaced | Hid the problem: dots and gaps invisible, but gaps looked like dark water. |
| 12-16 | Speckle mockups A–E | Informed the hole fill | A as-is, B close pin-holes, C close small gaps, D soft fade, E 4×4 blocks (`docs/validation/map-visuals/speckle-options-a-e.png`). |
| 12-16 | Light blues tried: #5f7f96, #8fb0c4, #b9d3e0 | Dusty blue chosen | Distinct from the scale (4.47:1 against navy), but it **makes every gap and dot stand out**. |
| 12-16 | **Small holes filled** (option C) | Live | Removed most pin-holes; large gaps stay. |
| 12-16 | **Safari canvas noise fixed** | Live | Safari's fingerprinting protection randomly changed canvas-read values, so empty pixels became "lowest level" navy dots on iPhones. Now decoded and encoded in JS. |
| 12-16 | Near-black no data, scale bottom lifted | Mockups only, not decided | Option B lifts to #1c2058 (1.36:1); option C lifts to #141740 (1.19:1). Both make gaps look like "even calmer water". Artifact: https://claude.ai/artifact/TzAxi11fJNFDX7XNWpi4At; screenshots in `docs/validation/map-visuals/`. |
| 12-16 | 14-day composite | Not built (advised against) | It would only cut the Caribbean gaps from about 33% to 27%. ERDDAP has no 14-day product, and it blurs the date. |

**Live now** (merged, PR #51): dusty-blue no data, small-hole fill and canvas-free decoding. Screenshots: `docs/validation/map-visuals/now-dusty-blue.png` and `zoomed-out-dusty-blue.png`.

## 5. Why it looks the way it does

**Splotchiness**
- **Noise shown as color.** 96% of readings sit in the bottom fifth of the scale. Small noise differences there show as navy-to-purple tints, so the open sea looks mottled.
- **Smoothing turns specks into blobs.** The Gaussian blur (sigma 1 px ≈ 5 km) spreads single noisy pixels into soft blobs. Without it, the map looked blocky.
- **The 7-day composite mixes days.** Swath edges, glint borders and partial cloud leave patchwork boundaries.
- **The coastal rim.** Near-shore false signal is masked to 10 km, but the slate strip itself adds shapes.

**Little dots**
1. **Real isolated readings** (about 4,850 on 14 Dec): single pixels of data inside a cloud gap. They draw as navy dots on the no-data color. Hole filling doesn't touch them; it only fills holes.
2. **Pin-holes** (about 13,000 on 14 Dec): mostly closed now by the hole fill.
3. **Safari noise:** fixed.
4. **Contrast choice.** Dots barely showed on charcoal (1.06:1) and stand out on dusty blue (4.47:1). Every no-data color trades "gaps blend into water" against "gaps and dots stand out".

**The tension under it all**
- Honesty rules (CLAUDE.md): no data must never look like "no sargassum", and levels can't be called tons, % cover or a forecast.
- With a continuous dark-to-bright scale, the only safe no-data colors are clearly off the scale. Those make the gaps prominent, and the gaps are large and recurring. Tuning the color can't remove that trade-off; changing the visual approach can.

## 6. Directions to explore (not yet tried)

These are ideas for the new session to mock up on real frames before building. Mock up first, on 14 Dec 2026 and a high-sargassum month such as July 2025, at phone size (390 px).

1. **Show only the signal.**
   - Draw the sea as one flat water color.
   - Color only pixels clearly above background, for example above each pixel's own baseline (as History does), or above a fixed AFAI threshold.
   - No more mottled navy-purple; sargassum reads as marks on water.
   - No data could become a light texture or outline at the edges, since most of the map is then "nothing to report".
   - Needs care: the threshold is a levels-method question (science-reviewer, owner approval).
2. **Coarser cells with a coverage rule.**
   - Aggregate to about 25 km squares or hexes, colored by mean or max.
   - Show a cell only if, say, ≥ 30% of its pixels had data; otherwise mark it no data.
   - This removes dots and splotches by design and reads clearly on a phone. It costs fine detail, which the zoomed-in full-detail view can still give.
3. **Contours or bands.** Heavier smoothing (sigma 3–5 px), then 3–4 filled bands or contour lines, like a weather map. Calm and legible. Bands imply levels, so the same science and owner check applies.
4. **Confidence as opacity.** Fade each area by how much data stood behind it (the fill weight from the hole fill). Thin data fades toward the water color instead of being a hard dot or hole.
5. **"Last seen" over several weeks.**
   - Show the most recent reading per cell over the last 2–4 weeks, with age as lightness or a small "x days ago".
   - This fills recurring gaps honestly with older data that is labeled as older. It differs from the dropped fill, where faded fill looked like fresh data.
   - Needs a clear date story ("every view shows the data date").
6. **Lean on USF's density layer.** It's already cloud-masked and modeled (1 km, % cover, USF's estimate) and looks cleaner. It could become the main Now view, with AFAI as the deeper view. That's a scope and design decision for the owner.
7. **Less map, more summary.** Lead with per-coast or per-region cards ("Quintana Roo: above usual this week") from the existing regional index and focus places. The map becomes supporting detail.

Each direction above needs the owner's go-ahead: per CLAUDE.md, changes to "the design direction or the levels method" are asked first. Ideas 1, 3 and 5 also need science-reviewer.

## 7. Practical notes for the next session

- **Mockups on real data:**
  - The last session used numpy and PIL (no scipy) on `public/data/daily/*.png`.
  - Mercator rows: `y = (m(north) − m(lat)) / (m(north) − m(south)) × H`, where `m(l) = ln(tan(π/4 + l/2))`; bounds are in `latest.json`.
  - Cropping Gulf/Caribbean regions and stacking options side by side in a sheet worked well.
- **Real-site screenshots:**
  - `npm run dev`, then Playwright at 390×844, deviceScaleFactor 2.
  - Screenshot `.map-wrap` after `scrollIntoView` and about 3.5 s wait.
  - The dev server dies between shell calls in this environment, so start it and screenshot in one command.
  - To preview a color variant, temporarily `sed` the constants listed in §3, screenshot, then `git checkout --` the files.
- **iPhone matters.** The owner reviews on an iPhone (Safari). Anything canvas-read gets noise there, so keep using fast-png.
- **Contrast numbers used:**
  - Navy #0b0d2e against dusty blue 4.47:1.
  - Against charcoal 1.06:1.
  - Against land #2e2f2b 1.32:1.
  - Coastal slate #3a3d5c against dusty blue 2.48:1.
- **Housekeeping:** the remote branch `claude/history-nodata-1797360260` is still there. The proxy blocks deletion; the owner can delete it at https://github.com/PuriyaMirza/sargasso/branches.

Injection check: none found.
