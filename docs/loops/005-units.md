# Loop 5: unit models

Owns: `game3d/units/`.

Model every unit in `src/config/units.ts` plus every country's unique unit in `src/config/countries.ts`. Build them in
code from detailed geometry (bevels, road wheels, tracks, barrels, hatches, antennas, stowage), with proportions taken
from real modern equipment of that class. No toy boxes. PBR materials with procedural camouflage, panel lines, dirt
and wear; camouflage follows the nation's climate, and the player's colour appears as clear markings and a
marking light, so sides are readable at a distance.

Animate from sim state: hull follows terrain slope, smooth turning between the eight facings, turret tracks
`lastFireTargetId`, barrel recoil on `lastFireTick`, rolling tracks and wheels, suspension sway, helicopter rotors
and banking, ship bob and wake anchor points, and infantry with a proper walk, idle, aim and fire cycle. Damage shows at
under 50% and 25% hp. Instanced, with three levels of detail; 300 units on screen at 60 fps.

Export for each type: muzzle positions, first-person eye position (hatch, cockpit, bridge, helmet), third-person boom
length, and whether it has a turret. Later loops depend on these.

Screenshots: a line-up of all types at three-quarter view, close-ups of each, and a 200-unit formation.
