# Lobby redesign: implementation spec ("Briefing Room")

Status: final spec. It merges proposal B ("Fast and Functional"), used as the base, with the best ideas of proposal A ("Command Briefing Room").
Scope: `src/app/lobby/**`, one small client change in `src/lib/relayClient.ts`, one line in `src/app/globals.css`, and one additive relay field (`minNations`, section 11) with a `test:relay` case.
Nothing in `src/engine` changes.

> Follow-up: the hub around this lobby (PLAY / quick play, Matches, invites, profile, toasts) and the
> changes it made here (no entry screen, InviteSheet, QuickPlayWait, Public / Invite-only) are specified
> in [docs/player-flows.md](./player-flows.md). The room now opens on the simple view described there (7.3):
> `CommandChain`, `NationList` and Comms. The Nation Board and briefing below are its "details" view, and
> kick, slot order and the host's nation lock moved into the Room settings sheet (`HostSettingsSheet`).

---

## 0. Judging

Each criterion is scored out of 10.

| Criterion | A "Command Briefing Room" | B "Fast and Functional" |
|---|---|---|
| Clarity | 8. "The board is the roster" is a strong idea, but there are many panels: map table, alignment panel, objective strip, command bar. | 9. One next action at all times, scan-first rows, and a state table. |
| Completeness vs capability list | 8. Covers roles, lock, partner, AI, reorder, kick and chat. Proposes an "Open rooms" list built from the feed, but `FeedBattle.id` is documented as "never the room code", so it cannot join anything. The text is cut off before states and errors. | 9. Covers everything, plus the NOT_ENOUGH_NATIONS gap, reconnect/rejoin, the rate-limit debounce, create presets and `?code=` links. |
| Mobile | 6. Layouts are mentioned but not specified. Rich dossiers are heavy on a 360 px screen. | 9. Mobile first, with tabs, a sticky CTA, safe-area padding and a bottom-sheet for settings. |
| Feasibility | 6. Large primitive library, the infeasible room list, a radar sweep and sprite watermarks. | 8. Lean tree and pure model. The `minNations` protocol change needs care, but it is small. |
| Atmosphere | 9. Map table, dossier paper, corner ticks, stamped labels, slot glyphs, the nation-colour vs slot-colour rule. | 6. "A thin briefing layer" only. |
| **Total** | **37** | **41** |

**Decision:** B is the base for structure, states, flows, mobile and the error strategy. From A we take:
- the visual language: briefing panels with corner ticks, dossier cards with a nation-colour band and a stamped `DOSSIER · ISO3`, the map as a lit "map table", and stencil labels;
- the two-colour rule (nation colour vs slot colour + glyph);
- the "status never by colour alone" rule;
- a pure `model.ts` with `startBlockers`;
- inline error placement via the last action;
- equal-weight neutral bloc folders;
- the NationEmblem and SlotGlyph components;
- the reduced-motion rules.

We reject:
- A's open-room list (not possible with the current feed);
- A's sprite watermark (optional polish, out of scope);
- A's separate ObjectiveStrip (the CommandBar carries it).

---

## 1. Principles (binding)

1. **One obvious next action.** A sticky CommandBar always holds the primary button: `Create / Join` → `Choose a nation` → `Ready up` → `Standing by` → `Deploying`.
2. **The board is the roster.** Seats appear only inside their nation's card. There is no separate player list.
3. **Status never by colour alone.** Every status has a glyph and a word.
4. **Two colour systems:**
   - Nation colour (`getCountry(id).color`) appears only on the emblem, the nation name and the dossier top band.
   - Slot colour (`slotColor(slot)` from `src/app/play/[matchId]/game/colors.ts`, moved per section 2) plus `SlotGlyph` appears wherever a spawn or team is identified: map markers, seat placards, chat names, slot order. Players see their in-game team colour before the match.
5. **Prevent errors.** Disable controls that would fail and show the reason next to them. Server errors are only for races and are placed inline next to the control that caused them.
6. **Data only from config.**
   - `COUNTRIES` / `getCountry`, `isPlayableCountryId`, `COUNTRY_FACTS` / `getCountryFacts`, `FACTS_SOURCES`
   - `BLOCS`, `NONALIGNED_PARTNERS`, `NONALIGNED_RATIONALE`, `blocOf`, `eligiblePartners`, `DOMESTIC_GRANT`, `getPartnerGrant`
   - `ROLE_TITLES`, `ROLE_ORDER`, `maxClaimable`, `DEFAULT_ROLE_SPLITS`
   - `MAP_CATALOG` / `getMapCatalogEntry`
   - No country name appears in a component. A bloc member missing from `COUNTRIES` (for example `iran` before M4.2) is skipped silently.
7. **No game state in React.**
   - Server state: `LobbyState`, chat and status come only through `useSyncExternalStore(relayStore)`.
   - Derived view data comes from pure functions in `model.ts` via `useMemo`.
   - `useState` holds UI state only: open tab, expanded nation, chat draft, chat channel, open dialog, pending action, unread counters, "last viewed briefing" stamp.
8. **Neutral tone.**
   - Generic role titles only. No real people.
   - Blocs get identical styling and order taken from `BLOCS`. Bloc headers never use nation colours or red/blue.
   - The bloc disclaimer is verbatim: **"Starting alignment loosely based on present-day agreements; not a judgement. Presidents can change alliances in the match."**
9. **Accessible and phone-ready.**
   - WCAG AA contrast.
   - 44 px minimum targets.
   - Full keyboard support.
   - Live regions for state changes.
   - Designed at 360 px first.

---

## 2. Files and component tree

All paths are under `src/app/lobby/` unless they are absolute from `src/`. The legend in the original was: (S) = server component, (C) = `'use client'`, (P) = pure TS (no React import). In the tree below these become the words "server", "client" and "pure TS"; a marker on a folder applies to every file in it.

```
page.tsx                              server. metadata; <div className="briefing ..."> shell; <Suspense fallback={<LobbySkeleton/>}><LobbyClient/></Suspense>
LobbyClient.tsx                       client. useSyncExternalStore(relayStore); screen state machine (section 4); START_MATCH routing; owns UI state
model.ts                              pure TS. view model (section 3)
errors.ts                             pure TS. ERROR_COPY + placeError (section 8)
useLobbyActions.ts                    client. send wrappers, pending/lastAction tracking, host stepper debounce, rejoin memory
LobbySkeleton.tsx                     server. aria-busy skeleton (top bar + 3 rows)

ui/                                   client. primitives, Tailwind only, no new deps
  Panel.tsx                           framed panel, corner ticks, optional <Stencil> header
  Stencil.tsx                         mono uppercase section label
  Button.tsx                          primary | secondary | ghost | danger; busy; size md|lg
  Segmented.tsx                       radiogroup with roving tabindex
  Stepper.tsx                         role=spinbutton −/+ control
  Switch.tsx                          role=switch
  Badge.tsx                           tone + glyph + text
  Sheet.tsx                           native <dialog>: bottom sheet <640 px, right drawer ≥640 px; focus trap/return; Esc closes
  ConfirmDialog.tsx                   small <dialog> for kick / leave room
  LiveRegion.tsx                      polite + assertive announcers; exports announce(msg, level)
  InlineError.tsx                     role=alert line under a control
  Toast.tsx                           screen-level non-blocking message (top centre, 6 s, dismissible)

src/app/components/NationEmblem.tsx   client. abstract emblem (rotated square + chevron, homepage diamond) in nation colour; no flags
src/app/components/SlotGlyph.tsx      client. slot colour + shape for slots 0..7
src/app/components/slotColors.ts      pure TS. moved from play/[matchId]/game/colors.ts: SLOT_COLORS, slotColor, SLOT_GLYPHS; colors.ts re-exports them (no behaviour change)

shell/
  LobbyShell.tsx                      header TopBar, main, CommandBar slot, LiveRegion, Toast host
  TopBar.tsx                          wordmark link "FRONTLINE COMMAND" → /, UplinkStatus, RoomCodeChip (in room), Leave room (in room)
  UplinkStatus.tsx                    glyph + word + ping
  RoomCodeChip.tsx                    code + Copy code + Share invite

screens/
  ConnectingScreen.tsx
  RelayDownScreen.tsx
  EntryScreen.tsx                     CallSignField, JoinByCodeForm, CreateRoomCard
    CallSignField.tsx
    JoinByCodeForm.tsx
    CreateRoomCard.tsx                presets (section 6.2)
    NationPrimer.tsx                  collapsed "Know the nations": reuses NationIntel for each playable country
  RoomScreen.tsx                      responsive grid + phone tabs (section 5)
  DeployingOverlay.tsx
  RemovedScreen.tsx                   KICKED | VERSION_MISMATCH | PROTOCOL_MISMATCH | REJOIN_FAILED (terminal)

room/
  NationBoard.tsx                     "Your nation" pinned, then BlocFolder × BLOCS, Non-aligned, Unaffiliated
    BlocFolder.tsx                    header + rationale + NationCard list
    NationCard.tsx                    dossier: collapsed row + expanded body (disclosure)
      SeatPlacard.tsx                 one seat: filled | open | AI | closed
      RoleChip.tsx                    read-only role chip (holder, claimed/auto)
      RoleClaimer.tsx                 my claim toggles (own nation only)
      NationLockSwitch.tsx            first seat only
      PartnerPicker.tsx               President only, partnerMode 'bonus'
      NationIntel.tsx                 passives, unique units, superweapon, support powers, facts (from CountryBrowser.tsx)
  BriefingPanel.tsx                   MapTable, RoomOrders, AlignmentPanel, SlotOrder (host)
    MapTable.tsx                      wraps MapPreview + overlays + legend + theatre label
    MapPreview.tsx                    existing renderer, new `markers` prop
    RoomOrders.tsx                    settings summary chips; host: "Room settings" → HostSettingsSheet
    HostSettingsSheet.tsx             map, diplomacy, seats/nation, max commanders, partners, AI nations
      AiNationsEditor.tsx
    AlignmentPanel.tsx                bloc start preview from lobby.blocPreview
    SlotOrder.tsx                     host reorder + kick
  CommsPanel.tsx                      channel switcher, message list, composer (replaces LobbyChat.tsx)
  CommandBar.tsx                      readiness summary + primary CTA + secondary action
  StartChecklist.tsx                  blockers list with "Fix" links (inside CommandBar popover and Briefing tab)

CountryBrowser.tsx                    DELETED (content moved to NationIntel)
LobbyChat.tsx                         DELETED (CommsPanel)
```

Hard-rule check:
- `model.ts` and `errors.ts` import only from `@/shared/*` and `@/config/*`.
- No file under `src/engine` or `server/` imports React.
- `server/relay.ts` changes only for `minNations` (section 11).

### 2.1 Changes outside the lobby (client only)

- **`src/lib/relayClient.ts`**
  - `createRoom(name: string, settings?: Partial<RoomSettings>)`: forward `settings` in `CREATE_ROOM`. The protocol already accepts it.
  - Remember the room for rejoin: on each `LOBBY_STATE` with phase `waiting`, `sessionStorage.setItem('rts.lastRoom', matchId)`.
  - Clear that entry on `leaveRoom()`, on `KICKED`, and on `START_MATCH`.
  - Export `RELAY_URL` (already exported) for display.
- **`src/app/globals.css`**: `body { font-family: var(--font-geist-sans), system-ui, sans-serif; }`.
- **`src/app/play/[matchId]/game/colors.ts`**: re-export from `src/app/components/slotColors.ts`. The values do not change.

---

## 3. View model (`model.ts`, pure)

```ts
import type { LobbyState, LobbyPlayer, CountryId, PlayerId, ChatChannel, ChatMessage, PartnerId } from '@/shared/types';

export type SeatState = 'filled' | 'open' | 'ai' | 'closed';
export interface SeatVM {
  kind: SeatState;
  player?: LobbyPlayer;          // filled
  isMe: boolean;
  slot: number;                  // nation's slot (-1 for AI until start: AI takes lowest free slots at start)
  roles: { bit: number; title: string; claimed: boolean }[]; // effective roles; claimed = in claimedRoles
  status: 'ready' | 'standby' | 'offline';
  pingMs: number | null;
}
export interface NationVM {
  countryId: CountryId;
  name: string; tagline: string; color: string; iso3: string | null;
  blocId: string | null;
  slot: number | null;           // null = not joined
  seats: SeatVM[];               // filled in join order, then open (up to maxSeatsPerNation), or one AI seat
  seatCount: number; seatCap: number;
  locked: boolean;
  ai: { difficulty: 'easy' | 'normal' | 'hard' } | null;
  partner: PartnerId | null;     // null = default (Domestic) when partnerMode 'bonus'
  openRoles: number;             // roles held by nobody (only for unjoined nations: all 4)
  join: Availability;            // for ME
  isMine: boolean;
  startsSolo: boolean;           // in blocPreview.solo
}
export type Availability = { ok: true } | { ok: false; reason: BlockReason };
export type BlockReason =
  | 'MINE' | 'READY' | 'FULL' | 'LOCKED' | 'AI_CONTROLLED' | 'NO_SPAWN' | 'NOT_PLAYABLE' | 'ROOM_STARTING';
export interface BlocGroupVM {
  id: string | 'nonaligned' | 'unaffiliated';
  name: string; rationale: string | null;
  nations: NationVM[];
}
export interface Blocker { id: string; text: string; fix?: { label: string; target: FocusTarget } }
export type FocusTarget = 'board' | 'ready' | 'host-ai' | 'host-map' | `nation:${string}`;
```

Functions (all pure and deterministic, no `Date`):

| Function | Returns / rule |
|---|---|
| `me(lobby, playerId)` | `LobbyPlayer \| null` |
| `nationBoard(lobby, playerId)` | `BlocGroupVM[]`, in this order: `BLOCS` in array order (members = `superpowers` then `partners`, filtered to `isPlayableCountryId`); then "Non-aligned" (`NONALIGNED_PARTNERS`, rationale `NONALIGNED_RATIONALE`); then "Unaffiliated" (playable countries in no bloc and not non-aligned, rationale null, omitted when empty). Empty groups are omitted. |
| `myNation(...)` | `NationVM \| null`. Rendered pinned first, and also left in its group in collapsed form with a "Your nation" badge. |
| `joinAvailability(lobby, me, countryId)` | `MINE` if `me.countryId === id`; `READY` if `me.ready`; `AI_CONTROLLED` if in `settings.aiNations`; `LOCKED` if `nationLocked[id]`; `FULL` if seats ≥ `maxSeatsPerNation`; `NO_SPAWN` if the nation is unjoined and `joinedNations + aiNations.length ≥ getMapCatalogEntry(mapId).maxPlayers`; `NOT_PLAYABLE` if not playable; else ok. |
| `claimOptions(lobby, me)` | For each bit in `ROLE_ORDER`: `{bit, title, mine: claimed by me, takenBy: name\|null, disabled, reason}`. Toggling builds `next = me.claimedRoles ^ bit`. It is disabled with `ROLE_TAKEN` if another seat's `claimedRoles & bit`, and with `ROLE_LIMIT` if `popcount(next) > maxClaimable(seats)` or if `(4 - popcount(otherClaims) - popcount(next)) < unclaimedOtherSeats`. Also disabled while ready (reason "Stand down to change roles"). |
| `lightRoleWarning(me)` | true when `me.roles === ROLE_MINING` and the nation has more than 1 seat. |
| `canLock(me)` | `me.order === 0 && !me.ready`. |
| `canPickPartner(lobby, me)` | `partnerMode === 'bonus' && (me.roles & ROLE_PRESIDENT) && !me.ready`. |
| `partnerOptions(countryId)` | `eligiblePartners(countryId).map(p => ({id: p, name: p === DOMESTIC_PARTNER ? DOMESTIC_GRANT.name : getCountry(p).name, grant: getPartnerGrant(p)}))` |
| `readiness(lobby)` | `{ ready, total, waitingOn: names[], nations, aiNations }`. Seats with no nation count as not ready. |
| `startBlockers(lobby, me)` | `Blocker[]` in this order: "Choose a nation" (me no nation); "Ready up" (me not ready); "{n} commander(s) have not chosen a nation"; "Waiting on {names}"; "Need at least {minNations} nations ({have} now)", with fix "Add an AI nation" (host) or "Join another nation"; "Map has {spawns} spawns for {nations} nations" (host fix: change map); "{name} is offline". Empty = the match starts when the last seat readies. |
| `blocBalance(lobby)` | Groups seats by starting bloc (`blocPreview.nations` + solo). `warn` is true when the max human seat count of two starting groups differs by more than 1. |
| `chatChannels(lobby, me)` | `[{id:'all', label:'All'}, {id:'nation', label: myNation.name}, ...otherJoinedNations.map(n => ({id:{to:n}, label:`Direct: ${name}`}))]`. Nation and direct channels are only offered when I am in a nation. |
| `channelKey(c)` | `'all' \| 'nation' \| 'to:<id>'` (stable key for unread counters) |
| `lineChannelLabel(msg, lobby, me)` | "ALL", "NATION", or "DM → {nation}" / "DM ← {nation}". For a direct line, the sender's nation is resolved from `fromId`. |
| `settingsSummary(settings)` | chips: map name, `Diplomacy: Off\|Open\|Starting blocs\|Locked blocs`, `{n} seats / nation`, `{n} commanders max`, `Partners: Off\|On`, `AI: {n}` |
| `aiCandidates(lobby)` | playable countries not joined by humans and not already AI |
| `minNations(lobby)` | `lobby.minNations ?? 2` (section 11) |

`model.ts` gets a check script, `src/app/lobby/__checks__/model.ts`, run with tsx and wired into `npm run test:relay` (append `&& tsx src/app/lobby/__checks__/model.ts`). It covers joinAvailability, claimOptions (ROLE_TAKEN and ROLE_LIMIT edges for 1–4 seats), the startBlockers ordering, and nationBoard skipping bloc members that are not in COUNTRIES.

---

## 4. Screen state machine (`LobbyClient.tsx`)

`snap = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot)`. `hadLobby` is a ref that is set once a lobby was seen in this page session.

| # | State | Condition (first match wins) | Render |
|---|---|---|---|
| 1 | Loading | Suspense fallback / before hydration | `LobbySkeleton`: TopBar shell + 3 grey row placeholders, `aria-busy="true"`, no spinner |
| 2 | Terminal | `lastError.code ∈ {KICKED, VERSION_MISMATCH, PROTOCOL_MISMATCH, REJOIN_FAILED}` and no lobby | `RemovedScreen` |
| 3 | Deploying | `snap.match && snap.match.matchId === lastLobbyId` | `DeployingOverlay`, then `router.push('/play/' + matchId)` |
| 4 | Reconnecting | `status === 'connecting' && hadLobby` | last known RoomScreen, dimmed (`inert` on main, `aria-disabled`), amber strip under the TopBar, CTA disabled |
| 5 | Connecting | `status ∈ {idle, connecting}` and no playerId | `ConnectingScreen` |
| 6 | Relay down | `status === 'closed'` and no lobby | `RelayDownScreen` |
| 7 | Entry | open, no lobby | `EntryScreen` (the pending create/join keeps the form in place with busy buttons) |
| 8 | Room | lobby present | `RoomScreen`; its sub-state comes from `me`: no nation / in nation / ready / all-ready-but-blocked |

**Running-match banner (kept from today).** If `loadMatchSession` finds a running match, show a top info strip on the Entry screen: "Your battle is still running." [Return to battle].

**Auto-rejoin.** When status returns to `open` after state 4, and `sessionStorage['rts.lastRoom']` is set and no lobby is held, call `joinRoom(code, savedName)` once. Then:
- On success, toast: "Link restored. You rejoined {code} as a new seat. Choose your nation again."
- On `ROOM_NOT_FOUND`, toast: "The room closed while you were away." Then go to Entry.

---

## 5. Layout

Tokens are in section 9. The max content width is 1360 px, centred, matching the homepage.

### 5.1 Phone (<640 px), the design target

```
┌ TopBar (sticky, 52px) ───────────────────────────────┐
│ ◆ FRONTLINE COMMAND        ● UPLINK 42 ms  [K7Q2M ⧉] │
├ Tabs (sticky, 44px, role=tablist) ───────────────────┤
│  NATIONS   BRIEFING •   COMMS ③                       │
├──────────────────────────────────────────────────────┤
│ (tab panel, scrolls)                                  │
├ CommandBar (sticky bottom, pb-[env(safe-area-inset-bottom)]) ┤
│ 3/5 READY · 4 NATIONS ▾          [   READY UP   ]     │
└──────────────────────────────────────────────────────┘
```

- **Default tab:** NATIONS. It stays on NATIONS after joining, with my nation pinned and expanded.
- **BRIEFING tab:** MapTable (aspect 1:1, max 360 px), RoomOrders, AlignmentPanel, SlotOrder (host), StartChecklist.
- **COMMS tab:** CommsPanel at full height.
- **BRIEFING dot:** shown when `settings` or `blocPreview` change (compared by `JSON.stringify`) while the tab is not active. It is cleared on view. Its label is "Briefing, updated".
- **COMMS badge:** unread count. It is amber when any unread line is in a nation or direct channel, slate otherwise. Its label is "Comms, 3 unread".
- **CommandBar width:** at under 400 px the summary goes above the full-width CTA (2 rows, CTA 52 px tall).
- **Leave room:** lives in a TopBar overflow menu (⋯) on phones.

### 5.2 Tablet (640–1023 px)

- Two columns: NationBoard (`minmax(0,1fr)`) and a 340 px right column. The right column has the Briefing panel on top and Comms below, with Comms min-height 280 px.
- No tabs. The CommandBar is sticky at the bottom.

### 5.3 Desktop (≥1024 px)

```
┌ TopBar ─────────────────────────────────────────────────────────────────────────┐
├──────────────────────────────┬───────────────────────────┬──────────────────────┤
│ NATION BOARD  (1fr)          │ BRIEFING (360px)          │ COMMS (320px)        │
│  ▣ YOUR NATION (expanded)    │  MAP TABLE                │  [All][Nation][DM▾]  │
│  ATLANTIC–PACIFIC PARTNERSHIP│  ROOM ORDERS  [Edit]      │  messages            │
│   rows…                      │  STARTING ALIGNMENT       │                      │
│  EURASIAN PARTNERSHIP …      │  SLOT ORDER (host)        │  composer            │
│  NON-ALIGNED …               │                           │                      │
├──────────────────────────────┴───────────────────────────┴──────────────────────┤
│ CommandBar: ✓ 4/5 READY · 4 NATIONS (1 AI) · WAITING ON Jade        [READY UP]  │
└─────────────────────────────────────────────────────────────────────────────────┘
```

- Each column scrolls independently: `h-[calc(100dvh-52px-72px)] overflow-y-auto`, with `overscroll-contain`.
- Acceptance check: at 1440×900 nothing important is below the fold.

### 5.4 Entry screen (all widths)

- One centred `Panel`, max-w 480, titled stencil "BRIEFING ACCESS". It contains:
  1. CallSignField.
  2. "Join with code" block.
  3. A divider reading "or".
  4. "Create a briefing" block.
- If `?code=XXXXX` is present (read with `useSearchParams` inside the existing Suspense), the join block comes first, the code is prefilled, and the Join button gets autofocus.
- Below the panel:
  - a link "Skirmish vs AI (offline)" → `/skirmish`;
  - a `NationPrimer` disclosure, "Know the nations", collapsed;
  - on desktop only, a mono line "Relay {host}" (host only, no path).

---

## 6. Components: behaviour, props, copy

Props are listed as TypeScript. Every send goes through `useLobbyActions` (section 7).

### 6.1 Shell

- **`TopBar({ room?: { code: string; isHost: boolean } })`**
  - The wordmark is a link to `/`.
  - In a room it shows RoomCodeChip, then a "Leave room" ghost button, which opens a ConfirmDialog: "Leave this briefing? Your seat and role claims are released." [Leave] [Stay].
- **`UplinkStatus({ status, pingMs })`**

  | Status | Glyph | Word | Ping |
  |---|---|---|---|
  | open | ● green | "UPLINK" | `{ms} ms` mono |
  | connecting | ◌ pulsing amber (static under reduced motion) | "LINKING…" | none |
  | closed | ⊘ red | "OFFLINE" | none |

  The element is `role="status"`.
- **`RoomCodeChip({ code })`**
  - Shows "ROOM" stencil plus the code in mono, 20 px, tracking 0.3em.
  - [Copy code]: on click, `aria-live` announces "Room code copied".
  - [Share invite]: calls `navigator.share({ title: 'Frontline Command briefing', url })` when available, otherwise copies `${origin}/lobby?code=${code}`, then announces "Invite link copied".
  - Both buttons are icon + visually hidden text, 44 px.

### 6.2 Entry

- **`CallSignField({ value, onChange })`**
  - Label "Call sign". Placeholder "e.g. Falcon". `maxLength 24`, `autoComplete="nickname"`.
  - Saved to `localStorage['rts.name']` (existing key `NAME_KEY`).
  - Help text: "Shown to others in the room. Do not use your real name."
  - Error when empty on submit: "Enter a call sign first."
- **`JoinByCodeForm({ initialCode, disabled })`**
  - Input `inputMode="text" autoCapitalize="characters" autoCorrect="off" spellCheck={false} maxLength={5} pattern="[A-Z0-9]{5}"`. Input is uppercased and spaces are stripped on change and on paste.
  - Button "Join briefing". It is enabled when the code is 5 characters and the name is non-empty. Busy text: "Joining {code}…".
  - After 8 s with no answer, InlineError: "No answer from the server. Try again."
- **`CreateRoomCard({ disabled })`**
  - Heading "Create a briefing".
  - Preset `Segmented` (radiogroup, label "Room type"):

    | Preset | `settings` sent | Sub-copy |
    |---|---|---|
    | Free-for-all (default) | `{}` | "Every nation for itself." |
    | Starting blocs | `{ diplomacy: 'blocs', partnerMode: 'bonus' }` | "Nations start in their bloc; alliances can change." |
    | Co-op vs AI | `{ aiNations: [{ countryId: firstAiCandidate, difficulty: 'normal' }] }` | "Human nations against one AI nation." |

    `firstAiCandidate` is the first `COUNTRY_IDS` entry that is playable.
  - Primary button "Create briefing" (playtest 12: "Open briefing" read like the "Open briefings" list). Busy text: "Creating…".
  - Note: "The host can change every setting in the room."
- **`NationPrimer()`**
  - A `<details>` titled "Know the nations".
  - Inside: the nation groups (same grouping as the board) with name, tagline and a "View intel" disclosure that renders `NationIntel`.
  - Lazy: content renders only when opened.

### 6.3 NationBoard and cards

- **`NationBoard({ groups, mine, onFocusTarget })`**
  - `<section aria-labelledby="board-title">`, stencil "NATION BOARD".
  - First child when joined: `NationCard` for my nation with `variant="pinned"` and default expanded.
  - Empty state (no playable countries, defensive only): "No nations are available on this build."
- **`BlocFolder({ group, diplomacy })`**
  - Header row: bloc name (16 px, 600), then a stencil tag "STARTING ALIGNMENT" when `diplomacy ∈ {blocs, locked}`, else "BLOC (NOT USED: DIPLOMACY OFF)" in dim. The rationale is one line, clamped at 2 lines on phone, with full text in `title` and a "More" disclosure. The rationale row has the same min-height in every folder.
  - The first folder header carries the neutral disclaimer (verbatim, section 1.8) in muted 12 px. Group "Non-aligned" uses `NONALIGNED_RATIONALE`.
  - Bloc headers use `--line-strong` rules and a slate stencil only.
- **`NationCard({ nation, me, lobby, expanded, onToggle, variant })`**

  Collapsed row (64 px, the whole header is a `<button aria-expanded aria-controls>`):
  ```
  [Emblem] NATION NAME              ●●○○  SEATS 2/4   [status tag]   [Join]
           tagline (1 line, muted)   slot glyph if joined
  ```
  - Seat pips: filled ● = a human seat, ○ = open, ✕ = closed (locked), ◆ = AI. Accessible text: "2 of 4 seats taken".
  - Status tag, in priority order:
    - YOUR NATION (teal)
    - AI · {Difficulty} (chip glyph)
    - CLOSED (padlock)
    - FULL
    - STARTS SOLO (when in `blocPreview.solo`, info tone, with tooltip "Bloc is at the alliance cap; this nation starts unaligned.")
    - OPEN · {n} roles (when unjoined)
    - {n} OPEN SEATS
  - Join button (separate from the disclosure button, so it is not nested):
    - When `join.ok`: label "Join".
    - When it is my nation: hidden.
    - Otherwise disabled, with its reason in `aria-describedby` and visible under 640 px as a muted line:

      | Reason | Copy |
      |---|---|
      | READY | "Stand down to switch nation" |
      | FULL | "All {cap} seats taken" |
      | LOCKED | "Closed by its first seat" |
      | AI_CONTROLLED | "Controlled by AI" |
      | NO_SPAWN | "Map has no spawn left" |
      | NOT_PLAYABLE | "Not available yet" |

    - If I am already in another nation, the label is "Switch here" and a ConfirmDialog says: "Switch to {nation}? You leave {current} and your role claims reset."

  Expanded body, as a "dossier" panel:
  1. **Stamp row:** mono 11 px `DOSSIER · {iso3}` · `SLOT {n}` + SlotGlyph (if joined) · `{blocName or "Non-aligned"}`.
  2. **Seats** (stencil "SEATS"): `SeatPlacard` × `seatCap`, listed in join order, then open seats.
  3. **Roles** (stencil "ROLES"): 4 `RoleChip`s showing who holds each role at start. Unjoined nation: "All four roles open."
  4. **If mine:**
     - `RoleClaimer`.
     - `NationLockSwitch` (only if `canLock`; otherwise a line "Only the first seat ({name}) can close this nation.").
     - `PartnerPicker` (only if partnerMode is 'bonus'). Non-Presidents see it read-only: "Partner: {name} (chosen by the President)" or "Partner: Domestic Supply Chains (default)".
     - "Leave nation" ghost button (disabled while ready).
  5. **If not mine and joined:** read-only partner line when partnerMode is 'bonus'.
  6. **`NationIntel`**, collapsed `<details>` "Intel: passives, units, superweapon".

- **`SeatPlacard({ seat, canKick, onKick })`**
  - `<li>`, 56 px, radius 8, `--panel-raised`.
  - Contents: SlotGlyph (nation slot) · name (14 px, 600; "(you)" suffix in teal for me, with a 2 px teal left border) · HOST badge if host · role chips (small, read-only) · status badge · ping in mono.

    | Status | Glyph | Word | Colour |
    |---|---|---|---|
    | ready | ✓ | READY | green |
    | standby | ◷ | STANDBY | amber |
    | offline | ⊘ | OFFLINE | slate |

  - Ping is shown only when not null: `{ms}ms`, coloured green < 80, amber < 160, red otherwise, always with the number.
  - Open seat: dashed border, text "Open seat", muted.
  - Closed seat: padlock and "Closed".
  - AI seat: chip glyph, "AI commander", and a difficulty badge.
  - Host and not me: a ⋯ menu with "Remove from room" (danger), which opens a ConfirmDialog: "Remove {name}? They cannot rejoin this room." [Remove] [Cancel] → `KICK`.
  - Accessible name: "{name}, {roles joined by comma}, {status}{, host}{, you}".
- **`RoleChip({ title, holder, claimed })`**
  - Format: `{title}: {holder}`.
  - Claimed: solid border + "CLAIMED".
  - Auto: dashed border + "AUTO", with tooltip "Assigned automatically by join order; claim a role to change it."
- **`RoleClaimer({ options, lightWarning, disabledReason })`**
  - A `<fieldset>` with legend "Claim your roles", and help "Unclaimed roles are shared out automatically by join order."
  - 4 toggle buttons with `aria-pressed`, one per role, each showing title + holder.
  - Disabled toggles show the reason inline (12 px):
    - ROLE_TAKEN: "Claimed by {name}"
    - ROLE_LIMIT: "Limit: {max} role(s) while {n} seats share this nation"
  - "Clear my claims" ghost link (`roles: 0`), shown only when `claimedRoles ≠ 0` and I am not ready.
  - Light-role warning (warning tone, ⚠): "Mining Command alone is a light role. Consider also claiming Chief of Defence or Premier."
  - Role descriptions (tooltip and SR description, from `room/roleCopy.ts`, not per country; checked against the duty tables):

    | Role | Description |
    |---|---|
    | President | "Fires support powers and the superweapon. Also decides alliances, hands out roles and places the superweapon site." |
    | Premier | "Builds, repairs and sells the base. Does not train the army." |
    | Mining Command | "Runs the harvesters and the income. Also places refineries and naval yards, and trains engineers." |
    | Chief of Defence | "Trains and commands the army. Tanks, infantry, aircraft and ships." |

- **`NationLockSwitch({ locked, onChange })`**
  - `role="switch"`, label "Close nation to new seats".
  - Description: "Only seats already here stay. Reopens when everyone leaves."
- **`PartnerPicker({ options, value, onChange })`**
  - Radiogroup (`Segmented` in card form): each card shows the grant name, the description from `PartnerGrant.description`, and "{country name}" (or "Default" for Domestic).
  - The selected card has a teal border and ✓.
  - Help: "Partners are shared: other nations may pick the same one. Changing it unreadies your nation."
- **`NationIntel({ countryId })`**
  - Moved from `CountryBrowser.tsx`: passives, exclusive units (with `replaces`), superweapon, support powers.
  - Facts row from `getCountryFacts`: capital, population, GDP, land area, terrain, "Grounded in".
  - Footer `FACTS_SOURCES` in 11 px.

### 6.4 Briefing column

- **`MapTable({ mapId, markers, nationsCount })`**
  - Panel with `--table` background, a 32 px teal grid under the canvas, and 1 px teal frame glow.
  - Stencil: `THEATRE: {map.name}` for country maps, `FIELD: Random Skirmish` for random.
  - Below the table: blurb, "{spawns} spawns · {size}×{size}".
  - **Markers:**
    - human nations: filled SlotGlyph in the slot colour, label = nation name;
    - AI nations: outlined glyph + "AI" at their *projected* slot (the lowest free slots in `aiNations` order, computed in `model.ts`, labelled "projected");
    - free spawns: hollow grey ring.
  - Legend under the map: a `<ul>` of markers, which is also the screen-reader alternative. The canvas has `role="img"` and `aria-label="Map {name}: {n} of {spawns} spawns taken"`.
  - Radar sweep: optional 4 s CSS conic overlay, removed under `prefers-reduced-motion`.
- **`MapPreview({ mapId, markers })`**
  - Extends the existing component. The `occupiedSlots` prop is replaced by `markers: { slot: number; color: string; glyph: GlyphId; kind: 'human' | 'ai' | 'free' }[]`.
  - The renderer draws glyph shapes, not only coloured squares.
- **`RoomOrders({ settings, isHost, onEdit })`**
  - Stencil "ROOM ORDERS". `settingsSummary` chips wrap on multiple lines.
  - Host: secondary button "Room settings".
  - Non-host: note "Set by the host ({hostName})."
- **`HostSettingsSheet({ open, onClose, lobby })`**
  - Uses `Sheet`. Each control sends immediately (with debounce, section 7). An "Applied" check flashes per row once the next LOBBY_STATE reflects the value. The sheet has no Save button.
  - Footer: "A change to the match asks everyone it affects to ready up again."

  | Row | Control | Values / copy | Disabled when |
  |---|---|---|---|
  | Map | radio list of `MAP_CATALOG` (name, blurb, "{n} spawns") | — | an option with `maxPlayers` < current nations (human + AI) is disabled: "Too small for {n} nations" |
  | Diplomacy | Segmented | Off: "Free-for-all. No alliances." · Open: "Everyone starts solo; alliances can form." · Starting blocs: "Nations start with their bloc; alliances can change." · Locked blocs: "Nations start with their bloc; alliances never change." | — |
  | Seats per nation | Stepper 1..`MAX_SEATS_PER_NATION` | "Up to {n} commanders share a nation and split its roles." | below the current largest nation's seat count (relay rule): "{nation} already has {n} seats" |
  | Max commanders | Stepper 1..min(8, spawns × seatsPerNation) | "{n} human seats in this room." | below `players.length` |
  | Partners | Switch | "Presidents pick a partner grant; unpicked nations get Domestic Supply Chains." | — |
  | AI nations | `AiNationsEditor` | — | — |

- **`AiNationsEditor({ ai, candidates, spawnsLeft })`**
  - List rows: Emblem · name · difficulty Segmented (Easy / Normal / Hard) · [Remove] (icon + "Remove {name}").
  - Add row: a `<select>` of `aiCandidates` (label "Add AI nation") plus difficulty plus [Add].
  - [Add] is disabled at no spawns left: "Map has no spawn left for another nation."
  - Empty state: "No AI nations. Add one to fill the map or to play co-op."
- **`AlignmentPanel({ preview, diplomacy, balance })`**
  - Shown only when diplomacy is `blocs` or `locked`. Otherwise a single muted line: "Starting alignment is off (diplomacy: {mode})."
  - Stencil "STARTING ALIGNMENT".
  - Line: "Alliance cap {cap}: at most {cap} nations per starting group."
  - For each starting group: bloc name + nations in slot order (SlotGlyph + name). Nations in `preview.solo` are listed under "Starts solo (over the cap)" with the note "Cap {cap}: the highest-slot bloc member starts unaligned."
  - Nations with no bloc are listed under "Unaligned at start".
  - Balance warning when `balance.warn` (warning tone): "Starting groups are uneven ({a} vs {b} commanders). The host can reorder slots or adjust AI nations."
  - Host hint: "Slot order decides who starts solo. Reorder below."
  - Disclaimer, verbatim (section 1.8).
- **`SlotOrder({ nations, onReorder, onKick })`**
  - Host only. Stencil "SLOT ORDER".
  - `<ol>` of joined nations: SlotGlyph(slot) · name · seat count · [Move up] [Move down] (icon buttons with visible-on-focus labels "Move {name} up").
  - Each move sends `REORDER_SLOTS` with the full permutation, then announces: "{name} moved to slot {n}. Affected commanders were asked to ready up again."
  - Kick lives on SeatPlacard, not here.
  - Empty: "Slots appear when nations are joined."

### 6.5 Comms

- **`CommsPanel({ chat, channels, me, lobby })`**
  - **Channel switcher:** `role="tablist"` with All · {My nation} · "Direct ▾". The Direct entry is a menu button listing the other joined nations; the chosen DM channel becomes a tab, and a × closes it.
  - **Unread counts per channel**, kept in UI state. The counter of the visible channel resets.
  - **Message list:** `role="log" aria-live="polite" aria-relevant="additions"`. Auto-scroll only when the user is within 48 px of the bottom; otherwise a "New messages ↓" pill.
  - **Line format:** `[CHANNEL TAG] SlotGlyph Name: text` and `hh:mm` from `serverTime`, using the local formatter in the client.
    - Channel tags: ALL (slate), NATION (teal), DM → X (amber).
    - System lines (`fromId null`) are italic and muted, without a glyph.
    - Only lines whose channel is the active filter are shown; the "All" tab shows every line, tagged.
  - **Composer:** `<form>`, input label "Message {channel label}", `maxLength={CHAT_MAX_LENGTH}`, counter shown at > 160 characters, Enter sends, button "Send".
    - Disabled when not in a room.
    - The Nation and Direct tabs are disabled with tooltip "Join a nation to use this channel" when I have no nation.
  - **Rate limit:** on `RATE_LIMITED` after a chat send, InlineError under the composer: "Slow down: wait a few seconds before sending again." The Send button is disabled for 5 s and the draft is kept.
  - **Empty state:** "No messages yet. Say hello to the room." A note: "Nation and direct messages are not kept when you rejoin."

### 6.6 CommandBar and StartChecklist

**`CommandBar({ phaseState, readiness, blockers, onPrimary, onSecondary, pending, error })`**

| Sub-state | Summary (left) | Primary | Secondary |
|---|---|---|---|
| No nation | "Choose a nation to take a seat" | "Choose a nation" (focuses the first available Join on the board; on phone switches to NATIONS) | — |
| In nation, not ready | "✓ {r}/{t} READY · {n} NATIONS{ (k AI)}" | "Ready up" (amber, lg) | "Leave nation" |
| Ready, others pending | "Standing by. Waiting on {≤2 names}{ +n}" | outlined "Stand down" | — |
| All ready but blocked | amber: "All ready, but {first blocker text}" + a "Fix" link | "Stand down" | — |
| Deploying | "Deploying…" | disabled | — |

- The summary is a button that toggles a StartChecklist popover (phone) or tooltip panel (desktop), with `aria-expanded`.
- The error slot above the bar holds InlineError for errors whose last action was Ready, Join or Leave.
- `aria-live="polite"` on the summary, throttled: announce only when the ready count or sub-state changes.

**`StartChecklist({ blockers, onFix })`**
- An `<ul>` with ✓ (done) / ○ (pending) items. Each pending item can have a "Fix" button that focuses its target.
- All done: "Everyone is ready. The match starts automatically."

### 6.7 Overlays and screens

- **ConnectingScreen**
  - Centred stencil "ESTABLISHING UPLINK", text "Connecting to the command network…", mono relay host.
  - After 6 s: "Still trying. Check your connection, or play Skirmish vs AI meanwhile." [Skirmish vs AI].
- **RelayDownScreen**
  - Title "Command network unreachable".
  - Body: "The match server is not responding. Your call sign is saved."
  - [Retry] → `getRelay().connect()` (busy "Retrying…"); [Skirmish vs AI].
- **Reconnecting strip**
  - Amber, `role="status"`: "Uplink lost. Reconnecting… Your room is held for you only while the page stays open."
  - After 15 s: adds [Retry now].
- **DeployingOverlay**
  - Full-screen. Focus moves to the heading "DEPLOYING".
  - Content: map name; nations list (Emblem + name + SlotGlyph + commanders); "Loading battlefield…".
  - Under reduced motion there is no animation; otherwise a 400 ms fade.
- **RemovedScreen**

  | Code | Title | Body | Actions |
  |---|---|---|---|
  | KICKED | "Removed from the briefing" | "The host removed you from this room. You cannot rejoin it." | [Back to lobby], which clears the error |
  | VERSION_MISMATCH / PROTOCOL_MISMATCH | "Update required" | "Your game version differs from the server's. Reload to update." | [Reload] → `location.reload()`, [Home] |
  | REJOIN_FAILED | "Seat no longer held" | "The match moved on without you." | [Back to lobby] |

---

## 7. Actions (`useLobbyActions.ts`)

```ts
type ActionKind = 'create' | 'join' | 'leaveRoom' | 'selectCountry' | 'claimRoles' | 'lock' | 'partner'
  | 'ready' | 'settings' | 'reorder' | 'kick' | 'chat';
interface LastAction { kind: ActionKind; target?: string; at: number }
export function useLobbyActions(): {
  pending: ActionKind | null; last: LastAction | null;
  create(name: string, settings?: Partial<RoomSettings>): void;
  join(code: string, name: string): void;
  leaveRoom(): void;
  selectCountry(id: CountryId | null): void;
  claimRoles(mask: number): void;
  lockNation(locked: boolean): void;
  selectPartner(p: PartnerId | null): void;
  setReady(ready: boolean): void;
  updateSettings(s: Partial<RoomSettings>, opts?: { debounceMs?: number }): void;
  reorder(order: CountryId[]): void;
  kick(seat: PlayerId): void;
  sendChat(text: string, channel: ChatChannel): void;
}
```

- `pending` clears on the next `LOBBY_STATE` or `ERROR`, or after 8 s, whichever comes first. On timeout, show an InlineError at the action's place: "No answer from the server. Try again."
- `last` is a module-level ref (UI-only, not game state), used by `placeError`.
- Host steppers and the AI difficulty control are debounced by 400 ms and coalesced into one `UPDATE_SETTINGS`. Lobby mutations are limited to 10 per 5 s per client.
- Before sending, call `relay.clearError()`.
- Do not send when the model says the action is disabled. The guard is defensive; it duplicates the disabled UI.

---

## 8. Errors (`errors.ts`)

```ts
export type Placement = 'inline' | 'toast' | 'screen';
export interface ErrorCopy { title: string; body: string; action?: { label: string; kind: 'retry' | 'reload' | 'home' | 'focus-board' | 'dismiss' }; placement: Placement; tone: 'error' | 'warning' | 'info' }
export const ERROR_COPY: Record<ErrorCode, ErrorCopy>;
export function placeError(err: ErrorMsg, last: LastAction | null): { copy: ErrorCopy; anchor: string | null };
```

`anchor` is a DOM id (`join-${countryId}`, `claim-roles`, `partner`, `lock`, `ready`, `host-${field}`, `composer`, `entry-join`, `entry-create`) or null. Inline errors render via `InlineError` at the anchor. When the anchor is not mounted (for example a different phone tab), they fall back to a toast. `role="alert"` is used only for screen and toast errors, and for inline errors after a user action.

| Code | Placement | Copy (title, then body) |
|---|---|---|
| NATION_FULL | inline (join) | "Nation full". "All {cap} seats were taken a moment ago. Pick another nation." |
| NATION_LOCKED | inline (join) | "Nation closed". "Its first seat closed it to new commanders." |
| ROLE_TAKEN | inline (claim) | "Role already claimed". "Another commander claimed it first. Your other claims are unchanged." |
| ROLE_LIMIT | inline (claim) | "Too many roles". "Leave at least one role for each other commander in your nation." |
| NO_SPAWN | inline (join / host-ai) | "No spawn left". "This map has no free spawn. The host can pick a larger map." |
| MAP_TOO_SMALL | inline (host-map) | "Map too small". "More nations than that map has spawns." |
| NOT_ENOUGH_NATIONS | inline (ready) + CommandBar | "More nations needed". "At least {minNations} nations must be in the match. Join another nation or ask the host to add an AI nation." |
| RATE_LIMITED | inline (composer or last control) | "Slow down". "Too many actions in a few seconds. Wait a moment and try again." |
| PARTNER_INELIGIBLE | inline (partner) | "Partner unavailable". "That partner is not available to your nation." |
| FORBIDDEN_ROLE | inline (partner) | "President only". "Only your nation's President picks the partner." |
| NOT_HOST | toast | "Host only". "Only the host can change room orders." |
| NOT_READY | inline (last) | "Join a nation first". "You need a nation for that." |
| WRONG_PHASE | toast | "Briefing closed". "The match is already starting." |
| ROOM_NOT_FOUND | inline (entry-join) | "Room not found". "Check the 5-character code. The room may have closed." |
| ROOM_FULL | inline (entry-join) | "Room full". "This briefing has no free seat." |
| KICKED | screen | see 6.7 |
| VERSION_MISMATCH / PROTOCOL_MISMATCH | screen | see 6.7 |
| REJOIN_FAILED | screen | see 6.7 |
| UNKNOWN_COUNTRY / NOT_PLAYABLE | inline (join) | "Nation unavailable". "This nation cannot be joined in this version." |
| BAD_MESSAGE / NOT_IN_ROOM | toast | "Something went wrong". "Your last action was not accepted. Try again." |

Errors carrying a number use the lobby values (`settings.maxSeatsPerNation`, `minNations(lobby)`), never the server message text.

---

## 9. Visual tokens

Tokens are defined in `src/app/lobby/briefing.css`, imported by `page.tsx`. They are scoped to `.briefing` so other pages are unaffected. Tailwind v4 arbitrary values (`bg-[var(--panel)]`) reference them.

**Colour**
Current values are in `src/app/globals.css` (`:root`); the table below is the original 2026 briefing-room set.

```
--bg            #04070B   (+ radial-gradient(ellipse 80% 60% at 70% 20%, #0E2233 0%, #04070B 70%))
--panel         rgba(13,19,26,0.85)   (#0D131A, homepage card)
--panel-raised  #111A23
--table         #0A1A1F   (map table felt) + grid rgba(45,212,191,0.06) 32px (map table only)
--line          #1F2A36   --line-strong #2A3846
--text          #E2E8F0   --text-strong #F8FAFC   --text-muted #94A3B8   --text-dim #64748B (disabled only)
--cta           #F2B544   (homepage amber; primary buttons)  --cta-hover #FFD27A  --on-cta #1A1204
--accent        #2DD4BF   (focus ring, "you" marker, selected states, links)  --on-accent #04131A
--ok            #4ADE80   --warn #FBBF24 on #2A2210   --err #F87171 on #2A1215 border #7F1D1D   --info #7DD3FC on #0C2230
--ai            #9AA7B6   --closed #A5B4FC
```
- Slot colours: `SLOT_COLORS` (unchanged). Glyphs, by slot: 0 circle, 1 square, 2 triangle, 3 diamond, 4 hexagon, 5 star, 6 cross, 7 ring.
- Nation colour is used only on the emblem, the name and the 2 px dossier top band at 60% opacity.

**Type** (Geist / Geist Mono, already loaded in the layout)
- Stencil: mono 11 px, uppercase, `tracking-[0.18em]`, `--text-muted`.
- Screen title: 600 24 px (phone 20 px).
- Nation name: 600 18 px.
- Body: 14 / 1.5. Small: 12. Minimum: 11.
- Numbers, codes and ping: mono `tabular-nums`. Room code: mono 20–28 px, `tracking-[0.3em]`.

**Shape, spacing and motion**
- 4 px grid. Panel padding 16 (phone 12). Card gap 12. Section gap 24.
- Radius: panel 12, placard 8, chip 6.
- Panel frame: 1 px `--line` plus 8 px corner ticks in `--line-strong` (pseudo-elements, `pointer-events:none`).
- Focus: `outline: 2px solid var(--accent); outline-offset: 2px` on `:focus-visible` everywhere.
- Motion: 120 / 200 / 400 ms with `cubic-bezier(.2,.8,.2,1)`. `@media (prefers-reduced-motion: reduce)` disables every transition and animation inside `.briefing`.
- Contrast:
  - `--text-muted` on `--panel` ≥ 4.5:1;
  - `--on-cta` on `--cta` ≥ 9:1;
  - `--on-accent` on `--accent` ≥ 7:1;
  - status words are never thinner than 600 at 11 px.

---

## 10. Accessibility checklist (acceptance)

- Landmarks:
  - `<header>` (TopBar);
  - `<main>` with sections labelled "Nation board", "Briefing", "Comms";
  - CommandBar as `<footer role="region" aria-label="Your status">`.
- Phone tabs: `role="tablist"`, arrow-key navigation, `aria-selected`, panels `role="tabpanel"`. The tab buttons carry the badges in their accessible names.
- Every disclosure uses `<button aria-expanded aria-controls>`. The Join button is a sibling, never nested inside the disclosure.
- Toggles:
  - role claims use `aria-pressed`;
  - lock and partners-on use `role="switch"`;
  - partner, diplomacy and difficulty use radiogroups with roving tabindex;
  - steppers use `role="spinbutton"` with `aria-valuemin/max/now` and the Up/Down keys.
- Disabled controls with a reason use `aria-disabled="true"` (so they stay focusable) plus `aria-describedby` pointing at the reason. Native `disabled` is used only while pending.
- Live regions:
  - polite: readiness changes, settings applied, copy confirmations, slot moves, nation joins ("{name} joined {nation}");
  - assertive: errors after user actions, kicked, link lost.
- Focus management:
  - The sheet and dialogs trap focus and return it to the opener.
  - DeployingOverlay focuses its heading.
  - After a join, focus moves to my pinned nation's heading.
  - The "Fix" links focus their target.
- Canvas map: `role="img"` with a summary label. The legend list carries the same data.
- Keyboard-only run-through:
  1. create room;
  2. join nation;
  3. claim role;
  4. pick partner;
  5. ready;
  6. chat on each channel;
  7. host: edit every setting, reorder, kick.

  All of it must work with Tab / Shift+Tab / Enter / Space / arrows / Esc.
- Hit targets ≥ 44×44 px. No horizontal scroll at 360 px.

---

## 11. The one relay change: `minNations` in LobbyState

**Bug.** `NOT_ENOUGH_NATIONS` is sent only to the seat whose ready completed the room (`server/relay.ts` around line 868). Everyone else sees "all ready" and nothing happens. The lobby cannot explain "why the match has not started", which is a core requirement, so it counts as a real bug blocking the lobby.

**Fix (additive):**
- `src/shared/types.ts`: add `minNations: number` to `LobbyState`, with the comment "Least nations (human + AI) the relay starts a match with (relay option minPlayers).". Bump `PROTOCOL_VERSION` from 23 to 24.
- `server/relay.ts`: set `minNations: MIN_NATIONS` when building each `LobbyState`. Start behaviour is unchanged.
- `server/__checks__/relay.ts`: add the test "M3.5: LobbyState carries minNations" (relay created with `minPlayers: 3` → `lobby.minNations === 3` for every client, including after UPDATE_SETTINGS).
- Client: `minNations(lobby)` falls back to 2 if the field is absent (defensive).

No other relay or engine behaviour changes.

---

## 12. Implementation order and checks

1. `slotColors.ts` move + re-export; the `globals.css` font change.
2. `minNations` (types, relay, test) → `npm run test:relay`.
3. `model.ts` + `errors.ts` + `__checks__/model.ts`.
4. `ui/` primitives, `NationEmblem`, `SlotGlyph`, `briefing.css`.
5. Shell + the screens state machine + Entry (incl. `createRoom(settings)`, `?code=`, rejoin memory in relayClient).
6. NationBoard / NationCard / SeatPlacard / RoleClaimer / Lock / Partner / Intel; delete `CountryBrowser.tsx`.
7. Briefing: MapTable (markers) / RoomOrders / HostSettingsSheet / AiNationsEditor / AlignmentPanel / SlotOrder.
8. CommsPanel (delete `LobbyChat.tsx`), CommandBar, StartChecklist.
9. Responsive pass at 360, 390, 768, 1024, 1440. Reduced motion. Keyboard and screen-reader pass (section 10).
10. Run `npm run typecheck && npm run lint && npm run test:determinism && npm run test:relay && npm run build`.
11. Manual test with 3 browsers (backlog M3.5): 2 seats in one nation claiming roles, lock, partner, AI nation, blocs with a solo-over-cap nation, reorder, kick, every chat channel, a dropped link and auto-rejoin.

**Screenshots** go to `/private/tmp/claude-501/s/251836591569/scratchpad/lobby`, using:
- `next dev` on a port in 3600–3699 with `NEXT_PUBLIC_RELAY_URL=ws://localhost:88xx`;
- the relay started with `PORT=88xx npx tsx server/index.ts`;
- headless Chrome with `--remote-debugging-port` in 9400–9499.

Each process is killed by PID afterwards.

**Out of scope:**
- a public room browser (the feed exposes no join codes);
- sprite art in dossiers;
- the RUS/CHN/IRN theatre maps.
