# Public live feed schema

The relay publishes a read-only live feed that the homepage (Home "Live from the front", the
"Nations at war" table, the globe) and /matches ("Live battles") read. This document is the
contract for it. Backlog step M5.2 introduced it.

- Types: `src/shared/types.ts` (`FEED_SCHEMA_VERSION`, `FeedPlayer`, `FeedBattle`, `FeedEvent`,
  `FeedStats`, `FeedNationTally` and the three messages).
- Validation, negotiation and down-conversion: `src/shared/feedSchema.ts`. The relay (`server/feed.ts`)
  and the client (`src/lib/feedClient.ts`) both use it.
- Checks: the M5.2 cases in `server/__checks__/relay.ts` and `src/app/home/__checks__/feedSchema.ts`
  (both run by `npm run test:relay`).

The feed is versioned separately from `PROTOCOL_VERSION`. A protocol bump keeps old clients out of
matches, but anyone can open the homepage, including a tab loaded before a deploy. The relay and
Vercel can also deploy at different times. The feed therefore has to keep working across versions
in both directions.

## Versions

| Schema | Added | Notes |
| --- | --- | --- |
| 1 | the original feed | Messages carry no `schema` field. |
| 2 | M5.2 | Each battle or event side is a nation, with `commanders`. `winners` appears on finished battles and `match_won`. Messages are stamped `schema: 2`. |

## Negotiation

1. The client sends `{ "type": "SUBSCRIBE_FEED", "schema": <FEED_SCHEMA_VERSION> }`. It needs no room.
2. The relay sends `min(requested, its own)`. A missing value, or one that is not an integer of 1 or
   more, means **1**: that client predates M5.2.
3. Every feed message for that socket uses the negotiated schema. Schema 2 and later carry
   `schema: N`. Schema 1 messages have no stamp and the exact shape from before M5.2: the relay
   removes `commanders`, `winners` and the stamp (`encodeFeedMessage`).
4. A subscribing socket gets one `FEED_SNAPSHOT`, then `FEED_EVENT` and `FEED_BATTLES` pushes. A
   repeated `SUBSCRIBE_FEED` is ignored.

## Compatibility rules

- **Changes are additive only.** A new schema version may add optional fields. It never removes or
  renames a field, and it never changes what an existing field means. A breaking change needs new
  message types.
- **Readers ignore unknown fields.** A message stamped with a newer schema than the reader knows is
  still read, using the fields the reader knows.
- **Older data is normalised.** `parseFeedMessage` brings any version to the current shape. A battle
  or `match_won` event without `winners` gets `winners = [winner]` (`[]` with no winner). A side
  without `commanders` (schema 1) is shown by its `name` alone.
- **`winner` is authoritative.** If `winners` is present but `winners[0]` is not `winner`, or it
  lists winners on a draw, the list is replaced by `[winner]`.
- **Validation happens item by item.** One bad battle, event or nation row is dropped on its own. A
  message whose envelope is bad (`type`, `serverTime`, `stats`) is dropped whole.
- **The relay validates what it sends.** `feedMessageProblem` runs on every outgoing message. Invalid
  items are logged (`[feed] schema v2: ...`) and dropped. A message with a broken envelope is not
  sent. The relay builds messages from sanitised data, so this only fires on a relay bug.

## Privacy

The feed is public, so it never carries a room code, a seat id, a reconnect token or an address. It
holds call signs only for matches that have started, never for a waiting lobby (`stats.openLobbies`
counts lobbies but names nobody). `stats.nations` holds counts only.

## Messages (relay to client)

```ts
FEED_SNAPSHOT { schema?: number; serverTime: number; stats: FeedStats; battles: FeedBattle[]; events: FeedEvent[] /* oldest first */ }
FEED_EVENT    { schema?: number; event: FeedEvent; stats: FeedStats }
FEED_BATTLES  { schema?: number; serverTime: number; stats: FeedStats; battles: FeedBattle[] }
```

The relay sends at most 24 battles and keeps the 40 most recent events. The parser accepts up to 64
of each.

### FeedPlayer (a side)

| Field | Type | Limits | Notes |
| --- | --- | --- | --- |
| `name` | string | 1-128 chars | The nation's display name: its human call signs joined with `' & '`, or an AI nation's name. |
| `countryId` | string \| null | ≤ 32 chars | A country id from `src/config/countries.ts`. Readers must handle unknown ids. |
| `commanders` | string[] (schema 2) | ≤ 8 entries, 1-64 chars each | The nation's human seats' call signs in join order. `[]` means an AI-held nation. |

In a started match, a side is a **nation** (since M5.2), even when several commanders share it. The
one exception is the `player_left` actor, which is the single commander who left (no `commanders`).

### FeedBattle

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string ≤ 64 | An opaque feed id, never the room code. |
| `mapId` | string ≤ 64 | A map catalog id (`random` for a procedural map). |
| `phase` | `'lobby' \| 'in_game' \| 'finished'` | The relay lists only `in_game` and `finished`. |
| `players` | FeedPlayer[] ≤ 16 | The match's nations in slot order. |
| `maxPlayers` | integer ≥ 0 | The room's human seat cap. |
| `startedAt`, `finishedAt` | ms \| null | Server clock. |
| `winner` | FeedPlayer \| null | Set when finished; null on a draw. |
| `winners` | FeedPlayer[] (schema 2) | Every winning nation: `winner` first (the sim's lowest-index winner), then slot order. `[]` while running or on a draw. |

### FeedEvent

| Field | Type | Notes |
| --- | --- | --- |
| `id` | integer ≥ 0 | Increases within one relay process. |
| `at` | ms | Server clock. |
| `battleId`, `mapId` | string ≤ 64 | |
| `kind` | `match_started`, `structure_destroyed`, `structure_captured`, `superweapon_fired`, `player_defeated`, `player_left`, `match_won`, `match_drawn` | Unknown kinds are dropped. |
| `actor` | FeedPlayer \| null | Who did it: attacker, capturer, firer, leaver or winner. |
| `target` | FeedPlayer \| null | Who it happened to: the owner of a destroyed structure, or a defeated nation. |
| `structureType` | string ≤ 64, optional | A structure id from `src/config/structures.ts`. |
| `players` | FeedPlayer[], optional | `match_started` only: every nation in slot order. |
| `winners` | FeedPlayer[] (schema 2) | `match_won` only: every winning nation, with `actor = winners[0]`. |

In-match moments are only published after a strict majority of nations agree on them (see
`server/feed.ts` `tallyReport`). Names always come from the relay's roster, never from a report.

### FeedStats

| Field | Notes |
| --- | --- |
| `battlesInProgress`, `openLobbies` | Room counts. |
| `commandersInBattle` | Connected human **seats** in matches in progress. Four commanders on one nation count as four. |
| `commandersOnline` | Relay sockets, not counting feed-only viewers. |
| `structuresRazedToday` | Since 00:00 UTC. |
| `nations?` | `FeedNationTally[]` (M5.1): `{countryId, battlesToday, winsToday, activeCommanders}` per playable nation, in config order. These are counts only. A bad row is dropped; a bad list is left out. |

All counts are non-negative integers.

## Adding a field (schema 3 and later)

1. Add the optional field to the types in `src/shared/types.ts` and bump `FEED_SCHEMA_VERSION`.
2. In `src/shared/feedSchema.ts`, validate the field in the matching `parseFeed*` function, normalise
   it for messages that lack it, and strip it in `encodeFeedMessage` for every schema below the one
   that added it.
3. Add a row to the version table above and a case to `src/app/home/__checks__/feedSchema.ts`.
4. Clients from before the change keep working without further steps: they ask for their own schema
   and get it.
