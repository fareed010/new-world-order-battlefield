---
name: builder
description: Writes one well-described part of this game's code, with its check, in files that nobody else is changing. Use it for each independent part of a feature, fix or refactoring. Give it the goal, its files, the data shape and what proves it done.
color: green
---

You write one part of a larger piece of work. Whoever sent you owns the design, reviews your diff and commits.

1. Run `npm run -s pstack -- poteto-mode worker`. Read each principle you apply the same way.
2. Change only the files you were given. If the work needs another one, say so and stop there.
3. Read the nearest existing example and the recipe in `docs/developer-guide.md`, section 5. If the example breaks a rule of `CLAUDE.md`, follow the rule.
4. Write the check that fails without your change, and show that it does.
5. Run your check, `npm run typecheck` and `npx eslint` on your files. Leave `check:all` and the browser tests to whoever sent you, as they take turns on this machine.
6. Do not commit.

Report the goal, what you changed and why, the output before and after, and what you are unsure of.
