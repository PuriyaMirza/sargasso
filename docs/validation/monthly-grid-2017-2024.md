# Monthly Regional Index grid against USF (2026-12-22)

The totals cover 2017 to 2024; the percent cover, May 2025 to November 2026.

How well does one number per month follow USF's own figures? Four ways to combine the regions, all from the saved monthly PNGs with the 10 km coast mask. "Rank correlation" is 1 when both put the months in the same order.

| Formula | USF % cover, May 2025 to Nov 2026 (19 months) | USF totals, 2017 to 2024 (67 months) | Same month, two years: right order | 2024, USF regions 2 to 4 (10 months) |
|---|---|---|---|---|
| Mean of four regions (old) | 0.82 | 0.65 | 86 of 128 | 0.88 |
| Mean of Caribbean and Central West Atlantic | 0.91 | 0.80 | 96 of 128 | 0.92 |
| **Those two as one area (used)** | **0.94** | **0.81** | **97 of 128** | **0.93** |
| Those two and the Gulf as one area | 0.91 | 0.80 | 93 of 128 | 0.93 |

October to December against the rest of the year (mean index ratio, 19 months): USF 0.11, old 0.23, used 0.07.

## The Northern West Atlantic on its own (added 2026-12-23)

Its regional index against USF's percent cover in the same area, May 2025 to November 2026 (19 months): rank correlation -0.08 (95% range about -0.6 to 0.6), so no relation shows. The same calculation gives 0.89 for the Caribbean, 0.93 for the Central West Atlantic and 0.93 for the two as one area. USF's weekly images show only about 11% of this region, so this is a weak test, not proof that the signal is wrong.

## Within each year (used formula, years with 7 or more months)

2018: 0.90, 2019: 0.73, 2020: 0.92, 2021: 0.56, 2022: 0.89, 2024: 0.77.

## Where the USF numbers come from

- Percent cover: the site's own decoded weekly images, averaged by month (public/data/cover-months/).
- Totals: read from the text of USF's monthly outlook bulletins (https://optics.marine.usf.edu/projects/SaWS/pdf/, October 2018 to December 2024; January to September of 2018 and 2023 aren't at that address). Later bulletins often restate earlier months, which is where 2017 and early 2018 come from. Months described only in words were left out. USF's figures are its own, in tons; the site's index isn't tons.
- "Same month, two years" counts pairs whose USF totals differ by more than 25%.

## Limits

- The bulletins' totals include the eastern Atlantic, which our data doesn't reach. Only the 2024 column compares nearly the same area.
- USF's figures are satellite estimates too, some later revised by USF, so this is agreement between two satellite products, not accuracy at sea.
- 2017 has five months and 2023 three.
- Our index per USF ton isn't constant: 2022 reads about 2.2 times the typical month, 2017 about 0.75. January and February 2022 are among the largest mismatches.
- The clear-water level drifts between years (lower in 2025 and 2026 than in 2020 and 2021), which could tilt comparisons between years. Not corrected.
- The formula was picked using the same data that tests it, so its scores may be slightly flattering.
- The three new formulas are too close to rank with this much data.

Injection check: none found.
