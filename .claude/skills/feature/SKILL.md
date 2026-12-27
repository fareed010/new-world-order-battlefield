---
name: feature
description: "Build or change something in this game, the pstack way: trace, shape the data, build in small proven steps. Use for new gameplay, units, maps, screens, HUD, sound, graphics or online features, and for /feature."
argument-hint: "[what to build]"
---

Build: $ARGUMENTS

**First run `npm run -s pstack -- poteto-mode feature` and read all of it.** It prints this project's page and pstack's text; follow them together with what is below.

1. Say in one sentence what the player gets. Fun and easy to play decides between two designs.
2. Find the place and the recipe: `docs/developer-guide.md`, section 5 (common changes); for the 3D picture `docs/loops/00-contract.md`; for World Crisis `docs/theatre-design.md`. No recipe fits: `npm run -s pstack -- how architect`.
3. Put it where it belongs. Rules in `src/engine`, numbers in `src/config`, messages in `src/shared`, picture and sound in `src/app/play/[matchId]/game3d`, which only draws.
4. A changed rule goes behind an optional field of `MatchConfig`, so that old matches replay as before (section 3 there).
5. Something new a player can do gets a check, a line in `docs/player-guide.md` if they must know it, and a recipe in `.claude/skills/verify/features/`.
6. Play it with the `verify` skill before you call it done.
