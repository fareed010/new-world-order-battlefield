---
name: faster
description: "Make this game faster or smoother, the pstack way: measure, find the limit, fix one thing, measure again. Use for low frame rate, stutter, slow loading, memory, a slow relay or slow checks, and for /faster."
argument-hint: "[what is slow]"
---

Make faster: $ARGUMENTS

**First run `npm run -s pstack -- poteto-mode perf-issue benchmark-checklist` and read all of it.** It prints this project's page and pstack's text; follow them together with what is below.

| What is slow | Measure with |
|---|---|
| The picture over a long battle | `npm run test:long`; `-- --costs` lists what each part of the picture costs |
| One scene | `npm run shot` on `/dev3d` prints `stats` |
| Memory over several matches | `npm run test:soak` |
| Online play | `npm run test:online3d` prints the pace |
| The checks | `npm run check:all -- --times` |

Measure the same thing the same way before and after, with no other browser test running. The simulation must stay the same: `npm run test:determinism`.
