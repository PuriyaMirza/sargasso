# Validation: our monthly index vs USF's 2025 bulletins

Checked 2026-11-30. Source: USF Optical Oceanography Lab, *Outlook of 2025 Sargassum blooms*, monthly bulletins for January–December 2025 (supplied by the owner as PDFs; not committed, per PLAN.md "don't copy their images"). Their numbers are wet biomass in million metric tons per region. Ours is a relative index (area-weighted AFAI above each pixel's all-month median, ×10⁴), not tons. So we compare **shape and direction**, not size.

## Regions

| USF region | Ours | How well they line up |
|---|---|---|
| 1 Gulf of Mexico (America) | `gulf` | Close |
| 2 W Caribbean + 3 E Caribbean | `caribbean` | Close (our mask covers both) |
| 4 W Atlantic (tropical, east of the Antilles) | `cwa` (−60..−38, 0..22) | Rough: box edges differ |
| 5 E Atlantic | none | Outside our data (it stops at 38° W) |
| none | `wa` (Atlantic north of 22° N) | No USF counterpart |

USF's "All" total is mostly regions 4 and 5. Region 5 is outside our data, so USF's headline total (e.g. 4.3M → 1.7M t, Oct → Nov) isn't a fair test for us. Region-by-region is the right test.

## Numbers

USF values were read from each bulletin's chart labels. July's chart has no labels, so its values are estimated from the plotted dots (±0.5M t). "<0.1M" is entered as 0.05, "<0.02M" as 0.01 and "<0.01M" as 0.005.

| 2025 | Gulf USF | Gulf ours | Caribbean USF | Caribbean ours | W Atl USF | `cwa` ours |
|---|---|---|---|---|---|---|
| Jan | <0.1 | 0.40 | 0.15 | 0.86 | 3.5 | 1.76 |
| Feb | <0.1 | 0.52 | 0.6 | 0.88 | 1.9 | 1.17 |
| Mar | <0.1 | 1.27 | 1.2 | 2.28 | 6.5 | 2.21 |
| Apr | 0.2 | 1.19 | 5.9 | 1.53 | 19 | 1.69 |
| May | 0.4 | 1.36 | 8.9 | 1.93 | 24 | 2.15 |
| Jun | 1.1 | 0.97 | 10.7 | 1.08 | 22 | 1.88 |
| Jul | ~2.5 | 1.96 | ~17.5 | 2.38 | ~18 | 2.42 |
| Aug | 1.9 | 1.82 | 12.5 | 2.48 | 6.0 | 0.80 |
| Sep | 0.6 | 1.13 | 4.5 | 1.05 | 1.7 | 0.17 |
| Oct | <0.02 | 0.95 | 0.83 | 0.56 | 0.36 | 0.07 |
| Nov | <0.01 | 1.07 | 0.19 | 0.21 | 0.67 | 0.04 |
| Dec | <0.01 | 0.89 | 0.45 | 0.32 | 4.1 | 0.24 |

Rank correlation over the 12 months (Spearman, tied ranks averaged): Caribbean 0.85, W Atlantic vs `cwa` 0.80, Gulf 0.65. July's USF values are estimates (±0.5M t), and the Gulf figure depends on how the "<" values are entered, so treat the Gulf number as approximate.

## Findings

1. **June 2025 map: match.** USF's June map shows a belt across the Caribbean, curving east of the Lesser Antilles, heaviest in the tropical Atlantic off South America. Our June 2025 History map shows the same belt in the same places (docs/validation/June-2025.png).
2. **Caribbean: moderate.** Both peak in July–August, fall to an October–November low and tick up in December. Oct → Nov falls in both (USF −77%, ours −62%). The spring doesn't match: USF climbs steadily from 5.9 to 10.7M t (Apr → Jun), while ours spikes in March (2.28) and then dips (1.53, 1.93, 1.08).
3. **Gulf: moderate, with a floor.** Our peak is in July–August, as USF's is. But when USF says there is almost none (Jan–Mar, Oct–Dec), our index stays around 0.4–1.3 instead of near zero, and Oct → Nov rises slightly (0.95 → 1.07). Three untested explanations:
   - **Clipping noise.** The index keeps only the part above each pixel's median (`np.maximum(afai - baseline, 0)` in regions.py), so random noise alone adds a positive floor even with no sargassum.
   - **Winter glint and cloud edges** at higher latitudes (DECISIONS.md, 2026-11-29).
   - **Coastal brightness** from shallow or muddy water, visible along coastlines on the June 2025 map. Comparing each pixel with its own median should remove brightness that is there every month, but not brightness that varies with the season.

   Next check, before proposing any fix: map which Gulf pixels contribute in Oct–Dec.
4. **W Atlantic: similar shape, later peak, squashed size.** Both rise in spring and drop sharply in August–September, but USF peaks in May (24M t) and ours in July (2.42). But USF goes from 6.5 to 24M t (Mar → May) while ours stays near 2. A relative index above each pixel's median flattens a region where sargassum is present most months. The December jump (0.67 → 4.1M t) shows in ours only as 0.04 → 0.24. Oct → Nov goes the opposite way (USF up, ours down), but both values are tiny and the boxes differ.
5. **`wa` (north Atlantic) can't be checked:** USF has no matching region. It barely changes month to month (0.4–1.2), which suggests it is mostly background.

## Gate (PLAN.md, Phase 3)

- June 2025 map vs the bulletin: **passes**.
- Index falls from October to November 2025: **met for the Caribbean**, against USF's matching regions. `cwa` falls too, but USF's matching region 4 rose (0.36 → 0.67), so `cwa` only agrees with USF's total, not its region. **Not met for the Gulf and `wa`.** The gate's "4.3M → 1.7M" total is mostly the E Atlantic, which our data doesn't cover.

Verdict: **partially met (Caribbean only).** Recommendation: accept this for Phase 3, since the Caribbean is where most beachgoers are, and log the Gulf floor as a known issue to investigate (see finding 3) before Phase 5. The owner decides.

Injection check: none found

## After the wobble filter (2026-11-30)

The owner approved one fix: count only what rises more than 2 robust standard deviations (1.4826 × median absolute deviation) above each pixel's median (DECISIONS.md, 2026-11-30). The coastal-strip fix tested alongside it was not adopted.

| 2025 | Gulf USF | Gulf ours | Caribbean USF | Caribbean ours | W Atl USF | `cwa` ours |
|---|---|---|---|---|---|---|
| Jan | <0.1 | 0.12 | 0.15 | 0.07 | 3.5 | 0.15 |
| Feb | <0.1 | 0.08 | 0.6 | 0.04 | 1.9 | 0.05 |
| Mar | <0.1 | 0.06 | 1.2 | 0.18 | 6.5 | 0.14 |
| Apr | 0.2 | 0.09 | 5.9 | 0.28 | 19 | 0.50 |
| May | 0.4 | 0.16 | 8.9 | 0.38 | 24 | 0.97 |
| Jun | 1.1 | 0.18 | 10.7 | 0.25 | 22 | 0.71 |
| Jul | ~2.5 | 0.57 | ~17.5 | 0.75 | ~18 | 0.93 |
| Aug | 1.9 | 0.49 | 12.5 | 0.79 | 6.0 | 0.21 |
| Sep | 0.6 | 0.27 | 4.5 | 0.21 | 1.7 | 0.03 |
| Oct | <0.02 | 0.24 | 0.83 | 0.10 | 0.36 | 0.01 |
| Nov | <0.01 | 0.28 | 0.19 | 0.04 | 0.67 | 0.01 |
| Dec | <0.01 | 0.22 | 0.45 | 0.04 | 4.1 | 0.05 |

Rank correlation (tied ranks averaged, from unrounded values): Caribbean 0.91 (was 0.85; 0.92 from the rounded table), W Atlantic vs `cwa` 0.94 (was 0.80), Gulf 0.31 (was 0.65).

- **Caribbean and W Atlantic: better.** Both now rise through spring. `cwa` peaks in May, as USF's region 4 does, and the Caribbean peaks in July–August. Quiet months are near zero.
- **Gulf: lower floor, but autumn is still high.** January–March is now near zero (0.06–0.12), and the July–August peak is clear (0.57, 0.49). But October–December stays around 0.22–0.28, above spring, so the rank correlation falls, and Oct → Nov still rises slightly (0.24 → 0.28). The October–December diagnostic put about 41% of the Gulf's reading in the strip within about 13 km of land (about 6% of its area). The coastal-strip fix brought October–December to 0.05 in testing.
- **Sizes still don't scale like tons.** USF's Caribbean and W Atlantic swing 10–100×. Ours now swing more than before, but are still much flatter. Where sargassum is present most months (the tropical Atlantic), it raises both the median and the wobble, so the background rises and some real signal is filtered out. The wobble also mixes seasons and the 2016–2025 trend.
- Diagnostic script and Gulf map: docs/validation/gulf-diagnostic.py and gulf-octdec-2025.png.

Gate after the fix: June map passes. Oct → Nov falls for the Caribbean (0.10 → 0.04). It doesn't fall for the Gulf. Still **partially met**; the owner's hold stands.

## After the 10 km coastal mask (2026-12-02)

The owner approved leaving out pixels within 10 km of land, on the map and in the regional index (DECISIONS.md, 2026-12-02): the distance Hu et al. 2023 uses as the closest its U-net model reads. USF's older AFAI-threshold products mask up to 30 km. Recomputed from the saved monthly PNGs; nothing was downloaded.

| 2025 | Gulf USF | Gulf ours | Caribbean USF | Caribbean ours | W Atl USF | `cwa` ours |
|---|---|---|---|---|---|---|
| Jan | <0.1 | 0.03 | 0.15 | 0.04 | 3.5 | 0.15 |
| Feb | <0.1 | 0.03 | 0.6 | 0.02 | 1.9 | 0.05 |
| Mar | <0.1 | 0.02 | 1.2 | 0.14 | 6.5 | 0.14 |
| Apr | 0.2 | 0.04 | 5.9 | 0.27 | 19 | 0.50 |
| May | 0.4 | 0.09 | 8.9 | 0.36 | 24 | 0.97 |
| Jun | 1.1 | 0.11 | 10.7 | 0.23 | 22 | 0.71 |
| Jul | ~2.5 | 0.48 | ~17.5 | 0.73 | ~18 | 0.93 |
| Aug | 1.9 | 0.39 | 12.5 | 0.76 | 6.0 | 0.20 |
| Sep | 0.6 | 0.16 | 4.5 | 0.17 | 1.7 | 0.03 |
| Oct | <0.02 | 0.10 | 0.83 | 0.04 | 0.36 | 0.01 |
| Nov | <0.01 | 0.12 | 0.19 | 0.01 | 0.67 | 0.01 |
| Dec | <0.01 | 0.10 | 0.45 | 0.01 | 4.1 | 0.05 |

Rank correlation (tied ranks averaged, from unrounded values): Caribbean 0.93 (was 0.91), W Atlantic vs `cwa` 0.94 (unchanged), Gulf 0.49 (was 0.31). With 12 monthly points these changes are small and not statistically meaningful; they show the mask doesn't hurt the comparison, not that it proves the mask right. The Gulf's October–December floor roughly halves (0.24–0.28 to 0.10–0.12) but still sits above spring, and Oct → Nov still rises slightly, so the Gulf stays exempt. The revised gate (Caribbean and W Atlantic at 0.8 or more; set on 2026-12-02 after the earlier results were known, replacing the original "index falls from October to November 2025 as the bulletin totals did") is still met.

## After leaving out 2016 (2026-12-22)

July and August 2016 no longer count toward each pixel's usual level (DECISIONS.md, 2026-12-22). Recomputed from the saved monthly PNGs. Rank correlations over 2025, before and after, from the index as stored (3 decimals): Caribbean 0.93 and 0.93, W Atlantic vs `cwa` 0.94 and 0.94, Gulf 0.49 and 0.49. The gate is still met, and the Gulf stays exempt.
