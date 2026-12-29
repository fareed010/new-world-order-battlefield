# Menu and pages

The first thing a player sees: a living 3D scene, one big choice, and the pages behind it.

## Sub-features

- `menu-start`: the title waits for any key, then shows the ways to play.
- `menu-names`: **Quick battle** is against the AI, **Find players** is online; without a relay the bar of Multiplayer is Quick battle.
- `menu-choices`: the nation inside Campaign, the level under Nation, Battlefield. Both are still there after a reload.
- `menu-pages`: multiplayer, matches, profile and settings.
- `menu-answers`: every button shows that it is pressed, a changed setting is heard once, and nothing is hidden without "More below".
- `menu-loading`: from the press of a battle until it is there: the place, who fights whom, what wins, a tip, and a bar that only rises.

## How to get to it (user POV)

- Open `/` and press any key. Add `#crisis` or `#multiplayer` to open that panel at once.
- `/play`, `/matches`, `/profile` and `/settings` also open on their own.

## Driving it with shot

- **Start.** `npm run shot -- / OUT.png --do=key:Enter --do='see:Quick battle'`. The list of ways to play is there.
- **Phone.** The same with `--size=390x844 --touch`. Nothing is cut off.
- **Large screen.** The same with `--size=2560x1440` and `/#nation`: the panel takes about as much of the width as at 1440x900.
- **Pages.** `npm run shot -- /play OUT.png`, and so on. No console errors.
- **All of it measured.** `npm run test:menus`, or one part of it: `npm run test:menus -- --only=loading --shots=DIR`. The parts are `settings`, `hint`, `nation`, `press`, `sound`, `stills`, `loading` and `online`. `stills` fails when the first picture is no longer that of the live scene: `npx tsx scripts/menuStills.ts` takes it anew.
- **The scene alone.** `npm run shot -- '/menu/scene?nation=usa&posed=1' OUT.png`.

## Gotchas

- Sound is off until the player turns it on.
- Without a relay, `/matches` and `/play` say that nobody can be reached. That is right.
