# Loops 101-104: a main menu, not a web page

The owner's words: "the homepage is not looking like a game, it is more looking like a website". They are right: it has a nav bar, a
headline with a ticked feature list, two form buttons, tabs, cards and 2,000 px of scrolling. Replace it with the main menu
of a AAA military game. Test for every decision: would a person glancing at a screenshot say "that is a game"?

## The screen (fixed direction)

- **Full screen, never scrolls**, on desktop and phone. No top nav bar, footer, tab bar or text columns on Home.
- **Live 3D background from the game's own modules:** the chosen nation's vehicles, crew and a helicopter at a forward base on real
  terrain, golden hour, dust and flags in the wind, engines idling, a slow drifting camera, distant flashes on the horizon. The hero
  vehicle fills the right half, close and low. Changing nation swaps vehicles, camouflage, emblem, landscape and light in one smooth camera move.
  Realistic, like the match itself; no cartoon look, no fake stock art.
- **Title:** a proper game logo for FRONTLINE COMMAND drawn in SVG or CSS with weight and texture, upper left.
- **Menu:** a vertical list of large words, lower left: `PLAY`, `CAMPAIGN`, `MULTIPLAYER`, `CUSTOM BATTLE`, `NATION`, `PROFILE`, `SETTINGS`. `PLAY` is
  much bigger, shows nation and battlefield beneath it, and starts a battle against the AI in one press. The focused item moves, lights up and
  makes a sound. Arrow keys, Enter, Esc, mouse, touch and gamepad all work. Key hints at the bottom edge.
- **Panels, not pages:** Campaign, Multiplayer (quick match, create, join by code, open matches), Nation and battlefield choice open as in-game panels over the scene;
  Esc goes back. Choosing a battlefield lifts the camera to the real Earth (`WarEarth`), and starting a battle falls from there or from
  the base without a cut. Existing routes and links keep working; `/play`, `/matches`, `/profile`, `/settings`, `/skirmish` stay reachable.
- **Corners:** upper right a small commander plate (insignia, call sign, driver rank) and connection light; lower right one mission card for the daily operation, and
  "Continue" when there is something to continue. Nothing else. Nation facts move into the Nation panel.
- **First visit:** a title moment, logo over the scene with "Press any key", which leads into the menu. Later visits go straight to the menu. The key press
  may offer sound, but audio still starts muted by default (a release rule).
- **Words:** short and in the game's voice. No marketing sentences, no ticks, no paragraphs on the first screen.

## Constraints

- Everything in `00-contract.md` holds. First paint in under 1.5 s on a normal connection: a still of the scene per nation (webp, under 180 KB each, captured from
  the engine) shows at once, and the live scene fades in over it when ready. Medium and low graphics, no WebGL2, and reduced motion keep the still.
- Only one 3D scene is alive at a time; graphics memory on Home stays under 450 MB at Retina scale; the scene pauses when hidden or covered. Preloading of the
  battle must still work, and pressing Play may not get slower than now (about 8.3 s at 20 Mbit/s to a usable battle).
- Accessible: a real `h1`, a `nav` with buttons and links, visible focus, screen reader names, contrast at least 4.5:1 over the brightest frame of the scene, 44 px targets, text that
  survives 200% zoom (there scrolling is allowed).
- Real nations only by their existing emblems and tone rules; no real unit insignia or brands.

## Loop 101: the scene (owns `src/app/menu/scene/`, `public/menu/`)
Build the live background as a framework-free module: `createMenuScene(canvas, { nation, quality, reducedMotion })` returning `setNation`, `setView('base' | 'globe')`,
`pause`, `resume`, `dispose`, `ready`. Reuse the game3d modules (terrain, units, structures, sky, fx) through the public contract, as `/dev3d` does. Capture the stills with a script. Compose each of
the five nations like a film poster: foreground hero, middle ground crew, background base and sky; keep the left third calm and dark enough for the menu.

## Loop 102: the menu (owns `src/app/menu/` except `scene/`, `src/app/(hub)/page.tsx`, `src/app/home/`)
Build logo, menu, panels, corners, title moment, keyboard and gamepad focus, sounds. Use a still until loop 101 lands. Remove home components that are no longer used, together with
their checks only when the thing they check is really gone; move checks that still matter.

## Loop 103: one game, every screen (owns `src/app/shell/`, other hub pages, results links, docs)
After 101 and 102: join them, make the camera moves and the fall into battle work, then give Matches, Profile, Settings, Skirmish and Lobby the same in-game frame: scene still behind a dark panel, big
title, `Esc` back, no website nav bar. Update the player guide and flows documents.

## Loop 104: glance test
Three critics see only screenshots and the running page, then a fixer resolves what they find.
