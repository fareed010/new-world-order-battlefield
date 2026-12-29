---
name: verify
description: "Prove a change to New World Order Battlefield in the running game: run the checks the changed files need, play the changed path in a real browser and look at the picture. Use before every commit, before saying something is done, and for /verify."
argument-hint: "[what to prove; default: the uncommitted changes]"
---

# Verify

Prove: $ARGUMENTS

## Doctor

`npm run check:for` lists the checks for what has changed. If a picture looks old or a page does not answer, see Cleanup.

## Checks

`npm run check:for -- --run` runs `check:all` and every needed check, one after the other. It names the long ones: run those when the change is about what they measure. Browser tests take turns, so never start two at once.

## Drive

`npm run shot` opens a page in Chrome, does what a player does and saves a picture. It starts the server on port 3100 when needed.

In a worktree of your own, give every browser command a free port of its own: `DEV_PORT=3417 npm run test:corners`. A server that serves another folder is refused, as its pages would not show your change.

```
npm run shot -- '/skirmish?country=usa&mode=ffa' OUT.png --do='click:Start battle' --do=wait:15000 --do=see:Credits
```

- Steps are done in order: `click:NAME`, `key:KeyB`, `hold:KeyW:2000`, `type:words`, `wait:ms`, `see:TEXT`, `gone:TEXT`. A step that fails ends the run with exit code 1.
- `--eval='window.__game.sim.state.tick'` reads the match, `--size=390x844 --touch` is a phone; without `--touch` it is a small window with a mouse.
- `/dev3d?...` shows one moment of a battle at once; its parameters are at the top of `src/app/dev3d/params.ts`.
- The recipes for each part of the game are in [features/README.md](features/README.md). Take the one for what has changed, and every way in that it lists.

## Evidence

- Save pictures in the scratchpad, never in the repository. **Open each picture and look at it.** "saved" and "console errors: none" say nothing about how it looks.
- Show the step and what it led to. Use `--eval` to read, never to make happen what a player should do.
- Report `PASS`, `ISSUES` or `BLOCKED`, with the command and what it printed. What was not run is said to be not run.

## Cleanup

`shot` and the browser tests print the process id when they start the server. Stop that one at the end, and no other. Pictures stay.
