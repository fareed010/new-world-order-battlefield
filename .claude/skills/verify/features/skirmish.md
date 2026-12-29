# Skirmish and campaign

A battle against the computer, in this browser alone.

## Sub-features

- `skirmish-setup`: nation, battlefield, opponents, weather.
- `skirmish-build`: Field orders lead from the first building to the first attack.
- `skirmish-ride`: drive a unit in third or first person.
- `skirmish-end`: victory or defeat, and the results.

## How to get to it (user POV)

- "Quick battle" or "Campaign" in the menu.
- `/skirmish`, then "Start battle".

## Driving it with shot

- **Start.** `npm run shot -- '/skirmish?country=usa&mode=ffa' OUT.png --do='click:Start battle' --do=wait:15000 --do='see:Build a Power Plant'`. The base is seen from above, and Field orders name the first building.
- **Build.** Add `--do=key:KeyZ`, and `--eval='window.__game.sim.state.tick'` to see the match run on. A click on an own finished factory opens the same cards on its tab.
- **Ride.** Add `--do=key:KeyV --do=wait:3000 --do=hold:KeyW:3000`. The camera is behind the vehicle, and it has moved.
- **Start, end and small screens.** `npm run test:corners`. The campaign: `npm run standin -- --campaign`.

## Gotchas

- Loading takes up to 15 seconds the first time after a code change.
- With no Radar Dome the minimap says it is offline. That is a rule.
