# Loop 1: scaffold

Owns: `package.json`, lockfile, `game3d/contract.ts`, `game3d/World3D.ts`, `src/app/dev3d/`, `scripts/shot.ts`,
`scripts/checkAll.ts`.

1. Install `three` and dev dependencies `@types/three`, `playwright-core`.
2. Write `contract.ts`: `Frame` (sim state, alpha, nowMs, dt, visibility array, fog memory, selection, colour lookup,
   camera, quality level, reduced motion), `Module3D` (`update`, `dispose`, `object`), `Terrain` (`heightAt`,
   `normalAt`, `raycast`), `ViewMode`, `UnitVisuals`, `FxEvents`. Read `RenderInput` in `game/renderer.ts` first: every
   field there must have a home.
3. Write `World3D.ts`: owns the WebGLRenderer, scene and post chain, takes a list of modules, resizes, disposes fully.
   Stub each module directory with an `index.ts` that exports its factory, so later loops only edit their directory.
4. Write `/dev3d` (404 in production builds): shows any one module or the whole world from URL parameters
   (`?module=units&map=irn&view=third&t=12`), driven by a real `Simulation` with several AI nations stepped to a chosen
   tick. It must load each module with its own dynamic import, so one broken module cannot break the others. Expose
   `window.__ready` once assets have loaded and a frame is drawn, and `window.__stats` (fps, draw calls, triangles).
5. Write `npm run shot -- <url path> <out.png> [--size=WxH] [--wait=ms] [--eval=js]`: headless Chrome through
   playwright-core (`channel: 'chrome'`, `--use-angle=metal`), waits for `__ready`, prints `__stats` and console
   errors, always closes the browser, 45 s hard timeout. It uses the shared dev server on port 3100 and starts one
   (detached, log in the scratchpad) if none answers. A lock lets at most two shots run at once across agents.
6. Give `check:all` a cross-process lock so runs from several agents queue. A stale lock (dead pid) is taken over.
7. Add new npm scripts to the README table (the docs check requires it).

Done when `/dev3d` shows a lit test scene, `npm run shot` works twice in parallel, and `check:all` passes.
