# The 3D picture

Earth, terrain, units, buildings, effects and weather, from the globe down to the driver's eyes. `/dev3d` is the workbench for it, and players never see that page.

## Sub-features

- `picture-views`: globe, command, third person, first person.
- `picture-parts`: each render module alone.
- `picture-fight`: a fight as players see it.

## How to get to it (user POV)

- In any battle: the four buttons "Globe", "Command", "Third person" and "First person".

## Driving it with shot

- **A fight.** `npm run shot -- '/dev3d?t=420&focus=fight&freeze=1' OUT.png`.
- **From a unit.** `npm run shot -- '/dev3d?view=third&t=120&freeze=1' OUT.png`, and `view=first`.
- **The globe.** `npm run shot -- '/skirmish?country=usa&mode=ffa' OUT.png --do='click:Start battle' --do=wait:15000 --do=click:Globe --do=wait:5000`.
- **One part.** Add `module=units`, and `scene=lineup` for its showcase.
- **Nations' own weapons.** Every battle has them; `arms=0` shows the common ones of before. A rocket fired at an M1A2 Abrams bursts short of it, and one of the two lamps on its turret goes dark. `npm run test:sound -- --arms` renders each of them and measures how far apart two nations sound.
- **FPV drones.** Off in every battle, so nothing flies by itself: `/dev3d?drones=1&staged=1` puts three teams of every nation at the base and sends them again and again (`nations=8&fog=0`: 24 drones in the air). Commanding them by mouse, by finger, by gamepad and in 2D: `npm run test:corners -- --only=drones,dronesTouch,dronesPad,dronesFlat --shots=DIR`; China's three, Russia's thread and the Field order about the first drone: `--only=dronesOwn`. Flying one by hand, with each way to lose it: `--only=pilot,pilotTouch,pilotPad` (`--flights=10` for more flights by the scripted hand, `--delay=1` for 50 ms on the line in place of 200), and without a browser `npx tsx 'src/app/play/[matchId]/game/__checks__/dronePilot.ts'`. What is said before a launch and to the hunted: `npx tsx 'src/app/play/[matchId]/game/__checks__/droneDesk.ts'`. Their rules: `npx tsx src/engine/__checks__/drones.ts` and `droneArrival.ts`.
- **A nation's special weapon or call for support.** `npm run shot -- '/dev3d?module=fx,terrain&scene=usa.orbital_lance' OUT.png --wait=1000`; the names are the nations and power ids in `src/app/arsenal/calls.ts`. A blow falls 0.4 s after the order.
- **Own missile batteries and launch sites.** `npm run shot -- '/dev3d?module=structures&scene=batteries' OUT.png` shows all five, `scene=batteryRuins` what is left of them, `scene=ownLaunches` the special weapon leaving its site.
- **Weak machines.** Add `quality=low`, and `motion=reduced`.
- **Before and after.** The same address with `freeze=1` on both versions; then `npm run test:fight -- --out=DIR` for size, trees, night and snow.

## Gotchas

- `freeze=1` makes two pictures comparable. Without it the battle runs on.
- Fog is on. `fog=0` is for looking, never for proving what a player sees.
- A mistyped parameter is an error with the list of valid values.
