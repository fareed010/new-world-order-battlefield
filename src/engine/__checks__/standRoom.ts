/**
 * Room to stand and fire (SIM_VERSION 82), run by test:determinism: a dozen tanks sent at one building, and
 * then riflemen, must not end up inside each other: they stood in one spot and drew as one or two hulls.
 * Also: a driver pressed head-on against a rock is taken round it, and stays put where no way leads round.
 */

import type { GameCommand } from '@/shared/types';
import { SUBTILES_PER_TILE as S } from '@/config/units';
import { DRIVE_BODY_RADIUS } from '../constants';
import { stepDrive, type DrivePose } from '../drive';
import { Simulation } from '../Simulation';
import { Terrain, type Entity, type PlayerState } from '../types';
import { spotted } from './spotted';

function fail(msg: string): never {
  console.error(`FAIL: standRoom: ${msg}`);
  process.exit(1);
}

/** Longest time (ticks) any two attackers that have reached the target spend nearer to each other than `gap`. */
function siege(typeId: string, count: number, gap: number): { crowded: number; hits: boolean } {
  const sim = new Simulation({
    matchId: 'ROOM', matchSeed: 9, tickRateHz: 20, inputDelayTicks: 1, mapId: 'random',
    players: ['usa', 'russia'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
  });
  sim.state.tiles.fill(Terrain.Grass);
  for (const e of sim.state.entities) if (e.kind === 'unit') e.hp = 0;
  sim.step([]);
  const priv = sim as unknown as { spawnUnitNear(p: PlayerState, def: unknown, near: Entity): Entity };
  const me = sim.getPlayer('n-0');
  const target = sim.state.entities.find((e) => e.ownerId === 'n-1' && e.kind === 'structure')!;
  target.hp = target.maxHp = 1e8;
  const [tx, ty] = [Math.floor(target.x / S), Math.floor(target.y / S)];
  const units: Entity[] = [];
  const side = tx > sim.state.width / 2 ? -1 : 1;
  for (let i = 0; i < count; i++) {
    const u = priv.spawnUnitNear(me, me.techTree.units[typeId], target);
    u.x = u.prevX = (tx + side * (12 + (i % 4))) * S + 128;
    u.y = u.prevY = (ty + Math.floor(i / 4)) * S + 128;
    units.push(u);
  }
  sim.step([{ type: 'ATTACK', unitIds: units.map((u) => u.id), targetId: spotted(sim, 'n-0', target.id), playerId: 'n-0', tick: sim.tick + 1, seq: 0 } as GameCommand]);
  const since = new Map<string, number>();
  let crowded = 0;
  for (let t = 0; t < 700; t++) {
    sim.step([]);
    for (let i = 0; i < count; i++) {
      for (let j = i + 1; j < count; j++) {
        const [a, b] = [units[i], units[j]];
        const close = a.lastFireTick > 0 && b.lastFireTick > 0 && Math.hypot(a.x - b.x, a.y - b.y) < gap;
        const key = `${i}/${j}`;
        since.set(key, close ? (since.get(key) ?? 0) + 1 : 0);
        crowded = Math.max(crowded, since.get(key)!);
      }
    }
  }
  return { crowded, hits: units.every((u) => sim.tick - u.lastFireTick < 100) };
}

function checkRound(): void {
  const width = 16;
  const grid = { width, height: width, tiles: new Uint8Array(width * width).fill(Terrain.Grass), structureGrid: new Int32Array(width * width) };
  const wall = (x: number, y0: number, y1: number) => {
    for (let y = y0; y <= y1; y++) grid.tiles[y * width + x] = Terrain.Rock;
  };
  wall(8, 6, 8);
  const drive = (heading: number, ticks: number): DrivePose => {
    let pose: DrivePose = { x: 6 * S + 128, y: 7 * S + 100, heading, fracX: 0, fracY: 0 };
    for (let t = 0; t < ticks; t++) pose = stepDrive(grid, { layer: 'ground', naval: false }, pose, 29, heading, 1);
    return pose;
  };
  if (drive(0, 80).x < 9 * S) fail('a tank driven straight at a house three tiles wide is stuck in front of it');
  wall(8, 0, 15);
  const held = drive(0, 80);
  if (held.x !== 8 * S - DRIVE_BODY_RADIUS - 1 || held.y !== 7 * S + 100) fail(`a long wall moved a driven tank sideways (${held.x}, ${held.y})`);
}

export function checkStandRoom(): void {
  for (const [typeId, count, gap] of [['light_tank', 12, S >> 1], ['rifleman', 12, S >> 2]] as const) {
    const { crowded, hits } = siege(typeId, count, gap);
    if (crowded > 30) fail(`${count} of ${typeId} attacking one building: two stood inside each other for ${crowded} ticks`);
    if (!hits) fail(`a ${typeId} that made room no longer fires`);
  }
  checkRound();
  console.log('standRoom: attackers keep apart and keep firing, a driver is taken round a house ok');
}
