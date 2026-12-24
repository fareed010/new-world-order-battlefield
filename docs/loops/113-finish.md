# Loops 113-120: finish the game

The owner asked for everything still open to be finished without further questions. This is the whole list. `00-contract.md`, `105-battle-hud.md` and the rules of
`109-bigger-fights.md` hold: measure before and after with the same script, integers only, rule changes behind one new `MatchConfig.finalRules` setting that every new match carries, older
configs replay exactly, 60 fps, nothing leaks through fog. Say plainly what missed its target.

## Loop 113: rules and pace (owns `src/engine`, `src/config`, `src/shared`, their checks)
1. **Decided matches end.** Fewer than 15% of Regular and Seasoned mirror duels pass 20 minutes and almost none are undecided at 30. A side that is clearly beaten collapses, gives up or is finished quickly; a comeback stays
   possible while a side still has an economy. Honest means only, visible to the player.
2. **Regular is a fair step.** A stand-in who only follows Field orders wins about 95% on Recruit, 45-65% on Regular, and clearly less on Seasoned; each level beats the one below 65-75% of the time. Field orders teach what Regular needs (scouting, defences,
   mixed armies, when not to attack). Recruit's money no longer piles up unused: orders suggest useful spending.
3. **First seconds in a seat.** At Recruit and Regular a careless new driver's median life after the first shot is at least 15-20 s, by means a player can see and learn from. Standing still or charging a base alone still loses. Check why careful life in the staged 12v12 fell
   from 652 s to 369 s, and why whole matches gained less than threefold (98 to 176 s). Fair between people online.
4. **Balance.** All five nations within 45-55% at both Regular and Seasoned with at least 400 duels per level on seeds not used for tuning; look for the cause of Russia and the USA changing places between levels.
5. Long empty trips: shorten the time from choosing a unit to being in a fight when Airlift is not ready.
6. Campaign winnable at each level by the stand-in; Dry Wind at easy level and the star of Lantern Strait can be earned.

## Loop 114: five nations, five armies (owns `game3d/units/`, `game3d/structures/`)
1. Each playable nation gets its own light tank, main battle tank silhouette and infantry kit: distinct hull, turret, gun, stowage and camouflage, recognisable from the command view and convincing up close. Inspired by real design traditions, with no real names,
   insignia or brands. Partners may share by bloc. Same footprint, muzzle and ring data so nothing in the rules moves. The main menu shows them; recapture the stills.
2. The first-person rifle and hands look like a modern game's. No floating crates, no hulls through each other, no wheels off the ground.
3. Budgets of the contract hold with all five nations in one battle.

## Loop 115: the screen and the camera (owns `hud/`, `GameCanvas.tsx`, `camera/`, `iso.ts`, `src/app/menu`, results)
1. `Space` always shows the largest current fight that involves the player: worst case at least half of it in view at every level, measured with `test:play` after confirming the probe follows the same fight.
2. The riding HUD grows at 1920x1080 and above like the command view. Locked powers on sideways phones say what they need without a tap. The 2D fallback lists only controls that work there. The remaining minors of loops 108 and 112 (globe funds strip, power names at 200% zoom,
   the lost-units count that climbs to 80, damage numbers piling up, left-handed layout, 720x405, windows from 2400x1250).
3. Phones that can carry it get the live menu scene in a light form; others keep the still.
4. Safari and Firefox: use playwright's WebKit and Firefox if they are already installed on this machine, else review the code for features they lack and guard them; say which it was.

## Loop 116: join
Whole matches at each level with each nation, from above, from a seat and online with two browsers. Tune until numbers and pictures agree.

## Loops 117-120: judge and fix, repeated
Blind critics, then a fixer, until no critic reports a blocker or major, at most three rounds. Then bring README, player guide, developer guide, release checklist and `docs/loops/README.md` up to date with final numbers and what remains.
