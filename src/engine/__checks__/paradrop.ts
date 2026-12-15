/**
 * A Paratrooper Drop lands its squad on the aim tile's own ground (polish loop 37, SIM_VERSION 46):
 * the ring scan put troopers across narrow water, one on a one-tile islet it could never leave.
 *
 * - Every trooper stands on a tile connected on foot to the aim tile.
 * - The first trooper takes the aim tile itself when it is free.
 */

import type { GameCommand, MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { computeComponents } from '../pathfinding';
import { SUBTILES_PER_TILE as S, isTerrainPassable, type Entity, type PlayerState } from '../types';

function fail(msg: string): never {
  console.error(`FAIL: paradrop: ${msg}`);
  process.exit(1);
}

interface SimPrivate {
  placeStructure(p: PlayerState, def: unknown, x: number, y: number, complete: boolean): Entity;
}

export function checkParadrop(): void {
  // Aim points next to narrow water where the old scan stranded a trooper (aus: a one-tile islet;
  // gbr: a 27-tile islet off the mainland).
  for (const [mapId, ax, ay] of [['aus', 34, 75], ['gbr', 36, 24]] as const) {
    const config = {
      matchId: 'PARADROP',
      matchSeed: 1,
      tickRateHz: 20,
      inputDelayTicks: 1,
      mapId,
      players: ['china', 'russia'].map((c, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId: c })),
    } as MatchConfig;
    const sim = new Simulation(config);
    const st = sim.state;
    const W = st.width;
    const H = st.height;
    const comp = computeComponents(W, H, (i) => isTerrainPassable(st.tiles[i]));
    const p = sim.getPlayer('n-0');
    const radar = p.techTree.structures.radar ?? fail('no radar');
    let placed = false;
    for (let r = 4; r < 14 && !placed; r++)
      for (let dy = -r; dy <= r && !placed; dy++)
        for (let dx = -r; dx <= r && !placed; dx++) {
          const x = p.spawn.x + dx;
          const y = p.spawn.y + dy;
          let ok = true;
          for (let ty = y; ty < y + radar.footprint.h && ok; ty++)
            for (let tx = x; tx < x + radar.footprint.w && ok; tx++)
              ok = tx > 0 && ty > 0 && tx < W && ty < H && st.tiles[ty * W + tx] === 0 && st.structureGrid[ty * W + tx] === 0;
          if (ok) {
            (sim as unknown as SimPrivate).placeStructure(p, radar, x, y, true);
            placed = true;
          }
        }
    if (!placed) fail(`${mapId}: no spot for a radar`);
    const idx = p.techTree.supportPowers.findIndex((s) => s.id === 'paratrooper_drop');
    if (idx < 0) fail('china has no paratrooper_drop');
    p.powerCooldowns[idx] = 0;
    sim.step([]);
    sim.getVisibility('n-0').fill(2); // test only: the aim tile is in view
    const before = new Set(st.entities.map((e) => e.id));
    sim.step([{ type: 'USE_POWER', playerId: 'n-0', seq: 0, tick: sim.tick + 1, powerId: 'paratrooper_drop', target: { x: ax, y: ay } } as unknown as GameCommand]);
    const spawned = st.entities.filter((e) => !before.has(e.id) && e.kind === 'unit');
    if (spawned.length < 2) fail(`${mapId}: the drop spawned ${spawned.length} troopers`);
    const aim = comp[ay * W + ax];
    for (const e of spawned) {
      const tx = Math.floor(e.x / S);
      const ty = Math.floor(e.y / S);
      if (comp[ty * W + tx] !== aim) fail(`${mapId}: a trooper landed on ${tx},${ty}, cut off from the aim tile ${ax},${ay}`);
    }
    if (!spawned.some((e) => Math.floor(e.x / S) === ax && Math.floor(e.y / S) === ay)) fail(`${mapId}: no trooper on the free aim tile`);
  }
  console.log('paradrop: troopers land on ground connected to the aim tile');
}
