# Loop 7: driving a unit, in the deterministic engine

Owns: `src/engine/`, `src/shared/`, `server/`, and their checks.

Add commands so a player can drive one of their units, as lockstep commands with integers only:
- `DRIVE { unitId, heading (0..255, clockwise from east) | null, throttle (-1 | 0 | 1) }`: held state; the unit moves
  along the heading every tick at its own speed (reverse at half speed) and slides along obstacles, using an integer
  sine table. The same passability, footprint, naval and air rules as ordinary movement; no pushing through walls.
- `FIRE_AT { unitId, x, y (subtiles) | targetId | null }`: held trigger; fires whenever the weapon is ready at the hostile
  nearest the aim line within weapon range, or at the aimed ground point (splash weapons do their splash). Existing
  hostility, armour, target layer and fog rules all apply: aiming cannot hit or reveal what the player cannot see.
- `RELEASE_UNIT { unitId }`: back to idle guard.
A driven unit takes no auto orders and no group orders; it is released on death, boarding, capture, the seat
leaving, or role loss. One driven unit per seat. Role and ownership gates apply as for MOVE. `Entity.facing` stays 0..7; add a
fine integer heading for rendering. The relay must validate and rate-limit the new commands (at most one DRIVE and
one FIRE_AT per seat per tick survive). Old replays and `golden.json` must reproduce exactly.

Export pure helper `predictDrive(state, unit, heading, throttle)` so the client can predict its own movement between
ticks. Write focused checks: sync across two sims with shuffled command arrival, sliding, water and cliffs, range and
cooldown limits (no faster fire than the AI gets), fog, role gates, junk input, seat loss.
