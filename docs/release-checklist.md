# Release checklist

What to check before each release of New World Order Battlefield, and in which order to deploy. The app (Next.js) deploys
to Vercel; the relay (`server/`) deploys separately to Fly.io or Railway. Nothing in this repo deploys on its
own: every deploy is a deliberate step by the project owner, and **Vercel deploys need the project owner's
confirmation**.

`npm run preflight` runs every automated part of this list in one command (section 1). The rest (sections 2-6)
is manual.

## 1. Automated preflight

```sh
npm run preflight                  # release rules, then typecheck, lint, determinism, relay, build
npm run preflight -- --static      # release rules only (seconds)
npm run preflight -- --skip-build  # everything but the build
npm run preflight -- --bail        # stop at the first failing check
NEXT_PUBLIC_RELAY_URL=wss://relay.example.com npm run preflight -- --production
```

It exits 0 only when nothing failed. `scripts/preflight.ts` runs, in order:

| Step | Fails when |
|---|---|
| Release rules (`scripts/releaseChecks.ts`) | Audio does not start muted; the current `SIM_VERSION` has no line in its history comment; `relay:start` is missing or runs in watch mode; this file lacks a check command or the release record below; a version is lower than the last release; with `--production`, the environment is wrong (section 4). |
| `npm run typecheck` | `tsc` errors in the app or the server. |
| `npm run lint` | ESLint errors. |
| `npm run test:determinism` | The golden baseline, a map, or an engine scenario check (alliances, roles, AI, tone, remnants, …) fails. |
| `npm run test:relay` | A relay, lobby, feed, homepage, audio or HUD check fails, this preflight's own check (`scripts/__checks__/release.ts`) fails, or the docs check (`npm run docs:check`: docs match the code, links resolve, tone rules) fails. |
| `npm run build` | The production build fails. |

Warnings do not fail the run but must be read: `coupled-deploy` means the protocol or the content hash changed
since the last release, so the relay and Vercel must deploy together (section 5).

## 2. Versions and golden

- [ ] Every change to the wire format bumped `PROTOCOL_VERSION`; every change to simulation rules bumped
      `SIM_VERSION` with a history line above it (`src/shared/types.ts`). See the
      [developer guide](developer-guide.md#3-versioning).
- [ ] `SIM_CONTENT_HASH` changed only for intended config or rule changes
      (`npx tsx scripts/printContentHash.ts` prints it). Clients with different hashes cannot
      share a room (`VERSION_MISMATCH`).
- [ ] The golden baseline (`src/engine/__checks__/golden.json`) passes unchanged, or was re-recorded on purpose
      with a history note in `golden.ts` saying why. Legacy free-for-all and skirmish must play exactly as before.
- [ ] A new public feed field bumped `FEED_SCHEMA_VERSION` and updated [feed-schema.md](feed-schema.md); old
      homepages still render against the new relay.
- [ ] The release record (section 7) is compared with the current values: preflight prints both.

## 3. Relay deploy configuration (Fly.io or Railway)

The relay keeps rooms in memory, so it runs as **one instance**. A deploy restarts it and ends every live room;
release at a quiet hour.

- [ ] On Fly.io `Dockerfile` and `fly.toml` hold all of this: `fly deploy --ha=false` from the project's folder.
- [ ] Node 20 or newer. Install with dev dependencies (`npm ci`): the relay runs through `tsx`.
- [ ] Start command `npm run relay:start` (`tsx server/index.ts`; never `npm run server`, which watches files).
- [ ] The platform's `PORT` is passed through; the public endpoint is TLS (`wss://`) and allows WebSocket upgrades.
- [ ] Health check is a TCP check on `PORT`: plain HTTP requests get `426 Upgrade Required` by design.
- [ ] Idle timeouts at the proxy are longer than the 5 s heartbeat (the relay pings every 5 s).
- [ ] Exactly one instance; no autoscaling beyond one and no regional replicas.
- [ ] Client addresses: on Fly.io `FLY_APP_NAME` is set by the platform and the relay trusts `fly-client-ip`;
      do not set `TRUST_PROXY` there. On Railway or behind your own proxy set `TRUST_PROXY=1` only if that proxy
      appends `X-Forwarded-For`.

## 4. Environment variables

| Variable | Where | Release value |
|---|---|---|
| `NEXT_PUBLIC_RELAY_URL` | Vercel (build time) | The relay's public `wss://` URL. Not localhost, not `ws://`. |
| `NEXT_PUBLIC_SITE_URL` | Vercel (build time) | The canonical `https://` origin, or unset to use the Vercel production URL. |
| `NEXT_PUBLIC_GA_ID` | Vercel (build time) | The Google Analytics measurement ID, or unset for none. In Analytics, turn **Enhanced measurement** off for the stream: it would send full addresses, and those hold room codes. |
| `PORT` | relay | Set by the platform. |
| `MIN_PLAYERS` | relay | Unset (2) or at least 2. `1` is for solo testing only. |
| `TRUST_PROXY` | relay | Section 3. |
| `ALLOWED_ORIGINS` | relay | The site's `https://` origin(s), comma-separated; `*` matches within one host label (Vercel previews). Unset allows only localhost pages: every production browser would get 403. |
| `ALLOW_NO_ORIGIN` | relay | Unset. `1` admits upgrades without an Origin header (CLI clients). |

`NEXT_PUBLIC_*` values are baked in at build time: changing one needs a new Vercel build. Run
`npm run preflight -- --production` with the values the deploy will use to check them. No secrets are needed
anywhere; never put personal data in an environment variable.

## 5. Deploy order

- [ ] The music, the announcer and 13 effects are not in git ([audio.md](audio.md)). A build from GitHub is silent there; for a build with them, deploy from a folder that has the files: `vercel deploy --prod` (`.vercelignore` lets them through).

When preflight warns `coupled-deploy` (protocol or content hash changed):

1. Deploy the relay first and confirm it starts (its log prints the protocol version).
2. Deploy the app to Vercel (with the project owner's confirmation) right after: until it is live, old clients
   are refused (`PROTOCOL_MISMATCH` or `VERSION_MISMATCH`) rather than desyncing, which is the intended failure.
3. Run the online smoke test (section 6) against production.
4. Update the release record (section 7).

Otherwise the app or the relay may deploy alone.

## 6. Manual checks

### Content review and tone

- [ ] `npm run docs:check` passes (also part of `npm run test:relay`): no real politician names, no religion or
      ethnicity terms, no villain framing in the docs or player-facing config text.
- [ ] New player-facing strings (nations, partners, blocs, powers, tips, toasts) read as neutral background, with
      generic titles; see the tone rules in [country-facts.md](country-facts.md).
- [ ] New country facts carry a source; unknown figures stay "pending".
- [ ] New audio or sprite assets are generated for this project or licensed, and listed in
      [audio.md](audio.md) where they are audio.

### Audio defaults

- [ ] In a fresh browser profile (no saved settings) the game starts muted: the speaker button shows muted, no
      sound plays before the first key or click on the title screen. That press turns the sound on; **Start without sound** leaves it off, and the speaker button and `M` work everywhere.
- [ ] After unmuting, the setting survives a reload; music, effects, voice and interface buses keep their levels.

### Browser tests on the release machine

They need Chrome and start the dev server themselves; run one at a time (what each covers is in the
[developer guide](developer-guide.md)).

- [ ] `npm run test:online3d`: two browsers and an AI nation stay in step over a slow line.
- [ ] `npm run test:crisis`: three browsers in one World Crisis stay in step; one joins late, one reloads, one leaves.
- [ ] `npm run test:soak`: three whole matches in one tab, without errors, stuck units or growing memory.
- [ ] `npm run test:corners`: no WebGL2, a lost graphics card, leaving from a unit, phones on which nothing covers anything else.
- [ ] `npm run test:long`: a large battle stays above 45 frames a second.
- [ ] `npm run test:sound`: loudness and clipping. Listen as well.
- [ ] `npm run test:war-sound`: the same for World Crisis: quieter from the war map than at a strike, and no siren without end. Listen as well.
- [ ] `npm run test:play -- --online --rival=iran`: a whole online match in two browsers, at real speed (about twenty minutes). The state hashes agree
      and nobody sees through the fog. Run it when rules, relay or fog changed.

After a change to World Crisis also run `npm run crisis -- --matches=200 --check --seed=<one nobody has used>` (some minutes, no browser): each side wins 45-55%, the median is 15 to 25 minutes.

After a rule or AI change also read the reports `npm run balance` and `npm run standin` (what to aim for: [developer guide](developer-guide.md#4-checks)).
They never fail a release; write down what misses its aim in [loops/README.md](loops/README.md).

### A person plays

Up to 2026-12-27 only scripts and AI reviewers have played this version, on one Mac.

- [ ] Somebody who does not know the game plays Recruit and then Regular to the end. Regular is known to be gentle: say so if it bores.
- [ ] Somebody who does not know the game plays one World Crisis to the end, in a chair of his choice, and can say afterwards why it was won or lost.
- [ ] Several people play one World Crisis together, on both sides: they talk, ask one another for help, and one of them mutes another.
- [ ] Somebody listens to World Crisis with headphones and on speakers: sirens, missiles, blows, the war map. Nobody has heard it yet, and nobody has checked that no word is left in the radio chatter.
- [ ] A real phone, upright and sideways, for a whole battle and a whole World Crisis; a weak laptop at Auto for ten minutes.
- [ ] Two people play one online match and then meet again: they start on changed sides.

### Browser smoke tests

Run against a production build (`npm run build && npm run start` plus `npm run relay:start`, or a preview
deployment). Clear the site's storage first.

Desktop (a Chromium browser and Firefox or Safari):

- [ ] The main menu loads: the nation's base behind it (live, or a still), all items open, no console errors. Multiplayer says so when the relay is down.
- [ ] World Crisis: pick a side and a chair, **Play**; do the lit step (Z), send a strike and watch it (Space), take another chair (B), leave: the report names the reason.
- [ ] PLAY: a battle against the AI starts; follow Field orders, ride a unit (V), attack, win or give up; the results screen shows, after a defeat with a tip.
- [ ] The daily operation starts a match in one click.
- [ ] Settings and profile pages open; audio settings change and persist.

Phone (a real phone or device emulation, portrait and landscape):

- [ ] The main menu and its panels fit; every target is easy to tap.
- [ ] A skirmish is playable with touch: select, move, build, use a support power.
- [ ] World Crisis with touch, upright and sideways: card, place, send; the talk; a watched strike is not covered.
- [ ] Text does not overflow the HUD; the controls card is readable.

Online (two browsers or devices against the release relay):

- [ ] Create a room, join it by invite link or code, pick nations, ready up and start.
- [ ] Both clients stay in sync for several minutes of play (no desync banner).
- [ ] Close one tab mid-match and reopen it within the disconnect grace: the seat rejoins.
- [ ] **Play with people** in World Crisis: a second browser joins the running war, on a side with a free seat; closing it hands its chair to a bot within seconds.
- [ ] Quick match brings two players together; the match appears in `/matches`.
- [ ] An outdated client (previous release, after a protocol bump) is refused with a version message.

## 7. Last release record

The versions of the last release. Preflight compares the code with this table; after a release, set it to
the values preflight printed. Recorded 2026-12-15 as the starting baseline when this checklist was written (no
deploy was made then, and none is recorded since).

| Value | Released |
|---|---|
| `PROTOCOL_VERSION` | 27 |
| `SIM_VERSION` | 35 |
| `SIM_CONTENT_HASH` | `5c3ceece` |
| `FEED_SCHEMA_VERSION` | 2 |

### Waiting for the next release

The code on 2026-12-27, after the third review of World Crisis. The protocol and the content differ from the baseline above, so the relay and Vercel deploy
together (section 5). What is known to fall short is listed in [loops/README.md](loops/README.md). Preflight prints the values that count on the day.

| Value | Next |
|---|---|
| Protocol | 45 |
| Simulation | 110 |
| Content hash | `768c91b6` |
| Feed schema | 2 |
