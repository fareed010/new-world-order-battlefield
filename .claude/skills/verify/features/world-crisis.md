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
- **Give an order.** Add `--do=key:KeyZ --do=wait:4000`. The lit step changes, or a flight starts.
- **Another chair.** Click its name before "Play", for example `--do='click:Navy'`. The cards at the bottom are that chair's.
- **A late moment of a war, at once.** `npm run shot -- '/dev3d?theatre=gulf&war=1&t=300' OUT.png`; `&side=1` is the other side, `&staged=1` shows flights.
- **Several people.** `npm run test:crisis -- --shots=DIR`.

## Gotchas

- Both sides read `sim.theatreView(side)`. A hidden launcher on the picture is a bug, whoever drew it.
- "PLAY" and "PLAY WITH PEOPLE" both start with the same word. `click:` takes the exact name first, then the first that starts so.
