# Player flows: implementation spec (New World Order Battlefield)

Status: final spec, judged from two proposals (A "Play-first", B "Social-first").
Scope: launcher-style flows (quick play, match discovery, local identity, friends and invites, profile, settings, app shell), plus three fixed items: `LobbyState.minNations`, the KICK address trust rule and the audio popover restyle.

**Look and feel.** The flows borrow the structure of big casual game platforms: one PLAY button, cards to browse, a persistent identity, and a nav that is always there. The look stays our realistic modern-military briefing room: tokens from `src/app/lobby/briefing.css`, squared panels, hairlines, mono stencil labels and our sprites.

Hard limits:
- Nothing bright, chunky or cartoon.
- No third-party names, logos, assets or trade dress, in code or copy. No other game or platform is named anywhere in the repo.

---

## 0. Judgement

Scores are 1-5.

| Criterion | A Play-first | B Social-first | Notes |
|---|---|---|---|
| Ease | 5 | 4 | A: P shortcut, profile-derived defaults, one-action QuickReadyBar, PLAY always in the nav. B: no call-sign prompt ever (D3), which beats A's first-run step. |
| Fun / engagement | 4 | 4 | A: streak, "Service record +1", Continue card. B: insignia editor, squad strip, D7 auto-deploy countdown (nobody waits forever). |
| Time-to-battle | 5 | 4 | A sets out explicit click budgets and an acceptance list. B's quick play also auto-readies, but custom rooms need READY. |
| Social | 3 | 5 | B: InviteSheet, SquadStrip, "X joined" toasts, REGROUP, `/join/[code]` landing. |
| Feasibility with the current relay | 3 | 4 | A runs quick play as client-side orchestration (a list call, then a join, which can race). B uses one atomic relay QUICK_PLAY and an opaque `listingId` that never exposes the room code. B also checked the start rule (AI nations count toward MIN_NATIONS, `relay.ts:867`). |
| Visual fit | 4 | 5 | Both fit. B states the rules (amber only for the primary action, teal for active, nothing past `rounded-sm`). A's centre "launch key" tab is a good touch. |
| **Total** | **24** | **26** | |

**Decision.** A is the base for flows, acceptance targets, routes, the results screen and the nav details, because the user's top priority is ease and time-to-battle. B supplies:
- the relay protocol (QUICK_PLAY / LIST_MATCHES / JOIN_LISTED / listingId);
- "never ask for a call sign" (D3);
- the lone-player countdown (D7);
- the invite landing;
- InviteSheet;
- the toast store;
- the AudioMixer extraction;
- the insignia editor;
- the visual rules;
- REGROUP as phase 2.

Where A and B differ on where the lobby sits, B wins: the lobby stays outside the menus' layout, because its CommandBar needs the bottom edge.

---

## 1. Decision log

Every call below is a decision made under the user's delegation. Code comments and the PR description should refer to these ids.

| Id | Decision | Why |
|---|---|---|
| D1 | **The party is the room.** The relay keeps no persistent party object. A "squad" is the people in your current or last room. It is kept across matches by REGROUP (phase 2) and joined from outside by invite link. | There are no accounts, so there is no identity to hang a party on. Rooms already do it. |
| D2 | **Identity is local only.** `rts.profile.v1`, `rts.history.v1` and `rts.contacts.v1` live in localStorage. Only the call sign goes to the relay, exactly as today. No ids, emails, analytics or fingerprinting. Settings has a "Clear local data" button. | No personal data leaves the device. |
| D3 | **A call sign is never asked for mid-flow.** On first load we generate one, `WORD-NN` (for example `VIPER-27`), from a fixed list of 64 military-neutral words plus 2 digits, using `crypto.getRandomValues`. This is UI code, so the engine's Math.random rule does not apply. The player can rename it anytime from the IdentityChip, `/profile` or `/settings`. The "Enter a call sign first." error path is removed. | It saves the first-run click A needed. |
| D4 | **The emblem (insignia) is deterministic from `{callSign, emblemSeed}`.** It is generated (frame, device, tone and sprite silhouette) and can be overridden part by part in the editor. Other players see a call-sign-only emblem (seed 0), so there is **no protocol change**. You see your customised one. | It feels personal with zero relay cost. |
| D5 | **Public listing is opt-in.** Quick-play rooms are listed by default. Rooms made with Create briefing default to private ("Invite only"); the host flips "List in Matches". Listings use an opaque `listingId`, never the room code and never the feed id. | This is the relay rule from the brief. |
| D6 | **Nations are picked for you.** Quick play and joining from a card pick, in order: the nation selected on Home (`src/lib/nationChoice.ts`: the pick, else the last skirmish's or last played) if free, else the first free playable nation (`PLAYABLE_NATION_ORDER`). When it was taken, a toast names the nation you got. Quick play also auto-readies. Joining a custom room from a card does not auto-ready; READY is the one remaining click. | It cuts clicks without overriding hosts of custom games. |
| D7 | **Lone quick-play player.** "Deploy vs AI now" is visible from second 0. At 45 s alone, a 10 s countdown banner shows "Deploying vs AI in 10 s · Keep waiting". At 0, the client (as host) adds one `normal` AI nation via UPDATE_SETTINGS, and since everyone is ready, the match starts. A human who joins first cancels the countdown. "Keep waiting" disables auto-deploy for that room. | Nobody waits forever. AI nations count toward MIN_NATIONS (`server/relay.ts:867`). |
| D8 | **Invite links.** The short link is `/join/CODE`; the existing `/lobby?code=CODE` also works and takes the same path. With a profile, the page joins at once and shows "Joining room CODE… Cancel" while it does; Cancel undoes it. On a first visit it shows one card with the generated call sign (editable) and "Join briefing", which is 1 click. A **Same team** link adds `?team=<nation>` and seats the friend in that nation (else the host's, else their own pick); without it (**Versus**), and for typed codes, friends lead their own nation. | |
| D9 | **Relay down means PLAY plays offline.** The PLAY label becomes "Play vs AI" and starts Play vs AI right away: the selected nation, `random` map and one AI. No toast: the button already says so. When the relay was not known to be down, a toast offers it instead. Home's Quick match never switches to a skirmish; it offers one in the toast, since Play vs AI is beside it. | It never dead-ends. |
| D10 | **Friends are local name pins.** There is no presence (no ids). "Invite" copies or shares your room link and shows a toast that names the friend. Hints from feed names are out of scope. | Honest about what we can know. |
| D11 | **One game, every screen.** Home `/` is the main menu; every other page lies over the same scene in the same frame: a big title, an arrow and `Esc` back, a dark panel. There is no website navigation bar. Old addresses keep working. The lobby keeps its own bar, with "Briefing" and the way back at its left; the match has none of this. | It must feel like a game from the first second. |
| D12 | **Visual language.** See section 9. Amber `--cta` marks only the single primary action per screen. Teal `--accent` marks active, focus and selection. Panels are squared with `bf-ticks` corners. Nothing is rounded past `rounded-sm`. There are no bright fills or bounce animations, and no emoji. | |
| D13 | **QUICK_PLAY matching is atomic on the relay** (B), not list-then-join on the client (A). | No races, and one round trip. |
| D14 | **Results history** is written once per matchId by the play page, from the outcome the engine already reports. Records are capped at 100. | |
| D15 | **minNations comes from the relay.** The client keeps `DEFAULT_MIN_NATIONS` only as a fallback for older relays during a rolling deploy. | |

---

## 2. Target outcomes and click budgets (acceptance)

Clicks are counted from `/`. "Click" means a pointer or keyboard activation.

| Scenario | Path | Clicks to battle |
|---|---|---|
| Returning or first-time player, someone online | PLAY → lands in a room, seated in their nation and auto-ready. The match starts when the room is ready. | **1** |
| Nobody online | PLAY → "Deploy vs AI now" (or wait 55 s for the D7 auto-deploy) | **2** (or 1 plus a wait) |
| Relay down | Play vs AI | **1** |
| Custom room from a card | Matches tab → Join (auto-seated) → READY | **3** (2 from `/matches`) |
| Invite link, profile exists | open the link → READY | **1** (0 before READY) |
| Invite link, first visit | open the link → Join briefing → READY | **2** |
| Play vs AI | Home "Play vs AI" | **1** |
| Skirmish rematch | Home Continue card "Rematch" | **1** |
| After an online match | Results → "Play again" (quick play) | **1** |

Also required:
- PLAY is reachable in at most 1 click from every shell page. It is in the desktop nav (not on `/skirmish`, where Start is the one amber button), and Home is the first phone tab.
- The `P` key triggers Quick match on `/` and PLAY on `/play` when focus is not in a text field.

---

## 3. Routes

There is one route group, `src/app/(hub)/`. Its layout holds the scene behind the menus. Moving pages into the group changes no URLs.

| Route | File | Purpose |
|---|---|---|
| `/` | `src/app/(hub)/page.tsx` | The main menu (section 6.1). Its panels have addresses: `/#campaign`, `/#multiplayer`, `/#nation`, `/#battlefield`. |
| `/play` | `src/app/(hub)/play/page.tsx` (new) | Play hub: Quick play, Browse matches, Create briefing, Join with code, Skirmish vs AI. A static segment beside `/play/[matchId]`; the App Router resolves static segments first. |
| `/matches` | `src/app/(hub)/matches/page.tsx` (new) | Discovery grid of listed open rooms, plus "Live battles" (the read-only feed list moved from HomeLive). |
| `/profile` | `src/app/(hub)/profile/page.tsx` (new) | Identity, service record, history, contacts. |
| `/settings` | `src/app/(hub)/settings/page.tsx` (new) | Identity, audio mixer, gameplay preferences, local data. |
| `/skirmish` | `src/app/(hub)/skirmish/page.tsx` (moved) | Custom battle. Defaults come from the profile. |
| `/join/[code]` | `src/app/join/[code]/page.tsx` (in the menus' frame, `HubFrame`) | Invite landing (D8). |
| `/lobby` | `src/app/lobby/page.tsx` (unchanged location) | The room. With no room and no `?code`, it redirects client-side to `/play`. With `?code=`, it runs the InviteLanding behaviour. |
| `/play/[matchId]` | unchanged | The game: no shell, redesigned results. |

`/play/[matchId]/page.tsx` must keep working after `(hub)/play/page.tsx` is added. Verify with `npm run build` and by loading both `/play` and `/play/skirmish-xxxx`.

---

## 4. Relay and protocol changes

The protocol moves from `PROTOCOL_VERSION = 23` to **24** (a single bump covers everything in this section).

### 4.1 `LobbyState.minNations` (D15)

- In `src/shared/types.ts`, add to `LobbyState`:
  `/** Least nations (human + AI) the relay starts a match with (its MIN_PLAYERS). */ minNations: number;`
- In `server/relay.ts`, CREATE_ROOM (and QUICK_PLAY's create path) sets `minNations: MIN_NATIONS` in the new room's lobby.
- In `src/app/lobby/model.ts`, `minNations(lobby)` returns `lobby.minNations` when it is a positive integer, else `DEFAULT_MIN_NATIONS`. Remove the `as LobbyState & {minNations?}` cast.
- `StartChecklist` uses it, as it already does via `model.ts:455`.
- Checks:
  - `server/__checks__/relay.ts` gets the case "LOBBY_STATE carries minNations": `createRelay({minPlayers: 3})`, then CREATE_ROOM, then assert `lobby.minNations === 3`; also assert it for `minPlayers: 1`.
  - `src/app/lobby/__checks__/model.ts` gets a fallback case for a missing field.

### 4.2 KICK address trust (decision 2 from the brief)

- Move `remoteAddress` out of `server/index.ts` into a new `server/address.ts`. It is pure, does no React or network work, and can be imported by the checks without starting a server:

```ts
export function clientAddress(
  req: { headers: Record<string, string | string[] | undefined>; socket: { remoteAddress?: string } },
  env: { FLY_APP_NAME?: string; TRUST_PROXY?: string } = process.env,
): string | undefined
```

- Rules, in order:
  1. If `env.FLY_APP_NAME` is a non-empty string and the `fly-client-ip` header is present, use it (trimmed; last value if repeated).
  2. If `env.TRUST_PROXY === '1'` and `x-forwarded-for` is present, use its last comma-separated hop (trimmed).
  3. Otherwise use `req.socket.remoteAddress`.
- Headers that are not trusted are ignored entirely.
- `server/index.ts` calls `clientAddress(req)`. Update its doc comment.
- Add `server/__checks__/address.ts` cases, or put them in `relay.ts` checks and wire them into `test:relay`. They cover:
  - spoofed `fly-client-ip` without FLY_APP_NAME → socket address;
  - with FLY_APP_NAME → header;
  - XFF without TRUST_PROXY → socket;
  - `TRUST_PROXY=1` → last hop;
  - `TRUST_PROXY=true` (not `'1'`) → socket;
  - both env vars set → fly header wins.
- Plus one end-to-end KICK case: two clients with the same spoofed XFF but different socket addresses, and no env. Kicking one must not block the other's rejoin.
- A new check file in a `__checks__` folder runs by itself (`scripts/checkList.ts`).

### 4.3 Public listing (D5), quick play (D13) and REGROUP (phase 2)

**Room fields** (server-only, never sent in LobbyState except `listed`):
- `room.listingId: string | null`: `randomBytes(6).toString('base64url')`. It is generated when the room becomes listed and **regenerated** each time it is re-listed, so a stale id cannot be used to track a room.
- `RoomSettings.quickPlay: boolean` (read-only: set by QUICK_PLAY, ignored in UPDATE_SETTINGS; visible to members so the client shows the quick-play layout).
- `room.contentHash`: already implicit; it is used to filter listings.

**Add to `RoomSettings`:** `listed: boolean`.
- Default `false` for CREATE_ROOM and `true` for QUICK_PLAY rooms.
- The host changes it via UPDATE_SETTINGS. It is validated as a boolean; anything else → BAD_MESSAGE.
- Because it is in settings, everyone sees "Public / Invite only" in the room.

**New client messages:**

```ts
/** Any socket: compatible, listed, waiting rooms. Rate limited (LIST bucket). */
export interface ListMatchesMsg { type: 'LIST_MATCHES'; protocolVersion: number; contentHash: string; }

/** Join a listed room by its listing id (never by code). Spends a lobby token. */
export interface JoinListedMsg { type: 'JOIN_LISTED'; protocolVersion: number; contentHash: string; listingId: string; name: string; }

/** Join the best open quick-play room, or create a listed quick-play room. Spends a lobby token. */
export interface QuickPlayMsg { type: 'QUICK_PLAY'; protocolVersion: number; contentHash: string; name: string; }
```

**New server message:**

```ts
export interface OpenMatch {
  listingId: string;
  mapId: string;                         // 'random' allowed
  diplomacy: RoomDiplomacy;              // mode: 'off' = free-for-all, else blocs
  quickPlay: boolean;
  humans: number;                        // seated humans
  maxPlayers: number;
  nations: CountryId[];                  // joined human nations then AI nations, slot order; no names, no ids
  aiNations: number;
  hostName: string;                      // the host's call sign (already public in the feed); sanitised
  pingMs: number | null;                 // median of seats' reported pingMs, rounded to 10; null if unknown
  ageS: number;                          // seconds since the room was created, floored
}
export interface MatchListMsg { type: 'MATCH_LIST'; serverTime: number; matches: OpenMatch[]; }
```

`ErrorCode` gains `LISTING_GONE`, sent when a listing id is unknown, stale, unlisted, in game or full. It covers all of these so that it reveals nothing.

**Relay behaviour:**
- **Which rooms LIST_MATCHES returns.** All of these must hold:
  - `phase === 'waiting'`;
  - `settings.listed`;
  - `humans < maxPlayers`;
  - the content hash equals the request's;
  - the protocol matches; if not → PROTOCOL_MISMATCH, as now.
- **Order and caps.**
  - Order: quick-play first, then most humans, then oldest.
  - At most **24** entries.
  - At most **1 entry per host address**, to stop one client from flooding the list.
- **Rate limit.** A per-client LIST bucket with capacity 3, refilling 1 per 2 s. When empty → ERROR RATE_LIMITED and no list.
- **Not a lobby mutation.** LIST_MATCHES does not use the lobby bucket.
- **No socket needs a room** to list.
- **JOIN_LISTED.**
  - Validate `listingId` as a string of at most 16 chars, `[A-Za-z0-9_-]`; otherwise BAD_MESSAGE.
  - Look it up in a `Map<listingId, Room>`. If it is missing, the room is unlisted, in game or full → LISTING_GONE.
  - Then apply the same checks as JOIN_ROOM: version, kicked (by id and address), and ROOM_FULL mapped to LISTING_GONE.
  - On success, `addPlayer` and `broadcastLobby`.
  - The joiner learns the room code from its own LOBBY_STATE. That is fine, because a member of a room may know its code. The public list never contains it.
- **QUICK_PLAY.** Candidate rooms are waiting rooms where `listed && humans < maxPlayers`, with the same content hash, and the client is not kicked from them. Quick-play rooms come first, then the one with the most humans, then the oldest. (Review round 2: custom listed rooms are candidates too. Their host opted in to strangers, and PLAY must not leave a player alone while a listed briefing has a free seat.) If one exists, join it as JOIN_LISTED does. If none exists, create a room with:
  - `listed: true`, `quickPlay: true`, `maxPlayers: 4`, `mapId: 'random'`, `diplomacy: 'off'`;
  - default seats per nation, no AI;
  - the creator as host.

  This is atomic in the single-threaded relay, so there is no race. Both QUICK_PLAY and JOIN_LISTED are added to `LOBBY_MUTATIONS`.
- **Map of listing ids.** Rooms are added to the map when they become listed and removed when they are unlisted, start (`in_game`) or are destroyed. Regenerate the id on re-list.
- **The feed is unchanged.** `FeedBattle.id` remains the separate random feed id. Add a check: no FEED_* message and no MATCH_LIST ever contains a room code or a player id.

**New `test:relay` cases** (each with a fresh relay):

| # | Case |
|---|---|
| L1 | CREATE_ROOM defaults to `listed:false`; LIST_MATCHES returns `[]`. |
| L2 | The host sets `listed:true`, so the room appears. The entry has no `matchId`, no room code substring and no player ids. Recursively scan every string in the message: none equals the code or any `players[].id`. |
| L3 | A non-host setting `listed` → NOT_HOST. `listed:'yes'` → BAD_MESSAGE. |
| L4 | JOIN_LISTED with a valid id joins, and the joiner's LOBBY_STATE has the code. With an unknown or garbage id → LISTING_GONE / BAD_MESSAGE. |
| L5 | Unlist, then relist: the old listingId → LISTING_GONE and the new id differs. |
| L6 | A room that starts its match disappears from the list, and its id → LISTING_GONE. |
| L7 | A full room is not listed, and JOIN_LISTED → LISTING_GONE. |
| L8 | A content hash mismatch: the room is not listed for that client. |
| L9 | LIST_MATCHES rate limit: the 4th call in under 2 s → RATE_LIMITED, and calls work again after the fake clock advances. |
| L10 | The list is capped at 24 entries, with 1 per host address. |
| L11 | QUICK_PLAY with no rooms creates a listed quickPlay room. A second client's QUICK_PLAY joins the same room. A third client joins it too, until it is full; then a new room is made. |
| L12 | QUICK_PLAY ignores private rooms, prefers a quick-play room over a custom listed one, and falls back to a custom listed room when no quick-play room is open. A client kicked from a quick-play room is placed elsewhere. |
| L13 | Quick play solo plus an AI nation via UPDATE_SETTINGS, all ready, with `minPlayers: 2` → START_MATCH (D7 path). |
| L14 | No FEED_* message or MATCH_LIST across a full create/list/join/start/finish run contains the room code. |
| M1/M2 | minNations (4.1). |
| K1-K7 | Address trust (4.2). |

**Phase 2: REGROUP** (implement after phase 1 ships; optional within this task, but keep the protocol slot).
- After a match finishes (`room.feed.finishedAt !== null`), any seat may send `{type:'REGROUP'}`.
- The first one creates a fresh **waiting** room. Its settings are copied with `aiNations` kept, it has the same `listed` flag, and the sender is host. The relay sends `{type:'REGROUP_OFFER', code}` to every still-connected human seat of the old room.
- Accepting is a normal JOIN_ROOM.
- One REGROUP per finished room: later ones get the same offer.
- Cases: R1 offer delivered to the connected seats only; R2 a second REGROUP reuses the room; R3 REGROUP before the finish → WRONG_PHASE.
- Rooms never return to `waiting` (`relay.ts:906`), so this is a new room by design.

### 4.4 Client relay API (`src/lib/relayClient.ts`)

- Add `quickPlay(name)`, `listMatches()`, `joinListed(listingId, name)` and `setListed(bool)`. The last is sugar for UPDATE_SETTINGS.
- The store exposes `matchList: OpenMatch[] | null` and `matchListAt`.
- Phase 2 adds `regroup()` and the `regroupOffer` state.
- **Connect timeout.** `ensureConnected(timeoutMs = 4000): Promise<boolean>` resolves `false` on timeout or error. Quick play's offline fallback depends on it.
- `getRelay()` stays a module singleton. Client navigation between shell pages and the lobby keeps the socket.

---

## 5. Local data (`src/lib`, framework-free; React adapters live in `src/app`)

| File | Key | Shape and behaviour |
|---|---|---|
| `src/lib/profile.ts` | `rts.profile.v1` | Fields: `{v:1, callSign, emblem:{seed:number, frame?:'diamond'\|'shield'\|'roundel'\|'plate', device?:'chevron1'\|'chevron2'\|'chevron3'\|'star'\|'wings'\|'rifles', tone?:number, sprite?:UnitId\|null}, favouriteNation: CountryId\|null, lastSkirmish: {countryId, mapId, ai:[{countryId,difficulty}]}\|null, prefs:{autoReadyQuickPlay:true, autoDeployAlone:true, reducedMotion:'system'\|'on'\|'off'}, createdAt}`. Behaviour: on first load, migrate `rts.commanderName` if present, else generate (D3); keep writing `rts.commanderName` for one release so the old lobby code keeps working. Exports `loadProfile()`, `saveProfile(patch)`, `subscribe(fn)`, `generateCallSign(rand)` and `sanitizeCallSign`, which matches the relay's `sanitizeName` rules (length and charset) so the call sign shown equals the one sent. Country ids are validated against `src/config/countries.ts`; unknown ids → null. |
| `src/lib/history.ts` | `rts.history.v1` | Ring buffer of 100 entries `{id: matchId, at, mode:'skirmish'\|'online', mapId, countryId, result:'win'\|'loss'\|'draw'\|'abandoned', durationS, opponents:[{name, countryId, ai:boolean}], squad:string[]}`. `record(entry)` does nothing if `id` already exists. `deriveStats(entries)` returns matches, wins, losses, winRate, favouriteNation (most-played countryId, ties to the most recent), currentStreak and bestStreak. `recentPlayers(entries)` returns unique human names, most recent first. |
| `src/lib/contacts.ts` | `rts.contacts.v1` | `{recent: [{name, lastSeen, lastNation}], pinned: [{name, pinnedAt, note?}]}`. Recent is capped at 30 and filled from `LobbyState.players` (other humans) when a match starts and from history. Pinned is capped at 50. Exports `pin`, `unpin`, `remove` and `touchRecent`. Never sent anywhere. |
| `src/lib/emblem.ts` | (none) | `emblemParts(callSign, override?)`: FNV-1a 32-bit hash → frame, device, tone (an index into a muted camo palette from `src/app/components/slotColors.ts`) and sprite (one of the existing unit sprite ids from `src/config/units.ts`), plus a 2-letter stencil mark from the call sign. Pure. |
| `src/lib/quickPlay.ts` | (none) | The orchestrator (section 7.1). |
| `src/lib/roomList.ts` | (none) | Polls `listMatches()` every 5 s while `document.visibilityState === 'visible'` and a subscriber exists. It pauses when the page is hidden and on RATE_LIMITED backs off to 10 s. It exposes `useSyncExternalStore`-compatible `subscribe` and `getSnapshot`. |

Malformed JSON in any key → reset that key to its default. Never throw in render. All reads are guarded for SSR (`typeof window`).

React state holds only UI and profile data. Game state stays in the engine, as today.

---

## 6. Pages and component tree (+ new, ~ changed)

```
src/app/(hub)/layout.tsx                 + SkipLink, Backdrop (the scene), StorageNotice, <main id="content">
src/app/menu/MainMenu.tsx                + the main menu and its panels (CampaignPanel, MultiplayerPanel, NationPanel, MissionCard)
src/app/menu/Backdrop.tsx                + the picture behind every menu page; asks menu/stage.ts for the live scene
src/app/menu/stage.ts                    + the one live scene: how much of it is wanted, and the way into a battle
src/app/menu/chrome.tsx                  + Plate (insignia, call sign, rank, uplink) and the key hints
src/app/menu/useSteering.ts              + arrow keys, Enter, Esc and a gamepad on every menu page
src/app/shell/Screen.tsx                 + the frame of every other page: title, way back, panel; CardScreen for a single card
src/app/shell/Section.tsx                + one matter on such a page, under its heading
src/app/shell/HubFrame.tsx               + the same frame for /join, the 404 page and the dead ends of /play/<code>
src/app/shell/UplinkPill.tsx             + wraps lobby/shell/UplinkStatus logic: "Uplink 42 ms" / "Offline"
src/app/shell/IdentityChip.tsx           + Insignia + call sign; popover: rename, "Edit insignia" -> /profile
src/app/shell/InviteWatcher.tsx          + toasts: "<name> joined your briefing" while you host a waiting room (relay store diff)
src/app/toasts/toastStore.ts             + framework-free store (moved from lobby showToast/dismissToast); max 3; 4 s default; actions
src/app/toasts/ToastHost.tsx             + stack; under the plate in the menus, at the top in the lobby; aria-live="polite"
src/app/lobby/ui/Toast.tsx               ~ becomes the item renderer
src/app/lobby/useLobbyActions.ts         ~ re-export showToast from toastStore; name from profile
src/app/identity/Insignia.tsx            + SVG from emblemParts(); sizes 20/32/64/128; NationEmblem stroke style
src/app/identity/InsigniaEditor.tsx      + part pickers (Segmented) + Regenerate; live preview
src/app/identity/CallSignInput.tsx       ~ generalised from lobby/screens/CallSignField.tsx
src/app/identity/useProfile.ts           + useSyncExternalStore over lib/profile
src/app/components/MatchCard.tsx         + section 6.3
src/app/components/PlayButton.tsx        + section 7.1 state machine
src/app/components/MapThumb.tsx          + small MapPreview wrapper; 'random' -> hatched "Procedural theatre" plate
src/app/home/ContinueCard.tsx            + priority: live match session (rts.match) "Rejoin battle" > rts.lastRoom waiting "Back to briefing CODE" > last skirmish "Rematch"
src/app/home/OpenMatchesStrip.tsx        + first 2 MatchCards, hidden when none are open + "All matches"
src/app/home/SquadStrip.tsx              + pinned then recent (max 6): Insignia, name, "Invite" (copies link if in a room, else creates a private room then copies)
src/app/home/HomeLive.tsx                ~ feed ticker stays; battlefield list -> /matches "Live battles"; link "N open briefings"
src/app/playhub/PlayHub.tsx              + PlayButton, ModeTile x4, JoinByCodeForm (reused), CreateBriefingCard (+ "List in Matches" switch)
src/app/matches/MatchesClient.tsx        + MatchFilters, grid, Empty/Loading/Offline states, LiveBattles
src/app/matches/MatchFilters.tsx         + Mode (All/Free-for-all/Blocs) · Map · "Has room" ; Segmented
src/app/profile/ProfileClient.tsx        + DogTag, ServiceRecord, HistoryTable, Contacts
src/app/settings/SettingsClient.tsx      + IdentityPanel, AudioMixer, GameplayPrefs, LocalDataPanel
src/app/audio/AudioMixer.tsx             + extracted body of the popover; shared by popover and /settings
src/app/audio/AudioSettingsButton.tsx    ~ restyled (section 9.3)
src/app/join/[code]/page.tsx             + InviteLanding (D8)
src/app/lobby/LobbyClient.tsx            ~ no-room/no-code -> router.replace('/play'); ?code -> InviteLanding behaviour; uses profile name
src/app/lobby/shell/TopBar.tsx           ~ leading "Room" with the way back, then the code + Invite, also Esc (ConfirmDialog if in room); host Open to all / Invite only switch
src/app/lobby/room/InviteSheet.tsx       + copy link (/join/CODE), navigator.share when available, pinned+recent rows "Copy invite", host "List in Matches"
src/app/lobby/room/QuickPlayWait.tsx     + searching banner + D7 countdown
src/app/lobby/room/CommandBar.tsx        ~ one primary action; says why Ready was lost; quick-play rooms show only READY/UNREADY + Leave
src/app/lobby/room/StartChecklist.tsx    ~ uses lobby.minNations; host action "Add AI opponent and deploy"
src/app/lobby/screens/RoomScreen.tsx     ~ every room opens on the simple view (CommandChain, NationList, Comms); "All details" opens the full board
src/app/lobby/screens/EntryScreen.tsx    ~ removed from routing (kept components JoinByCodeForm, CreateRoomCard reused by PlayHub)
src/app/lobby/model.ts                   ~ minNations typed
src/app/play/[matchId]/ResultsOverlay.tsx + extracted from GameCanvas.tsx 158-195 (section 6.6)
src/app/play/[matchId]/ResultsRoster.tsx  + humans with "Pin" (adds to contacts)
src/app/play/[matchId]/ConnectionLost.tsx + "Try rejoin" (within grace), "Play again", "Main menu"
src/app/play/[matchId]/PlayClient.tsx    ~ record history once; touchRecent; save lastSkirmish / favourite inputs; REGROUP_OFFER toast (phase 2)
src/app/(hub)/skirmish/SkirmishClient.tsx ~ defaults from profile; playerName = profile.callSign; saves lastSkirmish on start
src/lib/profile.ts, history.ts, contacts.ts, emblem.ts, quickPlay.ts, roomList.ts   + section 5
src/lib/relayClient.ts                   ~ section 4.4
src/shared/types.ts                      ~ section 4
server/relay.ts, server/index.ts, server/address.ts (+), server/__checks__/relay.ts  ~ section 4
docs/player-flows.md                     this file
```

Nothing new goes in `src/engine`. Nation names, colours and flags come from `src/config/countries.ts`, and maps from `src/config/maps/catalog.ts`. The existing `UnitSprite` lives in `src/app/lobby/ui/UnitSprite.tsx`. Import it from there; do not duplicate it.

### 6.1 Home `/`

A main menu, not a page: a live scene, a few large words, and one panel at a time over it.

- **The scene** (`src/app/menu/scene`): the forward base of the selected nation in low sun. A still of it is there with the first paint; on a desktop the live one fades in over it. Phones and tablets, Medium and Low graphics chosen by hand, data saving, reduced motion and browsers without WebGL2 keep the still. A machine that cannot keep the scene moving goes back to the still for a week.
- **The title moment:** on a first visit only, the logo and "Press any key".
- **The words:** World Crisis, Quick battle with whom it is against, then Campaign, Multiplayer, Custom battle, Nation, Profile and Settings. Quick battle and `P` start a battle against the AI at once; Find players is the main action of Multiplayer. The two names stand in `src/config/playNames.ts`.
- **Panels** over the scene, each with an address: Campaign, Multiplayer (Find players, open matches, a room code, a room of your own), Nation and Battlefield. `Esc`, B on a gamepad and the browser's Back close them.
- **The Earth** (`src/app/earth`) takes the scene's place while Campaign, Battlefield or Custom battle is open: the camera lifts from the base, then the globe is there, turned to the battlefield, with the rival in red. A click on it is a shortcut; the same choices are buttons in the panel. The scene and the Earth never stand on the graphics card together.
- **The mission card**, lower right: the daily operation, and what can be continued (a rematch, the last squad, a room you were in).
- **Into battle** (`menu/stage.ts`, `earth/stage.ts`): from the menu the camera climbs away from the base until the match shows the Earth it falls to; from an open globe that globe flies to the battlefield while the match loads. Not with reduced motion.

### 6.2 Multiplayer `/play`

The same panel as **Multiplayer** in the main menu, on a page of its own (`menu/MultiplayerPanel.tsx`, `playhub/PlayHub.tsx`):

- "Create room" (`#entry-create`) → a private room in the mode chosen, then `/lobby`; every rule can be changed there, in Room settings.
- "Join with code": the code typed large, then Join.
- The open rooms, and "All matches" → `/matches`.
- **Find players** is the amber bar at the foot. While the server does not answer it is **Quick battle**, against the AI.

### 6.3 Matches `/matches`

- **Filters:** Mode (All / Free-for-all / Blocs), Map (All plus catalog maps plus Random), and "Has room" (on by default). Filtering is client-side over the MATCH_LIST.
- **Grid:** 1 column on phone, 2 at md, 3 at lg.
- **MatchCard** is 4:3, a squared `--panel` with a 1 px `--line` border. It contains:
  - a MapThumb at the top (MapPreview at a small size; for `'random'`, a hatched plate and "Procedural theatre");
  - a stencil mode label ("FREE-FOR-ALL" / "BLOCS");
  - a QUICK tag when `quickPlay`;
  - a row of NationEmblem (20 px) for `nations`, with grey seat pips (SlotGlyph) for the remaining `maxPlayers - humans`;
  - "Host VIPER-27";
  - ping as "Uplink ~60 ms": your RTT plus the listing's median, coloured teal below 80, neutral up to 150, amber above;
  - an age stamp ("2 min");
  - a Join button (a secondary style; it becomes amber on hover or focus of the card).
- **Join flow.** Join → `joinListed` → seat per D6 → `/lobby`.
  - On LISTING_GONE, show the toast "That briefing just filled or closed", remove the card and refresh.
- **States:**
  - Loading: 6 skeleton cards with no shimmer when reduced motion is set.
  - Empty: "No open briefings." with buttons [PLAY] and [Create briefing].
  - Offline: "Uplink offline." with buttons [Play vs AI] and [Retry].
- **Live battles:** the read-only feed list below the grid (moved from HomeLive). It has no Join, because feed rooms have no code.

### 6.4 Profile `/profile`

The parts are tabs, and the open one is in the URL's hash (`profile/parts.ts`):

- **Service:** the insignia, the call sign and the rank from driven kills; battles, wins, win rate and runs as large numbers; the medals (`src/lib/career.ts`, `rts.career.v1`), struck or still to earn, with what each takes; the units driven; the favourite nation. The results card shows only what the battle added.
- **Insignia:** the mark and its parts.
- **Battles:** the last 20, won, lost, drawn, forfeited or left early.
- **Contacts:** recent and pinned commanders with Pin/Unpin, "Copy invite" and Remove.
  - "Copy invite" when not in a room asks first, creates a private room and then copies.

Everything is kept on this device only.

### 6.5 Settings `/settings`

Tabs again (`settings/parts.ts`), each a list of full-width rows; left and right change a row, also on a gamepad:

- **Audio**, **Graphics**, **Gameplay** (auto-ready in quick play, auto-deploy vs AI when alone), **Controls** and **Commander**.
- **Data:** export (a download; nothing is uploaded), clear history, clear contacts and reset everything, each asking first.

### 6.6 Results overlay (`/play/[matchId]`)

- **Title:** Victory / Defeat / Draw, keeping the logic from GameCanvas.
- **MatchStats**, as today.
- **"Service record +1"** line showing win, streak and favourite nation changes.
- **ResultsRoster** (online): each human gets a "Pin" button.
- **Actions** (one amber primary each):
  - Skirmish: **Rematch** (same setup, new seed via `createSkirmish`), "Change setup" → `/skirmish`, "Main menu".
  - After a private battle with somebody still at the report: **Again with NAME** (REGROUP), then "New opponents" (quick play).
  - Online: **Play again** (quick play), "Regroup" (phase 2: shown only if the relay supports it, i.e. the protocol is 24 and REGROUP is enabled), "View battlefield" (closes the overlay), "Main menu".
- **History:** written once on mount, keyed by matchId. The result comes from `hud.isWinner` / `hud.winnerName`; a match left before the outcome is recorded as `abandoned` on `pagehide`.

---

## 7. Flows

### 7.1 PlayButton and `quickPlay()` state machine

States and labels:
- `idle`: "PLAY";
- `connecting`: "Contacting HQ…";
- `searching`: "Finding a briefing…";
- `joined`: navigate;
- `offline`: "Play vs AI";
- `error`.

```
click → if relay snapshot says connected → QUICK_PLAY(profile.callSign)
       else ensureConnected(4000) → true: QUICK_PLAY ; false: state=offline, start Play vs AI (D9)
QUICK_PLAY → LOBBY_STATE (we are in a room) →
   pickNation(lobby, profile, history)  (D6) → SELECT_COUNTRY
   if prefs.autoReadyQuickPlay → SET_READY true
   router.push('/lobby')
errors: RATE_LIMITED → toast "Hold on a second" (button disabled 2 s); PROTOCOL/VERSION_MISMATCH → toast "Update available: reload" with Reload action; NATION_FULL/NO_SPAWN on pick → try next candidate (max 3), then leave unseated with the CommandBar showing "Choose a nation"
```

- The button is disabled while busy and shows a 1 px progress hairline, not a spinner blob.
- Esc or a second click while searching → cancel. If a room was already joined, send LEAVE_ROOM.
- When idle, the sub-label reads from the room list: "3 open briefings", or "Quick match · about 1 min" when none is open or the list has not loaded (quick play joins an open briefing first, then creates one).

### 7.2 Quick-play room (lobby)

- RoomScreen detects `settings.quickPlay` (section 4.3).
- **Layout.** The simple view, as in 7.3, with QuickPlayWait on top while you are alone.
- **Alone (no other humans):**
  - QuickPlayWait shows "Searching for commanders · 0:12", [Deploy vs AI now] (amber primary), [Invite a friend] (opens InviteSheet) and [Keep waiting].
  - At 45 s the D7 countdown starts.
  - Deploying adds `{countryId: first free playable ≠ mine, difficulty:'normal'}` through UPDATE_SETTINGS, as host. AI nations from config are fine.
- **Another human joins:** a toast "<name> joined" and an audio cue (existing UI bus). The countdown is cancelled. The match starts when all are ready, as now.
- **The host leaves:** host transfer as today. The new host's client takes over D7 duties.

### 7.3 A room of your own

"Create room" → CREATE_ROOM, invite only → `/lobby`. The room wears the menus' frame: its code large at the top beside the one Invite button (a press on the code copies it), slanted rows, and the amber bar at the foot. Arrow keys, Esc and a gamepad work as in the menus. The room opens on the simple view, for host and invited guests alike:

- **CommandChain:** my nation, its commanders (Ready / Not ready / Offline) and four role rows: what the role does, who holds it, and Take / Keep / Give up, or why not.
- **NationList:** every other nation, with Join team, Switch or Lead.
- **Comms**, and the CommandBar with one main action.
- "All details" opens the full nation board, the map and the start positions.
- **Room settings** (host) holds every host tool: map, alliances, seats, AI, remove a commander, start positions, close nation.
- **InviteSheet** asks Same team or Versus first, then offers Copy link, Share and the code to read out. After the host's Same team invite, one AI opponent joins together with the friend when the room has only one nation, because a match needs two. (Added at the invite, a host who readied up early started without the friend.) It opens only when asked for.
- **Losing Ready:** when the relay clears it (a setting, a role or a start position changed), the CommandBar says what changed, a cue plays and the button reads "Ready again".

### 7.4 Invite link (D8)

`/join/CODE`:
1. Validate the code against the room code alphabet and length 5. If invalid, show "That invite link is broken." with [PLAY].
2. If the profile existed before this visit: `ensureConnected` → JOIN_ROOM → seat per D6 → `/lobby` at once, behind "Joining room CODE…" with Cancel, which undoes it (LEAVE_ROOM) and shows the card of step 3.
3. First visit: "Checking briefing CODE…" while the relay answers CHECK_CODE (no seat taken); an unknown, started or full code shows its failure card at once (playtest 6). Otherwise (open, or no answer) one card with CallSignInput (generated) and [Join briefing].
4. Errors:
   - ROOM_NOT_FOUND / WRONG_PHASE → "That briefing has closed or already deployed." with [PLAY] [Browse matches];
   - KICKED → existing RemovedScreen copy;
   - relay down → RelayDownScreen with [Play vs AI].

`/lobby?code=` runs the same logic. RoomCodeChip copies `${origin}/join/${code}`; InviteSheet copies that, or the same with `?team=<nation>`.

### 7.5 Skirmish

- **Play vs AI:** one click: the selected nation against one AI on a `random` map. A one-off, so the last custom setup is kept.
- **`/skirmish`:** nation, opponent strength (one choice for every AI) and map on one screen. Alliances, more AI nations and partners are under Advanced, which opens by itself when the setup uses them. Pre-fills from `lastSkirmish` and the selected nation. `playerName` is the call sign.
- On start, save `lastSkirmish` and the selected nation, then navigate.

### 7.6 Connection lost (in game)

- Within the 15 s grace: "Reconnecting… [Try rejoin]", using REJOIN with the stored token, as today.
- After it, while another human seat still plays, the seat is parked (playtest 6): lockstep stops waiting on it,
  but a REJOIN reclaims it for `PARKED_HOLD_MS` (45 s) more; then SEAT_LEFT.
- After that: "You were dropped from the battle." with [Play again] [Main menu]. History records `abandoned`.
- Page reload (F5) or a closed-and-reopened tab within the grace: the seat secret (match id, seat, reconnect
  token) lives in this tab's sessionStorage (`rts.rejoin`; written at START_MATCH / REJOINED / pagehide, cleared
  on Leave, at the end of the match and on a refused REJOIN). /play/[matchId] shows "Reconnecting to your
  battle…" [Leave the battle] and REJOINs with lastTick -1; the relay resends the whole tick history (kept up to
  `TICK_HISTORY_CAP`, one hour at 20 Hz) and REJOINED.heldThrough. The page rebuilds the sim from the start config
  and fast-forwards through the history behind a "Reconnecting to your battle… Catching up" progress overlay
  (input, toasts, sounds and feed reports muted; past submissions / acks not resent), then play resumes in
  lockstep. Too late: "Seat released" with [Main menu]. Landing on another page within ~20 s offers a
  "Your battle is still running · Rejoin" toast. A reload no longer sends LEAVE_ROOM, so a closed tab costs the
  other seats the 15 s grace.

### 7.7 Toasts (InviteWatcher plus actions)

All toasts come from `toastStore`. Polite live region, at most 3 visible, newest on top.

- "<name> joined your briefing" (host or member, waiting rooms);
- "<name> left";
- "Invite link copied" (with the friend name when copied from contacts);
- "That briefing just filled or closed";
- "Update available: reload".

There is no toast in game except REGROUP_OFFER (phase 2), which reads "VIPER-27 is regrouping the squad [Join] [Dismiss]".

---

## 8. Navigation

**The main menu** leads everywhere; every other page leads back.
- **Upper left:** the page's title with an arrow before it. The arrow, `Esc` and a gamepad's B go back: Matches to Multiplayer, every other page to the main menu. `Esc` first closes an open dialog or lets go of a text field.
- **Upper right:** the plate with insignia, call sign and rank (linked to `/profile`), and the uplink's dot.
- **Bottom edge:** what the keys or the gamepad's buttons do, and the sound switch. A touch screen shows no hints; its sound switch is in the plate.
- **Keys:** arrows move the glow to the nearest item that way and scroll where there is none, Enter chooses, `P` plays from the main menu, `M` switches the sound.
- **The panel:** Settings, Play and the main menu's panels take the left half and leave the scene in sight; Profile and Matches take the width, and the scene holds still under them; Custom battle has the Earth at its right.

**Phone.** Upright, a page takes the whole screen over the dimmed still, and Custom battle stands under its globe. Held sideways it is laid out like a desktop.

**Accessibility.**
- "Skip to content" is the first focusable element.
- Each page has one `h1`, its title. The main menu's words are a `<nav>`.
- Focus rings are a 2 px `--accent` outline with a 2 px offset.
- Every target is ≥ 44 px on phone.
- `P` shortcut: `aria-keyshortcuts="P"` on PlayButton.

The lobby has its own bar. The game has none of this.

---

## 9. Visual rules

### 9.1 Tokens

- One token set for menus and match: `:root` in `src/app/globals.css`. `.briefing` (`src/app/lobby/briefing.css`) only adds the menu page background. `src/app/theme/__checks__/tokens.ts` checks contrast, a single definition per token, and that every `var()` resolves.
- `--line` edges static panels. `--line-strong` edges anything clickable and reaches 3:1 on every surface.
- Nation accents and `NationEmblem` marks live in `src/app/theme/nations.ts` and `src/app/components/NationEmblem.tsx`. They colour the emblem, the left end of the funds bar and the loading screen, never units, the minimap or a status.
- Names, labels and numbers wear the menu's condensed face (`--display`); whole sentences are Geist. In the battle, numbers use the same letters with digits of one width.
- The battle's parts (buttons, tabs, plates, figures, key caps) come from `play/[matchId]/hud/ui.tsx`; how to use them stands at the top of `hud/hud.css`, and `hud/__checks__/look.ts` fails when a HUD file brings its own colours, corners or letters.

### 9.2 Rules

- **Amber:** the next step, one per screen, and whatever is armed, focused or switched on. The pale plate marks the one chosen of a few (tabs, views, speeds).
- **Green, sky, orange, red:** yours or OK, ally or information, caution or a leaving ally, enemy or danger.
- **Neutral slate:** everything else.
- **Shapes:** dark plates; whatever can be pressed is slanted, large surfaces are square.
- **Effects:** no gradients beyond the existing subtle panel vignette, no drop-shadow glows, no bounce or scale-pop animations. Transitions are 120-160 ms opacity or translate and are disabled under reduced motion.
- **Imagery:** our sprites, NationEmblem, MapPreview and the globe only.

### 9.3 Audio popover restyle (decision 3)

AudioSettingsButton keeps its behaviour, placements and a11y: Esc, outside click, focus on open and refocus on close.

**Trigger.**
- `default`: a 36 px squared button, `rounded-sm`, 1 px `--line` border, `--panel` background, the SpeakerIcon redrawn with square caps and joins and 1.5 px strokes, and a mono "AUDIO" label from md up.
- `hud`: unchanged size; replace `rounded-md` with `rounded-sm`.

**Panel.**
- `w-72`, `rounded-sm`, `--panel-solid` background (no backdrop blur), 1 px `--line` border, bf-ticks corners, no large shadow (`shadow-black/40` small at most).
- **Header:** a stencil "AUDIO · COMMS MIX" and a mono "RESET" text button (no pill).

**Rows.**
- A flat list separated by hairlines (no rounded tinted cards). Master gets a 2 px `--accent` left rule.
- The mute button is a 32 px squared toggle; muted shows an amber outline plus a crossed icon.
- The label is mono uppercase 11 px, with the hint in slate 11 px.
- The value is a right-aligned mono readout, "070".

**Sliders.** A custom-styled range with a 2 px track in `--line`, the filled part in `--accent`, and a 10x14 rectangular thumb (no round knob). Keep native `input[type=range]` for a11y, styled through `accent-color` plus the `::-webkit-slider-thumb` / `::-moz-range-thumb` rules in briefing.css.

The panel body becomes `AudioMixer.tsx`, rendered by both the popover and `/settings`.

### 9.4 Insignia

- SVG with a 1.5 px stroke in the NationEmblem idiom:
  - frame (diamond, shield, roundel or square plate);
  - device (1-3 chevrons, star, wings or crossed rifles);
  - a muted tone fill at 25% opacity;
  - an optional unit-sprite silhouette at 20% opacity behind;
  - a 2-letter stencil mark.
- It never uses nation flags, so it does not imply an allegiance.

---

## 10. Implementation order (each step ends green on all checks)

1. **Relay fixes.** `server/address.ts` and KICK trust (4.2); `minNations` plus the protocol bump to 24 (4.1); model.ts. Add cases K1-K7, M1-M2.
2. **Listing and quick play on the relay** (4.3): types, relay, checks L1-L14; client API (4.4).
3. **Local data libs** (section 5) and the toast store move.
4. **Shell:** route group, the shared frame, IdentityChip, ToastHost and InviteWatcher; move `/` and `/skirmish` into `(hub)`; audio restyle and AudioMixer.
5. **Launcher, PlayHub, PlayButton and quickPlay**; offline fallback.
6. **Matches page and MatchCard.**
7. **Lobby changes:** QuickPlayWait and D7, CommandBar, InviteSheet, HQ link, Public switch, `/join/[code]` and the redirect of the entry screen.
8. **Results overlay, history, contacts, profile and settings.**
9. **Phase 2 (if time allows):** REGROUP plus R1-R3, the "Regroup" button and the offer toast.
10. **Docs:** this file is the single decision record (no separate `docs/social-flows.md`). Add a pointer to it from `docs/lobby-redesign.md`.

---

## 11. Verification

**Commands.** All must pass:
- `npm run typecheck`
- `npm run lint`
- `npm run test:determinism` (must be unaffected: no engine changes)
- `npm run test:relay` (the new cases)
- `npm run build`

**Grep guards:**
- no `react` or `next` import under `src/engine` or `server`;
- no `Math.random` under `src/engine`;
- no other game platform's name (case-insensitive grep, see the task brief) anywhere in `src`, `docs` or `server`.

**Manual and browser run.** Use these ports, kill only your own PIDs, and save screenshots to `/private/tmp/claude-501/s/251836591569/scratchpad/flows`:
- next dev on 3800-3899;
- the relay via `PORT=89xx MIN_PLAYERS=2 npx tsx server/index.ts`;
- Chrome with `--remote-debugging-port` 9500-9599.

Steps:
1. First visit `/`: there is no call-sign prompt. PLAY → lobby (alone, searching) → "Deploy vs AI now" → game. That is 2 clicks.
2. Second profile (a separate Chrome profile or incognito): PLAY joins the same room. The host sees a "joined" toast and the countdown cancels. Both ready, and the match starts.
3. `/matches` shows the quick-play card with no code visible. Inspect the WS frames: MATCH_LIST contains no 5-letter room code and no player ids.
4. A custom briefing defaults to private, so it is not listed; flip it to public and it is listed.
5. `/join/CODE` with a profile auto-joins; in a fresh profile it takes 1 click.
6. Stop the relay (your own PID): PLAY → Play vs AI starts.
7. Results: Rematch and Play again work; `/profile` shows the incremented stats and the history row; pinning a squadmate puts them in Contacts.
8. A phone viewport of 390x844: every menu page fills the screen with its title and the way back in sight; nothing covers its main action; the audio popover has the new look.

Screenshots to save: home desktop and phone, play hub, matches (empty and with a card), lobby quick-play alone with the countdown, profile, settings, the audio popover, and results.

---

## 12. Out of scope or deferred

- Accounts, server-side friends, presence and cross-device sync.
- Showing custom insignia to other players (it would need a protocol field; revisit later).
- Party objects on the relay beyond REGROUP.
- Matchmaking by skill or region (there is one relay).
- Spectating listed matches.
