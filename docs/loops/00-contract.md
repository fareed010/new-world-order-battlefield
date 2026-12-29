# Globe 3D: contract and working rules for every loop

Goal: the battle happens on a real 3D Earth. The player starts on a globe, zooms into a country with real
terrain, commands the war from above, and can jump into any unit in third person or first person. As realistic
and as fun as possible, on an ordinary laptop at 60 fps.

## Architecture (fixed; do not redesign)

- `src/engine` stays the deterministic lockstep grid simulation. 3D is a renderer of `SimState`; no float,
  camera or height value ever flows into the simulation. Only integer commands do.
- Library: `three` (WebGL2). No react-three-fiber. React never holds per-frame state.
- World space: 1 unit = 1 tile, X = tile x (east), Z = tile y (south), Y = up. Subtiles / 256 = units. Yaw 0 looks
  east (+X) and grows clockwise seen from above, like `Entity.facing` (facing * 45 degrees).
- `heightAt(x, z)` from the terrain module is the only source of ground height for everything.
- Render modules live in `src/app/play/[matchId]/game3d/`, one directory per owner:
  `terrain/`, `globe/`, `units/`, `structures/`, `fx/`, `sky/`, `camera/`. `contract.ts` holds the shared
  interfaces; `World3D.ts` composes the modules. Modules import only `contract.ts` and three, never each other.
- Every module implements `update(frame)` and `dispose()`, allocates nothing per frame in hot paths, and uses
  `InstancedMesh` or merged geometry for anything that repeats. Budget: under 350 draw calls and 1.5 M triangles
  in a large battle.
- The controller keeps its logical camera (`cam` in `iso.ts`) for command view. The 3D camera derives from it.
  Picking and labels go through a projection hook (`screenToGrid` / `gridToScreen`), so the 2D renderer remains the
  fallback for browsers without WebGL2 and the existing HUD keeps working.
- Fog of war must hold in every view: nothing the 2D renderer hides may be visible in 3D, first person included.
- View modes: `globe`, `command`, `third`, `first`. One continuous camera, never a cut unless reduced motion is on.
- Map assets, per map id, in `public/geo/maps/<id>/`: `height.png` (RGB, metres = R * 256 + G + B / 256 - 32768,
  terrarium encoding, 512 x 512 covering the map grid exactly), `albedo.webp` (2048 x 2048, same extent), and
  `meta.json` (`{ id, width, height, corners, minM, maxM, attribution }`).

## Working rules

- Work only in the files your loop owns. Another agent may be editing other files in this same tree right now.
  Never run git stash, reset, checkout of paths, clean or a blanket `git add -A`.
- Commit only your own files on the branch you were given (`git add <paths>` then `git commit`), message in plain English
  and without credit to an AI ([CLAUDE.md](../../CLAUDE.md), [CONTRIBUTING.md](../../CONTRIBUTING.md)). If the index is locked, retry.
- Never push, deploy, publish, message anyone, or use paid generation services.
- Stop only processes you started. Do not delete anything you did not create.
- Downloads go to a new directory under the session scratchpad, never the repo, until processed. Only public domain,
  CC0 or CC BY sources; read the licence, and record source, licence and attribution in `docs/loops/credits.md`.
- Determinism: engine changes use integers, hash new state only when it is set (so `golden.json` still matches), and
  bump `SIM_VERSION` / `PROTOCOL_VERSION` with a history line.
- Checks: `npm run typecheck` while working; `npm run check:all` before the final commit (it queues behind other
  agents' runs; about 45 s). Keep any new check short. Never weaken or skip a check to get a pass.
- Keep commands quick: run independent commands in parallel, and keep your own measuring scripts near a minute.
  Do not start more than one browser at a time.
- Prove it: for anything visible, take screenshots with `npm run shot`, open them with the Read tool, and judge
  them as a harsh art director. Fix what looks wrong. "It renders" is not done.
- Look up current `three` and Next.js APIs in `node_modules` instead of relying on memory.
- No comments that excuse shortcuts. Report honestly what does not work.
