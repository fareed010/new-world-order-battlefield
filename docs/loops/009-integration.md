# Loop 9: play the real game in 3D

Owns: everything under `src/app/play/`.

Make the 3D world the default battlefield of `/play/[matchId]`, for skirmish and online.
1. `game3d/camera/`: one continuous camera through `globe`, `command`, `third` and `first`. A match opens with a
   descent from orbit to the player's base (skippable, short; none with reduced motion). Scroll out far enough
   and the Earth curves away into the globe; scroll in on a selected unit and it becomes third person, then first person. Keys:
   `V` cycles views on the selected unit, `Esc` returns to command. Check these against the existing hotkeys.
2. In third and first person: pointer lock, mouse aims, WASD drives relative to the view, left button fires, right
   button zooms the sight, `E` moves to the next own unit. Commands go through `DRIVE`, `FIRE_AT`, `RELEASE_UNIT` (loop 7), sent only on
   change and at most once per tick. Smooth over the input delay with `predictDrive`, and never let prediction fight
   the simulation: corrections blend in under 200 ms. Camera avoids terrain and buildings.
3. A crosshair HUD showing range, reload, hull, target and a compass. The command HUD folds away while driving.
4. The controller draws through `World3D`; selection, drag box, health bars, placement ghosts, rally lines, order
   markers, pings and labels all work in 3D. Existing HUD and minimap keep working. 2D remains the fallback.
5. Touch: on-screen stick and fire button.

Prove it by playing: script a skirmish in a real browser through the real UI: start, build, select, order, enter third
person, drive, shoot something, first person, back to command, out to the globe. Screenshot each step.
