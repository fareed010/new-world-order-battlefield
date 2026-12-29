# World Crisis: design of the theatre mode

Loop 121, 2026-12-26; corrected the same day by a sceptic's review against the code (section 22 says what changed and why). Built by loops 122-132 (`loops/121-real-war.md`). Everything here is decided: ids, types, commands and rules are fixed; numbers marked **(knob)** may be tuned by the loop that owns
them, in `src/config/theatre/` only. If code and this file disagree while building, fix one of them in the same commit.

Units: 1 tick = 1/20 s. Distances in tiles, speeds in subtiles (1/256 tile) a tick. "Side" = one belligerent nation (`PlayerState`). "State" = a neutral neighbour. "Chair" = one role bit. All values are integers.

## 1. A match in one paragraph

Two sides, the USA and Iran, 15-25 minutes. Each side has eight chairs, held by people or by one bot. There is no ore, no harvester, no power grid and no Construction Yard. Bases stand on the map from the first tick; money
arrives by itself and the Finance Minister splits it between six services; each service buys and commands its own things. Every number a player must follow is one of three: **money** (his purse), **store** (bought, waiting) and **ready** (loaded, can go now). Most fighting is done by **flights** (missiles, drones, jets) sent from a base, ship or launcher at a target
with one command. Ground and naval units are the ordinary units of the game and can be ridden as today. Neighbours open their airspace and bases to whoever treats them better. A side loses when its **will** reaches zero.

Reused unchanged: lockstep, entities, pathfinding, spacing, direct control, defences' and units' weapons, veterancy, production queues, transports, checkpoints (as island posts), fog, chat plumbing, 3D world.
New: `src/config/theatre/` (data), `src/engine/theatre/` (rules), `src/engine/ai/cabinet/` (bots), and small gates in `Simulation.ts`.

## 2. Setting, versions, ids

```ts
// src/shared/types.ts
export type TheatreId = 'gulf' | 'proving';          // 'proving': small test field on map 'irn', never offered to players
interface MatchConfig  { theatre?: TheatreId }       // absent = no rule of this file applies; old configs replay exactly
interface RoomSettings { theatre: TheatreId | null } // default null
interface MatchSeat    { vacant?: true }             // kind 'human'; nobody sits there yet (starts inactive, roles 0)
```

- `matchConfigFor(theatre, ...)` in `src/config/theatre/match.ts` builds the config for the relay **and** for solo play. Always: `mapId` from the theatre, `diplomacy: 'locked'`, `spacing`, `longGuns`, `bigFights`, `finalRules` true;
  `mapEvents`, `airlift`, `raids`, `navies`, `steadyWar`, `lastingOre`, `objective`, `partnerId` absent.
- `players` are exactly the theatre's two sides, slot order as in the data. Nation id `n-<country>`, bot seat `ai-<country>` (both existing helpers), vacant seats get their ids from the caller. **The relay must
  mint a `randomUUID()` for each**: it keeps all connections of all rooms in one map by id (`clientsById`), so a fixed id such as `s-usa-1` would let one match take over a seat of another. Solo needs no vacant seats.
- Versions: loop 122 sets `SIM_VERSION` 101 and `PROTOCOL_VERSION` 44; 126 sets sim 102; 127 sets sim 103. Later tuning bumps the sim only. **122 adds all commands, messages and relay field rules of this file at once** (commands of
  later loops are accepted and do nothing), so 126 and 127 never touch `server/` or `src/shared/`.
- `contentHash.ts` gets one table `theatre: { ...everything exported by src/config/theatre/index.ts }` (no tile data there: the lobby and the relay load this module; the gulf's zones are covered by its map digest). `golden.json` may not change; 122 adds a separate `theatreGolden.json`.
- Map ids: `THEATRE_MAP_IDS = ['gulf']` beside `COUNTRY_MAP_IDS`; `MapId`, `isMapId`, `getMapCatalogEntry`, `GEOREF`, `getMapDefinition` and the digests cover both. `MAP_CATALOG` (what skirmish and the lobby list) does **not** contain it:
  it is in `THEATRE_MAP_CATALOG`. The relay refuses `mapId: 'gulf'` without `theatre`, and `theatre: 'proving'` unless its test option `testTheatres` is on.

## 3. Chairs

The first four bits keep their value, so existing role code reads them correctly.

| Bit | Constant | Key | Title | Buys from its purse | Commands |
|---|---|---|---|---|---|
| 1 | `CHAIR_PRESIDENT` | `president` | President | nothing | war aim, envoys and requests to states, peace, hypersonic strike, hands out chairs |
| 2 | `CHAIR_DEFENCE` | `defence` | Defence Minister | batteries, radar, forward bases, interceptors, repairs | where they stand, fire policy, production priority |
| 4 | `CHAIR_FINANCE` | `finance` | Finance Minister | aid | budget split, grants, trade pacts, aid |
| 8 | `CHAIR_GROUND` | `ground` | Ground Forces | infantry, tanks, artillery, landing groups | those units |
| 16 | `CHAIR_NAVY` | `navy` | Navy | ships, submarines, mines | ships, their cruise missiles, minefields |
| 32 | `CHAIR_AIR` | `air` | Air and Missile Forces | jets, drones, missiles, launchers, helicopters | those, from bases, carriers and launchers |
| 64 | `CHAIR_SPECIAL` | `special` | Special Forces | teams | raids, sabotage, rescue |
| 128 | `CHAIR_INTEL` | `intel` | Intelligence | operations | spies, satellites, deception, counter-spies, reconnaissance drones |

`ALL_CHAIRS = 255`. `src/shared/roles.ts` gets a role set, passed as an optional last argument that defaults to today's four roles:

```ts
export interface RoleSet { all: RoleMask; order: readonly RoleMask[]; titles: Record<RoleMask, string>; splits: readonly (readonly RoleMask[])[]; maxSeats: number; commands: Record<CommandType, RoleMask>; botHeir: boolean }
export const NATION_ROLES: RoleSet;   // today's tables; maxSeats 4, botHeir false
export const CABINET_ROLES: RoleSet;  // order = bits ascending; maxSeats 9 (8 people + the bot); botHeir true
export const roleSetOf = (c: Pick<MatchConfig, 'theatre'>): RoleSet;
```

`isRoleMask`, `isRolePartition`, `effectiveRoles`, `commandAllowed`, `isSingleRole`, `reduceRoles` take it. `popcount4` becomes a general popcount. `ROLE_TITLES` stays as it is (docs check reads it).
Places that read a role constant directly today and must read the item's duty in a theatre: `cmdSetRally` (MILITARY / MINING), `mayRepair` and `cmdBuildStructure` (PREMIER), `cmdCancelQueueItem` (own seat, else PREMIER / PRESIDENT). In a theatre the holder of the item's duty may
set its producer's rally point and cancel it, so whoever takes a chair can also clear what the bot had queued.

**Lobby claims.** In a crisis room a person claims any set of chairs with `CLAIM_ROLES`; the only refusals are `ROLE_TAKEN` and "not a mask within 255". No anti-hoarding rule: the bot holds what nobody claimed. A person who claimed nothing gets one
chair at start, the first free one of `CHAIR_OFFER = [AIR, NAVY, DEFENCE, INTEL, GROUND, FINANCE, SPECIAL, PRESIDENT]`, in join order.

**Duties.** `unitDuty(def)` and `structureDuty(def)` keep reading `def.duty`; theatre blueprints always set it, to exactly one bit. The rule "an item outside MILITARY duty goes first in the queue" and the sell limits of guarded nations are off in a
theatre; the per-seat queue cap stays.

## 4. Seats, bots and handover

- **One bot seat per side**, kind `'ai'`, order 99, holding every chair no person holds. Inside it one small program per chair runs for each bit it holds now. So handover is only a role bit moving, and it is instant: a bot command already planned for a
  later tick is dropped by the existing role gate.
- `MatchConfig.seats` for a side: the people of the lobby (own seat ids, their chairs), then vacant seats up to 8, then the bot. Nine always online; solo has the person and the two bots only. A side may start with no person at all. `initSeats` accepts `vacant` (inactive, roles 0) and checks that the
  roles of the non-vacant seats partition 255; otherwise the bot gets every unclaimed bit.
- **Take a chair:** `CLAIM_VACANT_ROLE { role }`. In a cabinet it also succeeds at once when the holder is the bot. From a person it works only after `VACANT_ROLE_IDLE` (3 min) without a command, as today.
- **Give a chair back:** new `RELEASE_ROLE { role }`: from the issuer to the bot. The bot is refused.
- **Hand out:** `ASSIGN_ROLE { seat, role }` by a human President, to any active seat or the bot. In a cabinet a person's **last** chair cannot be taken away this way.
- **Idle people:** new `PRESENT {}` (any seat, no effect but `lastCommandTick`). The client sends it at most every 30 s, only after real input. The simulation itself checks every 100 ticks (not the bot program): a chair whose person has been silent for `VACANT_ROLE_IDLE` moves to the bot seat;
  the person takes it back with one press.
- **Leaving:** `SEAT_LEFT` gives all chairs to the bot seat (`botHeir`) instead of the lowest-order person. `surrender` is ignored, abandonment never starts (the bot seat is always active). A driven unit is released, as today.
- **Joining a running match:** new relay-only command

```ts
interface SeatJoinedCommand extends CommandBase<'SEAT_JOINED'> { seat: PlayerId; name: string; roles: number }  // from RELAY_SEAT_ID only
```

  `reduceRoles`: the seat must exist, be inactive and belong to a cabinet. It becomes active with those of `roles` that the bot holds now, and `lastCommandTick` = this tick
  (otherwise the idle rule would empty its chairs within 5 s; `applyRoleCommand` must copy that field back too). If the bot holds none of them, it gets the first bot-held chair of `CHAIR_OFFER`; if the bot holds none at all, the first chair of `CHAIR_OFFER` held by the person of that side with the most chairs
  (ties: higher order). With at most 8 people and 8 chairs that person has at least two, so everyone who joins has a chair. `name` sets `SeatState.name` (display, not hashed).

### Relay (all in loop 122)

- `MAX_PLAYERS_CAP` 16 in crisis rooms (8 elsewhere); `maxSeatsPerNation` 8; `aiNations` forced empty; `SELECT_COUNTRY` accepts only the theatre's sides; a crisis room starts with one ready person. The theatre is chosen when the room is made and stays (`UPDATE_SETTINGS` can only list or unlist it); `LOCK_NATION` and `REORDER_SLOTS` are refused.
- Everybody in the briefing always has a side (the wished one, else the thinner) and a chair: whoever claims more chairs than there are left for the others loses the first of `CHAIR_OFFER` among his, as `SEAT_JOINED` would do. Nobody is unreadied by that. `partnerMode`, `diplomacy` and `mapEvents` of the room are ignored.
- `JOIN_ROOM`, `JOIN_LISTED` and `QUICK_PLAY` get optional `countryId?: CountryId; chair?: number`; `QUICK_PLAY` also `theatre?: TheatreId`. In a **running** crisis they succeed while the side has an inactive human seat, fewer than 16 people play, and
  `nextTick < JOIN_UNTIL_TICK = 16_800` (14 min). Without `countryId`: the side with fewer people, ties the first slot. Without `chair`, or if a person holds it: the first bot-held chair of `CHAIR_OFFER`.
- Such a join takes the inactive seat with the lowest order as the connection's id (as REJOIN does), resets that seat's token and replay counters, and answers `REJOINED` with `joined: true` and `nextTick`, then the whole tick log. The seat is treated like a parked seat that
  is catching up: nobody waits for it until its first submission for a tick not yet broadcast. `SEAT_JOINED` is injected at **that** moment, not before, so no chair stands empty while a slow computer replays.
- Whoever leaves a running crisis and keeps his connection gets a new id (`WELCOME`): his seat may be given to somebody else, and an id names one connection.
- A seat held for a dropped person (`PARKED_HOLD_MS`) is not free for a newcomer. A join is refused (`LISTING_GONE`, or the next room for `QUICK_PLAY`) when the tick log no longer starts at tick 0. The joiner gets a roster entry in `lobby.players` (`connected: false` until caught up) and only the chat lines of
  `'all'` and, from then on, of his side: `room.chat` keeps each line's channel, and private lines are never replayed to a different person.
- Dropped connection in a crisis: grace 3 s instead of 15 s (option `crisisGraceMs`; none from a seat's third drop on, so one bad line cannot keep freezing 15 people), stall timeout 5 s instead of 30 s **once the seat has submitted its first tick** (a slow loader keeps today's 30 s), then the seat is parked **and** `SEAT_LEFT` is injected at once, remembering its chairs. A REJOIN within `PARKED_HOLD_MS` (45 s) injects
- Slow pages (`noteWaits`, `benchSlow` in `server/relay.ts`; numbers in `server/crisis.ts`): the relay adds up how long the others waited for each seat after half of them had answered. More than 4 s within 20 s (8 s while the page warms up, 2 s for a line that was too slow before) and the match goes on without it: the bots take its chairs, it keeps its connection, and it counts as a break of the line. It plays again after ten seconds of answers at a steady distance.
- Patience (`Credit`, `chargeHold`): besides that, one address may cost the others about 5 s in a match beyond the first second of each wait, however it does so: silence, a lost socket, a reconnect that never catches up, leaving and joining again. It refills by a second in two minutes. Once it is used up, that line is put aside at its next wait of 2 s, and whoever joins from that address must first show ten seconds of good answers. A seat that is still catching up is never waited for longer than a silent one.
- A person (`Person`, `Room.persons`) is not his seat: chat and mark limits, the state of his line and the public `LobbyPlayer.person` stay with him when he leaves and joins again by the same connection, or by a new one from his address while nobody else plays from there. Of a bad line, a housemate inherits only used-up patience, and nobody is removed for the breaks of another.
- What a client says about others is checked: a false `player_defeated` counts for nothing in a crisis; the ping it reports is never taken as longer than its answers need; orders are limited to 128 KiB at once and then 4 KiB/s a seat, so that the tick log lasts for everybody who joins; joining a running war is limited to 6 at once and then 4 a minute for each address, and all replays of the relay together write at most 1,200 ticks in 25 ms.
- Removing somebody: the host alone on his own side in a private room; in a room strangers could find, a side of three or more needs a second voice of its own; a line that fails again and again, or is put aside for being slow, by the host alone or by the only other person; anybody by most of the others. People of one address have one voice together, unless everybody in the room plays from it. The second person removed from one address closes the room to that address; those inside stay. `ERROR KICKED` says who wanted it (`removedBy`).
  `SEAT_JOINED` with the remembered mask when it has caught up. The same happens to a REJOIN **inside** the grace that has more than a second to replay (a reloaded page), so nobody waits for a reload either. With nobody connected at all the match stands still for grace and hold, then the room closes. `Room.seatLeft` becomes "currently left", so a seat may leave and join many times. When the hold is over the client joins again as a newcomer instead of showing "away too long".
- `filterTick` mirrors `SEAT_JOINED`, `RELEASE_ROLE` and bot heirs through the same `reduceRoles`. Bot commands never reach the relay, so the bot issues no role command at all. The idle rule is one shared function,
  `reduceIdle(seats, tick)` in `src/shared/roles.ts`, called after the commands of every tick divisible by 100 by both the simulation and the relay's mirror. The two agree on everything but the bot seats' `lastCommandTick`, which no rule reads.
- What needs no connection is in `server/crisis.ts`; the proof is `server/__checks__/crisis.ts` (sixteen people with real simulations) and `crisisAbuse.ts` (one case for each way somebody could spoil the war for others).
- Listings: `OpenMatch` gets `theatre?: TheatreId; running?: true; people?: Record<CountryId, number>`. Running crisis rooms with room stay listed.
- Budgets per connection stay (64 commands, 512 ids, 8 KiB a tick). `commandIdCount` also counts `sourceIds`. Desync votes stay per nation, among its connected people; when the two sides give no majority, most of the people decide, so that a single false hash warns only its sender. A seat that sends no hash is left out after 100 ticks.

**Solo.** The same config with one person (seat id `human`) and `SkirmishHost(sim, 'human', [])`: `LockstepLoop` already drives `kind: 'ai'` seats through `LocalAIDriver`. `LocalAIDriver` picks `CabinetBot` instead of `AIController` when `config.theatre` is set; both
satisfy `interface SeatBot { readonly playerId: PlayerId; update(): LocalCommand[]; stateDigest(): number }`.

## 5. Talk

```ts
export type ChatChannel = 'all' | 'nation' | { to: CountryId } | { chair: number } | 'presidents';
interface ChatSendMsg    { quick?: QuickId }            // with quick, text is ignored and filled in by the relay from QUICK_TEXT
interface MapPingSendMsg { mark?: 'look' | 'attack' | 'defend' | 'danger' | 'land' }   // default 'look'; forwarded in MapPingMessage
```

- `{ chair }`: the person in that chair of the own side, plus the sender. If the bot holds it, only the sender gets the line back; the client then offers the matching request (below). `'presidents'`: the holders of both President chairs; only a
  President may send. A crisis defaults to `'nation'`.
- `QUICK_TEXT` (`src/shared/talk.ts`): `yes` Yes. `no` No. `wait` Wait for me. `ready` I am ready. `help` I need help here. `attack` Attack here. `cover` Cover this place. `launching` Launching now. `money` I need money. `thanks` Thank you. `well_done` Well done.
  `enemy_here` Enemy here. `peace` Let us talk peace. `careful` Save interceptors.
- Existing limits stay: 200 characters, 5 lines and marks in 5 s, invisible characters stripped, text rendered as text. New `server/wordFilter.ts`: about 60 English stems of slurs and threats, matched on letters after folding case, accents, common digit swaps, stretched and spaced-out letters, replaced by
  `***`; some match only a whole word, so that fire retardant and rapeseed pass; also applied to player names. The list lives only there. Applies to every room.
- **Mute** is local to the client (`rts:muted` in local storage, by `LobbyPlayer.person` for the match, as seats change hands, and by name after it): hides lines and marks of that person. No reporting.
- **Bots speak** without the network: each client turns `TheatreNews` entries (section 13) of its own side with `chair` set into side-channel lines "Navy (bot): Two boats lost off Jask." At most one line per chair every 8 s, one in all every 2 s.

**Requests to a chair** are a command, because bots run in the simulation: `ASK_CHAIR { chair, ask, target }`, any seat, to a chair of its own side. One live request per chair, the newest wins, it lives 1,200 ticks. A person sees it as a card, a bot obeys if it can and says so.

| `ask` | To | The bot does |
|---|---|---|
| `strike` | AIR, NAVY | next launch goes to the known enemy target nearest the tile (within 8) |
| `cover` | AIR, NAVY, DEFENCE | AIR: fighter patrol over the tile. NAVY: warships within 6 tiles of it. DEFENCE: next battery there if it may be built |
| `scout` | INTEL | satellite or reconnaissance drone over the tile |
| `land` | GROUND | next landing group goes to the coast nearest the tile |
| `hold` | GROUND, NAVY | all idle units go there and stay |
| `raid` | SPECIAL | sabotage of the enemy structure nearest the tile (within 8) |
| `money` | FINANCE | grants 600 from the treasury to the asker's first spending chair, if it is there; once a chair each 1,200 ticks |
| `court` | PRESIDENT, FINANCE, INTEL | works on the state at that tile next |

## 6. The theatre and its map

```ts
// src/config/theatre/types.ts
export interface TheatreDefinition {
  id: TheatreId; name: string; blurb: string; mapId: MapId;
  sides: readonly [SideSpec, SideSpec];
  states: readonly StateSpec[];                       // at most 14
  sites: readonly SiteSpec[]; lanes: readonly LaneSpec[]; }
export interface SideSpec { countryId: CountryId; home: TilePos; offMap: boolean; aims: readonly AimId[]; exports: readonly ExportSpec[];
  units: readonly { typeId: UnitTypeId; x: number; y: number; count: number }[]; stock: Partial<Record<StockId, number>>; purses: readonly number[]; startGrants: readonly { stateId: string; level: GrantLevel }[] }
export interface StateSpec { id: string; name: string; standing: readonly [number, number]; laneId: string | null; mapChar: string }   // standing per side index
export interface SiteSpec { id: string; name: string; typeId: StructureTypeId; x: number; y: number; owner: CountryId | null; stateId: string | null }  // owner null = a state's own base; x, y = top-left tile
export interface LaneSpec { id: string; name: string; x: number; y: number; radius: number }
export interface ExportSpec { id: string; name: string; credits: number; siteId: string | null; laneId: string }
export type GrantLevel = 0 | 1 | 2 | 3;               // none, overflight, base, supply
```

**The Gulf**: map `gulf`, **224 x 176 tiles**, `GEOREF.gulf = { lon0: 54, scale: 583.3752095877473, originX: 112, originY: 411.1 }`. That is 43-65 E, 22.49-37.40 N; one tile is 9.8 km in the middle. No lenses. Checked against Natural Earth 1:10m for this document: the
strait stays 5-7 tiles wide, the Gulf and the Arabian Sea are one body of water, and every footprint below lies on the ground it needs, once the islands are painted as described next (`src/engine/__checks__/theatreMap.ts` holds the map to all this).

- Zones come from `zonesOf(theatreId)` in `src/config/theatre/zones.ts`, imported by the engine and the match page only: the gulf's are `zones` in `gulf.json` (optional field of `MapDefinition`), those of `proving` are built from rectangles in `proving.ts`. Format: `height` rows of `width` characters: `.` sea or nobody, `u`/`r` home of side 0/1, else a state's `mapChar`. Tiles within one of a border are `.`, so a road along a border troubles nobody.
- Tiles: same characters as other maps. Coast, borders, rivers and lakes from Natural Earth 1:10m, mountains from the same elevation tiles as the world map: the crests of the ranges only (about 4 % of the land), so that all of Iran, and each state, is one ground region and the rock stays cheap to draw. Rivers: Tigris, Euphrates, Shatt al Arab, Helmand, Harirud and Atrek, with a ford about every eight tiles and open banks beside it. No ore, no fords across the strait. Islands under 3 tiles are drawn as 3x3 land: Kharg
  (tiles 74-76, 99-101), Kish, Larak (135-137, 126-128), Sirri (116-118, 136-138), Lavan. Bahrain at least 5x6, clear of the coast by one water tile. Qeshm keeps one water tile to the mainland.
- A site may move up to 3 tiles to fit the ground. The final integers are in `gulf.ts`, not in the JSON: the lobby and the relay load `gulf.ts`, and tile data must not come with it. `spawns` holds the two `home` tiles. `validateTheatre(theatre, map)` (`src/config/theatre/validate.ts`) checks: footprints on right ground, all water sites in one water region, zone characters known, every country's stretch of ground in one piece with room to build. `scripts/generateTheatreMap.ts` writes no map that fails it.
- The batteries both sides start with are sites too (`bat_*` in `gulf.ts`).

Sites of Iran (`owner: 'iran'`, `r`):

| id | type | tile | id | type | tile |
|---|---|---|---|---|---|
| `cc_tehran` | command_centre | 85,24 | `air_shiraz` | air_base | 98,97 |
| `cc_isfahan` | command_centre | 88,58 | `air_bandar` | air_base | 134,120 |
| `cc_kerman` | command_centre | 142,87 | `air_chabahar` | air_base | 173,139 |
| `air_tehran` | air_base | 80,19 | `sea_bandar` | naval_base | 138,124 |
| `air_hamadan` | air_base | 57,27 | `sea_bushehr` | naval_base | 78,104 |
| `air_dezful` | air_base | 54,60 | `sea_chabahar` | naval_base | 178,145 |
| `mis_khorram` | missile_garrison | 54,49 | `army_ahvaz` | army_base | 59,75 |
| `mis_kerman` | missile_garrison | 134,97 | `army_bandar` | army_base | 140,117 |
| `mis_semnan` | missile_garrison | 106,25 | `army_tehran` | army_base | 91,28 |
| `rad_bushehr` | early_radar | 85,108 | `oil_kharg` | oil_terminal | 74,99 |
| `rad_bandar` | early_radar | 143,122 | `oil_abadan` | oil_terminal | 56,85 |
| `rad_ilam` | early_radar | 39,49 | `oil_asaluyeh` | oil_terminal | 97,117 |
| `post_qeshm` | sea_post | 132,127 | `post_kish` | sea_post | 111,130 |
| `post_jask` | sea_post | 150,139 | | | |

USA (`owner: 'usa'`, `offMap: true`, home 191,165): `sea_anchorage` fleet_anchorage at 191,165, `sea_logistics` fleet_anchorage at 205,158 (both water, beyond any state's coast). Its homeland is a panel, never a border on the map.

States and their bases (owner null). Standing is (USA, Iran). Game values, chosen from public basing, treaty and trade ties and then for balance.

| id | Name | char | Standing | Lane | Sites (type at tile) |
|---|---|---|---|---|---|
| `kwt` | Kuwait | `k` | 45, 0 | hormuz | `kwt_air` air_base 44,97; `kwt_sea` naval_base 54,101 |
| `bhr` | Bahrain | `b` | 55, -20 | hormuz | `bhr_sea` naval_base 80,131 |
| `qat` | Qatar | `q` | 35, 22 | hormuz | `qat_air` air_base 84,145 |
| `are` | United Arab Emirates | `e` | 35, 5 | hormuz | `are_air` air_base 117,157; `are_sea` naval_base 121,144 |
| `sau` | Saudi Arabia | `s` | 35, -10 | gulf | `sau_air` air_base 46,158; `sau_sea` naval_base 73,129 |
| `omn` | Oman | `o` | 24, 24 (wary 15) | oman | `omn_air` air_base 146,166; `omn_sea` naval_base 157,160 |
| `irq` | Iraq | `i` | 18, 33 | gulf | `irq_air` air_base 13,52; `irq_army` army_base 31,78 |
| `pak` | Pakistan | `p` | 10, 15 (wary 20) | oman | `pak_air` air_base 209,136; `pak_sea` naval_base 197,147 |
| `afg` | Afghanistan | `a` | -10, 10 | none | `afg_air` air_base 196,52 |
| `tkm` | Turkmenistan | `t` | 0, 20 | none | `tkm_air` air_base 178,5 |

The tiny corner of Turkey and of Uzbekistan is zone `.` and scenery. Start grants: USA base in Bahrain and overflight in Kuwait; Iran overflight in Iraq and in Turkmenistan.
The seed moves every standing by up to 6 either way (`standingSpread`), so matches differ. Kuwait stands about at the 45 that a base needs; Iraq is about an envoy away for Iran; Qatar, Iraq and Oman can be won by either side. A **wary** state needs that much more goodwill before it lends bases (`grantNeeds`), and offers to mediate instead.
Lanes: `hormuz` 137,131 r 6; `gulf` 91,128 r 8; `oman` 173,151 r 9.

Start forces: **USA** 1 carrier 175,157; 4 destroyers around it and 1 behind it at 178,160; 2 submarines in the rear at 183,158; 1 landing group beside the anchorage and 1 off Bahrain; at Bahrain sam_medium and sam_point. Store: cruise 8, strike_jet 2, fighter 8, recon_drone 3, drone 12.
**Iran** 5 ballistic, 2 cruise and 3 drone launchers near 66,57 / 117,84 / 157,113; 6 missile boats and 2 submarines at the naval bases; 2 light tanks, 6 riflemen and 1 artillery at each army base; sam_long at Tehran and Bandar Abbas, sam_medium at Isfahan, Bushehr and Kerman, sam_point at every
oil terminal. Store: ballistic 20, cruise 24, drone 60, strike_jet 8, fighter 6, recon_drone 4. All loads and magazines start full, on top of the store. **(knob)**

## 7. Money

`PlayerState.credits` is the **treasury**. `SideState.purses: number[8]` by chair index (log2 of the bit). Every cost is charged to the purse of the item's duty: a private pair `funds(p, duty)` / `charge(p, duty, n)` in `Simulation` replaces direct `credits` use in production, building,
repair, sell and refunds; without a theatre both are `p.credits`.

Every 100 ticks (5 s), per side **(knob)**:

| Source | Credits | Stops when |
|---|---|---|
| Homeland | 150; 190 from minute 12, 240 from minute 17 (`WAR_ECONOMY`) | never |
| Each of three exports: Iran `oil_kharg`, `oil_abadan`, `oil_asaluyeh` (site and lane hormuz); USA three `Supply convoy` (no site, lane oman) | 25 | its site is down (section 8) or its lane is closed to this side |
| Trade pact with a state | 20 | the state's lane is closed to this side, or its goodwill falls below 0 |
| State at supply level | 30 | the grant ends |

A lane is **closed to a side** while the enemy's weight in it is at least 3 and larger than the side's own. Weight: destroyer or carrier 3, submarine 2, missile boat 1, own minefield 1. Merchant ships are scenery: they turn back; nothing can target them.

**Closed is not held.** Mines and troops on the shore help to close a lane, but the aim `strait` counts only while the side's own ships there weigh 2 or more and the enemy has none in it (`LANE_HOLD`): one boat or submarine stops the clock. The view carries what each side has there, as far as it is known (`lanes[].forces`).

**Upkeep** (`UPKEEP`). Interceptors and repairs have a line of their own: 70 each payday beside the purses, 1,000 at the start, at most 2,000. When it is empty the Defence purse pays, but never below 700, so its Minister can always decide on something.

**Each side's own way to fight** (`SideSpec`): `startLoads` (what is loaded at the start), `prices` (Iran pays 240 for a ballistic missile and 1,900 for a jet), `arms` (what its bots buy, best first), `reserves` (weapons the homeland sends at minutes 5, 10, 14 and 18, each wave larger; news `reserves`; `ships`: warships that come with a wave and only replace what was lost, never more than the side began with; news `fleet`; `launchers`: likewise for ballistic launchers, from minute 10, so that the missiles in store can be fired), `aimWords` (the strait is "Keep the strait open" for the USA).

Payout: `SET_BUDGET { shares }`, **six** integers 0..100 whose sum is at most 100, order defence, ground, navy, air, special, intel. Each purse gets `floor(income * share / 100)`, the rest goes to the treasury (so any single slider can move without touching the others). Default `[16, 9, 13, 20, 6, 6]`. `GRANT_FUNDS { chair, amount }` moves
100..5,000 from the treasury at once. A purse holds at most 12,000; the overflow stays in the treasury. Start: treasury 1,500, defence 3,500, special 1,500, each other service 1,000 **(knob)**. Iran has 1,800 more for its defence (many bases over a wide country) and 400 more for its navy (yards at the strait).

`BUY { item, count }` (count 1..24) moves stock into the side's store at once, paid from the buyer's purse (who holds two chairs that may buy it pays from the fuller purse); the reload time of section 9 is the only delay. No deliveries, no lead times.

| `StockId` | Chair | Cost each | | `StockId` | Chair | Cost each |
|---|---|---|---|---|---|---|
| `drone` | AIR | 70 | | `strike_jet` | AIR | 1,300 |
| `cruise` | AIR, NAVY | 260 | | `fighter` | AIR | 1,100 |
| `ballistic` | AIR | 420 | | `recon_drone` | AIR, INTEL | 160 |

`cruise` and `recon_drone` have two chairs: the purse of the buyer's chair pays (the lower bit if it holds both); the store is shared.
**Interceptors, mines and teams are never bought ahead.** A magazine refills by itself and each round is paid as it is loaded, from the upkeep and then from the Defence purse (section 10); with no money there it stays empty, so "running out of interceptors" is an empty purse everybody can see. Mines and operations are paid when ordered.

## 8. Forces on the map

`theatreTechTree(countryId, theatre)` returns a `CountryTechTree` with the same units and structures for both sides but for the pairs of `SIDE_NUMBERS` (no national bonuses in this mode), `supportPowers: []`, and no prerequisites. Reused units have the stats of `BASE_UNITS` after `LONG_GUNS` and `ARMY_MODIFIERS`.

Each side reads the names of its own weapons and sees and hears its own machines. They are in `src/config/theatre/arms.ts` (a type, a short name for the card, and the slot of `src/app/arsenal` it looks and sounds like) and nothing else: no number, and no claim. `theatreTechTree` puts them on as the last step.
They are not in `src/config/theatre/index.ts`, so a name never changes the content hash. What a neighbour lends keeps its plain name and model (`isLent`). A side has its own numbers for a weapon only in `SIDE_NUMBERS` of `forces.ts`, with the few words its card says of it; no other card may say that it is better, and each claim is worked out from the numbers (`src/app/arsenal/__checks__/crisisArms.ts`), and a gun whose common numbers are of another kind is not drawn or heard as the nation's (`gunOf` in `src/app/arsenal/index.ts`).

| Unit | Duty | Built at | Cost | Ticks | HP / armour | Speed | Sight | Weapon and launch load |
|---|---|---|---|---|---|---|---|---|
| rifleman, rocket_trooper, recon_buggy, light_tank, heavy_tank, artillery | GROUND | army_base, forward_base, and an air_base in a state | as today | as today | as today | | | as today |
| `landing_group` | GROUND | naval_base, fleet_anchorage | 2,400 | 600 | the ship is a `hover_transport` | | | aboard: 2 light_tank, 2 rifleman, 1 rocket_trooper |
| attack_helicopter | AIR | air_base | 1,000 | 320 | as today | | | as today |
| `ballistic_launcher` | AIR | missile_garrison, forward_base | 900 | 400 | 260 / 10 light | 22 | 4 | 2 ballistic; stealth |
| `cruise_launcher` | AIR | missile_garrison, forward_base | 800 | 360 | 260 / 10 light | 24 | 4 | 4 cruise; stealth |
| `drone_launcher` | AIR | missile_garrison, forward_base | 500 | 260 | 200 / 0 light | 26 | 4 | 6 drone; stealth |
| `missile_boat` | NAVY | naval_base, fleet_anchorage | 500 | 240 | 380 / 15 light | 38 | 7 | ap_rocket 60, range 7, every 50 ticks, ground; lays mines |
| destroyer | NAVY | same | 1,300 | 460 | 1,300 / 45 heavy | 20 | 9 | as today, range 9, 270% against submarines (`hunts`); 4 cruise; air defence (section 10) |
| `submarine` | NAVY | same | 1,000 | 420 | 520 / 25 heavy | 17 | 6 | ap_rocket 160, range 5, every 90 ticks, ships only, 230% against destroyers and carriers (`hunts`); 2 cruise; stealth |
| `carrier` | NAVY | cannot be bought | value 8,000 | | 3,200 / 35 heavy | 14 | 9 | 6 strike_jet, 4 fighter, 2 recon_drone, 8 drone; air defence |

`UnitDefinition` gets `launches?: Partial<Record<FlightKind, number>>`, `airDefence?: BatteryId`, `stealth?: true`, `carries?: { unitTypeId; count }[]`, `naturalPrey?: 'ships'`. Today a structure has one `productionQueue` and a unit one `producedBy`; that cannot say "built at three kinds of base", so in a theatre
`pickProducer`, `cmdBuildUnit` and the queue screens ask one table instead, `THEATRE_BUILDS: Record<StructureTypeId, readonly UnitTypeId[]>` in `forces.ts` (the entity still has one queue). `isInState` for the air base is `zone at its tile != own home`. A side must be able to use every card it is
shown: `usableCards(view, chair)` hides a card with no source on the map now and none that could be built (the USA has no missile garrison, so no ballistic card until it has a forward base). `landing_group` produces the ship and its passengers (`transportId` set) in one step and never exists as an entity.

| Structure | Duty | Cost | Ticks | HP / armour | Size | Sight | What it does |
|---|---|---|---|---|---|---|---|
| `command_centre` | fixed | | | 3,200 / 40 | 3x3 | 7 | will 100; sensor |
| `air_base` | fixed | value 3,000 | | 2,200 / 25 | 4x3 | 7 | holds 6 strike_jet, 4 fighter, 2 recon_drone, 6 drone; builds helicopters, in a state also ground forces; sensor |
| `naval_base` (water) | fixed | value 2,400 | | 2,000 / 25 | 3x3 | 7 | builds ships; repairs own ships within 5 tiles |
| `fleet_anchorage` (water) | fixed | value 6,000 | | 3,600 / 30 | 3x3 | 9 | builds ships, repairs own ships within 5 tiles; will 100; air defence; sensor |
| `army_base` | fixed | value 2,000 | | 1,800 / 25 | 3x2 | 6 | builds ground forces |
| `missile_garrison` | fixed | value 2,400 | | 2,400 / 45 | 3x2 | 5 | builds launchers; own launchers within 6 tiles reload twice as fast |
| `early_radar` | DEFENCE | 900 | 300 | 700 / 10 | 2x2 | 8 | sensor, far (section 11) |
| `oil_terminal` | fixed | value 1,500 | | 1,200 / 10 | 2x2 | 5 | export |
| `sea_post` | post | | | cannot be destroyed | 1x1 | 6 | taken by standing beside it, exactly the `border_checkpoint` rules, 400 ticks |
| `sam_point` | DEFENCE | 500 | 200 | 500 / 25 | 1x1 | 5 | battery |
| `sam_medium` | DEFENCE | 1,300 | 360 | 650 / 15 | 2x2 | 6 | battery |
| `sam_long` | DEFENCE | 2,400 | 500 | 700 / 15 | 2x2 | 7 | battery |
| `forward_base` | DEFENCE | 2,200 | 500 | 1,200 / 20 | 3x2 | 6 | holds 3 strike_jet, 2 fighter, 1 recon_drone, 6 drone; builds ground forces and launchers |

**The four pairs** (`SIDE_NUMBERS`), of equal worth; what is not named is as above. The scout has no card: the list "Ground forces" orders it. The bots buy all of it: main tanks, scouts and missile boats too (`ARMY_MIX`, `ARMOUR_LEAST` in `ai/cabinet/ground.ts`, `BOATS_LEAST` in `navy.ts`; `theatreArsenal.ts` checks it).

| Slot | USA | Iran |
|---|---|---|
| recon_buggy | JLTV: 330, hp 380 / 15, speed 40, machine gun every 12 ticks | Safir: 235, hp 165 / 0, speed 52, ap_rocket 40, range 6, every 42 ticks, 62% against light |
| heavy_tank | Abrams: 940, hp 970 / 38, speed 21, 84 every 48 ticks, stops two rockets or drones (back after 400 quiet ticks) | Karrar: 810, hp 825 / 34, speed 21, 70 every 43 ticks |
| `missile_boat` | Mark VI: 570, hp 425 / 17, speed 35 | Zolfaghar: 485, hp 360 / 14, speed 43 |
| `sam_point` | Sgt Stout: 520, battery `point` | Majid: 480, battery `point_far`: range 7, 2 shots, 30 rounds of 25 every 24 ticks; drone 50, cruise 45, jet 25, no helicopter: with 55 it shot down so many that only 39 of 100 rescues worked |

**FPV drones** (`MatchConfig.drones`, off until every new battle has them; `config/theatre/drones.ts`). The Ground Forces train a drone team where they train infantry, at most two a side, and pay each launch from their purse. The rules are those of ordinary battles (`src/engine/drones.ts`), the numbers this war's own and the same for both sides; only the names differ (Archer FPV Team, Army FPV Team). A drone is never sent at a command centre or an oil terminal (`WeaponDefinition.spares`), and what belongs to a neighbour is no enemy. A `sam_point` jams within 7 tiles. The list "Ground forces" orders a team and sends its drones, and the report counts those that hit. The bots (`ai/cabinet/drones.ts`): Ground trains teams and sends drones at what is worth them and not known to be jammed, troops go for a crew they see, and Defence puts a `sam_point` where a drone comes in. Measure with `npm run crisis -- --drones`.

- `BUILD_STRUCTURE` in a theatre: buildable ground in the own home zone or in a state granting at least `base`, footprint gap at most 10 from an own complete structure (sea_post excepted). No territory or power rule. At most 24 bought structures a side.
- **Down:** a structure under 40% hp cannot launch, fire, reload, produce, export or serve as a sensor until repaired above it. So a base can be silenced without being razed. Repair is the existing `REPAIR`, by DEFENCE, from its purse.
- At most 60 units a side (passengers count); a full queue item waits. The Defence Minister's `SET_PRIORITY { chair }` (GROUND, NAVY, AIR or 0): that service's production runs at 140%, the other two at 90%; without a priority all run at 100%.
- **Trespass:** own ground units on a state's zone without a base grant are let through, and cost standing (section 12). No path is ever blocked; the order preview says it before the player confirms.

## 9. Flights

A flight is a group of equal munitions or aircraft moving together: one record, never an entity.

```ts
export const FLIGHT_KINDS = ['drone', 'cruise', 'ballistic', 'hypersonic', 'recon_drone', 'strike_jet', 'fighter', 'raid_helo'] as const;
export interface Flight {
  readonly id: number; readonly kind: FlightKind; readonly side: SideIndex; readonly sourceId: EntityId;   // -1 = the homeland
  count: number; readonly launched: number;
  phase: 'ready' | 'out' | 'loiter' | 'back';
  x0: number; y0: number; x1: number; y1: number;     // this leg, subtiles
  legStart: number; legEnd: number;                   // ticks; position is derived: x0 + trunc((x1 - x0) * k / n)
  arriveAt: number;                                   // over the target, whatever the leg; what withId waits for
  via: TilePos | null; target: TilePos; targetId: EntityId | null;
  loiterUntil: number;                                // 127 adds opId
  readonly trackedUntil: [number, number]; warned: boolean;
  shots: number }                                     // volleys fired by a patrol
// Lengths use isqrt (src/engine/math.ts), never Math.hypot; areas compare squares.
```

| Kind | Speed | Range | Damage each | Radius | Prepare | Reload each | Then |
|---|---|---|---|---|---|---|---|
| `drone` | 34 | 150 | 110 | 0 | 40 | 60 | spent |
| `cruise` | 72 | 140 | 280 | 1 | 40 | 160 | spent |
| `ballistic` | 128 | 120 | 420 | 1 | 100 | 300 | spent |
| `hypersonic` | 200 | any | 1,000 | 2 | 60 | | spent; at most 60% of a structure's max hp |
| `recon_drone` | 44 | 120 | | sees 8 | 40 | 100 | circles 1,200 ticks, returns |
| `strike_jet` | 88 | 85 | 520 | 1 | 60 | 100 | returns; ready after 900 |
| `fighter` | 104 | 60 | | guards 10 | 40 | 100 | circles 1,200 ticks, returns; ready after 500 |
| `raid_helo` | 52 | 70 | | | 80 | | an operation (section 12), returns |

**`LAUNCH { sourceIds, weapon, count, target, targetId?, via?, withId? }`**: 1..12 sources, count 1..24.
1. Allowed chair, checked again per source and not only by the command table (the bot may keep AIR after losing NAVY): AIR for every weapon, but not from ships except a carrier; NAVY for `cruise` from ships; INTEL for `recon_drone`. `raid_helo` and `hypersonic` are refused here.
2. Valid sources: own, not down, load above 0, path length source → via → target within range. The count is dealt one at a time over them in id order, up to each load.
3. Valid target: a tile that lies in the own or enemy home zone, on sea, or in a state with an enemy-owned structure within 2 tiles; `recon_drone` and `fighter` may go to any tile. With `targetId`: an enemy entity that is now visible or a contact (section 11; every base that stands from the start is one); `target`
   is then its tile or last known tile. Nothing else can be aimed at: no city, no merchant ship, no state's own base.
4. All flights of one command arrive together: each waits in `ready` for `longest path time - its own path time`, plus the kind's prepare time. A source destroyed during `ready` loses its flight. Loads drop when the command runs.
   `withId` names an own flight still `ready` or `out`: these flights then also wait so that they arrive on that flight's `arriveAt`, if they still can (else they go at once). One command carries one weapon and drones need 56 s where a ballistic missile needs 12, so without this a person could never do what the bot does:
   saturate a defence with several weapons at once, also from two chairs. On screen it is one switch, "Arrive with the drones".
5. `cruise`, `strike_jet` and `fighter` with a `targetId` re-aim the last leg every 20 ticks at the target while it is visible to the side; the others fly to the tile. When a target is no longer on the side's map, what flies at it (all but what falls from space) goes on to the nearest contact within `NEXT_TARGET_TILES` (14) of there: a base, or for what steers also a ship or launcher seen within the last 2 seconds; the salvo's owner is told.

**Arrival.** `count` munitions hit together: `count * damage`, warhead `he_shell`, on the target tile and radius, through the existing `damage()` with no source entity and the side as `byPlayer` (armour as usual; the side gets the kill, no unit gains rank, as the source may be gone). Allies do not exist here; own units are hit too.
**Loads.** Full at the start of the match, empty in what is built later. `Entity.load?: number[]` by flight kind index and `Entity.loadAt?: number[]` (tick of the next refill). A source with room takes one from the side's store per reload time. Returning aircraft go to the nearest own source of that kind within range (home first), are ready after the time above, and
count as store again; with no place left they are lost. Destroying a base or carrier destroys its loads.
**Lost aircraft.** Every strike_jet, fighter or raid_helo shot down has a 35% chance to leave a **crew** `{ id, side, x, y, untilTick: +2400 }` at the place. Rescue gives will +25; time running out costs 15.
**Airspace.** Drones, cruise missiles and aircraft whose path crosses a state's zone (sampled each tile at launch) without at least overflight cost standing (section 12). Ballistic and hypersonic missiles pass above. `via` is how to go round.
Limits: 96 flights alive; at most 48 a side, so one side cannot fill the sky; beyond that a new `LAUNCH` is refused with news `sky_full`.
**Hypersonic strike:** the President's `USE_POWER { powerId: 'hypersonic', target }`, one missile, ready 8,400 ticks (7 min) after the start and after each use. Flies from the side's `home`. Same target rule as step 3.

## 10. Air defence

| `BatteryId` | Where | Range | Shots a volley | Volley every | Magazine | Cost a round | Hit chance %: drone, cruise, ballistic, hypersonic, jet, helicopter |
|---|---|---|---|---|---|---|---|
| `point` | sam_point (USA) | 5 | 3 | 16 | 40 | 20 | 55, 40, 0, 0, 25, 50 |
| `point_far` | sam_point (Iran) | 7 | 2 | 16 | 30 | 25 | 50, 45, 0, 0, 25, 0 |
| `medium` | sam_medium, destroyer | 12 | 2 | 36 | 16 | 80 | 65, 60, 35, 0, 50, 60 |
| `long` | sam_long, fleet_anchorage, carrier | 22 | 2 | 20 | 8 | 240 | 0, 45, 75, 2, 55, 40 |

Recon drones count as drones, fighters as jets. Each tick, in entity id order, a battery whose volley is due and whose magazine is not empty picks the enemy flight that is tracked by its side, in range, allowed by the policy and has a chance above 0, with the soonest `legEnd`, ties by id. It fires
`min(shots, count, magazine)` interceptors; each rolls once at once with the theatre's generator; hits lower `count`. A magazine refills one round per 20 / 24 / 80 / 160 ticks (point / point_far / medium / long), not within 40 ticks of a shot, each paid from the upkeep, then from the Defence purse; in id order while the money lasts. Magazines are full at the start; a battery that is bought comes with half of one (`Entity.battery`).

`SET_FIRE_POLICY { policy }` (DEFENCE): `all`; `save` = long ignores drones, medium fires at them only while its magazine is more than half full; `hold` = only flights whose target is within 3 tiles of an own structure or ship. Default `save`.

A battery of a base that is down, or not finished, does nothing.

**Fighters on patrol** (`loiter`) engage tracked enemy flights within 10 tiles every 60 ticks, one shot per aircraft: drone 60, cruise 40, jets 45, helicopters 60, ballistic 0. Four shots each, then they return. (A patrol is one flight; `Flight.shots` counts them.) Strike jets do not shoot back; two hostile patrols within 10 tiles fight each other by the same rule.

Munitions that get through, target beside the batteries, 400 runs a row (`theatreWar.ts`); a dash was not measured with these chances:

| Attack | point | medium | long | point + medium | all three |
|---|---|---|---|---|---|
| 6 / 12 / 24 drones | 1.4 / 7.0 / 19 | 2.1 / 8.1 / - | all | - / 3.2 / - | - |
| 8 / 16 cruise | 5.6 / - | 5.6 / - | 4.3 / - | 3.2 / - | - / 7.4 |
| 2 / 4 / 8 ballistic | all | 1.3 / - / - | - / 0.3 / 3.5 | as medium | - |
| 4 / 8 jets | - | 3.0 / - | - / 3.5 | - | - / 2.0 |

Six ballistic against medium and long together: 1.0.

So a small attack fails against layers, a combined one saturates them, and magazines empty: 24 drones cost 1,680 and draw 15 shots. Loop 126 keeps these as test bands (±15%).

## 11. Seeing, contacts, warnings

- Fog is the existing one. Extra sight: `updateFog` also lights the circles of `theatre.revealers()` (recon drones, satellites, spotting teams); they are not stored zones, because a drone moves. Own flights of other kinds see nothing. All `fixed` sites are known to both sides from the start (public geography): their tiles start explored, their damage shows only while seen.
- **Stealth** units (launchers, submarines) are seen only by an enemy entity within 3 tiles, or while inside an enemy reveal zone, or for 160 ticks after they launched or fired. Submarines also within 6 tiles of a destroyer. One public query decides for everyone: `sim.canSee(nationId, entity): boolean`
  (outside a theatre: tile visibility, as now). The engine works it out once every 4 ticks into `Entity.seenBy` (one bit a side, hashed when set), so a query costs nothing. Engine target choice, renderer, `game3d`, sound, minimap and bots must use it for enemy entities.
- **Contacts:** `SideState.contacts: { id, typeId, x, y, tick, hpPct, site }[]`, everything a side knows of the enemy's launchers, ships and structures. `site`: a base that stands since the start; it is a contact from tick 0 and never forgotten. The others are renewed while seen and dropped after 1,800 ticks. All are
  dropped when the side sees the place empty. `hpPct` is what was last seen, or what the side's own strike left. Screens draw them as fading "last seen" marks; bots and `targetId` know nothing else.
- **Neutral states' own bases are nobody's enemy** (`isHostile` is false in a theatre when either owner is neutral): no unit fires at them and nothing damages them.
- **Sensors** track flights, checked every 4 ticks; tracking lasts while in reach plus 40 ticks:

| Sensor | jets | drone, cruise, helicopter |
|---|---|---|
| early_radar | 34 | 16 |
| command_centre, air_base, anchorage, carrier, destroyer, batteries | 16 | 12 |

- A tracked flight's kind, count, course and time to arrival are known to that side. Untracked flights are not shown at all, except:
- **Every attack is announced.** (a) A ballistic or hypersonic launch is seen from space at once and tracked to the end: the enemy gets news `launch_seen` with the launch tile and the place it will hit, and the launcher becomes a contact. At full range that is a 12 s warning. (b) Any attacking flight on its last leg within 14 tiles of its target, when something of the side stands within 3 tiles of that target, is tracked by force and raises `siren`. From 14 tiles that leaves 18 ticks for a
  hypersonic missile (its launch was announced long before), 28 for a ballistic one, 41 for jets, 50 for a cruise missile and 105 for a drone.

## 12. Neighbours and operations (loop 127)

As built by loop 127. `TheatreState.states[i]`, each a pair by side: `standing` (-100..100), `grant`, `pact`, `endsAt` (-1 or the tick a grant ends), `leaveBy` (until then its people may go home), `envoys` (how many were sent), `envoyAt`, `aidAt`, `warnAt`, `grudge` (what this minute's strikes and flights cost already).
The numbers are in `src/config/theatre/{states,ops}.ts`. Every state but Bahrain has a battery beside its air base (`sam_medium`), which is lent with the base; a site that is a battery is not a base to grant.

**Asking.** `ASK_STATE { stateId, act }`, President. `act`:

| `act` | Needs | Effect |
|---|---|---|
| `envoy` | no envoy of this side travelling anywhere | after 600 ticks standing +12; each further envoy to the same state 3 less, at least 3 |
| `overflight` | standing 25, enemy grant below 2 | grant 1 |
| `base` | standing 45, enemy grant below 2 | grant 2: the state's sites become this side's (`ownerId`), empty, at their present hp |
| `supply` | standing 65, own grant 2 | grant 3: income, and own units within 6 tiles of the state's sites repair |
| `warn` | 1,200 ticks since the last `warn` to anybody | enemy standing -8, own -4 |

`base` and `supply` need as much more as the state is wary. A refused request changes nothing and says what is missing. Finance: `TRADE_PACT { stateId, on }` needs standing 10; `SEND_AID { stateId, tier }` tiers 0/1/2 cost 500/1,000/2,000 from the treasury for standing +5/+9/+15, one per state each 1,200 ticks. A side can have at most 6 pacts; one ends when standing falls below 0.

**What neighbours ask** (`src/engine/theatre/deals.ts`, `DEALS`). From tick 300 every 500 ticks a neighbour comes to the President with a question, and as often to the Finance Minister, half a turn apart. It is open for 400 ticks. `ACCEPT_DEAL { dealId }` takes it; silence is an answer too, though it never by itself closes what a state has opened. A state that lends the enemy its bases asks nothing.

| Deal | Chair | Who comes | Treasury now | Later | Standing after yes / silence | Will |
|---|---|---|---|---|---|---|
| `upkeep` | PRESIDENT | a state that granted something | -400 | | +6 / -4 | |
| `distance` | PRESIDENT | one that granted nothing | +500 | | -6 / 0 | |
| `mediate` | PRESIDENT | a wary one | -300 | | +3 / 0 | +8 |
| `loan` | FINANCE | a trade partner | +1,000 | -1,150 after 1,800 ticks | 0 / 0 | |
| `supplies` | FINANCE | a trade partner | -400 | +600 after 1,200 ticks | +2 / 0 | |

A debt the treasury cannot pay takes what is there, costs 8 standing and the pact with the lender; what is missing (`SideState.debt`) is taken from the income, at most half of it, until it is paid. Who owes gets no new loan.

**Changes to standing**, clamped, applied to the acting side:

| Event | That state | Every other state |
|---|---|---|
| An impact in its zone or beside its bases that was aimed at no enemy and is more than 2 tiles from an enemy structure | -25 | -6 |
| An impact there that was aimed at the enemy, or beside one of his structures | -4, and -2 for the enemy while he has its bases | 0 |
| Flight through its airspace without leave, counted when it leaves | -3 a flight group | 0 |
| The two rows above together | at most -12 a minute | |
| Own ground units in its zone without a base grant, each 100 ticks | -3 | -1 |
| Own minefield in its lane, each 600 ticks | -2 | 0 |
| Trade pact running, each 600 ticks | +1 up to 60 | 0 |
| Every 1,200 ticks | 1 towards its starting value | |

Bases stay open at least 6,000 ticks after a state opened them, 3,600 where it is a swing state (Qatar, Oman, Iraq); what the others hold against their guest counts half. Grants: when standing falls 15 below what a level needs, or the state gives the enemy a base, the grant ends 1,200 ticks later (news `grant_ending`; recovering cancels it) and falls to the highest level that still holds. When it falls below base level the sites return to the state, missiles there go back to the store and aircraft to the nearest own base, every structure of the side
in the zone is sold at half price, and it costs 4 will. Ground units have 1,200 more ticks to go; those still there then are sent home at half price, and whoever comes later trespasses. Two sides may both have overflight until one gets a base. States never fight; their own sites cannot be targeted. A state with no
base left keeps its grant but does not count as a host (`isHost`) until it has built its bases again, 3,600 ticks later (news `rebuilt`); then they are the guest's again. When a site changes hands its queue is emptied and refunded. The enemy is told when a state opens its bases (`enemy_hosted`).

**Troops** (`src/engine/theatre/troops.ts`, numbers in `states.ts`, `ops.ts` and `rules.ts`). What ground forces are for besides fighting; every line needs them on foot or wheels, not aboard:

- *Garrison:* with 2 of them in a state that opened its bases it bears 15 more before it asks the side to leave, does not blame it for strikes on its bases there, and its choice weighs on the enemy (section 13).
- *Shore:* within 4 tiles beyond the edge of a lane every 2 weigh 1 in it, at most 2. They tip a lane and never close it alone.
- *Mending:* a base with 2 of them within 6 tiles wins back 4% of its strength every 100 ticks, for nothing.
- *Raids:* each within 6 tiles takes 15 points off the chance of enemy sabotage, at most 30; where they dug in 10 more.

**Operations.** `RUN_OP { op, stateId?, targetId?, target? }`; one struct for all of them. The cost is paid when ordered, from the chair's purse, and is all that is lost when it fails:

```ts
export interface Operation { readonly id: number; readonly op: OpId; readonly side: SideIndex; readonly state: number; readonly targetId: number | null; readonly target: TilePos; readonly startTick: number; readonly endTick: number }
```

| `op` | Chair | Cost | Takes | Chance % | Success | Caught (rest) |
|---|---|---|---|---|---|---|
| `sabotage` | SPECIAL | 300 | the flight, then 200 | 80 | structure loses 45% of max hp, though never its last, and is down for 1,200 ticks (`Entity.downUntil`) | nothing |
| `spot` | SPECIAL | 150 | the flight, then 20 | 90 | team sees 7 tiles around for 3,600 ticks | nothing |
| `rescue` | SPECIAL | 50 | the flight, then 100 | 85 | crew home, will +25 | nothing; may be tried again |
| `satellite` | INTEL | 250 | 100 | 100 | reveals radius 12 for 400 ticks; one each 1,200 ticks | |
| `trace` | INTEL | 300 | 300 | 70 | the 2 enemy launchers nearest the tile (within 40) become contacts | nothing |
| `influence` | INTEL | 350 | 600 | 70 | in that state own standing +13, enemy -13 | own -5 |
| `decoy` | INTEL | 200 | 200 | 100 | a false launcher on ground at home or in a state that opened its bases, for 3,600 ticks: a contact for the enemy that stays fresh; gone when it is hit, or when somebody looks closely | |
| `counter_spy` | INTEL | 300 | 100 | 100 | for 2,400 ticks enemy `influence` and `sabotage` have 35 less | |
| `confirm` | INTEL | 80 | 60 | 90 | a known ship or launcher is marked for 600 ticks | nothing |
| `guide` | SPECIAL | 40 | 60 | 95 | a base within 9 tiles of what a team watches is marked for 600 ticks | nothing |
| `alert` | DEFENCE | 0 | 10 | 100 | for 600 ticks batteries within 14 tiles of the place fire at everything and hit 20 points more often; one place at a time | |
| `call` | PRESIDENT | 0, every 500 | 60 | 100 | a neighbour's standing +2, up to 60 | |
| `convoy` | FINANCE | 0, every 440 | 400 | 100 | the treasury gets what the lane pays (`LaneSpec.convoy`: Hormuz 220, the Gulf 160, Oman 120), if it is still open to the side at the end | |
| `dig_in` | GROUND | 0, every 300 | 60 | 100 | for 1,200 ticks the troops within 7 tiles of the place heal, mend twice as fast and see more of a raid; needs 2 of them there; one place at a time | |
| `muster` | GROUND | 0, every 440 | 100 | 100 | 2 riflemen at an own base that works, while the side has fewer than 30 troops | |
| `resupply` | GROUND | 0, every 400 | 100 | 100 | 3 interceptors for a battery on land | |
| `listen` | INTEL | 0, every 300 | 40 | 100 | reveals radius 8 for 500 ticks | |
| `engineers` | DEFENCE | 0, every 260 | 200 | 100 | a damaged base wins back 12% and works again | |
| `sonar` | NAVY | 0, every 300 | 40 | 100 | reveals radius 7 at sea for 300 ticks, within 10 tiles of an own warship | |

What costs nothing (`OpSpec.everyTicks`) can be ordered again only after so many ticks (`SideState.opAt`) and does not count towards the 3 at once: each chair always has something to decide. Only a team of the Special Forces guides a strike (`Watch.team`).

**A quarrel.** In every match one firm friend of each side falls out with it at a tick of the seed (`QUARREL`, minutes 4 to 11): its standing falls to 0 or by 30, the other side's rises to 30 at least, for good by 30 in what it returns to. Both Presidents are asked (deal `quarrel`, 500, +22); the first to answer has it. Unless it is won back it closes its bases.

What is **marked** stays a fresh contact, missiles on their way follow it, and strikes do 25% more to it.

Special Forces' three fly a `raid_helo` from the nearest own air base, carrier, forward base or anchorage; if it is shot down the operation fails. Each side runs at most 3 operations of each chair at once. Rolls happen at `endTick`. When `influence` or `sabotage` is found out, the enemy is told (`spy_caught`). What teams and satellites see are `TheatreState.watches`; false launchers are `decoys`, whose contacts have negative ids.
**Mines:** `LAY_MINES { unitIds, target }`, NAVY: the nearest missile boat sails there and lays a field, 150 from the Navy purse when it is laid: `Minefield { id, side, x, y, left: 6 }`, radius 2, at most 10 a side, not within 4 tiles of a state's site. An enemy ship moving inside takes 260 damage with 8% chance each 20 ticks,
`left` falls by one. A destroyer standing within 3 tiles removes one `left` every 40 ticks. Fields are visible to the enemy within 4 tiles of any ship.

## 13. Winning

**Will** `SideState.will`, 0..1000, starts at 1000. A loss lowers the own will. What is lost in the field, in the air and in bases also raises the enemy's by 30% of it (at most 1000); an aim, a lost grant, a crew or weariness does not, or an aim would count nearly twice. Selling is no loss.

| Event | Will |
|---|---|
| Unit or structure lost | a unit's cost / 150, a structure's cost or value / 130, at least 1, a base a neighbour lent 40% of that; command_centre 50, fleet_anchorage 110; carrier 180, and 10 more for each tenth of its strength it loses; batteries only 1 / 2 / 4 (point / medium / long), or air defence would cost more will than it saves |
| A base sabotaged | -12 |
| Aircraft lost | 10 each; helicopter with team 7 |
| Crew rescued / not found | +25 / -15 |
| Grant at base level lost because goodwill ran out | -4 |
| A state gives the enemy its bases, every 1,000 ticks | -1, and -3 where at least 2 of his ground troops stand in it |
| War aim reached by the enemy | -113; -90 for Iran (`SideSpec.aimTaken`), which fights at its own door |
| Own war aim reached | +100 |
| War weariness, every 200 ticks: from minute 12 / 17 / 21 | -2 / -5 / -8 |

`willLost: number[6]` counts what each side lost by cause: `forces`, `bases`, `aim`, `politics`, `crews`, `weariness`. The match result names the largest except weariness.

**War aims.** The President picks one with `SET_AIM { aim }`; without a choice by tick 1,200 the first of the list is taken. It can be changed once every 1,800 ticks; its progress is kept. One that came no nearer for 1,800 ticks counts as stuck (`aimMovedAt`), and the bots leave it. A reached aim cannot be chosen again; the next must be chosen within 1,200 ticks. Progress is 0..100 for display. An aim is secret
until its progress reaches 50; then both sides are told it (news `aim_known`), so the other side can still stop it and nobody loses to something he never saw. **All time aims count from tick 3,600**: Iran starts with ships beside Hormuz and would otherwise bank the strait before a carrier can arrive.

| `AimId` | Sides | Reached when |
|---|---|---|
| `strait` | both | the lane hormuz was closed to the enemy and held by own ships alone (section 7) for 4,800 ticks in all |
| `disarm` | both | 36% of the enemy's starting strike value is destroyed (air bases, missile garrisons, launchers, carriers, destroyers, anchorages, by cost or value; losses of later purchases count too) |
| `blockade` | both | the enemy's income from exports and pacts is under 70% of what they would bring now with every site at work and every lane open, for 4,800 ticks in all |
| `coalition` | both | 3 states (the USA: 5, since four of its friends are firm) at base level or more at once for 4,800 ticks in all |
| `foothold` | USA | holds any sea_post for 2,400 ticks in all |
| `expel` | Iran | at most 3 states give the enemy their bases, for 3,600 ticks in all |

**End**, checked every tick in this order, replacing `updateVictory` in a theatre (no elimination, no base-lost clock):
1. Will at 0: that side loses; both in one tick: draw. Reason `will`.
2. Peace accepted. `OFFER_PEACE { terms }`, President, from tick 6,000, one open offer a side for 900 ticks, 2,400 between offers: `truce` = draw, possible while the two wills are within 300; `demand` = the other side loses, and can be accepted only
   with a will under 300. `ANSWER_PEACE { accept }`. Reason `peace`. Nobody can give up a match that is not nearly lost: a stranger may sit in the President's chair.
3. Tick 30,000 (25 min): higher will wins, a difference under 50 is a draw. Reason `time`.

`sim.theatreOutcome(): { reason: 'will' | 'peace' | 'time'; causes: readonly [number[], number[]] } | null`. `finish()` and `match_over` work as before.

## 14. Commands

All are in `COMMAND_TYPES`, in the relay's `COMMAND_FIELDS` and in `CABINET_ROLES.commands`; in `NATION_ROLES.commands` their mask is 0. `any` = 255.

| Command | Fields | Chairs | Loop |
|---|---|---|---|
| `SEAT_JOINED` (relay only) | seat, name, roles | - | 122 |
| `RELEASE_ROLE` | role | any | 122 |
| `PRESENT` | | any | 122 |
| `ASK_CHAIR` | chair: int, ask: str, target: pos | any | 122 |
| `SET_BUDGET` | shares: `shares` (6 ints, 0..100, sum at most 100) | FINANCE | 122 |
| `GRANT_FUNDS` | chair: int, amount: int | FINANCE | 122 |
| `SET_PRIORITY` | chair: int | DEFENCE | 122 |
| `BUY` | item: str, count: int | NAVY, AIR, INTEL | 126 |
| `LAUNCH` | sourceIds: ids, weapon: str, count: int, target: pos, targetId?: num, via?: pos, withId?: num | AIR, NAVY, INTEL | 126 |
| `LAY_MINES` | unitIds: ids, target: pos | NAVY | 126 |
| `SET_FIRE_POLICY` | policy: str | DEFENCE | 126 |
| `SET_AIM` | aim: str | PRESIDENT | 126 |
| `OFFER_PEACE` / `ANSWER_PEACE` | terms: str / accept: bool | PRESIDENT | 126 |
| `ASK_STATE` | stateId: str, act: str | PRESIDENT | 127 |
| `TRADE_PACT` / `SEND_AID` | stateId: str, on: bool / tier: int | FINANCE | 127 |
| `RUN_OP` | op: str, stateId?: str, targetId?: num, target?: pos | SPECIAL, INTEL, DEFENCE | 127 |
| `ACCEPT_DEAL` | dealId: num | PRESIDENT, FINANCE | review |

Existing commands in a cabinet: MOVE, ATTACK, STOP, LOAD, UNLOAD, DRIVE, FIRE_AT, RELEASE_UNIT, USE_ABILITY, BUILD_UNIT, SET_RALLY: GROUND, NAVY, AIR (the unit's duty decides). BUILD_STRUCTURE, REPAIR, SELL: DEFENCE (only bought structures can be sold). USE_POWER, ASSIGN_ROLE: PRESIDENT. CLAIM_VACANT_ROLE, CANCEL_QUEUE_ITEM: any.
Alliance commands: 0. Every handler validates before it changes anything; a refused command does nothing. The reason comes from a pure query with the same rules, for the screen: `launchRefusal`, `buyRefusal`, `opRefusal`, `stateRefusal`, `aimRefusal`, each `(sim, seatId, command) => string | null`.

## 15. State, order, hashing, API

```ts
// src/engine/theatre/state.ts
// As built by 126: `peace` is `offers: PeaceOffer[]` (one a side), and there is `mineOrders` (boats on their way to lay a field). As built by 127: `ops`, `watches`, `decoys`; `guardUntil` and `satelliteAt` a side, everything about envoys a state; `tradeStart` is gone.
export interface TheatreState {
  readonly def: TheatreDefinition; readonly prng: Mulberry32;             // seeded matchSeed ^ 0x54484541
  sides: [SideState, SideState]; states: StateState[]; flights: Flight[]; minefields: Minefield[]; ops: Operation[]; crews: Crew[]; requests: ChairRequest[]; peace: PeaceOffer | null; nextId: number }
export interface SideState { purses: number[]; shares: number[]; stock: number[]; returning: Returning[]; priority: number; policy: FirePolicy; will: number; willLost: number[];
  aim: AimId | null; aimSetAt: number; aimTicks: number[]; aimsDone: number; strikeStart: number; strikeLost: number; hyperReadyAt: number; contacts: Contact[]; guardUntil: number; satelliteAt: number; moneyAskAt: number[] }
```

- The review round added `marks`, `deals`, `dues`, `home` (where each standing began) and, a side, `alert`, `aimMovedAt` and `carrierTenths`, all hashed.
- Each loop adds the fields its rules use: 122 has `purses, shares, stock, priority, will, willLost, moneyAskAt`, standings, grants, pacts and requests, and also `income` (the last payday), `bought` (only bought structures can be sold and count to 24) and `closed` (lanes, checked each payday, for the news). The 25 minute limit and the end at will 0 are there too, so a crisis always ends; 126 adds what changes will. Submarines hitting ships only (`naturalPrey`) is 126's.
- Beyond `theatreView` there are pure queries for screens: `sim.producedAt(player, base)`, `sim.theatreRefusal(seatId, command)` (why any order of this mode would do nothing right now, or null, by the very rules the command is held to), and as in any match `getBuildableUnits`, `getPlacementPreview`, `getBuildZone`, which follow the rules of section 8.
- The state is **not** in `SimState`: `Simulation` keeps it in a private field, and the only way out is `sim.theatreView(nationId)` (below), so code that draws or thinks cannot read hidden state by mistake and no lint rule is needed. `Theatre` is a class with a context object, like `MapEvents`; its parts are pure functions over the state, one file each: `money.ts`, `flights.ts`, `airDefence.ts`, `sight.ts`, `aims.ts`, `states.ts`, `ops.ts`, `mines.ts`, `requests.ts`, `news.ts`.
- `Simulation.step` order: commands; idle chairs (tick % 100); existing updates (structures, repairs, units, spacing, defences, shells); then `theatre.update()`: loads and magazines, flights move, tracking (tick % 4), air defence, arrivals, mines, operations, states, money (tick % 100), aims, will; then zones, `removeDead`, end check, checkpoints, fog, hash.
  Losses are counted in the existing kill path (`damage`), once per entity. Skipped in a theatre: harvest, power, superweapons, support powers, territory, updateVictory.
- **Hashing:** `theatre.hash(h)` is mixed into the `zones` part, after the objective, only when `theatre` is set: every field above in the order written, lists by id, strings through `strHash`. `Entity.load` / `loadAt` go into `entities` only when set. No new hash part, so `hashPartCount` is unchanged. `CabinetBot.stateDigest()` goes into `ai` as today.
- **News** (render only, never hashed): `sim.getTheatreNews(sinceTick): TheatreNews[]`, `{ tick, side: number | -1, chair: number | 0, kind: NewsKind, x?, y?, n?, id?: string }`, last 128. `side` -1 = both may know. Kinds: `launch_seen`, `siren`, `launched`, `impact`, `intercepted`, `leaked`, `base_down`, `base_up`, `carrier_hit`, `ship_lost`,
  `aircraft_lost`, `crew_down`, `crew_home`, `out_of_stock`, `sky_full`, `lane_closed`, `lane_open`, `mines_laid`, `mine_hit`, `standing_down`, `grant_given`, `grant_ending`, `grant_lost`, `pact`, `aid`, `op_done`, `op_failed`, `aim_set`, `aim_known`, `aim_done`, `peace_offer`, `peace_no`, `chair_taken`, `chair_bot`, `request`, `request_done`, `low_will`; from 127 `enemy_hosted`, `envoy_back`, `spy_caught`, `decoy_hit` (`n` weapons wasted, 0 = seen through); from 130 `rebuilt`.
- **Intercept events** for drawing: `sim.getIntercepts(sinceTick): { tick; batteryId; flightId; x; y; hit: boolean }[]`, last 128. `flightPosition(f, tick): { x, y, heading }` is exported.
- **Fog rule for all of it:** `sim.theatreView(nationId)` (`src/engine/theatre/view.ts`), one object per side, rebuilt at most once a tick and only when asked, returns only what that side may know: own data in full, tracked flights, contacts, states (standings are public), own requests, news filtered. `game3d`, HUD, sound and bots read **this**. Once the match is over it shows both sides in full, for the results.
- Cost limit: one whole simulation step with both bots **0.7 ms on average** on the reference Mac. Today's two-nation matches cost 0.15 to 0.41 ms (12,000 ticks on `irn` and `world`). At 0.7 ms a join at minute 14 replays in 12 s there and in under a minute on a machine four times slower, and 200 bot matches fit in
  about 7 minutes. `scripts/crisis.ts` prints it; over 1 ms is a blocker.

## 16. Bots

`src/engine/ai/cabinet/index.ts` (`CabinetBot`) and one file per chair, each `think(ctx): void`, run when `(tick + chair index * 5) % interval == 0`, only for chairs the bot holds. They read `theatreView`, never hidden state, and use their own generator, `matchSeed ^ hash(seat id)`. Level (`aiDifficulty` of the side, same for both by default) changes only: the interval, 80 / 60 / 40 / 30 ticks,
largest attack 40 / 60 / 80 / 100% of what is loaded. Requests are always answered. Order inside a chair: live request, then emergency, then plan.

| Chair | Plan |
|---|---|
| President | Aim: scores each aim by feasibility (ships against known ships, hosts, what is so already counts 30; `disarm` by the pace of the enemy's losses so far) plus its progress and a seeded 0..29, so matches differ; changes it for 40 more, but never one that is 60% done, unless it has stood still for 90 seconds: then whatever would count this moment (`countsNow`) is taken at once. Envoys to the courted state; asks as soon as it may; warns the state that hosts the enemy and likes him least. Hypersonic at the best aim target. Accepts `truce` if its will is under 400 and lower by 100, `demand` if its will is under 120; offers `truce` when under 400 and behind by 200, `demand` when the enemy is under 120 |
| Finance | Shares from a table per aim; +8 to the service with a live request; pacts wherever allowed; aid to the courted state when it wins the next grant or keeps the last one, or money lies idle |
| Defence | Keeps money for one full refill of the magazines; repairs what is down first; batteries where the last impacts were, while 300 are left after it; `save` until magazines are under a third, then `hold`; a forward base at the own base nearest the strait when nothing else makes launchers |
| Ground | Holds the shore of the strait, posts and the states that opened their bases, and mends bases nearby, but only by ways that cross nobody's ground without leave; a landing group to a host nobody guards, to a post for `foothold`, or to retake one |
| Navy | Two groups, which stay out of the strait until a tick of the seed between 0:45 and 2:30 (`plan.sails`), since time counts from minute 3; ships gather and go when they are strong enough together, submarines wait for the enemy's clock; the fleet is brought back to its first strength before missiles are bought: one for the aim's lane, one with the carrier (kept 40 tiles from known launchers); mines for `strait` and `blockade`, and when the enemy has closed the strait; destroyers sweep what lies there; a submarine slips in where the group is too weak, which stops the enemy's clock; retreats to a naval base under 60% hp; listens for submarines (`sonar`) beside its ships whenever it can |
| Air | Orders a ballistic launcher first while 8 missiles or more lie in store and fewer than 4 launchers stand. Collects until an attack is expected to leak: picks the target by aim, estimates its known batteries, sends drones and missiles together (`withId`), else waits; a patrol over the carrier or Tehran; moves launchers 6-12 tiles after each launch |
| Special | Rescue first; sabotage of the base worth most, more when the Air plan needs it; else `spot`. Never where a known battery reaches the way, where nobody has looked for a minute, or where a raid failed in the last 3 minutes, 6 minutes after the second time (`plan.burnt`) |
| Intelligence | Satellite when asked; counter_spy after somebody was caught; in turn influence, in a state that hosts the enemy or the courted one, and trace while fewer than 2 launchers are known; decoys while money allows |

Since the review: a side's bots share `CabinetPlan` (`plan.ts`), hashed. A target that was just struck is worth less, and no base takes more than 9% of what a side sent; a base a neighbour lent counts 55%. Air and Navy hunt a carrier they know of together. The plan holds a seeded favourite neighbour (`wooed`) and whether this President would ever give in (`yields`); no bot accepts
`demand` while a person sits in its cabinet. An aim that is stuck is changed. Troops for `foothold` board and land as one group.

As built by 126 (`strike.ts`): every contact is worth its will value, times a factor for the aim (`AIM_WORTH`), times a seeded 85..115%. For three sizes of attack the bot reckons what the known batteries should stop, and takes the best worth per money. It goes when 45% of what is left of the target should fall, and after 45 s without an
attack at a third of that, so a war never stands still. The slowest weapon is sent first and the others join it with `withId`, the Navy's too. Bots of one side share a small `plan` object `{ aim, targetId, tick, navyTick }` , hashed in the digest. Which neighbour a side works on is no part of it: `courted()` (`court.ts`) works it out from the view, the same for President, Finance and Intelligence. With a human President the aim is his; his marks matter through `ASK_CHAIR`.

## 17. Screens (loop 129)

- **Start:** the main menu's first entry becomes `World Crisis`. One screen: theatre card, two flags, eight chairs with who sits there. `Play` starts solo at once in the chosen chair (default Air); `Play with people` sends `QUICK_PLAY { theatre }`; `Friends` makes a room. Two presses from menu to match. Side and chair are remembered.
- **In the match** the frame of `105-battle-hud.md` stays: notices, minimap, commands, command and seat views. The build deck becomes the **chair deck**: at most six large cards, keys 1-6, press card then target. The deck is one component fed by a table `CHAIR_DECKS` (id, label, picture, cost, command builder), not eight screens. In a crisis 1-6 are always cards and control groups keep 7-9 (today the digits recall groups unless the deck is armed). A card shows money, store and
  ready as one line, for example "6 ready, 24 in store"; pressing a card with nothing ready offers to buy. The power rail becomes chair tabs (only if the person holds more than one).

| Chair | Cards | Panel it opens by itself |
|---|---|---|
| President | Aim, Envoy, Ask for base, Hypersonic, Peace, Cabinet | neighbours |
| Finance | Budget (six rows with - and +, steps of 5; what is left over is the treasury), Grant, Trade, Aid, Convoy | money: in, out, what each service waits for |
| Defence | Point, Medium, Long, Radar, Forward base, Repair all | bases by health and magazines; fire policy and production priority |
| Ground | Infantry, Tanks, Artillery, Landing, Dig in, Volunteers | units; batteries that are short |
| Navy | Boat, Destroyer, Submarine, Cruise strike, Mines | lanes |
| Air | Drones, Cruise, Ballistic, Jets, Patrol, Buy | targets, sorted by the aim, with expected defence |
| Special | Sabotage, Watch, Rescue | targets for raids, crews; the camera rides with a running raid |
| Intelligence | Satellite, Trace, Drone, Influence, Decoy, Counter-spies | neighbours, contacts |

- Always visible to all: both will bars with the own aim's progress between them, clock, incoming strip (kind, count, target, seconds), side chat's last two lines, cabinet strip (eight small seals: person, bot, open request).
- **One best next step** per chair is lit in amber (`nextStep(view, chair)`, pure, in `game/theatre/`): what the bot would do now. A chair that only waits gets something free that helps now instead (`meanwhile.ts`): see the place a strike reaches next, ride a unit with an enemy before it, gather troops who stand alone, see what is under fire, unguarded or shut, watch an own strike fall. Its own check is `__checks__/meanwhile.ts`. `Z` or a press on it does it (Enter is chat; `Z` arms the deck today, which in a crisis is always armed). That makes a newcomer useful in the first minute.
- When a person takes a chair, one line says the job for eight seconds (`CHAIR_JOBS`: Air "Find a target, send enough to get through.", Finance "Give money to whoever needs it now.", and so on). No tutorial.
- Keys in command view (riding keeps its own): `I` opens the talk board (8 quick phrases on keys 1-8 while it is open, 5 marks for the place with a name nearest to the pointer that is seen beside the board: it wears the gold ring, and a click chooses another; built as two rows of buttons, not a ring: it reads faster and fits a phone); Enter chat; Tab channel; `B` cabinet; `U` neighbours when nothing to unload is selected. Touch: a talk button with the same board, its marks go to the named place nearest to the middle of the view; a first tap with an armed card shows what it would mean, `Go` or a second tap sends it. All keys go into `ControlsCard`.
- Attack preview before confirming: path, states crossed and the standing it costs, time to arrival, known batteries on the way.
- Results: reason in one sentence, both wills with what each side lost them to, one best number per chair, `Again` and `Change sides`.
- The 2D renderer draws flights as marks, contacts, and batteries' ranges on selection; nothing more.

- `V` in a chair that has no unit picked rides along with an own strike in the air (the person's own first), to the blow; `V` again goes on to a ship. Ground, Navy and Special get their units first. With reduced motion the camera waits at the target.
- Enemy ships and launchers out of sight stand see-through where they were last known, for 90 s. They are drawn from `contacts` alone, so a decoy looks like the real thing.
- What a muted person asks of a chair is neither shown nor heard. Only units a chair commands are reported ready to it.

## 18. Picture and sound

Loop 128 draws from `theatreView`: flights (height: ballistic a high arc, jets 6 units, cruise and drones 1.5, from `phase`, `legStart`, `legEnd`; `count` bodies in formation, at most 24), trails, interceptions, impacts, the units and structures of section 8, minefields, merchant ships on lanes, zone borders, and the wide theatre view. Extra budget inside the contract's: 60 draw calls and
250,000 triangles for all flights together. What it reads of 126 and 127 is typed in `game3d/crisis.ts` and optional until they land: `x`, `y` of an intercept and of a flight's leg in subtiles, of minefields, contacts, crews and `target` in tiles. Half of the merchant ships carry each side's trade and turn back only at a lane closed to that side. `/dev3d?theatre=gulf&staged=1` shows all of it on a timetable. Until 128 is done, 122 and 126 map each new id to an existing model (`MODEL_FALLBACK` in `src/config/theatre/forces.ts`), so the game always runs.

Loop 124 provides these ids with near and far versions, which 128 and 129 trigger from news and view: `launch_ballistic`, `launch_cruise`, `launch_drone`, `missile_incoming`, `drone_engine` (loop), `jet_pass`, `jet_boom`, `interceptor_launch`, `intercept_burst`, `siren` (loop), `impact_heavy`, `barrage_far`, `mine_burst`, `ship_horn`, `radio_chatter`, `ui_talk`, `ui_request`.

Three of them have no far version, because they are heard in the ear and not across the land: `radio_chatter`, `ui_talk`, `ui_request`. How to trigger each one: `docs/audio.md`, "Sounds of World Crisis".

## 19. Who owns what

| Loop | Owns | Hands over |
|---|---|---|
| 122 | `src/shared/*`, `server/*`, `src/lib/relayClient.ts` (types and joining only), `src/config/theatre/{types,index,match,chairs,rules,proving,zones}.ts` and a first `forces.ts` (all units and structures of section 8 with stats, duties, producers and stand-in models, because purses, duties and sites need them), `src/engine/theatre/{Theatre,state,money,requests,news,view}.ts`, `src/engine/ai/cabinet/` with working Finance and stubs, gates in `Simulation.ts`, `LocalAIDriver.ts` | a match on `proving` for 16 seats: chairs, purses, handover, late joining, chat |
| 123 | `src/config/maps/{gulf.json,catalog,georef,index,types}.ts`, `src/config/theatre/gulf.ts`, `scripts/generateTheatreMap.ts`, `scripts/buildMapGeo.ts`, `public/geo/maps/gulf`, credits | the map, zones, sites, states, lanes, forces |
| 124 | audio paths of the brief, `scripts/sound` | ids of section 18 |
| 125 | `game3d/{terrain,sky,fx}` and materials | general picture |
| 126 | `src/engine/theatre/{flights,airDefence,sight,aims,mines}.ts`, `src/config/theatre/{forces,weapons,rules}.ts` and the forces, store and purses in `gulf.ts`, `Simulation.ts`, bots Defence, Ground, Navy, Air, President's aim and peace, `scripts/crisis.ts` | a playable war without neighbours: grants stay as at the start |
| 127 | `src/engine/theatre/{states,ops}.ts`, `src/config/theatre/{states,ops}.ts`, bots Special, Intelligence, President's envoys, Finance's aid | the complete rules |
| 128 | `game3d/{units,structures,fx,globe}` for new ids | |
| 129 | `src/app/{menu,lobby,playhub,home}`, `hud/`, `game/theatre/`, `CommsStrip.tsx`, `GameCanvas.tsx`, `controller.ts`, `renderer.ts`, `src/lib/crisis.ts` | |
| 130 | everything, one agent at a time | numbers of section 20 |

122 and 123 run side by side: 122 writes `types.ts` first and commits it within its first step; 123 starts its data from section 6 and registers `gulf` when that file exists. 126 starts after both. 129 may start on `proving` after 122.

Three loops are large, so each has an order in which every step is committed, compiles and passes `check:all`; what does not fit goes to 130 and is said in the report.
- **122:** (a) types, role sets, `matchConfigFor`, `proving`; (b) engine: seats, idle rule, purses, budget, view, `CabinetBot`; (c) relay: 16 seats, joining a running match, leaving and coming back; (d) chat channels, quick phrases, word filter. (c) is the risky one and gets the most tests.
- **126:** (a) forces and producers; (b) flights and arrival; (c) air defence, sight and warnings; (d) aims, will, end; (e) bots and `scripts/crisis.ts`; mines last.
- **129:** (a) choosing and starting; (b) deck, will bars, incoming strip, next step, for all chairs from the table; (c) chat wheel and cabinet strip; (d) neighbours, money and target panels; (e) results.

## 20. Proof

- 122: `theatreSeats.ts` (engine) and a relay part: 16 fake clients on `proving`, 40 random joins, leaves, drops, claims and hand-outs over 6,000 ticks, equal hashes at every ack, bot commands planned before a handover dropped, nobody who joins without a chair or idled out within 3 minutes of joining, **two crisis rooms at once on one relay**, relay mirror equal to the simulation after each. `theatreGolden.json`.
- 123: `validateTheatre` (every footprint tile on the right ground, each chair of each side has at least three usable cards after the first base grant); georef check against borders; screenshots.
- 126 and 127: one check per table (air defence bands, arrival together, range, warnings before every impact in 20 bot matches, lanes, will, aims, standing, operations), a replay of a random command stream twice with equal hashes, `canSee` never true for a hidden launcher.
- `npm run crisis -- --matches=200 --seed=121` (`scripts/crisis.ts`, worker processes, under 10 minutes; `check:all` plays one match for 6,000 ticks): wins per side 45-55%, median 15-25 min, causes and reasons, at least three causes that lead 15% of the wins. 200 matches are only sure to about 7 points, so after tuning run a second seed: it must stay within 42-58%.
  Each chair's worth: `--without=air --matches=100`, the same seeds played with and without that bot on one side (sides alternate), about 4 minutes a chair. Pass: the mean final will margin falls by more than three standard errors, and wins do not rise. (A plain "8 points fewer wins" cannot be told from luck in 200 matches.)
  After 126, with the seeds 121, 3000 and 9000 (240 matches, no neighbours yet): USA 54%, Iran 42%, draws 4%, median 22.5 min, 0.18 ms a tick; what the loser lost most will by: aim 47%, forces 37%, bases 16%. Without its Air bot a side's margin falls by 562 (standard error 117). That was before the neighbours.
  After 127, tuned on the seeds 5000 and 9000 (200 matches): USA 51.5%, Iran 46%, draws 2.5%, median 15.5 min, 0.22 ms a tick; what the loser lost most will by: aim 46%, forces 37%, bases 17%. Aims reached in 200 matches: strait by Iran 171 and by the USA 4, disarm by the USA 66 and by Iran 1, blockade by Iran 59, expel 36, coalition by Iran 5; nobody reached foothold. A side has the bases of 3.5 to 4 states at most and loses them often.
  Chairs, 60 matches each, seed 20000: without Special the margin falls by 98 (standard error 94), without Intelligence by 116 (81), without the President it rises by 65 (106): all within luck, so none passes yet. Envoys, requests and warnings alone were worth 292 (86) just before the last tuning. Each chair with 100 matches is for 130.
  Fresh seeds, never tuned on (40000, 100 matches): USA 54%, Iran 43%, draws 3%, median 15.0 min; forces 43%, aim 42%, bases 14%: the median and the third cause are at the edge of the targets.
  If a target is missed, turn in this order: start store, homeland income, will table, aim times.
  After 130, on two seeds never tuned on (1400000 and 1500000, 200 matches each): USA 50% and 54%, Iran 51% and 46%, median 17.5 min, 0.29 ms a tick; what the loser lost most will by: bases 34 and 35%, politics 33 and 26%, aim 31 and 31%. Aims reached in 200 matches: strait by Iran 189 and by the USA 25, coalition 179 and 170, blockade by Iran 156, disarm by the USA 6; foothold and expel almost never, disarm by Iran never.
  Chairs, 100 matches each (standard error 42 to 51): without the President the margin falls by 617, Finance 466, Navy 385, Air 251, Special 171, Defence 161, Intelligence 159; Ground 199 (44). All but Ground were measured one small tuning step earlier (seed 800000).
  `--press=air` seats a newcomer who only takes the lit next step every 3 seconds. 30 matches each: as good as the bot within luck in every chair but Ground, where the margin falls by 135 (61).
  After review round 1, on a seed never tuned on (1900000, 100 matches): USA 45%, Iran 46%, draws 9%, median 19.8 min, 0.19 ms a tick; what the loser lost most will by: politics 30%, forces 29%, bases 22%, aim 20%. Every aim is reached at least sometimes, the rarest being disarm, by Iran in 4 of 43 matches that chose it and by the USA in 8 of 80. A carrier is hit in 89% of matches and lost in 33%; no base takes more than 9% of what a side sends.
  At the end of review round 2, on two seeds never tuned on (2500000 and 2600000, 200 matches each): USA 47% and 44%, Iran 46% and 51%, draws 8% and 6%, median 19.7 and 19.9 min, 0.47 ms a tick; what the loser lost most will by: forces 55 and 60%, bases 32 and 23%, aim 11 and 16%, politics 1%. Aims reached in the 400 matches: coalition 389 and 270, strait by the USA 213 and by Iran 249, blockade 188 and 106, disarm 71 and 78, foothold 45, expel 57. At the first minute that counts the strait falls to Iran in 43 and 48% of the matches and to the USA in 1 to 2%. One step earlier a seed used for tuning had looked even (52% to 44%) where an untouched one gave 61% to 36%: only untouched seeds count.
  `--press`, 12 matches a chair (seed 501): a step is lit half of the time or more for the President, Finance, Navy and Air on both sides and for the USA's Special Forces, 34 to 45% for the others; the longest wait is 28 s, but 36 s for Iran's Ground. A President who only takes the lit step wins 44% where the bot wins 31% (48 matches, within luck).
  With `--check` and 40 matches or more `scripts/crisis.ts` fails when over 11% goes to one base, a carrier is hit in under a third of the matches, an aim chosen 20 times is never reached, or a side wins under a third; with `--press`, when nothing is lit for more than 30 s.
  In review round 3 it also fails when a bot stays for more than 2 minutes with an aim that stands still while another would count, when a side has fewer than 2 warships besides the carrier at minute 7 or 12 in half of the matches, and with `--press` when a decision of the chair's own (no request, no waiting) is lit for less than 35% of the time. On a seed never tuned on (3300001, 100 matches): USA 44%, Iran 51%, draws 5%, median 18.8 min; two warships or more at minute 7 in 92% (USA) and 87% (Iran), at minute 12 in 88% and 82%; no aim stood still for more than 92 s while another would have counted; the strait fell at the first minute it can in 21%, always to Iran.
  With the four pairs of loop 292, on a seed never tuned on (6100000, 200 matches): USA 49%, Iran 50%, draws 2%, median 18.4 min. The first boats (Zolfaghar 440, speed 46) had given Iran 56 to 59%. `--alike=all` plays the same seeds with common numbers, `--train=light_tank:heavy_tank` has the bots train what they never buy.
  `--press` also says how long a chair only waits (20 matches, seed 5700000): Ground 43 and 57%, Finance 40 and 46%, Defence 46 and 49%. Four points more of the budget change nothing, and twice the homeland income still leaves 39 to 56%: prices do not cure it, only something to do without money would.
  Since a wait gives way to a free act (8 matches a chair, seed 7100000) a chair only waits for 14% of the time at most (Defence of the USA), the others for 0 to 9%, and never longer than 20 s; `--check --press` fails from 15%.
- Tone: `tone.ts` and `docs:check` also read every string in `src/config/theatre/` and `QUICK_TEXT`; whoever writes `src/lib/crisis.ts` (129) adds it to both. New banned stems for these: atomic, chemical, biological, civilian as a target, and names of present-day operations. Words used on screen: strike, launch, intercept, base, crew; never "kill" for people.
- 130: `npm run test:crisis` (3 browsers through the menu, one joining late, one reloading, one leaving), `test:long` in the busiest minute of a recorded bot match.

## 21. Left out on purpose

Fuel, airspace corridors, deliveries and lead times, stocks of interceptors, mines and teams, reading the enemy's plans, giving up by one press, sinking merchant ships, states that fight, voting, spectators, voice chat, a second theatre, national bonuses, power, ore, named leaders. A modified client can read hidden state, as in every lockstep match of this game; nothing here makes that worse. A second theatre needs one file like `gulf.ts`, one map from
`generateTheatreMap.ts` and no code: loop 130 proves it by loading `proving` through the same path.

## 22. What the review changed

| Found | Changed |
|---|---|
| Fixed vacant seat ids collide in the relay's map of all connections: two crises at once would mix seats | ids are minted per match |
| A person who joins at minute 5 had `lastCommandTick` 0 and would be idled out within 5 s | `SEAT_JOINED` sets it |
| A joiner could end without a chair; a newcomer could take a dropped person's held seat | both ruled out |
| The USA could build no tanks, launchers or drones anywhere, and had drones in store with nothing to launch them | producers table; carriers and air bases carry drones; forward bases build |
| People could not make different weapons arrive together, though the design rests on it | `withId` |
| Purse, order, delivery, stock, load and magazine were six steps to learn | money, store, ready |
| Two operations and the forward base had no card; Enter and the digits were already taken | decks and keys redone |
| Iran would win the strait aim by standing still; aims were secret, so a loss came from nowhere | aims count from minute 3 and are announced at half |
| A stranger as President could give the match away | peace terms limited by will |
| `proving` put fixed sites on a random map | it uses `irn` |
| 2 ms a tick made the 200-match test take 20 minutes and late joining slow | 0.7 ms, measured against today's 0.15-0.41 |
