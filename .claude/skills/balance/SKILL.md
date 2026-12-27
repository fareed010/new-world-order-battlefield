---
name: balance
description: "Tune how fair, long or hard this game is, the pstack way: one change, one measurement on fresh seeds, keep or revert. Use for win rates, unit strength, AI levels, match length, World Crisis balance or campaign difficulty, and for /balance."
argument-hint: "[what feels unfair]"
---

Balance: $ARGUMENTS

**First run `npm run -s pstack -- poteto-mode hillclimb principle-explain-the-number` and read all of it.** It prints this project's page and pstack's text; follow them together with what is below.

| Question | Measure with | Aim |
|---|---|---|
| Nations and AI levels | `npm run balance` | the numbers in `docs/developer-guide.md`, section 4 |
| World Crisis | `npm run crisis -- --matches=200 --seed=NEW --check` | the same section |
| Length and size of fights | `npm run fights` | the bounds in the `bigFights` checks |
| A new player who follows Field orders | `npm run standin` | the same section |

- Tune on one seed and judge on another that nobody has used. Say how sure the number of matches makes you.
- Numbers live in `src/config`. A nation is changed by its row there, never by name in the simulation.
- Afterwards bump what the determinism checks ask for, and correct the documents they name.
