# Changelog

- Selection: green corner-bracket bounding boxes for selected units and structures, HP bars anchored above the box (drag-box multi-select already in place).
- Control groups: Ctrl+1-9 (Alt+1-9 alias) assigns, 1-9 selects, double-tap centers the camera; group number badges drawn next to units.
- Fog of war: black shroud over unexplored tiles, gray mist over explored-but-unseen tiles with soft shroud/vision edges (canvas + minimap), driven by per-entity sight radius in the engine.
- Minimap: click/drag pans with instant viewport redraw, units drawn as outlined round dots in their player's faction color, faction legend (color, player, country) under the minimap.
- Rally points: new deterministic SET_RALLY command (protocol v3); right-click ground with a selected Barracks/War Factory/Airfield sets it (right-click the building clears it), new units move there, flag + line drawn when selected.
- Placement ghost: per-tile green/red footprint, valid/invalid outline with reason text, dashed build-zone overlay; proximity rule is now 8 tiles from a Construction Yard or 3 tiles from other completed structures.
- Power grid: radar is data-driven (providesRadar) and goes offline on low power; minimap requires an online Radar Dome (offline panel + reason in HUD, clicks disabled); low power keeps construction/production/superweapon charge at 50%.
- Repair/sell: new REPAIR and SELL commands (protocol v4); wrench and $ tool buttons at the top of the sidebar, hover highlight with action/refund label; repair costs 25% of cost for a full heal, sell refunds 50% scaled by health (foundations cancel for 100%).
- Map generator v2: coastal beaches from the projected coastline, territory-border rivers with fords, mountain ridges with passes, and a connectivity repair pass; validator now checks every base and ore field is reachable by ground; AUS/DEU/JPN regenerated.
- Six selectable country maps (Australia, Japan, Germany, USA, UK, Brazil) plus Random in a host-only lobby map picker; mapId in room settings and MatchConfig (protocol v5), relay caps players to map spawns; engine loads static maps with beach/river/ford/mountain terrain; determinism check now covers every map.
- Neutral tech buildings on every map (2+ Oil Derricks: $15/2 s; Field Hospital: heals infantry within 7 tiles; Radar Tower: 14-tile vision + radar), placed by a deterministic fairness search; engineers capture them by right-click (consumed), they cannot be destroyed, and they revert to neutral when their owner is defeated.
