/**
 * Guard leash (polish loop 62, SIM_VERSION 70), run by test:determinism: an idle unit that
 * auto-acquires an enemy walking away at the same speed (an AI recall's plain MOVE home) lets it go
 * within its sight plus GUARD_LEASH_EXTRA_TILES of where it stood and walks back to that post. Before,
 * a light tank followed a light tank 92.8 tiles into the enemy base. An explicit order clears the post.
 *
 * Polish loop 63 (SIM_VERSION 71): a target parked just beyond the leash plus weapon range no longer
 * makes the unit shake at the leash edge (it walks home, with a bounded number of A* searches); the post
 * stays put over many short fights; a queued MOVE replaces the automatic walk back to the post.
 */
import type { GameCommand, MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { GUARD_LEASH_EXTRA_TILES } from '../constants';
import { SUBTILES_PER_TILE as S, type Entity, type PlayerState } from '../types';

function fail(msg: string): never {
  console.error(`FAIL: guardLeash: ${msg}`);
  process.exit(1);
}

type Priv = {
  spawnUnitNear: (p: PlayerState, def: unknown, near: Entity) => Entity;
  pathfinder: { findPath: (...a: unknown[]) => unknown };
};

function setup(): { sim: Simulation; priv: Priv; a: PlayerState; b: PlayerState; yard: Entity } {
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
  return { sim, priv, a, b, yard };
}

function move(sim: Simulation, playerId: string, seq: number, unitIds: number[], target: { x: number; y: number }, queue = false): GameCommand {
  return { type: 'MOVE', playerId, seq, tick: sim.tick + 1, unitIds, target, ...(queue ? { queue: true } : {}) } as unknown as GameCommand;
}

/** A recon buggy (sight 8, range 4) lured by an MCV that parks `X` tiles from the post. */
function parked(X: number): { fromPost: number; searches: number } {
  const { sim, priv, a, b, yard } = setup();
  const g = priv.spawnUnitNear(a, a.techTree.units.recon_buggy, yard);
  const dirx = Math.sign(b.spawn.x * S - g.x) || 1;
  const l = priv.spawnUnitNear(b, b.techTree.units.mcv, g);
  l.x = l.prevX = g.x + 4 * S * dirx;
  l.y = l.prevY = g.y;
  const gx = g.x;
  const gy = g.y;
  for (let t = 0; t < 8; t++) sim.step([]);
  sim.step([move(sim, 'n-1', 0, [l.id], { x: Math.floor((gx + X * S * dirx) / S), y: Math.floor(gy / S) })]);
  let searches = 0;
  const orig = priv.pathfinder.findPath.bind(priv.pathfinder);
  priv.pathfinder.findPath = (...args: unknown[]) => {
    searches++;
    return orig(...args);
  };
  for (let t = 0; t < 20 * 60; t++) sim.step([]);
  priv.pathfinder.findPath = orig;
  return { fromPost: Math.hypot(g.x - gx, g.y - gy) / S, searches };
}

/** Ten short fights with an engineer that walks off: how far the tank ever ends up from where it was parked. */
function drift(): number {
  const { sim, priv, a, b, yard } = setup();
  const g = priv.spawnUnitNear(a, a.techTree.units.light_tank, yard);
  const gx = g.x;
  const gy = g.y;
  let worst = 0;
  for (let wave = 0; wave < 10; wave++) {
    const l = priv.spawnUnitNear(b, b.techTree.units.engineer, g);
    l.x = l.prevX = g.x - 5 * S;
    l.y = l.prevY = g.y;
    sim.step([move(sim, 'n-1', wave, [l.id], { x: Math.floor(l.x / S) - 3, y: Math.floor(l.y / S) })]);
    for (let k = 0; k < 600 && l.hp > 0; k++) sim.step([]);
    for (let t = 0; t < 200; t++) sim.step([]);
    worst = Math.max(worst, Math.hypot(g.x - gx, g.y - gy) / S);
  }
  return worst;
}

/** A queued MOVE given while the unit walks back to its post: how close it still gets to the post. */
function queuedOverReturn(): { closest: number; arrived: boolean } {
  const { sim, priv, a, b, yard } = setup();
  const g = priv.spawnUnitNear(a, a.techTree.units.light_tank, yard);
  const l = priv.spawnUnitNear(b, b.techTree.units.light_tank, g);
  l.x = l.prevX = g.x + 5 * S;
  l.y = l.prevY = g.y;
  sim.step([move(sim, 'n-1', 0, [l.id], b.spawn)]);
  const post = { x: Math.floor(g.x / S), y: Math.floor(g.y / S) };
  for (let t = 0; t < 3000 && !(g.order === 'move' && g.guardTile !== -1); t++) sim.step([]);
  if (!(g.order === 'move' && g.guardTile !== -1)) fail('queued MOVE case: the tank never started walking back to its post');
  const at = { x: Math.floor(g.x / S), y: Math.floor(g.y / S) };
  const goal = { x: at.x + 3 * (Math.sign(at.x - post.x) || 1), y: at.y };
  sim.step([move(sim, 'n-0', 0, [g.id], goal, true)]);
  let closest = Infinity;
  for (let k = 0; k < 600; k++) {
    sim.step([]);
    closest = Math.min(closest, Math.hypot(g.x / S - post.x - 0.5, g.y / S - post.y - 0.5));
  }
  return { closest, arrived: Math.floor(g.x / S) === goal.x && Math.floor(g.y / S) === goal.y };
}

function lure(guardType: string, lureType: string): { maxFromPost: number; endFromPost: number; sight: number; order: string; guardTile: number } {
  const { sim, priv, a, b, yard } = setup();
  const g = priv.spawnUnitNear(a, a.techTree.units[guardType], yard);
  const l = priv.spawnUnitNear(b, b.techTree.units[lureType], g);
  l.x = l.prevX = g.x + 5 * S;
  l.y = l.prevY = g.y;
  sim.step([move(sim, 'n-1', 0, [l.id], b.spawn)]);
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
  // A target parked beyond leash + weapon range (the window was 17-19 tiles for a buggy): before, the
  // buggy shook 10.9-12.1 tiles out for the whole minute with 557 A* searches.
  for (const X of [18, 19]) {
    const r = parked(X);
    if (r.fromPost > 3) fail(`recon_buggy vs an MCV parked ${X} tiles out ended ${r.fromPost.toFixed(1)} tiles from its post (want <= 3)`);
    if (r.searches > 150) fail(`recon_buggy vs an MCV parked ${X} tiles out ran ${r.searches} A* searches in a minute (want <= 150)`);
  }
  // Inside leash + range it keeps firing from where it can.
  if (parked(16).fromPost < 8) fail('recon_buggy vs an MCV parked 16 tiles out walked home instead of firing at it');
  const worst = drift();
  if (worst > 2) fail(`light_tank's post crept forward over 10 short fights (${worst.toFixed(2)} tiles from where it was parked, want <= 2)`);
  const q = queuedOverReturn();
  if (q.closest < 5 || !q.arrived) fail(`a queued MOVE went after the walk back to the post (closest to post ${q.closest.toFixed(2)}, arrived ${q.arrived})`);
  console.log('PASS: guard leash (an idle defender lets a retreating enemy go and walks back to its post)');
}
