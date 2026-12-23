# Loops 105-108: the battle screen speaks the menu's language

The main menu now looks like a game. The battle screen still has teal outlines, thin-bordered boxes and web-app type. Restyle
everything drawn over the battle, so the drop from menu to battle feels like one game. The world stays the hero: every panel must earn its pixels.

## Direction
- **Same family as the menu:** the menu's condensed display face for labels, numbers and titles; slanted dark plates; one amber for the choice and the next step;
  warm white text. Nation colour only for ownership, red only for danger and enemies, green only for health and "ready". Teal goes.
- **Not a copy of the menu:** battle needs glances of a fifth of a second. Money, power, health, ammunition and cooldowns read first; words second. Digits keep a fixed width so they
  do not jitter. Text is 12 px or larger, contrast at least 4.5:1 over snow, desert at noon and night.
- **Less of it:** command view keeps money and power, the objective, the build deck, orders for the selection, the minimap and a small system cluster. Riding keeps compass, crosshair, health, ability, squad
  and minimap, with as little frame as possible. Merge, shorten or fold what repeats. Every action that exists today stays reachable by key, mouse and touch.
- **Feel:** a press answers within 100 ms (light, small shift, sound that already exists). Money ticks, "ready" flashes once, damage is felt at the edge of the screen. Reduced motion keeps
  the information without the movement.
- **Whole journey:** loading, start, command, ride, pause and controls card, players and diplomacy, chat, alerts, results with medals, disconnect and error states.

## Constraints
- `00-contract.md` holds. Presentation only: no change to `src/engine`, `src/shared`, `server` or to what a command does; no protocol or sim version change.
- HUD data keeps its throttled path; nothing per-frame goes into React state. No blur filters over the live canvas. Frame rate in `test:long` may not fall.
- Existing checks encode real past faults (hit areas, role gates, notices, pointer modes). Keep what each protects; change a check only where it reads a class or word that moved.
- Hotkeys, screen reader names, focus order, 44 px touch targets, left-handed and safe-area layouts keep working. Sizes to judge: 1440x810, 1920x1080, 1024x768, 390x844, 844x390.
- The 2D fallback uses the same HUD and must look right too.
- Player guide words follow the screen when they change.

## Loop 105: the kit (one agent)
Own `hud/ui.tsx`, a new `hud/hud.css`, colour and type tokens, and prove them on the command view: `WideHud`, `ResourceBar`, `CommandBar`, `BuildDeck`, `TopActions`, `ViewSwitch`, `MinimapPanel`.
Share tokens with the menu instead of copying values. Leave a short "how to build a HUD part" note at the top of `hud.css`. Add a check that fails when a HUD file brings back the old look (teal or the old accent, rounded web corners, raw hex
colours outside the tokens); list files not yet converted in it, and that list must be empty after loop 107.

## Loop 106: riding and touch
Own `RideHud`, `RideOrders`, `RideBuild`, `RideMap`, `TouchDrive`, `PhoneDock`, `BuildSheet`, `HoldButton`, `PowerRail`, `SuperweaponTimers`, `OperationGoal`, `FieldOrders`, and what the 3D view draws in the DOM or on its overlay: compass, crosshair, range, labels, bars.

## Loop 107: everything around the fight
Own `loading/`, `PlayClient`, `ControlsCard`, `PlayersDrawer`, `CommsStrip`, `TeammateList`, `RoleBadges`, `SpendLog`, `NoticeSlot`, `AlertSlot`, `OfferPins`, `ResultsOverlay`, `MatchStats`, `MatchHighlights`, `ServiceAwards`, `SkirmishEnded`, `HudErrorBoundary`. Also finish
the online room's "All details" view, its pop-up messages and its sound button. `GameCanvas.tsx` is shared by 106 and 107: small edits, committed at once.

## Loop 108: judge and fix
Critics look at the running game; one fixer resolves every blocker and major.
