# World Crisis

Two cabinets fight a war on real geography. A person or a bot holds each chair.

## Sub-features

- `crisis-choose`: side and chair.
- `crisis-act`: the lit step, the cards of the chair, a place on the map.
- `crisis-talk`: words to the own side only.
- `crisis-people`: several people, late joining, bots that take over.

## How to get to it (user POV)

- "World Crisis" in the menu, or `/#crisis`. "Play" is alone with bots, "Play with people" finds a room, "Friends" makes one.

## Driving it with shot

- **Alone.** `npm run shot -- '/#crisis' OUT.png --do=click:Play --do=wait:25000 --do='see:Will of Iran'`. The war map is there, with a lit step at the bottom.
- **The real crisis.** `npm run shot -- '/#crisis' OUT.png --do='click:The real crisis' --do='see:As of'`: each line with its source, and the day it was checked. Look at a phone too: the chairs and Play stay on the first screen.
- **Give an order.** Add `--do=key:KeyZ --do=wait:4000`. The lit step changes, or a flight starts.
- **What a step means.** The gold ring on the war map is where it goes. After `key:KeyZ` with `wait:400` the row of the chair's name says what was done ("Sent: ..."); on a phone on its side it stands over the step. `window.__game.crisis.nextPlace` and `.hud().answer` read both.
- **A mark of the war map.** A mouse on a base, a flag or a badge shows its plate. On a phone the first tap shows it, the second goes there.
- **Names on the cards.** `npm run test:corners -- --only=cards --shots=DIR`: all eight chairs of both sides at four sizes, each weapon with the name its side has for it and nothing cut.
- **FPV drones.** Off until every new battle has them: `npm run test:corners -- --only=dronesCrisis --shots=DIR` sends one from the list of the Ground Forces and flies one by hand, from both sides. How the bots fare with them: `npm run crisis -- --drones`.
- **An upright phone.** `npm run test:corners -- --only=upright --shots=DIR`: the sea is free of the HUD in three chairs, and View opens the four views.
- **What is uncovered.** In the Defence chair the list "Bases" is `.hud().panel.rows` after `window.__game.crisis.setPanel('bases')`: note and buttons of each base.
- **Asking for help.** `--do=key:KeyB` opens the cabinet: each button names a place. `key:KeyI` opens the talk board: `window.__game.crisis.hud().mark` is the place it says, `.nextPlace` the ring, and the message goes to the same tile.
- **A loss.** One red row (`.hud().reports`, `loss`), and no banner: `.hud().banner` is for a war aim that was reached.
- **Another chair.** Click its name before "Play", for example `--do='click:Navy'`. The cards at the bottom are that chair's.
- **A late moment of a war, at once.** `npm run shot -- '/dev3d?theatre=gulf&war=1&t=300' OUT.png`; `&side=1` is the other side, `&staged=1` shows flights.
- **Several people.** `npm run test:crisis -- --shots=DIR`.

## Gotchas

- Both sides read `sim.theatreView(side)`. A hidden launcher on the picture is a bug, whoever drew it.
- "PLAY" and "PLAY WITH PEOPLE" both start with the same word. `click:` takes the exact name first, then the first that starts so.
