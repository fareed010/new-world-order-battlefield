# Loop 6: buildings

Owns: `game3d/structures/`.

Model every structure in `src/config/structures.ts` (base buildings, defences, neutral tech buildings and
superweapon sites) at its real footprint, with realistic industrial and military architecture: concrete, corrugated
steel, glass, pipes, catwalks, vents, fences, floodlights, antennas, painted ground pads, signage without real brands.
Nation colour on flags and trim. They must look right from above and when driving past at eye level.

Animate: construction with scaffolding and a rising build line from `constructionProgress`, turning radar dishes,
smoking stacks, pumping derricks, opening factory doors while producing, turrets that track, night lights that go
out on `lowPower`, damage states with fire and smoke anchor points, and collapse. Remembered enemy buildings in fog use
their last-seen state from `FogMemory`. Foundations meet sloping ground with a skirt, never floating.

Instanced or merged per type. Export muzzle positions for defences. Screenshots: line-up, a full base from command
view, and an eye-level street view between buildings.
