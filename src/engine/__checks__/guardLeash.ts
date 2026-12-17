/**
 * Guard leash (polish loop 62, SIM_VERSION 70), run by test:determinism: an idle unit that
 * auto-acquires an enemy walking away at the same speed (an AI recall's plain MOVE home) lets it go
 * within its sight plus GUARD_LEASH_EXTRA_TILES of where it stood and walks back to that post. Before,
 * a light tank followed a light tank 92.8 tiles into the enemy base. An explicit order clears the post.
 */
import type { GameCommand, MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { GUARD_LEASH_EXTRA_TILES } from '../constants';
import { SUBTILES_PER_TILE as S, type Entity, type PlayerState } from '../types';

function fail(msg: string): never {
  console.error(`FAIL: guardLeash: ${msg}`);
  process.exit(1);
}

type Priv = { spawnUnitNear: (p: PlayerState, def: unknown, near: Entity) => Entity };

function lure(guardType: string, lureType: string): { maxFromPost: number; endFromPost: number; sight: number; order: string; guardTile: number } {
  const config: MatchConfig = {
    matchId: 'guard',
    matchSeed: 3,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId: 'deu',
    players: ['usa', 'russia'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
  };
  const sim = new Simulation(config);
  const priv = sim as unknown as Priv;
  for (const e of sim.state.entities) if (e.kind === 'unit') e.hp = 0;
  sim.step([]);
  const a = sim.getPlayer('n-0')!;
  const b = sim.getPlayer('n-1')!;
  const yard = sim.state.entities.find((e) => e.ownerId === 'n-0' && e.kind === 'structure')!;
  const g = priv.spawnUnitNear(a, a.techTree.units[guardType], yard);
  const l = priv.spawnUnitNear(b, b.techTree.units[lureType], g);
  l.x = l.prevX = g.x + 5 * S;
  l.y = l.prevY = g.y;
  const move = { type: 'MOVE', playerId: 'n-1', seq: 0, tick: sim.tick + 1, unitIds: [l.id], target: b.spawn } as unknown as GameCommand;
  sim.step([move]);
  const gx = g.x;
  const gy = g.y;
  let maxFromPost = 0;
  for (let t = 0; t < 20 * 180; t++) {
    sim.step([]);
    maxFromPost = Math.max(maxFromPost, Math.hypot(g.x - gx, g.y - gy) / S);
    if (g.hp <= 0) break;
  }
  return {
    maxFromPost,
    endFromPost: Math.hypot(g.x - gx, g.y - gy) / S,
    sight: a.techTree.units[guardType].sightTiles,
    order: g.order,
    guardTile: g.guardTile,
  };
}

export function checkGuardLeash(): void {
  for (const [guard, bait] of [
    ['light_tank', 'light_tank'],
    ['heavy_tank', 'harvester'],
  ] as const) {
    const r = lure(guard, bait);
    const bound = r.sight + GUARD_LEASH_EXTRA_TILES + 2;
    if (r.maxFromPost > bound) fail(`${guard} chasing a retreating ${bait} went ${r.maxFromPost.toFixed(1)} tiles from its post (bound ${bound})`);
    if (r.endFromPost > 3) fail(`${guard} did not walk back to its post (${r.endFromPost.toFixed(1)} tiles away, order ${r.order})`);
  }
  console.log('PASS: guard leash (an idle defender lets a retreating enemy go and walks back to its post)');
}
