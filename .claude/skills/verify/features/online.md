# Online rooms

Several people in one match, through the relay.

## Sub-features

- `online-room`: create or join a room, take a seat, get ready.
- `online-play`: everybody sees the same battle.
- `online-break`: a reload, a cut line or a player who leaves does not stop the others.
- `online-talk`: alliances, chat and mute.
- `online-friends`: names, the invite, a message in the room, and playing again with the same people.

## How to get to it (user POV)

- "Multiplayer" in the menu, `/lobby`, or an invite link `/join/CODE`.

## Driving it with the browser tests

- **A 3D match between two people and the AI.** `npm run test:online3d -- --shots=DIR`. It ends with `PASS` and the number of hashes compared.
- **Two friends in one room.** `npm run test:friends -- --shots=DIR`; `--only=names,copy,talk,again` for some of its parts.
- **The public site, after a deploy.** `npm run test:live -- --shots=DIR`.
- **World Crisis with three people.** `npm run test:crisis -- --shots=DIR`.
- **The page alone.** `npm run shot -- /lobby OUT.png`. "Create room" and "Join room" are there.
- **By hand.** Start `npm run server`, then open two browsers.

## Gotchas

- The browser tests start a relay of their own on a free port, so a running one does not disturb them.
- `shot` has one browser, so it cannot prove that two people see the same.
- A changed message needs a higher `PROTOCOL_VERSION`; the page and the relay must then be deployed together.
