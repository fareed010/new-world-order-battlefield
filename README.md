# New World Order Battlefield

**A real-time strategy game in your browser, on a real 3D Earth.** Command the war from above, or jump into a tank and drive it yourself. Play alone, or share one country with your friends.

![The title screen: a tank, two soldiers and a helicopter at a forward base](docs/images/title.jpg)

[![check](https://github.com/fareed010/new-world-order-battlefield/actions/workflows/check.yml/badge.svg)](https://github.com/fareed010/new-world-order-battlefield/actions/workflows/check.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

| World Crisis | Ride any unit |
|---|---|
| ![The war map of the Gulf with ships, missiles and the Navy's cards](docs/images/world-crisis.jpg) | ![A recon buggy driven in third person past a farm](docs/images/ride.jpg) |

![The globe with the United States outlined, the player's base and the enemy marked](docs/images/globe.jpg)

**Play it now: [newworldorderbattlefield.com](https://newworldorderbattlefield.com)**

## Two ways to play

- **World Crisis.** The United States against Iran, on a real map of the Gulf, with missiles, drones, jets, ships and neighbours to win over. Eight chairs run each side: President, Defence, Finance, Ground, Navy, Air, Special Forces and Intelligence. Up to 16 people take the chairs they want, and bots hold the rest.
- **Battle.** Build a base and an army on a country's battlefield as the United States, China, the United Kingdom, Russia or Iran. Share your nation with up to three friends, make and break alliances, or play the campaign and skirmishes against the computer.

In both you switch at any time between the globe, the command view, third person and first person.

## Start in a minute

You need [Node.js](https://nodejs.org) 22 or later and a browser with WebGL2.

```bash
git clone https://github.com/fareed010/new-world-order-battlefield.git
cd new-world-order-battlefield
npm install
npm run dev
```

Open http://localhost:3000. World Crisis and Quick battle start at once against bots. To play with other people, start the relay in a second terminal as well:

```bash
npm run server
```

To try an online match alone, start it with `MIN_PLAYERS=1 npm run server`, or add an AI nation in the room.

New to the game? Read the [player guide](docs/player-guide.md).

## What is inside

- **The same battle on every screen.** Players send orders, never positions. Each browser computes the war by itself, and hashes compare them (deterministic lockstep).
- **A world made by code.** Every tank, ship, building, explosion and missile is modelled in code with three.js. Terrain and borders come from public map data.
- **Fair play.** What the fog of war hides is not shown, not said and not used by the computer player.
- **Bad lines are normal.** Reload, lose your connection or join late: the match goes on, and a bot keeps your chair warm.
- **Tested like a product.** About 150 checks run on every push, and real browsers play whole online matches.

| Part | Where |
|---|---|
| The simulation: pure TypeScript, whole numbers, no clock | `src/engine` |
| Nations, units, maps and rules as data | `src/config` |
| Menu, lobby and battle screens (Next.js, React) | `src/app` |
| The 3D picture and the sound | `src/app/play/[matchId]/game3d`, `src/app/audio` |
| The WebSocket relay for online play | `server` |

The [developer guide](docs/developer-guide.md) explains how it works. [All documents](docs/README.md) are listed in one place.

## Join in

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) says how, and `npm run check:all` tells you in about a minute whether your change is sound. Found a security problem? See [SECURITY.md](SECURITY.md).

Do you use [Claude Code](https://claude.com/claude-code)? The project's skills and agents are in `.claude/`: `/fix`, `/feature` and `/verify` are ready.

<details>
<summary><b>All commands</b></summary>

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
| `npm run shot` | Screenshot a page in headless Chrome, e.g. `npm run shot -- '/dev3d?map=irn&view=third&t=120' out.png` (`--size=WxH`, `--touch`, `--wait=ms`, `--eval=js`). `/dev3d` is the 3D workbench (development only); its URL parameters are listed in `src/app/dev3d/params.ts`. |
| `npm run test:online3d` | Two headless Chromes and an AI play one online 3D match through the real relay over a slow, uneven line: drive, shoot, fall, reload, cut line, alliance, win (`--delay=150`, `--jitter=50`, `--limit=110`, `--shots=dir`). One to two minutes; not part of `check:all`. |
| `npm run test:friends` | Two headless Chromes as two friends in one room, through the real relay: every name can be read, Copy link answers, a message is seen on a phone, and one press each brings them together again after a battle (`--only=names,copy,talk,again`, `--shots=dir`). About six minutes; not part of `check:all`. |
| `npm run test:crisis` | Three headless Chromes play one World Crisis from the menu through the real relay: two sides, one joins late, talk, a reload, one leaves and a bot takes over (`--shots=dir`, `--seconds=40`). One to two minutes; not part of `check:all`. |
| `npm run test:live` | Two headless Chromes meet on https://newworldorderbattlefield.com and play an online match for half a minute: pages, sounds, relay, state hashes, pace (`--site=`, `--shots=dir`). Run it after every deploy |
| `npm run test:soak` | One tab plays three whole 3D matches on three maps at ten times the speed: an AI commands, a scripted driver rides, each is left through its results. A match still going after 20 minutes of play is called off: its enemies give up. Fails on page errors, units or drivers that get stuck, slowing frames and growing memory (`--speed=10`, `--only=deu`, `--minutes=20`, `--shots=dir`). About five minutes; not part of `check:all`. |
| `npm run test:long` | Fifteen minutes of a four-nation battle in 3D, simulated at speed and drawn at real speed for three seconds at every minute, over the player's largest army. Fails below 45 frames a second, or when a drawing program is built after the loading screen. `--costs` lists what each step of Auto and each part of the picture saves the graphics card (`--map=rus`, `--seed=7`, `--quality=high`, `--shots=dir`). About four minutes; takes both browser slots; not part of `check:all`. |
| `npm run test:play` | Whole matches in the browser at three levels, from above and from the seat of a tank driven with the keys: size of fights, how long the driver lasts and what he destroys, how it ends (`--levels=easy`, `--views=careful`, `--before`, `--shots=dir`), or two browsers against each other and an AI (`--online --rival=iran`). About 25 minutes; a report, not a check. |
| `npm run test:fight` | Pictures and numbers of one staged fight from above and from the seat: size of units, what trees hide, contrast, cost (`--out=dir`, `--only=noon,phone`, `--army=14`). About four minutes; a report, not a check. |
| `npm run test:corners` | Play the rare corners in a real browser: no WebGL2, a snowy night on low graphics, a lost graphics card, defeat and leaving while riding, and phones on which nothing may cover anything else (`--only=small`, `--shots=dir`). About two minutes, needs Chrome; not part of `check:all`. |
| `npm run test:menus` | Go through the menus in a real browser, at a desktop and at phone sizes: what is in sight, what "More below" hides, whether buttons show that they are pressed, how often a setting sounds, and the loading screen (`--only=loading`, `--shots=dir`). Needs Chrome; not part of `check:all`. |
| `npm run test:sound` | Renders 112 s of a real battle's sound without a sound card and measures it: loudness, clipping, whether the announcer, the alerts and the siren come through the guns, the balance of music and battle, and whether the recorded sounds differ from near and far and from take to take (`--out=mix.wav`, `--loud`). About 30 seconds, needs Chrome and the sounds that are not in the repository ([docs/audio.md](docs/audio.md)); not part of `check:all`. It cannot say whether it sounds good: listen as well. |
| `npm run test:war-sound` | Renders one minute of a World Crisis three times without a sound card: from the war map, above a place about to be hit, and while strikes are watched. Fails when the war map is less than 8 dB quieter than the target or a siren is heard too long (`--side=1 --t=600 --seed=7`). About 25 seconds, needs Chrome and the sounds that are not in the repository; not part of `check:all`. |
| `npm run docs:check` | The docs check alone: docs match the code, links resolve, tone rules hold. |
| `npm run preflight` | Release preflight: the release rules, then typecheck, lint, test:determinism, test:relay and build in one command (`-- --static`, `-- --skip-build`, `-- --bail`, `-- --production`); see [docs/release-checklist.md](docs/release-checklist.md). |
| `npm run map:generate` | Generate a country map (see `src/config/maps/index.ts` for the commands used). |
| `npm run globe:build` | Rebuild `public/geo/globe.json` for the homepage globe (`-- --check` verifies it). |
| `npm run sprites:manifest` | Rebuild the sprite manifest. |
| `npm run prebuild` | Runs automatically before `build`. |

</details>

<details>
<summary><b>Environment variables</b></summary>

| Variable | Where | Default | Purpose |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_RELAY_URL` | frontend | `ws://localhost:8080` | WebSocket URL of the relay server (`/server`). |
| `NEXT_PUBLIC_SITE_URL` | frontend | Vercel production URL, else the deployment URL, else `http://localhost:3000` | Public site origin used for absolute link-preview (Open Graph / Twitter image) URLs. Set it to the canonical domain. |
| `NEXT_PUBLIC_GA_ID` | frontend | unset | Google Analytics measurement ID (`G-...`). Unset, nothing is loaded or asked. Set, the menu asks each player once, and only a yes loads it (`src/lib/usageStats.ts`). |
| `PORT` | relay | `8080` | Port the relay listens on. |
| `MIN_PLAYERS` | relay | `2` | Nations needed to start a match, AI nations included (1 for solo testing). |
| `TRUST_PROXY` | relay | unset | `1` trusts the last `X-Forwarded-For` hop; set it only behind your own proxy. |
| `ALLOWED_ORIGINS` | relay | unset (localhost pages only) | Comma-separated site origins allowed to open a relay socket; others get 403. Set it in production. |
| `ALLOW_NO_ORIGIN` | relay | unset | `1` admits sockets without an Origin header when `ALLOWED_ORIGINS` is set (CLI clients). |

</details>

<details>
<summary><b>Project rules</b></summary>

- `src/engine` is pure TypeScript: no React or Next.js imports, no `Math.random()` (seeded PRNG only), integer
  math and deterministic iteration order.
- The 3D view (`src/app/play/[matchId]/game3d`) only draws the simulation. Nothing it computes flows back, and it never shows
  what fog of war hides.
- React never holds unit positions, health or tick counters; it renders the lobby and a throttled HUD.
- World Crisis is one match setting, `theatre`: its data is in `src/config/theatre`, its rules in `src/engine/theatre`. Without it a match plays as before.
- Country data lives in `src/config`; the simulation never branches on a country name.
- Clients send commands, never coordinates. Bump `PROTOCOL_VERSION` for wire changes and `SIM_VERSION` for
  simulation changes (see the developer guide).

</details>

## Host it yourself

The app is a Next.js site; the relay is one small Node.js process that needs its own host with WebSockets. Deploy both together whenever the protocol changes. The [release checklist](docs/release-checklist.md) has every step.

## Sound in this repository

The battlefield is made of real public-domain and CC0 recordings, and they are all here. The **music, the announcer and 13 effects are not**: they were made with ElevenLabs, whose terms do not allow passing them on as files. Without them the game runs normally, with less to hear. Free replacements would be a great first contribution: [docs/audio.md](docs/audio.md) lists what each one should sound like.

## Licence and credits

The code is under the [MIT licence](LICENSE). Pictures, map data, fonts and recordings come from others and keep their own licences: [credits](docs/loops/credits.md). One of them asks to be named wherever the maps are shown: *Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)*.

The battles are fiction. The game shows real countries on real maps and names a real conflict, with sources, but no real people, and it takes no side. It is an independent project, with no connection to Electronic Arts, its Battlefield games, or any government or armed force.
