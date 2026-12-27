# Frontline Command

A browser real-time strategy game on a 3D Earth, with deterministic lockstep multiplayer. Two ways to play:

- **World Crisis:** the United States against Iran over a real map of the Gulf, with missiles, drones, jets, ships and neighbours to win
  over. Eight chairs run each side, from President to Intelligence; people take the ones they want, up to 16 in a match, and bots hold the rest.
- **Battle:** build a base and an army on a country's battlefield. Pick one of five superpowers (United States, China, United
  Kingdom, Russia, Iran), share it with up to three friends in separate roles, form and break alliances, or play the campaign or a skirmish
  against the AI offline.

In both you command from above or ride a unit in third or first person.

- **Players:** [docs/player-guide.md](docs/player-guide.md)
- **Developers:** [docs/developer-guide.md](docs/developer-guide.md)
- **All documents:** [docs/README.md](docs/README.md)

## Quick start

Requires Node.js 20 or later.

```bash
npm install
npm run server   # terminal 1: the WebSocket relay on ws://localhost:8080
npm run dev      # terminal 2: the Next.js app on http://localhost:3000
```

The battlefield is drawn with three.js and needs WebGL2; without it the game falls back to a 2D map.

Open http://localhost:3000. World Crisis and PLAY both start at once against bots, without a relay; Multiplayer and "Play with people" need it. To test an online match alone, start the relay with
`MIN_PLAYERS=1 npm run server`, or add an AI nation in the room. Skirmish vs AI (`/skirmish`) needs no relay at
all.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the Next.js app (development). |
| `npm run build` | Production build (runs `sprites:manifest` first through `prebuild`). |
| `npm run start` | Serve the production build. |
| `npm run server` | Start the standalone WebSocket relay (`tsx watch server/index.ts`). |
| `npm run relay:start` | Start the relay without watch mode (`tsx server/index.ts`): the command a relay host runs. |
| `npm run typecheck` | `tsc --noEmit` across the app and the server. |
| `npm run lint` | ESLint. |
| `npm run test:determinism` | Engine checks: the golden fixed-seed hashes, every map, alliances, diplomacy, roles, AI, remnants and more. |
| `npm run test:relay` | Relay checks with fake sockets, the lobby model, feed schema, homepage, audio, HUD checks and the docs check. |
| `npm run fights` | Set-piece fights without a browser: 6v6 to 20v20, a tank driven well and badly in a lasting battle, and how large the fights of AI matches get (`--before`: without `MatchConfig.bigFights`; `--without=finalRules`: without that one; `--only=fights`, `driver`, `matches` or `rides`; `--seeds=12`). A report, not a check; half a minute. |
| `npm run crisis` | Whole World Crisis matches between the two bots: who wins, how long, by what, and the cost of a tick (`--matches=200`, `--seed=121`, `--jobs=3`, `--each`; `--without=air`: what one chair is worth; `--press=air`: a newcomer who only takes the lit next step; `--check`: fail when a limit is broken, most of them from 40 matches on). `check:all` plays one shortened match. Judge balance on seeds nobody tuned on. About a quarter of a minute of processor time a match. |
| `npm run balance` | AI-vs-AI duels between every pair of nations on several maps, side by side: win rates and match length (`--maps=deu,usa`, `--seeds=1,2`, `--levels=medium,hard`, `--versus=normal,hard`, `--by-map`, `--undecided`; `--mirror`, `--duels=30`: what each starting place is worth). A report, not a check; a minute or two. |
| `npm run standin` | A player who only follows Field orders plays skirmishes without a browser: how many it wins at each level, when, and how much money lies unused (`--levels=easy,medium,normal`, `--seeds=1,2`, `--maps=deu,usa`, `--nations=iran`, `--verbose`, `--log`, `--without=finalRules`), or the campaign (`--campaign`). A report, not a check; two minutes. |
| `npm run check:all` | Typecheck, lint, test:determinism and test:relay as parallel processes: the same checks in about a minute (`--times`, `--only=det`, `--jobs=4`). One run at a time per machine; a second one queues. |
| `npm run check:commit` | Typechecks what is staged, by itself; runs before every commit. `npm run prepare` (part of `npm install`) sets that up. |
| `npm run check:for` | Names the browser tests and reports that the changed files need; `-- --run` runs them |
| `npm run pstack` | Prints pstack's skills and playbooks for the skills in `.claude/` |
| `npm run shot` | Screenshot a page in headless Chrome, e.g. `npm run shot -- '/dev3d?map=irn&view=third&t=120' out.png` (`--size=WxH`, `--wait=ms`, `--eval=js`). `/dev3d` is the 3D workbench (development only); its URL parameters are listed in `src/app/dev3d/params.ts`. |
| `npm run test:online3d` | Two headless Chromes and an AI play one online 3D match through the real relay over a slow, uneven line: drive, shoot, fall, reload, cut line, alliance, win (`--delay=150`, `--jitter=50`, `--limit=110`, `--shots=dir`). One to two minutes; not part of `check:all`. |
| `npm run test:crisis` | Three headless Chromes play one World Crisis from the menu through the real relay: two sides, one joins late, talk, a reload, one leaves and a bot takes over (`--shots=dir`, `--seconds=40`). One to two minutes; not part of `check:all`. |
| `npm run test:soak` | One tab plays three whole 3D matches on three maps at ten times the speed: an AI commands, a scripted driver rides, each is left through its results. A match still going after 20 minutes of play is called off: its enemies give up. Fails on page errors, units or drivers that get stuck, slowing frames and growing memory (`--speed=10`, `--only=deu`, `--minutes=20`, `--shots=dir`). About five minutes; not part of `check:all`. |
| `npm run test:long` | Fifteen minutes of a four-nation battle in 3D, simulated at speed and drawn at real speed for three seconds at every minute, over the player's largest army. Fails below 45 frames a second. `--costs` lists what each step of Auto and each part of the picture saves the graphics card (`--map=rus`, `--seed=7`, `--quality=high`, `--shots=dir`). About four minutes; takes both browser slots; not part of `check:all`. |
| `npm run test:play` | Whole matches in the browser at three levels, from above and from the seat of a tank driven with the keys: size of fights, how long the driver lasts and what he destroys, how it ends (`--levels=easy`, `--views=careful`, `--before`, `--shots=dir`), or two browsers against each other and an AI (`--online --rival=iran`). About 25 minutes; a report, not a check. |
| `npm run test:fight` | Pictures and numbers of one staged fight from above and from the seat: size of units, what trees hide, contrast, cost (`--out=dir`, `--only=noon,phone`, `--army=14`). About four minutes; a report, not a check. |
| `npm run test:corners` | Play the rare corners in a real browser: no WebGL2, a snowy night on low graphics, a lost graphics card, defeat and leaving while riding, and phones on which nothing may cover anything else (`--only=small`, `--shots=dir`). About two minutes, needs Chrome; not part of `check:all`. |
| `npm run test:sound` | Renders 112 s of a real battle's sound without a sound card and measures it: loudness, clipping, whether the announcer, the alerts and the siren come through the guns, the balance of music and battle, and whether the recorded sounds differ from near and far and from take to take (`--out=mix.wav`, `--loud`). About 30 seconds, needs Chrome; not part of `check:all`. It cannot say whether it sounds good: listen as well. |
| `npm run test:war-sound` | Renders one minute of a World Crisis three times without a sound card: from the war map, above a place about to be hit, and while strikes are watched. Fails when the war map is less than 8 dB quieter than the target or a siren is heard too long (`--side=1 --t=600 --seed=7`). About 25 seconds, needs Chrome; not part of `check:all`. |
| `npm run docs:check` | The docs check alone: docs match the code, links resolve, tone rules hold. |
| `npm run preflight` | Release preflight: the release rules, then typecheck, lint, test:determinism, test:relay and build in one command (`-- --static`, `-- --skip-build`, `-- --bail`, `-- --production`); see [docs/release-checklist.md](docs/release-checklist.md). |
| `npm run map:generate` | Generate a country map (see `src/config/maps/index.ts` for the commands used). |
| `npm run globe:build` | Rebuild `public/geo/globe.json` for the homepage globe (`-- --check` verifies it). |
| `npm run sprites:manifest` | Rebuild the sprite manifest. |
| `npm run prebuild` | Runs automatically before `build`. |

Before finishing any change, run `npm run typecheck`, `npm run lint`, `npm run test:determinism`,
`npm run test:relay` and `npm run build`.

## Environment variables

| Variable | Where | Default | Purpose |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_RELAY_URL` | frontend | `ws://localhost:8080` | WebSocket URL of the relay server (`/server`). |
| `NEXT_PUBLIC_SITE_URL` | frontend | Vercel production URL, else the deployment URL, else `http://localhost:3000` | Public site origin used for absolute link-preview (Open Graph / Twitter image) URLs. Set it to the canonical domain. |
| `PORT` | relay | `8080` | Port the relay listens on. |
| `MIN_PLAYERS` | relay | `2` | Nations needed to start a match, AI nations included (1 for solo testing). |
| `TRUST_PROXY` | relay | unset | `1` trusts the last `X-Forwarded-For` hop; set it only behind your own proxy. |
| `ALLOWED_ORIGINS` | relay | unset (localhost pages only) | Comma-separated site origins allowed to open a relay socket; others get 403. Set it in production. |
| `ALLOW_NO_ORIGIN` | relay | unset | `1` admits sockets without an Origin header when `ALLOWED_ORIGINS` is set (CLI clients). |

## Project rules

- `src/engine` is pure TypeScript: no React or Next.js imports, no `Math.random()` (seeded PRNG only), integer
  math and deterministic iteration order.
- The 3D view (`src/app/play/[matchId]/game3d`) only draws the simulation. Nothing it computes flows back, and it never shows
  what fog of war hides.
- React never holds unit positions, health or tick counters; it renders the lobby and a throttled HUD.
- World Crisis is one match setting, `theatre`: its data is in `src/config/theatre`, its rules in `src/engine/theatre`. Without it a match plays as before.
- Country data lives in `src/config`; the simulation never branches on a country name.
- Clients send commands, never coordinates. Bump `PROTOCOL_VERSION` for wire changes and `SIM_VERSION` for
  simulation changes (see the developer guide).

## Deploying

The app deploys to Vercel; the relay (`server/`) deploys separately (Fly.io or Railway). At every protocol bump
deploy both together. Vercel deploys need the project owner's confirmation. Before a release, run
`npm run preflight` and follow [docs/release-checklist.md](docs/release-checklist.md) (relay configuration,
environment, deploy order, browser smoke tests).
