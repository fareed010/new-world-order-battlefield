# Frontline Command: Claude Design Prompt Pack

## How to use this pack

1. Create **one** Claude Design project called "Frontline Command UI".
2. Paste **Prompt 0 (Design system and art direction)** first. Review its tokens and components, and ask for changes until they are right. Every later screen inherits them.
3. Paste Prompts 1 to 12 **in order, in the same project**, one at a time. Each prompt also works on its own: it starts with a short CONTEXT line that restates the essentials of the system.
4. Paste **Prompt 13 (Handoff)** last. It produces the implementation spec for Next.js App Router, Tailwind v4 and Canvas 2D.
5. **[needs new code]** marks a UX item that needs client, server or engine logic that does not exist yet. Claude Design will still draw it, and you decide whether to build it. **[optional idea]** marks a feature the app does not have. It must be drawn as a clearly labelled concept, never as a working control.

Facts every prompt relies on:
- The game is **Frontline Command**, an original browser RTS with 8 nations and 1 to 8 players per match.
- The simulation runs at 20 ticks/s. The HUD refreshes every 250 ms, and all numbers are integers.
- The UI targets desktop from 1280 to 2560 px wide, dark theme, with a single-column fallback below 1024 px.

---

## Prompt 0: Design system and art direction

```
You are designing the complete visual system for "Frontline Command", a browser-based real-time strategy game. The web UI uses Next.js App Router and Tailwind v4. The battlefield and minimap are drawn on an HTML5 Canvas 2D in isometric projection. Produce a design-system board that every later screen in this project will reuse.

ORIGINALITY (hard rule)
- The identity must be ORIGINAL. Mood: a near-future military command console (tactical uplink, radar, field terminal).
- Do NOT imitate Command & Conquer, Red Alert or any other existing game (StarCraft, Company of Heroes, etc.). That means no look-alike logos, faction emblems, sidebar chrome, fonts, unit art, names, sounds or iconography.
- No real national flags or real military insignia. Represent the 8 nations with original abstract geometric emblems in the nation colour.

REAL-WORLD LOOK (hard rule, from the game's owner)
- Everything must look like the real world: the map, buildings, units, effects, tools and icons. Think of a modern military simulation seen from an isometric aerial camera. It must not look cartoon, flat vector or sci-fi.
- Terrain should read like aerial photography of real land: mottled meadow, dry patches, dirt and gravel roads, individual trees with cast shadows, real water with depth, glint and shoreline foam, sand beaches, rock outcrops. Ore is a real mineral deposit, with ochre crystalline rock on exposed earth.
- Buildings are believable real-world facilities in real materials: weathered concrete, corrugated and painted steel, tar roofs, glass, pipes, vents, railings, gantry cranes. The team colour is a painted band, roof marking or flag, never the whole building.
- Units are modelled on real hardware types (infantry in plate carriers, tracked tanks with reactive armour, self-propelled howitzers, mining trucks, tilt-rotors, patrol boats, destroyers, hovercraft), with no real manufacturer markings.
- One global light: sun from the top-left (north-west). Cast shadows fall bottom-right, with contact shadows at the base.
- UI chrome stays clean and readable over this realism. Power, tool and unit buttons use small realistic renders, not line icons. Keep line icons only for generic UI actions (close, settings, chat).

BRAND
- Name: "Frontline Command". Design a wordmark and a compact monogram that work at 16, 32 and 64 px. There is no logo today.
- Meta description (existing): "Real-time strategy in the browser: pick a nation, build a base, outmaneuver your rivals."
- Voice: terse military comms. Keep this existing copy: "Command Network", "Staging Area", "Uplink online", "Uplink lost", "Call sign", "Commanders", "Deploying forces…", "Establishing uplink…", "Establishing battlefield uplink…", "Deploying battlefield…".

PLATFORM AND THEME
- Desktop first. Design at 1440x900 and 1920x1080, and make layouts hold from 1280 to 2560 px wide. Provide a single-column fallback below 1024 px. Dark theme only.
- The current base, which you may evolve:
  - Page background #05080c with a faint 32 px grid (rgba(45,212,191,0.05) lines).
  - Teal primary accent (#2dd4bf family).
  - Small radii (Tailwind rounded-sm on controls, rounded-md on some cards and overlays).
  - Tiny uppercase monospace labels with wide letter-spacing.
  - No imagery anywhere today. That changes: see REAL-WORLD LOOK.

PALETTE (define named tokens with hex values, on-colour text pairs and contrast ratios)
- Surfaces: page, panel, raised panel, inset/well, overlay scrim, and divider/border in 3 strengths.
- Text: primary, secondary, muted, disabled, inverse.
- Semantic roles. Keep these meanings consistent, or improve them consistently:
  - interactive/primary = teal
  - money, placement, difficulty selection and skirmish accents = amber
  - success, ready, repair and victory = emerald
  - danger, offline, errors, defeat, low power and superweapon = rose
  - unit production and transports = sky
  - support powers = teal
  - power aiming = pink
- Ping tones: good < 80 ms, fair < 160 ms, bad >= 160 ms, unknown "— ms".
- Health tones: > 50% / > 25% / otherwise (today #4ade80 / #facc15 / #ef4444).
- HUD condition bands: "healthy" (>60%), "damaged" (>30%), "critical".
- 8 PLAYER SLOT COLOURS. These are the real in-game team colours, assigned by lobby slot. Keep the hues and adjust lightness only if contrast needs it:
  Slot 1 #3b82f6 blue, Slot 2 #ef4444 red, Slot 3 #22c55e green, Slot 4 #eab308 yellow, Slot 5 #a855f7 purple, Slot 6 #f97316 orange, Slot 7 #14b8a6 teal, Slot 8 #ec4899 pink. Neutral/unowned #9ca3af.
  Colour-blind safety:
  - Give every slot a SHAPE glyph (circle, square, triangle, diamond, hexagon, star, plus, ring) and a territory PATTERN (solid, diagonal hatch, dots, cross-hatch, …).
  - Use them wherever a player colour appears: lobby rows, chat names, legend, scoreboard, minimap and territory borders.
  - Show a deuteranopia/protanopia/tritanopia simulation strip of the 8 slots.
- 8 NATION COLOURS. These are separate from slot colours:
  Australia #f59e0b, Brazil #22c55e, China #ef4444, Germany #a3a3a3, Japan #ec4899, Russia #eab308, United Kingdom #a855f7, United States #3b82f6.
  Problem: the lobby rows, lobby chat and skirmish cards use nation colour, while the game uses slot colour, so players never see their real team colour before the match. Define a rule, for example: nation colour appears only on the nation emblem and nation name, and slot colour plus its glyph appears wherever a player is identified.
- Fix these known collisions and propose alternatives:
  - selection green #4ade80 vs slot green #22c55e (and grass)
  - rally/build-progress yellow #facc15 vs slot yellow #eab308
  - move marker #86efac vs repair marker #4ade80
  - sell marker #fbbf24 vs rally marker #facc15
  - invalid aim #f87171 vs damage-over-time #ef4444
  - neutral grey #9ca3af, which reads as "unpowered"

TYPOGRAPHY
- Use Geist (UI) and Geist Mono (labels, numbers, codes). Both are already loaded, but body text currently falls back to Arial because globals.css sets the body font. The spec must set Geist as the body font.
- Type scale: display, h1, h2, h3, body, small and micro-label, plus a tabular-figure numeric style for credits, timers, pings and stats.
- Micro-labels stay mono uppercase with letter-spacing, but at a minimum of 11 px. Today's 9–10 px tags are unreadable.

SPACING, GRID, ELEVATION
- 4 px spacing scale, panel padding, column gaps, and a compact HUD density.
- Show elevation with border and fill, not heavy shadows.
- Focus ring: 2 px, high contrast, visible on every surface.

COMPONENTS (show default, hover, pressed, focus-visible, selected, disabled and loading for each)
- Buttons: primary, secondary/outline, ghost, danger, success toggle-on (e.g. "Ready — click to stand down"), icon-only (tooltip required), compact HUD button. Today a disabled button has a transparent fill, a slate border and a not-allowed cursor. Improve it, but keep it clearly disabled, and show the disabled reason next to it.
- Inputs:
  - text (call sign, max 24 chars)
  - room code input (exactly 5 chars, mono, auto-uppercase, strips anything outside A-Z/0-9, alphabet ABCDEFGHJKLMNPQRSTUVWXYZ23456789, e.g. "K7QXM")
  - chat input (max 200 chars)
  - select
  - toggle switch
  - segmented control ("Easy / Normal / Hard")
  - radio cards, with arrow-key navigation
- Tabs and segmented tabs.
- Panel/card with a header (title plus optional action), and a collapsible panel.
- Badges/tags: "you", "host", "offline", "Ready", "Standby", "Taken", "You", "Also: …", "winner", "defeated", "★" exclusive, "(host only)"-style read-only marker, ping badge ("42 ms" / "— ms"), queue count, connection status dot (idle "Offline", connecting "Connecting", open "Uplink online", closed "Uplink lost").
- Progress:
  - linear bar
  - bottom-up fill tile (amber for structures, sky for units)
  - conic cooldown ring
  - power bar (produced fill plus a tick at the consumed level)
  - superweapon charge bar
- Build tile: 2-column grid in a ~300 px HUD column, 64 px tall. It has an icon, a name (longest "Mobile Construction Vehicle"), a cost ("$3,000"), a progress fill and a queued count. States: available, placing, building n%, unavailable with reason, waiting for funds, exclusive ★.
- Styled tooltip, replacing today's native title attributes: title, cost, description, requirement line and hotkey chip. Define delay and placement rules, and a touch/focus fallback.
- Toast/alert banner: info, success, warning, danger; transient or persistent; with an optional action.
- Modal/overlay card with scrim.
- Data table: dense numbers, best-value highlight, local-row tint, sticky first column, horizontal-scroll fallback.
- Keyboard key chip ("H", "Esc", "Ctrl+1", "Shift").
- Player identity chip: slot colour, shape glyph, name (up to 24 chars), and nation emblem plus name.

ICONOGRAPHY (original single-weight set at 16/20/24 px)
- Units:
  - infantry: rifleman, rocket trooper, engineer, heavy-cannon infantry (Jade Guard), marksman (Highland Ranger)
  - vehicles: scout buggy, light tank, heavy tank, twin-barrel tank (Bastion), artillery, rocket battery (Volna), harvester, construction vehicle (MCV), mech walker (Raijin), raider buggy (Dingo)
  - aircraft: attack helicopter, VTOL (Talon)
  - naval: gunboat, river monitor, destroyer, hovercraft transport
- Structures: construction yard, power plant, barracks, ore refinery, war factory, radar dome, airfield, naval yard, tech center, superweapon site. Neutral: oil derrick, field hospital, radar tower, border checkpoint.
- Power kinds: reveal, strike, spawn, repair, damage-over-time, superweapon.
- UI: credits, power, repair (wrench), sell, base/home, sound on/off, leave, copy, chat, ping/signal, warning, lock, host, veterancy chevrons (Veteran 1, Elite 2), control group.

MOTION
- Token durations and easings: fast 120 ms, base 200 ms, slow 400 ms.
- "Ready" states get a highlight or glow sweep, NOT a whole-element opacity pulse. Today Tailwind animate-pulse fades entire buttons.
- Alerts slide in, and non-critical ones auto-dismiss.
- Provide static alternatives for prefers-reduced-motion.

ACCESSIBILITY
- WCAG AA: 4.5:1 for text, 3:1 for large text and UI.
- Never colour-only status: pair colour with an icon, shape or text.
- Visible focus everywhere, and a full keyboard path through the lobby and skirmish setup.
- Hit targets >= 32 px.
- aria-labels for icon buttons.

DELIVERABLES
One board containing:
- wordmark and monogram
- palette swatches with hex values and contrast ratios
- slot colours with glyph and pattern backups, and the colour-blind simulations
- the nation-colour vs slot-colour rule
- type scale and spacing scale
- every component in every state
- the icon set
- the motion spec
- a short do/don't list, including "don't look like any existing RTS"
Name every token so later prompts and the handoff can reference it.
```

---

## Prompt 1: Home / landing

```
CONTEXT: Frontline Command is an original browser RTS (8 nations, 1–8 players). Reuse the Frontline Command design system from Prompt 0 in this project (tokens, components, icons, slot glyphs). Never imitate Command & Conquer or any other game.

Design the Home / landing page (route "/"). Today it is a server-rendered static page.

PLAYER GOAL
Understand the game and get into a match: multiplayer through the lobby, or single-player through Skirmish vs AI.

ELEMENTS (real content)
- Page title "Frontline Command". Meta description "Real-time strategy in the browser: pick a nation, build a base, outmaneuver your rivals."
- Eyebrow "Real-time strategy". Title/wordmark "Frontline Command".
- Subtitle "Choose a nation, raise a base and outmaneuver your rivals in deterministic multiplayer battles."
- Two mode entries. Fix: today Home links only to the lobby, and Skirmish is reachable only from the lobby header.
  1. "Multiplayer": CTA "Enter the lobby" (→ /lobby). Create a room or join one with a 5-character code; 2 to 8 commanders.
  2. "Skirmish vs AI": CTA "Start a skirmish" (→ /skirmish). Offline, 1 to 7 AI opponents, Easy / Normal / Hard.
- Nation showcase of the 8 nations in id order. Fix: today the chips look like buttons but do nothing. Make them either clearly informational, or preview cards that expand on hover/focus. Each card has an original emblem, the nation colour, the name and the tagline:
  Australia #f59e0b "Rich land, fast raiders."
  Brazil #22c55e "Rivers, jungle and an economy that never sleeps." (longest)
  China #ef4444 "Manufacturing scale and standard-issue gear."
  Germany #a3a3a3 "Engineered armor that refuses to fall."
  Japan #ec4899 "Advanced robotics and earthquake-ready engineering."
  Russia #eab308 "Heavy industry and endless winters."
  United Kingdom #a855f7 "Rule the waves, see everything first." (longest name)
  United States #3b82f6 "Rule the skies, strike from orbit."
  An expanded preview may add the 2 passive names (e.g. "Resource Boom · Outback Haulers") and the superweapon name (e.g. "Orbital Lance"). Previews are display only: nations are locked in the lobby or skirmish setup.
- Hero art: an original abstract key visual, such as an isometric terrain diamond, a radar sweep and territory borders in slot colours. Today there is no art and no logo.

STATES
- Static (no loading).
- CTA hover, focus-visible and pressed.
- Nation card at rest, and expanded on hover/focus.

INTERACTIONS
- Both CTAs navigate client-side.
- Tab order: the two CTAs first, then the nations.

CONSTRAINTS
- Geist body font (not Arial).
- No accounts, news, settings, profiles or other features the game lacks.

DELIVERABLES
- Frames at 1440x900 and 1920x1080.
- The expanded state of one nation and the CTA focus states.
- Annotated tab order.
```

---

## Prompt 2: Lobby, pre-room (connect, call sign, create or join)

```
CONTEXT: Frontline Command is an original browser RTS. Reuse the Frontline Command design system from Prompt 0 in this project. Copy voice: terse military comms.

Design the multiplayer lobby BEFORE joining a room (route "/lobby"), plus its loading fallback.

PLAYER GOAL
Set a call sign, confirm the relay connection is healthy, then create a room or join one by code. The Country Browser (Prompt 4) is already visible for browsing, but locking is disabled with "Create or join a room to lock in", or "Not connected".

ELEMENTS (real content)
- Header: eyebrow "Command Network", title "Staging Area", link "Skirmish vs AI →" (→ /skirmish), and the connection status cluster. Fix: today the link floats in the middle of a justify-between header and wraps unpredictably. Place it deliberately.
- Connection status: a dot and label in 4 states: idle "Offline", connecting "Connecting" (animated), open "Uplink online", closed "Uplink lost". "Connected" requires both an open socket and a server-assigned player id.
- Ping badge: only when open. It shows "— ms" until measured, then for example "42 ms" (tooltip "Round trip to the relay"). The value is smoothed and measured every 2 s. Tones: <80 good, <160 fair, >=160 bad.
- Relay URL (e.g. "ws://localhost:8080", or a long wss:// URL) is shown raw today. It is developer info: move it into a collapsed "Connection details" disclosure.
- "Reconnect" button: only when closed or idle.
- Connection-lost notice: "Connection to the relay was lost. Reconnecting gives you a fresh session; rejoin your room with its code." Reconnecting creates a new identity.
- Panel "Commander": label "Call sign", placeholder "Enter your name", max 24 chars. It is saved to localStorage on every keystroke, and the server substitutes "Commander" if it is blank. The hint "Enter a call sign first." must sit directly under this input. Fix: today it appears below the Join panel.
- Panel "Open a new room": row "Unique countries" with a toggle (default ON; helper text: "Each nation can be locked by only one commander"), and the primary button "Create room".
- Panel "Join a room":
  - code input, placeholder "CODE": mono, large, auto-uppercase, strips characters outside A-Z/0-9, exactly 5 chars from ABCDEFGHJKLMNPQRSTUVWXYZ23456789 (no I, O, 0, 1); e.g. "K7QXM"
  - "Join" button
  - Enter submits
- There is NO public room list; rooms can be joined only by a code shared outside the game. Do not design a working room browser.
  [optional idea, needs new code] One clearly labelled concept frame of a public room list (code, host, map, players n/max, ping).
- Running-match banner: shown when the player navigates back from a match that is still running (the lobby stays mounted during play). Copy: "Match K7QXM is still in progress." with the button "Return to battle".
- Error banner (today role=alert, raw code plus message, persists until dismissed with "✕", aria-label "Dismiss error"). Lead with the human message and keep the code secondary:
  - ROOM_NOT_FOUND "No room ABCDE"
  - ROOM_FULL "Room is full"
  - WRONG_PHASE "Match already started"
  - PROTOCOL_MISMATCH "Server speaks protocol v9" (suggest the copy "Refresh to update")
  - BAD_MESSAGE
  Show each error near the control that caused it where possible. Auto-dismissing non-critical errors is a client change; label it as such.

STATES TO SHOW
- Loading fallback before the client mounts: "Establishing uplink…" over a skeleton of the final layout. Fix: today it is one line of text with no spinner, and the layout jumps.
- Connecting: Create and Join disabled, with the reason visible.
- Connected, name empty: Create and Join disabled, with the hint under the call sign.
- Connected and valid: everything enabled.
- Join code incomplete or invalid: Join disabled; show progress such as "3/5".
- Pending after Create or Join: a button spinner with "Opening room…" / "Joining K7QXM…". [needs new code] Today nothing happens until the server replies.
- Uplink lost: status, Reconnect and the notice.
- Idle/Offline: Reconnect shown.
- Each error type.
- Running-match banner.

INTERACTIONS
- Typing saves the call sign.
- Enter in the code field joins.
- The "Unique countries" toggle is set before creating.
- "Reconnect" opens a fresh session.
- "Return to battle" goes to /play/{matchId}.
- Match start navigates automatically.

LAYOUT
Today the layout is a 340 px left column plus the country browser at lg, single column below lg. Fix the cramped left column and the far-away hints.

DELIVERABLES
- Frames at 1440x900 and 1920x1080 for: loading, connecting, connected with an empty name, connected and valid, pending join, error (ROOM_NOT_FOUND), uplink lost, and the running-match banner.
- One narrow (<1024) frame.
- Annotated states and tab order.
```

---

## Prompt 3: Lobby, room view (code, settings, map, commanders, chat, ready)

```
CONTEXT: Frontline Command is an original browser RTS. Reuse the Frontline Command design system from Prompt 0 in this project (slot colours with shape glyphs, nation emblems, badges, ping badge).

Design the lobby IN-ROOM view (route "/lobby" after creating or joining a room).

PLAYER GOAL
- Share the room code.
- See every commander's team colour, nation, ready state and ping.
- As host, set the settings and the map.
- Chat, lock a nation, and ready up.

The match starts AUTOMATICALLY when every player has a nation locked and is ready, and the room has at least the server minimum of players (default 2, configurable on the server). Then everyone navigates to the match.

LAYOUT GOAL
Fix: today the left column stacks Commander, Room code, Battlefield, Commanders, Room chat, Ready and Leave at 340 px, so Ready falls below the fold, far from the country browser. At 1440x900, the room code, commanders list, your Ready action and your locked nation must all be visible without scrolling. Chat must stay visible; today it is only 160 px. The Country Browser (Prompt 4) keeps its own region.

ELEMENTS (real content)
- Call sign input is shown disabled while in a room.
- Room code: big mono "K7QXM" and a "Copy" button, which shows "Copied" for 1.5 s.
  - Fix: a copy failure is silent today. Show "Couldn't copy, select the code". [needs new code]
  - [optional idea, needs new code] "Copy invite link". Only the code exists today.
- Settings (host only):
  - "Unique countries" toggle (default ON).
  - Non-hosts see it read-only with a clear "Host controls" label, not a greyed control plus a tiny "(host only)".
  - Disabled for everyone once the phase is not waiting.
- Commanders list, e.g. "Commanders 2/4". The max per room defaults to 4, with a hard cap of 8, clamped by the map (Random Skirmish 8, country maps 4). There is NO UI to change the max; don't add one, except as an [optional idea]. Rows are sorted by slot. Each row has:
  - slot "#1"–"#8"
  - SLOT colour and glyph. Fix: rows show the nation colour today (a 4x24 px bar, #334155 if none), which differs from the in-game team colour.
  - call sign (up to 24 chars, truncate with a tooltip)
  - tags "you", "host", "offline"
  - nation emblem and name in the nation colour, or "No country"
  - "Ready" or "Standby"
  - ping badge ("42 ms", "118 ms", "214 ms", "— ms"), hidden when the player is offline
  Offline rows are dimmed (today 50% opacity). The self row is highlighted. Empty seats read "Awaiting commander". A full room has no empty rows.
- Ready summary, e.g. "Ready 2/3", plus a blocked explanation:
  - "Waiting for: Bob, Alice" (derived from the rows).
  - "Waiting for at least 2 commanders" when a solo host readies. [needs new code: the client does not know the server minimum]
  - [optional idea, needs new code] A short countdown "Deploying in 3…". There is no countdown or Start button today, and the host has no Start or Kick controls.
- Ready button: "Ready up" ↔ "Ready — click to stand down".
  - Caption: "Lock in a country to ready up" when no nation is locked, otherwise "Match starts automatically when everyone is ready".
  - Disabled when not connected, no nation is locked, or the phase is not waiting.
- Phase in_game: "Deploying forces…" (animated, without a whole-element pulse). Settings, map and nation lock are disabled, with "Match already started". Also show the finished phase.
- "Leave room". Today it leaves immediately: the client clears the local lobby and chat and returns to the pre-room view. Add a confirm step, "Leave room K7QXM?".
- Map picker "Battlefield" (host picks). Fix: today the tiles are text-only. Show 7 maps as thumbnail tiles, each with its name, "{size}×{size} · {n}p" and the blurb visible (today it is a native tooltip):
  Random Skirmish 64×64 · 8p "Procedural 64×64 field, rocks and ponds, central ore." (no fixed thumbnail; placeholder "Procedural map — generated from the match seed at start")
  Australia 128×128 · 4p "Vast outback, long coastlines, ore far apart."
  Japan 128×128 · 4p "Narrow island chain, tight fronts and beaches."
  Germany 128×128 · 4p "Compact heartland split by river fords."
  United States 128×128 · 4p "Contiguous states, wide east–west front."
  United Kingdom 128×128 · 4p "Great Britain north to south, coastal fights."
  Brazil 128×128 · 4p "Huge interior, rivers and highland passes."
- Selected-map preview: a top-down pixel minimap, 1 px per tile today. Terrain colours: water #1d4c78, land #3d6a33, ore #e0bd4a, beach #c9b27c, river #2a6390, ford #5f8ea6, rock #6d655b.
  - Numbered spawn markers (4 on country maps, up to 8 on Random). Occupied markers use the slot colour and glyph; free markers are dark.
  - Labels must be crisp UI overlays that never clip at the map edges. Today they are tiny canvas text.
  - aria-label "{name} map preview with {n} spawn points".
  - Map states: selected, unselected, hover, read-only for non-hosts, too small for the current player count (tooltip "Seats only 4 players"), preview "Loading…".
- Room chat:
  - "HH:MM" local timestamps.
  - Names in SLOT colour and glyph. Fix: today nation colour is used (#cbd5e1 with no nation), so same-nation and no-nation players look identical.
  - " (you)" suffix. System lines in italics ("Alice joined", "Bob left"). Empty state "No messages yet".
  - Input "Message the room", max 200 chars, "Send" button; Enter sends. Send is disabled while the draft is blank.
  - Offline: placeholder "Chat offline" and disabled.
  - The client keeps the last 100 lines; the server replays the last 50 to late joiners.
  - Rate limit: 5 messages per 5 s. Show "Slow down: too many chat messages" INLINE in the chat. Fix: today it appears in the page-level error banner.
  - Unread indicator when the chat is scrolled up or collapsed. [needs new code]

STATES TO SHOW
- Host view vs guest view.
- Host migration: when the host leaves, the "host" tag moves to the next connected player.
- Player without a nation; ready and standby; disconnected player.
- Full room; 8 players on Random Skirmish.
- in_game and finished phases.
- In-room errors as inline messages or toasts:
  - NOT_HOST "Only the host can change settings"
  - MAP_TOO_SMALL "Too many players in the room for that map"
  - COUNTRY_TAKEN "Another player already locked that country"
  - NOT_READY "Lock in a country first"
  - WRONG_PHASE "Un-ready before changing country" / "Countries are locked" / "Match already started"
  - RATE_LIMITED "Slow down: too many chat messages"
  - NOT_IN_ROOM, UNKNOWN_COUNTRY, BAD_MESSAGE (write human copy)

CONSTRAINTS
- Status never relies on colour alone. Tags are at least 11 px.
- 8 rows fit without scrolling at 1080 px height.

DELIVERABLES
- Frames at 1440x900 and 1920x1080: host with 2/4 and one player not ready; guest view; 8/8 full room on Random Skirmish; all ready with "Deploying forces…"; chat rate-limited; map-too-small error; leave confirmation.
- Component sheet: player-row variants, map-tile variants, chat-line variants.
- Annotated keyboard order.
```

---

## Prompt 4: Country Browser (nation detail and lock-in)

```
CONTEXT: Frontline Command is an original browser RTS. Reuse the Frontline Command design system from Prompt 0 in this project, including the original nation emblems (no real flags). Nation colour appears only on the emblem and the nation name.

Design the Country Browser: the nation selection and detail panel in the multiplayer lobby. It is visible both before and inside a room, and it should be reusable in skirmish setup.

PLAYER GOAL
Compare the 8 nations, understand their passives, superweapon, support powers, starting force and exclusive unit, then deliberately LOCK one in.

ELEMENTS
- Header "Choose your nation" and the hint "← → to browse".
  - Fix: the arrow keys work only after the section itself is focused, and wrap around. Make the focus target obvious and document it.
- Strip of 8 cards (today 2 columns, 4 at sm and up). Each card has:
  - emblem and name
  - passive names in full, allowing 2 lines (longest "Manufacturing Scale · Standardised Kit")
  - badges: "You" (locked by me), "Taken" (unique mode, locked by another player; card dimmed), or "Also: Alice, Bob" (non-unique mode, up to 7 names)
  Make VIEWING (clicking a card) clearly different from LOCKING. Fix: users think clicking a card locks it.
- Detail of the viewed nation:
  - prev/next "‹" "›" (aria "Previous country" / "Next country")
  - name in the nation colour, and the italic tagline
  - "Passive 1 · {name}" and "Passive 2 · {name}", each with a description and effect lines
  - "Superweapon · {name}" with a description and a stat line
  - "Support powers": 2, each with icon, name, cooldown and required building. This data exists in config but is shown nowhere before the match today.
  - "Starting force" and "{credits} starting credits"
  - Exclusive unit card:
    - name and category (infantry, vehicle, aircraft or naval)
    - "Replaces {base unit}" where one applies
    - description
    - stats: Cost ($), HP, Armor, Speed (tiles/s), Damage, Range ("—" if unarmed)
    - "Includes: {modifier labels}"
    - Fix: numbers are raw today. Compare them to the replaced base unit where one exists: Dingo Raider vs Recon Buggy, River Monitor vs Gunboat, Bastion Tank vs Heavy Tank, Volna vs Artillery.
- Lock button. Fix: today it sits at the bottom of a long column, often below the fold. Keep it visible, for example in a sticky footer.
  - Labels: "Lock in", "Switch to this country", "Locked in" (done, emerald), "Taken by Alice" (disabled).
  - Disabled reason shown beside it: "Not connected", "Create or join a room to lock in", "Un-ready to change country", "Match already started".
- "Clear selection": the protocol supports clearing a locked country, but no UI exists. [needs new code: UI wiring]
- [optional idea, needs new code] "Random nation".

REAL DATA (use exactly; default starting credits are 10,000)
- Australia "Rich land, fast raiders."
  - Resource Boom "More money up front and from every load of ore." (Starting credits 12000, Ore yield +25%)
  - Outback Haulers "Harvesters are sturdier and quicker." (Harvester HP +25%, speed +15%)
  - Exclusive: Dingo Raider, vehicle, $500, 260 HP, replaces Recon Buggy; its rocket pod hits ground and air.
  - Superweapon: Bushfire Front (damage over time) "Ignites a wide area, burning anything that stays inside it."
  - Powers: Recon Drone, Emergency Repair.
  - Start: MCV, 2 Riflemen, 1 Dingo Raider.
- Brazil "Rivers, jungle and an economy that never sleeps."
  - Amazon Harvest "A richer start and better ore returns." (11000 credits, Ore yield +15%)
  - Riverine Forces "Cheap, fast boats for river and coast." (Naval cost -15%, naval speed +20%)
  - Exclusive: River Monitor, naval, $800, 650 HP, armor 30, replaces Gunboat, hits ground and air.
  - Superweapon: Jungle Ambush (spawn: 6 Riflemen, 3 Rocket Troopers, 1 Engineer anywhere visible).
  - Powers: Paratrooper Drop, Emergency Repair.
  - Start: MCV, 3 Riflemen, 1 Recon Buggy.
- China "Manufacturing scale and standard-issue gear."
  - Manufacturing Scale "High-volume production makes infantry cheap and quick to field." (Infantry cost -15%, trains 20% faster)
  - Standardised Kit "Standard-issue protective gear toughens riflemen; standard parts trim building costs." (Rifleman HP 140, structures -5% cost)
  - Exclusive: Jade Guard, infantry, $600, 220 HP, heavy repeating cannon, needs Barracks and Radar.
  - Superweapon: Rally Call (spawn: airdrops 8 Riflemen and 4 Rocket Troopers).
  - Powers: Paratrooper Drop, Recon Drone.
  - Start: MCV, 6 Riflemen.
- Germany "Engineered armor that refuses to fall."
  - Precision Engineering "Tougher, better-armored vehicles that take longer to build." (Vehicle HP +15%, armor +10, build 10% slower)
  - Long Guns "Artillery out-ranges everything on the field." (Artillery range 12)
  - Exclusive: Bastion Tank, vehicle, $1,500, 850 HP, twin-barrel siege tank, replaces Heavy Tank.
  - Superweapon: Hammerfall Barrage (damage over time, radius 4).
  - Powers: Emergency Repair, Airstrike.
  - Start: MCV, 2 Riflemen, 1 Light Tank.
- Japan "Advanced robotics and earthquake-ready engineering."
  - Precision Robotics "Faster vehicles at a small premium." (Vehicle speed +15%, cost +5%)
  - Seismic Engineering "Quake-resistant building methods speed construction; protective gear shields infantry." (Infantry armor +10, structures build 5% faster)
  - Exclusive: Raijin Walker, vehicle (mech), $1,200, 520 HP, needs War Factory and Radar, hits ground and air.
  - Superweapon: Raijin Storm (damage over time, lightning).
  - Powers: Emergency Repair, Recon Drone.
  - Start: MCV, 2 Riflemen, 1 Light Tank.
- Russia "Heavy industry and endless winters."
  - Winter Hardened "Everything on the ground takes more punishment." (Infantry HP +10%, vehicle armor +5)
  - Heavy Industry "Cheap, power-rich bases that take longer to build." (Power +25%, structures -10% cost, +10% build time)
  - Exclusive: Volna Rocket Battery, vehicle, $1,100, 300 HP, range 10, wide splash, replaces Artillery.
  - Superweapon: Northern Bombardment (strike, 1300 damage, radius 4, 7.5 min charge) "The heaviest strike on the field, at the cost of a long charge."
  - Powers: Airstrike, Paratrooper Drop.
  - Start: MCV, 4 Riflemen.
- United Kingdom "Rule the waves, see everything first."
  - Naval Tradition "Stronger warships out of the yard sooner." (Naval HP +20%, build 15% faster)
  - Intelligence Network "Every unit spots a little further." (All units sight +1)
  - Exclusive: Highland Ranger, infantry marksman, $800, 150 HP, range 8, needs Barracks and Radar.
  - Superweapon: Tempest Salvo (strike, cruise missiles, 900 damage, radius 3).
  - Powers: Recon Drone, Paratrooper Drop.
  - Start: MCV, 3 Riflemen, 1 Engineer.
- United States "Rule the skies, strike from orbit."
  - Air Dominance "Cheaper, deadlier aircraft." (Aircraft cost -10%, damage +15%)
  - Rapid Construction "Prefab bases go up fast." (Structures build 10% faster)
  - Exclusive: Talon VTOL, aircraft, $1,600, 300 HP, needs Airfield and Tech Center, hits ground and air.
  - Superweapon: Orbital Lance (strike, 1500 damage, radius 2).
  - Powers: Airstrike, Recon Drone.
  - Start: MCV, 3 Riflemen, 1 Recon Buggy.
- Superweapon stat-line formats:
  - strike: "{damage} damage · radius {r} · {n} min charge"
  - damage over time: "{dpt}/tick for {s}s · radius {r} · {n} min charge"
  - spawn: "Drops {n} units · {n} min charge"
  Charge is 6 min after a Superweapon Site is built; Russia's is 7.5 min.
- Support powers:
  - Recon Drone "Reveals a wide area for 20 seconds." (radius 9, 90 s cooldown, needs Radar Dome)
  - Airstrike "A bomber run hits a small area hard." (450 damage, radius 2, 240 s, needs Airfield)
  - Paratrooper Drop "Drops a rifle squad onto ground you can see." (4 Riflemen and 1 Rocket Trooper, 180 s, needs Radar Dome)
  - Emergency Repair "Field crews restore 40% health to your units and buildings in the area." (radius 4, 150 s, needs Construction Yard)

STATES TO SHOW
- Viewing, not locked.
- "Locked in".
- Viewing another nation while one is locked: "Switch to this country".
- Taken by another player: "Taken by Alice", card dimmed.
- Non-unique mode with "Also: Alice, Bob".
- Disabled because not in a room or not connected.
- Disabled because ready: "Un-ready to change country".
- Disabled because in game.
- Keyboard focus on the section.

DELIVERABLES
- Frames at 1440x900 and 1920x1080: Russia viewed (not locked), United States locked in, China taken by another player, non-unique mode.
- Component sheet: nation-card variants, exclusive-unit card, stat-comparison row, support-power row, the 8 original emblems.
- Labels at least 11 px. The lock CTA is visible at 1440x900 without scrolling.
```

---

## Prompt 5: Skirmish setup (vs AI)

```
CONTEXT: Frontline Command is an original browser RTS. Reuse the Frontline Command design system from Prompt 0 in this project, and reuse the Country Browser and map tile components if they already exist in this project.

Design the Skirmish vs AI setup screen (route "/skirmish"; page title "Skirmish", description "Single-player battle against AI commanders."). The match runs fully in this browser tab: there is no server, and the session lives in sessionStorage for that tab only.

PLAYER GOAL
Choose your nation, a map, and 1 to (map seats - 1) AI opponents, each with a nation and a difficulty, then start with an informed view of the matchup.

ELEMENTS
- Header: eyebrow "Single Player", title "Skirmish vs AI", link "Multiplayer lobby" (→ /lobby). Fix: there is no Home link today; add one.
- "Your country": 8 nation cards with emblem, name and the full passive names. Fix: today the cards are truncated and show only a colour dot, the name and passive names.
  - Selecting a card shows a compact detail: tagline, passives, superweapon, support powers, exclusive unit and starting force. This data exists but is never shown today.
  - Default: Australia.
- The player name is hard-coded to "Commander" today. [optional idea, needs new code] A call-sign field.
- "Battlefield": 7 map tiles with thumbnails, the "{size}×{size} · {n}p" caption and the visible blurb. Random Skirmish is 64×64 · 8p; Australia, Japan, Germany, United States, United Kingdom and Brazil are each 128×128 · 4p. Default: Random Skirmish. Today there is no thumbnail, and the blurb is a tooltip plus one line.
- "Opponents (1/7)" with "+ Add AI". The max is 7 on Random Skirmish and 3 on each 128×128 map; total players 2–8. Each new AI defaults to Random country, Normal. Each row has:
  - Slot colour and glyph. Fix: team colours are not shown today. The human is always Slot 1 blue #3b82f6; AIs take Slots 2–8 (red, green, yellow, purple, orange, teal, pink).
  - Label "AI 1"…"AI N". In game they are named "AI 1 (normal)" and so on.
  - Nation select: "Random country" plus the 8 nations. Random is resolved invisibly at start, and duplicate nations are allowed. Show a small note when a nation is duplicated, and that Random resolves at start.
  - Difficulty segmented control "Easy / Normal / Hard" with VISIBLE one-line descriptions. Fix: today they are tooltips only, which are invisible on touch.
    Easy "Slow decisions, small late waves, no support powers."
    Normal "Full build order, steady waves, uses powers and superweapon."
    Hard "Fast decisions, early growing waves, double factories."
    Optional detail on expand:
    - Easy thinks every 2 s; first wave 10 (+2, max 18).
    - Normal thinks every 1 s; first wave 7 (+2, max 24).
    - Hard thinks every 0.5 s; first wave 6 (+3, max 32).
  - Labelled remove button "Remove AI 2". Fix: today it is a tiny glyph-only "✕". It is hidden when only 1 AI remains.
- Footnote: "AI commanders play every country from data, issue the same commands as players and know where your base is."
- Matchup summary and CTA, pinned so they are always visible. Fix: the CTA sits alone at the bottom right, often below the fold.
  - Example summary: "You (Slot 1 · Australia) vs AI 1 Normal (Random) · AI 2 Hard (Russia) on Random Skirmish".
  - CTA "Start skirmish", which becomes "Deploying…" (disabled) while starting.
- Switching to a smaller map: opponents beyond the limit stay in state but are silently hidden today. Show them as "Not included on this map (seats only 4)".

STATES
- Default.
- 7 AIs on Random Skirmish, with "+ Add AI" disabled and a reason.
- Switched to Germany with excess AIs shown as excluded.
- Single opponent (no remove button).
- Deploying.
- [needs new code] Start failure "Couldn't save the skirmish in this tab, try again". Today a failure surfaces only on the play page.
- Separate small frame for the downstream expired session: title "Skirmish ended", body "This skirmish is no longer available in this tab. Start a new one from the skirmish setup.", link "New skirmish →".

INTERACTIONS / KEYBOARD
- Radio groups need arrow-key navigation; it is missing today.
- Enter on the CTA starts the match.

CONSTRAINTS
Teams/alliances, starting credits, game speed and colour choice do not exist. Do not draw working controls for them. A disabled "[optional idea]" group is acceptable if it is labelled.

DELIVERABLES
- Frames at 1440x900 and 1920x1080: default, 7 AIs on Random Skirmish, Germany with excluded AIs, deploying, expired-session card.
- Sheet of opponent-row and difficulty variants.
```

---

## Prompt 6: In-game HUD

```
CONTEXT: Frontline Command is an original browser RTS. Reuse the Frontline Command design system from Prompt 0 in this project (slot colours with glyphs, build tiles, styled tooltips, key chips). No imitation of any existing RTS sidebar.

Design the in-match HUD for "/play/[matchId]" over a mock isometric battlefield backdrop with a real-world look: aerial-photo terrain, ore deposit, river with ford, a realistic base with team-colour markings, and realistic units. The battlefield has its own style prompt (Prompt 11).

PLAYER GOAL
Run the economy, build, produce and command units, while seeing as much of the battlefield as possible.

HARD CONSTRAINTS
- Today's layout is a full-viewport canvas, a fixed 300 px right sidebar, a support-power column floating at the left edge, and a top-left status strip ("Match <matchId> · T+734s"). You may restructure it, but state the canvas area kept at 1440x900 and 1920x1080.
- The HUD refreshes every 250 ms and shows integers only. There is no exact unit HP, only the bands "healthy" (>60%), "damaged" (>30%) and "critical".
- Up to 8 players.
- These do not exist: pause, in-game menu, settings, in-game chat, objectives, tech-tree screen, attack-move, stop, guard, formations, unit ability command card. Draw them only as labelled [optional idea, needs new code].
- Tooltips are styled components that show hotkeys. Today they are native title attributes.

ELEMENTS (real content)
- Persistent economy bar. Fix: credits and power live only in the sidebar today.
  - Match clock "12:14" in M:SS. Fix: the canvas shows raw seconds "T+734s" while the scoreboard uses M:SS.
  - Funds "$12,345". Starting credits are $10,000; Australia $12,000; Brazil $11,000. Range up to about $50,000+.
  - Power "<produced> / <consumed> (+/-balance)", e.g. "420 / 380 (+40)". Low state "300 / 420 (-120) LOW".
  - Power tooltip: "Produced 300, consumed 420 — low power: production and construction at half speed, radar offline".
  - Power bar: produced fill with a tick at the consumed level.
- Commander header:
  - slot colour and glyph, name, nation name in the nation colour, and the passive names (e.g. "Air Dominance · Rapid Construction")
  - "Base" button (H, "Centre on base"): centres on the Construction Yard, or on the spawn if there is none
- Minimap block (Prompt 12) with the player legend: glyph, name and nation; defeated players struck through.
- Superweapon status shown ONCE. Fix: today it appears both in the sidebar bar and in the power column.
  - States: "Orbital Lance · 64%", "READY", "Offline · needs Superweapon Site".
- Build panel with TABS. Fix: today it is one long scroll.
  - Tabs: Structures | Barracks | War Factory | Airfield | Naval Yard. Each tab header shows the producer count "×2" or "none".
  - Structures (cost, footprint, power):
    - Power Plant $800 2x2 +100
    - Barracks $500 2x2 -20
    - Ore Refinery $2,000 3x2 -30, comes with a free Harvester
    - War Factory $2,000 3x3 -30, needs Refinery and Barracks
    - Radar Dome $1,000 2x2 -40, enables the minimap and advanced units
    - Airfield $1,500 3x2 -30, needs Radar
    - Naval Yard $1,200 3x3 -30, on water only
    - Tech Center $2,500 2x2 -100, unlocks top tier and the superweapon
    - Superweapon Site $5,000 3x3 -200
    The Construction Yard comes only from deploying an MCV. Nation modifiers can change costs.
  - Barracks: Rifleman $100, Rocket Trooper $300, Engineer $500 (captures neutral tech buildings and is consumed).
  - War Factory: Recon Buggy $400, Light Tank $700, Heavy Tank $1,200 (needs Tech Center), Artillery $900 (needs Radar), Harvester $1,400 (needs Refinery), Mobile Construction Vehicle $3,000 (needs Tech Center).
  - Airfield: Attack Helicopter $1,200 (needs Radar).
  - Naval Yard: Gunboat $600, Destroyer $1,600 (needs Radar), Transport Hovercraft $800 (carries 5).
  - The nation's exclusive unit is marked "★", e.g. Talon VTOL $1,600 (USA).
  - Build tile:
    - icon instead of today's 2-letter initials, full name (longest "Mobile Construction Vehicle", "Transport Hovercraft", "Volna Rocket Battery", "Superweapon Site"), cost, bottom-up progress fill
    - queued badge: up to 20 per producer, summed across producers so it can exceed 20; rose while waiting for funds
    - states: available; placing (active, click again to cancel); structure under construction with a "47%" badge; unit in progress; unavailable with reason ("Requires Construction Yard", "Requires Ore Refinery, Barracks", "Insufficient funds", "Queue full", "Defeated"); waiting for funds; exclusive
  - Today a structure tile is disabled for lack of funds, but units can be queued without funds and wait. Show both behaviours clearly. Making them consistent is [needs new code].
  - A unit click queues 1 unit at the selected own producer of that type if one is selected, otherwise at the suggested producer.
  - No way exists to dequeue or cancel units. [needs new code] Right-click a tile to dequeue 1.
- Tools "Repair" (wrench) and "Sell" ($): mutually exclusive, click again to exit, and picking one cancels placement. Fix: today they are the first thing in the panel; place them below the economy.
  - Repair tooltip: "Repair mode: click your damaged structures to start/stop repairs (costs credits). Right-click or Esc to exit."
  - Sell tooltip: "Sell mode: click your structures to sell them (50% refund scaled by health; cancels foundations for a full refund). Right-click or Esc to exit."
- Selection panel. Fix: today it is one truncated text line.
  - Single own unit: icon, name, condition band, rank tag "Veteran · 4k" (tooltip "4 kills").
    - Rookie: 0 kills.
    - Veteran: 3 kills, hint "Veteran: +15% damage, +10% HP, 10% faster fire".
    - Elite: 7 kills, hint "Elite: +30% damage, +25% HP, 20% faster fire, self-repair".
  - Enemy: "Light Tank (Alice)".
  - Own structure.
  - Neutral tech building with its description:
    - Oil Derrick: "Neutral. Capture with an Engineer for a steady cash drip ($15 every 2 s)."
    - Field Hospital: heals your infantry within 7 tiles.
    - Radar Tower: "…wide vision (14 tiles) and a radar minimap."
    - Border Checkpoint: hold it with ground units within 3 tiles, uncontested, for 5 s to extend your buildable territory by 10 tiles.
  - Transport: "3/5 aboard · right-click it with land units to board, U to unload at the shore", plus the button "Unload" (U; tooltip "Unload passengers onto the shore within 2 tiles (U)").
  - Idle MCV: "Deploy MCV" (F; tooltip "Deploy the selected MCV into a Construction Yard (F)").
  - Multi-selection: "24 units selected". [optional, needs new code] A breakdown by type.
  - None: "No selection".
- Footer:
  - "Sound on" / "Sound off" (M, saved to localStorage). [optional, needs new code] Volume.
  - "Leave". Today it leaves immediately for /lobby. Add the confirm "Leave the match? Rejoining a running match is not supported."

HOTKEYS (annotate in tooltips and a legend; a "?" overlay is [optional idea, needs new code])
- Camera:
  - WASD or arrow keys pan
  - mouse wheel zooms 0.5x–2x at the cursor
  - edge scroll within 14 px, only while the window has focus
  - drag on the minimap pans
- Selection and orders:
  - left-click selects; Shift+click toggles; left-drag box-selects own units
  - right-click gives the context order: move, attack, board a transport, engineer capture, or set rally on a selected producer (right-click the producer itself to clear the rally)
  - Shift+right-click queues a waypoint
  - Shift+left-click while placing keeps placing
- Control groups:
  - Ctrl+1..9 or Alt+1..9 assigns a group; 1..9 recalls it; double-tap within 350 ms centres on it
  - numpad digits work; Cmd/Meta+digit is ignored
- Other keys:
  - H base, F deploy MCV, U unload, M sound
  - Esc cancels in order: power aim, then placement, then tool, then selection
  - keys are ignored while typing in an input

STATES TO SHOW
- Early game: only the Construction Yard; most tabs "none".
- Mid game: several queues, a structure placing.
- Low power.
- Superweapon READY.
- Multi-selection.
- Transport selected.
- Idle MCV selected.
- Defeated/spectating: build panel disabled with "Defeated".

DELIVERABLES
- Full-screen frames at 1440x900 and 1920x1080 for the early, mid and low-power states.
- Component sheet: build tiles in all states, selection-panel variants, economy-bar variants, styled tooltips with key chips.
- Annotate which regions update on the 250 ms tick and the canvas area kept.
```

---

## Prompt 7: Support powers and targeting

```
CONTEXT: Frontline Command is an original browser RTS. Reuse the Frontline Command design system from Prompt 0 in this project and the HUD from Prompt 6 if it exists.

Design the support-power controls and their targeting mode.

PLAYER GOAL
See at a glance which powers are ready, charging or offline, then aim and fire them precisely.

ELEMENTS
- Each nation has 2 support powers and 1 superweapon, so always 3 buttons once the nation is resolved.
  - Today they are 56x56 glyph-only squares floating at the left edge of the battlefield, with conic cooldown fills (teal for powers, rose for the superweapon), and the name appears only on a hover flyout.
  - Fix: show readable names. Consider integrating them into the HUD so they don't overlap the play area or clash with the left-side mode hints.
- Support powers:
  - Recon Drone (reveal): radius 9, 90 s cooldown, needs Radar Dome. "Reveals a wide area for 20 seconds."
  - Airstrike (strike): 450 damage, radius 2, 240 s, needs Airfield. "A bomber run hits a small area hard."
  - Paratrooper Drop (spawn): 4 Riflemen and 1 Rocket Trooper, 180 s, needs Radar Dome. "Drops a rifle squad onto ground you can see."
  - Emergency Repair (repair): radius 4, 150 s, needs Construction Yard. "Field crews restore 40% health to your units and buildings in the area."
  - Cooldowns run only while the required building stands.
- Superweapons (need a Superweapon Site; 6:00 charge, Northern Bombardment 7:30):
  - strike: Orbital Lance, Tempest Salvo, Northern Bombardment
  - damage over time: Bushfire Front, Hammerfall Barrage, Raijin Storm
  - spawn: Rally Call, Jungle Ambush
- Button content:
  - original icon per kind (reveal, strike, spawn, repair, damage over time, superweapon). Today the glyphs are ◉ ✸ ⇊ ✚ ☄ ★.
  - cooldown ring
  - status: "Ready", "Aim", "Offline", or a countdown ("M:SS" when 60 s or more, otherwise "45s")
  - offline reason: "Airstrike · needs Airfield"
  - styled tooltip: name, "(superweapon)" if applicable, description, "Requires: <Structure>", "Click, then left-click a target. Right-click / Esc cancels."
- Hotkeys: none exist today. [needs new code] Propose them, e.g. Z / X / C, avoiding the existing W A S D H F U M and digits, and show them on the buttons.
- Targeting banner: "Airstrike — left-click a target, right-click / Esc to cancel".
- On-canvas aim circle: an isometric ellipse sized to the radius, dashed while aiming. Kind colours today:
  - strike #f97316, damage over time #ef4444, spawn #a3e635, reveal #38bdf8, repair #4ade80
  - invalid #f87171, which collides with damage over time; fix it
  A spawn needs a visible, passable, empty tile. [needs new code] Show this reason in text near the cursor; today only the colour changes.
- After firing:
  - pink marker (#f472b6 today)
  - expanding ring for about 1 s
  - active zones: reveal (dashed, owner only) and damage over time (pulsing, visible to anyone who sees the spot)
  - [needs new code] remaining duration on active zones
- [needs new code] Incoming-superweapon warning for the targeted player: banner "Enemy superweapon launched" plus a minimap ping.

STATES
Hidden (nation unresolved); offline (disabled, faded ring); charging (disabled, countdown); ready (highlight, not a whole-button fade; fix); aiming (selected, clickable to cancel); aim valid or invalid; just fired; active zone; superweapon ready.

INTERACTIONS
- Click a ready power to aim; this cancels placement and the repair/sell tool. Click it again to cancel.
- Left-click the map to fire; an invalid tile keeps aiming.
- Right-click or Esc cancels.

DELIVERABLES
- Frames at 1440x900 and 1920x1080 over the battlefield: 3 buttons in mixed states, Airstrike aiming at a valid tile, Paratrooper Drop at an invalid tile, a Bushfire Front active zone.
- Component sheet: power-button states, the aim ellipse for every kind, the targeting banner.
```

---

## Prompt 8: Placement, repair and sell modes

```
CONTEXT: Frontline Command is an original browser RTS on an isometric 64x32 px tile grid at zoom 1 (zoom range 0.5x–2x). Reuse the Frontline Command design system from Prompt 0 in this project.

Design the three cursor tool modes: structure placement, repair and sell.

PLAYER GOAL
Know which mode you are in, where a building can go and why not, and what a click will do.

MODE INDICATOR
Fix: today a long 11 px single line sits top-left and is easy to miss. Design a prominent mode chip with key chips. Current copy, which you may rephrase:
- "Placing structure — left-click to build, right-click / Esc to cancel" (Shift+left-click builds and keeps placing). Suggested: "Placing War Factory — click to build · Shift+click keep placing · Right-click / Esc cancel".
- "Repair mode — click a damaged structure to start/stop repairs, right-click / Esc to exit"
- "Sell mode — click a structure to sell it, right-click / Esc to exit"
Cursors today: crosshair while placing; pointer or not-allowed in repair/sell.

PLACEMENT GHOST
- Build zone: within 8 tiles of your Construction Yard, or within the adjacency radius of your other structures; Border Checkpoints extend territory by 10 tiles.
  - Today the zone is a 7% green tint over explored tiles, which is barely visible, with a dashed boundary. Improve both.
- Footprint (2x2, 3x2 or 3x3): per-tile free or blocked colouring, and a valid or invalid outline.
- Fix: only flat tiles are shown today. Preview the building's silhouette at its real height.
- Failure reason: today small red canvas text that can go off-screen or under the HUD. Make it a readable label that stays on screen. All reasons: "Too far from base", "Blocked terrain", "Overlaps a structure", "Blocked by units", "Out of bounds", "Must be placed on open water", "Insufficient funds", "Missing prerequisites", "Requires Construction Yard", "Needs an idle MCV inside the footprint", "Match is over", "Not buildable".
- Cost readout, e.g. "War Factory $2,000".

REPAIR / SELL HOVER
- Dashed highlight and a label:
  - repair valid: "Repair" / "Stop repair"
  - repair invalid: "Full health" / "Under construction"
  - sell: "Sell +$1000" (50% refund scaled by health) or "Cancel +$2000" (a foundation, full refund)
- Repair costs credits. Structures being repaired show a pulsing repair icon. The tool stays active after a click.
- [optional idea, needs new code] Confirm before selling an expensive structure.

COLOURS
Today: repair #4ade80, sell #fbbf24, invalid #f87171, placement free/blocked green/red. Make them distinct from slot green/yellow and from selection green, and give each mode an icon.

STATES
- Placing valid.
- Placing invalid: at least 4 different reasons.
- Naval Yard on water.
- Repair hover: valid, full health, under construction.
- Actively repairing.
- Sell hover; cancel a foundation.
- Mode exited with Esc.

DELIVERABLES
- Frames at 1440x900 and 1920x1080: placing valid, placing invalid ("Too far from base"), repair hover, sell hover.
- Close-up sheet of ghost tiles, labels, cursors and mode chips, with exact sizes at zoom 1 and scaling rules.
```

---

## Prompt 9: Alerts, banners and pre-game status screens

```
CONTEXT: Frontline Command is an original browser RTS with lockstep multiplayer (relay server) and offline skirmish. Reuse the Frontline Command design system from Prompt 0 in this project.

Design the in-match alert system and the full-screen status cards shown before or instead of a match.

PURPOSE
Report urgent events without blocking the battlefield, and explain fatal states with a clear next action.

IN-MATCH ALERTS
Today these cues are synthesized sounds only: "ack" blips on orders, a construction-complete arpeggio, low-power sweeps and an under-attack klaxon. The only visual cue is sidebar text for low power. The visuals below are [needs new code] unless noted.
- "Under attack": the klaxon fires when ANY own unit or structure loses HP, throttled to once per 9 s. Show a banner, a minimap ping and a "Jump" action (hotkey proposal [needs new code]).
- "Construction complete: War Factory".
- "Low power — production and construction at half speed, radar offline. Build Power Plants." Persistent while low, with an action that opens the Power Plant build tile.
- [optional idea] "Superweapon ready: Orbital Lance".
- Network waiting banner (exists today): multiplayer only, shown after a 600 ms stall. Copy "Waiting for Alice, Bob…" (1–7 names) or, before the relay names anyone, "Waiting for commanders…". Suppressed when the connection is lost or the match is finished. Never shown in skirmish.
- Desync banner (exists today): persistent, no explanation, no action, details only in the console. Copy "Desync detected at tick 1234 — simulations have diverged".
  - Add a plain-language explanation and the actions "Return to lobby" and "Copy report". [needs new code]
- [needs new code] In-game connection/ping indicator. There is none today.

FULL-SCREEN STATUS CARDS (route gate)
Today: a black screen with plain mono text and developer-style cards. Replace them with branded cards.
- Loading: "Establishing battlefield uplink…", then "Deploying battlefield…", with branded progress.
- "Skirmish ended" (warning): "This skirmish is no longer available in this tab. Start a new one from the skirmish setup." Action "New skirmish →".
- "Connection lost" (danger): "There is no live connection to match K7QXM. This happens after a page reload or when the relay link drops; rejoining a running match is not supported."
  - If a stored session exists, show a friendly roster: "Slot 1: Alice — Germany (you)", "Slot 2: Bob — Russia".
  - Move "Seed 2846193021" into a collapsed "Technical details".
- "Match mismatch" (warning): "The link's seed does not match the running match. Return to the lobby and use the link it gives you."
- "Not in this match" (warning): "This connection is not one of the players in match K7QXM."
- Every card ends with "Return to lobby".
- In-match "Connection lost" overlay (multiplayer, before the match finishes): "The link to the relay server dropped. Rejoining a running match is not supported." Action "Return to lobby".

RULES
- Priority: fatal > desync > under attack > low power > waiting > info.
- At most 3 visible toasts.
- Auto-dismiss timings.
- Placement must avoid the centre of the play area and the HUD.
- Every alert pairs an icon with text, never colour only.
- Define a visual pairing for each existing sound cue.

DELIVERABLES
- Frames at 1440x900 and 1920x1080: battlefield with under-attack and low-power alerts plus a minimap ping; waiting for players; desync; each status card; the loading sequence.
- Component sheet of alert variants.
```

---

## Prompt 10: Victory / Defeat / Draw and scoreboard

```
CONTEXT: Frontline Command is an original browser RTS (1–8 players, multiplayer or skirmish). Reuse the Frontline Command design system from Prompt 0 in this project (slot glyphs, data table).

Design the end-of-match results and the scoreboard.

PLAYER GOAL
Read the outcome instantly, see who did what, and take the next step.

OUTCOMES
Fix: today the outcomes differ only by text colour, Draw uses the same rose as Defeat, and the overlay covers only the canvas while the sidebar stays live. Cover the full screen, or deliberately dim the HUD.
- "Victory": "All enemy forces have been eliminated."
- "Defeat" (match over, a winner exists): "Alice controls the battlefield." (winner name up to 24 chars)
- "Draw": "No commander survived." Give it its own neutral treatment.
- Mid-match "Defeat" while others play on: "Your forces have been destroyed. You can keep watching or leave the match." Actions "Keep watching" (dismisses until the match ends) and "Return to lobby". The scoreboard is already available here.
- Finished actions: "Return to lobby" and "View battlefield". "View battlefield" hides the results, and a "Show results" pill reopens them.
- Skirmish: add "New skirmish" (→ /skirmish). Today only the lobby is offered. [optional idea, needs new code] "Rematch".
- Original abstract hero treatment per outcome.

SCOREBOARD
Fix: today it is 9 dense plain-text columns with abbreviated headers.
- Caption: "Match length 24:37" (range 0:00–60:00+).
- Columns with full names and tooltips:
  - Commander
  - Units built: "Units produced (starting forces excluded)"
  - Units lost: "Own units destroyed"
  - Kills: "Enemy units destroyed"
  - Buildings built: "Structures placed"
  - Buildings lost: "Own structures destroyed (selling does not count)"
  - Buildings razed: "Enemy structures destroyed"
  - Harvested: "Credits earned from ore", e.g. "$12,345"
  - Territory: "Peak share of the land controlled (now in brackets)", e.g. "38% (21%)"
- Commander cell: slot colour and glyph, name, nation, and the tags "you", "winner", "defeated".
- Highlight the best value per column: lowest for the "lost" columns, highest otherwise, and only when there is more than 1 row. Tint the local player's row.
- Consider grouping the columns (Army / Base / Economy).
- [needs new code] Graphs over time. The data is not recorded today.
- Ranges: 1–8 rows; units 0–300; buildings 0–60; harvested $0–$200,000; territory 0–100%.

DELIVERABLES
- Frames at 1440x900 and 1920x1080: Victory (4 players), Defeat (8 players, longest names), Draw, mid-match defeat, results dismissed with the "Show results" pill.
- Table spec: column widths, tabular numbers, highlight, sticky first column, horizontal-scroll fallback.
```

---

## Prompt 11: Battlefield visual language (canvas style sheet)

```
CONTEXT: Frontline Command is an original browser RTS. Reuse the Frontline Command design system from Prompt 0 in this project (slot colours, glyphs and patterns, semantic colours). Original art direction only: no look-alikes of Command & Conquer or any other RTS.

Create a BATTLEFIELD STYLE SHEET for the isometric renderer. This is a spec sheet, not a UI screen.

ART DIRECTION (overrides any flat-graphics assumption)
- Real-world look: aerial-photo terrain, realistic facilities and military hardware, sun from the top-left, soft cast shadows bottom-right, material texture. See REAL-WORLD LOOK in Prompt 0.
- Deliver the battlefield as a SPRITE/TEXTURE set:
  - Pre-rendered terrain tile textures with blend/transition tiles (grass, grass variants, dirt, rock, water, deep water, river, ford, beach, ore low/mid/high).
  - A sprite for each structure at its footprint: Construction Yard 3x3, Power Plant 2x2, Barracks 2x2, Ore Refinery 3x2, War Factory 3x3, Radar Dome 2x2, Airfield 3x2, Naval Yard 3x3, Tech Center 2x2, Superweapon Site 3x3, Oil Derrick 2x2, Field Hospital 3x2, Radar Tower 2x2, Border Checkpoint 2x2. Each needs build-in-progress, damaged and destroyed states.
  - 8-direction unit sprites, with team colour on separable masks.
  - Effect sprite sheets: muzzle flash, tracer, explosion, smoke.
- Keep the primitive Canvas 2D fallback only for overlays: selection, HP bars, order lines, territory borders, fog, aim circles.

TECHNICAL CONSTRAINTS
- Plain Canvas 2D API.
  - Today everything is flat polygons, ellipses, lines and bold ui-monospace text with a drop shadow. There are no sprites or textures.
  - Designs must be reproducible with paths, arcs, gradients, dashes and alpha. If you propose bitmap art, also give a primitive fallback.
- Geometry:
  - Isometric tile 64x32 px at zoom 1. Grid corner (tx,ty) maps to world x=(tx-ty)*32, y=(tx+ty)*16.
  - Zoom 0.5x–2x. Maps are 64x64 (Random Skirmish) or 128x128 tiles. Off-map is #000.
  - Give every size at zoom 1 plus its zoom scaling rule.
- Performance: thousands of tiles, about 20–150 units per player, up to 8 players. No heavy per-frame effects.
- Timing: the simulation runs at 20 Hz and the renderer interpolates. The renderer is presentation only and never feeds back into the deterministic simulation.
- Current draw order: clear → terrain → ore glints → territory → fog (mist, mist edge, shroud edge, shroud) → order lines → depth-sorted ground units and structures (sort key x+y), including remembered structures → air units → shots → power zones → placement ghost → power aim → rally points → click markers → drag box.

LAYERS (current values; improve them and fix the pain points)
1. Terrain:
   - Current colours: grass #3d6a33/#43703a/#39632f (per-tile hash), rock #6d655b (1 in 4 #5a534a), water #1d4c78 (1 in 8 deep #183f66), beach #c9b27c/#d4bf8a, river #2a6390/#245a84, ford #5f8ea6. No outlines, elevation or transitions.
   - Fix: hard colour steps (add shore and edge treatment); grass variants too similar; rock vs beach vs low ore too close; rock not read as impassable; weak ford vs river contrast; map edge looks like shroud.
2. Ore:
   - Amount per tile <35 #9c8530, 35–59 #c09f37, >=60 #e0bd4a, plus one static glint rgba(255,244,190,0.55) per tile. Mined-out tiles revert to normal terrain.
   - Fix: it looks like paint. Give it a deposit or crystal read with 3 clear richness steps.
3. Fog:
   - Shroud #000 over unexplored tiles. Mist rgba(60,64,72,0.62) over explored tiles. One-tile soft edges: mist edge 0.22, shroud edge rgba(0,0,0,0.38).
   - Enemy units are hidden under fog. Enemy structures are remembered from the last sighting and drawn at 65% alpha with no overlays. They are forgotten when their footprint is seen again without them.
   - Fix: jagged per-tile staircase edges; shroud identical to off-map; remembered structures confusable with live ones. Design a distinct "last seen" treatment.
4. Territory:
   - Slot-colour tint at 10% plus a border at 90% alpha, about 0.09 tile wide, along tile edges where ownership changes.
   - Fix: noisy staircase border, tint invisible on grass, collisions between green/yellow slots and selection/rally. Include the slot pattern backup.
5. Structures:
   - Extruded boxes on #3a3d40 pads. Faces shade(slot, 0.45/0.65/0.95). Heights by role: construction 30, power 26, production 22, refinery 20, support 34, superweapon 40, tech 28.
   - Initials on the roof, hidden below zoom 0.7.
   - Set: Construction Yard 3x3, Power Plant 2x2, Barracks 2x2, Ore Refinery 3x2, War Factory 3x3, Radar Dome 2x2, Airfield 3x2, Naval Yard 3x3, Tech Center 2x2, Superweapon Site 3x3. Neutral: Oil Derrick 2x2, Field Hospital 3x2, Radar Tower 2x2, Border Checkpoint 2x2.
   - Fix: cubes are identified only by initials, which collide (Radar Dome RD vs Radar Tower RT; Airfield "AI"), and neutral grey #9ca3af looks unpowered. Design a distinct simple silhouette per structure in Slot 1 blue, plus a neutral style.
   - States:
     - under construction (today: 70% alpha, yellow scaffold stripes, reduced height, yellow progress bar)
     - complete; damaged; selected (corner brackets); repairing (pulsing icon)
     - being captured (progress ring in the capturer colour)
     - remembered in fog
     - [needs new code] producing; low power/offline
6. Units:
   - About 8–26 px at zoom 1, 8 facings. Aircraft are lifted 22 px above a ground shadow and drawn on top.
   - Set: Rifleman, Rocket Trooper, Engineer, Recon Buggy, Light Tank, Heavy Tank, Artillery, Harvester (cargo fill), Mobile Construction Vehicle, Attack Helicopter, Gunboat, Destroyer, Transport Hovercraft. Exclusives: Talon VTOL, Bastion Tank, Jade Guard, Dingo Raider, Highland Ranger, Raijin Walker, River Monitor, Volna Rocket Battery.
   - Units inside transports are not drawn.
   - Fix: tanks, artillery and buggy are identical rectangles; infantry are identical 8 px circles (Engineer only lacks the gun line); facing reads only from a short barrel. Show each unit at zoom 0.5, 1 and 2.
7. Overlays:
   - selection brackets (fix the green collision)
   - HP bar: >50% / >25% / otherwise; shown when selected, damaged, tool-hovered or repairing
   - veterancy chevrons: Veteran 1 silver, Elite 2 gold
   - control-group digit: own units only, hidden below zoom 0.6
   - Fix: the chevrons and group digit collide. Define the vertical stack of build bar / HP bar / capture ring above structures.
8. Combat effects:
   - Today every weapon draws one tracer rgba(255,226,138,0.85), a muzzle flash and an impact dot for 1 tick. A hidden shooter shows the impact only; a hidden target shows no impact.
   - [needs new code] Per-weapon effects (rifle, rocket, cannon, artillery shell, naval gun, air-to-ground), explosions, unit death and building destruction, all cheap to draw.
9. Order feedback:
   - Move path: dashed rgba(134,239,172,0.55), 1 px. Attack line: dashed rgba(248,113,113,0.7), 1 px, explicit attack orders only.
   - Fix: a fan of overlapping lines with many units selected; nearly invisible at zoom 0.5. Add waypoint endpoint markers.
   - Rally: yellow dashed line, flag pole and slot-colour pennant; shown only while the producer is selected. Fix the yellow collision.
   - Click markers: a shrinking diamond over 650 ms. Move #86efac, attack #f87171, load/capture #38bdf8, rally/build #facc15, repair #4ade80, sell #fbbf24, power #f472b6. Give each a distinct shape or icon, not only colour.
10. Drag box:
    - Today an axis-aligned rgba(134,239,172,0.08) fill with a 1 px stroke.
    - Restyle it. [needs new code] A live "12 units" count.
11. Power circles: the final colours from the support-powers prompt.

DELIVERABLES
One style-sheet board with:
- terrain swatch grid with transitions
- ore richness strip
- fog states
- territory samples for all 8 slots
- every structure silhouette in Slot 1 blue and neutral
- every unit at 3 zoom levels and 2 facings
- overlay stack examples
- effect frames
- the marker set
- a final palette table (name, hex/rgba, line width, dash pattern, size at zoom 1, scaling rule, zoom-hide threshold)
- one composed 1920x1080 battlefield mock
```

---

## Prompt 12: Minimap (radar)

```
CONTEXT: Frontline Command is an original browser RTS. Reuse the Frontline Command design system from Prompt 0 and the battlefield style sheet from Prompt 11 in this project, if present.

Design the minimap (radar) component of the HUD.

PLAYER GOAL
See the whole map at a glance and jump the camera by clicking.

TECHNICAL FACTS
- Drawn on a canvas every 250 ms and immediately on drag.
- The map is an isometric diamond inside a 2:1 box (e.g. 256x128), about 284 px wide in today's sidebar.
  - Fix: the corners are empty. Use them or propose a better frame.
- Terrain on explored tiles only: grass #43703a, rock #6d655b, water #1d4c78, ore #c09f37, beach #c9b27c, river #2a6390, ford #5f8ea6. Unexplored tiles are transparent. Mist rgba(60,64,72,0.62).
- Territory border tiles in the slot colour (add the slot pattern backup).
- Own structures are filled footprints. Enemy structures are drawn from last-seen memory.
- Unit dots: radius 1.6–3 px with a black outline. Same-colour dots blend over your base; fix this.
- Camera viewport: today a white axis-aligned 1 px rectangle. Consider a projected shape.
- Radar requires a completed, powered Radar Dome ($1,000) or a captured neutral Radar Tower ("Neutral. Capture with an Engineer for wide vision (14 tiles) and a radar minimap.").

STATES
- Online: pointer cursor; click or drag centres the camera.
- Offline, no radar: "Radar offline" + "Build a Radar Dome". Today it shows scanlines and text with no call to action, and clicks are ignored (not-allowed cursor). Add an action that opens the Radar Dome build tile.
- Offline, low power: "Radar offline" + "Low power — build Power Plants" (urgent style; today pulsing rose).
- [needs new code] Pings: under attack, enemy superweapon launch, power fired, and optionally construction complete.
- Player legend below: glyph, name and nation; defeated players struck through; up to 8 entries.

DELIVERABLES
- Component frames at HUD width and at 1.5x for 2560-wide screens: online with 4 players on a 128x128 map, online with 8 players on Random Skirmish, offline with no radar, offline with low power, and an attack ping.
- Exact sizes, colours and stroke widths for the canvas drawing.
```

---

## Prompt 13: Handoff spec (Next.js App Router + Tailwind v4 + Canvas 2D)

```
CONTEXT: Frontline Command is an original browser RTS. Produce an implementation handoff for everything designed in this project (Prompts 0–12).

STACK AND RULES
- Next.js App Router, TypeScript, Tailwind CSS v4 (CSS-first @theme), Geist and Geist Mono via next/font.
- The battlefield and minimap use the plain Canvas 2D API, not CSS.
- The game engine is pure TypeScript and deterministic. React holds only the lobby, setup and HUD. The HUD is throttled to 250 ms; unit positions, HP and ticks never enter React state. Renderer styling must never feed back into the simulation.

DELIVER
1. Design tokens as a Tailwind v4 @theme block (CSS variables):
   - colours: surfaces, text, semantic, ping and health tones
   - the 8 slot colours (#3b82f6, #ef4444, #22c55e, #eab308, #a855f7, #f97316, #14b8a6, #ec4899) and neutral #9ca3af
   - the 8 nation colours
   - fonts, type scale, spacing, radii, borders, glows, z-index layers, motion
   Note every value changed from the current palette, and why.
2. globals.css fixes:
   - set Geist as the body font (it currently falls back to Arial)
   - remove the leftover create-next-app light/dark --background variables
   - keep or replace the #05080c 32 px grid background
3. Component spec table, for every component in Prompt 0: variants, states, exact Tailwind class strings per state, ARIA roles and labels, and keyboard behaviour (radio groups with arrow keys, focus-visible rings).
4. Layout spec for each screen: Home, Lobby pre-room, Room view, Country Browser, Skirmish setup, In-game HUD, Support powers, Tool modes, Alerts and status cards, Results and scoreboard, Minimap. For each give:
   - the grid/flex structure in Tailwind classes
   - breakpoints for <1024, 1280, 1440, 1920 and 2560
   - which regions update on the 250 ms HUD tick
   - all copy strings
5. Canvas spec: a table of every drawn element (terrain, ore, fog, territory, structures, units, overlays, effects, order lines, rally, markers, placement ghost, power circles, drag box, minimap). For each give:
   - colour as hex/rgba, alpha, line width, dash
   - size at zoom 1 and its scaling formula over 0.5–2
   - draw order and the zoom threshold below which it is hidden
   Use world units based on the 64x32 tile. Output it as a TypeScript constant-object outline (names and values) for the existing colors.ts.
6. Icon inventory with names and SVG sizes, and specs for the slot shape glyphs and territory patterns.
7. A consolidated list of every [needs new code] and [optional idea] item across the prompts, with one line of behaviour each, kept separate from what can ship as pure styling.
8. Accessibility checklist with contrast ratios for every text/background pair used.
```
