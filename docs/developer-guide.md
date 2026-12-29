# New World Order Battlefield: developer guide

How the code is organised, the rules that keep lockstep multiplayer in sync, and what to run before you finish
a change. Start with the [README](../README.md) for setup; the [docs index](README.md) lists every document.

## 1. Architecture

| Path | What lives there | Rules |
|---|---|---|
| `src/engine` | The deterministic simulation (`Simulation.ts`), pathfinding, the lockstep loop, the skirmish host and the AI (`ai/AIController.ts`, `ai/LocalAIDriver.ts`) | Pure TypeScript: never imports `react` or `next`. |
| `src/config` | Data: World Crisis (`theatre/`), countries, partner grants, blocs, units, structures, support powers, roles and duties, AI tables, veterancy, maps | Country stats and traits live only here. The simulation never branches on a country name. |
| `src/shared` | Wire types and constants shared by the client and the relay (`types.ts`), roles (`roles.ts`), the content hash, the feed schema | Imported by both `src` and `server`. |
| `server` | The standalone WebSocket relay (`relay.ts`, started by `index.ts`), the public feed (`feed.ts`) | Never imports `react` or `next`. Deployed separately from Vercel (Fly.io or Railway). |
| `src/app` | Next.js pages: the main menu (`menu/`, with its live 3D scene in `menu/scene/`), `/play`, `/matches`, `/profile`, `/settings`, `/skirmish`, `/lobby`, `/join/[code]`, the game at `/play/[matchId]` | React holds lobby and HUD state only, refreshed on a throttled pass (250 ms). The game is loaded with `ssr: false`. |
| `src/app/play/[matchId]/game` | The match on the client: `controller.ts` (input, selection, orders), `viewControl.ts` and `pilot.ts` (globe, command view, riding), Field orders (below), HUD text, and `renderer.ts`, the 2D battlefield | No React. |
| `src/app/play/[matchId]/game3d` | The 3D battlefield, drawn with three.js (WebGL2) | See "The 3D battlefield" below. |
| `src/lib` | Framework-free client helpers: relay client, feed client, profile, history, skirmish planning (`skirmish.ts`) | |

**Networking model: deterministic lockstep.** Clients send commands (`MOVE`, `BUILD_STRUCTURE`,
`PROPOSE_ALLIANCE`, …) stamped with a tick; the relay orders them (`compareCommands`) and broadcasts each tick's
batch; every client steps the same simulation. No unit positions ever cross the wire. Every 100 ticks each
client hashes its state in parts (`STATE_HASH_PARTS`: core, players, zones, entities, ore, diplomacy, derived,
and ai when there are online AI seats) and acks it; the relay names the parts that diverged and sends `DESYNC`
to the outlier.

**Determinism rules** for anything under `src/engine` (and config the engine reads):
- no `Math.random()`: use the seeded PRNG (Mulberry32) from the match seed;
- integer or fixed-point math for anything that is simulated or hashed; no float physics;
- deterministic iteration order: arrays and index order, never `Map`/`Set` iteration in hashed paths;
- no wall-clock time; everything is measured in ticks (`TICK_RATE_HZ` = 20).

### The 3D battlefield

`game3d/` is a renderer of the simulation and nothing more: no camera, height or float value reaches `src/engine`, only
commands do. The full contract, with the drawing budget, is [loops/00-contract.md](loops/00-contract.md).

- `World3D.ts` owns the renderer, scene, camera and post chain and runs seven modules: `terrain/`, `structures/`, `units/`,
  `camera/`, `sky/`, `globe/` and `fx/`. Each implements `update(frame)` and `dispose()` from `contract.ts`. A module that
  throws is switched off and the others carry on.
- Modules never import each other or the game's own code; `game3d/__checks__/imports.ts` fails if one does.
- `frame.ts` turns the match into the `Frame` that modules read, and is the one place that applies fog of war. Never read
  `SimState` around it, or hidden enemies show.
- `heightAt(x, z)` from the terrain is the only source of ground height. 1 unit is 1 tile, X east, Z south, Y up.
- `drawnAt.ts` is the only source of how high a unit is drawn, for aim, bars, marks, shots and sounds alike. What flies at a
  height of its own gets it in `flightUp` there; the lint rule `frontline/flight-height` refuses a number elsewhere.
- `pacing.ts` lowers the drawing effort when frames come slowly. `BattleView.ts` is what `GameController` draws through.
- **2D fallback:** `useBattleWorld.ts` keeps the 2D canvas (`game/renderer.ts`) without WebGL2, when 3D cannot be built, or
  when the player picks 2D. The HUD and orders work on both, so try a HUD or input change in both.
- The HUD over both is built from one kit, `hud/ui.tsx`; the note at the top of `hud/hud.css` says how to build a part.
- Work on one module at a time in `/dev3d` (development only; parameters in `src/app/dev3d/params.ts`) and take pictures
  with `npm run shot`. In a match, the console has `window.__game`.

### World Crisis

A mode of its own, switched on by one match setting: `MatchConfig.theatre`. Without it none of its rules apply. The design, kept in step with the
code, is [theatre-design.md](theatre-design.md); the chairs, weapons and aims for players are in the [player guide](player-guide.md#8-world-crisis).

| Path | What lives there |
|---|---|
| `src/config/theatre/` | All numbers and data: `chairs.ts`, `rules.ts` (money, will, aims, peace), `weapons.ts`, `forces.ts`, `states.ts` (neighbours, their offers), `ops.ts` (raids, spies, free decisions), and `gulf.ts`, the one theatre: sides, sites, states, lanes, reserves. `match.ts` builds the config for the relay and for solo play |
| `src/engine/theatre/` | The rules: `Theatre.ts` runs them; `flights.ts`, `airDefence.ts`, `sight.ts`, `aims.ts`, `states.ts`, `ops.ts`, `money.ts` and others. `view.ts` is what one side may know |
| `src/engine/ai/cabinet/` | The bots, one small program per chair. One bot seat per side holds every chair no person holds, so a handover only moves a role bit |
| `play/[matchId]/game/theatre/` | The screens' logic, without React: `desk.ts` (one person's desk), `decks.ts` (all cards in one table), `nextStep.ts` and `steady.ts` (the lit step), `panels.ts`, `strikes.ts` and `toll.ts` (what became of strikes, what a loss cost), `lines.ts` (what bots say), `report.ts` |
| `play/[matchId]/hud/crisis/` | The React parts that draw them |
| `game3d/crisis.ts`, `crisisSound.ts`, `globe/crisis.ts`, `fx/flights.ts`; `game/strikeView.ts` | What the picture and the sound may know, the war map, what flies, and the camera that watches a strike |
| `server/crisis.ts` | What a crisis room does differently: 16 people, joining a running match, slow and broken lines, votes |

- **Never read around `sim.theatreView(side)`.** Bots, screens, picture and sound all read it, so that nobody sees a hidden launcher.
- A rule number belongs in `src/config/theatre`, and every text that quotes one is built from it.
- **A card:** a row in `CHAIR_DECKS` (`decks.ts`). It says itself why it is off; ask the engine (`refusal`) instead of repeating a rule.
- **The lit step** must be something the match accepts now, or be marked as waiting. `game/theatre/__checks__/desk.ts` goes through both.
- **Another theatre** is a file like `gulf.ts`, a map from `scripts/generateTheatreMap.ts` and pictures from `scripts/buildMapGeo.ts`. `proving`, a small test field that players are never offered, goes the same way.
- **To see it:** `/dev3d?theatre=gulf&war=1&t=300` (the bots fight; `side=1` for Iran) or `&staged=1` (flights, mines and lost crews on a timetable).
- **One bad line must not stop fifteen others.** The relay hands the chairs of a lost connection to the bots after 3 s, of a silent page after 5 s, and of a page that
  kept the others waiting for more than 4 of the last 20 seconds. The page keeps watching and plays again once it keeps pace. From the third break on it waits longer each time.

### Field orders and the driver's seat

Advice is client code. It reads the simulation, respects fog, and acts only through ordinary commands; the engine and the AI never read it.

| File in `play/[matchId]` | What it decides |
|---|---|
| `FieldOrders.tsx` | The line on screen, the list behind it and the buttons, at most one of them bright. Riders get the same order on the B key |
| `game/hudText.ts` | The strength advised for each level (`READY_STRENGTH`), and when an attack is being lost (`losingFight`) |
| `game/armyAdvice.ts`, `src/config/leadUnits.ts` | What to train next, and each nation's lead unit and plan |
| `game/assault.ts` | The march of an attack from line to line, and who joins it late |
| `game/attackPower.ts`, `game/sideAim.ts` | The support power that helps an attack now; the party sent to a map event |
| `game/wayOut.ts` | What to cancel or sell when broke |
| `game/selfDrive.ts`, `game/squad.ts`, `game/rideChoice.ts` | R, the squad, and which unit V takes |

`ordersLine.ts` in `game/__checks__` goes through thousands of states of the line: with money and a producer there is always something to press.
`npm run test:corners -- --only=words,desk` lays out every line of every nation in a real browser, on phones and on a desktop: no word is cut, split or covered. Its states are in `scripts/orderLines.ts`.
`npm run standin` plays whole battles by pressing only what the line shows, so run it after a change to any of these.

## 2. Nations, seats, roles and alliances (engine model)

The full design is [superpowers-design.md](superpowers-design.md); the step-by-step record is
[superpowers-backlog.md](superpowers-backlog.md). In short:
- A **nation** (`PlayerState`) owns entities, credits, power and fog. `MatchConfig.players` lists nations
  (online ids `n-<country>`; skirmish keeps `human` and `ai-N`).
- A **seat** is one human socket or one AI controller. `MatchConfig.seats` is optional; a nation without a valid
  seat gets an implicit all-roles seat, so legacy configs hash exactly as before.
- **Roles** (`src/shared/roles.ts`): President 1, Premier 2, Mining Command 4, Chief of Defence 8.
  `COMMAND_ROLE_MASK` is the coarse gate (relay and sim); unit and structure duties (`src/config/roles.ts`)
  are the fine per-entity rule.
- **Alliances**: `allianceId` per nation; `isAllied`, `isHostile` (asymmetric during a leave notice) and
  `sharesVision` on `Simulation`. Diplomacy constants live in `src/engine/constants.ts`.
- **Victory**: a nation is defeated when it has no structure, armed unit or MCV. Remnant surrender
  (SIM_VERSION 31/33): a nation without structures surrenders `REMNANT_SURRENDER_TICKS` (900 ticks, 45 s) after
  losing its last one, or `MCV_SURRENDER_TICKS` (2400, 2 min) while it still has an MCV; deploying stops the
  clock. The match ends when every live nation shares one alliance; `winnerMask` includes defeated members.
- **Skirmish modes** (`src/lib/skirmish.ts`, `planSkirmish`): `ffa` (the default, builds the legacy config byte
  for byte), `open`, `balanced`, `blocs`, `locked`. Online rooms use `RoomSettings.diplomacy`: `off` (default),
  `open`, `blocs`, `locked`.
- **Starting places**: a map's `spawns`, or its `starts` in matches with `finalRules` (Brazil, China, Japan, Russia, United Kingdom, World War), where two equal
  nations win about as often from either of the first two. The relay draws which of them a room's first nation takes, and swaps
  them when two nations regroup after a match. World War has `manyStarts` too, for three nations or more.
- **AI**: `src/config/ai.ts` holds four difficulty profiles, `easy`, `medium`, `normal` and `hard`, once for each generation of rules;
  `aiProfiles` picks the table, and new matches play by `FINAL_AI_DIFFICULTIES`. The AI issues
  ordinary commands through the same queue; online AI nations run on every client (LocalAIDriver) and are
  hashed in the `ai` part.

## 3. Versioning

| Constant | File | Bump when |
|---|---|---|
| `SIM_VERSION` | `src/shared/types.ts` | Simulation semantics change. Add a line to the history comment above it. |
| `SIM_CONTENT_HASH` | `src/shared/contentHash.ts` | Automatic: an FNV hash over `SIM_VERSION` and the config tables. Peers with different hashes cannot share a room (`VERSION_MISMATCH`). |
| `PROTOCOL_VERSION` | `src/shared/types.ts` | The wire format between client and relay changes. Relay and Vercel must deploy together. |
| `FEED_SCHEMA_VERSION` | `src/shared/types.ts` | The public feed gains a field. Additive only; see [feed-schema.md](feed-schema.md). |

**Match settings.** A rule change never alters an old match: it goes behind an optional field of `MatchConfig`, absent = as before, and its numbers
go into a file of their own in `src/config`. Every new battle spreads `NEW_BATTLE` (`countries.ts`), the one place where a setting is
switched on: `airlift`, `raids`, `navies`, `steadyWar`, `longGuns`, `spacing`, `lastingOre`, `bigFights` (`bigFights.ts`), `finalRules` (`finalRules.ts`: gunners who need
time to find a driver's range, road speed, the long war; the nations' present bonuses, even starting places and AI levels depend on it too), `nativeArms`
(`src/config/arsenal`: each nation's own weapons) and `drones` (FPV drones; still off, so `--with=drones` and `/dev3d?drones=1`). A new setting does not compile until it is decided there, and ESLint (`frontline/new-battle`) refuses a config that leaves
`NEW_BATTLE` out. `mapEvents` is the host's choice. A battle that has begun keeps its config, also when it is reloaded or rejoined. World Crisis has `theatre` instead and builds its
config in one place, `src/config/theatre/match.ts`: both sides have the common weapons there, but for the pairs of `SIDE_NUMBERS` (`config/theatre/forces.ts`); its FPV drones follow `drones` too, with numbers of their own (`config/theatre/drones.ts`). A setting that changes what a nation builds
is also named in `TECH_RULES` (`countries.ts`); menus show `playedTree`. To see what one changes: `npm run balance -- --without=nativeArms`, `npm run standin -- --without=nativeArms`,
`/dev3d?arms=0`; one that is still off: `--with=`. Hash new state only when it is set.

**Golden baseline.** `src/engine/__checks__/golden.json` holds fixed-seed per-part hash sequences (3 seeds × 2
configs, ticks 0..6000). `npm run test:determinism` asserts them on every run. Legacy free-for-all and skirmish
must reproduce them exactly. World Crisis is held by a recorded match of its own, `theatreGolden.json`, read by `theatreSeats.ts`. Re-record `golden.json` (`npx tsx src/engine/__checks__/determinism.ts --record-golden`) only for
a deliberate behaviour change, and add a history note to `golden.ts` saying why.

## 4. Checks

Run all five before finishing a change:

| Command | What it covers |
|---|---|
| `npm run typecheck` | `tsc --noEmit` for the app and for `server/` (its own tsconfig). |
| `npm run lint` | ESLint (Next.js config). |
| `npm run test:determinism` | `src/engine/__checks__/determinism.ts`: the golden baseline, every map, and the engine scenario checks next to it (alliances, diplomacy, seats, roles, guardrails, online AI, partners, Iran, tone, defences, skirmish modes, maps, remnants, World Crisis (`theatre*.ts`), …). |
| `npm run test:relay` | The relay with fake sockets (`server/__checks__`), the relay client, the lobby model, the feed schema, the home globe, audio, the in-game HUD checks, the 3D modules (import rules, fog, terrain budget, models), the release preflight rules (`scripts/__checks__/release.ts`), and the docs check (`scripts/checkDocs.ts`). A new check needs no registration: every file in a `__checks__` folder runs unless another check imports it or it has an npm script of its own (`scripts/checkList.ts`). |
| `npm run build` | `next build` (runs `sprites:manifest` first). |

While working, `npm run check:all` runs the first four side by side, in about a minute on a laptop with nothing else to
do. It compiles the checks once (`scripts/checkBundle.ts`), keeps ESLint's result for unchanged files, and starts what took
longest last time first; `-- --times` lists every part, `-- --only=det` runs some. The first run on a fresh clone takes longer.

Before every commit `.githooks/pre-commit` runs `npm run check:commit`: the files being committed are typechecked by themselves, in ten
seconds on a quiet machine and up to forty on a busy one (at once when no code is staged), so a file left out or a line of somebody's unfinished work does not reach the branch. `npm install` sets the hook up.
GitHub runs `check:all` and the build on every push (`.github/workflows/check.yml`).

`npm run check:for` names which of the reports and browser tests below the changed files need (`scripts/checksFor.ts`), and with `-- --run` runs the short ones.
Claude Code finds its skills and agents for this project in `.claude/`: `/fix`, `/feature`, `/faster`, `/balance`, `/work`, `/verify` and `/break-it`.

The reports and browser tests below are not part of these. The browser tests (`test:online3d`, `test:crisis`, `test:soak`, `test:long`, `test:corners`, `test:menus`, `test:sound`, `test:war-sound`, and the reports `test:play` and
`test:fight`) need Chrome, and start the dev server when it is not running. It stands on port 3100, or on `DEV_PORT`: in a worktree run
`DEV_PORT=3417 npm run test:corners`, with any free port, so that your own code is tested. A server that serves another folder is refused.

`npm run balance` plays AI-vs-AI duels between every pair of nations and prints win rates and match length (a report,
not a check). Run it after changes to `src/config` or the AI: 45-55% per nation, 65-75% for a level against the one below (`-- --versus=normal,hard`) and 10-18 minutes are the aim.
With `-- --mirror` both sides are the same nation, so it shows what each starting place of a map is worth. It plays one duel to a seed (`--duels=30`): the seed
decides much of who wins, so more duels of one seed say little.

`npm run crisis` plays whole World Crisis matches between the two bots, without a browser. Run it after any change to `src/config/theatre`, `src/engine/theatre` or the
cabinet's bots: `-- --matches=200 --seed=<a new one> --check`. The aim is 45-55% for each side and a median of 15 to 25 minutes. 200 matches are only sure to about
7 points, and a seed that was used for tuning flatters: judge on one nobody has used. The balance is delicate, one missile boat more has moved it by 20 points.
`-- --without=navy` tells what a chair is worth, and `-- --press=navy` plays it as somebody who only takes the lit step: run that after changes to `nextStep.ts`.

`npm run fights` stages equal armies, a tank driven well and badly, and AI matches, and prints how long fights last and how large
they get (a report; `bigFights` in the determinism checks holds the bounds). Run it with and without `-- --before` after
changes to `src/config/bigFights.ts`, and with and without `-- --without=finalRules` after changes to `src/config/finalRules.ts`.
`npm run standin` has a player who only follows Field orders play skirmishes at every level, and prints how many he wins and how
much money lies unused. With `-- --campaign` (or `--campaign=dry-wind,grey-channel`) he plays the operations instead, and presses
Send army where the goal is to hold buildings; `--levels=easy,medium,normal` plays them at every level the campaign offers. Run it after changes to `src/config/campaign.ts` or to what Field orders say. The aim at Regular is 45-65%; he wins far more (see
[loops/README.md](loops/README.md)). Compare runs on the same seeds, and expect 40 battles to swing by several wins.

`npm run test:soak` plays three whole matches in one tab, in about five minutes. Run it after changes to the 3D
view, the results or anything that lives as long as a match.

`npm run test:long` watches the frame rate through fifteen minutes of a four-nation battle, in about four minutes. It also
fails when a drawing program is built after the loading screen, as each may stop the picture: a mesh that first appears in
battle needs a hidden sample in the scene from the start (`warmup.ts`, `fx/prizes.ts`). Run it after changes to what is drawn or
to `pacing.ts`; with `-- --costs` it lists what each step of Auto and each part of the picture
saves. It waits until no other browser test runs, but other programs that use the graphics card still count against it.

`npm run test:fight` stages the same fight in the command view at three screen sizes, at dusk, at night, in snow and in the
desert, and prints how large units are, how much of them trees hide, how far they stand out and what the picture costs
(`-- --out=dir` keeps the pictures; `-- --only=upright` shows it from the seat on an upright phone). Run it before and after changes to how a battle looks from above.

`npm run test:play` plays whole matches at Recruit, Regular and Seasoned, from above (Space to every large fight) and from the seat of
a tank driven with the keys, in about 25 minutes, and prints the size of the fights, each ride's length and kills, and the result. Run
it after changes to the rules of a fight or to an AI level; `-- --before` plays by the rules before bigger fights, `-- --shots=dir` keeps
pictures. `-- --online --country=usa --rival=iran --enemy=china` plays the match in two browsers through a relay of its own, at real
speed over a slow line, and fails if the two games differ or one shows what fog hides. The driver is a script: compare his numbers with each other, not with a person's.

`npm run test:corners` plays the corners that ordinary play seldom reaches, in about two minutes: no WebGL2, a snowy night
on low graphics with reduced motion, a graphics card lost while loading and on a unit, the nation's fall on a unit, leaving from one, and
five small screens on which no button may cover another. FPV drones are sent and suffered
there too, by mouse, finger, gamepad and in 2D. Run it after touching how a match starts, ends or falls back to 2D, or where the battle's buttons stand (`-- --only=lost` picks a case).

`npm run test:menus` goes through the menus at a desktop and at phone sizes: what is in sight, what "More below" hides, whether a button
shows that it is pressed, how often a setting sounds, whether the first picture is that of the live scene, and what stands on the loading screen. `--only=press,sound` runs parts of it.

`npm run test:online3d` takes one to two minutes. Two real browsers and an AI nation play one 3D match through the real relay over a line with 150 to 200 ms delay
each way: they drive, shoot, one falls, one page reloads, one line is cut, an alliance forms and wins. It fails
on differing state hashes, a match slower than real time, a unit left driven, or an enemy drawn that the nation
cannot see. Run it after touching the relay, the lockstep loop, direct control or fog (`-- --shots=dir` keeps pictures).

`npm run test:crisis` takes one to two minutes. Three browsers go through the menu into one World Crisis: two sides, one joins late, one reloads, one leaves and a bot
takes over. It fails on differing hashes, a chair that takes no orders, words that do not arrive or reach the enemy, a slow match or a page error. Run it after touching the relay, seats, chat or the crisis screens.

`npm run test:sound` and `npm run test:war-sound` render a battle's and a World Crisis's sound without a sound card and measure it, in about half a minute each. The second fails when the war map
is not clearly quieter than the place of a strike, or a siren is heard too long. Neither can say whether it sounds good.

`npm run docs:check` runs the docs check alone. It fails when a document drifts from the code: a nation, mode,
difficulty, map, role, key or timing missing from the player guide; a trait missing from the fact sheet; an npm
script missing from the README; a broken relative link; or wording that breaks the tone rules (real politicians'
names, religion or ethnicity, villain framing).

`npm run preflight` runs the release rules (`scripts/releaseChecks.ts`: audio starts muted, a history line for
the current `SIM_VERSION`, a non-watch `relay:start`, the release record in
[release-checklist.md](release-checklist.md)) and then all five checks, and prints a summary with each exit code.
Before a release, follow that checklist.

## 5. Common changes

- **A country trait or unit:** edit `src/config/countries.ts`. The content hash changes by itself. Update
  [country-facts.md](country-facts.md) and the nations table in [player-guide.md](player-guide.md); the docs
  check tells you what is missing. Its lead unit and plan are in
  `src/config/leadUnits.ts`; copy changed words into the guide's table by hand (the docs check compares them). If stats move, re-record `STATS_FINGERPRINT` in
  `src/engine/__checks__/tone.ts` with a note.
- **FPV drones** (`drones`): every number is in `src/config/arsenal/drones.ts`, every rule of a flight in `src/engine/drones.ts`; a team's launch is an ordinary attack (`WeaponDefinition.sends`, `Simulation.launchDrones`).
  A drone is a unit in the layer `air` with `Entity.flight`; only a `droneGun` hits it, so ask `mayHit(weapon, target)` (`src/config/reach.ts`), never the layer. What a player or the AI is told before a launch comes from
  `Simulation.droneForecast`, which knows only what that nation knows. `drones.ts` in `__checks__` keeps the rules; `droneArrival.ts` says how many arrive beside which escort: change a gun and look there first.
  What a person sees and is told from above is in `game/droneDesk.ts` (words, which team answers, the button, the warning; its `DroneWatch` is stepped every tick, as a drone whose flight is over is there for one
  tick only) and `game/droneMarks.ts` (rings and marks, over 3D and 2D alike). A flight's end reaches both pictures as `RenderInput.droneFx`; `firedOf` answers null for a launch, or a rocket would cross the map. A drone in the
  air is not picked, selected or counted as army (`pick`, `mayCommandUnit`).
  Flown by hand they are in `game/dronePilot.ts` (from the press at the team to the view from above; it shows the drone where the input just sent will have it, by the simulation's own `stepFlight`), owned by `ViewControl.sortie`;
  the camera's height, lens and lean are in `game3d/camera/fpv.ts`, everything written over the picture in `game/goggles.ts`. One press is one drone: only `DronePilot.press()` sends a launch, and it waits for the simulation's answer.
  Why a flight ended is told by `endWords` alone, to the pilot and on the map; `DroneWatch.tally` counts launches, hits and drones shot down for the report. Every drone's mark is in `taken`, so a new label on the map goes through `keepOut.ts` or it hides one.
  How a computer player uses them is in `src/engine/ai/DroneForce.ts`, its numbers in `src/config/ai.ts` (`AI_DRONES`). `npx tsx src/engine/__checks__/droneMatches.ts --table --seed=<a new one> --jobs=3` plays about 3,400 whole matches
  and prints everything that must come out beside its bounds: losses by worth and by number, what a launch and a team bring back, arrival, dead teams, who wins with drones against without, and what the switch does to
  each nation. `--play=both,one,nations`, `--levels=` and `--matches=` take a part of it; `--why` says how teams die and drones miss. Tune on some seeds, judge on others. `droneWorth.ts` keeps what equal money and one
  launch do; `droneAi.ts` keeps the rules of the orders. `droneAbuse.ts` keeps what tricks do not bring, and `droneHand.ts` in
  `game/__checks__` lets a stand-in fly every launch by hand in whole battles (its flags are in its head). The one Field order about the first enemy drone is `game/droneLesson.ts`.
- **A nation's own weapon** (`nativeArms`): `russia` is the example. Its name, numbers, `trait` and `plural` go into the nation's file in `src/config/arsenal`, its sound, shot and
  silhouette into the nation's block in the file of its slot in `src/app/arsenal` (`foot`, `tracks`, `wheels`, `guards`, `air`, `sea`), where whatever is left out stays common; `at` is a second gun
  against one class of target, `every` gives it only one shot in so many. A `report` takes a sound and its rate, a dry end (`cutS`), what follows it (`then`), and with `each` one take for every round of the `shot`: picture and sound share
  its rhythm (`rhythmOf`). A `salvo` has as many rockets as the model has muzzles. `voices.ts` beside `arms.ts` fails when two nations sound or fire alike in a slot; `npm run test:sound -- --arms` measures how far apart they are. A nation has all of its armed units or none; its `air_guard` is laid over `airGuard.ts` last, so its numbers are final. `src/engine/__checks__/arsenal.ts` computes every claim of a card ("Cheapest") and names a row that breaks a rule. Judge it in whole matches:
  `npm run balance -- --levels=easy,medium,normal`, 45-55% for each nation; even fights of one slot (`npm run fights -- --only=slots`) do not make even matches, but none should be won more than about 80% of the time.
  `src/app/arsenal/__checks__/arms.ts` names a row for something that does not exist and words that do not fit the card.
  Its drone, its Drone Team and what each of its vehicles has against drones are rows of `DRONE_ROWS` and `OWN_GUNS` in `src/config/arsenal/drones.ts`; a nation without a row has the common ones. Their icons are in `src/app/arsenal/drones.tsx`.
  Its special weapon, its calls for support and the missile battery of its base have their looks and sounds in `src/app/arsenal/calls.ts`, by the id of the power, never their numbers; `calls.ts` in `__checks__` fails when one is missing or alike,
  when a blow falls outside the circle, or when what is seen and what is heard differ. To see one: `/dev3d?module=fx,terrain&scene=russia.airstrike`.
  The names of both are in the nation's file in `src/config/arsenal` (`structures`, `superweapon`: words, no numbers). The battery's shape is in `game3d/structures/modelsBattery.ts`, one muzzle to a tube; the launch site keeps
  that of everybody unless `OWN_MECHANISMS` in `silo.ts` has another, as many leaving as fall. `batteries.ts` in `__checks__` fails when two batteries look alike from above. To see them: `/dev3d?module=structures&scene=batteries`, `scene=ownLaunches`.
  To see the card: `/dev3d?cards=1`, with the longest words `/dev3d?cards=longest`, the Drone Team with `drones=1`; `__cardFaults()` in the console says what is cut off.
- **A map:** generate with `npm run map:generate` (commands in `src/config/maps/index.ts`), add it to
  `src/config/maps/catalog.ts` and the map table in the player guide. `maps.ts` in test:determinism checks
  reachability and fairness, of `starts` and `manyStarts` as well. Measure the first two places with `npm run balance -- --mirror --maps=<id>`.
- **World Crisis:** see "World Crisis" in section 1. Bump `SIM_VERSION`, run `npm run crisis` on a new seed, and correct [theatre-design.md](theatre-design.md) in the same commit.
- **A map event:** numbers in `src/config/mapEvents.ts`, rules in `src/engine/mapEvents.ts` (own random stream; hashed only
  when `MatchConfig.mapEvents` is set), picture in `game3d/fx/prizes.ts`. To see one: `/dev3d?events=1`, then
  `__battle.sim.mapEvents.announce('convoy')` in the console.
- **The homepage globe:** `npm run globe:build` rebuilds `public/geo/globe.json`, and for the 3D Earth `public/geo/nations.json` (borders) and `public/geo/names.json` (country names; `-- --check` verifies all three).
- **Sprites:** `npm run sprites:manifest` rebuilds the sprite manifest (also run by `prebuild`).
- **Audio:** assets and prompts are documented in [audio.md](audio.md); defaults live in
  `src/app/audio/settings.ts`.
- **Wire changes:** bump `PROTOCOL_VERSION`, add a `test:relay` case, and deploy the relay and Vercel together.

## 6. Running the relay

`npm run server` starts the relay with `tsx watch` on `PORT` (default 8080); `npm run relay:start` runs it
without watch mode, as a relay host should (deploy settings: [release-checklist.md](release-checklist.md)).
Environment variables:

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8080` | Listening port. |
| `MIN_PLAYERS` | `2` | Nations needed to start a match (AI nations count); `1` for solo testing. |
| `TRUST_PROXY` | unset | `1` trusts the last `X-Forwarded-For` hop (only behind your own proxy). |
| `FLY_APP_NAME` | set by Fly.io | Trusts `fly-client-ip` (Fly's proxy overwrites it). |
| `ALLOWED_ORIGINS` | unset | Comma-separated page origins allowed to open a socket (`*` within one host label); others get 403. Unset: any `http://localhost` / `127.0.0.1` port and no-Origin clients (`server/origin.ts`). |
| `ALLOW_NO_ORIGIN` | unset | With `ALLOWED_ORIGINS` set, `1` also admits upgrades without an Origin header (CLI and test clients). |

The relay keys KICK bans and the public listing's per-host cap on the client address (`server/address.ts`).
World Crisis rooms have rules of their own (`server/crisis.ts`, section 1). Words of slurs and threats are starred out in chat and names in every room (`server/wordFilter.ts`); muting is done in the client.
It never sends room codes, seat ids, tokens or addresses to the public feed.
