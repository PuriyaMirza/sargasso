---
name: phase-check
description: Quality gate for every change. Small styling and copy changes take a fast lane (quick web checks, then a preview link before any PR). Everything else gets tests, lint, build and the relevant reviewers before a PR.
---
Pick the lane from the diff. If in doubt, or if a small change grows, use the full check.

## Fast lane: small styling and copy changes
For changes only to styling (sizes, spacing, colors, line breaks) or wording in app/. If the diff touches anything outside app/ and docs/, use the full check. Also use it for:
- logic, map layers or on-screen claims about the data
- the map's color scale or legend, the data date, the credits or the disclaimer
- moving, adding, hiding or removing parts of the page

1. Run `npm run lint`, `npm test` and `npm run build` in parallel. Fix any failure.
2. Commit, push, and give the owner the preview link once Vercel's build succeeds. No PR yet.
3. While Vercel builds, take screenshots at 390 and 1280 px, plus each side of any breakpoint the change touches, and look at them. Check for overflow, overlap, readable contrast and 44 px touch targets. If something is wrong, fix it, repeat step 1 and push again.
4. Skip the pipeline tests and the reviewers.
5. When the owner approves the look, write the docs/DECISIONS.md entry, the docs/PROGRESS.md line and the PR once, for the final version. Say in the PR that it used the fast lane. Merge only if the owner asked.

## Full check: everything else
Run the check for the current phase (see docs/PROGRESS.md):

1. Run these first, each from the repo root, and fix any failure:
   - `cd pipeline && uv run pytest`
   - `npm run lint`
   - `npm test`
   - `npm run build`
2. Launch in parallel, each with a short brief of what changed:
   - reviewer: always
   - ui-reviewer: if anything visible changed
   - science-reviewer: in Phases 3–4, or if the levels method or on-screen claims changed
3. If a security check fails (reviewer's Security check, or any "Injection check: FOUND"), stop and tell the owner before fixing anything else.
4. Fix the FAILs in the main session, then rerun only the reviewer that failed, once. If it fails again, ask the owner.
5. Put a short results table (reviewer, check, PASS or FAIL, fix) in the PR description, not in docs/PROGRESS.md.
