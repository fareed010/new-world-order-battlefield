# Implementation backlog: superpowers, roles, alliances

See design.md in this folder for the semantics behind each step.

**Every step must:**
- leave `npm run typecheck`, `npm run lint`, `npm run test:determinism` and `npm run build` passing
- bump PROTOCOL_VERSION and/or SIM_CONTENT_HASH when it changes sim semantics, config content or the wire format
- keep the homepage feed and post-match stats working

"Golden" means the fixed-seed hash sequences recorded in M1.0. A step marked "golden unchanged" must reproduce them exactly.

## M1: Engine (seats, roles, alliances, diplomacy)

### M1.0 Golden baseline
- **Goal:** prove that later no-behaviour-change steps really change nothing.
- **Files:** src/engine/__checks__/determinism.ts
- **Accept:** record the per-part hash sequences for 3 seeds × 2 configs at ticks 0..6000 step 100, and assert them on every run.

### M1.1 SIM_CONTENT_HASH
- **Goal:** clients and the relay can detect content mismatches.
- **Files:** src/shared/types.ts (SIM_VERSION, FNV hash over config tables), src/shared/contentHash.ts (new)
- **Accept:**
  - The hash is stable across two module loads.
  - Changing any unit stat changes it (unit test).
  - Golden unchanged.

### M1.2 Hostility abstraction
- **Goal:** add `isAllied`/`isHostile`/`sharesVision` with everyone hostile (a pure refactor).
- **Files:** Simulation.ts at the sites in design (d), plus AIController.ts:373.
- **Accept:** golden unchanged.

### M1.3 Alliance state and the 'diplomacy' hash part
- **Goal:** nations carry allianceId and friends; starting groups come from `blocId` plus `diplomacy`; maxAllianceSize = (n+1)>>1; winnerMask.
- **Files:** engine/types.ts, Simulation.ts (constructor, hash), shared/types.ts (MatchConfig.blocId/diplomacy, STATE_HASH_PARTS)
- **Accept:**
  - The golden run is regenerated ONCE here (the hash layout changed); entity, economy and other non-diplomacy parts are unchanged.
  - New scenario: 4 nations / 2 blocs produce the expected group ids.

### M1.4 Alliance effects
- **Goal:** apply alliances to targeting, splash/damage/strikes/DoT (strikes hostile-only; superweapon everything except allies), fog merge (recomputed every call), territory ties, checkpoints per-nation count, placement (allies don't block, push-out), victory by alliance.
- **Files:** Simulation.ts
- **Accept:** the blocs scenario asserts:
  - no ally auto-acquire
  - zero ally damage from splash, strike and DoT
  - the superweapon still damages own units
  - merged fog
  - the territory tie rule
  - the checkpoint hold rule
  - winnerMask equals the alliance, including defeated members
  - an ally unit parked on a footprint does not block placement

### M1.5 'derived' hash part
- **Goal:** desyncs in visibility or territory get their own hash part.
- **Files:** Simulation.ts
- **Accept:** the part is present; it differs when one tile of vis is flipped in a test; deterministic across shuffled runs.

### M1.6 Diplomacy commands and updateDiplomacy
- **Goal:** PROPOSE/RESPOND/CANCEL/VETO/LEAVE, lead-only rules, the no-collusion rule, the cap, cooldowns, asymmetric betrayal hostility, defeat freezing membership.
- **Files:** shared/types.ts (commands), engine/constants.ts, Simulation.ts
- **Accept:** the scripted scenario covers:
  - accept, crossed propose, decline cooldown, cancel cooldown
  - veto by a non-lead
  - `expiry == tick` is unusable
  - the leave notice, during which the victim may fire and the leaver may not
  - rejoin cooldown
  - no-collusion refusal at N=5 with 2 defeated
  - defeat during notice
  - all of it run twice with shuffled submission order
- Protocol bump.

### M1.7 Seats (implicit and explicit)
- **Goal:** `SeatState`, seat validation, implicit seats synthesised for any nation without a valid seat, `applyCommand` resolving by seat, and the `#relay` path first.
- **Files:** engine/types.ts, Simulation.ts, shared/types.ts (MatchConfig.seats, RELAY_SEAT_ID)
- **Accept:**
  - Golden unchanged with no `seats`.
  - A partial seats list leaves the remaining nations commandable.
  - Invalid seats (duplicate id, '#relay', unknown nation, bad partition) are handled identically and deterministically.
  - A SEAT_LEFT from a non-relay sender is dropped.
- Protocol bump.

### M1.8 Roles and duties
- **Goal:** shared/roles.ts (masks, splits, effectiveRoles, maxClaimable, reduceRoles), config/roles.ts plus duty data, the coarse gate and the fine per-entity rules.
- **Files:** src/shared/roles.ts, src/config/roles.ts, units.ts, structures.ts, Simulation.ts
- **Accept:**
  - Role-filter equivalence: a legitimate run and the same run plus forbidden junk give identical hash sequences.
  - Unit tests: effectiveRoles always assigns every role exactly once, for 1-4 seats and any claims.
  - Golden unchanged for ALL_ROLES seats.

### M1.9 Seat commands
- **Goal:** ASSIGN_ROLE (no AI issuer), CLAIM_VACANT_ROLE with `lastCommandTick`, SEAT_LEFT inheritance, abandonment (ABANDON_GRACE leads to defeat and husks).
- **Files:** Simulation.ts, shared/roles.ts
- **Accept:**
  - The reducer's output equals the sim's for random sequences.
  - Abandonment defeats the nation at the exact tick, and the nation drops out of winnerMask.
  - A vacant claim fails before 3600 idle ticks and succeeds after.

### M1.10 Production and economy guardrails
- **Goal:**
  - ProductionItem.seatIndex
  - priority insertion for non-MIL items
  - MAX_QUEUED_PER_SEAT
  - CANCEL_QUEUE_ITEM
  - SELL rate limit and last-yard rule
  - miningRally
- **Files:** Simulation.ts, constants.ts, shared/types.ts
- **Accept:** the scenario asserts the queue order, the cap rejects, the cancel refund, a 64×SELL burst sells exactly one structure per 20 ticks, the last yard is unsellable, and harvesters ignore rallies. Golden unchanged for solo play without these commands (verify).

## M2: Relay and lobby

### M2.1 Content and version gate
- **Goal:** CREATE/JOIN carry contentHash; START_MATCH config includes it; mismatches are refused.
- **Files:** server/index.ts, src/lib/relayClient.ts, shared/types.ts
- **Accept:** a test:relay case returns VERSION_MISMATCH for a mismatched client. Protocol bump.

### M2.2 test:relay harness
- **Goal:** add `npm run test:relay` (tsx, fake sockets).
- **Files:** server/__checks__/relay.ts, package.json
- **Accept:** the existing flows pass (create, join, ready, start, tick flush).

### M2.3 Nations as join targets
- **Goal:**
  - SELECT_COUNTRY means "join a nation" (playable only)
  - nation slots; nation ids `n-<country>`
  - NATION_FULL, NO_SPAWN, NOT_ENOUGH_NATIONS
  - remove uniqueCountries
  - MAP_TOO_SMALL counts nations
- **Files:** server/index.ts, shared/types.ts
- **Accept:** test:relay covers join, switch and leave freeing a slot, NO_SPAWN, NOT_PLAYABLE, and a 2-nation start config.

### M2.4 Blocs at start
- **Goal:** `diplomacy` setting; blocId from BLOCS; cap preview in LobbyState; host REORDER_SLOTS.
- **Files:** server/index.ts, src/config/blocs.ts
- **Accept:** the start config has the right blocIds; the preview names the highest-slot excess member.

### M2.5 Online AI nations (LocalAIDriver)
- **Goal:**
  - an `aiNations` setting
  - AI seats in config (kind 'ai')
  - a LocalAIDriver merging AI commands in the lockstep loop
  - an 'ai' hash part
  - AIController seat/nation resolution and seeding
- **Files:** src/engine/ai/LocalAIDriver.ts (new), AIController.ts, LockstepLoop.ts, server/index.ts
- **Accept:**
  - Two in-process instances agree over 6000 ticks, including the 'ai' part.
  - Golden is unchanged for skirmish.
  - One human plus AI nations can start an online match.

### M2.6 Multi-seat nations
- **Goal:**
  - several seats per nation (maxSeatsPerNation)
  - CLAIM_ROLES with ROLE_TAKEN and ROLE_LIMIT
  - effectiveRoles in LobbyState
  - unready only the changed seats
  - LOCK_NATION, KICK
- **Files:** server/index.ts, shared/types.ts
- **Accept:** test:relay covers claim conflicts, hoarding prevented, lock/kick, and roles partitioned at start. Protocol bump.

### M2.7 Flush-time role mirror
- **Goal:**
  - stream-order filter with the coarse mask
  - `#relay` SEAT_LEFT injection at nextTick (bucket created when missing)
  - reduceRoles mirror
  - FORBIDDEN_ROLE (rate-limited)
  - payload shape and length checks
  - defeated set from agreed feed events
- **Files:** server/index.ts
- **Accept:** test:relay shows:
  - forbidden commands are dropped
  - an heir's commands pass after SEAT_LEFT
  - the mirror equals the sim's seats (run the sim in-test on the forwarded stream)
  - a client-sent SEAT_LEFT is rejected

### M2.8 Abuse controls
- **Goal:**
  - lobby token bucket (RATE_LIMITED)
  - nation and direct-message chat channels
  - map pings
  - targeted DESYNC
  - reconnect token within the disconnect grace
- **Files:** server/index.ts, relayClient.ts
- **Accept:** test:relay covers the rate limit, DM routing, DESYNC sent only to the outlier, and a reconnect inside the grace keeping the seat id.

### M2.9 Partners (bonus mode)
- **Goal:** partnerGrant data, DOMESTIC_GRANT, a tree merge keyed by partner, explicit `partnerId: id|'domestic'|null`, SELECT_PARTNER (President, eligibility, non-exclusive), partnerMode.
- **Files:** countries.ts, blocs.ts, server/index.ts
- **Accept:**
  - A unit test asserts every grant is in the same value class.
  - The null-partner tree is byte-identical to before.
  - Golden unchanged.
  - test:relay covers PARTNER_INELIGIBLE.

## M3: Client HUD per role, diplomacy panel, allied rendering

### M3.1 Seat/nation identity split
- **Goal:** split into `localSeatId` and `localNationId` across the controller, renderer, minimap, FogMemory, LockstepLoop and SkirmishHost.
- **Accept:**
  - Typecheck passes.
  - A manual skirmish behaves as before.
  - No `ownerId === localPlayerId` remains (checked with grep).

### M3.2 Role gating
- **Goal:**
  - HudSnapshot seat, teammates and permitted/heldBy
  - dimmed controls with "Held by"
  - issue() pre-check
  - duty-filtered selection with a lock icon
  - per-seat control groups
  - SupportPowers disabled
- **Accept:** a manual 2-browser test shows a Premier cannot queue a tank and a Mining seat cannot fire powers; there are no role values in React state (code review).

### M3.3 Allied rendering
- **Goal:** ally ring and pip, relation colour toggle, a leaving-ally countdown ring, ally structures on the minimap, hostile-only borders, right-clicking an ally issues MOVE.
- **Accept:** a skirmish in blocs mode shows ally vision and borders correctly.

### M3.4 DiplomacyPanel, toasts, TeammateList
- **Goal:** Propose / Accept / Decline / Cancel / Veto / Leave with disabled reasons; "Suggest to President"; Assign / Claim vacant role; RoleBadges; SpendLog; queue cancel.
- **Accept:** a manual scripted flow in skirmish against the AI policy shows the matching toasts.

### M3.5 Lobby nation board
- **Goal:**
  - 5 bloc-grouped cards, a partner row, seat slots, role chips
  - the light-role warning, a lock toggle, the partner picker
  - bloc rationale rows of equal length, the cap preview, the balance warning
  - host settings
  - a roster grouped by nation
- **Accept:** a manual 3-browser lobby test.

### M3.6 Results and defeat overlay
- **Goal:** "Allied victory" copy, "eliminated" marking, the "alliance fights on" overlay, MatchStats per nation with commanders, grouped by alliance.
- **Accept:** a skirmish blocs win shows both allies as winners.

## M4: Iran, allied nations, AI alliance awareness

### M4.1 Playable list
- **Goal:** add `playable`, PLAYABLE_COUNTRY_IDS and isPlayableCountryId; use the playable list in CountryBrowser and the skirmish picker; set the sim fallback to PLAYABLE[0].
- **Accept:** golden unchanged (the configs use valid ids); the content hash changes.

### M4.2 Iran
- **Goal:**
  - spec: passives, zagros_battery, Plateau Dust Front, support powers, starting units
  - COUNTRY_FACTS.iran with `gdp: null` shown as "pending"
  - sprite fallbacks
- **Files:** countries.ts, countryFacts.ts, units/sprites
- **Accept:**
  - The determinism config with iran passes.
  - Tree validation: no `replaces` collisions.
  - The DoT budget equals 960.

### M4.3 Tone rewording
- **Goal:** rename "Mass Mobilization", "Hardened Conscripts" and "Disciplined Defence" (same numbers).
- **Accept:** stat diffs are zero; grep shows the old names are gone.

### M4.4 AI alliance awareness (done, SIM_VERSION 22)
- **Files:** src/engine/ai/AIController.ts (role-masked subsystems, `diplomacy()`, `alliedYardsNear`, allied-cluster power skip, `aiDiplomacyStance`, `nationStrength`), src/config/ai.ts (AI_ALLY_ASSIST_RADIUS_TILES, AI_PROPOSE_FROM_THINK, in the content hash), Simulation.proposalTicksLeft (no phantom proposal before tick 0), DiplomacyPanel AI policy hint (game/diplomacy.ts `aiStance`), checks: src/engine/__checks__/aiAlliance.ts, diplomacyPanel.ts section 6. Golden unchanged.
- **Goal:**
  - isEnemy uses isHostile; enemySpawn skips non-hostile nations
  - power targeting excludes allies
  - the subsystem role mask is re-read on every think
  - diplomacy policy with no RNG
  - ally-assist scan
- **Accept:** the AI-vs-AI blocs scenario never damages allies; with 'open' diplomacy, bloc mates ally by think 3; the hash is identical across runs.

### M4.5 Skirmish modes (done, no SIM_VERSION change)
- **Done:** src/lib/skirmish.ts `planSkirmish` (modes ffa / open / balanced / blocs / locked; 'ffa', the newcomer default, builds the legacy config byte for byte; 'random' AIs fill the smaller side; partner AI nations join the smaller side, ties to the player's side; blocs/locked greyed out when nations > spawns and played as balanced), profile lastSkirmish keeps mode + partners, SkirmishClient "Alliances" cards, "+ Partner nation", Ally / Enemy / Bloc mate / Starts alone badges. Check: src/engine/__checks__/skirmishModes.ts (preview == sim starting alliances, balanced-blocs SkirmishHost scenario run twice). Golden unchanged.
- **Goal:**
  - Open / Balanced blocs / Blocs / Locked
  - an AI partner nation placed on the smaller side
  - blocs mode greyed out on 4-spawn maps with 5 nations
- **Files:** src/lib/skirmish.ts, skirmish UI
- **Accept:** a manual check, plus a determinism scenario for balanced blocs.

## M5: Homepage, feed, stats, docs

### M5.1 Per-nation feed tally (done)
- **Goal:** count each nation's vote once only if all its connected seats agree; strict majority of nations; sanitizeReport (winnerIds sorted, unique, nation ids only).
- **Files:** server/feed.ts, feedReporter.ts
- **Accept:** test:relay shows 4 sybil seats on one nation cannot forge match_over, and a legitimate 2-nation result publishes.
- **Done:** `match_over.winnerIds?` (feedReporter sends every winner from winnerMask; sanitizeReport refuses duplicates, non-nation ids, more ids than nations, or a winnerId outside winnerIds, and normalises a legacy report to `[winnerId]`). `FeedStats.nations?` gives each playable nation (config order, Iran included) `battlesToday`, `winsToday` and `activeCommanders`: counts only, no names or ids; wins only from rooms with at least two voting nations. Home shows them in a "Nations at war" table (NationTally in HomeLive.tsx). Checks: four M5.1 cases in server/__checks__/relay.ts and the feed-report case in results.ts.

### M5.2 Feed schema (done, feed schema 2; PROTOCOL_VERSION unchanged)
- **Done:** docs/feed-schema.md documents FEED_SNAPSHOT / FEED_EVENT / FEED_BATTLES. `FEED_SCHEMA_VERSION` 2 (src/shared/types.ts); src/shared/feedSchema.ts validates on both ends (the relay checks what it publishes and drops invalid items; the homepage's feedClient parses every message and normalises any version, so `winners` is always present). SUBSCRIBE_FEED.schema negotiates the version (absent = 1): schema 1 subscribers (clients from before M5.2) get exactly the original shape (encodeFeedMessage). Battle and event sides are nations with `commanders` (human call signs; [] = AI-held); `winners` on finished battles and match_won (winner = winners[0] = the sim's winnerId, then slot order); match_started lists nations; commandersInBattle counts seats. /matches battle cards show nation chips (commander count, AI, won); Home's feed names commanders and alliance victories (src/app/home/feedFormat.ts). Checks: three M5.2 cases in server/__checks__/relay.ts and src/app/home/__checks__/feedSchema.ts (old and new battles render, item-level validation, newer-schema tolerance, down-conversion).
- **Goal:** `winnerIds`/`winners` (winner = winners[0]), commanders per FeedPlayer, match_started listing nations, commandersInBattle counting seats.
- **Accept:** the homepage renders old and new battles; a live match shows on the homepage.

### M5.3 Homepage order and globe (done, no SIM_VERSION or protocol change)
- **Done:** `HOME_NATION_ORDER` (src/config/countryFacts.ts, display only): USA, China, UK, Russia, Iran, then Germany, Japan, Brazil, Australia; page.tsx nation cards, the "Or pick your nation" chips (NationPicks.tsx) and the "Nations at war" tally follow it. `scripts/buildGlobe.ts` (`npm run globe:build`, `--check`) rebuilds public/geo/globe.json from world-atlas 110m byte-identically for land/lakes/borders and adds the IRN outline and capital; the globe draws capital pins for every nation (diamonds for the five superpowers, dots for partners), a pulsing ring on nations in a live battle, and turns to a nation's capital (labelled, backdrop brightened) while its pick chip is hovered or focused (globeFocus.ts, no React state). Lower half of the hero: DailyOperation.tsx (a one-click skirmish per UTC day, a superpower vs an AI superpower from the other starting bloc, rotating Medium/Normal/Hard, "Completed" from local history) with the "Campaign of five" (a win with each superpower), and BlocRivalry (today's nation wins per starting bloc from FeedStats.nations, with the "starting alignment only" copy). Phones: a 200 px globe band (player-flows 6.1), picks in a 2-3 column grid. Check: src/app/home/__checks__/homeGlobe.ts in test:relay (order, globe.json == buildGlobe output, every nation's outline and pin, daily-operation rules, bloc totals).
- **Goal:** set page.tsx ORDER to the 5 superpowers then the partners; add an IRN outline and capital pin to globe.json via scripts/buildGlobe.ts.
- **Accept:** build passes; a visual check of the globe.

### M5.4 Maps (done)
- **Goal:** regenerate the country maps with `--players 6`; add RUS/CHN/IRN maps, the catalog, index.ts and MAP_GLOBE_LOCATIONS; "Theatre:" labels; default random map for 5-nation rooms until done.
- **Accept:** a 5-nation start on each new map spawns no two nations on one spawn (determinism scenario).
- **Done:** rus (160x160, mainland), chn and irn (128x128) generated with `--players 6 --balanced-ore` (new generator flags `--balanced-ore`, `--name`; commands in src/config/maps/index.ts), 6 spawns each; catalog, MAP_CONTENT_DIGESTS, index.ts, MAP_GLOBE_LOCATIONS. `analyzeMapFairness` (validate.ts: own ore distance and equal totals, base room, rival distance, sea/naval access). Skirmish map picker shows a preview per map and "Theatre:"/"Field:" labels. `maps.ts` in test:determinism: catalog == data, reachability + fairness for every country map, 5 hard-AI nations on distinct spawns and in sync on each new map. The six legacy 4-spawn maps were deliberately not regenerated: golden plays on deu and legacy skirmish must play exactly as before; 5+ nation rooms now pick a new theatre or the random map.

### M5.5 Docs (done, docs only; no SIM_VERSION or protocol change)
- **Goal:** update docs/country-facts.md (Iran row and section, rewording, bloc rationale with sources, GDP pending note) and the CLAUDE.md commands (test:relay).
- **Accept:** a review of neutral tone (no politician names, no religion or ethnicity, no villain framing).
- **Done:**
  - docs/country-facts.md: superpowers and partner countries split, Iran row (GDP "pending") and section, partner grants, the GDP pending note (how to fill it from the same IMF vintage), bloc rationale rows quoted from src/config/blocs.ts with a source per claim (agreements by published title, no signatories named), tone rules; the retired passive names stay only in the design and backlog.
  - New docs/player-guide.md (getting in, nations and partners, support powers and superweapons, roles, diplomacy and alliance modes, AI difficulties, maps, winning and remnant surrender, sound defaults, controls), docs/developer-guide.md (architecture, determinism rules, versioning, golden, checks, common changes, relay environment) and docs/README.md (index with status per document).
  - README.md rewritten: quick start (relay + app, solo testing, offline skirmish), every npm script, environment variables, project rules, deploy note. audio.md gained the bus defaults; the design doc's skirmish modes, map labels and victory rule (remnant surrender) now match the code.
  - Check: scripts/checkDocs.ts (`npm run docs:check`, also the last step of `npm run test:relay`) fails when the player guide misses a playable nation's traits / unit / superweapon / powers, a partner grant, bloc, skirmish mode (label and hint), AI difficulty, map (size, spawns), role, controls-card row, audio default or a diplomacy / surrender timing as the constants give it; when the fact sheet misses a country section, trait, GDP cell ("pending" for null) or an exact bloc rationale; when the developer guide misses a hash part, difficulty or mode id; when feed-schema.md's version or event kinds drift; when README misses an npm script or docs/README.md a file; on a broken relative link; and on a politician name, religion or ethnicity term or villain framing in any doc or player-facing config string.
  - Not done here: the CLAUDE.md "Commands" list (add `npm run lint`, `npm run test:determinism`, `npm run test:relay`, `npm run docs:check`) is left for the project owner to edit; README.md and docs/developer-guide.md carry the full list meanwhile.

### M5.6 Release checklist (done, docs and tooling only; no SIM_VERSION or protocol change; nothing deployed)
- **Goal:** deploy the relay (Fly/Railway) and Vercel together at each protocol bump.
- **Accept:** user confirmation before any Vercel deploy.
- **Done:** docs/release-checklist.md: the automated preflight, versions and golden, relay deploy configuration (one instance, `npm run relay:start`, TCP health check because plain HTTP gets 426, TLS, proxy/`TRUST_PROXY` rules), environment variables, the deploy order at a protocol or content-hash change (relay first, then Vercel with the owner's confirmation), content and tone review, audio muted by default, browser smoke tests (desktop, phone, online), and a "Last release record" table (baseline PROTOCOL_VERSION 27, SIM_VERSION 35, SIM_CONTENT_HASH 5c3ceece, FEED_SCHEMA_VERSION 2; no deploy was made). `npm run preflight` (scripts/preflight.ts) checks the release rules in scripts/releaseChecks.ts (audio master muted by default, a history line for the current SIM_VERSION, a non-watch `relay:start` script, the checklist lists every check and a parseable record, no version below the record; a protocol or hash change warns `coupled-deploy`; `--production` fails on a missing, `ws://` or localhost NEXT_PUBLIC_RELAY_URL, a non-https NEXT_PUBLIC_SITE_URL or MIN_PLAYERS below 2) and then runs typecheck, lint, test:determinism, test:relay and build with a summary of exit codes (`--static`, `--skip-build`, `--bail`). New `relay:start` script (`tsx server/index.ts`). Check: scripts/__checks__/release.ts in test:relay (the repo passes; each rule fires on a broken input).

## F: Fun gaps found in playtests

### F1 Base defence structures (done, SIM_VERSION 20)
- **Goal:** newcomers can defend the base without units (iter15: there were no base defences).
- **Files:** src/config/structures.ts (role 'defense', `weapon`, `armorClass`: gun_turret after the Barracks, missile_emplacement after the Radar), Simulation.ts (updateDefences, armour class, retaliation against defences, defences are not build anchors and claim no territory), config/ai.ts + AIController.ts (build orders, AI_DEFENCE_OFFSET_TILES toward the nearest hostile spawn), HUD (build-card "Def" badge and range/matchup line, selection hint, Field Orders step, sidebar order), renderer (sandbag gun pit / concrete missile revetment drawn in canvas, shots from the gun), matchAudio (defence shots).
- **Accept:**
  - `defences.ts` in test:determinism: a Gun Turret never fires with own and allied units in range, destroys a 5-rifleman squad attack-moving onto it (every shot at a hostile, kills credited), is no build anchor, deterministic; Hard AI builds 1-2 defences on the enemy side of its yard, Easy at most one.
  - SIM_VERSION 20 and the content hash change; golden re-recorded once with a history note in golden.ts (the engine change alone left golden byte-identical; the AI build orders moved it).
