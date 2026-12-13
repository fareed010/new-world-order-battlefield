# Conquer My Borders - Autonomous Improvement Backlog

## Phase 1: Core RTS Mechanics & Feel

- [x] Add drag-box multi-unit selection with green bounding boxes and health bars on the HTML5 Canvas.
- [x] Add control groups (Ctrl+1 to Ctrl+9 to assign, 1-9 to select, double-tap to center camera).
- [x] Implement Fog of War (unexplored black shroud + explored gray mist) based on unit sight radius.
- [x] Add minimap click-to-pan and unit dots colored by player faction on the right-hand sidebar.
- [x] Implement rally points for Barracks and War Factories when right-clicking the ground while selected.
- [x] Add building placement preview ghost (green = valid tile, red = blocked/occupied) with proximity rules near Construction Yard.
- [x] Add power grid mechanics: low power slows building/unit production speed by 50% and disables radar/minimap.
- [x] Add repair wrench mode and sell building mode ($) to the top of the C&C sidebar HUD.

## Phase 2: Real-World Borders & Map Depth

- [x] Enhance `generateCountryMap.ts` to auto-generate natural border rivers, mountain choke points, and coastal beaches from GeoJSON data.
- [x] Add 6 distinct real-world country maps (Australia, Japan, Germany, USA, UK, Brazil) selectable in `/lobby`.
- [x] Add Neutral Tech Buildings on maps (Oil Derricks for passive cash drip, Hospital for infantry healing, Radar Tower for vision).
- [x] Implement naval units (Gunboat, Destroyer, Transport Hovercraft) restricted to `WATER` tiles on real-world coastlines.
- [x] Add border territory control: capturing border checkpoints expands a player's colored territorial border line on the map.

## Phase 3: Country Factions & Asymmetric Balance

- [x] Expand `/src/config/countries.ts` to 8 playable countries, each with 2 unique passive bonuses, 1 unique unit, and 1 superweapon/support power.
- [x] Add Country Support Powers with cooldown timers on the left HUD (e.g., Recon Drone, Airstrike, Paratrooper Drop, Emergency Repair).
- [x] Add unit veterancy ranks (Rookie -> Veteran -> Elite) with chevron icons and stat boosts after getting kills.
- [x] Add unit voice lines / Web Audio API synthesized sound effects (unit acknowledged, construction complete, low power, unit under attack).

## Phase 4: Multiplayer Stability & Polish

- [x] Add a deterministic state hash check every 100 ticks in `Simulation.ts` and `server/index.ts` to detect and log desyncs immediately.
- [x] Add a single-player Skirmish AI bot (`AIController.ts`) that issues standard `MOVE`/`BUILD` commands through the exact same command queue.
- [x] Add lobby chat, ping latency indicator (ms), and map preview thumbnail in `/lobby`.
- [ ] Add post-match victory/defeat stats screen (units built, units lost, resources harvested, territory controlled).
- [ ] Optimize Canvas rendering using viewport culling (only draw tiles, units, and projectiles visible inside the camera bounds).
