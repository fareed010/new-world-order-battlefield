# Loop 8: sky, light, weapons and explosions

Owns: `game3d/fx/`, `game3d/sky/`.

Sky: physically based sky and sun with time of day, matching image-based light, cascaded or camera-fitted soft
shadows that stay sharp near the camera in first person and stable from above, distance haze, drifting clouds and
cloud shadows, filmic tone mapping, restrained bloom, ambient occlusion at high quality only.

Effects, driven by the same events the 2D renderer uses (`ShotFx`, `DeathFx`, `StrikeFx`, `CompleteFx`, `IncomeFx`,
`PowerZone`, `PowerEvent` and markers in `game/renderer.ts`): muzzle flash with light, tracers, tank shells with trails, missiles
with smoke that curve, artillery arcs, dust, sparks, water splashes, layered explosions (flash, fireball, smoke
column, debris, shockwave), scorch decals, burning wrecks that fade, track marks, dust behind vehicles, wakes, and
rotor wash. Each superweapon and support power gets its own spectacular effect; read `src/config` for the list. Pooled
GPU particles: 20,000 alive at 60 fps, no allocation per frame. Reduced motion removes shake, flash and travel.

Screenshots: a timed sequence of a tank shot, an explosion, each superweapon, and dawn, noon and dusk.
