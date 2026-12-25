# Frontline Command: developer guide

How the code is organised, the rules that keep lockstep multiplayer in sync, and what to run before you finish
a change. Start with the [README](../README.md) for setup; the [docs index](README.md) lists every document.

## 1. Architecture

| Path | What lives there | Rules |
|---|---|---|
| `src/engine` | The deterministic simulation (`Simulation.ts`), pathfinding, the lockstep loop, the skirmish host and the AI (`ai/AIController.ts`, `ai/LocalAIDriver.ts`) | Pure TypeScript: never imports `react` or `next`. |
| `src/config` | Data: countries, partner grants, blocs, units, structures, support powers, roles and duties, AI tables, veterancy, maps | Country stats and traits live only here. The simulation never branches on a country name. |
| `src/shared` | Wire types and constants shared by the client and the relay (`types.ts`), roles (`roles.ts`), the content hash, the feed schema | Imported by both `src` and `server`. |
| `server` | The standalone WebSocket relay (`relay.ts`, started by `index.ts`), the public feed (`feed.ts`) | Never imports `react` or `next`. Deployed separately from Vercel (Fly.io or Railway). |
| `src/app` | Next.js pages: home, `/play`, `/matches`, `/profile`, `/settings`, `/skirmish`, `/lobby`, `/join/[code]`, the game at `/play/[matchId]` | React holds lobby and HUD state only, refreshed on a throttled pass (250 ms). The game is loaded with `ssr: false`. |
| `src/app/play/[matchId]/game` | The match on the client: `controller.ts` (input, selection, orders), `viewControl.ts` and `pilot.ts` (globe, command view, riding), HUD text, and `renderer.ts`, the 2D battlefield | No React. |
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
- `pacing.ts` lowers the drawing effort when frames come slowly. `BattleView.ts` is what `GameController` draws through.
- **2D fallback:** `useBattleWorld.ts` keeps the 2D canvas (`game/renderer.ts`) without WebGL2, when 3D cannot be built, or
  when the player picks 2D. The HUD and orders work on both, so try a HUD or input change in both.
- The HUD over both is built from one kit, `hud/ui.tsx`; the note at the top of `hud/hud.css` says how to build a part.
- Work on one module at a time in `/dev3d` (development only; parameters in `src/app/dev3d/params.ts`) and take pictures
  with `npm run shot`. In a match, the console has `window.__game`.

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
- **AI**: `src/config/ai.ts` holds four difficulty profiles, `easy`, `medium`, `normal` and `hard`. The AI issues
  ordinary commands through the same queue; online AI nations run on every client (LocalAIDriver) and are
  hashed in the `ai` part.

## 3. Versioning

| Constant | File | Bump when |
|---|---|---|
| `SIM_VERSION` | `src/shared/types.ts` | Simulation semantics change. Add a line to the history comment above it. |
| `SIM_CONTENT_HASH` | `src/shared/contentHash.ts` | Automatic: an FNV hash over `SIM_VERSION` and the config tables. Peers with different hashes cannot share a room (`VERSION_MISMATCH`). |
| `PROTOCOL_VERSION` | `src/shared/types.ts` | The wire format between client and relay changes. Relay and Vercel must deploy together. |
| `FEED_SCHEMA_VERSION` | `src/shared/types.ts` | The public feed gains a field. Additive only; see [feed-schema.md](feed-schema.md). |

**Golden baseline.** `src/engine/__checks__/golden.json` holds fixed-seed per-part hash sequences (3 seeds × 2
configs, ticks 0..6000). `npm run test:determinism` asserts them on every run. Legacy free-for-all and skirmish
must reproduce them exactly. Re-record (`npx tsx src/engine/__checks__/determinism.ts --record-golden`) only for
a deliberate behaviour change, and add a history note to `golden.ts` saying why.

## 4. Checks

Run all five before finishing a change:

| Command | What it covers |
|---|---|
| `npm run typecheck` | `tsc --noEmit` for the app and for `server/` (its own tsconfig). |
| `npm run lint` | ESLint (Next.js config). |
| `npm run test:determinism` | `src/engine/__checks__/determinism.ts`: the golden baseline, every map, and the engine scenario checks next to it (alliances, diplomacy, seats, roles, guardrails, online AI, partners, Iran, tone, defences, skirmish modes, maps, remnants, …). |
| `npm run test:relay` | The relay with fake sockets (`server/__checks__`), the relay client, the lobby model, the feed schema, the home globe, audio, the in-game HUD checks, the 3D modules (import rules, fog, terrain budget, models), the release preflight rules (`scripts/__checks__/release.ts`), and the docs check (`scripts/checkDocs.ts`). |
| `npm run build` | `next build` (runs `sprites:manifest` first). |

While working, `npm run check:all` runs the first four side by side, in under a minute on a laptop with nothing else to
do. It compiles the checks once (`scripts/checkBundle.ts`), keeps ESLint's result for unchanged files, and starts what took
longest last time first; `-- --times` lists every part, `-- --only=det` runs some. The first run on a fresh clone takes longer.

Four browser tests are not part of these; they need Chrome and the dev server.

`npm run balance` plays AI-vs-AI duels between every pair of nations and prints win rates and match length (a report,
not a check). Run it after changes to `src/config` or the AI: 45-55% per nation and 10-18 minutes are the aim.
With `-- --mirror` both sides are the same nation, so it shows what each starting place of a map is worth.

`npm run fights` stages equal armies, a tank driven well and badly, and AI matches, and prints how long fights last and how large
they get (a report; `bigFights` in the determinism checks holds the bounds). Run it with and without `-- --before` after
changes to `src/config/bigFights.ts`, and with and without `-- --without=finalRules` after changes to `src/config/finalRules.ts`.
`npm run standin` has a player who only follows Field orders play skirmishes at every level, and prints how many he wins and how
much money lies unused. With `-- --campaign` (or `--campaign=dry-wind,grey-channel`) he plays the operations instead, and presses
Send army where the goal is to hold buildings. Run it after changes to `src/config/campaign.ts` or to what Field orders say.

`npm run test:soak` plays three whole matches in one tab, in about five minutes. Run it after changes to the 3D
view, the results or anything that lives as long as a match.

`npm run test:long` watches the frame rate through fifteen minutes of a four-nation battle, in about four minutes. Run it after
changes to what is drawn or to `pacing.ts`; with `-- --costs` it lists what each step of Auto and each part of the picture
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
five small screens on which no button may cover another. Run it after touching how a match starts, ends or falls back to 2D, or where the battle's buttons stand (`-- --only=lost` picks a case).

`npm run test:online3d` takes just under a minute. Two real browsers and an AI nation play one 3D match through the real relay over a line with 150 to 200 ms delay
each way: they drive, shoot, one falls, one page reloads, one line is cut, an alliance forms and wins. It fails
on differing state hashes, a match slower than real time, a unit left driven, or an enemy drawn that the nation
cannot see. Run it after touching the relay, the lockstep loop, direct control or fog (`-- --shots=dir` keeps pictures).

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
  check tells you what is missing. If stats move, re-record `STATS_FINGERPRINT` in
  `src/engine/__checks__/tone.ts` with a note.
- **A map:** generate with `npm run map:generate` (commands in `src/config/maps/index.ts`), add it to
  `src/config/maps/catalog.ts` and the map table in the player guide. `maps.ts` in test:determinism checks
  reachability and fairness.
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
It never sends room codes, seat ids, tokens or addresses to the public feed.
