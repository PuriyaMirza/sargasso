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
| Jun | 1.1 | 0.97 | 10.7 | 1.07 | 22 | 1.88 |
| Jul | ~2.5 | 1.96 | ~17.5 | 2.38 | ~18 | 2.42 |
| Aug | 1.9 | 1.82 | 12.5 | 2.48 | 6.0 | 0.80 |
| Sep | 0.6 | 1.13 | 4.5 | 1.05 | 1.7 | 0.17 |
| Oct | <0.02 | 0.95 | 0.83 | 0.56 | 0.36 | 0.07 |
| Nov | <0.01 | 1.06 | 0.19 | 0.21 | 0.67 | 0.04 |
| Dec | <0.01 | 0.89 | 0.45 | 0.32 | 4.1 | 0.24 |

Rank correlation over the 12 months (Spearman, ties not adjusted): Caribbean 0.85, W Atlantic vs `cwa` 0.80, Gulf 0.69.

## Findings

1. **June 2025 map: match.** USF's June map shows a belt across the Caribbean, curving east of the Lesser Antilles, heaviest in the tropical Atlantic off South America. Our June 2025 History map shows the same belt in the same places (docs/validation/June-2025.png).
2. **Caribbean: good.** It rises through spring to a July–August peak, then falls to a November low and ticks up in December, as USF's does. Oct → Nov falls in both (USF −77%, ours −62%). The one mismatch is March: our index is higher than USF's pattern suggests, possibly from glint or cloud edges.
3. **Gulf: right shape, wrong floor.** Our peak is in July–August, as USF's is. But when USF says there is almost none (Jan–Mar, Oct–Dec), our index stays around 0.4–1.3 instead of near zero, and Oct → Nov rises slightly (0.95 → 1.06). The June 2025 map shows bright false readings along coastlines (Florida, the US east coast, Gulf shores), probably from shallow or muddy water. That's the likely cause, and it's fixable.
4. **W Atlantic: right timing, squashed size.** It rises in spring, peaks in early summer and drops sharply in August–September, matching USF. But USF goes from 6.5 to 24M t (Mar → May) while ours stays near 2. A relative index above each pixel's median flattens a region where sargassum is present most months. The December jump (0.67 → 4.1M t) shows in ours only as 0.04 → 0.24. Oct → Nov goes the opposite way (USF up, ours down), but both values are tiny and the boxes differ.
5. **`wa` (north Atlantic) can't be checked:** USF has no matching region. It barely changes month to month (0.4–1.2), which suggests it is mostly background.

## Gate (PLAN.md, Phase 3)

- June 2025 map vs the bulletin: **passes**.
- Index falls from October to November 2025: **passes for the Caribbean and `cwa`; fails for the Gulf and `wa`**. The gate's "4.3M → 1.7M" total is mostly the E Atlantic, which our data doesn't cover.

Recommendation: count the gate as passed for the Caribbean (where most beachgoers are), and treat the Gulf floor as a known issue to fix (a coastal mask or a stricter background), logged before Phase 5. The owner decides.

Injection check: none found
