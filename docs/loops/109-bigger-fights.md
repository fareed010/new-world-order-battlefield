# Loops 109-112: fights worth watching, and a tank worth driving

Known faults: from the command view a fight is a few tiny toys and trees hide the infantry; tanks trade fire at point-blank range; a tank the player
drives into a group fight dies in seconds. Aim: from above it looks like a battle and can be read in a glance; from a seat the player is the most important tank on the field for a good while, and dies
only through their own mistake.

## Rules for all
- `00-contract.md` holds. Measure first, change second, measure again with the same script; report both numbers.
- Rule changes are integers, sit behind one new `MatchConfig.bigFights` setting (on for new skirmish, campaign, daily and online matches; older configs replay exactly and `golden.json` still matches),
  with one history line each for `SIM_VERSION` and `PROTOCOL_VERSION`. Numbers live in `src/config`.
- 60 fps in `test:long` with the larger armies; budgets of the contract hold (350 draw calls, 1.5 M triangles). No nation or enemy information that fog hides may leak.
- Keep the battle screen style of `105-battle-hud.md`; update the player guide and `golden` additions where rules or words change.

## Loop 109: survival and scale (engine, config, AI; owns `src/engine`, `src/config`, `src/shared`, their checks)
1. **Baseline:** a headless script (`npm run fights`, under a minute, seeded) that plays set-piece fights: 6v6, 12v12 and 20v20 mixed armies, and a driven tank taking part with simple sensible play (keeps at range,
   uses cover and smoke, withdraws at a third) and with careless play (drives straight in). Report how long a fight lasts, distance of fire, losses over time, driven tank life and kills.
2. **Bigger:** armies in ordinary Recruit and Regular matches reach clearly larger fights by the middle of the match without a longer build-up or a money flood. The AI attacks in formed groups with a front, not in a trickle.
3. **Range and line:** units open fire near their reach, spread into a line, and hold distance instead of closing to touching. Fights between equal groups last 25-45 s, and focus fire still matters.
4. **The driven tank:** careful play lives at least three times as long as today in 12v12 and careless play still loses. Prefer honest means the player can feel: enemies split their fire, front armour, cover, smoke, a warning before heavy
   fire, field repair out of contact, and squad mates who keep up and draw fire. No invisible cheat that makes standing still safe. It must stay fair in online matches between people.
5. Re-run `npm run balance`; bring every nation between 45% and 55% where the sample allows (Russia 59%, USA 40% before), with small honest changes to numbers, not hidden bonuses. Campaign missions stay winnable (rerun the check that plays them).

## Loop 110: the picture from above (owns `game3d/`, `iso.ts` labels and the command-view part of `GameCanvas.tsx`)
1. **Size:** units read larger when zoomed out (gentle scale by height, exact on the ground, no pop between views, picking and rings agree). The default command height and pitch frame a fight better. A double press on an alert, or `Space`, flies to a framing of the whole fight.
2. **Clarity:** trees fade or thin around soldiers and under the cursor; silhouettes stand out from the ground in noon, dusk, night, snow and desert; own, allied and enemy sides are told apart at once, without relying on colour alone; health bars only when hurt or selected.
3. **Drama:** muzzle light on the ground, tracers with weight, shells that kick up earth, burning hulls and smoke columns that mark where a battle is from far away, scorched ground that stays, distant thunder. Important hits win over noise when much happens.
4. **In the seat:** show who is aiming at you and where cover is, lightly, using what the simulation already tells; prepare for the warning Loop 109 adds.
Compare the same scripted fight before and after, at 1440x810, 1920x1080 and 390x844.

## Loop 111: join and tune
Both halves together: play whole matches at three levels in the browser from the command view and from a seat. Tune until numbers and pictures agree. Balance, campaign, frame rate and memory again.

## Loop 112: judge and fix
Blind critics compare with `playable-loop-108`; a fixer resolves every blocker and major.
