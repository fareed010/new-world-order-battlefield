# Final design: five superpowers, shared-nation roles, blocs and diplomacy

Base: the "minimal-diff" synthesis (existing `MatchConfig.players` now lists NATIONS, a `playable` flag, partner grants). It also takes engine-first group alliances and the flush-time relay mirror, and player-experience UX. All three adversarial reviews were applied; the rejected or deferred items are listed at the end.
References: S = src/engine/Simulation.ts, T = src/engine/types.ts, SH = src/shared/types.ts, IDX = server/index.ts, C = src/app/play/[matchId]/game/controller.ts, AI = src/engine/ai/AIController.ts. The line numbers are from the reader map; check them when implementing.

## (a) Data model

Concepts:
- **Nation** = today's PlayerState (owns entities, credits, power, tech, fog, stats).
- **Seat** = one human socket or one AI controller.
- **Alliance** = a canonical group id per nation.

### src/shared/roles.ts (NEW, pure TS; shared by engine, relay, client)
- `ROLE_PRESIDENT=1, ROLE_PREMIER=2, ROLE_MINING=4, ROLE_MILITARY=8, ALL_ROLES=15`; `ROLE_ORDER=[PRES, PREM, MINING, MIL]`.
- `ROLE_TITLES`: "President", "Premier", "Mining Command", "Chief of Defence". These are generic and used for every nation.
- `COMMAND_ROLE_MASK: Record<CommandType, RoleMask>` (the coarse table in (c)). `RELAY_COMMAND_TYPES = ['SEAT_LEFT']` has mask 0 and is handled by a separate path (see (b)).
- `DEFAULT_ROLE_SPLITS` (in join order):
  - 1 seat: [15]
  - 2 seats: [PRES|MIL, PREM|MINING]
  - 3 seats: [PRES|MINING, PREM, MIL]
  - 4 seats: [PRES, PREM, MINING, MIL]
- `effectiveRoles(seats)`:
  - If nobody has claimed a role, use the defaults.
  - Otherwise claims stand, and each unclaimed bit goes to the seat with the fewest roles (ties go to the lowest order).
  - Every role always ends up with exactly one holder.
- `maxClaimable(seatsInNation) = ceil(4 / seatsInNation)` while other seats in the nation have no claim (anti-hoarding).
- `reduceRoles(seats, cmd, nationDefeated)` is a pure reducer for ASSIGN_ROLE, SEAT_LEFT and CLAIM_VACANT_ROLE. The sim and the relay mirror both use it. It rejects `seat === RELAY_SEAT_ID` as a target.
- `MAX_SEATS_PER_NATION=4`. `RELAY_SEAT_ID='#relay'`; it sorts before every other id in `compareCommands` because the comparison is on code units.

### src/shared/types.ts
- PROTOCOL_VERSION bumps at every step that changes the wire format or sim semantics (see backlog).
- New `SIM_CONTENT_HASH`: a 32-bit FNV hash, computed at module load, over `SIM_VERSION` plus the JSON of COUNTRIES, BASE_UNITS, BASE_STRUCTURES, BLOCS, the partner grants and the role tables.
  - It is sent in CREATE_ROOM/JOIN_ROOM and stored in `MatchConfig.contentHash`.
  - The relay rejects mismatches with VERSION_MISMATCH, and a client refuses START_MATCH on a mismatch.
  - This also covers data-only changes such as Iran, the partner grants and the reworded passives.
- `MatchConfig.players[]` lists nations: `{id, name, slot, countryId, blocId?: BlocId|null, partnerId?: CountryId|'domestic'|null, control?: 'human'|'ai', aiDifficulty?}`.
  - `partnerId` absent or null means no grant. `'domestic'` means DOMESTIC_GRANT. The sim never reads partnerMode or BLOCS.
  - Online nation ids are `n-${countryId}`; skirmish keeps 'human' and 'ai-N'.
- `MatchConfig.seats?: {id, name, nationId, roles, order, kind:'human'|'ai'}[]`.
  - The sim validates them identically on every client:
    - ids unique across seats and nations, not '' and not RELAY_SEAT_ID
    - nationId known
    - roles within 15
    - each nation's roles a partition; if not, fall back to `effectiveRoles`
  - Every nation that ends up with no valid explicit seat gets an implicit seat `{id: nationId, roles: ALL_ROLES, order: 0}`. With no `seats` at all, the behaviour is hash-identical to today.
- `MatchConfig.diplomacy?: 'blocs'|'open'|'locked'` (default 'open'; with no blocIds this is today's free-for-all).
- `CommandBase.playerId` now means the SEAT id.
- New sim command types:
  - Diplomacy: `PROPOSE_ALLIANCE{to}`, `RESPOND_ALLIANCE{from, accept}`, `CANCEL_PROPOSAL{to}`, `VETO_PROPOSAL{to}`, `LEAVE_ALLIANCE{}`
  - Roles: `ASSIGN_ROLE{seat, role}`, `CLAIM_VACANT_ROLE{role}`
  - Production: `CANCEL_QUEUE_ITEM{producerId, index}`
  - Relay only: `SEAT_LEFT{seat}`
- Lobby:
  - `LobbyPlayer` becomes a seat: `countryId` is the nation joined, `slot` is the nation's slot or -1, and new fields `claimedRoles`, `roles` (effective) and `order`.
  - `LobbyState` adds `partners: Record<CountryId, CountryId|'domestic'|null>`, `nationLocked: Record<CountryId, boolean>` and `blocPreview` (who starts solo because of the cap).
- RoomSettings: drop `uniqueCountries`. Add `diplomacy`, `maxSeatsPerNation` (1-4, default 4), `partnerMode: 'off'|'bonus'` (default 'bonus') and `aiNations: {countryId, difficulty}[]`. `maxPlayers` caps HUMANS (at most 8).
- ErrorCodes:
  - Add `NATION_FULL, NATION_LOCKED, NO_SPAWN, ROLE_TAKEN, ROLE_LIMIT, NOT_PLAYABLE, PARTNER_INELIGIBLE, NOT_ENOUGH_NATIONS, FORBIDDEN_ROLE, RATE_LIMITED, VERSION_MISMATCH`.
  - Remove `COUNTRY_TAKEN`. `PARTNER_TAKEN` is not needed because partners are non-exclusive.
- Feed: `match_over{winnerId, winnerIds?}`, `FeedBattle.winners?` (`winner = winners[0]` is kept), `FeedPlayer.commanders?: string[]`. Versioned as feed schema 2 (`FEED_SCHEMA_VERSION`, negotiated by `SUBSCRIBE_FEED.schema`), see docs/feed-schema.md.
- `STATE_HASH_PARTS` adds 'diplomacy', 'ai' and 'derived', appended at the end.
- Chat: `CHAT{text, channel?: 'all'|'nation'|{to: CountryId}}`. `{to}` is a direct message to every seat of that nation, used for diplomacy.

### src/engine/types.ts
- PlayerState (nation) adds:
  - `blocId` and `partnerId` (from config, not hashed)
  - `allianceId` (= minimum index in the group)
  - `leaveAtTick` (-1 = not leaving), `joinedTick`, `rejoinCooldownUntil`, `abandonedAtTick` (-1)
  - `lastSellTick`
  - stats `alliancesFormed` and `alliancesLeft`
- `SeatState{id, name, nationIndex, roles, order, active, kind, lastCommandTick}`.
- `ProductionItem` adds `seatIndex`, which records who queued it so that queue caps and cancel rights can be enforced.
- SimState adds:
  - `seats` (sorted by id)
  - `proposalExpiry: Int32Array(n*n)` (directed)
  - `pairCooldownUntil: Int32Array(n*n)`
  - `maxAllianceSize = (n+1)>>1`
  - `winnerMask` (n ≤ 16, asserted)
  - `miningRally` per producer (hashed)
- `winnerId` is derived from `winnerMask` (the lowest-index winner).
- `Entity.ownerId` stays a nation id.

### src/config
- **countries.ts**
  - CountrySpec adds `playable`, `defaultBloc` and `partnerGrant?`.
  - `PLAYABLE_COUNTRY_IDS = [china, iran, russia, united_kingdom, usa]` and `isPlayableCountryId`. `COUNTRY_IDS` still means every defined country.
  - The sim fallback for an invalid country becomes `PLAYABLE_COUNTRY_IDS[0]` (this ships with the content-hash bump).
  - `getCountryTechTree(countryId, partnerId=null)` merges the grant as a third passive. Cache key: `${countryId}|${partnerId??''}`. With null the result is byte-identical to today.
  - New field `soloNationIncomePct` (default 100) for optional seat-imbalance compensation.
- **blocs.ts** (NEW, data only): `BLOCS`, `NONALIGNED_PARTNERS`, `DOMESTIC_GRANT` ("Domestic Supply Chains") and `blocOf()`.
- **roles.ts** (NEW): `unitDuty(def)` and `structureDuty(def)` read `duty?` data in units.ts and structures.ts. A unit with `replaces` inherits the duty of the unit it replaces.
  - Units:
    - harvester, engineer, hover_transport = MINING (engineer and hover_transport also MIL)
    - recon_buggy = MINING|MIL
    - mcv = PREM
    - default = MIL
  - Structures:
    - refinery, naval_yard (logistics) = MINING|PREM
    - superweapon_site = PRES|PREM
    - default = PREM
- No country names appear in sim branches.

## (b) Commands and the diplomacy state machine

### Sim `applyCommand`, in order
0. If `cmd.playerId === RELAY_SEAT_ID`, accept only SEAT_LEFT. Apply it through `reduceRoles` even if the seat's nation is defeated, with no other gates, then return. Any SEAT_LEFT from another sender is dropped.
1. Look up `seat = seatsById.get(cmd.playerId)`; drop the command if there is none or the seat is inactive.
2. `nation = nations[seat.nationIndex]`; drop if the nation is defeated.
3. Drop if `(COMMAND_ROLE_MASK[type] & seat.roles) === 0`.
4. Set `seat.lastCommandTick = tick`, then dispatch `(nation, seat)`.

### Entity-level checks
- `ownUnits(nation, ids, roles)` requires `unitDuty & roles` (or a `dutyOverride`, later). This covers MOVE, ATTACK, LOAD (both the transport and the boarders) and UNLOAD.
- BUILD_UNIT needs the unit's duty.
  - Non-MIL-duty units go in right behind the active item; this priority insertion is deterministic.
  - Each seat may have at most `MAX_QUEUED_PER_SEAT = 6` items per producer.
- BUILD_STRUCTURE needs the structure's duty. MCV deploy needs PREM.
- CANCEL_QUEUE_ITEM: allowed to the seat that queued the item, or to PREM or PRES. Refunds as today.
- REPAIR: PREM on any structure; MINING on mining-duty structures and captured tech buildings.
- SELL: PREM only. In a nation commanded by more than one seat: at most one structure per `SELL_INTERVAL = 20` ticks per nation, and never the nation's last construction yard (single-seat nations sell as today; these guardrails, like the queue cap and priority insertion, arbitrate between seats). Captured tech buildings can never be sold (they only change hands).
- SET_RALLY: MIL sets the producer rally; MINING sets `miningRally`, which non-harvester MINING-duty units use. Harvesters ignore both, as today.
- USE_POWER: PRES.
- ATTACK and capture (`tickCapture`) require `isHostile(nation, target owner)`. Neutral tech structures keep their existing exclusions.

### Diplomacy (PRES only; ignored in 'locked'; the target must be a known, non-defeated nation other than the issuer)
Definitions:
- A proposal is live iff `proposalExpiry[i,j] > tick`.
- `lead(g)` = the lowest-index non-defeated member of group g (a defeated member keeps its frozen membership and the canonical group id, but no longer leads). A target that is a defeated grouped member redirects to the lead like any member.

**PROPOSE_ALLIANCE{to}.** Requirements:
- The two sides are hostile.
- Neither side is leaving or in its `rejoinCooldownUntil`, and `tick ≥ pairCooldownUntil[i,j]`.
- Exactly one side is solo, so groups never merge.
- If the issuer is in a group, the issuer is `lead(group)`. If the target is in a group, the proposal targets that group's lead.
- The merged size is ≤ maxAllianceSize.
- **No-collusion rule:** after the merge, at least one non-defeated nation outside the merged group must remain.
- The issuer has fewer than 2 live outgoing proposals, and there is no live i→j proposal already.

If a live j→i proposal exists, this counts as accepting it. Otherwise set `proposalExpiry[i,j] = tick + PROPOSAL_TTL`.

**RESPOND_ALLIANCE{from, accept}.** Requires a live from→issuer proposal.
- Accept:
  - Re-check every PROPOSE condition.
  - The solo nation joins the group and ids are re-canonicalised.
  - Only the newcomer gets `joinedTick = tick`.
  - Clear both directions of the proposal; increment alliancesFormed on both sides.
  - Drop proposals that are now invalid.
- Decline: clear the proposal and set `pairCooldownUntil[both] = tick + DECLINE_COOLDOWN`.

**CANCEL_PROPOSAL{to}.** Clears the issuer's own proposal and sets `pairCooldownUntil[i,j] = tick + CANCEL_COOLDOWN` (anti-spam).

**VETO_PROPOSAL{to}.** Any member of a group can cancel a live proposal between its group's lead and `to` (either direction). This sets the decline cooldown. As a result, no member is pulled into an alliance against its will.

**LEAVE_ALLIANCE{}.** Requirements: the group has more than one member, the issuer is not already leaving, and `tick ≥ joinedTick + MIN_MEMBERSHIP`. It sets `leaveAtTick = tick + LEAVE_NOTICE`.

**`updateDiplomacy()`** runs right after commands in `step`:
1. Clear proposals with `expiry ≤ tick` and proposals that involve defeated nations.
2. Apply due leaves in index order: the nation becomes solo with a pair cooldown of REJOIN_COOLDOWN against each former partner (polish loop 66, SIM_VERSION 73; before, `rejoinCooldownUntil = tick + REJOIN_COOLDOWN` blocked it from allying with anyone, and the field now stays 0), the group is re-canonicalised, its proposals are cleared, and alliancesLeft is incremented.
3. Abandonment:
   - A nation with no active seat (human or AI) gets `abandonedAtTick = tick`, if it is still -1.
   - When `tick ≥ abandonedAtTick + ABANDON_GRACE`, the nation is defeated through the existing path, and its structures become neutral husks.
   - When a nation is defeated, set `leaveAtTick = -1`; its membership freezes.

Constants (src/engine/constants.ts):

| Constant | Value |
|---|---|
| PROPOSAL_TTL | 1200 |
| LEAVE_NOTICE | 600 |
| MIN_MEMBERSHIP | 1200 |
| DECLINE_COOLDOWN | 1200 |
| CANCEL_COOLDOWN | 200 |
| REJOIN_COOLDOWN | 3600 |
| MAX_OUTGOING | 2 |
| ABANDON_GRACE | 1200 |
| VACANT_ROLE_IDLE | 3600 |
| SELL_INTERVAL | 20 |
| MAX_QUEUED_PER_SEAT | 6 |

State machine per nation pair (i solo, or i the lead of a group):
```
HOSTILE --PROPOSE(i→j)--> PENDING(i→j) --RESPOND accept / crossed PROPOSE--> ALLIED
PENDING --RESPOND decline / VETO--> HOSTILE + pairCooldown
PENDING --CANCEL--> HOSTILE + short cooldown
PENDING --expiry ≤ tick / defeat--> HOSTILE
ALLIED --LEAVE (after MIN_MEMBERSHIP)--> LEAVING(notice 600)
LEAVING --tick ≥ leaveAtTick--> HOSTILE + rejoinCooldown on the leaver
LEAVING --leaver defeated--> ALLIED (frozen)
```

### Role and seat commands
- **ASSIGN_ROLE{seat, role}** (PRES): `role` is a single bit, and the target seat is active and in the same nation. Seats with `kind:'ai'` may not issue it. Giving away PRES is allowed. A seat left with 0 roles spectates its nation.
- **CLAIM_VACANT_ROLE{role}**: any active seat in the nation may issue it. It succeeds if the current holder is inactive, or its `lastCommandTick ≤ tick - VACANT_ROLE_IDLE`. The coarse mask for it is ALL (any seat).
- **SEAT_LEFT{seat}** (relay only): marks the seat inactive. Its roles go to the active seat of the same nation with the lowest order. If none is left, the roles stay and the abandonment timer starts.

## (c) Role permissions

| Command | Coarse mask (relay + first sim gate) | Fine sim rule |
|---|---|---|
| MOVE, ATTACK, LOAD, UNLOAD | MIL\|MINING\|PREM | per-unit duty (MCV = PREM) |
| BUILD_UNIT | MIL\|MINING\|PREM | unit duty; non-MIL units get priority insertion; per-seat queue cap |
| CANCEL_QUEUE_ITEM | all | the seat that queued it, or PREM/PRES |
| BUILD_STRUCTURE | PREM\|MINING\|PRES | structure duty (refinery/naval_yard MINING\|PREM; superweapon_site PRES\|PREM; else PREM) |
| REPAIR | PREM\|MINING | MINING on mining-duty and captured tech structures |
| SELL | PREM | multi-seat nations: 1 per 20 ticks, never the last yard; never a tech building |
| SET_RALLY | MIL\|MINING | MIL: producer rally; MINING: miningRally |
| USE_POWER | PRES | support powers + superweapon |
| PROPOSE / RESPOND / CANCEL / VETO / LEAVE, ASSIGN_ROLE | PRES | VETO: any member's President; PROPOSE/RESPOND: lead when grouped |
| CLAIM_VACANT_ROLE | all | holder inactive or idle 3600 ticks |
| SEAT_LEFT | relay only | special path, step 0 |

HUD sections and the roles that can use them:

| HUD section | Roles |
|---|---|
| Tool strip | Repair: PREM, or MINING on mining structures. Sell: PREM. |
| Structures grid | PREM (refinery and naval yard also MINING; superweapon site also PRES) |
| Unit tabs | by duty |
| Deploy MCV | PREM |
| Unload | whoever may command the transport |
| Superweapon bar, SupportPowers.tsx | PRES |
| Diplomacy actions, Assign role | PRES (everyone can view; others get "Suggest to President") |
| Production queue cancel | own items, or PREM/PRES |
| Funds, power, minimap, legend, header, chat, results, map ping | everyone |

- Disabled controls stay visible, dimmed, with "Held by <name> (<title>)".
- Map ping ("Directive") is a relay CHAT-style message with coordinates. It is render-only and never enters the sim.

## (d) Alliance semantics

Predicates (O(1), public on Simulation):
- `isAllied(a,b)` = a===b, or both non-neutral with the same allianceId.
- `isHostile(a,b)` is the asymmetric betrayal rule: `a!==b && (!isAllied(a,b) || (leaving(b) && !leaving(a)))`.
  - The remaining members may fire on a nation in its leave notice at once.
  - The leaver may not fire on them until `leaveAtTick`.
  - It derives from hashed `leaveAtTick`, so it is deterministic.
- `sharesVision(a,b)` = a===b, or allied and neither is leaving. Vision drops the moment the notice starts.

Where they apply:
- **Targeting**: S:1179 (ATTACK), S:1787 (auto-acquire), S:1812 (an order on a target that is no longer hostile is dropped next tick), and AI:373.
- **Damage**:
  - Splash: hostile only.
  - `damage()`: if `byPlayer` is set, differs from the owner and `!isHostile(byPlayer, owner)`, it returns early (defence in depth).
  - Support-power strikes and DoT, like superweapons, hit everything except allied nations. The firer's own units are still hit, as today (legacy free-for-all play is unchanged).
  - Repair power: own entities only.
- **Vision**: updateFog computes membership from allianceId on every call (no cached lists). An entity lights every nation n with `sharesVision(owner,n)`. `getVisibility` returns the merged array.
- **Territory**: a closest-claim tie between allied nations goes to the lower index; a hostile tie makes a border (0 stays 0). `inOwnTerritory` is unchanged.
- **Placement**: allied, non-leaving ground units do NOT block footprints, and `placeStructure` pushes them out the same way as own units (S:1313, S:1456).
- **Checkpoints**:
  - Units are counted per nation.
  - Contested only if a hostile pair is present.
  - If every present nation is in one alliance including the current owner, the owner holds.
  - Otherwise progress goes to the nation with the most units; ties go to the lowest index.
- Credits, power, superweapon, tech and tech-building income stay per nation.
- **Starting alliances**:
  - 'blocs' and 'locked': nations are processed in slot order and join their bloc's group if it is below the cap, otherwise they start solo.
  - The rule is neutral and stated in the lobby: when a bloc exceeds the cap, its highest-slot members start solo. The host can reorder slots.
  - 'open': everyone starts solo.
- **Victory**:
  - The defeat rule is unchanged (no own structure, armed unit or MCV), plus abandonment, plus remnant surrender (playtest 5, SIM_VERSION 31/33): a nation that loses its last structure surrenders REMNANT_SURRENDER_TICKS (900, 45 s) later, or MCV_SURRENDER_TICKS (2400, 2 min) later while it still has an MCV; deploying or regaining a structure stops the clock.
  - The check runs while running, when there were at least 2 nations at the start.
  - 0 alive: draw.
  - All alive nations share an allianceId: winnerMask = every nation with that allianceId, including defeated members, whose membership is frozen.
  - The no-collusion rule in PROPOSE/RESPOND means a merge can never be the event that ends a match. Victory always comes from a defeat.

## (e) Iran and the former nations

**Iran** (id `iran`, playable, defaultBloc 'eurasian')
- Tagline: "High plateau between two seas; energy and heavy industry". Colour #84cc16 (lime; was teal #14b8a6, too close to the UI accent).
- Passive 1, "Energy Reserves": powerOutputPct 115, harvestYieldPct 110 (EIA: 3rd-largest proved oil reserves, 2nd-largest gas reserves).
- Passive 2, "Steel and Vehicle Industry": vehicle cost 92% (worldsteel 2024: 31.0 Mt, 10th worldwide; automotive is the largest non-hydrocarbon industry).
- Unique unit (default) `zagros_battery`, "Zagros Rocket Battery":
  - a mobile rocket artillery that replaces artillery
  - hp 280, range 11; the other stats are derived from artillery so that its cost/value matches the other uniques
  - the sprite falls back to artillery
  - The drone variant is dropped (see Rejected findings).
- Superweapon "Plateau Dust Front": damage_over_time, radius 4, 10/tick for 240 ticks (2400 total, within the existing DoT budgets; doubled with every DoT superweapon in playtest 4, which also stops repairs inside a hostile damage field; polish loop 46 made every superweapon armour-piercing and tuned each so a centred hit destroys a 2000 hp Construction Yard). Described as weather and terrain.
- Support powers: recon_drone, emergency_repair. Starting units: mcv, 3 rifleman, engineer.
- COUNTRY_FACTS.iran:
  - IRN, Tehran [51.42, 35.70]
  - population 91,567,738 (World Bank 2024); land area 1,531,595 km²
  - terrain text from the Factbook
  - `gdp: null`, shown as "pending" (the type widens to `number|null`) until the value is pulled from the IMF Oct 2024 WEO
  - no conflict-damage figures
- Rewording (same numbers):
  - China "Mass Mobilization" → "Manufacturing Scale"
  - China "Hardened Conscripts" → "Standardised Kit"
  - Japan "Disciplined Defence" → "Seismic Engineering"

**Germany, Japan, Australia, Brazil**: `playable:false`. They stay fully defined, so facts, maps, sprites, trees and the determinism configs stay valid. They are removed from the human pickers.
- **Role 1, partner asset**:
  - Partners are non-exclusive; several nations may pick the same partner.
  - The President picks one in the lobby, or the default is used.
  - Every grant is in one value class, asserted by a unit test, and shown in the same card style.

| Partner | Grant | Eligible |
|---|---|---|
| Germany | Engineering Partnership: vehicle hp 108% | Atlantic–Pacific |
| Japan | Robotics Partnership: vehicle speed 108% | Atlantic–Pacific |
| Australia | Resource Partnership: harvestYieldPct 108 | Atlantic–Pacific |
| Brazil | Riverine Logistics: naval cost 90%, naval speed 110% | any nation |
| Domestic Supply Chains | structureCostPct 95 | any nation (the default when nothing is picked) |

- **Role 2, AI nation**: a partner may be added as a whole AI nation (`control:'ai'`, ALL_ROLES, full old spec). This is available in skirmish and, once the LocalAIDriver lands, online.
  - In skirmish it goes to whichever side has fewer nations.

## (f) Starting blocs (shown as "starting alignment only")

| Bloc | Superpowers | Partners | Rationale (factual background) |
|---|---|---|---|
| Atlantic–Pacific Partnership | United States, United Kingdom | Germany, Japan, Australia | US and UK NATO founders (1949); Germany in NATO since 1955; US–Japan treaty (1960); Australia in ANZUS (1951) and AUKUS (2021). |
| Eurasian Partnership | Russia, China, Iran | (any non-aligned or domestic) | Russia–China treaty (2001); China–Iran 25-year agreement (2021); Russia–Iran strategic partnership treaty (2025, not a mutual-defence pact); all SCO members. |
| Non-aligned | none | Brazil | BRICS founder, independent foreign-policy tradition, trades with both groups. |

- Lobby copy: "Starting alignment loosely based on present-day agreements; not a judgement. Presidents can change alliances in the match."
- Each bloc gets one row of equal length, with no partner counts.
- In 5-nation 'blocs' play the cap is 3, so the start is 2 vs 3. The lobby shows the seat-count balance warning described in (i).

## (g) AI

- `isEnemy` → `sim.isHostile(me, owner)` plus the existing filters. `enemySpawn` skips non-hostile nations. Power targeting skips a cluster that has an allied non-own entity within the radius.
- Constructor `new AIController(sim, seatId, difficulty)`:
  - It resolves the nation from the seat.
  - Seed: today's per-nation seed (from the nation's slot), XOR `imul(order, K2)`. A seat with order 0 adds 0, so a single ALL-roles seat keeps today's seed and the golden hashes; co-nation AI seats get different seeds.
  - The role mask is re-read from `sim.state.seats` on every think.
  - Subsystems run according to the mask: PREM, MINING, MIL, PRES.
- Diplomacy policy uses no RNG:
  - Accept from the same bloc if the rules allow. A non-aligned AI accepts the strongest live proposer (ties go to the lowest index). Decline otherwise.
  - Never leave or veto.
  - In 'open' mode, from think 3 on, propose to the lowest-index same-bloc hostile solo nation.
  - AI seats never issue ASSIGN_ROLE.
- Ally assist: the intruder scan also covers allied construction yards within 24 tiles.
- **Online AI (LocalAIDriver)**:
  - Every client runs the same AI seats from tick 0, inside the lockstep loop at the same point SkirmishHost uses (after stepping T-delay).
  - It merges their commands locally into TICK T in compareCommands order.
  - The AI seats are declared in `MatchConfig.seats` with `kind:'ai'`, and the relay mirror treats them as static.
  - The private AI state is hashed as part 'ai': `rng.state`, waveSize, thinks and sorted attacker ids.
  - Vacant-role AI controllers are created only when the sim applies SEAT_LEFT, never from lobby or relay timing.
- **Skirmish**:
  - The human picks from PLAYABLE nations.
  - Modes (`src/lib/skirmish.ts`, as built in M4.5): Free-for-all (`ffa`, the default; builds the legacy config byte for byte), Open, Balanced blocs (sides are levelled by dropping the excess bloc member to solo), Blocs and Locked.
  - Blocs and Locked are greyed out when there are more nations than the map has spawns, and play as Balanced blocs.

## (h) Relay / lobby

- Seats join nations with SELECT_COUNTRY:
  - Allowed while waiting and not ready.
  - Errors: NOT_PLAYABLE, NATION_FULL, NATION_LOCKED, NO_SPAWN (counts nations, plus AI nations).
  - The first seat takes the lowest free nation slot; the last seat to leave frees it.
- `LOCK_NATION{locked}`: only the first seat of a nation may send it. The host may `KICK{seat}`.
- `CLAIM_ROLES{roles}`: a subset of 15, disjoint from the other seats' claims, and within `maxClaimable`; otherwise ROLE_TAKEN or ROLE_LIMIT. Only seats whose effective roles changed are unreadied.
- `SELECT_PARTNER{partnerId|'domestic'|null}`: only the effective President, and only from the eligible set.
- `REORDER_SLOTS` (host). UPDATE_SETTINGS gains the new settings.
- Rate limit: a per-client token bucket of 10 lobby mutations per 5 s, otherwise RATE_LIMITED.
- `maybeStartMatch`:
  - Every human seat is ready and in a nation, and there are at least MIN_NATIONS nations, AI nations included.
  - It builds `players` (sorted by slot, with blocId and the resolved partnerId), `seats` (human effective roles plus AI seats), `diplomacy` and `contentHash`.
  - It initialises `room.seatRoles`.
- SUBMIT_COMMANDS:
  - Reject RELAY_COMMAND_TYPES.
  - Shape-check the payloads: strings of at most 64 characters, `accept` a boolean, `role` a single bit.
- flushTicks:
  - Sort tick T, including the `#relay` bucket, with compareCommands.
  - Walk the commands in order:
    - `#relay` SEAT_LEFT always passes and runs `reduceRoles`.
    - Other commands are dropped when `COMMAND_ROLE_MASK & seatRoles` is 0 (rate-limited FORBIDDEN_ROLE, logged with the type).
    - Surviving ASSIGN_ROLE and CLAIM_VACANT_ROLE commands run `reduceRoles`.
  - CLAIM_VACANT_ROLE's idle check uses the relay's own last-forwarded-tick per seat. This is the same data as the sim's, because the relay forwards exactly what the sim applies, minus role-forbidden commands, which the sim would also drop.
  - The defeated flag comes from agreed `player_defeated` feed events. Any divergence can only drop commands, never desync.
- leaveRoom (in game): create the `submissions[nextTick]` map if missing, append the `#relay` SEAT_LEFT, then flush. `#relay` never appears in seats, connectedIds, rosterIds or voters.
- Rejoin: WELCOME/START_MATCH issue a per-seat reconnect token. A reconnecting socket is mapped back to its old seat id, provided SEAT_LEFT has not yet been injected (the existing disconnect grace), so lockstep resumes. Otherwise the UI says "Leaving forfeits your roles."
- Chat: the 'nation' channel goes to seats with the same countryId; `{to}` goes to the sender's nation plus the target nation's seats. Pings are render-only.
- DESYNC: when one seat disagrees with the majority of nations, send DESYNC to that seat alone.
- Feed:
  - The tally is per NATION. A nation votes only if all of its connected seats reported the same JSON. Publish on a strict majority of nations that have at least one connected seat.
  - `sanitizeReport`: winnerIds unique, sorted, nation ids only and at most the nation count. Sim-event ids are nation ids only.
  - `publishAgreed` maps a nation to `{name, countryId, commanders}`. `winner = winners[0]`. match_started lists nations. commandersInBattle counts seats.

## (i) Client / HUD

- `localSeatId` (used by LockstepLoop, SkirmishHost and the controller cache key) and `localNationId` (every `ownerId ===` check, fog, minimap, FogMemory, RenderInput).
- **Gating**:
  - `issue()` pre-checks the mask and duty.
  - Box selection keeps only units the seat may command; other own units can be selected for info, with a lock icon.
  - Control groups are per seat.
  - Placement, tools, queue, deploy and power targeting return early with a hint.
  - Roles are read live from `sim.state.seats` on the 250 ms HUD pass, never from React state.
- **Allies**:
  - Right-click on an ally issues MOVE.
  - Allied entities render like own ones for visibility; FogMemory skips them; the minimap draws allied structures live.
  - Borders are drawn only between hostile nations.
  - Ally ring and legend pip; optional own/ally/enemy colour toggle.
  - A leaving ally shows a red countdown ring.
- HudSnapshot adds:
  - `seat`, `teammates`
  - `nations[{id, name, color, relation, leavingInS, blocName, proposalIn, proposalOut, defeated, canPropose, reason}]`
  - `winnerIds`, `queueOwners`, `spendLog`
- **New components**:
  - DiplomacyPanel (Propose / Accept / Decline / Cancel / Veto / Leave, with the reason shown when disabled; "Suggest to President" for others)
  - DiplomacyToasts, RoleBadges
  - TeammateList (Assign role…, Claim vacant role)
  - SpendLog, map ping
- **Results**:
  - "Allied victory: United States, United Kingdom".
  - Defeated allies see "Allied victory (eliminated)"; while the match continues, their overlay reads "Your nation has fallen. Your alliance fights on."
  - MatchStats has one row per nation with seat names, grouped by final alliance.
- **Lobby**:
  - The nation board: 5 cards grouped by bloc, then a partner row.
  - Each card shows seat slots, role chips (claim/auto) with "Mining Command alone is a light role", a partner picker for the President, and a lock toggle.
  - Bloc rationale rows, a cap preview ("Cap 2: highest-slot bloc member starts unaligned") and a balance warning when seat counts differ by more than 1.
  - Host settings: Diplomacy, Seats per nation, Partners, AI nations.
  - Country maps are labelled "Theatre: Germany" and so on (the procedural map "Field: …"). 5-nation rooms need a 6-spawn theatre (Russia, China, Iran, added in M5.4) or the procedural map.

## (j) State hash and determinism

New hash parts:
- **'diplomacy'**:
  - seats in id order: strHash(id), nationIndex, roles, active, lastCommandTick
  - per nation in index order: allianceId, leaveAtTick, joinedTick, rejoinCooldownUntil, abandonedAtTick, lastSellTick
  - proposalExpiry and pairCooldownUntil in index order
  - miningRally
- **'ai'**: one digest per AI seat (rng.state, waveSize, thinks, sorted attackers).
- **'derived'** (hash ticks only): per nation, a hash of the indices of tiles with vis===2, plus a hash of the territory grid.

Other hash changes:
- Core: winnerMask replaces the winner index.
- Players part: alliancesFormed, alliancesLeft.
- ProductionItem: seatIndex.
- Not hashed: blocId and partnerId, which come from config and are covered by the content hash.

Rules: integer and typed-array state only; no Map iteration in hashed paths; no new RNG draws in diplomacy; allianceIds re-canonicalised after every change; pair loops run i<j in index order.

determinism.ts additions:
0. Golden fixed-seed hashes, added before any change.
1. Iran config.
2. A blocs scenario covering:
   - allies are not auto-acquired
   - splash, strikes and DoT do not hurt allies
   - the superweapon still hits the firer's own units
   - fog is merged
   - territory ties follow the rule
   - checkpoints
   - winnerMask
3. A diplomacy script covering:
   - propose / accept / crossed propose / decline / cancel cooldown / veto / expiry (`expiry == tick` is unusable)
   - leave and cooldown
   - asymmetric fire during the notice
   - defeat during the notice freezes membership
   - the no-collusion refusal
4. Role-filter equivalence: a legitimate run versus the same run plus forbidden junk must give identical hashes.
5. The reducer's outputs equal the sim's ASSIGN/SEAT_LEFT/CLAIM_VACANT outcomes.
6. Shuffled submission order.
7. Implicit-seat synthesis with a partial `seats` list; invalid seat configs are dropped identically.
8. Abandonment.
9. SELL rate limit and last-yard rule; queue priority and caps.
10. A 6000-tick two-instance LocalAIDriver hash equality.

`npm run test:relay` covers the flush filter, `#relay` handling, role and partner errors, rate limits, the per-nation feed tally and rejoin.

## (k) Migration
See backlog.md:
- M1: engine
- M2: relay and lobby, including online AI nations before multi-seat
- M3: client
- M4: Iran, partners and AI
- M5: feed and docs

Every step:
- bumps PROTOCOL_VERSION or SIM_CONTENT_HASH whenever sim semantics, config content or the wire format change
- passes typecheck, lint, test:determinism and build

Vercel deploys need the user's confirmation. Releases follow docs/release-checklist.md (`npm run preflight`).

## (k2) Base defences (backlog F1)

- Data only in src/config/structures.ts: a structure with role `'defense'` carries a unit-style `weapon` (integer damage, warhead, range in tiles, cooldown in ticks, target layers) and an optional `armorClass` for incoming warheads (absent = `'structure'`).
- Engine (`Simulation.updateDefences`, after `updateUnits`): every complete, live defence of an undefeated nation keeps its target while it stays a hostile (`isHostile`), hittable, live unit in range (squared integer distance from the footprint centre); otherwise it picks the nearest such unit (id order breaks ties) at once after losing a target, else on its AUTO_ACQUIRE slot. Units only, never structures; allies and own units are never targeted, and `damage()` still refuses non-hostile damage. Low power halves the fire rate (`canProgress`).
- Defences are not build-zone anchors and claim no territory, so a turret line cannot creep a base forward. Idle units retaliate against a defence that hits them.
- AI: Easy builds one Gun Turret last; Normal and Hard build a Gun Turret after the War Factory and a Missile Emplacement later, `AI_DEFENCE_OFFSET_TILES` from the yard toward the nearest hostile spawn.

## (l) Risks and open questions

- **Balance, to playtest:**
  - the 2 vs 3 bloc start
  - grant parity
  - superweapon self-damage
  - the queue priority rule
  - the seat-imbalance compensation (`soloNationIncomePct`, default 100 = off)
- **Per-role budgets (SET_BUDGET)** are deferred. The current mitigations are the priority insertion, queue caps, cancel rights and the spend log. Revisit if playtests show starvation.
- **Rejoin** only works within the disconnect grace. After SEAT_LEFT the player is a spectator.
- **Spawns:** the legacy country maps have 4 spawns, so 5 nations need the random map or one of the 6-spawn RUS/CHN/IRN theatres (added in M5.4).
- **Content:** Iran GDP "pending"; no conflict figures; generic titles; bloc text is factual background only.
- **Protocol coupling:** client and relay must deploy together at every bump.
- **Performance:** the fog merge (at most 8 nations) and the 'derived' hash (about 37 KB every 100 ticks) need profiling.
- **Relay versus sim mismatch** can only drop commands. Log FORBIDDEN_ROLE.

## Rejected findings (one line each)

- Lens 0 #5 option (a), engine-hosted AI with a hashed pending queue: rejected in favour of option (b), the hashed AI digest plus static AI seats in the relay. It reaches the same safety with far less engine churn.
- Lens 2 #2 VICTORY_HOLD timer: not adopted. Lens 1 M2's no-collusion merge rule already makes a merge unable to end a match, so a second mechanism would be redundant.
- Lens 2 #3 `TRANSFER_UNITS`/`dutyOverride` ("ore guard"): deferred, not rejected outright. The duty additions (transport, buggy, naval yard, captures, miningRally) give Mining enough to do for v1.
- Lens 2 #3 "cap the default at 3 seats unless maxSeatsPerNation is 4": rejected. It is tautological; 4 seats can only exist when the cap is 4. The light-role warning covers the concern.
- Lens 2 #4(b) per-role budgets: deferred. Integer allowance accounting would touch every spend site; parts (a), m3 queue caps and cancel cover the abuse now.
- Lens 1 M3(a) a nation lead approving every join: replaced by the lock toggle plus host KICK. Per-join approval adds a lobby round-trip state machine for little gain.
- Lens 1 m7 resolving partner picks in slot order: superseded by making partners non-exclusive (lens 2 #12).
- Lens 2 #5 SELL veto by the President: not adopted. The SELL rate limit, the last-yard rule and ASSIGN_ROLE cover griefing; the President instead gets superweapon-site build rights, queue cancel and map pings.
- Synthesis "AI runs on every client, gated at step 10": not rejected but reordered, because lens 2 #9 is valid. Online AI nations now land in M2, before multi-seat.
- Synthesis Iran drone unit: dropped for zagros_battery (lens 2 #17). It avoids a politically loaded choice and duplicating the recon_drone power.
- No other finding was rejected. Everything else above was applied as stated.
