---
name: fix
description: "Fix a bug in this game, the pstack way: reproduce it, find the cause, a failing check first, then the fix. Use for anything that is broken, wrong, crashes, desyncs, or 'does not work', and for /fix."
argument-hint: "[what is wrong]"
---

Fix: $ARGUMENTS

**First run `npm run -s pstack -- poteto-mode bug-fix` and read all of it.** It prints this project's page and pstack's text; follow them together with what is below.

1. Reproduce it before you read for causes. Seen on screen: the `verify` skill. In the rules: a file in `src/engine/__checks__/`. In the relay: `server/__checks__/`. A new file there runs by itself.
2. Two clients that disagree: `npm run test:determinism`, then compare the per-part hashes (`docs/developer-guide.md`, section 3).
3. The reproduction stays as a check. Show it failing on the old code and passing on the new.
4. Look for the same mistake elsewhere. The second time it happens it gets a rule: see the page below.
