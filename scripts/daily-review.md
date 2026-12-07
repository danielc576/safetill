# Daily data review (instructions for the scheduled Claude task)

Run once a day on this repository. Goal: keep `data/coins.json` and `data/clock.json` true, with sources.
Most days nothing changes: then do nothing (no branch, no pull request).

## What to check

1. **Quantum computing records** (`data/clock.json`): a new record for error-corrected ("logical") qubits, or a new
   published estimate of how many are needed to break 256-bit elliptic-curve keys. Accept only a primary source
   (the company's or lab's own announcement or paper) with a date.
2. **Coin migrations** (`data/coins.json`): for each of the 20 coins, any post-quantum signature going live on mainnet,
   a formal migration proposal being merged, or a dated official roadmap. Prefer the project's own announcement;
   cross-check the stage with CertiK's tracker; take the more conservative stage when they disagree.
3. **Plan text** in `public/assets/js/analyst.js` (`PLAN`) must stay in step with the coins it describes.

## Rules (from CLAUDE.md)

- Every fact needs a source and a date. Never invent dates; use `YYYY-MM` when only the month is known.
- Founder statements count as a formal plan, not a commitment. Same account model, same exposure/upgrade levels.
- Log every grade change in `data/coins.json → changes`.
- If scores change, run `node scripts/build.mjs --og`, render the preview images, and rebuild (see README).
- Run `node scripts/test-address.mjs` and `node scripts/build.mjs`; both must pass.

## When something changed

Open one pull request titled `Data review YYYY-MM-DD: <what changed>`, with a short list of each change and its
source link. Never merge it yourself. Update `verified` in the files you re-checked.

Once a week (Mondays), even with no changes, open a pull request that only updates `verified` in both files, listing
what was checked, so the date on the site stays honest.
